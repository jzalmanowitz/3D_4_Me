import { describe, HELP, runCommands } from '../core/commands';
import { exportNodes } from '../core/io';
import type { Node } from '../core/types';
import { errorText, h } from './dom';
import type { Store } from './store';
import type { Viewport } from './viewport';

export interface Script {
  help(): typeof HELP; state(): object; run(commands: unknown): { ok: boolean; results?: unknown[]; error?: string };
  view(from?: string): string; undo(): object; redo(): object; save(): Promise<object>; check(): object;
}
declare global { interface Window { app3d4me?: Script } }
const VIEWS: Record<string, [number, number, number]> = { front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 0, 1], under: [0, 0, -1], corner: [-0.45, -0.85, 0.6] };

/** The same command set as a page object (for scripts) and as a visible panel (for people, and for assistants that can only read and type). */
export function scripting(store: Store, view: Viewport, name: () => string, save: () => Promise<string>): { panel: HTMLElement; toggle: () => void; dispose: () => void } {
  const api: Script = {
    help: () => HELP,
    state: () => ({ design: name(), units: 'mm', plane: [store.settings.planeW, store.settings.planeD], selected: store.selected.map(n => n.name), objects: store.nodes.map(describe) }),
    run(commands) {
      try { const r = runCommands(store.nodes, typeof commands === 'string' ? JSON.parse(commands) : commands, store.selection); if (r.nodes !== store.nodes) store.commit(r.nodes); if (r.selection) store.select(r.selection); return { ok: true, results: r.results }; }
      catch (e) { return { ok: false, error: errorText(e) }; }
    },
    view(from = 'corner') { const v = VIEWS[from]; if (!v) return `Views: ${Object.keys(VIEWS).join(', ')}`; view.look(v); view.fit(); return `Showing ${from}`; },
    undo() { store.undo(); return this.state(); }, redo() { store.redo(); return this.state(); }, async save() { return { status: await save() }; },
    /** Things worth fixing before printing. */
    check() {
      const solids = store.nodes.filter((n: Node) => !n.hole && !n.hidden), notes: string[] = []; if (!solids.length) return { ready: false, notes: ['There are no solid objects'] };
      for (const n of store.nodes) if (n.hole) notes.push(`"${n.name}" is a loose hole. Group it with a solid to make it cut`);
      for (const n of solids) { const z = (describe(n).min as number[])[2]; if (z < -0.001) notes.push(`"${n.name}" goes ${-z} mm below the plane`); else if (z > 0.001) notes.push(`"${n.name}" starts ${z} mm above the plane, which is fine if something holds it up`); }
      const stl = exportNodes(solids, 'stl'); return { ready: !notes.length, triangles: (stl.length - 84) / 50, notes };
    },
  };
  window.app3d4me = api;
  const input = h('textarea', { rows: 6, spellcheck: 'false', 'aria-label': 'Commands to run, as JSON', placeholder: '{"do":"add","shape":"box","name":"Base","size":[40,30,10]}' }), out = h('pre', { 'aria-label': 'Command result', 'aria-live': 'polite', tabindex: 0 }, 'Results appear here. Press Help for the full list.');
  const show = (v: unknown) => { out.textContent = JSON.stringify(v, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)(?:,\s+(-?[\d.]+))?\s+\]/g, (_, a, b, c) => `[${[a, b, c].filter(x => x !== undefined).join(', ')}]`); }, go = () => { if (input.value.trim()) show(api.run(input.value)); };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
  const btn = (t: string, f: () => void, cls = '') => h('button', { onclick: f, class: cls }, t);
  const panel = h('section', { class: 'commands', 'aria-label': 'Commands' }, h('div', { class: 'cmdhead' }, h('h2', {}, 'Commands'), h('button', { class: 'ghost', 'aria-label': 'Close commands', onclick: () => { panel.hidden = true; } }, '×')), h('p', { class: 'hint' }, 'Build with exact text commands. Assistants such as Claude can type here, or call window.app3d4me.run() from the page.'), input, h('div', { class: 'row' }, btn('Run', go, 'primary'), btn('List objects', () => show(api.state())), btn('Check for printing', () => show(api.check())), btn('Help', () => show(HELP))), out);
  panel.hidden = true;
  return { panel, toggle: () => { panel.hidden = !panel.hidden; if (!panel.hidden) input.focus(); }, dispose: () => { if (window.app3d4me === api) delete window.app3d4me; } };
}
