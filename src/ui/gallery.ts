import { claudeButton } from './assist';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { fromDoc, toDoc } from '../core/io';
import { DEFAULT_SETTINGS, type Doc } from '../core/types';
import { api, type Meta, type Person } from './api';
import { face } from './people';
import { openShare } from './share';
import { ask, confirmBox, dialog, download, errorText, fail, fileName, h, icon, menu, pickFiles, toast, toggleTheme, versionTag } from './dom';
import { importFile, MODEL_TYPES } from './files';
import { pictures } from './render';
import { group } from '../core/ops';

const ago = (t: number) => { const s = (Date.now() - t) / 1000, f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }); return s < 60 ? 'just now' : s < 3600 ? f.format(-Math.round(s / 60), 'minute') : s < 86400 ? f.format(-Math.round(s / 3600), 'hour') : s < 2592000 ? f.format(-Math.round(s / 86400), 'day') : new Date(t).toLocaleDateString(); };
const readDesign = (text: string): Doc => { try { return JSON.parse(text); } catch { throw new Error('This design file is damaged or incomplete, so it could not be opened. Try another copy of it'); } };
export async function openGallery(root: HTMLElement, hasPassword: boolean, person: Person, leave: () => void): Promise<() => Promise<void>> {
  document.title = '3D_4_Me'; const names = new Map((await api.people()).map(p => [p.id, p.name])), mine = (m: Meta) => m.owner === person.id; let all = await api.list('designs'), trash = false; const grid = h('div', { class: 'cards' }), sharedGrid = h('div', { class: 'cards' }), sharedBox = h('section', { class: 'sharedbox' }, h('h2', {}, 'Shared with you'), sharedGrid), search = h('input', { type: 'search', placeholder: 'Search designs', 'aria-label': 'Search designs' }), title = `${person.name}’s designs`, head = h('h1', {}, title);
  const refresh = async () => { all = await api.list('designs'); draw(); }, go = (m: Meta) => { location.hash = `#/d/${m.id}`; }, blank = (): Doc => toDoc([], DEFAULT_SETTINGS);
  const bring = async (files: File[]) => {
    let n = 0; const made: Meta[] = [], one = async (name: string, d: Doc) => { fromDoc(d); made.push(await api.create('designs', name, d, coverOf(d))); n++; };
    for (const f of files) try {
      const name = f.name.replace(/\.[^.]+$/, '');
      if (/\.zip$/i.test(f.name)) for (const [k, v] of Object.entries(unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: x => x.name.endsWith('.3d4me') }))) await one(k.replace(/^.*\//, '').replace(/( \[[0-9a-f]+\])?\.3d4me$/, ''), readDesign(strFromU8(v)));
      else if (/\.(3d4me|json)$/i.test(f.name)) await one(name, readDesign(await f.text())); else await one(name, toDoc(await importFile(f), DEFAULT_SETTINGS));
    } catch (e) { fail(new Error(`${f.name}: ${errorText(e)}`)); }
    if (n === 1 && files.length === 1) go(made[0]); else if (n) { toast(`Added ${n} designs`); refresh(); }
  };
  const backup = async () => { const list = all.filter(m => !m.trashed && mine(m)); if (!list.length) throw new Error('There are no designs to back up'); const z: Record<string, Uint8Array> = {}; for (const m of list) z[`${fileName(m.name)} [${m.id}].3d4me`] = strToU8(JSON.stringify((await api.get('designs', m.id)).doc)); download(`3D_4_Me ${fileName(person.name)} ${new Date().toISOString().slice(0, 10)}.zip`, zipSync(z)); };
  const sendCopy = async (m: Meta) => {
    const others = (await api.people()).filter(p => p.id !== person.id); if (!others.length) throw new Error('Add another person first: choose your name at the top, then Add person');
    const to = h('select', { 'aria-label': 'Send to' }, ...others.map(p => h('option', { value: p.id }, p.name)));
    dialog('Send a copy', [h('p', {}, `They get their own copy of "${m.name}". Yours stays as it is.`), h('label', { class: 'field' }, 'Send to', to)], [{ label: 'Cancel' }, { label: 'Send copy', primary: true, run: async () => { await api.copy(m.id, to.value); toast(`Sent to ${others.find(p => p.id === to.value)!.name}`); } }]);
  };
  const card = (m: Meta) => {
    const dots = h('button', { class: 'ghost', 'aria-label': `Options for ${m.name}`, onclick: () => menu(dots, m.trashed ? [{ label: 'Restore', icon: 'undo', run: async () => { await api.update('designs', m.id, { trashed: false }); refresh(); } }, { label: 'Delete forever', icon: 'trash', danger: true, run: async () => { if (await confirmBox('Delete forever?', `"${m.name}" and its earlier versions will be gone for good.`, 'Delete forever')) { await api.remove('designs', m.id); refresh(); } } }]
      : !mine(m) ? [{ label: 'Make my own copy', icon: 'copy', run: async () => { await api.copy(m.id, person.id); refresh(); } }, { label: 'Remove from my list', icon: 'trash', danger: true, run: async () => { const now = await api.meta(m.id); await api.update('designs', m.id, { shared: (now.shared ?? []).filter(p => p !== person.id) }); refresh(); } }]
      : [{ label: 'Share…', icon: 'people', run: () => openShare(m.id, () => refresh()) }, { label: 'Rename', icon: 'pen', run: async () => { const n = await ask('Rename design', m.name); if (n) { await api.update('designs', m.id, { name: n }); refresh(); } } }, { label: 'Duplicate', icon: 'copy', run: async () => { await api.copy(m.id); refresh(); } }, { label: 'Send a copy to…', icon: 'out', run: () => sendCopy(m) }, { label: 'Move to trash', icon: 'trash', danger: true, run: async () => { await api.update('designs', m.id, { trashed: true }); refresh(); } }]) }, icon('more'));
    const img = h('img', { src: api.thumb('designs', m), alt: '', loading: 'lazy' }); img.onerror = () => img.replaceWith(h('div', { class: 'nopic' }, icon('plane'))); return h('article', { class: 'card' }, m.trashed ? h('div', { class: 'pic' }, img) : h('a', { href: `#/d/${m.id}`, class: 'pic', 'aria-label': `Open ${m.name}` }, img), h('div', { class: 'meta' }, h('div', {}, h('strong', {}, m.name), h('small', {}, `${ago(m.updated)} · ${m.count} object${m.count === 1 ? '' : 's'}`), mine(m) ? (m.shared?.length ? h('small', { class: 'with' }, icon('people'), m.shared.map(p => names.get(p)).filter(Boolean).join(', ')) : null) : h('small', { class: 'with' }, icon('people'), `From ${names.get(m.owner!) ?? 'someone'}`)), dots));
  };
  const binBtn = h('button', { onclick: () => { trash = !trash; draw(); } });
  function draw() { const q = search.value.trim().toLowerCase(), l = all.filter(m => mine(m) && !!m.trashed === trash && m.name.toLowerCase().includes(q)); head.textContent = trash ? 'Trash' : title; binBtn.replaceChildren(icon(trash ? 'back' : 'trash'), trash ? 'Back to designs' : `Trash (${all.filter(m => m.trashed).length})`); grid.replaceChildren(...(l.length ? l.map(card) : [h('p', { class: 'empty' }, q ? 'Nothing matches that search.' : trash ? 'The trash is empty.' : 'No designs yet. Start a new one, or drop STL files here to bring in work from elsewhere.')])); const sh = trash ? [] : all.filter(m => !mine(m) && m.name.toLowerCase().includes(q)); sharedBox.hidden = !sh.length; sharedGrid.replaceChildren(...sh.map(card)); }
  search.oninput = draw; // Pick up things other people have just shared.
  const again = () => { if (!document.querySelector('dialog,.menu')) refresh().catch(() => {}); }; addEventListener('focus', again); const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }, drop = (e: DragEvent) => { if (e.dataTransfer?.files.length) { e.preventDefault(); bring([...e.dataTransfer.files]); } }; addEventListener('dragover', over); addEventListener('drop', drop);
  const more = h('button', { 'aria-label': 'More', onclick: () => menu(more, [{ label: 'Download backup of these designs', icon: 'download', run: backup }, { label: 'Light or dark', icon: 'moon', run: toggleTheme }, ...(hasPassword ? [{ label: 'Sign out', icon: 'out', run: async () => { await api.logout(); location.reload(); } }] : [])]) }, icon('more'));
  root.replaceChildren(h('div', { class: 'gallery' }, h('header', {}, h('div', { class: 'brand' }, h('img', { src: '/icon.svg', alt: '' }), '3D_4_Me'), search, binBtn, h('button', { onclick: async () => bring(await pickFiles(`${MODEL_TYPES},.3d4me,.zip`)) }, icon('upload'), 'Import'), h('button', { class: 'primary', onclick: () => api.create('designs', 'Untitled design', blank()).then(go, fail) }, icon('plus'), 'New design'), more, h('button', { class: 'whoami', title: 'Switch person', 'aria-label': `${person.name}: switch person`, onclick: leave }, face(person), person.name)), h('main', {}, head, grid, sharedBox), claudeButton(), versionTag())); draw();
  return async () => { removeEventListener('focus', again); removeEventListener('dragover', over); removeEventListener('drop', drop); };
}
function coverOf(d: Doc): string | undefined { try { const { nodes } = fromDoc(d); return nodes.length ? pictures([nodes.length === 1 ? nodes[0] : group(nodes)], 320)[0] : undefined; } catch { return undefined; } }
