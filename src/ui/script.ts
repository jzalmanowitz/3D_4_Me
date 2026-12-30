import { describe, HELP, runCommands } from '../core/commands';
import { describeNote, MAX_NOTE } from '../core/notes';
import { badEdges, exportNodes } from '../core/io';
import type { Node, Vec3 } from '../core/types';
import { errorText, fail, h } from './dom';
import { copyPrompt, offer } from './assist';
import type { Store } from './store';
import type { Viewport } from './viewport';
import * as work from './work';

interface Answer { ok: boolean; results?: unknown[]; error?: string }
export interface Script {
  help(): typeof HELP; state(): object; run(commands: unknown): Answer; runAsync(commands: unknown): Promise<Answer>;
  view(from?: string): string; screen(point: Vec3): number[]; undo(): object; redo(): object; save(): Promise<object>; check(): object;
  marks(): object[]; markDone(mark: number, reply?: string): object;
}
const VIEWS: Record<string, [number, number, number]> = { front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 0, 1], under: [0, 0, -1], corner: [-0.45, -0.85, 0.6] };

/** The same command set as a page object (for scripts) and as a visible panel (for people, and for assistants that can only read and type). */
export function scripting(store: Store, view: Viewport, name: () => string, save: () => Promise<string>): { panel: HTMLElement; toggle: () => void; dispose: () => void } {
  /** Marks are wishes. Tips in ready-made designs only explain, so assistants are not asked to act on them. */
  const asked = () => store.notes.filter(m => !m.tip);
  const api: Script = {
    help: () => HELP,
    state: () => ({ design: name(), units: 'mm', plane: [store.settings.planeW, store.settings.planeD], selected: store.selected.map(n => n.name), objects: store.nodes.map(describe), ...(asked().some(m => !m.done) ? { marks: asked().filter(m => !m.done).map(m => describeNote(m, store.nodes)) } : {}) }),
    run(commands) {
      try { const r = runCommands(store.nodes, typeof commands === 'string' ? JSON.parse(commands) : commands, store.selection); if (r.nodes !== store.nodes) store.commit(r.nodes); if (r.selection) store.select(r.selection); return { ok: true, results: r.results }; }
      catch (e) { return { ok: false, error: errorText(e) }; }
    },
    /** Same as run, but heavy work happens in the background so the page stays alive and can be cancelled. */
    async runAsync(commands) {
      try {
        const list = typeof commands === 'string' ? JSON.parse(commands) : commands; if (work.working()) throw new Error('Something else is still running'); if (!work.heavy(store.nodes, list)) return api.run(list);
        const r = await work.commands(store.nodes, list, store.selection); if (r.nodes.length !== store.nodes.length || r.nodes.some((n, i) => JSON.stringify(n) !== JSON.stringify(store.nodes[i]))) store.commit(r.nodes); if (r.selection) store.select(r.selection); return { ok: true, results: r.results };
      } catch (e) { return { ok: false, error: e instanceof work.Cancelled ? 'Cancelled. Nothing was changed' : errorText(e) }; }
    },
    view(from = 'corner') { const k = /^mark (\d+)$/i.exec(from), m = k && store.notes.find(x => x.n === +k[1]); if (m) { view.showMark(m); return `Showing mark ${m.n} as the person saw it`; } const v = VIEWS[from]; if (!v) return `Views: ${[...Object.keys(VIEWS), ...store.notes.map(x => `mark ${x.n}`)].join(', ')}`; view.look(v); view.fit(); return `Showing ${from}`; },
    /** Where a point of the design is on the page, for clicking on it. */
    screen(point) { return view.pagePoint(point); },
    undo() { store.undo(); return this.state(); }, redo() { store.redo(); return this.state(); }, async save() { return { status: await save() }; },
    /** What the person circled or pointed at, and what they want there. Done ones are included. */
    marks: () => asked().map(m => describeNote(m, store.nodes)),
    markDone(mark, reply = '') { const m = asked().find(x => x.n === Number(mark)); if (!m) throw new Error(asked().length ? `There is no mark ${mark}. Marks: ${asked().map(x => x.n).join(', ')}` : 'There are no marks in this design'); store.setNotes(store.notes.map(x => (x === m ? { ...x, done: true, reply: String(reply).slice(0, MAX_NOTE) || undefined } : x))); return { mark: m.n, done: true, left: asked().filter(x => !x.done).length }; },
    /** Things worth fixing before printing. */
    check() {
      const solids = store.nodes.filter((n: Node) => !n.hole && !n.hidden), notes: string[] = []; if (!solids.length) return { ready: false, notes: ['There are no solid objects'] };
      for (const n of store.nodes) if (n.hole) notes.push(`"${n.name}" is a loose hole. Group it with a solid to make it cut`);
      for (const n of solids) { const z = (describe(n).min as number[])[2]; if (z < -0.01) notes.push(`"${n.name}" goes ${-z} mm below the plane`); else if (z > 0.01) notes.push(`"${n.name}" starts ${z} mm above the plane, which is fine if something holds it up`); }
      const { planeW: w, planeD: dd } = store.settings; for (const n of solids) { const { min, max } = describe(n) as { min: number[]; max: number[] }; if (min[0] > w / 2 || max[0] < -w / 2 || min[1] > dd / 2 || max[1] < -dd / 2) notes.push(`"${n.name}" is completely off the workplane`); }
      const stl = exportNodes(solids, 'stl'), bad = badEdges(stl); if (bad) notes.push(`${bad} edge${bad === 1 ? '' : 's'} where shapes touch only along a line. A slicer may call this non-manifold: overlap the shapes a little, or leave a small gap`); return { ready: !notes.length, triangles: (stl.length - 84) / 50, notes };
    },
  };
  offer(api); const mine = window.app3d4me;
  const input = h('textarea', { rows: 6, spellcheck: 'false', 'aria-label': 'Commands to run, as JSON', placeholder: '{"do":"add","shape":"box","name":"Base","size":[40,30,10]}' }), out = h('pre', { 'aria-label': 'Command result', 'aria-live': 'polite', tabindex: 0 }, 'Results appear here. Press Help for the full list.');
  const show = (v: unknown) => { out.textContent = JSON.stringify(v, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)(?:,\s+(-?[\d.]+))?\s+\]/g, (_, a, b, c) => `[${[a, b, c].filter(x => x !== undefined).join(', ')}]`); }, go = async () => { if (!input.value.trim()) return; const a = heavyText(input.value) ? (out.textContent = 'Working…', await api.runAsync(input.value)) : api.run(input.value); show(a); };
  const heavyText = (t: string) => { try { return work.heavy(store.nodes, JSON.parse(t)); } catch { return false; } };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
  const btn = (t: string, f: () => void, cls = '') => h('button', { onclick: f, class: cls }, t);
  const panel = h('section', { class: 'commands', 'aria-label': 'Commands' }, h('div', { class: 'cmdhead' }, h('h2', {}, 'Commands'), h('button', { class: 'ghost', 'aria-label': 'Close commands', onclick: () => { panel.hidden = true; } }, '×')), h('p', { class: 'hint' }, 'Build with exact text commands. Assistants such as Claude can type here, or call window.app3d4me.run() from the page.'), input, h('div', { class: 'row' }, btn('Run', go, 'primary'), btn('List objects', async () => { try { await work.settle(store.nodes); show(api.state()); } catch (e) { show({ error: errorText(e) }); } }), btn('Check for printing', async () => { try { await work.settle(store.nodes); show(api.check()); } catch (e) { show({ error: errorText(e) }); } }), btn('Help', () => show(HELP))), btn('Copy guide for Claude', () => { copyPrompt().catch(fail); }), out);
  panel.hidden = true;
  return { panel, toggle: () => { panel.hidden = !panel.hidden; if (!panel.hidden) input.focus(); }, dispose: () => { if (window.app3d4me === mine) offer(); } };
}
