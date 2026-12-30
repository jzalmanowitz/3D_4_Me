import { toDoc } from '../core/io';
import { buildLesson, LESSONS, type Lesson } from '../core/lessons';
import { DEFAULT_SETTINGS } from '../core/types';
import { api, type Meta } from './api';
import { fail, h, icon } from './dom';
import { readHeights } from './files';

/** The address of the Learn folder. It is part of the app, not a folder anyone owns. */
export const LEARN = 'learn';
const fetchFile = async (path: string) => { const r = await fetch(path); if (!r.ok) throw new Error('That lesson could not be loaded. Refresh the page and try again'); return r.blob(); };
const dataUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error('That lesson could not be loaded')); r.readAsDataURL(b); });

/** Every opening makes a new design of your own, so a lesson can be pulled apart without spoiling it for anyone. */
async function openLesson(l: Lesson, taken: string[]): Promise<Meta> {
  const image = l.id === 'moon' ? await readHeights(new File([await fetchFile('/lessons/moon-heights.png')], 'moon.png')) : undefined, { nodes, notes } = buildLesson(l, image);
  let name = l.name; for (let i = 2; taken.includes(name); i++) name = `${l.name} ${i}`;
  return api.create('designs', name, toDoc(nodes, { ...DEFAULT_SETTINGS, ...(l.light ? { light: l.light } : {}) }, notes), await fetchFile(`/lessons/${l.id}.png`).then(dataUrl).catch(() => undefined));
}
export const learnTile = () => h('article', { class: 'folder learn' }, h('a', { href: `#/${LEARN}`, draggable: 'false' }, icon('learn'), h('div', {}, h('strong', {}, 'Learn'), h('small', {}, `${LESSONS.length} designs to take apart`))));
export function lessonCards(taken: () => string[], go: (m: Meta) => void) {
  let busy = false;
  return LESSONS.map(l => h('article', { class: 'card lesson' }, h('button', { 'aria-label': `Open ${l.name}`, onclick: async () => { if (busy) return; busy = true; try { go(await openLesson(l, taken())); } catch (e) { fail(e); } busy = false; } }, h('span', { class: 'pic' }, h('img', { src: `/lessons/${l.id}.png`, alt: '', draggable: 'false' })), h('span', { class: 'words' }, h('strong', {}, l.name), h('small', {}, l.about)))));
}
