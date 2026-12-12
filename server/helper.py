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
import argparse, asyncio, time, datetime as dt, json, os, sys, warnings
warnings.filterwarnings('ignore')  # hide library deprecation notices in the helper window
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import uvicorn
from schwab.auth import easy_client
from schwab.streaming import StreamClient
from schwab.orders.options import option_buy_to_open_limit, option_sell_to_close_limit, option_sell_to_close_market

import shutil, threading
# The .exe's folder (or this file's folder), and a writable data folder for config.json, token.json and the log.
HERE = os.path.dirname(sys.executable) if getattr(sys, 'frozen', False) else os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.environ.get('APPDATA') or os.path.expanduser('~'), 'ChartDesk')
os.makedirs(DATA, exist_ok=True)
# Started by the ChartDesk app there is no console (output is a pipe with Windows' old cp1252 encoding,
# which crashes on Unicode text from the Schwab library), so everything goes to a UTF-8 log file instead.
def _is_tty(f):
    try: return f is not None and f.isatty()
    except Exception: return False
if not _is_tty(sys.stdout):
    _log = open(os.path.join(DATA, 'helper.log'), 'a', buffering=1, encoding='utf-8', errors='replace')
    sys.stdout = sys.stderr = _log
else:
    for _s in (sys.stdout, sys.stderr):
        try: _s.reconfigure(encoding='utf-8', errors='replace')
        except Exception: pass
# Find your existing config.json / token.json from the standalone helper (next to it, or in Downloads,
# Desktop or Documents) and copy them in once, so you don't type your key again or log in again.
def _find_old():
    home = os.path.expanduser('~'); spots = [HERE]
    for d in ('Downloads', 'Desktop', 'Documents', os.path.join('OneDrive', 'Desktop'), os.path.join('OneDrive', 'Documents')):
        base = os.path.join(home, d)
        if not os.path.isdir(base): continue
        spots.append(base)
        try: spots += [os.path.join(base, x) for x in os.listdir(base) if os.path.isdir(os.path.join(base, x))][:200]
        except OSError: pass
    for d in spots:
        f = os.path.join(d, 'config.json')
        try:
            if os.path.exists(f) and 'app_key' in json.load(open(f, encoding='utf-8')): return d
        except Exception: pass
    return None
def _same_key(a, b):
    try: return json.load(open(a, encoding='utf-8')).get('app_key') == json.load(open(b, encoding='utf-8')).get('app_key')
    except Exception: return False
if not os.path.exists(os.path.join(DATA, 'token.json')):
    _old = _find_old()  # a saved login from the standalone helper (same app key) saves a browser login
    if _old and os.path.exists(os.path.join(_old, 'token.json')) and os.path.exists(os.path.join(DATA, 'config.json')) and _same_key(os.path.join(_old, 'config.json'), os.path.join(DATA, 'config.json')):
        try: shutil.copy(os.path.join(_old, 'token.json'), os.path.join(DATA, 'token.json')); print('Copied token.json from', _old)
        except OSError: pass
if not os.path.exists(os.path.join(DATA, 'config.json')):
    _old = _find_old()
    if _old:
        for _f in ('config.json', 'token.json'):
            if os.path.exists(os.path.join(_old, _f)):
                try: shutil.copy(os.path.join(_old, _f), os.path.join(DATA, _f)); print('Copied', _f, 'from', _old)
                except OSError: pass
CFG_PATH, TOKEN_PATH = os.path.join(DATA, 'config.json'), os.path.join(DATA, 'token.json')
def load_cfg():
    try: return json.load(open(CFG_PATH, encoding='utf-8'))
    except (FileNotFoundError, ValueError): return None
CFG = load_cfg()
PORT = 8787
DEBUG = False

# Indexes need a "$" on Schwab: SPX -> $SPX
INDEXES = {'SPX', 'NDX', 'VIX', 'RUT', 'DJI', 'COMPX'}
to_schwab = lambda s: ('$' + s) if s in INDEXES else s
from_schwab = lambda s: s[1:] if s.startswith('$') else s

