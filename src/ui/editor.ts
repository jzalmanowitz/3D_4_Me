import { boundsOf, quickBoundsOf } from '../core/engine';
import { badEdges, DESIGN_FILE, fromDoc, toDoc, writeDesign, type Format } from '../core/io';
import * as ops from '../core/ops';
import { fitCutter, touching } from '../core/edges';
import { shapeDef, SHAPES, type ShapeDef } from '../core/shapes';
import { uid, WORLD, type Node, type Vec3 } from '../core/types';
import { api, ApiError, type Meta, place } from './api';
import { ask, confirmBox, dialog, download, errorText, fail, fileName, h, icon, menu, pickFiles, toast, toggleTheme, versionTag } from './dom';
import { marksPanel } from './marks';
import { importFile, MODEL_TYPES, sketchNode } from './files';
import { openInSlicer, SLICERS, type Slicer } from './slicer';
import { fmt, inspector, parseLength } from './panels';
import { pictures } from './render';
import { openSketch } from './sketch';
import { openShare } from './share';
import { copyPrompt } from './assist';
import { scripting } from './script';
import { Store } from './store';
import { Viewport } from './viewport';
import * as work from './work';

let palettePics: string[] | null = null, clipboard: Node[] = [];
const sample = (d: ShapeDef): Node => ops.createNode(d);
const freshIds = (n: Node): Node => ({ ...n, id: uid() });

