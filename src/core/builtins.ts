// Built-in scripts (editable in the Script editor; "Restore default" brings these back).
// Colour inputs left empty ('') follow the chart theme: black on light charts, white on dark.

const QUANT = `// @name Quant Levels
// Levels box: one per line.  6850: label  draws a line.  6840-6845: label  draws a zone.
// Lines after the first --- are buy zones, after the second --- sell zones.
const shift = input.int('shift', 75, { label: 'Price labels right position (bars)', min: 0, max: 500 });
const vshift = input.float('level_shift', 0, { label: 'Vertical level shift', step: 0.1 });
const cLine = input.color('d_col1', '#2196f3', { label: 'Lines', group: 'Levels' });
const cGray = input.color('d_col0', 'rgba(120,123,134,0.2)', { label: 'Gray zone', group: 'Levels' });
const cBuy = input.color('d_col2', 'rgba(76,175,80,0.2)', { label: 'Buy zone', group: 'Levels' });
const cSell = input.color('d_col3', 'rgba(242,54,69,0.2)', { label: 'Sell zone', group: 'Levels' });
const text = input.text('levels', '', { label: 'Levels', area: true, group: 'Levels' });
const auto = input.bool('auto', true, { label: "Auto-fill from the bot (turn off to edit 'Levels' by hand)", group: 'Levels' });
void auto; // read by botfeed.ts from outside the script, not used here - this just shows the toggle

if (n) {
  const solid = (c) => c.replace(/rgba\\(([^,]+),([^,]+),([^,]+),[^)]+\\)/, 'rgb($1,$2,$3)');
  const x = future(shift), x0 = time[0], x1 = future(1);
  text.split(/\\r?\\n---/).slice(0, 3).forEach((set, g) => {
    for (const row of set.split(/\\r?\\n/)) {
      const at = row.indexOf(':'), numText = (at < 0 ? row : row.slice(0, at)).trim(), label_ = at < 0 ? '' : row.slice(at + 1).trim();
      if (!numText || numText.startsWith('-')) continue;
      const nums = numText.split('-').map((s) => parseFloat(s));
      if (nums.some(isNaN)) continue;
      if (nums.length === 1 && g === 0) {
        const p = nums[0] + vshift;
        hline(p, { color: cLine, title: label_ });
        if (label_) label(x, p, label_, { color: cLine, style: 'down' });
      } else if (nums.length === 2) {
        const lo = nums[0] + vshift, hi = nums[1] + vshift, c = g === 0 ? cGray : g === 1 ? cBuy : cSell;
        box(x0, hi, x1, lo, { fill: c, extend: 'both' });
        hline(lo, { color: solid(c), width: 0, title: label_ }); hline(hi, { color: solid(c), width: 0 });
        if (label_) label(x, lo, label_, { color: solid(c), style: 'down' });
      }
    }
  });
}
`;

const FIVE = `// @name 5-Day MA + Daily SMAs
// 5DMA (Brian Shannon): SMA length = days x (minutes per trading day / chart minutes).
// Daily SMAs: classic SMA of the last N daily closes; today's forming close counts as the newest value.
const market = input.choice('market', ['Stocks', 'Futures', 'Crypto', 'Custom'], 'Stocks', { label: 'Market (5DMA)' });
const customMin = input.int('custom_minutes', 390, { label: 'Minutes per trading day (Custom)', min: 60, max: 1440 });
const days = input.int('days', 5, { label: 'Shannon MA days', min: 1, max: 50 });
const show5 = input.bool('show_5dma', true, { label: 'Show 5DMA (Shannon)' });
const c5 = input.color('c5', '#2962ff', { label: '5DMA colour' });
const show = { 20: input.bool('show_20', true, { label: 'Daily 20 SMA' }), 50: input.bool('show_50', true, { label: 'Daily 50 SMA' }), 100: input.bool('show_100', true, { label: 'Daily 100 SMA' }), 200: input.bool('show_200', true, { label: 'Daily 200 SMA' }) };
const col = { 20: input.color('c20', '#089981', { label: '20 colour' }), 50: input.color('c50', '#ff9800', { label: '50 colour' }), 100: input.color('c100', '#9c27b0', { label: '100 colour' }), 200: input.color('c200', '#f23645', { label: '200 colour' }) };
const wid = { 20: 1, 50: 2, 100: 1, 200: 2 };

const minutes = market === 'Futures' ? 1380 : market === 'Crypto' ? 1440 : market === 'Custom' ? customMin : 390;
let len = tf >= 604800 ? 1 : tf >= 86400 ? days : Math.round(days * minutes * 60 / tf);
len = Math.max(1, Math.min(len, n || 1));
if (show5) plot('5DMA', ta.sma(close, len), { color: c5, width: 2 });

if (tf >= 86400 && tf < 604800) {
  for (const N of [20, 50, 100, 200]) if (show[N]) plot('SMA ' + N, ta.sma(close, N), { color: col[N], width: wid[N] });
} else if (tf < 86400 && n) {
  // completed daily closes before each bar's day, plus that bar's close as today's forming value
  const D = daily, dk = D.map((b) => Math.floor(b.time / 86400)), ps = [0];
  for (const b of D) ps.push(ps[ps.length - 1] + b.close);
  const idx = []; let j = 0;
  for (let i = 0; i < n; i++) { const k = Math.floor(time[i] / 86400); while (j < D.length && dk[j] < k) j++; idx.push(j); }
  for (const N of [20, 50, 100, 200]) {
    if (!show[N]) continue;
    plot('SMA ' + N, close.map((c, i) => idx[i] >= N - 1 ? (c + ps[idx[i]] - ps[idx[i] - (N - 1)]) / N : null), { color: col[N], width: wid[N] });
  }
}
`;

