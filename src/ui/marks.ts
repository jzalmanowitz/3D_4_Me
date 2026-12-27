import { describeNote, MAX_NOTE, MAX_NOTES, type Note } from '../core/notes';
import { uid } from '../core/types';
import { copyPrompt } from './assist';
import { fail, h, icon, toast } from './dom';
import type { Store } from './store';
import type { Viewport } from './viewport';

/** The list of marks: what to change, where, and what was done about it. */
export function marksPanel(store: Store, view: Viewport) {
  const rows = new Map<string, { el: HTMLElement; text: HTMLTextAreaElement; update: (m: Note) => void }>(), list = h('ul', {}), hint = h('p', { class: 'hint' }, 'Draw a loop around the part to change, or click a spot. Then type what you want. Right drag still turns the view.');
  const change = (id: string, f: Partial<Note>) => store.setNotes(store.notes.map(m => (m.id === id ? { ...m, ...f } : m))), open = () => store.notes.filter(m => !m.done);
  const again = h('button', { onclick: () => { if (view.mode !== 'note') view.setMode('note'); } }, icon('pen'), 'Mark more'), send = h('button', { class: 'primary', title: 'Copy the guide and your marks, to paste into a Claude chat', onclick: () => { copyPrompt(`Please make the changes I marked in this design. The marks are also in state().marks, and view("mark 1") shows mark 1 the way I saw it. When one is finished, call markDone(1, "what you did").\n\n${open().map(m => JSON.stringify(describeNote(m, store.nodes))).join('\n')}\n`).catch(fail); } }, icon('copy'), 'Copy for Claude'), clear = h('button', { onclick: () => store.setNotes(open()) }, 'Remove done');
  const close = h('button', { class: 'ghost', 'aria-label': 'Close marks', onclick: () => { panel.hidden = true; if (view.mode === 'note') view.setMode('note'); } }, '×'), panel = h('section', { class: 'marks', 'aria-label': 'Marks' }, h('div', { class: 'cmdhead' }, h('h2', {}, 'Marks'), close), hint, list, h('div', { class: 'row' }, again, send, clear)); panel.hidden = true;
  const row = (id: string) => {
    const num = h('button', { class: 'pin', title: 'Show it the way it was marked' }), what = h('span', { class: 'what' }), tick = h('input', { type: 'checkbox' }), text = h('textarea', { rows: 2, maxlength: MAX_NOTE, placeholder: 'What should change here?' }), reply = h('p', { class: 'reply' }), del = h('button', { class: 'ghost', onclick: () => store.setNotes(store.notes.filter(m => m.id !== id)) }, icon('trash'));
    num.onclick = () => { const m = store.notes.find(x => x.id === id); if (m) view.showMark(m); }; tick.onchange = () => change(id, { done: tick.checked || undefined, ...(tick.checked ? {} : { reply: undefined }) }); text.oninput = () => change(id, { text: text.value });
    const el = h('li', {}, h('div', { class: 'markhead' }, num, what, h('label', { class: 'check' }, tick, 'Done'), del), text, reply);
    return { el, text, update: (m: Note) => { const d = describeNote(m, store.nodes); num.textContent = String(m.n); num.setAttribute('aria-label', `Show mark ${m.n}`); text.setAttribute('aria-label', `Mark ${m.n}`); del.setAttribute('aria-label', `Delete mark ${m.n}`); what.textContent = d.object ? String(d.object) : m.ids.length ? 'Its object is gone' : 'Empty space'; tick.checked = !!m.done; if (text.value !== m.text) text.value = m.text; reply.textContent = m.reply ?? ''; reply.hidden = !m.reply; el.classList.toggle('done', !!m.done); } };
  };
  let last: Note[] | null = null, lastNodes = store.nodes, was = view.mode;
  const sync = () => {
    view.setMarks(store.liveNotes); if (view.mode !== was) { was = view.mode; if (was === 'note') panel.hidden = false; else if (!store.notes.length) panel.hidden = true; } again.classList.toggle('on', view.mode === 'note'); hint.hidden = view.mode !== 'note' && store.notes.length > 0;
    if (store.notes === last && store.nodes === lastNodes) return; if (store.dragging) return; last = store.notes; lastNodes = store.nodes;
    for (const [id, r] of rows) if (!store.notes.some(m => m.id === id)) { r.el.remove(); rows.delete(id); }
    for (const m of store.notes) { let r = rows.get(m.id); if (!r) { r = row(m.id); rows.set(m.id, r); list.append(r.el); } r.update(m); }
    send.hidden = !open().length; clear.hidden = !store.notes.some(m => m.done); list.hidden = !store.notes.length;
  };
  store.subscribe(sync);
  view.onMark = m => {
    if (store.notes.length >= MAX_NOTES) { toast(`A design can have up to ${MAX_NOTES} marks. Remove some first.`, 'error'); return; }
    const id = uid(); store.setNotes([...store.notes, { ...m, id, n: Math.max(0, ...store.notes.map(x => x.n)) + 1, text: '' }]); panel.hidden = false; rows.get(id)!.el.scrollIntoView({ block: 'nearest' }); rows.get(id)!.text.focus();
  };
  view.onPin = id => { panel.hidden = false; const r = rows.get(id); r?.el.scrollIntoView({ block: 'nearest' }); r?.text.focus(); };
  sync(); return { panel, sync };
}
