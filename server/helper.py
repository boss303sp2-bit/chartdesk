"""
ChartDesk helper: connects the app to your Schwab account.

It runs on your Windows PC, logs in to Schwab (a browser window opens the first time and about once a week),
and serves the app on http://localhost:8787:
  GET  /history?symbol=SPX&days=5          1-minute bars
  GET  /chain?symbol=SPY&date=2026-12-10    option quotes and Greeks for one expiry
  POST /order                               {symbol: OCC option symbol, side, qty, limit|null}
  WS   /stream                              live quotes and 1-minute bars for subscribed symbols

First draft: it has not been run against a live Schwab account yet. Start with "python helper.py --debug"
the first time so unexpected message shapes get printed.
"""
import argparse, asyncio, datetime as dt, json, os, sys, warnings
warnings.filterwarnings('ignore')  # hide library deprecation notices in the helper window
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import uvicorn
from schwab.auth import easy_client
from schwab.streaming import StreamClient
from schwab.orders.options import option_buy_to_open_limit, option_sell_to_close_limit, option_sell_to_close_market

# Next to the .exe when packaged, next to this file when run with Python.
HERE = os.path.dirname(sys.executable) if getattr(sys, 'frozen', False) else os.path.dirname(os.path.abspath(__file__))
try:
    CFG = json.load(open(os.path.join(HERE, 'config.json')))
except FileNotFoundError:
    print('config.json is missing. Put it in this folder:', HERE)
    print('It needs your Schwab app_key, app_secret and callback_url (see config.example.json).')
    input('Press Enter to close.'); sys.exit(1)
PORT = 8787
DEBUG = False

# Indexes need a "$" on Schwab: SPX -> $SPX
INDEXES = {'SPX', 'NDX', 'VIX', 'RUT', 'DJI', 'COMPX'}
to_schwab = lambda s: ('$' + s) if s in INDEXES else s
from_schwab = lambda s: s[1:] if s.startswith('$') else s

state = {'client': None, 'stream': None, 'account': None, 'symbols': set(), 'sockets': set(), 'chart_started': False}


async def broadcast(msg):
    dead = []
    for ws in state['sockets']:
        try:
            await ws.send_text(json.dumps(msg))
        except Exception:
            dead.append(ws)
    for ws in dead:
        state['sockets'].discard(ws)


def pick(d, *names):
    for n in names:
        if n in d and d[n] is not None:
            return d[n]
    return None


async def on_quote(msg):
    if DEBUG: print('QUOTE', json.dumps(msg)[:400])
    for c in msg.get('content', []):
        last = pick(c, 'LAST_PRICE', '3')
        if last:
            await broadcast({'type': 'quote', 'symbol': from_schwab(c.get('key', '')), 'last': last, 'prevClose': pick(c, 'CLOSE_PRICE', '12')})


async def on_bar(msg):
    if DEBUG: print('BAR', json.dumps(msg)[:400])
    for c in msg.get('content', []):
        t = pick(c, 'CHART_TIME_MILLIS', '7')
        if not t: continue
        await broadcast({'type': 'bar', 'symbol': from_schwab(c.get('key', '')), 't': t,
                         'o': pick(c, 'OPEN_PRICE', '1'), 'h': pick(c, 'HIGH_PRICE', '2'), 'l': pick(c, 'LOW_PRICE', '3'),
                         'c': pick(c, 'CLOSE_PRICE', '4'), 'v': pick(c, 'VOLUME', '5') or 0})


async def subscribe(symbols):
    new = {to_schwab(s) for s in symbols} - state['symbols']
    if not new or not state['stream']: return
    state['symbols'] |= new
    s = state['stream']
    await s.level_one_equity_subs(sorted(state['symbols']))
    stocks = sorted(x for x in state['symbols'] if not x.startswith('$'))  # bars for indexes are built in the app from quotes
    if stocks:
        await s.chart_equity_subs(stocks)


async def stream_loop():
    while True:
        try:
            s = StreamClient(state['client'], account_id=None)
            state['stream'] = s
            await s.login()
            s.add_level_one_equity_handler(on_quote)
            s.add_chart_equity_handler(on_bar)
            if state['symbols']:
                syms, state['symbols'] = state['symbols'], set()
                await subscribe([from_schwab(x) for x in syms])
            print('Streaming connected.')
            while True:
                await s.handle_message()
        except Exception as e:
            print('Stream error, reconnecting in 5s:', e)
            state['stream'] = None
            await asyncio.sleep(5)


@asynccontextmanager
async def lifespan(app):
    c = easy_client(api_key=CFG['app_key'], app_secret=CFG['app_secret'], callback_url=CFG.get('callback_url', 'https://127.0.0.1:8182'),
                    token_path=os.path.join(HERE, 'token.json'), asyncio=True)
    state['client'] = c
    acct = (await c.get_account_numbers()).json()
    state['account'] = acct[0]['hashValue'] if acct else None
    task = asyncio.create_task(stream_loop())
    print('ChartDesk helper ready on http://localhost:%d' % PORT)
    yield
    task.cancel()


