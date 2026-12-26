import { api, type Meta } from './api';
import { dialog, h, toast } from './dom';
import { face } from './people';

async function choose(name: string, ownerId: string | undefined, shared: string[], text: (owner?: string) => string, save: (ids: string[]) => Promise<void>, extra?: string) {
  const people = await api.people(), others = people.filter(p => p.id !== ownerId), owner = people.find(p => p.id === ownerId);
  if (!others.length) throw new Error('Add another person first: choose your name on the front page, then Add person');
  const boxes = others.map(p => { const c = h('input', { type: 'checkbox', value: p.id }); c.checked = shared.includes(p.id); return { p, c }; });
  dialog(`Share "${name}"`, [h('p', { class: 'hint' }, text(owner?.name)), extra ? h('p', { class: 'hint' }, extra) : null, h('div', { class: 'sharelist' }, ...boxes.map(({ p, c }) => h('label', { class: 'check' }, c, face(p), p.name)))],
    [{ label: 'Cancel' }, { label: 'Save', primary: true, run: async () => { const on = boxes.filter(b => b.c.checked); await save(on.map(b => b.p.id)); toast(on.length ? `Shared with ${on.map(b => b.p.name).join(', ')}` : 'No longer shared'); } }]);
}
/** Choose who can open and change a design. Everyone works on the same one. */
export async function openShare(id: string, done: (m: Meta) => void) {
  const [m, folders] = await Promise.all([api.meta(id), api.folders()]), f = folders.find(x => x.id === m.folder && x.shared.length);
  await choose(m.name, m.owner, m.shared ?? [], o => `Everyone ticked works on the same design${o ? `, which belongs to ${o}` : ''}. Take turns: if two people change it at once, the second is asked what to keep.`, async ids => done(await api.update('designs', id, { shared: ids })), f && `It is also shared with everyone who has the folder "${f.name}".`);
}
/** Share a folder: everything in it now, and everything put in it later. */
export async function openFolderShare(id: string, done: () => void) {
  const f = (await api.folders()).find(x => x.id === id); if (!f) throw new Error('That folder is no longer there');
  await choose(f.name, f.owner, f.shared, () => 'Everyone ticked can open and change every design in this folder, including ones you add later.', async ids => { await api.editFolder(id, { shared: ids }); done(); });
}
