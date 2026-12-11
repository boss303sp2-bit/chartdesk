// Automatic updates for the Windows app: checks this project's GitHub releases, and installs a newer build on request.
import { app, bump, toast } from './app';

const REPO = 'boss303sp2-bit/chartdesk';
export const BUILD = Number((import.meta as any).env?.VITE_BUILD || 0);
export const UP = { avail: null as null | { n: number; url: string; tag: string }, busy: false };
const tauri = () => (window as any).__TAURI_INTERNALS__;

export async function checkUpdate(manual = false) {
  if (!tauri() || !BUILD) { if (manual) toast('Updates work in the installed Windows app.'); return; }
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) { if (manual) toast(r.status === 404 ? 'Can’t check for updates while the GitHub repo is private.' : 'Couldn’t check for updates.'); return; }
    const j = await r.json(), n = Number(/-(\d+)$/.exec(j.tag_name || '')?.[1] || 0), asset = (j.assets || []).find((a: any) => /-setup\.exe$/.test(a.name));
    if (n > BUILD && asset) { UP.avail = { n, url: asset.browser_download_url, tag: j.tag_name }; bump(); }
    else if (manual) toast(`You're on the latest build (${BUILD}).`);
  } catch { if (manual) toast('Couldn’t check for updates.'); }
}
export async function installUpdate() {
  if (!UP.avail || UP.busy) return; UP.busy = true; bump();
  toast('Downloading the update… ChartDesk will close and reopen by itself.');
  try { await tauri().invoke('install_update', { url: UP.avail.url }); } catch (e: any) { UP.busy = false; bump(); toast('Update failed: ' + (e?.message || e)); }
}
export function startUpdateChecks() { setTimeout(() => checkUpdate(), 8000); setInterval(() => checkUpdate(), 6 * 3600 * 1000); void app; }
