import { useEffect, useRef, useState } from 'react';
import { app, bump, toast, useApp } from '../core/app';
import { addToChart, BUILTIN_IDS, docOf, nameOf, newDoc, restoreBuiltin, S, saveLib, saveOn, ScriptDoc, TEMPLATE } from '../core/script';
import { save } from '../core/util';
import { Ic } from './Icons';
const ask = (text: string, ok: () => void) => { app.ui.modal = { type: 'confirm', text, ok, title: 'Script editor', okText: 'Yes' }; bump(); };
import { closeMenu, openMenu } from './Menu';

// Script editor, like TradingView's Pine Editor: pick a script, edit it, save, add to chart.
export function ScriptEditor() {
  useApp();
  const ui = app.ui, doc = S.lib.find((d) => d.id === ui.edId) || S.lib[0];
  const [src, setSrc] = useState(doc?.src || ''), [docId, setDocId] = useState(doc?.id), [showRef, setShowRef] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null), gut = useRef<HTMLDivElement>(null);
  useEffect(() => { if (doc && doc.id !== docId) { setSrc(doc.src); setDocId(doc.id); } }, [doc?.id]);
  if (!doc) return <p className="empty">No scripts. <button className="x" onClick={() => { const d = newDoc(); ui.edId = d.id; bump(); }}>New script</button></p>;
  const dirty = src !== doc.src, onChart = S.on.filter((i) => i.sid === doc.id), errs = onChart.map((i) => i.err).filter(Boolean);
  const pick = (d: ScriptDoc) => { const go = () => { ui.edId = d.id; save('edId', d.id); setSrc(d.src); setDocId(d.id); bump(); }; if (dirty) ask('Discard unsaved changes?', go); else go(); };
  const doSave = () => { doc.src = src; doc.name = nameOf(src); saveLib(); app.engine?.renderScripts(true); bump(); toast(onChart.length ? 'Saved and updated on the chart.' : 'Saved.'); };
  const lines = src.split('\n').length;
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const t = e.currentTarget;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); doSave(); return; }
    if (e.key === 'Tab') {
      e.preventDefault(); const a = t.selectionStart, b = t.selectionEnd;
      if (a === b && !e.shiftKey) { const v = src.slice(0, a) + '  ' + src.slice(b); setSrc(v); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = a + 2; }); return; }
      const ls = src.lastIndexOf('\n', a - 1) + 1, block = src.slice(ls, b), nb = e.shiftKey ? block.replace(/^ {1,2}/gm, '') : block.replace(/^/gm, '  ');
      setSrc(src.slice(0, ls) + nb + src.slice(b)); requestAnimationFrame(() => { t.selectionStart = ls; t.selectionEnd = ls + nb.length; });
    }
    if (e.key === 'Enter') {
      e.preventDefault(); const a = t.selectionStart, ls = src.lastIndexOf('\n', a - 1) + 1, ind = /^\s*/.exec(src.slice(ls, a))![0] + (/[{([]\s*$/.test(src.slice(ls, a)) ? '  ' : '');
      setSrc(src.slice(0, a) + '\n' + ind + src.slice(t.selectionEnd)); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = a + 1 + ind.length; });
    }
  };
  return <div className="sed">
    <div className="sedbar">
      <button className="sedpick" data-menubtn onClick={(e) => openMenu(e.currentTarget, () => [
        ...S.lib.map((d) => <button key={d.id} aria-pressed={d.id === doc.id} onClick={() => { closeMenu(); pick(d); }}><Ic n="fx" s={18} />{d.name}{BUILTIN_IDS.includes(d.id) ? <small className="mute"> · built-in</small> : null}</button>),
        <hr key="s" className="msep" />,
        <button key="n" onClick={() => { closeMenu(); const go = () => { const d = newDoc(TEMPLATE); ui.edId = d.id; setSrc(d.src); setDocId(d.id); bump(); }; if (dirty) ask('Discard unsaved changes?', go); else go(); }}><Ic n="plus" s={18} />New script</button>,
      ])}><b>{doc.name}</b>{dirty && <i className="dot" title="Unsaved changes" />}<Ic n="down" s={16} /></button>
      <span className="sp" />
      <button className="btn sm" onClick={doSave} disabled={!dirty} title="Ctrl+S">Save</button>
      <button className="btn sm pri" onClick={() => { if (dirty) doSave(); if (onChart.length) { app.engine?.renderScripts(true); toast('Updated on the chart.'); } else { addToChart(doc); toast(`${doc.name} added to the chart.`); } }}>{onChart.length ? 'Update on chart' : 'Add to chart'}</button>
      <button className="ib sm" title="More" aria-label="More" data-menubtn onClick={(e) => openMenu(e.currentTarget, () => [
        <button key="d" onClick={() => { closeMenu(); const d = newDoc(src.replace(/(@name\s+)(.+)/, '$1$2 (copy)')); ui.edId = d.id; setSrc(d.src); setDocId(d.id); bump(); }}><Ic n="copy" s={18} />Make a copy</button>,
        ...(BUILTIN_IDS.includes(doc.id) ? [<button key="r" onClick={() => { closeMenu(); ask('Replace this script with the original version?', () => { restoreBuiltin(doc); setSrc(doc.src); app.engine?.renderScripts(true); bump(); }); }}><Ic n="undo" s={18} />Restore default</button>] : []),
        <button key="x" className="dng" onClick={() => { closeMenu(); ask(`Delete "${doc.name}"?`, () => { for (const i of S.on.filter((i) => i.sid === doc.id)) app.engine?.removeScript(i); S.lib.splice(S.lib.indexOf(doc), 1); saveLib(); saveOn(); ui.edId = S.lib[0]?.id || ''; bump(); }); }}><Ic n="trash" s={18} />Delete script</button>,
      ])}><Ic n="dots" s={18} /></button>
      <button className="btn sm" aria-pressed={showRef} onClick={() => setShowRef(!showRef)}>Reference</button>
    </div>
    <div className="sedmain">
      <div className="sedcode">
        <div className="sedgut" ref={gut} aria-hidden="true">{Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}</div>
        <textarea ref={ta} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Script source" value={src} onChange={(e) => setSrc(e.target.value)} onKeyDown={key} onScroll={(e) => { if (gut.current) gut.current.scrollTop = e.currentTarget.scrollTop; }} />
      </div>
      {showRef && <div className="sedref"><Reference /></div>}
    </div>
    <div className={'sedcon' + (errs.length ? ' err' : '')}>{errs.length ? `⚠ ${errs[0]}` : onChart.length ? `Running on the chart · ${onChart[0].out?.ms.toFixed(1) ?? '–'} ms` : dirty ? 'Unsaved changes' : 'Not on the chart'}</div>
  </div>;
}

