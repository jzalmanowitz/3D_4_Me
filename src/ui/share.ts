import { api, type Meta } from './api';
import { dialog, h, toast } from './dom';
import { face } from './people';

/** Choose who can open and change a design. Everyone works on the same one. */
export async function openShare(id: string, done: (m: Meta) => void) {
  const [m, people] = await Promise.all([api.meta(id), api.people()]), others = people.filter(p => p.id !== m.owner), owner = people.find(p => p.id === m.owner);
  if (!others.length) throw new Error('Add another person first: choose your name on the front page, then Add person');
  const boxes = others.map(p => { const c = h('input', { type: 'checkbox', value: p.id }); c.checked = !!m.shared?.includes(p.id); return { p, c }; });
  dialog(`Share "${m.name}"`, [h('p', { class: 'hint' }, `Everyone ticked works on the same design${owner ? `, which belongs to ${owner.name}` : ''}. Take turns: if two people change it at once, the second is asked what to keep.`), h('div', { class: 'sharelist' }, ...boxes.map(({ p, c }) => h('label', { class: 'check' }, c, face(p), p.name)))],
    [{ label: 'Cancel' }, { label: 'Save', primary: true, run: async () => { const on = boxes.filter(b => b.c.checked); done(await api.update('designs', id, { shared: on.map(b => b.p.id) })); toast(on.length ? `Shared with ${on.map(b => b.p.name).join(', ')}` : 'No longer shared'); } }]);
}
