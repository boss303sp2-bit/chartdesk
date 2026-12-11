import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from '../core/app';

// A single popover menu for the whole app: openMenu(anchor, content) shows it under (or beside) a button.
let setter: ((m: { r: DOMRect; side: boolean; node: () => ReactNode } | null) => void) | null = null;
export const openMenu = (anchor: Element, node: () => ReactNode, side = false) => setter?.({ r: anchor.getBoundingClientRect(), side, node });
export const openMenuAt = (x: number, y: number, node: () => ReactNode) => setter?.({ r: new DOMRect(x, y, 0, 0), side: false, node });
export const closeMenu = () => setter?.(null);
export let menuOpen = false;

export function MenuHost() {
  useApp(); // re-render with the app so menu contents (stars, checkmarks) stay current
  const [m, setM] = useState<{ r: DOMRect; side: boolean; node: () => ReactNode } | null>(null);
  const [, force] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  setter = (v) => { setM(v); force((x) => x + 1); };
  useEffect(() => {
    const f = (e: PointerEvent) => { if (m && ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-menubtn]')) setM(null); };
    document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f);
  }, [m]);
  useLayoutEffect(() => {
    const el = ref.current; if (!el || !m) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(m.side ? m.r.right + 4 : m.r.left, innerWidth - w - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(m.side ? m.r.top : m.r.bottom + 4, innerHeight - h - 8)) + 'px';
  });
  menuOpen = !!m;
  if (!m) return null;
  return <div className="menu" ref={ref}>{m.node()}</div>;
}
