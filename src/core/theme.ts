// Platform theme: light / dark / follow Windows, plus your own colours for the whole app (not only the chart).
import { load, save } from './util';

export interface Theme { mode: 'system' | 'light' | 'dark'; acc: string; bg: string; pop: string; ink: string; mute: string; line: string; hov: string }
export const THEME_DEF: Theme = { mode: 'system', acc: '', bg: '', pop: '', ink: '', mute: '', line: '', hov: '' };
export const TH: Theme = { ...THEME_DEF, ...load('theme', {}) };
// colour slots: [key, label, css variable]
export const SLOTS: [keyof Theme, string, string][] = [['acc', 'Accent (buttons, selection)', '--acc'], ['bg', 'Background', '--bg'], ['pop', 'Menus and windows', '--pop'], ['ink', 'Text', '--ink'], ['mute', 'Secondary text', '--mute'], ['line', 'Borders and dividers', '--line'], ['hov', 'Hover and highlight', '--hov']];
export const THEME_PRESETS: Record<string, Partial<Theme>> = {
  'TradingView light': { mode: 'light', acc: '', bg: '', pop: '', ink: '', mute: '', line: '', hov: '' },
  'TradingView dark': { mode: 'dark', acc: '', bg: '', pop: '', ink: '', mute: '', line: '', hov: '' },
  'Midnight blue': { mode: 'dark', acc: '#4c8dff', bg: '#0b1220', pop: '#111a2e', ink: '#d6deeb', mute: '#7d8aa5', line: '#1d2840', hov: '#18243c' },
  'Graphite': { mode: 'dark', acc: '#22ab94', bg: '#1a1a1a', pop: '#232323', ink: '#e0e0e0', mute: '#8c8c8c', line: '#2e2e2e', hov: '#2a2a2a' },
  'Paper': { mode: 'light', acc: '#1e53e5', bg: '#f7f3ea', pop: '#fffdf8', ink: '#2b2a27', mute: '#7a756b', line: '#e4dccb', hov: '#efe8d9' },
};
export function applyTheme() {
  const r = document.documentElement.style, dark = TH.mode === 'dark' || (TH.mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'; r.colorScheme = dark ? 'dark' : 'light';
  for (const [k, , v] of SLOTS) { if (TH[k]) r.setProperty(v, TH[k] as string); else r.removeProperty(v); }
  // the selected-button tint follows the accent
  if (TH.acc) r.setProperty('--actbg', `color-mix(in srgb, ${TH.acc} 18%, transparent)`); else r.removeProperty('--actbg');
}
export const saveTheme = () => { save('theme', TH); applyTheme(); };

// follow Windows when the theme is Auto
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (TH.mode === 'system') applyTheme(); }); } catch { /* old webview */ }