const FRACTAL = `// @name Fractal Model + PO3 HTF Candles
// HTF candles are built from the chart bars, so Automatic pairing works on any timeframe.
const G1 = 'Fractal Model', G2 = 'Components', G3 = 'Projections', G4 = 'HTF Candles (PO3)', G5 = 'Time Filters (New York)', G6 = 'Info Table', G7 = 'Alerts';
const SZ = { tiny: 9, small: 11, normal: 14 };
const modelMode = input.choice('model_mode', ['Automatic', 'Custom'], 'Automatic', { label: 'Timeframe pairing', group: G1 });
const customHtf = input.choice('custom_htf', ['15m', '30m', '1H', '4H', '1D', '1W'], '1H', { label: 'Custom HTF', group: G1 });
const anchorName = input.choice('session_anchor', ['Futures (18:00 NY)', 'Midnight NY', 'UTC'], 'Futures (18:00 NY)', { label: 'HTF candle open', group: G1 });
const histCount = input.int('hist_count', 1, { label: 'History (previous setups)', min: 0, max: 40, group: G1 });
const biasMode = input.choice('bias_mode', ['Neutral', 'Bullish', 'Bearish', 'Automatic'], 'Neutral', { label: 'Bias', group: G1 });
const earlyCisd = input.bool('early_cisd', false, { label: 'Early CISD (confirm during C2)', group: G1 });

const showLabels = input.bool('show_labels', true, { label: 'C2 / C4 labels', group: G2 });
const lblGray = input.color('lbl_gray', '#787b86', { label: 'Valid', group: G2 });
const consolCol = input.color('consol_col', '#ff9800', { label: 'Slowdown', group: G2 });
const failCol = input.color('fail_col', '#f23645', { label: 'Failed', group: G2 });
const lblSize = SZ[input.choice('lbl_size', ['tiny', 'small', 'normal'], 'tiny', { label: 'Label size', group: G2 })];
const showC1 = input.bool('show_c1_liq', true, { label: 'Candle 1 liquidity sweep', group: G2 });
const c1Col = input.color('c1_col', '', { label: 'Sweep colour', group: G2 });
const showCisd = input.bool('show_cisd', true, { label: 'CISD', group: G2 });
const cisdBull = input.color('cisd_bull', '#2962ff', { label: 'CISD bullish', group: G2 });
const cisdBear = input.color('cisd_bear', '#2962ff', { label: 'CISD bearish', group: G2 });
const cisdWidth = input.int('cisd_width', 1, { label: 'CISD width', min: 1, max: 4, group: G2 });
const showEq = input.bool('show_eq', true, { label: 'C2 equilibrium', group: G2 });
const eqCol = input.color('eq_col', '', { label: 'Equilibrium colour', group: G2 });
const showPrevEq = input.bool('show_prev_eq', false, { label: 'Previous candle EQ', group: G2 });
const prevEqCol = input.color('prev_eq_col', '#787b86', { label: 'Previous EQ colour', group: G2 });
const showTs = input.bool('show_ts', true, { label: 'T-Spot', group: G2 });
const tsBull = input.color('ts_bull', 'rgba(76,175,80,0.2)', { label: 'T-Spot bullish', group: G2 });
const tsBear = input.color('ts_bear', 'rgba(120,123,134,0.2)', { label: 'T-Spot bearish', group: G2 });
const showFl = input.bool('show_fl', false, { label: 'Formation liquidity', group: G2 });
const flCol = input.color('fl_col', '#787b86', { label: 'Formation liquidity colour', group: G2 });
const showProt = input.bool('show_prot', false, { label: 'Protected swing', group: G2 });
const protCol = input.color('prot_col', '#089981', { label: 'Protected swing colour', group: G2 });

const showProj = input.bool('show_proj', true, { label: 'Show projections', group: G3 });
const projLatest = input.bool('proj_latest', true, { label: 'Newest setup only', group: G3 });
const projCol = input.color('proj_col', '', { label: 'Projection colour', group: G3 });
const projWicks = input.choice('proj_anchor', ['Wicks', 'Bodies'], 'Wicks', { label: 'Anchor', group: G3 }) === 'Wicks';
const projLevels = input.text('proj_str', '-1, -2, -2.5, -4, -4.5', { label: 'Levels (comma separated, max 8)', group: G3 }).split(',').map((s) => s.trim()).filter((s) => s !== '').map(Number).filter((v) => !isNaN(v)).slice(0, 8);
const projLen = input.int('proj_len', 3, { label: 'Tick length (bars)', min: 1, max: 50, group: G3 });
const projLbl = SZ[input.choice('proj_lbl_size', ['tiny', 'small', 'normal'], 'tiny', { label: 'Label size', group: G3 })];

const showHtf = input.bool('show_htf', true, { label: 'Show HTF candles', group: G4 });
const htfCount = input.int('htf_count', 4, { label: 'Number of candles', min: 1, max: 40, group: G4 });
const htfOffset = input.int('htf_offset', 10, { label: 'Offset from price (bars)', min: 1, max: 200, group: G4 });
const htfWidth = input.int('htf_width', 2, { label: 'Candle width (bars)', min: 1, max: 10, group: G4 });
const htfGap = input.int('htf_gap', 1, { label: 'Space between candles', min: 0, max: 5, group: G4 });
const bullBody = input.color('bull_body', '#4caf50', { label: 'Body up', group: G4 });
const bearBody = input.color('bear_body', '', { label: 'Body down', group: G4 });
const bullBorder = input.color('bull_border', '', { label: 'Border up', group: G4 });
const bearBorder = input.color('bear_border', '', { label: 'Border down', group: G4 });
const wickCol = input.color('wick_col', '', { label: 'Wick', group: G4 });
const showHtfTime = input.bool('show_htf_time', false, { label: 'Time labels', group: G4 });
const htfTimeCol = input.color('htf_time_col', '#787b86', { label: 'Time label colour', group: G4 });
const showHtfOpen = input.bool('show_htf_open', true, { label: 'HTF open line', group: G4 });
const htfOpenCol = input.color('htf_open_col', '', { label: 'HTF open colour', group: G4 });
const showRng = input.bool('show_rng', false, { label: 'HTF range lines', group: G4 });
const rngCol = input.color('rng_col', '#787b86', { label: 'Range colour', group: G4 });
const rngType = input.choice('rng_type', ['Both', 'High / Low', 'Equilibrium'], 'Both', { label: 'Range drawing type', group: G4 });
const rngCount = input.int('rng_count', 6, { label: 'Range lines: candles back', min: 1, max: 40, group: G4 });
const showTrace = input.bool('show_trace', false, { label: 'Trace lines (H / L)', group: G4 });
const traceCol = input.color('trace_col', '#787b86', { label: 'Trace colour', group: G4 });
const showSep = input.bool('show_sep', true, { label: 'HTF separators', group: G4 });
const sepCol = input.color('sep_col', 'rgba(120,123,134,0.4)', { label: 'Separator colour', group: G4 });
const sepMax = input.int('sep_max', 4, { label: 'Separators to show', min: 1, max: 100, group: G4 });

const useTf = input.bool('use_tf', false, { label: 'Apply time filter', group: G5 });
const f1On = input.bool('f1_on', true, { label: 'Filter 1 on', group: G5 });
const f1 = input.text('f1_sess', '02:00-05:00', { label: 'Filter 1', group: G5 });
const f2On = input.bool('f2_on', true, { label: 'Filter 2 on', group: G5 });
const f2 = input.text('f2_sess', '08:00-11:00', { label: 'Filter 2', group: G5 });
const f3On = input.bool('f3_on', false, { label: 'Filter 3 on', group: G5 });
const f3 = input.text('f3_sess', '13:30-16:00', { label: 'Filter 3', group: G5 });

const showTable = input.bool('show_table', true, { label: 'Show table', group: G6 });
const tblPos = input.choice('tbl_pos', ['top_right', 'middle_right', 'bottom_right', 'top_left', 'middle_left', 'bottom_left', 'top_center', 'bottom_center'], 'middle_right', { label: 'Position', group: G6 });
const tblText = input.color('tbl_text', '', { label: 'Text', group: G6 });
const tblBg = input.color('tbl_bg', 'rgba(0,0,0,0)', { label: 'Background', group: G6 });
const tblBorder = input.color('tbl_border', '', { label: 'Border', group: G6 });

const alrCisd = input.bool('alr_cisd', true, { label: 'Fractal Model CISD', group: G7 });
const alrEarly = input.bool('alr_early', false, { label: 'Early CISD', group: G7 });
const alrFail = input.bool('alr_fail', false, { label: 'Setup failed', group: G7 });
const alrProt = input.bool('alr_prot', false, { label: 'Protected swing', group: G7 });

// ---------------- timeframes and HTF periods ----------------
const chartSec = tf;
let htfSec = 3600, isMonthly = false;
if (modelMode === 'Automatic') {
  if (chartSec <= 60) htfSec = 900; else if (chartSec <= 180) htfSec = 1800; else if (chartSec <= 300) htfSec = 3600;
  else if (chartSec <= 900) htfSec = 14400; else if (chartSec <= 3600) htfSec = 86400; else if (chartSec <= 14400) htfSec = 604800;
  else { htfSec = 2629800; isMonthly = true; }
} else htfSec = { '15m': 900, '30m': 1800, '1H': 3600, '4H': 14400, '1D': 86400, '1W': 604800 }[customHtf];
const modelValid = htfSec > chartSec;
const anchor = anchorName.startsWith('Futures') ? 0 : anchorName.startsWith('Midnight') ? 1 : 2;
const p2 = (v) => (v < 10 ? '0' : '') + v;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const tfName = (s) => s < 3600 ? Math.round(s / 60) + 'm' : s < 86400 ? Math.round(s / 3600) + 'H' : s < 604800 ? Math.round(s / 86400) + 'D' : s < 2419200 ? Math.round(s / 604800) + 'W' : '1M';
const model = tfName(chartSec) + '-' + (isMonthly ? '1M' : tfName(htfSec)) + ' Model';

function shifted(t) { const z = nyTime(t); return { u: z.utc, off: z.off, sh: anchor === 2 ? 0 : anchor === 0 ? z.off - 64800 : z.off }; }
function periodKey(t) {
  const z = shifted(t), s = z.u + z.sh;
  if (isMonthly) { const d = new Date(s * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }
  if (htfSec < 86400) return Math.floor(s / htfSec);
  const day = Math.floor(s / 86400);
  return htfSec === 86400 ? day : Math.floor((day + 3) / 7);
}
function periodEnd(t) {
  const z = shifted(t), s = z.u + z.sh, day = Math.floor(s / 86400);
  if (isMonthly) return NaN;
  let e;
  if (htfSec < 86400) e = (Math.floor(s / htfSec) + 1) * htfSec;
  else if (htfSec === 86400) e = (day + 1) * 86400;
  else { const monday = day - ((day + 3) % 7); e = (monday + 7) * 86400; if (anchor === 0) e = (monday + 4) * 86400 + 82800; }
  if (anchor === 0 && htfSec <= 86400) e = Math.min(e, day * 86400 + 82800);
  return e - z.sh;
}
function candleTime(t) {
  const z = shifted(t), local = anchor === 2 ? z.u : z.u + z.off;
  if (isMonthly) return MON[new Date((z.u + z.sh) * 1000).getUTCMonth()];
  if (htfSec < 86400) { const sod = ((local % 86400) + 86400) % 86400; return p2(Math.floor(sod / 3600)) + ':' + p2(Math.floor((sod % 3600) / 60)); }
  let d = Math.floor((z.u + z.sh) / 86400); if (anchor === 0) d += 1;
  if (htfSec === 86400) return DOW[(d + 4) % 7];
  const dt = new Date(d * 86400000); return p2(dt.getUTCMonth() + 1) + '/' + p2(dt.getUTCDate());
}
function inSess(t, spec) {
  const m = /(\\d{1,2}):?(\\d{2})\\s*-\\s*(\\d{1,2}):?(\\d{2})/.exec(spec); if (!m) return false;
  const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4], z = nyTime(t), x = z.h * 60 + z.m;
  return a <= b ? x >= a && x < b : x >= a || x < b;
}

// ---------------- drawing helpers ----------------
const hide = (o) => { if (o) o.hidden = true; };
const keep = (s, o) => { if (o && s) s.objs.push(o); return o; };
const nLine = (s, x1, y1, x2, y2, c, st, w) => [x1, y1, x2, y2].every(isFinite) ? keep(s, line(x1, y1, x2, y2, { color: c, style: st || 'solid', width: w || 1 })) : null;
const nLabel = (s, x, y, txt, c, st, size) => isFinite(x) && isFinite(y) ? keep(s, label(x, y, txt, { color: c, style: st, size })) : null;

// ---------------- setups ----------------
const newSetup = (dir) => ({ dir, state: -1, phase: 0, consol: false, prot: false, fl1Done: false, fl2Done: false, c4Invalid: false, objs: [], proj: [] });
let bullS = newSetup(1), bearS = newSetup(-1);
const hist = [];
const stateCol = (s) => s.state === 2 ? failCol : s.consol ? consolCol : lblGray;
const recolorAll = (s) => { for (const l of [s.lC2, s.lC4]) if (l) l.color = stateCol(s); };
const clearProj = (s) => { s.proj.forEach(hide); s.proj = []; };
function resetSetup(dir) {
  const old = dir === 1 ? bullS : bearS;
  if (projLatest) clearProj(old);
  if (old.objs.length) { hist.push(old); while (hist.length > histCount) hist.shift().objs.forEach(hide); }
  const s = newSetup(dir); if (dir === 1) bullS = s; else bearS = s; return s;
}
const R = []; const ri = (k) => R[R.length - 1 - k];
let C = null;
function loadCandles(s, k1, k2) {
  const a = ri(k1), bull = s.dir === 1, b = k2 >= 0 ? ri(k2) : C;
  s.k1H = a.h; s.k1L = a.l; s.k1HT = a.ht; s.k1LT = a.lt;
  s.k2O = b.o; s.k2H = b.h; s.k2L = b.l; s.k2C = b.c; s.k2T = b.t; s.k2HT = b.ht; s.k2LT = b.lt;
  s.cisdLevel = bull ? b.lro : b.hro; s.cisdWick = bull ? b.lrw : b.hrw; s.cisdStart = bull ? b.lrt : b.hrt; s.sweepT = bull ? b.slt : b.sht;
  s.ext = bull ? s.k2L : s.k2H; s.extT = bull ? s.k2LT : s.k2HT;
}
function activate(s, now) {
  const bull = s.dir === 1; s.state = 1;
  if (showLabels) s.lC2 = nLabel(s, s.extT, s.ext, 'C2', stateCol(s), bull ? 'up' : 'down', lblSize);
  if (showCisd) s.lnCisd = nLine(s, s.cisdStart, s.cisdLevel, s.cisdT + 3 * chartSec, s.cisdLevel, bull ? cisdBull : cisdBear, 'solid', cisdWidth);
  if (showC1 && isFinite(s.sweepT)) { const y = bull ? s.k1L : s.k1H; s.lnC1 = nLine(s, bull ? s.k1LT : s.k1HT, y, s.sweepT, y, c1Col, 'solid', 1); }
  if (projLatest) clearProj(bull ? bearS : bullS);
  if (showProj) {
    let base = projWicks ? s.cisdWick : s.cisdLevel; if (!isFinite(base)) base = s.cisdLevel;
    for (const lv of projLevels) { const y = base + (s.ext - base) * lv; s.proj.push(nLine(s, s.cisdT, y, s.cisdT + projLen * chartSec, y, projCol, 'solid', 1), nLabel(s, s.cisdT, y, String(lv), projCol, 'right', projLbl)); }
  }
  if (showFl) {
    const f1 = bull ? s.k1H : s.k1L, f2 = bull ? s.k2H : s.k2L;
    s.lnFl1 = nLine(s, bull ? s.k1HT : s.k1LT, f1, now, f1, flCol, 'dotted', 1);
    s.lnFl2 = nLine(s, bull ? s.k2HT : s.k2LT, f2, now, f2, flCol, 'dotted', 1);
    if (bull ? s.k2H > s.k1H : s.k2L < s.k1L) { s.fl1Done = true; if (s.lnFl1) s.lnFl1.x2 = bull ? s.k2HT : s.k2LT; }
  }
}
function failSetup(s) {
  s.state = 2;
  for (const k of ['lnEq', 'lnC1', 'lnProt', 'lProt', 'bxT', 'bxT4', 'lnEq4', 'lC4']) { hide(s[k]); s[k] = null; }
  clearProj(s); recolorAll(s);
  if (s.lC2) { s.lC2.text = 'XC2'; s.lC2.color = failCol; }
}
function advance(s, t) {
  if (s.state !== 0 && s.state !== 1) return;
  const bull = s.dir === 1;
  if (s.phase === 2) {
    const ok = bull ? (s.k2L < s.k1L && s.k2C > s.k1L) : (s.k2H > s.k1H && s.k2C < s.k1H);
    if (!ok) { if (s.state === 1) failSetup(s); else s.state = -1; return; }
    s.phase = 3; s.k3T = t;
  } else if (s.phase === 3) {
    if (s.state === 0) { s.state = -1; return; }
    s.k3Mid = (C.h + C.l) / 2;
    if (bull ? C.h <= s.k2H : C.l >= s.k2L) { s.consol = true; recolorAll(s); }
    s.phase = 4; s.k4T = t;
  } else if (s.phase === 4) { s.phase = 5; s.state = 3; }
}
const ev = {};
function maintain(s, t, h, l, c) {
  if (s.state !== 1 || s.phase > 4) return;
  const bull = s.dir === 1;
  if (bull ? l < s.ext : h > s.ext) { failSetup(s); ev[bull ? 'bullFail' : 'bearFail'] = true; return; }
  if (s.phase === 2) { s.k2O = C.o; s.k2H = C.h; s.k2L = C.l; s.k2C = C.c; s.k2HT = C.ht; s.k2LT = C.lt; }
  const right = t + chartSec, fill = bull ? tsBull : tsBear;
  if (s.phase === 3 && isFinite(s.k3T)) {
    if (!isFinite(s.k3O)) s.k3O = C.o;
    const mid = (s.k2H + s.k2L) / 2, top = Math.max(s.k3O, mid), bot = Math.min(s.k3O, mid), y = bull ? bot : top;
    if (showTs) { if (!s.bxT) s.bxT = keep(s, box(s.k3T, top, right, bot, { fill })); else Object.assign(s.bxT, { x1: s.k3T, top, x2: right, bottom: bot }); }
    if (showEq) { if (!s.lnEq) s.lnEq = nLine(s, s.k3T, y, right, y, eqCol, 'dotted', 1); else Object.assign(s.lnEq, { x1: s.k3T, y1: y, x2: right, y2: y }); }
  }
  if (s.phase === 4 && isFinite(s.k4T) && isFinite(s.k3Mid) && !s.c4Invalid) {
    if (!isFinite(s.k4O)) s.k4O = C.o;
    const top = Math.max(s.k4O, s.k3Mid), bot = Math.min(s.k4O, s.k3Mid), y = bull ? bot : top;
    if (showTs) { if (!s.bxT4) s.bxT4 = keep(s, box(s.k4T, top, right, bot, { fill })); else Object.assign(s.bxT4, { x1: s.k4T, top, x2: right, bottom: bot }); }
    if (showEq) { if (!s.lnEq4) s.lnEq4 = nLine(s, s.k4T, y, right, y, eqCol, 'dotted', 1); else Object.assign(s.lnEq4, { x1: s.k4T, y1: y, x2: right, y2: y }); }
    if (showLabels && !s.lC4) s.lC4 = nLabel(s, s.k4T + 2 * chartSec, y, 'C4', stateCol(s), bull ? 'up' : 'down', lblSize);
    if (bull ? c < bot : c > top) {
      s.c4Invalid = true;
      if (s.lC4) { s.lC4.text = 'XC4'; s.lC4.color = failCol; }
      if (s.lnEq4) s.lnEq4.color = failCol;
      hide(s.bxT4); s.bxT4 = null;
    }
  }
  if (s.lnFl1 && !s.fl1Done) { const y = bull ? s.k1H : s.k1L; s.lnFl1.x2 = t; s.lnFl1.y2 = y; if (bull ? h > y : l < y) s.fl1Done = true; }
  if (s.lnFl2 && !s.fl2Done) { const y = bull ? s.k2H : s.k2L; Object.assign(s.lnFl2, { x1: bull ? s.k2HT : s.k2LT, y1: y, x2: t, y2: y }); if (s.phase >= 3 && (bull ? h > y : l < y)) s.fl2Done = true; }
  if (showProt && s.phase >= 3 && !s.prot && (bull ? h > s.k2H : l < s.k2L)) {
    s.prot = true; ev[bull ? 'bullProt' : 'bearProt'] = true;
    s.lnProt = nLine(s, s.extT, s.ext, t, s.ext, protCol, 'solid', 1); s.lProt = nLabel(s, t, s.ext, 'Protected', protCol, 'left', 9);
  }
  if (s.lnProt) { s.lnProt.x2 = t; if (s.lProt) s.lProt.x = t; }
}

// ---------------- bar loop ----------------
let curKey = NaN, autoBias = 0, prevBear = false, prevBull = false;
let bearRunOpen = NaN, bearRunHigh = NaN, bearRunT = NaN, bullRunOpen = NaN, bullRunLow = NaN, bullRunT = NaN;
const seps = []; let prevEqLine = null;
const allowBull = () => biasMode === 'Neutral' || biasMode === 'Bullish' || (biasMode === 'Automatic' && autoBias >= 0);
const allowBear = () => biasMode === 'Neutral' || biasMode === 'Bearish' || (biasMode === 'Automatic' && autoBias <= 0);

for (let i = 0; i < n; i++) {
  const t = time[i], o = open[i], h = high[i], l = low[i], c = close[i];
  for (const k in ev) ev[k] = false;
  const timeOK = !useTf || (f1On && inSess(t, f1)) || (f2On && inSess(t, f2)) || (f3On && inSess(t, f3));
  const isBear = c < o, isBull = c > o;
  if (isBear) { if (!prevBear || isNaN(bearRunOpen)) { bearRunOpen = o; bearRunHigh = h; bearRunT = t; } else bearRunHigh = Math.max(bearRunHigh, h); }
  if (isBull) { if (!prevBull || isNaN(bullRunOpen)) { bullRunOpen = o; bullRunLow = l; bullRunT = t; } else bullRunLow = Math.min(bullRunLow, l); }
  prevBear = isBear; prevBull = isBull;

  const key = periodKey(t), rolled = !isNaN(curKey) && key !== curKey;
  if (rolled) { R.push(Object.assign({}, C)); if (R.length > 60) R.shift(); advance(bullS, t); advance(bearS, t); }
  if (isNaN(curKey) || rolled) {
    curKey = key;
    C = { o, h, l, c, t, ht: t, lt: t, lro: bearRunOpen, lrw: bearRunHigh, lrt: bearRunT, lct: NaN, lcok: false, hro: bullRunOpen, hrw: bullRunLow, hrt: bullRunT, hct: NaN, hcok: false, slt: NaN, sht: NaN };
  } else {
    if (h > C.h) { C.h = h; C.ht = t; C.hro = bullRunOpen; C.hrw = bullRunLow; C.hrt = bullRunT; C.hct = NaN; }
    if (l < C.l) { C.l = l; C.lt = t; C.lro = bearRunOpen; C.lrw = bearRunHigh; C.lrt = bearRunT; C.lct = NaN; }
  }
  C.c = c;
  if (isNaN(C.lct) && isFinite(C.lro) && c > C.lro) { C.lct = t; C.lcok = timeOK; }
  if (isNaN(C.hct) && isFinite(C.hro) && c < C.hro) { C.hct = t; C.hcok = timeOK; }
  if (R.length) { const p = ri(0); if (isNaN(C.slt) && l < p.l) C.slt = t; if (isNaN(C.sht) && h > p.h) C.sht = t; }

  if (rolled) {
    if (R.length >= 2) {
      const a = ri(0), b = ri(1);
      if (a.c > b.h) autoBias = 1; else if (a.c < b.l) autoBias = -1;
      else if (a.l < b.l && a.c > b.l) autoBias = 1; else if (a.h > b.h && a.c < b.h) autoBias = -1;
    }
    if (showSep && modelValid) { seps.push(line(t, l, t, h, { color: sepCol, extend: 'both' })); while (seps.length > sepMax) hide(seps.shift()); }
    if (R.length >= 2 && modelValid) {
      const c2 = ri(0), c1 = ri(1);
      const bullSame = (bullS.state === 0 || bullS.state === 1) && bullS.k2T === c2.t;
      if (allowBull() && c2.l < c1.l && c2.c > c1.l && !bullSame && isFinite(c2.lro)) {
        const s = resetSetup(1); loadCandles(s, 1, 0); s.phase = 3; s.k3T = t;
        if (isFinite(c2.lct)) { if (c2.lcok) { s.cisdT = c2.lct; activate(s, t); ev.bullCisd = true; } } else s.state = 0;
      }
      const bearSame = (bearS.state === 0 || bearS.state === 1) && bearS.k2T === c2.t;
      if (allowBear() && c2.h > c1.h && c2.c < c1.h && !bearSame && isFinite(c2.hro)) {
        const s = resetSetup(-1); loadCandles(s, 1, 0); s.phase = 3; s.k3T = t;
        if (isFinite(c2.hct)) { if (c2.hcok) { s.cisdT = c2.hct; activate(s, t); ev.bearCisd = true; } } else s.state = 0;
      }
    }
  }
  if (showPrevEq && modelValid && R.length) {
    const p = ri(0), m = (p.h + p.l) / 2;
    if (rolled || !prevEqLine) { hide(prevEqLine); prevEqLine = line(C.t, m, t, m, { color: prevEqCol, style: 'dashed' }); }
    else { prevEqLine.x2 = t; prevEqLine.y1 = prevEqLine.y2 = m; }
  }
  if (earlyCisd && modelValid && R.length && timeOK) {
    const p = ri(0);
    const bullSame = (bullS.state === 1 || bullS.state === 0) && bullS.k2T === C.t;
    if (allowBull() && !bullSame && C.l < p.l && c > p.l && C.lct === t && isFinite(C.lro)) { const s = resetSetup(1); loadCandles(s, 0, -1); s.phase = 2; s.cisdT = t; activate(s, t); ev.bullEarly = true; }
    const bearSame = (bearS.state === 1 || bearS.state === 0) && bearS.k2T === C.t;
    if (allowBear() && !bearSame && C.h > p.h && c < p.h && C.hct === t && isFinite(C.hro)) { const s = resetSetup(-1); loadCandles(s, 0, -1); s.phase = 2; s.cisdT = t; activate(s, t); ev.bearEarly = true; }
  }
  if (bullS.state === 0) { if (l < bullS.ext) bullS.state = -1; else if (c > bullS.cisdLevel) { if (timeOK) { bullS.cisdT = t; activate(bullS, t); ev.bullCisd = true; } else bullS.state = -1; } }
  if (bearS.state === 0) { if (h > bearS.ext) bearS.state = -1; else if (c < bearS.cisdLevel) { if (timeOK) { bearS.cisdT = t; activate(bearS, t); ev.bearCisd = true; } else bearS.state = -1; } }
  maintain(bullS, t, h, l, c); maintain(bearS, t, h, l, c);

  if (i === n - 1) {
    if (alrCisd && ev.bullCisd) alert('bull_cisd', model + ': Bullish Fractal Model CISD');
    if (alrCisd && ev.bearCisd) alert('bear_cisd', model + ': Bearish Fractal Model CISD');
    if (alrEarly && ev.bullEarly) alert('bull_early', model + ': Bullish early CISD (C2)');
    if (alrEarly && ev.bearEarly) alert('bear_early', model + ': Bearish early CISD (C2)');
    if (alrFail && ev.bullFail) alert('bull_fail', model + ': Bullish setup failed');
    if (alrFail && ev.bearFail) alert('bear_fail', model + ': Bearish setup failed');
    if (alrProt && ev.bullProt) alert('bull_prot', model + ': Bullish protected swing');
    if (alrProt && ev.bearProt) alert('bear_prot', model + ': Bearish protected swing');
  }
}

// ---------------- PO3 HTF candles, right of price ----------------
if (n && C && showHtf && modelValid) {
  const nDone = Math.min(htfCount - 1, R.length), total = nDone + 1, P = [];
  let lastWick = NaN, lastRight = NaN;
  for (let i = 0; i < total; i++) {
    const k = i < total - 1 ? ri(nDone - 1 - i) : C;
    const slot = htfOffset + i * (htfWidth + htfGap), left = future(slot), right = future(slot + htfWidth), mid = (left + right) / 2, up = k.c >= k.o;
    let bTop = Math.max(k.o, k.c), bBot = Math.min(k.o, k.c); const minBody = (k.h - k.l) * 0.03;
    if (bTop - bBot < minBody) { const mm = (bTop + bBot) / 2; bTop = mm + minBody / 2; bBot = mm - minBody / 2; }
    box(left, bTop, right, bBot, { fill: up ? bullBody : bearBody, border: up ? bullBorder : bearBorder, borderWidth: 1 });
    line(mid, k.h, mid, bTop, { color: wickCol }); line(mid, bBot, mid, k.l, { color: wickCol });
    if (showHtfTime) label(mid, k.h, candleTime(k.t), { color: htfTimeCol, style: 'down', size: 9 });
    lastWick = mid; lastRight = right; P.push({ mid, h: k.h, l: k.l, c: k.c });
  }
  for (let i = 0; i < total - 1; i++) {
    const m = (P[i].h + P[i].l) / 2;
    if (showEq) line(P[i].mid, m, P[i + 1].mid, m, { color: eqCol, style: 'dotted' });
    if (i > 0 && showC1) {
      if (P[i].l < P[i - 1].l && P[i].c > P[i - 1].l) line(P[i].mid, P[i].l, P[i + 1].mid, P[i].l, { color: c1Col });
      else if (P[i].h > P[i - 1].h && P[i].c < P[i - 1].h) line(P[i].mid, P[i].h, P[i + 1].mid, P[i].h, { color: c1Col });
    }
  }
  if (showHtfOpen) line(C.t, C.o, lastRight, C.o, { color: htfOpenCol });
  if (showTrace) { line(C.ht, C.h, lastWick, C.h, { color: traceCol, style: 'dotted' }); line(C.lt, C.l, lastWick, C.l, { color: traceCol, style: 'dotted' }); }
}
if (n && C && showRng && modelValid) {
  const nBack = Math.min(rngCount, R.length + 1);
  for (let k = 0; k < nBack; k++) {
    let x1 = C.t, x2 = time[n - 1] + chartSec, hh = C.h, ll = C.l;
    if (k > 0) { const r = ri(k - 1); x1 = r.t; hh = r.h; ll = r.l; x2 = k === 1 ? C.t : ri(k - 2).t; }
    if (rngType !== 'Equilibrium') { line(x1, hh, x2, hh, { color: rngCol, style: 'dotted' }); line(x1, ll, x2, ll, { color: rngCol, style: 'dotted' }); }
    if (rngType !== 'High / Low') { const m = (hh + ll) / 2; line(x1, m, x2, m, { color: rngCol, style: 'dotted' }); }
  }
}
if (showTable && n) {
  const end = periodEnd(time[n - 1]); let cd = '--:--:--';
  if (isFinite(end)) { let rem = Math.max(0, Math.floor(end - Date.now() / 1000)); const d = Math.floor(rem / 86400); rem -= d * 86400; cd = (d > 0 ? d + 'D ' : '') + p2(Math.floor(rem / 3600)) + ':' + p2(Math.floor((rem % 3600) / 60)) + ':' + p2(rem % 60); }
  const bias = !modelValid ? 'Chart TF too high' : biasMode === 'Automatic' ? 'Bias: Auto (' + (autoBias > 0 ? 'Bullish' : autoBias < 0 ? 'Bearish' : 'Neutral') + ')' : 'Bias: ' + biasMode;
  table([[model], [cd], [bias]], { pos: tblPos, color: tblText, bg: tblBg, border: tblBorder, colors: [[null], [null], [modelValid ? null : failCol]] });
}
`;

