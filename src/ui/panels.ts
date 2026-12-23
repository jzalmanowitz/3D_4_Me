import { isReady, isSlow, volume } from '../core/engine';
import { MAX_TEXT, missingChars } from '../core/fonts';
import * as ops from '../core/ops';
import { shapeDef, SHAPES } from '../core/shapes';
import { Euler, Quaternion } from 'three';
import { DEFAULT_TEXTURE, PATTERN_NAMES, PLACES } from '../core/texture';
import { FINISHES, LIGHTS, type Node, type Params, type Texture, type Vec3 } from '../core/types';
import { fail, h, icon, pickFiles } from './dom';
import { readHeights } from './files';
import type { Store } from './store';

export const fmt = (mm: number, u: 'mm' | 'in') => String(+(u === 'in' ? mm / 25.4 : mm).toFixed(u === 'in' ? 3 : 2));
/** Accepts "12", "12mm", "1.5 in", "1/4in" or simple sums like "20+2.5". */
export function parseLength(s: string, u: 'mm' | 'in'): number {
  const m = /^(.*?)\s*(mm|cm|in|")?$/i.exec(s.trim().replace(/,/g, '.'))!, unit = { mm: 1, cm: 10, in: 25.4, '"': 25.4 }[(m[2] ?? u).toLowerCase()]!;
  if (!/^-?[\d.]+(\s*[-+*/]\s*[\d.]+)*$/.test(m[1])) return NaN;
  const t = m[1].match(/[\d.]+|[-+*/]/g)!; if (t[0] === '-') t.splice(0, 2, '-' + t[1]);
  const sum: number[] = [+t[0]]; for (let i = 1; i < t.length; i += 2) { const v = +t[i + 1]; if (t[i] === '+') sum.push(v); else if (t[i] === '-') sum.push(-v); else sum.push(t[i] === '*' ? sum.pop()! * v : sum.pop()! / v); }
  return sum.reduce((a, b) => a + b, 0) * unit;
}
const SWATCH = ['#e4572e', '#f2a541', '#f7c948', '#3aa66a', '#19b5c9', '#2d9cdb', '#7a86d6', '#8e5bd0', '#d9488b', '#a0522d', '#7d8590', '#23303a', '#f4f4f0'];

export function inspector(store: Store, act: (name: string) => void, edit: (n: Node) => void): HTMLElement {
  const root = h('aside', { class: 'panel inspector', 'aria-label': 'Properties' }); let last = '';
  const set = (f: (n: Node) => Node) => { try { store.replace(store.selected.filter(n => !n.locked).map(f)); } catch (e) { fail(e); last = ''; render(); } };
  const numberBox = (label: string, get: () => string, put: (v: string) => void) => { const i = h('input', { type: 'text', inputmode: 'decimal', value: get(), 'aria-label': label }); i.onfocus = () => i.select(); i.onkeydown = e => { if (e.key === 'Enter') i.blur(); }; i.onchange = () => { put(i.value); i.value = get(); }; live.push(() => { if (document.activeElement !== i) i.value = get(); }); return h('label', { class: 'num' }, h('span', {}, label), i); };
  let live: (() => void)[] = [];
  function render() {
    const sel = store.selected, u = store.settings.units, one = sel.length === 1 ? sel[0] : null;
    const key = `${sel.map(n => n.id)}|${sel.map(n => `${n.locked}${n.hole}${n.color}${n.multicolor}`)}|${u}|${sel.map(n => n.finish)}|${one?.kind}|${one ? shapeDef(one.kind)?.params.filter(p => p.when?.(one.params)).map(p => p.key) : ''}|${one?.texture ? one.texture.pattern + one.texture.on + one.texture.carve + one.texture.invert + one.texture.fit : ''}|${sel.length ? '' : store.nodes.map(n => n.id + n.name + n.hidden + n.locked + n.color + n.hole) + JSON.stringify(store.settings)}`;
    if (key === last) { live.forEach(f => f()); return; } last = key; live = [];
    if (!sel.length) { root.replaceChildren(...overview()); return; }
    const kids: (HTMLElement | null)[] = [], cur = () => store.selected[0] ?? sel[0], ro = sel.some(n => n.locked);
    if (one) { const i = h('input', { type: 'text', value: one.name, 'aria-label': 'Name', class: 'name', maxlength: 80 }); i.onchange = () => { const v = i.value.trim(); if (v) store.replace([{ ...cur(), name: v }]); }; kids.push(i); } else kids.push(h('h2', {}, `${sel.length} objects`));
    kids.push(h('div', { class: 'seg' }, h('button', { class: sel.every(n => !n.hole) ? 'on' : '', onclick: () => act('solid'), title: 'Solid (S)' }, 'Solid'), h('button', { class: `hole ${sel.every(n => n.hole) ? 'on' : ''}`, onclick: () => act('hole'), title: 'Hole (H)' }, 'Hole')));
    if (!sel.every(n => n.hole)) { const c = h('input', { type: 'color', value: sel[0].color, 'aria-label': 'Custom colour' }); c.onchange = () => set(n => ({ ...n, color: c.value, multicolor: n.kind === 'group' ? false : n.multicolor })); kids.push(h('div', { class: 'swatches' }, ...SWATCH.map(s => h('button', { style: `background:${s}`, 'aria-label': `Colour ${s}`, class: sel.every(n => n.color === s && !n.multicolor) ? 'on' : '', onclick: () => set(n => ({ ...n, color: s, multicolor: n.kind === 'group' ? false : n.multicolor })) })), c)); }
    if (!sel.every(n => n.hole)) { const f = h('select', { 'aria-label': 'Look' }, ...FINISHES.map(o => h('option', { value: o }, o))); f.value = sel[0].finish ?? 'Plastic'; f.onchange = () => set(n => ({ ...n, finish: f.value })); kids.push(h('label', { class: 'field' }, 'Look (screen only)', f)); }
    if (one?.kind === 'group' && !one.hole) { const c = h('input', { type: 'checkbox' }); c.checked = !!one.multicolor; c.onchange = () => set(n => ({ ...n, multicolor: c.checked })); kids.push(h('label', { class: 'check' }, c, 'Keep each part’s colour')); }
    if (one) {
      const def = shapeDef(one.kind), len = (s: string) => parseLength(s, u);
      if (def?.params.length) kids.push(h('fieldset', {}, h('legend', {}, 'Shape'), ...def.params.filter(p => !p.when || p.when(one.params)).map(p => {
        const val = () => cur().params[p.key] ?? p.def, put = (v: string | number | boolean) => set(n => ops.setParams(n, { [p.key]: v } as Params));
        if (p.type === 'select') { const s = h('select', { 'aria-label': p.label }, ...p.options!.map(o => h('option', { value: o }, o))); s.value = String(val()); s.onchange = () => put(s.value); return h('label', { class: 'field' }, p.label, s); }
        if (p.type === 'text') { const t = h('textarea', { rows: 2, 'aria-label': p.label, maxlength: MAX_TEXT }), w = h('span', { class: 'warn', role: 'status' }), look = () => { const m = missingChars(t.value, String(cur().params.font)); w.textContent = m.length ? `This font cannot draw: ${m.slice(0, 20).join(' ')}` : t.value.length >= MAX_TEXT ? `That is the longest text allowed (${MAX_TEXT} characters)` : ''; }; t.value = String(val()); t.oninput = look; t.onchange = () => { put(t.value); t.value = String(val()); look(); }; live.push(look); look(); return h('label', { class: 'field' }, p.label, t, w); }
        const lim = (v: number) => Math.min(p.max!, Math.max(p.min!, p.type === 'int' ? Math.round(v) : v)), r = h('input', { type: 'range', min: p.min, max: Math.min(p.max!, p.key === 'radius' || p.key === 'bevel' || p.key === 'wall' || p.key === 'bore' ? Math.max(1, Math.min(cur().size[0], cur().size[1]) / 2) : p.max!), step: p.step, 'aria-label': p.label }); r.value = String(val());
        // Shapes that take a while to build wait until the slider is let go.
        let slow = false; r.oninput = () => { if (slow) { const box = r.parentElement?.querySelector<HTMLInputElement>('input[type=text]'); if (box) box.value = String(+lim(+r.value).toFixed(2)); return; } const t = performance.now(); try { store.replace([ops.setParams(cur(), { [p.key]: lim(+r.value) })], true); } catch (e) { fail(e); } slow = performance.now() - t > 150; };
        r.onchange = () => { if (slow) { try { store.replace([ops.setParams(cur(), { [p.key]: lim(+r.value) })], true); } catch (e) { fail(e); } slow = false; } store.commit(store.nodes); }; live.push(() => { r.value = String(val()); });
        return h('div', { class: 'slider' }, numberBox(p.label, () => String(+Number(val()).toFixed(2)), v => { const x = parseFloat(v); if (Number.isFinite(x)) put(lim(x)); }), r);
      }), def.hint ? h('p', { class: 'hint' }, def.hint) : null, def.anchor ? h('button', { class: 'primary', onclick: () => act('edge') }, 'Put on an edge…') : null, def.cuts?.(one.params) && !def.anchor ? h('p', { class: 'hint' }, 'Sink it into your part so the top 1 mm stays above the surface, then group them.') : null));
      if (one.kind === 'sketch') kids.push(h('button', { onclick: () => edit(cur()) }, icon('pen'), 'Edit outline'));
      const tx = one.texture, tex = (t: Partial<Texture>) => set(n => ({ ...n, texture: { ...(n.texture ?? DEFAULT_TEXTURE), ...t } })), choose = (label: string, v: string, o: string[], put: (v: string) => void) => { const s = h('select', { 'aria-label': label }, ...o.map(x => h('option', { value: x }, x))); s.value = v; s.onchange = () => put(s.value); return h('label', { class: 'field' }, label, s); };
      const tick = (label: string, k: 'carve' | 'invert' | 'fit') => { const c = h('input', { type: 'checkbox' }); c.checked = !!tx?.[k]; c.onchange = () => tex({ [k]: c.checked }); return h('label', { class: 'check' }, c, label); }, limit = (v: string, a: number, b: number, k: 'depth' | 'scale') => { const x = len(v); if (Number.isFinite(x)) tex({ [k]: Math.min(b, Math.max(a, x)) }); };
      const picture = async () => { const f = (await pickFiles('image/png,image/jpeg,image/webp'))[0]; if (f) try { tex({ pattern: 'Picture', image: await readHeights(f), fit: true, on: 'Top' }); } catch (e) { fail(e); } last = ''; render(); };
      kids.push(h('fieldset', {}, h('legend', {}, 'Surface bumps'), choose('Pattern', tx?.pattern ?? 'None', ['None', ...PATTERN_NAMES], v => { if (v === 'None') set(n => ({ ...n, texture: undefined })); else if (v === 'Picture') picture(); else tex({ pattern: v, image: undefined, fit: false }); }),
        ...(tx ? [h('div', { class: 'two' }, numberBox(`Depth (${u})`, () => fmt(cur().texture?.depth ?? 0, u), v => limit(v, 0.05, 20, 'depth')), tx.fit ? null : numberBox(`Repeat (${u})`, () => fmt(cur().texture?.scale ?? 0, u), v => limit(v, 0.5, 200, 'scale'))), choose('Where', tx.on, PLACES, v => tex({ on: v })), tick('Carve in instead of raise', 'carve'), tick('Swap high and low', 'invert'), tx.pattern === 'Picture' ? tick('Fit once on each side', 'fit') : null, h('p', { class: 'hint' }, 'These bumps are part of the shape, so they print.')] : [])));
      const box = () => ops.toFrame(store.frame, cur().pos), euler = () => new Euler().setFromQuaternion(new Quaternion(...cur().quat), 'ZYX');
      kids.push(h('fieldset', {}, h('legend', {}, `Size (${u})`), h('div', { class: 'three' }, ...['Width', 'Depth', 'Height'].map((l, i) => numberBox(l, () => fmt(cur().size[i], u), v => { const x = len(v); if (x > 0) act(`size:${i}:${x}`); })))));
      kids.push(h('fieldset', {}, h('legend', {}, `Centre position (${u})`), h('div', { class: 'three' }, ...['X', 'Y', 'Z'].map((l, i) => numberBox(l, () => fmt(box()[i], u), v => { const x = len(v); if (Number.isFinite(x)) set(n => { if (Math.abs(x) > 10000) throw new Error('Keep positions within 10,000 mm of the centre'); const p = ops.toFrame(store.frame, n.pos); p[i] = x; return { ...n, pos: ops.tidy(ops.fromFrame(store.frame, p)) }; }); })))));
      kids.push(h('fieldset', {}, h('legend', {}, 'Rotation (°)'), h('div', { class: 'three' }, ...(['x', 'y', 'z'] as const).map(k => numberBox(k.toUpperCase(), () => String(+((euler()[k] * 180) / Math.PI).toFixed(2)), v => { const x = parseFloat(v); if (Number.isFinite(x)) set(n => { const e = euler(); e[k] = (x * Math.PI) / 180; const q = new Quaternion().setFromEuler(e); return { ...n, quat: [q.x, q.y, q.z, q.w] }; }); })))));
      const v = h('p', { class: 'hint' }), show = () => { try { const n = { ...cur(), flip: false }; if (isSlow(n) && !isReady(n)) { v.textContent = 'Building…'; return; } v.textContent = `Volume ${(volume(cur()) / 1000).toFixed(2)} cm³`; } catch { v.textContent = ''; } }; show(); live.push(show); kids.push(v);
    }
    kids.push(h('div', { class: 'row' }, h('button', { onclick: () => act('lock') }, icon(ro ? 'unlock' : 'lock'), ro ? 'Unlock' : 'Lock'), h('button', { onclick: () => act('hide') }, icon('hidden'), 'Hide'), h('button', { onclick: () => act('part') }, icon('star'), 'Save as part')));
    root.replaceChildren(...kids.filter(k => !!k));
    if (ro) root.querySelectorAll<HTMLInputElement>('fieldset').forEach(f => { (f as unknown as HTMLFieldSetElement).disabled = true; });
  }
  function overview(): HTMLElement[] {
    const s = store.settings, sel = (label: string, v: string, o: [string, string][], put: (v: string) => void) => { const e = h('select', { 'aria-label': label }, ...o.map(([k, t]) => h('option', { value: k }, t))); e.value = v; e.onchange = () => put(e.value); return h('label', { class: 'field' }, label, e); }, len = (x: string) => parseLength(x, s.units);
    const side = (l: string, k: 'planeW' | 'planeD') => numberBox(l, () => fmt(store.settings[k], s.units), v => { const x = len(v); if (x >= 10 && x <= 2000) store.setSettings({ [k]: x }); });
    return [h('h2', {}, 'Objects'), store.nodes.length ? h('ul', { class: 'objects' }, ...store.nodes.map(n => h('li', { class: n.hidden ? 'off' : '' }, h('button', { class: 'pick', onclick: () => store.select([n.id]) }, h('i', { class: n.hole ? 'chip hole' : 'chip', style: n.hole ? '' : `background:${n.color}` }), h('span', { title: n.name }, n.name)), n.locked ? icon('lock') : null, h('button', { class: 'ghost', 'aria-label': n.hidden ? `Show ${n.name}` : `Hide ${n.name}`, onclick: () => store.replace([{ ...n, hidden: !n.hidden }]) }, icon(n.hidden ? 'hidden' : 'eye'))))) : h('p', { class: 'hint' }, 'Drag a shape from the left onto the plane, or drop an STL file here.'),
      h('h2', {}, 'Workspace'), sel('Light', s.light ?? 'Soft', LIGHTS.map(l => [l, l === 'Soft' ? 'Soft' : `${l} (shadows)`] as [string, string]), v => store.setSettings({ light: v })), sel('Snap', String(s.snap), [['0', 'Off'], ['0.1', '0.1 mm'], ['0.25', '0.25 mm'], ['0.5', '0.5 mm'], ['1', '1 mm'], ['2', '2 mm'], ['5', '5 mm'], ['3.175', '1/8 in'], ['1.5875', '1/16 in']], v => store.setSettings({ snap: +v })), sel('Units', s.units, [['mm', 'Millimetres'], ['in', 'Inches']], v => store.setSettings({ units: v as 'mm' | 'in' })), h('div', { class: 'two' }, side('Plane width', 'planeW'), side('Plane depth', 'planeD'))];
  }
  store.subscribe(render); render(); return root;
}
export { SHAPES };
export type { Vec3 };
