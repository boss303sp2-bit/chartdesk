// Price alerts: crossing up, crossing down, or either; once, or at most once a minute.
import { app, toast } from './app';
import { beep, f2, load, save, uid } from './util';

export interface Alert { id: string; sym: string; op: 'above' | 'below' | 'cross'; price: number; mode: 'once' | 'every'; msg: string; on: boolean; lastFire: number }
export const A = { list: load('alerts', []) as Alert[], log: [] as { text: string; time: string }[] };
export const opTxt = { above: 'crossing up', below: 'crossing down', cross: 'crossing' };
export const saveAlerts = () => save('alerts', A.list);

export function addAlert(a: Omit<Alert, 'id' | 'on' | 'lastFire'>) {
  A.list.push({ ...a, id: uid(), on: true, lastFire: 0 }); saveAlerts(); app.engine?.refreshAlertLines();
  toast(`Alert created: ${a.sym} ${opTxt[a.op]} ${f2(a.price)}`);
}
export function checkAlerts() {
  const now = Date.now(); let ch = false;
  for (const a of A.list) {
    if (!a.on) continue; const s = app.feed.S[a.sym]; if (!s || !s.last) continue;
    const up = s.last < a.price && s.px >= a.price, dn = s.last > a.price && s.px <= a.price;
    if ((a.op === 'above' && up) || (a.op === 'below' && dn) || (a.op === 'cross' && (up || dn))) {
      if (now - a.lastFire < 60000) continue; a.lastFire = now;
      const text = `${a.sym} crossed ${up ? 'up through' : 'down through'} ${f2(a.price)}${a.msg ? ' · ' + a.msg : ''}`;
      A.log.unshift({ text, time: new Date().toLocaleTimeString() }); toast('Alert: ' + text); beep();
      if (a.mode === 'once') a.on = false; ch = true;
    }
  }
  if (ch) { saveAlerts(); app.engine?.refreshAlertLines(); }
}