export async function openEditor(root: HTMLElement, id: string): Promise<() => Promise<void>> {
  const data = await api.get('designs', id); let meta: Meta = data;
  const store = new Store(), first = fromDoc(data.doc); store.load(first.nodes, first.settings, first.notes);
  const view = new Viewport(store); view.format = mm => fmt(mm, store.settings.units); view.parse = s => parseLength(s, store.settings.units);

  /* ---- saving ---- */
  let dirty = false, saving: Promise<void> | null = null, timer = 0, stuck = false; const status = h('span', { class: 'status' }, 'Saved'), say = (t: string, bad = false) => { status.textContent = t; status.classList.toggle('bad', bad); };
  // While a slow shape is still being built, save at once without a picture and add the picture afterwards.
  let unseen = false; const picture = () => { if (view.pending) { unseen = true; return undefined; } unseen = false; return view.snapshot(); }; view.onBuilt = () => { if (unseen) { dirty = true; save(); } };
  const save = async (keepVersion = false): Promise<void> => {
    clearTimeout(timer); if (saving) { await saving; } if (!dirty || stuck) return; dirty = false; say('Saving…');
    saving = (async () => {
      try { meta = await api.update('designs', id, { baseRev: meta.rev, doc: toDoc(store.nodes, store.settings, store.notes), thumb: picture(), keepVersion }); if (!dirty) say('Saved'); }
      catch (e) {
        dirty = true; if (e instanceof ApiError && e.status === 409) { stuck = true; say('Not saved', true); conflict(); } else { say(`Not saved: ${errorText(e)}`, true); timer = window.setTimeout(() => save(), 6000); }
      } finally { saving = null; }
    })(); await saving;
  };
  /** Show changes someone else saved, as long as there is nothing unsaved here to lose. */
  const catchUp = async () => {
    const idle = () => !work.working() && !document.querySelector('.update') && !dirty && !saving && !stuck && !store.dragging && !document.querySelector('dialog[open]') && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? ''); if (document.hidden || !idle()) return;
    try { const m = await api.meta(id); if (m.rev <= meta.rev || !idle()) return; const d = await api.get('designs', id); if (d.rev <= meta.rev || !idle()) return; const x = fromDoc(d.doc), keep = store.selection; meta = d; store.load(x.nodes, x.settings, x.notes); store.select(keep.filter(i => x.nodes.some(n => n.id === i))); title.textContent = d.name; toast('Updated with changes from another window'); } catch { /* offline: saving reports it */ }
  };
  const poll = window.setInterval(catchUp, 5000); addEventListener('focus', catchUp);
  const conflict = () => dialog('This design changed somewhere else', [h('p', {}, 'Another tab or computer saved a newer version. You can keep your changes as a separate copy, or load the newer version and lose the changes made here.')], [
    { label: 'Load newer version', danger: true, run: () => { dirty = false; location.reload(); } }, { label: 'Keep mine as a copy', primary: true, run: async () => { const m = await api.create('designs', `${meta.name} (my copy)`, toDoc(store.nodes, store.settings, store.notes), view.snapshot()); dirty = false; location.hash = `#/d/${m.id}`; } }]);
  store.subscribe(changed => { bar(); if (!changed) return; dirty = true; if (stuck) return; say('Unsaved changes'); clearTimeout(timer); timer = window.setTimeout(() => save(), 1500); });

  /* ---- actions ---- */
  let lastDup: { from: Node[]; ids: string[] } | null = null;
  const movable = () => store.selected.filter(n => !n.locked), put = (nodes: Node[]) => store.commit([...store.nodes, ...nodes], nodes.map(n => n.id));
  const need = (n: number) => { const s = movable(); if (s.length < n) throw new Error(n === 1 ? 'Select a shape first' : 'Select two or more shapes first'); return s; };
  const add = (d: ShapeDef, at?: Vec3, hole = false) => {
    let p: Vec3 = at ?? [0, 0, 0];
    // On a chosen face, land where the user clicked. On the base plane, look for free space.
    if (!at && store.frame === WORLD) for (let i = 0; i < 60; i++) { const a = i * 2.4, r = 6 * Math.sqrt(i) * 3; p = [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a)), 0]; const n = ops.createNode(d, store.frame, p), b = quickBoundsOf([n], WORLD); if (!store.nodes.some(o => { const c = quickBoundsOf([o], WORLD); return [0, 1, 2].every(k => c.min[k] < b.max[k] - 0.01 && c.max[k] > b.min[k] + 0.01); })) break; }
    put([ops.createNode(d, store.frame, p, hole ? { hole: true } : {})]);
  };
  /* Laying cutters on edges: each click places one more; clicking the same edge again takes it off. */
  let fitting: { cutter: Node; used: boolean; placed: string[]; parts: Set<string>; bar: HTMLElement } | null = null;
  const startEdges = () => {
    if (view.mode === 'edge') return view.setMode('edge'); const n = store.selected[0]; if (store.selected.length !== 1 || !shapeDef(n.kind)?.anchor || n.locked) throw new Error('Select one fillet or chamfer cutter first');
    const bar = h('div', { class: 'edge-bar', role: 'status' }, h('span', {}, n.params.form === 'Corner' ? 'Click near a corner. Click more corners to add more.' : n.kind === 'cove' ? 'Click an inside corner, where two faces meet. Click more to add more.' : 'Click an edge of a part. Click more edges to add more.'), h('button', { class: 'primary', onclick: () => run('edge') }, 'Done')); view.setMode('edge'); view.el.append(bar); fitting = { cutter: n, used: false, placed: [], parts: new Set(), bar };
  };
  const onEdge = async (id: string, at: Vec3) => {
    const f = fitting, part = store.nodes.find(n => n.id === id); if (!f || !part) return;
    try {
      const near = f.cutter.kind === 'cove' ? touching(part, store.nodes) : [part]; await work.settle(near); const whole = near.length > 1 ? await work.group(near, 'union') : part; if (fitting !== f) return; const src = store.nodes.find(n => n.id === f.cutter.id) ?? f.cutter, n = fitCutter(f.used ? { ...ops.clone(src), params: { ...src.params, form: f.cutter.params.form } } : src, whole, at); if (n.kind === 'cove') n.color = part.color;
      const same = store.nodes.find(o => f.placed.includes(o.id) && o.kind === n.kind && [0, 1, 2].every(i => Math.abs(o.pos[i] - n.pos[i]) < 0.01) && [0, 1, 2].every(i => Math.abs(o.size[i] - n.size[i]) < 0.01));
      if (same) { f.placed = f.placed.filter(i => i !== same.id); store.commit(store.nodes.filter(o => o !== same), f.placed); return; }
      f.placed.push(n.id); near.forEach(o => f.parts.add(o.id)); store.commit([...store.nodes.filter(o => o.id !== n.id), n], [...f.placed]); f.used = true;
    } catch (e) { if (!(e instanceof work.Cancelled)) fail(e); }
  };
  const endEdges = () => { const f = fitting; if (!f || view.mode === 'edge') return; fitting = null; f.bar.remove(); if (!f.placed.length) return; store.select([...f.parts, ...f.placed].filter(i => store.nodes.some(n => n.id === i))); toast(f.cutter.kind === 'cove' ? 'Press Group to join it all. To change a size first, click a fillet.' : 'Press Group to cut the edges. To change a size first, click a cutter.'); };
  const insert = (nodes: Node[]) => { const f = store.frame, moved = f === WORLD ? nodes : nodes.map(n => { const q = new QuaternionLike(f.quat); return { ...n, pos: ops.tidy(ops.fromFrame(f, n.pos)), quat: q.times(n.quat) }; }); put(moved.map(freshIds)); };
  const importFiles = async (files: File[]) => { const out: Node[] = []; for (const f of files) try { say('Importing…'); await new Promise(r => setTimeout(r, 30)); out.push(...(await importFile(f))); } catch (e) { fail(new Error(`${f.name}: ${errorText(e)}`)); } say(dirty ? 'Unsaved changes' : 'Saved'); if (out.length) { insert(out); view.fit(); } };
  const actions: Record<string, () => unknown> = {
    undo: () => store.undo(), redo: () => store.redo(),
    group: async () => { const s = need(2), g = await work.group(s, 'union'), i = new Set(s.map(n => n.id)); store.commit([...store.nodes.filter(n => !i.has(n.id)), g], [g.id]); },
    overlap: async () => { const s = need(2), g = await work.group(s.map(n => ({ ...n, hole: false })), 'intersect'), i = new Set(s.map(n => n.id)); store.commit([...store.nodes.filter(n => !i.has(n.id)), g], [g.id]); },
    ungroup: () => { const g = need(1).filter(n => n.kind === 'group'); if (!g.length) throw new Error('Select a group first'); const parts = g.flatMap(ops.ungroup), i = new Set(g.map(n => n.id)); store.commit([...store.nodes.filter(n => !i.has(n.id)), ...parts], parts.map(n => n.id)); },
    delete: () => { const i = new Set(movable().map(n => n.id)); if (i.size) store.commit(store.nodes.filter(n => !i.has(n.id)), []); },
    duplicate: () => { const s = need(1), again = lastDup && lastDup.ids.join() === s.map(n => n.id).join(), c = again ? ops.repeat(lastDup!.from, s) : s.map(ops.clone); put(c); lastDup = { from: s, ids: c.map(n => n.id) }; if (!again) toast('Copy made in place. Move it, then duplicate again to repeat the step.'); },
    copy: () => { clipboard = store.selected; }, cut: () => { clipboard = movable(); actions.delete(); }, paste: () => { if (clipboard.length) { const c = clipboard.map(n => ops.translate(ops.clone(n), [10, 10, 0])); clipboard = c; put(c); } },
    all: () => store.select(store.nodes.filter(n => !n.hidden && !n.locked).map(n => n.id)), none: () => { if (view.mode !== 'select') view.setMode(view.mode); else store.select([]); },
    hole: () => store.replace(need(1).map(n => ({ ...n, hole: true }))), solid: () => store.replace(need(1).map(n => ({ ...n, hole: false }))),
    lock: () => { const s = store.selected, on = !s.some(n => n.locked); store.replace(s.map(n => ({ ...n, locked: on }))); }, hide: () => { const s = store.selected; store.replace(s.map(n => ({ ...n, hidden: true }))); store.select([]); }, show: () => store.commit(store.nodes.map(n => (n.hidden ? { ...n, hidden: false } : n))),
    drop: () => store.replace(need(1).map(n => ops.dropToPlane(n, store.frame))), align: () => { if (view.mode !== 'align') need(2); view.setMode('align'); }, edge: startEdges, plane: () => { view.setMode('plane'); if (view.mode === 'plane') toast('Click a face to work on it, or empty space to go back to the base plane.'); }, measure: () => { view.setMode('measure'); if (view.mode === 'measure') toast('Click two points to measure between them.'); },
    fit: () => view.fit(), home: () => view.home(), ortho: () => { view.toggleOrtho(); bar(); }, sketch: () => openSketch(c => insert([sketchNode(c)])), import: async () => importFiles(await pickFiles(MODEL_TYPES)),
    part: async () => { const s = store.selected; if (!s.length) return; const name = await ask('Save as part', s.length === 1 ? s[0].name : 'My part'); if (!name) return; const b = boundsOf(s, WORLD), c = [-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]] as Vec3, n = s.map(x => ops.translate({ ...x, locked: false }, c)); const cover = s.length === 1 ? s[0] : ops.group(s.map(x => ({ ...x }))); await api.create('parts', name, toDoc(n, store.settings), pictures([cover])[0]); toast(`Saved "${name}" to My parts`); showParts(); },
  };
  const mirror = async (axis: number) => { if (work.waiting(store.selected).length) await work.settle(store.selected); const s = need(1), b = boundsOf(s, store.frame), c = ops.fromFrame(store.frame, b.min.map((v, i) => (v + b.max[i]) / 2) as Vec3); store.replace(s.map(n => ops.mirror(n, store.frame, axis, c))); };
  const run = async (name: string) => {
    if (work.working()) return;
    try { if (/^(drop|part)$/.test(name) && work.waiting(store.selected).length) await work.settle(store.selected); const m = /^size:(\d):(.+)$/.exec(name); if (m) { const n = need(1)[0], size = [...n.size] as Vec3; size[+m[1]] = +m[2]; store.replace([ops.resize(n, size, [0, 0, 1])]); } else await actions[name]?.(); } catch (e) { if (!(e instanceof work.Cancelled)) fail(e); }
  };
  view.onDimension = (ax, v) => run(`size:${ax}:${v}`); view.onAlign = async (ax, w) => { try { if (work.waiting(movable()).length) await work.settle(movable()); store.replace(ops.align(movable(), store.frame, ax, w)); } catch (e) { fail(e); } };
  /** Export the selection, or everything visible, and say what was left out. */
  const exportAs = async (f: Format, slicer?: Slicer) => { const s = store.selected.length ? store.selected : store.nodes.filter(n => !n.hidden); try { say('Exporting…'); await new Promise(r => setTimeout(r, 30));
    if (slicer) { await openInSlicer(slicer, s, meta.name); toast(`Sent to ${slicer}. Nothing opened? It has to be installed on this device. Or use Export and open the 3MF yourself.`); }
    const file = slicer ? undefined : await work.exporting(s, f); if (file) download(`${fileName(meta.name)}.${f}`, file); if (file && f === 'stl' && badEdges(file)) toast('Some faces touch only along a thin edge, so a slicer may warn about it. Overlap those shapes a little, or leave a small gap.', 'error'); const left = store.nodes.filter(n => !n.hidden).length - store.selected.filter(n => !n.hidden).length; if (store.selected.length && left > 0) toast(`Exported only the ${s.length === 1 ? 'selected object' : `${s.length} selected objects`}. ${left} other${left === 1 ? ' was' : 's were'} left out.`); if (s.some(n => n.hole)) toast('Loose holes were left out. Group a hole with a shape to cut it.'); } catch (e) { if (!(e instanceof work.Cancelled)) fail(e); } say(dirty ? 'Unsaved changes' : 'Saved'); };
  const history = async () => {
    const v = await api.versions(id); const d = dialog('Earlier versions', [v.length ? h('ul', { class: 'versions' }, ...v.map(t => h('li', {}, new Date(t).toLocaleString(), h('button', { type: 'button', onclick: async () => { try { const x = fromDoc(await api.version(id, t)); store.setSettings(x.settings); store.commit(x.nodes, []); await save(true); d.close(); toast('Restored. Undo brings your latest work back.'); } catch (e) { fail(e); } } }, 'Restore')))) : h('p', {}, 'None yet. A copy is kept about every ten minutes while you work.')], [{ label: 'Close', primary: true }]);
  };

  const script = scripting(store, view, () => meta.name, async () => { await save(); return status.textContent!; }); const marks = marksPanel(store, view); view.el.append(script.panel, marks.panel); view.covered = () => (marks.panel.hidden ? 0 : marks.panel.offsetWidth + 12); actions.note = () => view.setMode('note'); actions.commands = script.toggle;

  /* ---- layout ---- */
  const btn = (name: string, ic: string, label: string, keys = '') => h('button', { class: 'tool', 'data-act': name, title: keys ? `${label} (${keys})` : label, onclick: () => run(name) }, icon(ic), h('span', {}, label));
  const title = h('button', { class: 'title', title: 'Rename', onclick: async () => { const n = await ask('Rename design', meta.name); if (n) try { meta = { ...(await api.update('designs', id, { name: n })), rev: meta.rev }; title.textContent = meta.name; document.title = `${meta.name} · 3D_4_Me`; } catch (e) { fail(e); } } }, meta.name); document.title = `${meta.name} · 3D_4_Me`;
  const only = (t: string) => (store.selected.length ? `Selection as ${t}` : t);
  const exp = h('button', { class: 'primary', onclick: () => menu(exp, [{ label: only('STL (3D printing)'), icon: 'download', run: () => exportAs('stl') }, { label: only('3MF (with colours)'), icon: 'download', run: () => exportAs('3mf') }, { label: only('OBJ'), icon: 'download', run: () => exportAs('obj') }, { label: only('SVG of the bottom outline (laser)'), icon: 'download', run: () => exportAs('svg') }, { label: 'Whole design (3D_4_Me JSON)', icon: 'download', run: () => download(`${fileName(meta.name)}${DESIGN_FILE}`, writeDesign(toDoc(store.nodes, store.settings, store.notes))) }]) }, icon('download'), 'Export');
  const sl = h('button', { class: 'slicer', title: 'Open in a slicer on this computer', 'aria-label': 'Open in slicer', onclick: () => menu(sl, (Object.keys(SLICERS) as Slicer[]).map(k => ({ label: only(k).replace(' as ', ' in '), icon: 'plane', run: () => exportAs('3mf', k) }))) }, icon('plane'), h('span', {}, 'Open in slicer'));
  const mir = h('button', { class: 'tool', 'data-act': 'mirror', title: 'Mirror (M)', onclick: () => menu(mir, ['Left to right', 'Front to back', 'Top to bottom'].map((label, i) => ({ label, icon: 'mirror', run: () => mirror(i) }))) }, icon('mirror'), h('span', {}, 'Mirror')); actions.mirror = () => mir.click();
  const more = h('button', { class: 'tool', title: 'More', 'aria-label': 'More', onclick: () => menu(more, [{ label: 'Share…', icon: 'people', run: () => openShare(id, m => { meta = { ...m, rev: meta.rev }; }) }, { label: 'Earlier versions', icon: 'history', run: history }, { label: 'Show hidden objects', icon: 'eye', run: actions.show }, { label: 'Light or dark', icon: 'moon', run: toggleTheme }, { label: 'Copy guide for Claude', icon: 'copy', run: () => copyPrompt() }, { label: 'Keyboard shortcuts', icon: 'help', run: help }]) }, icon('more'));
  const tools = h('div', { class: 'tools', role: 'toolbar', 'aria-label': 'Tools' }, btn('undo', 'undo', 'Undo', 'Ctrl+Z'), btn('redo', 'redo', 'Redo', 'Ctrl+Y'), h('hr'), btn('duplicate', 'copy', 'Duplicate', 'Ctrl+D'), btn('delete', 'trash', 'Delete', 'Del'), h('hr'), btn('group', 'group', 'Group', 'Ctrl+G'), btn('ungroup', 'ungroup', 'Ungroup', 'Ctrl+Shift+G'), btn('overlap', 'overlap', 'Overlap'), h('hr'), btn('align', 'align', 'Align', 'L'), mir, btn('drop', 'drop', 'Drop', 'D'), h('hr'), btn('plane', 'plane', 'Workplane', 'W'), btn('measure', 'measure', 'Measure', 'R'), btn('note', 'mark', 'Mark up', 'N'), btn('commands', 'prompt', 'Commands', 'K'));
  const grid = h('div', { class: 'shapes' }), partsBox = h('div', { class: 'shapes' }), tab = (t: string, on: HTMLElement, off: HTMLElement) => h('button', { onclick: (e: Event) => { on.hidden = false; off.hidden = true; tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); if (on === partsBox) showParts(); } }, t), tabs: HTMLElement = h('div', { class: 'seg' }, tab('Shapes', grid, partsBox), tab('My parts', partsBox, grid)); tabs.firstElementChild!.classList.add('on'); partsBox.hidden = true;
  /** Press and release adds a shape in free space; dragging places it. */
  const tile = (label: string, pic: string, place: (at?: Vec3) => unknown, extra?: HTMLElement) => {
    const b = h('button', { class: 'shape', title: label }, h('img', { src: pic, alt: '', draggable: 'false' }), h('span', {}, label)); let dragged = false;
    b.addEventListener('pointerdown', e => { if (e.button) return; dragged = false; const x0 = e.clientX, y0 = e.clientY; let g: HTMLElement | null = null; b.setPointerCapture(e.pointerId);
      const mv = (x: PointerEvent) => { if (!g && Math.hypot(x.clientX - x0, x.clientY - y0) > 6) { dragged = true; g = h('img', { src: b.querySelector('img')!.src, class: 'ghost-shape', alt: '' }); document.body.append(g); } if (g) g.style.transform = `translate(${x.clientX}px,${x.clientY}px) translate(-50%,-60%)`; }, up = (x: PointerEvent) => { b.removeEventListener('pointermove', mv); b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); g?.remove(); if (g && x.type === 'pointerup') { const p = view.dropPoint(x); if (p) Promise.resolve(place(p)).catch(fail); } };
      b.addEventListener('pointermove', mv); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); });
    b.addEventListener('click', () => { if (!dragged) try { Promise.resolve(place()).catch(fail); } catch (e) { fail(e); } dragged = false; }); return extra ? h('div', { class: 'part' }, b, extra) : b;
  };
  const box = SHAPES[0], cyl = SHAPES[1], plain = SHAPES.filter(d => !d.family); palettePics ??= pictures([{ ...sample(box), hole: true }, { ...sample(cyl), hole: true }, ...plain.map(sample)]);
  grid.append(tile('Box hole', palettePics[0], p => add(box, p, true)), tile('Round hole', palettePics[1], p => add(cyl, p, true)), ...SHAPES.flatMap((d, i) => [...(d.family && d.family !== SHAPES[i - 1]?.family ? [h('h3', {}, d.family)] : []), tile(d.label, palettePics![i + 2] ?? `/shapes/${d.kind}.png`, p => add(d, p))]));
  // Detailed shapes come with a saved picture (public/shapes). If one is missing it is drawn here, a little later.
  SHAPES.forEach(d => { if (!d.family) return; const img = grid.querySelector<HTMLImageElement>(`.shape[title="${d.label}"] img`)!; img.onerror = () => { img.onerror = null; setTimeout(() => { try { img.src = pictures([sample(d)])[0]; } catch { /* the label is enough */ } }, 400); }; });
  const showParts = async () => {
    try { const list = await api.list('parts'); partsBox.replaceChildren(...(list.length ? list.map(m => tile(m.name, api.thumb('parts', m), async at => { const d = fromDoc((await api.get('parts', m.id)).doc); insert(d.nodes.map(n => ({ ...ops.translate(n, at ?? [0, 0, 0]), ...(d.nodes.length === 1 ? { name: m.name } : {}) }))); }, h('button', { class: 'ghost x', 'aria-label': `Delete ${m.name}`, onclick: async () => { if (await confirmBox('Delete part?', `"${m.name}" will be removed from My parts. Designs that use it are not affected.`, 'Delete')) { await api.remove('parts', m.id).catch(fail); showParts(); } } }, '×'))) : [h('p', { class: 'hint' }, 'Select something in your design and choose "Save as part" to reuse it here.')])); } catch (e) { fail(e); }
  };
  const palette = h('aside', { class: 'panel palette', 'aria-label': 'Shapes' }, tabs, h('div', { class: 'row' }, h('button', { onclick: () => run('sketch') }, icon('pen'), 'Draw'), h('button', { onclick: () => run('import') }, icon('upload'), 'Import')), grid, partsBox);
  const persp = h('button', { title: 'Perspective or flat view (O)', onclick: () => run('ortho') }, icon('persp'), h('span', {}, 'Perspective')), cam = h('div', { class: 'cam' }, h('button', { title: 'Home view', 'aria-label': 'Home view', onclick: () => run('home') }, icon('home')), h('button', { title: 'Zoom to fit (F)', 'aria-label': 'Zoom to fit', onclick: () => run('fit') }, icon('fit')), persp); view.el.append(cam, versionTag());
  const side = inspector(store, run, n => openSketch(c => { const s = sketchNode(c); store.replace([{ ...n, params: s.params, size: [s.size[0], s.size[1], n.size[2]] }]); }, (n.params.contours as number[][][]) ?? []));
  root.replaceChildren(h('div', { class: 'editor' }, h('header', {}, h('a', { href: place.list, class: 'back', title: 'All designs', 'aria-label': 'All designs' }, icon('back'), h('img', { src: '/icon.svg', alt: '' })), h('div', { class: 'heading' }, title, status), tools, h('div', { class: 'end' }, more, sl, exp)), palette, view.el, side));
  function bar() {
    // Align needs two shapes. Once fewer are selected it is over, instead of staying lit with nothing to do.
    if (view.mode === 'align' && movable().length < 2) return view.setMode('select');
    const n = movable().length, g = movable().some(x => x.kind === 'group'), off: Record<string, boolean> = { undo: !store.canUndo, redo: !store.canRedo, duplicate: !n, delete: !n, group: n < 2, overlap: n < 2, ungroup: !g, align: n < 2, mirror: !n, drop: !n }; for (const b of tools.querySelectorAll<HTMLButtonElement>('[data-act]')) { const a = b.dataset.act!; b.disabled = !!off[a] && a !== view.mode; b.classList.toggle('on', a === view.mode); } persp.lastElementChild!.textContent = view.isOrtho ? 'Flat' : 'Perspective'; }
  view.onMode = () => { bar(); endEdges(); marks.sync(); }; view.onEdge = onEdge; bar();

  /* ---- keyboard and drops ---- */
  const nudge = (e: KeyboardEvent) => { const s = movable(); if (!s.length) return false; const k = (store.settings.snap || 0.1) * (e.shiftKey ? 10 : 1), c = e.ctrlKey || e.metaKey, d: Record<string, Vec3> = { ArrowLeft: [-k, 0, 0], ArrowRight: [k, 0, 0], ArrowUp: c ? [0, 0, k] : [0, k, 0], ArrowDown: c ? [0, 0, -k] : [0, -k, 0] }; if (!d[e.key]) return false; store.replace(s.map(n => ops.translateIn(n, store.frame, d[e.key]))); return true; };
  const CTRL: Record<string, string> = { z: 'undo', y: 'redo', d: 'duplicate', g: 'group', a: 'all', c: 'copy', x: 'cut', v: 'paste', l: 'lock', h: 'hide' }, PLAIN: Record<string, string> = { Delete: 'delete', Backspace: 'delete', Escape: 'none', h: 'hole', s: 'solid', d: 'drop', w: 'plane', r: 'measure', l: 'align', m: 'mirror', f: 'fit', o: 'ortho', k: 'commands', n: 'note', '?': 'help' }; actions.help = () => help();
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || work.working() || document.querySelector('dialog[open]')) return; if (nudge(e)) return e.preventDefault(); const c = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key; if (c && k === 's') { e.preventDefault(); save(); return; }
    const a = c ? (k === 'g' && e.shiftKey ? 'ungroup' : k === 'z' && e.shiftKey ? 'redo' : CTRL[k]) : PLAIN[k]; if (a) { e.preventDefault(); run(a); }
  };
  const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }, dropped = (e: DragEvent) => { if (e.dataTransfer?.files.length) { e.preventDefault(); importFiles([...e.dataTransfer.files]); } }, leave = (e: BeforeUnloadEvent) => { if (dirty) { save(); e.preventDefault(); } };
  addEventListener('keydown', onKey); addEventListener('dragover', over); addEventListener('drop', dropped); addEventListener('beforeunload', leave); if (store.nodes.length) requestAnimationFrame(() => view.fit());
  return async () => { clearInterval(poll); removeEventListener('focus', catchUp); await save(); clearTimeout(timer); removeEventListener('keydown', onKey); removeEventListener('dragover', over); removeEventListener('drop', dropped); removeEventListener('beforeunload', leave); script.dispose(); view.dispose(); };
}
class QuaternionLike { constructor(private q: [number, number, number, number]) {} times(b: [number, number, number, number]): [number, number, number, number] { const [x, y, z, w] = this.q, [a, c, d, e] = b; return [w * a + x * e + y * d - z * c, w * c - x * d + y * e + z * a, w * d + x * c - y * a + z * e, w * e - x * a - y * c - z * d]; } }
function help() {
  const k: [string, string][] = [['Left drag', 'Move a shape, or box-select on empty space'], ['Right drag', 'Turn the view'], ['Middle drag', 'Slide the view'], ['Wheel', 'Zoom'], ['Shift + click', 'Add to the selection'], ['Alt + drag', 'Drag out a copy'], ['Arrows', 'Nudge (Shift: ten steps)'], ['Ctrl + ↑ ↓', 'Raise or lower'], ['H / S', 'Hole / solid'], ['Ctrl + G', 'Group (Shift: ungroup)'], ['Ctrl + D', 'Duplicate and repeat'], ['D', 'Drop to the plane'], ['L', 'Align'], ['M', 'Mirror'], ['W', 'Workplane on a face'], ['R', 'Measure'], ['F', 'Zoom to fit'], ['O', 'Perspective or flat'], ['N', 'Mark up what to change'], ['K', 'Commands'], ['Ctrl + L / H', 'Lock / hide'], ['Ctrl + Z / Y', 'Undo / redo']];
  dialog('Shortcuts', [h('dl', { class: 'keys' }, ...k.flatMap(([a, b]) => [h('dt', {}, h('kbd', {}, a)), h('dd', {}, b)]))], [{ label: 'Close', primary: true }]);
}
