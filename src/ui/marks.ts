import { describeNote, MAX_NOTE, MAX_NOTES, type Note } from '../core/notes';
import { uid } from '../core/types';
import { copyPrompt } from './assist';
import { fail, h, icon, toast } from './dom';
import type { Store } from './store';
import type { Viewport } from './viewport';

/** The list of marks: what to change, where, and what was done about it. */
export function marksPanel(store: Store, view: Viewport) {
  const rows = new Map<string, { el: HTMLElement; text: HTMLTextAreaElement | null; update: (m: Note) => void }>(), list = h('ul', {}), hint = h('p', { class: 'hint' }, 'Draw a loop around the part to change, or click a spot. Then type what you want. Right drag still turns the view.');
  const change = (id: string, f: Partial<Note>) => store.setNotes(store.notes.map(m => (m.id === id ? { ...m, ...f } : m))), open = () => store.notes.filter(m => !m.done && !m.tip);
  const again = h('button', { onclick: () => { if (view.mode !== 'note') view.setMode('note'); } }, icon('pen'), 'Mark more'), send = h('button', { class: 'primary', title: 'Copy the guide and your marks, to paste into a Claude chat', onclick: () => { copyPrompt(`Please make the changes I marked in this design. The marks are also in state().marks, and view("mark 1") shows mark 1 the way I saw it. When one is finished, call markDone(1, "what you did").\n\n${open().map(m => JSON.stringify(describeNote(m, store.nodes))).join('\n')}\n`).catch(fail); } }, icon('copy'), 'Copy for Claude'), clear = h('button', { onclick: () => store.setNotes(store.notes.filter(m => !m.done)) }, 'Remove done'), noTips = h('button', { onclick: () => { store.setNotes(store.notes.filter(m => !m.tip)); if (!store.notes.length) panel.hidden = true; } }, 'Remove tips'), head = h('h2', {}, 'Marks');
  const close = h('button', { class: 'ghost', 'aria-label': 'Close marks', onclick: () => { panel.hidden = true; if (view.mode === 'note') view.setMode('note'); } }, '×'), panel = h('section', { class: 'marks', 'aria-label': 'Marks' }, h('div', { class: 'cmdhead' }, head, close), hint, list, h('div', { class: 'row' }, again, send, clear, noTips)); panel.hidden = true;
  /** A tip only explains, so there is nothing to type or tick. */
  const tipRow = (id: string) => {
    const num = h('button', { class: 'pin howto' }), what = h('span', { class: 'what' }), words = h('p', { class: 'reply' }), el = h('li', { class: 'howto' }, h('div', { class: 'markhead' }, num, what), words); num.onclick = () => { const m = store.notes.find(x => x.id === id); if (m) view.showMark(m); };
    return { el, text: null, update: (m: Note) => { const d = describeNote(m, store.nodes); num.textContent = String(m.n); num.title = 'Show me'; num.setAttribute('aria-label', `Show tip ${m.n}`); what.textContent = String((d.pieces as string[] | undefined)?.[0] ?? d.object ?? 'Tip'); words.textContent = m.text; } };
  };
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
    for (const m of store.notes) { let r = rows.get(m.id); if (!r) { r = m.tip ? tipRow(m.id) : row(m.id); rows.set(m.id, r); list.append(r.el); } r.update(m); }
    send.hidden = !open().length; clear.hidden = !store.notes.some(m => m.done); list.hidden = !store.notes.length; const tips = store.notes.filter(m => m.tip).length; noTips.hidden = !tips; again.hidden = view.mode !== 'note' && tips > 0 && tips === store.notes.length; head.textContent = !tips ? 'Marks' : tips === store.notes.length ? 'How it is made' : 'Tips and marks';
  };
  store.subscribe(sync);
  view.onMark = m => {
    if (store.notes.length >= MAX_NOTES) { toast(`A design can have up to ${MAX_NOTES} marks. Remove some first.`, 'error'); return; }
    const id = uid(); store.setNotes([...store.notes, { ...m, id, n: Math.max(0, ...store.notes.map(x => x.n)) + 1, text: '' }]); panel.hidden = false; rows.get(id)!.el.scrollIntoView({ block: 'nearest' }); rows.get(id)!.text!.focus();
  };
  view.onPin = id => { panel.hidden = false; const r = rows.get(id); r?.el.scrollIntoView({ block: 'nearest' }); r?.text?.focus(); r?.el.animate({ background: ['var(--hover)', 'transparent'] }, 900); };
  sync(); if (store.notes.some(m => m.tip)) panel.hidden = false; return { panel, sync };
}
