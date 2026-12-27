import { follow, type Note } from '../core/notes';
import { DEFAULT_SETTINGS, WORLD, type Frame, type Node, type Settings } from '../core/types';
/** Editor state. Node lists are immutable, so history is just a stack of references. */
export class Store {
  nodes: Node[] = []; notes: Note[] = []; settings: Settings = DEFAULT_SETTINGS; selection: string[] = []; frame: Frame = WORLD;
  private past: Node[][] = []; private future: Node[][] = []; private base: Node[] | null = null; private subs: ((saved: boolean) => void)[] = [];
  subscribe(f: (changed: boolean) => void) { this.subs.push(f); }
  private emit(changed = false) { if (!this.base && this.notes.length) { const n = this.liveNotes; if (n.some((m, i) => m !== this.notes[i])) this.notes = n; } if (!this.base) this.marked = this.nodes; for (const f of this.subs) f(changed); }
  get selected() { const s = new Set(this.selection); return this.nodes.filter(n => s.has(n.id)); }
  /** Something about the shapes on show changed, though the design did not. */
  touch() { this.emit(); }
  /** The design the marks were last matched to. */
  private marked: Node[] = [];
  /** Marks where their objects are right now, also in the middle of a drag. */
  get liveNotes() { return this.notes.map(m => follow(m, this.nodes, this.marked)); }
  /** Marks are not part of undo: they are about the design, not in it. */
  setNotes(notes: Note[]) { this.notes = notes; this.emit(true); }
  load(nodes: Node[], settings: Settings, notes: Note[] = []) { this.nodes = this.marked = nodes; this.notes = notes; this.settings = settings; this.past = []; this.future = []; this.selection = []; this.frame = WORLD; this.emit(); }
  select(ids: string[]) { this.selection = [...new Set(ids)]; this.emit(); }
  setFrame(f: Frame) { this.frame = f; this.emit(); }
  setSettings(s: Partial<Settings>) { this.settings = { ...this.settings, ...s }; this.emit(true); }
  /** Show an in-progress change (dragging) without adding history. */
  preview(nodes: Node[]) { this.base ??= this.nodes; this.nodes = nodes; this.emit(); }
  cancelPreview() { if (this.base) { this.nodes = this.base; this.base = null; this.emit(); } }
  commit(nodes: Node[], selection?: string[]) {
    const before = this.base ?? this.nodes; this.base = null;
    if (before !== nodes) { this.past.push(before); if (this.past.length > 200) this.past.shift(); this.future = []; }
    this.nodes = nodes; if (selection) this.selection = selection; this.prune(); this.emit(true);
  }
  replace(changed: Node[], preview = false) { const m = new Map(changed.map(n => [n.id, n])), next = this.nodes.map(n => m.get(n.id) ?? n); if (preview) this.preview(next); else this.commit(next); }
  private prune() { const s = new Set(this.nodes.map(n => n.id)); this.selection = this.selection.filter(i => s.has(i)); }
  get dragging() { return this.base !== null; }
  get canUndo() { return this.past.length > 0; } get canRedo() { return this.future.length > 0; }
  undo() { if (this.base) return this.cancelPreview(); const p = this.past.pop(); if (p) { this.future.push(this.nodes); this.nodes = p; this.prune(); this.emit(true); } }
  redo() { const p = this.future.pop(); if (p) { this.past.push(this.nodes); this.nodes = p; this.prune(); this.emit(true); } }
}