function Reference() {
  return <div className="refdoc">
    <h4>Data</h4>
    <p><code>open high low close volume time</code> arrays, oldest first. <code>n</code> bar count, <code>tf</code> chart seconds, <code>symbol</code>, <code>daily</code> daily bars (years of history).</p>
    <h4>Inputs</h4>
    <p><code>input.int(key, 20, {'{'} label, min, max, group {'}'})</code> · <code>input.float</code> · <code>input.bool</code> · <code>input.color</code> · <code>input.text(key, '', {'{'} area: true {'}'})</code> · <code>input.choice(key, ['A','B'], 'A')</code>. They appear in the script's Settings.</p>
    <h4>Output</h4>
    <p><code>plot(name, values, {'{'} color, width, style: 'line'|'step'|'dashed'|'dotted', pane {'}'})</code></p>
    <p><code>line(t1, p1, t2, p2, {'{'} color, width, style, extend: 'right'|'left'|'both' {'}'})</code> · <code>hline(price, {'{'} color, title {'}'})</code> · <code>box(t1, top, t2, bottom, {'{'} fill, border, extend {'}'})</code> · <code>label(t, price, text, {'{'} color, size, style: 'up'|'down'|'left'|'right' {'}'})</code> · <code>table(rows, {'{'} pos: 'top_right' {'}'})</code>. Each returns an object you can change later (e.g. <code>l.x2 = t</code>, <code>l.hidden = true</code>).</p>
    <p>An empty colour <code>''</code> follows the chart theme.</p>
    <h4>Helpers</h4>
    <p><code>ta.sma ema rma highest lowest stdev atr tr</code>, <code>ta.crossover(a, b, i)</code>, <code>future(k)</code> time k bars right of the last bar, <code>nyTime(t)</code> → {'{'} h, m, dow, day {'}'}, <code>utc(t)</code>, <code>color.alpha('#2962ff', .2)</code>, <code>alert(key, message)</code> pops up once per bar.</p>
  </div>;
}

