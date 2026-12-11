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

state = {'client': None, 'stream': None, 'account': None, 'symbols': set(), 'sockets': set(), 'chart_started': False,
         'stats': {'quotes': 0, 'bars': 0, 'last': None, 'connected': False, 'error': None}}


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
    st = state['stats']; st['quotes'] += 1; st['last'] = dt.datetime.now().isoformat(timespec='seconds')
    for c in msg.get('content', []):
        last = pick(c, 'LAST_PRICE', '3')
        if last:
            await broadcast({'type': 'quote', 'symbol': from_schwab(c.get('key', '')), 'last': last, 'prevClose': pick(c, 'CLOSE_PRICE', '12')})


async def on_bar(msg, futures=False):
    if DEBUG: print('BAR', json.dumps(msg)[:400])
    state['stats']['bars'] += 1
    for c in msg.get('content', []):
        t = pick(c, 'CHART_TIME_MILLIS', '1' if futures else '7')
        o, h, l, cl = pick(c, 'OPEN_PRICE', '2'), pick(c, 'HIGH_PRICE', '3'), pick(c, 'LOW_PRICE', '4'), pick(c, 'CLOSE_PRICE', '5')
        if not t or None in (o, h, l, cl): continue
        await broadcast({'type': 'bar', 'symbol': from_schwab(c.get('key', '')), 't': t, 'o': o, 'h': h, 'l': l, 'c': cl, 'v': pick(c, 'VOLUME', '6') or 0})


async def on_fquote(msg):
    if DEBUG: print('FQUOTE', json.dumps(msg)[:400])
    st = state['stats']; st['quotes'] += 1; st['last'] = dt.datetime.now().isoformat(timespec='seconds')
    for c in msg.get('content', []):
        last = pick(c, 'LAST_PRICE', '3')
        if last:
            await broadcast({'type': 'quote', 'symbol': c.get('key', ''), 'last': last, 'prevClose': pick(c, 'CLOSE_PRICE', '14')})


def guard(fn):
    # a bad message must never take the stream down
    async def run(msg):
        try:
            await fn(msg)
        except Exception as e:
            print('Could not read a stream message:', e)
    return run


async def subscribe(symbols):
    new = {to_schwab(s) for s in symbols} - state['symbols']
    if not new or not state['stream']: return
    state['symbols'] |= new
    s = state['stream']
    fut = sorted(x for x in state['symbols'] if x.startswith('/'))
    eq = sorted(x for x in state['symbols'] if not x.startswith('/'))
    if eq: await s.level_one_equity_subs(eq)
    stocks = [x for x in eq if not x.startswith('$')]  # bars for indexes are built in the app from quotes
    if stocks: await s.chart_equity_subs(stocks)
    if fut:
        await s.level_one_futures_subs(fut); await s.chart_futures_subs(fut)


async def stream_loop():
    while True:
        try:
            s = StreamClient(state['client'], account_id=None)
            state['stream'] = s
            await s.login()
            s.add_level_one_equity_handler(guard(on_quote))
            s.add_chart_equity_handler(guard(on_bar))
            s.add_level_one_futures_handler(guard(on_fquote))
            s.add_chart_futures_handler(guard(lambda m: on_bar(m, True)))
            if state['symbols']:
                syms, state['symbols'] = state['symbols'], set()
                await subscribe([from_schwab(x) for x in syms])
            print('Streaming connected.'); state['stats']['connected'] = True; state['stats']['error'] = None
            while True:
                await s.handle_message()
        except Exception as e:
            print('Stream error, reconnecting in 5s:', e)
            state['stream'] = None; state['stats']['connected'] = False; state['stats']['error'] = str(e)[:200]
            await asyncio.sleep(5)


@asynccontextmanager
async def lifespan(app):
    c = easy_client(api_key=CFG['app_key'], app_secret=CFG['app_secret'], callback_url=CFG.get('callback_url', 'https://127.0.0.1:8182'),
                    token_path=os.path.join(HERE, 'token.json'), asyncio=True, interactive=False)
    state['client'] = c
    acct = (await c.get_account_numbers()).json()
    state['account'] = acct[0]['hashValue'] if acct else None
    task = asyncio.create_task(stream_loop())
    print('ChartDesk helper ready on http://localhost:%d' % PORT)
    yield
    task.cancel()


app = FastAPI(lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_methods=['*'], allow_headers=['*'])


@app.middleware('http')
async def log_errors(request, call_next):
    try:
        res = await call_next(request)
        if DEBUG: print(request.method, request.url.path, request.url.query, '->', res.status_code)
        return res
    except Exception as e:
        import traceback
        print(f'ERROR in {request.url.path}?{request.url.query}: {e}'); traceback.print_exc()
        return JSONResponse({'error': str(e)}, status_code=500)


# Common futures (front month). Schwab also accepts specific contracts such as /ESZ26.
FUTURES = [('/ES', 'E-mini S&P 500'), ('/MES', 'Micro E-mini S&P 500'), ('/NQ', 'E-mini Nasdaq 100'), ('/MNQ', 'Micro E-mini Nasdaq 100'), ('/YM', 'E-mini Dow'),
           ('/RTY', 'E-mini Russell 2000'), ('/CL', 'Crude oil'), ('/GC', 'Gold'), ('/SI', 'Silver'), ('/ZB', '30-year T-bond'), ('/ZN', '10-year T-note'), ('/6E', 'Euro FX'), ('/BTC', 'Bitcoin')]