const BOT_BIAS = `// @name Bot Bias
// Shows the alert bot's live bias read as a corner table. Filled in automatically from the helper's
// /bot-feed (see server/helper.py and botfeed.ts) - there's nothing to paste here by hand. Needs
// config.json's "bot_feed_path" set to the bot's logs/bot_feed.json (same computer as the bot).
const data = input.text('bias_json', '', { label: '(filled in automatically)', area: true });
const pos = input.choice('pos', ['top_right', 'top_left', 'bottom_right', 'bottom_left'], 'top_right', { label: 'Position' });
const staleMin = input.int('stale_after', 5, { label: 'Warn if older than (minutes)', min: 1, max: 60 });

let j = null;
try { j = data ? JSON.parse(data) : null; } catch (e) { j = null; }

if (!j) {
  table([['Bot Bias'], ['not connected yet']], { pos, color: '#787b86' });
} else {
  const tsMs = j.ts ? new Date(j.ts).getTime() : 0;
  const stale = tsMs && (Date.now() - tsMs) / 60000 > staleMin;
  const rows = [
    ['Bias', j.bias_label + ' (' + (j.bias_score >= 0 ? '+' : '') + j.bias_score + ')'],
    ...(Array.isArray(j.bias_why) ? j.bias_why.slice(0, 4).map((w) => ['', w]) : []),
    ['Updated', (j.ts || '?').replace('T', ' ')],
  ];
  table(rows, { pos, color: stale ? '#f23645' : '' });
  if (stale) label(future(1), close[n - 1], 'Bot feed is stale - is the bot running?', { color: '#f23645' });
}
`;

export const BUILTINS = [
  { id: 'b-fractal', name: 'Fractal Model + PO3 HTF Candles', src: FRACTAL },
  { id: 'b-5dma', name: '5-Day MA + Daily SMAs', src: FIVE },
  { id: 'b-quant', name: 'Quant Levels', src: QUANT },
  { id: 'b-bot-bias', name: 'Bot Bias', src: BOT_BIAS },
];