// Settings for a script on the chart: inputs grouped like TradingView, Defaults / Cancel / Ok.
export function ScriptSettings({ u, close, ColorBtn }: { u: string; close: () => void; ColorBtn: any }) {
  const inst = S.on.find((i) => i.u === u), defs = inst?.defs || [], d = inst && docOf(inst);
  const [v, setV] = useState<Record<string, any>>(() => { const o: Record<string, any> = {}; for (const df of defs) o[df.key] = inst!.p[df.key] ?? df.def; return o; });
  const groups = [...new Set(defs.map((x) => x.group || 'Inputs'))], [tab, setTab] = useState(groups[0] || 'Inputs');
  if (!inst) return null;
  const ok = () => { const p: Record<string, any> = {}; for (const df of defs) if (JSON.stringify(v[df.key]) !== JSON.stringify(df.def)) p[df.key] = v[df.key]; inst.p = p; saveOn(); app.engine?.renderScripts(true); close(); };
  return <div className="modal" onClick={(e) => e.target === e.currentTarget && close()}><form className="mbox wide" onSubmit={(e) => { e.preventDefault(); ok(); }}>
    <div className="mh"><span>{d?.name || 'Script'}</span><button type="button" className="ib sm" aria-label="Close" onClick={close}><Ic n="x" s={20} /></button></div>
    <div className="mb">{!defs.length ? <p className="empty">This script has no inputs.</p> : <div className="tvset">
      <nav>{groups.map((g) => <button type="button" key={g} aria-pressed={tab === g} onClick={() => setTab(g)}>{g}</button>)}</nav>
      <div className="rows">{defs.filter((x) => (x.group || 'Inputs') === tab).map((df) => <div className={'row' + (df.area ? ' col' : '')} key={df.key}>
        <span>{df.label || df.key}</span>
        {df.type === 'bool' ? <input type="checkbox" aria-label={df.label || df.key} checked={!!v[df.key]} onChange={(e) => setV({ ...v, [df.key]: e.target.checked })} />
          : df.type === 'color' ? <ColorBtn label={df.label || df.key} value={v[df.key] || ''} onChange={(c: string) => setV({ ...v, [df.key]: c })} />
          : df.type === 'choice' ? <select value={v[df.key]} onChange={(e) => setV({ ...v, [df.key]: e.target.value })}>{df.options!.map((o) => <option key={o}>{o}</option>)}</select>
          : df.type === 'text' ? (df.area ? <textarea rows={8} value={v[df.key]} onChange={(e) => setV({ ...v, [df.key]: e.target.value })} /> : <input value={v[df.key]} onChange={(e) => setV({ ...v, [df.key]: e.target.value })} />)
          : <input type="number" min={df.min} max={df.max} step={df.step ?? (df.type === 'int' ? 1 : 'any')} value={v[df.key]} onChange={(e) => setV({ ...v, [df.key]: e.target.value === '' ? '' : +e.target.value })} />}
      </div>)}</div>
    </div>}</div>
    <div className="mf"><button type="button" className="btn" style={{ marginRight: 'auto' }} onClick={() => { const o: Record<string, any> = {}; for (const df of defs) o[df.key] = df.def; setV(o); }}>Defaults</button><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn pri">Ok</button></div>
  </form></div>;
}
