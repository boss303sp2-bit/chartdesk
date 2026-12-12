// Pulls the alert bot's levels/gamma/bias from the helper's /bot-feed (written by the bot's own
// write_chartdesk_feed(), read by server/helper.py) and feeds it into any 'Quant Levels' or 'Bot Bias'
// script on the chart, so neither needs a daily copy-paste. Does nothing if bot_feed_path isn't set
// in the helper's config.json, or if the bot isn't running - /bot-feed just answers {ok: false} then.
import { app, bump } from './app';
import { S } from './script';

let lastLevelsText: string | null = null;
let lastBiasJson: string | null = null;

async function poll() {
  if (app.CS.src !== 'schwab') return; // sim mode has no helper to ask
  try {
    const j = await (await fetch(`${app.CS.helper}/bot-feed`)).json();
    if (!j.ok) return; // not configured or bot not running - leave whatever's there alone
    let changed = false;
    for (const inst of S.on) {
      if (inst.sid === 'b-quant' && inst.p.auto !== false && j.levels_text !== lastLevelsText && j.levels_text !== inst.p.levels) {
        inst.p.levels = j.levels_text; changed = true;
      }
      if (inst.sid === 'b-bot-bias') {
        const bj = JSON.stringify({ ts: j.ts, bias_label: j.bias_label, bias_score: j.bias_score, bias_why: j.bias_why });
        if (bj !== lastBiasJson && bj !== inst.p.bias_json) { inst.p.bias_json = bj; changed = true; }
        lastBiasJson = bj;
      }
    }
    lastLevelsText = j.levels_text ?? lastLevelsText;
    if (changed) { app.engine?.renderScripts(true); bump(); }
  } catch {
    // helper offline or unreachable - same as the feed/account polling elsewhere, just skip this tick
  }
}

export function startBotFeedPolling() {
  setTimeout(poll, 4000);
  setInterval(poll, 20000);
}
