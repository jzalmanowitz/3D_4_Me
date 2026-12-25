import { claudeButton } from './assist';
import { defaultParams, SHAPES } from '../core/shapes';
import type { Node } from '../core/types';
import { api, me, type Person } from './api';
import { dialog, fail, h, icon, versionTag } from './dom';
import { pictures } from './render';

const LOOKS = ['star', 'heart', 'gear', 'torus', 'twist', 'dome', 'pyramid', 'paraboloid', 'sphere', 'box'], COLORS = ['#e4572e', '#f2a541', '#3aa66a', '#19b5c9', '#2d9cdb', '#8e5bd0', '#d9488b', '#7d8590'];
const memo = new Map<string, string>();
/** A person's picture is one of the app's own shapes in their colour. */
function faces(list: { shape: string; color: string }[]): string[] {
  const todo = list.filter(p => !memo.has(p.shape + p.color));
  if (todo.length) pictures(todo.map((p): Node => { const d = SHAPES.find(s => s.kind === p.shape) ?? SHAPES[0]; return { id: 'x', name: '', kind: d.kind, pos: [0, 0, 0], quat: [0, 0, 0, 1], size: d.size, color: p.color, hole: false, params: defaultParams(d) }; }), 200).forEach((u, i) => memo.set(todo[i].shape + todo[i].color, u));
  return list.map(p => memo.get(p.shape + p.color)!);
}
export const face = (p: Person) => h('img', { src: faces([p])[0], alt: '', class: 'face' });

function edit(p: Person | null, all: Person[], done: () => void) {
  let shape = p?.shape ?? LOOKS.find(l => !all.some(x => x.shape === l)) ?? 'star', color = p?.color ?? COLORS.find(c => !all.some(x => x.color === c)) ?? COLORS[0];
  const name = h('input', { type: 'text', maxlength: 40, value: p?.name ?? '' }), looks = h('div', { class: 'looks', role: 'group', 'aria-label': 'Picture' }), cols = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Colour' });
  const draw = () => {
    const f = faces(LOOKS.map(s => ({ shape: s, color }))); looks.replaceChildren(...LOOKS.map((s, i) => h('button', { type: 'button', class: s === shape ? 'on' : '', 'aria-label': `Picture: ${s}`, 'aria-pressed': String(s === shape), onclick: () => { shape = s; draw(); } }, h('img', { src: f[i], alt: '' }))));
    cols.replaceChildren(...COLORS.map(c => h('button', { type: 'button', style: `background:${c}`, class: c === color ? 'on' : '', 'aria-label': `Colour ${c}`, onclick: () => { color = c; draw(); } })));
  }; draw();
  dialog(p ? 'Edit person' : 'Add a person', [h('label', { class: 'field' }, 'Name', name), looks, cols], [...(p ? [{ label: 'Remove', danger: true, run: () => remove(p, all, done) }] : []), { label: 'Cancel' }, { label: 'Save', primary: true, run: async () => { const b = { name: name.value, shape, color }; if (p) await api.editPerson(p.id, b); else await api.addPerson(b); done(); } }]); name.focus();
}
function remove(p: Person, all: Person[], done: () => void) {
  const rest = all.filter(x => x.id !== p.id), to = h('select', { 'aria-label': 'Give their designs to' }, ...rest.map(x => h('option', { value: x.id }, x.name)));
  dialog(`Remove ${p.name}?`, [h('p', {}, rest.length ? 'Their designs and parts are kept and given to someone else.' : 'You can remove the last person only if they have no designs.'), rest.length ? h('label', { class: 'field' }, 'Give their designs to', to) : null], [{ label: 'Cancel' }, { label: 'Remove', danger: true, run: async () => { await api.removePerson(p.id, to.value || undefined); if (me.id === p.id) me.set(null); done(); } }]);
}
export async function openPeople(root: HTMLElement, picked: () => void) {
  document.title = '3D_4_Me'; let managing = false, all = await api.people();
  const reload = async () => { try { all = await api.people(); draw(); } catch (e) { fail(e); } };
  const draw = () => {
    const f = faces(all); if (!all.length) managing = false;
    root.replaceChildren(h('main', { class: 'people' }, h('div', { class: 'brand' }, h('img', { src: '/icon.svg', alt: '' }), '3D_4_Me'), h('h1', {}, managing ? 'Edit people' : all.length ? 'Who’s designing?' : 'Add the first person'), h('div', { class: 'who' },
      ...all.map((p, i) => h('button', { class: 'person', style: `--c:${p.color}`, 'aria-label': managing ? `Edit ${p.name}` : p.name, onclick: () => { if (managing) edit(p, all, reload); else { me.set(p.id); picked(); } } }, h('img', { src: f[i], alt: '' }), h('strong', {}, p.name), h('small', {}, managing ? 'Edit' : `${p.designs} design${p.designs === 1 ? '' : 's'}`))),
      h('button', { class: 'person add', onclick: () => edit(null, all, reload) }, icon('plus'), h('strong', {}, 'Add person'))), all.length ? h('button', { onclick: () => { managing = !managing; draw(); } }, icon(managing ? 'back' : 'pen'), managing ? 'Done' : 'Edit people') : h('p', { class: 'hint' }, 'Everyone gets their own designs and parts. There are no passwords, so anyone here can open anyone’s.'), claudeButton(), versionTag()));
  }; draw();
}
