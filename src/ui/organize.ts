import { api, me, type Folder, type Meta } from './api';
import { ask, dialog, h, toast } from './dom';

export const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const splitTags = (s: string) => s.split(',').map(t => t.trim()).filter(Boolean);

export async function newFolder(): Promise<Folder | null> { const n = await ask('New folder', ''); return n ? api.addFolder(n) : null; }

/** Move one of your designs to a folder, a new folder, or back to the main list. */
export async function moveDialog(m: Meta, done: () => void) {
  const mine = (await api.folders()).filter(f => f.owner === me.id), to = h('select', { 'aria-label': 'Folder' }, h('option', { value: '' }, 'My main list'), ...mine.map(f => h('option', { value: f.id }, f.name)), h('option', { value: 'new' }, 'New folder…'));
  const name = h('input', { type: 'text', maxlength: 60, 'aria-label': 'New folder name' }), box = h('label', { class: 'field' }, 'New folder name', name), show = () => { box.hidden = to.value !== 'new'; if (!box.hidden) name.focus(); };
  to.value = mine.some(f => f.id === m.folder) ? m.folder! : mine.length ? '' : 'new'; to.onchange = show;
  dialog(`Move "${m.name}"`, [h('label', { class: 'field' }, 'Folder', to), box], [{ label: 'Cancel' }, { label: 'Move', primary: true, run: async () => { if (to.value === 'new' && !name.value.trim()) throw new Error('Type a name for the folder'); await moveTo(m, to.value === 'new' ? await api.addFolder(name.value) : mine.find(f => f.id === to.value) ?? null); done(); } }]); show();
}
export async function moveTo(m: Meta, f: Folder | null) {
  if ((m.folder ?? null) === (f?.id ?? null)) return; await api.update('designs', m.id, { folder: f?.id ?? null });
  toast(`${f ? `Moved to ${f.name}` : 'Moved to your main list'}${f?.shared.length ? '. Everyone who shares that folder can open it now' : ''}`);
}

/** Pick from the tags you already use, or type new ones. */
export function tagsDialog(m: Meta, known: string[], done: () => void) {
  const has = m.tags ?? [], boxes = known.map(t => { const c = h('input', { type: 'checkbox' }); c.checked = has.some(x => sameTag(x, t)); return { t, c }; }), add = h('input', { type: 'text', placeholder: 'drone, to print', 'aria-label': 'New tags' });
  dialog(`Tags for "${m.name}"`, [boxes.length ? h('div', { class: 'taglist' }, ...boxes.map(({ t, c }) => h('label', { class: 'check' }, c, t))) : null, h('label', { class: 'field' }, 'New tags, with commas between', add), h('p', { class: 'hint' }, 'Only you see your tags, even on a shared design.')],
    [{ label: 'Cancel' }, { label: 'Save', primary: true, run: async () => { const fresh = splitTags(add.value).map(t => known.find(k => sameTag(k, t)) ?? t); await api.setTags(m.id, [...boxes.filter(b => b.c.checked).map(b => b.t), ...fresh]); done(); } }]); add.focus();
}

/** Deleting a folder always asks what should happen to the designs in it. */
export function deleteFolder(f: Folder, count: number, done: () => void) {
  const go = (what: 'keep' | 'trash', msg: string) => async () => { await api.removeFolder(f.id, what); toast(msg); done(); }, n = `${count} design${count === 1 ? '' : 's'}`;
  if (!count) dialog(`Delete "${f.name}"?`, [h('p', {}, 'The folder is empty.')], [{ label: 'Cancel' }, { label: 'Delete folder', danger: true, run: go('keep', 'Folder deleted') }]);
  else dialog(`Delete "${f.name}"?`, [h('p', {}, `There ${count === 1 ? 'is' : 'are'} ${n} in this folder. What should happen to ${count === 1 ? 'it' : 'them'}?`), h('p', { class: 'hint' }, `Designs in the trash can still be restored.${f.shared.length ? ' People who share this folder will no longer see them, unless a design is also shared by itself.' : ''}`)],
    [{ label: 'Cancel' }, { label: 'Move designs to trash', danger: true, run: go('trash', `Folder deleted, ${n} moved to the trash`) }, { label: 'Keep designs in main list', primary: true, run: go('keep', `Folder deleted, ${n} moved to your main list`) }]);
}
