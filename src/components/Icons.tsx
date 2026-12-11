const IC: Record<string, string> = {
  cursor: '<path d="M14 5v18M5 14h18"/>', trend: '<path d="M7 21L21 7"/><circle cx="7" cy="21" r="2"/><circle cx="21" cy="7" r="2"/>', hline: '<path d="M3 14h22"/><circle cx="14" cy="14" r="2"/>',
  ray: '<circle cx="7" cy="14" r="2"/><path d="M9 14h15M20 10l4 4-4 4"/>', vline: '<path d="M14 3v22"/><circle cx="14" cy="14" r="2"/>', rect: '<rect x="5" y="8" width="18" height="12" rx="1"/>',
  fib: '<path d="M4 6h20M4 11h20M4 16h20M4 22h20"/>', long: '<path d="M5 14h18M14 22V7M9 12l5-5 5 5"/>', short: '<path d="M5 14h18M14 6v15M9 16l5 5 5-5"/>',
  avwap: '<path d="M5 19c4-1 5-8 9-8s5 5 10 3"/><circle cx="5" cy="19" r="2"/>', text: '<path d="M7 7h14M14 7v15"/>', measure: '<path d="M14 4v20M10 8l4-4 4 4M10 20l4 4 4-4"/>',
  magnet: '<path d="M8 6v8a6 6 0 0012 0V6M8 10h4M16 10h4"/>', eye: '<path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><circle cx="14" cy="14" r="3"/>',
  lock: '<rect x="7" y="13" width="14" height="10" rx="1.5"/><path d="M10 13V9a4 4 0 018 0v4"/>', trash: '<path d="M6 8h16M11 8V5h6v3M8 8l1 15h10l1-15"/>',
  undo: '<path d="M9 9h8a5 5 0 010 10h-6M9 9l4-4M9 9l4 4"/>', gear: '<circle cx="14" cy="14" r="3.5"/><path d="M14 4v3M14 21v3M4 14h3M21 14h3M7 7l2 2M19 19l2 2M7 21l2-2M19 9l2-2"/>',
  x: '<path d="M8 8l12 12M20 8L8 20"/>', palette: '<path d="M14 4a10 10 0 100 20c1.7 0 2-1.3 1.3-2.4-.8-1.2 0-2.6 1.4-2.6H20a4 4 0 004-4c0-6-4.5-11-10-11z"/><circle cx="9" cy="12" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/><circle cx="17.5" cy="9" r="1.3"/>', dots: '<circle cx="7" cy="14" r="1.6"/><circle cx="14" cy="14" r="1.6"/><circle cx="21" cy="14" r="1.6"/>', ladder: '<rect x="7" y="4" width="14" height="20" rx="1.5"/><path d="M7 9h14M7 14h14M7 19h14M14 4v20"/>', search: '<circle cx="12.5" cy="12.5" r="7"/><path d="M18 18l6 6"/>', list: '<path d="M6 8h16M6 14h16M6 20h16"/>', alarm: '<circle cx="14" cy="15" r="8"/><path d="M14 11v4l3 2M8 5L5 8M20 5l3 3"/>',
  grid: '<rect x="5" y="5" width="18" height="18" rx="1.5"/><path d="M14 5v18M5 11h18M5 17h18"/>', brief: '<rect x="4" y="9" width="20" height="13" rx="1.5"/><path d="M10 9V6h8v3"/>',
  candles: '<path d="M9 5v18M14 9v12M19 4v16"/><rect x="7" y="9" width="4" height="9"/><rect x="17" y="7" width="4" height="8"/>', fx: '<path d="M10 22c2 0 2-2 3-8s1-8 4-8M9 12h7M17 15l6 6M23 15l-6 6"/>',
  replay: '<path d="M7 7v14M10 14l11-7v14z"/>', pen: '<path d="M6 22l2-6L19 5l4 4-11 11z"/>', plus: '<path d="M14 7v14M7 14h14"/>', play: '<path d="M9 6l13 8-13 8z"/>', pause: '<path d="M9 6v16M19 6v16"/>',
  step: '<path d="M7 6l11 8-11 8zM21 6v16"/>', bars: '<path d="M9 5v18M6 9h3M9 18h3M19 4v16M16 8h3M19 15h3"/>', line: '<path d="M4 20l6-7 5 4 9-11"/>', area: '<path d="M4 20l6-7 5 4 9-11v18H4z"/>',
  chart: '<path d="M4 20l6-7 5 4 9-11"/><path d="M4 24h20"/>', up: '<path d="M8 17l6-6 6 6"/>', down: '<path d="M8 11l6 6 6-6"/>', max: '<rect x="6" y="6" width="16" height="16" rx="1.5"/>',
  restore: '<rect x="5" y="9" width="14" height="14" rx="1.5"/><path d="M9 9V5h14v14h-4"/>', full: '<path d="M5 11V5h6M17 5h6v6M23 17v6h-6M11 23H5v-6"/>', unfull: '<path d="M11 5v6H5M17 5v6h6M23 17h-6v6M5 17h6v6"/>',
  star: '<path d="M14 4l3 6.5 7 .8-5.2 4.8 1.5 7-6.3-3.6-6.3 3.6 1.5-7L4 11.3l7-.8z"/>', tray: '<circle cx="7" cy="20" r="2"/><path d="M8.5 18.5L24 6"/>',
  ext: '<path d="M3 23L25 5"/><circle cx="10" cy="17.3" r="2"/><circle cx="18" cy="10.7" r="2"/>', arrow: '<path d="M6 22L21 7M13 7h8v8"/>', crossl: '<path d="M14 3v22M3 14h22"/><circle cx="14" cy="14" r="2"/>',
  channel: '<path d="M4 18L20 6M8 24L24 12"/>', path: '<path d="M4 20l6-10 6 7 8-11"/>', fibext: '<path d="M4 22l6-12 5 6M17 6h8M17 11h8M17 16h8"/>', pitch: '<path d="M4 16l20-6M9 8l15-2M9 24l15-6M9 8v16"/>',
  gann: '<path d="M4 24L24 4M4 24l20-10M4 24L14 4M4 24h20"/>', xabcd: '<path d="M3 20l5-13 6 9 5-7 6 12"/>', abcd: '<path d="M4 20l7-12 6 8 7-11"/>', hs: '<path d="M3 20l4-7 3 4 4-11 4 11 3-4 4 7"/>',
  elliott: '<path d="M3 22l4-8 3 4 5-12 3 6 6-8"/>', daterange: '<path d="M5 5v18M23 5v18M8 14h12M17 11l3 3-3 3"/>', vp: '<path d="M5 5v18M5 8h8M5 12h14M5 16h10M5 20h6"/>',
  ellipse: '<ellipse cx="14" cy="14" rx="10" ry="7"/>', triangle: '<path d="M14 5l10 17H4z"/>', brush: '<path d="M5 20c3-6 5 2 8-4s5-1 7-7"/>', callout: '<rect x="9" y="4" width="15" height="11" rx="2"/><path d="M12 15l-7 8"/>',
  plabel: '<path d="M5 14l5-6h13v12H10z"/>', arrowup: '<path d="M14 5l7 8h-4v10h-6V13H7z"/>', arrowdn: '<path d="M14 23l7-8h-4V5h-6v10H7z"/>', tree: '<path d="M5 6h4M5 14h4M5 22h4M7 6v16M12 6h11M12 14h11M12 22h11"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="1.5"/><path d="M6 18V6h12"/>', layout: '<rect x="5" y="5" width="18" height="18" rx="1.5"/><path d="M14 5v18"/>',
};
export function Ic({ n, s = 24, fill }: { n: string; s?: number; fill?: boolean }) {
  return <svg viewBox="0 0 28 28" width={s} height={s} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: IC[n] || '' }} />;
}