app = FastAPI(lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_methods=['*'], allow_headers=['*'])


@app.get('/history')
async def history(symbol: str, days: int = 5):
    end = dt.datetime.now(dt.timezone.utc)
    r = await state['client'].get_price_history_every_minute(to_schwab(symbol), start_datetime=end - dt.timedelta(days=days), end_datetime=end, need_extended_hours_data=True)
    j = r.json()
    bars = [{'t': b['datetime'], 'o': b['open'], 'h': b['high'], 'l': b['low'], 'c': b['close'], 'v': b.get('volume', 0)} for b in j.get('candles', [])]
    return {'bars': bars, 'prevClose': j.get('previousClose'), 'name': symbol}


@app.get('/chain')
async def chain(symbol: str, date: str):
    d = dt.date.fromisoformat(date)
    r = await state['client'].get_option_chain(symbol, from_date=d, to_date=d, strike_count=40)
    j = r.json(); out = {'C': {}, 'P': {}}
    for side, key in (('C', 'callExpDateMap'), ('P', 'putExpDateMap')):
        for _, strikes in (j.get(key) or {}).items():
            for k, arr in strikes.items():
                o = arr[0]
                out[side][str(int(float(k))) if float(k).is_integer() else k] = {
                    'bid': o.get('bid', 0), 'ask': o.get('ask', 0), 'delta': o.get('delta'), 'gamma': o.get('gamma'),
                    'theta': o.get('theta'), 'vega': o.get('vega'), 'iv': o.get('volatility')}
    return out


@app.get('/trades')
async def trades(days: int = 30):
    """Every fill in the account (from thinkorswim, the Schwab app or ChartDesk), oldest first, for the journal."""
    c = state['client']; end = dt.datetime.now(dt.timezone.utc)
    r = await c.get_transactions(state['account'], start_date=end - dt.timedelta(days=days), end_date=end,
                                 transaction_types=[c.Transactions.TransactionType.TRADE])
    out = []
    for t in r.json() or []:
        items = t.get('transferItems', [])
        fees = sum(abs(i.get('cost', 0)) for i in items if (i.get('instrument') or {}).get('assetType') == 'CURRENCY')
        for i in items:
            ins = i.get('instrument') or {}
            if ins.get('assetType') not in ('OPTION', 'EQUITY', 'ETF', 'COLLECTIVE_INVESTMENT'): continue
            amt = float(i.get('amount', 0))
            if not amt: continue
            out.append({'id': f"{t.get('activityId')}-{ins.get('symbol')}", 'time': t.get('time') or t.get('tradeDate'), 'symbol': ins.get('symbol'),
                        'asset': ins.get('assetType'), 'qty': abs(amt), 'price': float(i.get('price', 0)), 'side': 'BUY' if amt > 0 else 'SELL',
                        'effect': i.get('positionEffect'), 'fees': fees})
    out.sort(key=lambda x: x['time'] or '')
    return {'fills': out}


@app.post('/order')
async def order(body: dict):
    try:
        sym, qty, lim, side = body['symbol'], int(body['qty']), body.get('limit'), body['side']
        if side == 'BUY_TO_OPEN':
            o = option_buy_to_open_limit(sym, qty, f'{float(lim):.2f}')
        elif lim is None:
            o = option_sell_to_close_market(sym, qty)
        else:
            o = option_sell_to_close_limit(sym, qty, f'{float(lim):.2f}')
        r = await state['client'].place_order(state['account'], o)
        ok = r.status_code in (200, 201)
        return {'ok': ok, 'error': None if ok else r.text[:300]}
    except Exception as e:
        return JSONResponse({'ok': False, 'error': str(e)}, status_code=400)


@app.websocket('/stream')
async def stream(ws: WebSocket):
    await ws.accept(); state['sockets'].add(ws)
    try:
        while True:
            m = json.loads(await ws.receive_text())
            if m.get('action') == 'subscribe':
                await subscribe(m.get('symbols', []))
    except WebSocketDisconnect:
        state['sockets'].discard(ws)


if __name__ == '__main__':
    # The Schwab login starts a small redirect server in a child process; a packaged .exe must hand
    # that child off here instead of parsing it as normal arguments.
    import multiprocessing
    multiprocessing.freeze_support()
    ap = argparse.ArgumentParser(); ap.add_argument('--port', type=int, default=8787); ap.add_argument('--debug', action='store_true'); ap.add_argument('--host', default='127.0.0.1', help='use 0.0.0.0 to reach it from your phone (e.g. over Tailscale)')
    a, _ = ap.parse_known_args(); DEBUG = a.debug; PORT = a.port
    uvicorn.run(app, host=a.host, port=a.port)