state = {'auth': 'starting', 'auth_error': None, 'client': None, 'stream': None, 'account': None, 'symbols': set(), 'sockets': set(), 'chart_started': False,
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
    if not new: return
    state['symbols'] |= new  # remembered even before the stream is up; stream_loop subscribes them on (re)connect
    s = state['stream']
    if not s or not state['stats']['connected']: return
    fut = sorted(x for x in state['symbols'] if x.startswith('/'))
    eq = sorted(x for x in state['symbols'] if not x.startswith('/'))
    if eq: await s.level_one_equity_subs(eq)
    stocks = [x for x in eq if not x.startswith('$')]  # bars for indexes are built in the app from quotes
    if stocks: await s.chart_equity_subs(stocks)
    if fut:
        await s.level_one_futures_subs(fut); await s.chart_futures_subs(fut)


async def stream_loop():
    while True:
        if state['client'] is None:
            await asyncio.sleep(1); continue
        try:
            s = StreamClient(state['client'], account_id=None)
            state['stream'] = s
            await s.login()
            s.add_level_one_equity_handler(guard(on_quote))
            s.add_chart_equity_handler(guard(on_bar))
            s.add_level_one_futures_handler(guard(on_fquote))
            s.add_chart_futures_handler(guard(lambda m: on_bar(m, True)))
            state['stats']['connected'] = True; state['stats']['error'] = None
            if state['symbols']:
                syms, state['symbols'] = state['symbols'], set()
                await subscribe([from_schwab(x) for x in syms])
            print('Streaming connected.')
            while True:
                await s.handle_message()
        except Exception as e:
            print('Stream error, reconnecting in 5s:', e)
            state['stream'] = None; state['stats']['connected'] = False; state['stats']['error'] = str(e)[:200]
            await asyncio.sleep(5)


async def connect():
    """Log in to Schwab. With a saved token this is instant; otherwise Schwab's login page opens in your browser."""
    global CFG
    CFG = load_cfg()
    if not CFG or not CFG.get('app_key') or not CFG.get('app_secret'):
        state['auth'] = 'setup'; print('Waiting for your Schwab app key and secret (enter them in ChartDesk).'); return
    state['auth'] = 'login' if not os.path.exists(TOKEN_PATH) else 'starting'; state['auth_error'] = None
    loop = asyncio.get_running_loop()
    try:
        # easy_client reuses token.json, or runs the browser login (opens your browser, waits for the redirect)
        c = await loop.run_in_executor(None, lambda: easy_client(api_key=CFG['app_key'], app_secret=CFG['app_secret'], callback_url=CFG.get('callback_url', 'https://127.0.0.1:8182'),
                                                              token_path=TOKEN_PATH, asyncio=True, interactive=False))
        acct = (await c.get_account_numbers()).json()
        state['account'] = acct[0]['hashValue'] if acct else None
        state['client'] = c; state['auth'] = 'ok'
        print('Logged in to Schwab.')
    except Exception as e:
        import traceback; traceback.print_exc()
        state['auth'] = 'error'; state['auth_error'] = str(e)[:300]; print('Schwab login failed:', e)


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(stream_loop()); asyncio.create_task(connect())
    print('ChartDesk helper ready on http://localhost:%d' % PORT)
    yield
    task.cancel()


app = FastAPI(lifespan=lifespan)
# Only ChartDesk itself may call the helper from a browser. With allow_origins=['*'] any website you visit could
# send requests to http://localhost:8787 in the background: read your positions, cancel orders or place them.
# Add other places you open ChartDesk from (e.g. a custom domain) to "allowed_origins" in config.json.
ALLOWED_ORIGINS = {'tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost',
                   'http://localhost:1420', 'http://127.0.0.1:1420', 'https://boss303sp2-bit.github.io'}


def _allowed(origin):
    extra = set((CFG or {}).get('allowed_origins', []))
    own = {f'http://localhost:{PORT}', f'http://127.0.0.1:{PORT}'}
    return origin in ALLOWED_ORIGINS or origin in extra or origin in own


app.add_middleware(CORSMiddleware, allow_origin_regex='.*', allow_methods=['*'], allow_headers=['*'])


@app.middleware('http')
async def origin_guard(request, call_next):
    """Refuse browser requests from any other website (no Origin header = a script on this PC, allowed)."""
    origin = request.headers.get('origin')
    if origin and not _allowed(origin):
        return JSONResponse({'error': f'origin {origin} not allowed (add it to allowed_origins in config.json)'}, status_code=403)
    return await call_next(request)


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


async def _history(symbol: str, days: int = 5, freq: str = '1m'):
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

_hist_cache = {}
@app.get('/history')
async def history(symbol: str, days: int = 5, freq: str = '1m'):
    """Cached for 20 s, and retried when Schwab says "too many requests" (it allows about 120 calls a minute)."""
    if state['client'] is None: return JSONResponse({'error': 'not logged in to Schwab yet', 'bars': []}, status_code=503)
    key = (symbol, days, freq); hit = _hist_cache.get(key)
    if hit and time.time() - hit[0] < 20: return hit[1]
    out = {'bars': []}
    for attempt in range(4):
        try:
            out = await _history(symbol, days, freq)
        except Exception as e:
            print('history', symbol, freq, 'failed:', e); out = {'bars': [], 'error': str(e)[:200]}
        if out.get('bars') or attempt == 3: break
        await asyncio.sleep(1.5 * (attempt + 1))
    if out.get('bars'): _hist_cache[key] = (time.time(), out)
    return out


@app.get('/status')
async def status():
    """What the stream and the Schwab login are doing, so the app can show it."""
    return {**state['stats'], 'symbols': sorted(state['symbols']), 'auth': state['auth'], 'auth_error': state['auth_error'], 'has_config': bool(CFG)}


@app.get('/bot-feed')
async def bot_feed():
    """Reads the alert bot's logs/bot_feed.json (levels, gamma, bias) if it's running on this same
    computer. Point 'bot_feed_path' in config.json at the bot's bot_feed.json (its logs/ folder),
    e.g. "C:/Users/you/bit-bot/logs/bot_feed.json" or "/Users/you/bit-bot/logs/bot_feed.json".
    Not configured, or the bot isn't running, both come back as ok: false rather than an error -
    the chart just shows nothing extra until it's set up."""
    path = (CFG or {}).get('bot_feed_path')
    if not path:
        return {'ok': False, 'error': 'bot_feed_path not set in config.json'}
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        return {'ok': False, 'error': f'no file at {path} yet (is the bot running?)'}
    except Exception as e:
        return {'ok': False, 'error': f'could not read bot_feed.json: {e}'}
    return {'ok': True, **data}


@app.post('/setup')
async def setup(body: dict):
    """Save your Schwab app key / secret from the app, then log in."""
    cfg = {'app_key': str(body.get('app_key', '')).strip(), 'app_secret': str(body.get('app_secret', '')).strip(), 'callback_url': str(body.get('callback_url') or 'https://127.0.0.1:8182').strip()}
    if not cfg['app_key'] or not cfg['app_secret']: return JSONResponse({'ok': False, 'error': 'App key and secret are both needed.'}, status_code=400)
    json.dump(cfg, open(CFG_PATH, 'w'), indent=2)
    if os.path.exists(TOKEN_PATH): os.remove(TOKEN_PATH)  # a token belongs to one app key
    asyncio.create_task(connect()); return {'ok': True}


@app.get('/old')
async def old_setup():
    """Is there a config.json from the standalone helper we could use?"""
    d = _find_old()
    if not d or os.path.abspath(d) == os.path.abspath(DATA): return {'found': False}
    try: same = json.load(open(os.path.join(d, 'config.json'), encoding='utf-8')) == CFG
    except Exception: same = False
    return {'found': True, 'folder': d, 'token': os.path.exists(os.path.join(d, 'token.json')), 'same': same}


@app.post('/import-old')
async def import_old():
    """Use the key, secret, callback URL (and saved login) from the standalone helper's folder."""
    d = _find_old()
    if not d: return JSONResponse({'ok': False, 'error': 'No config.json from the old helper found in Downloads, Desktop or Documents.'}, status_code=404)
    shutil.copy(os.path.join(d, 'config.json'), CFG_PATH)
    if os.path.exists(os.path.join(d, 'token.json')): shutil.copy(os.path.join(d, 'token.json'), TOKEN_PATH)
    elif os.path.exists(TOKEN_PATH): os.remove(TOKEN_PATH)
    asyncio.create_task(connect()); return {'ok': True, 'folder': d}


@app.post('/login')
async def login():
    """Log in again (opens Schwab's login page in your browser)."""
    if state['auth'] in ('login', 'starting') and not state['auth_error']: return {'ok': True}
    if os.path.exists(TOKEN_PATH) and state['auth'] == 'error':
        try: os.remove(TOKEN_PATH)
        except OSError: pass
    asyncio.create_task(connect()); return {'ok': True}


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


@app.put('/order/{order_id}')
async def replace(order_id: int, body: dict):
    """Move a working limit order to a new price (Schwab cancels it and places the replacement)."""
    try:
        sym, qty, lim, side = body['symbol'], int(body['qty']), float(body['limit']), body['side']
        o = option_buy_to_open_limit(sym, qty, f'{lim:.2f}') if side == 'BUY_TO_OPEN' else option_sell_to_close_limit(sym, qty, f'{lim:.2f}')
        r = await state['client'].replace_order(state['account'], order_id, o)
        ok = r.status_code in (200, 201)
        return {'ok': ok, 'error': None if ok else r.text[:300]}
    except Exception as e:
        return JSONResponse({'ok': False, 'error': str(e)}, status_code=400)


@app.websocket('/stream')
async def stream(ws: WebSocket):
    origin = ws.headers.get('origin')
    if origin and not _allowed(origin):
        await ws.close(code=1008); return
    await ws.accept(); state['sockets'].add(ws)
    try:
        while True:
            m = json.loads(await ws.receive_text())
            if m.get('action') == 'subscribe':
                try:
                    await subscribe(m.get('symbols', []))
                except Exception as e:  # stream not ready yet: the symbols are kept and subscribed when it reconnects
                    print('subscribe later:', e)
    except WebSocketDisconnect:
        state['sockets'].discard(ws)
    except Exception as e:
        print('app socket closed:', e); state['sockets'].discard(ws)


if __name__ == '__main__':
    # The Schwab login starts a small redirect server in a child process; a packaged .exe must hand
    # that child off here instead of parsing it as normal arguments.
    import multiprocessing
    multiprocessing.freeze_support()
    ap = argparse.ArgumentParser(); ap.add_argument('--port', type=int, default=8787); ap.add_argument('--debug', action='store_true'); ap.add_argument('--host', default='127.0.0.1', help='use 0.0.0.0 to reach it from your phone (e.g. over Tailscale)')
    ap.add_argument('--parent-pid', type=int, default=0, help='quit when this process (the ChartDesk app) exits')
    a, _ = ap.parse_known_args(); DEBUG = a.debug; PORT = a.port
    if a.parent_pid and os.name == 'nt':
        def watch_parent(pid):
            import ctypes
            k = ctypes.windll.kernel32; h = k.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
            if h: k.WaitForSingleObject(h, 0xFFFFFFFF)
            os._exit(0)
        threading.Thread(target=watch_parent, args=(a.parent_pid,), daemon=True).start()
    uvicorn.run(app, host=a.host, port=a.port)