@app.get('/search')
async def search(q: str):
    """Symbol search: stocks, ETFs, indexes and futures, like TradingView's symbol search."""
    q = q.strip().upper(); out, seen = [], set()
    for sym, desc in FUTURES:
        if q.lstrip('/') and (q.lstrip('/') in sym or q.lower() in desc.lower()):
            out.append({'symbol': sym, 'description': desc, 'type': 'FUTURE', 'exchange': 'CME'}); seen.add(sym)
    c = state['client']; P = c.Instrument.Projection
    for proj, term in ((P.SYMBOL_REGEX, f'{q}.*'), (P.DESCRIPTION_SEARCH, q)):
        try:
            for i in ((await c.get_instruments(term, proj)).json().get('instruments') or [])[:40]:
                sym = from_schwab(i.get('symbol', ''))
                if sym in seen: continue
                seen.add(sym); out.append({'symbol': sym, 'description': i.get('description'), 'type': i.get('assetType'), 'exchange': i.get('exchange')})
        except Exception as e:
            if DEBUG: print('search failed', proj, e)
    out.sort(key=lambda x: (x['symbol'] != q, not x['symbol'].startswith(q), len(x['symbol'])))
    return {'results': out[:60]}


@app.get('/history')
async def history(symbol: str, days: int = 5, freq: str = '1m'):
    """Price history. freq 1m = minute bars (recent days), 30m = 30-minute bars (months), day = daily bars (years)."""
    end = dt.datetime.now(dt.timezone.utc); c = state['client']; s = to_schwab(symbol)
    if freq == 'day':
        r = await c.get_price_history_every_day(s, start_datetime=end - dt.timedelta(days=days or 365 * 15), end_datetime=end)
    elif freq == '30m':
        r = await c.get_price_history_every_thirty_minutes(s, start_datetime=end - dt.timedelta(days=days or 180), end_datetime=end, need_extended_hours_data=True)
    else:
        r = await c.get_price_history_every_minute(s, start_datetime=end - dt.timedelta(days=days), end_datetime=end, need_extended_hours_data=True)
    j = r.json()
    bars = [{'t': b['datetime'], 'o': b['open'], 'h': b['high'], 'l': b['low'], 'c': b['close'], 'v': b.get('volume', 0)} for b in j.get('candles', [])]
    prev, name = None, symbol
    try:
        q = (await state['client'].get_quote(to_schwab(symbol))).json().get(to_schwab(symbol), {})
        prev = (q.get('quote') or {}).get('closePrice'); name = (q.get('reference') or {}).get('description') or symbol
    except Exception as e:
        if DEBUG: print('quote failed', e)
    return {'bars': bars, 'prevClose': prev or j.get('previousClose'), 'name': name}


@app.get('/status')
async def status():
    """What the stream is doing, so the app can show whether prices are really live."""
    return {**state['stats'], 'symbols': sorted(state['symbols'])}


@app.get('/account')
async def account():
    """Balances and positions of the account, straight from Schwab."""
    c = state['client']
    r = await c.get_account(state['account'], fields=[c.Account.Fields.POSITIONS])
    a = (r.json() or {}).get('securitiesAccount', {})
    b = a.get('currentBalances') or {}
    pos = []
    for p in a.get('positions') or []:
        ins = p.get('instrument') or {}
        qty = float(p.get('longQuantity', 0)) - float(p.get('shortQuantity', 0))
        if not qty: continue
        pos.append({'symbol': ins.get('symbol'), 'asset': ins.get('assetType'), 'qty': qty, 'avg': p.get('averagePrice'),
                    'value': p.get('marketValue'), 'dayPL': p.get('currentDayProfitLoss')})
    return {'type': a.get('type'), 'liq': b.get('liquidationValue'), 'cash': b.get('cashBalance', b.get('totalCash')),
            'available': b.get('cashAvailableForTrading', b.get('availableFunds')), 'buyingPower': b.get('buyingPower', b.get('cashAvailableForTrading')),
            'optionBP': b.get('optionBuyingPower'), 'positions': pos}


@app.get('/orders')
async def orders():
    """Today's orders with their status (WORKING, FILLED, REJECTED, CANCELED...) and Schwab's reason."""
    c = state['client']; now = dt.datetime.now(dt.timezone.utc)
    r = await c.get_orders_for_account(state['account'], from_entered_datetime=now - dt.timedelta(days=1), to_entered_datetime=now)
    out = []
    for o in r.json() or []:
        leg = (o.get('orderLegCollection') or [{}])[0]
        out.append({'id': o.get('orderId'), 'status': o.get('status'), 'reason': o.get('statusDescription'), 'symbol': (leg.get('instrument') or {}).get('symbol'),
                    'instruction': leg.get('instruction'), 'qty': o.get('quantity'), 'filled': o.get('filledQuantity'), 'price': o.get('price'),
                    'type': o.get('orderType'), 'time': o.get('enteredTime'), 'cancelable': o.get('cancelable')})
    return {'orders': out}


@app.delete('/order/{order_id}')
async def cancel(order_id: int):
    r = await state['client'].cancel_order(order_id, state['account'])
    return {'ok': r.status_code in (200, 201), 'error': None if r.status_code in (200, 201) else r.text[:300]}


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
                    'bid': o.get('bid', 0), 'ask': o.get('ask', 0), 'bs': o.get('bidSize'), 'as': o.get('askSize'), 'last': o.get('last'), 'chg': o.get('netChange'),
                    'vol': o.get('totalVolume'), 'oi': o.get('openInterest'), 'delta': o.get('delta'), 'gamma': o.get('gamma'),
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
        oid = (r.headers.get('location') or '').rstrip('/').split('/')[-1] or None
        return {'ok': ok, 'id': oid, 'error': None if ok else r.text[:300]}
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
