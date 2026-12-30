import { claudeButton } from './assist';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { DESIGN_FILE, designName, fromDoc, isDesignFile, toDoc, writeDesign } from '../core/io';
import { DEFAULT_SETTINGS, type Doc } from '../core/types';
import { api, place, type Folder, type Meta, type Person } from './api';
import { face } from './people';
import { deleteFolder, moveDialog, moveTo, newFolder, sameTag, tagsDialog } from './organize';
import { openFolderShare, openShare } from './share';
import { ask, confirmBox, dialog, download, errorText, fail, fileName, h, icon, menu, pickFiles, toast, toggleTheme, versionTag } from './dom';
import { importFile, MODEL_TYPES } from './files';
import { LEARN, learnTile, lessonCards } from './learn';
import { pictures } from './render';
import { group } from '../core/ops';

const ago = (t: number) => { const s = (Date.now() - t) / 1000, f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }); return s < 60 ? 'just now' : s < 3600 ? f.format(-Math.round(s / 60), 'minute') : s < 86400 ? f.format(-Math.round(s / 3600), 'hour') : s < 2592000 ? f.format(-Math.round(s / 86400), 'day') : new Date(t).toLocaleDateString(); };
const readDesign = (text: string): Doc => { try { return JSON.parse(text); } catch { throw new Error('This design file is damaged or incomplete, so it could not be opened. Try another copy of it'); } };
const DRAG = 'application/x-3d4me-design', LIST = 'library.json';
export async function openGallery(root: HTMLElement, hasPassword: boolean, person: Person, folder: string | null, leave: () => void): Promise<() => Promise<void>> {
  document.title = '3D_4_Me'; const names = new Map((await api.people()).map(p => [p.id, p.name])), mine = (m: Meta) => m.owner === person.id; let [all, folders] = await Promise.all([api.list('designs'), api.folders()]), trash = false, picked: string[] = []; const learning = folder === LEARN; if (learning) folder = null; place.list = learning ? `#/${LEARN}` : folder ? `#/f/${folder}` : '#/'; const grid = h('div', { class: 'cards' }), sharedGrid = h('div', { class: 'cards' }), folderGrid = h('div', { class: 'folders' }), sharedFolders = h('div', { class: 'folders' }), tagBar = h('div', { class: 'tagbar', role: 'group', 'aria-label': 'Show only these tags' }), sharedBox = h('section', { class: 'sharedbox' }, h('h2', {}, 'Shared with you'), sharedFolders, sharedGrid), search = h('input', { type: 'search', placeholder: 'Search designs', 'aria-label': 'Search designs' }), title = `${person.name}’s designs`, head = h('h1', {}, title);
  const refresh = async () => { [all, folders] = await Promise.all([api.list('designs'), api.folders()]); draw(); }, into = () => { const f = folders.find(x => x.id === folder); return f?.owner === person.id ? f.id : undefined; }, go = (m: Meta) => { location.hash = `#/d/${m.id}`; }, blank = (): Doc => toDoc([], DEFAULT_SETTINGS);
  const bring = async (files: File[]) => {
    let n = 0; const made: Meta[] = [], one = async (name: string, d: Doc, was?: Listed) => { fromDoc(d); made.push(await api.create('designs', name, d, coverOf(d), { folder: was?.folder ? (await api.folderNamed(was.folder)).id : into(), tags: was?.tags })); n++; };
    for (const f of files) try {
      const name = isDesignFile(f.name) ? designName(f.name) : f.name.replace(/\.[^.]+$/, '');
      if (/\.zip$/i.test(f.name)) { const z = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: x => x.name === LIST || isDesignFile(x.name) }), was = readList(z[LIST]); delete z[LIST]; for (const [k, v] of Object.entries(z)) await one(designName(k.replace(/^.*\//, '')).replace(/ \[[0-9a-f]+\]$/, ''), readDesign(strFromU8(v)), was[k]); }
      else if (isDesignFile(f.name)) await one(name, readDesign(await f.text())); else await one(name, toDoc(await importFile(f), DEFAULT_SETTINGS));
    } catch (e) { fail(new Error(`${f.name}: ${errorText(e)}`)); }
    if (n === 1 && files.length === 1) go(made[0]); else if (n) { toast(`Added ${n} designs`); refresh(); }
  };
  const backup = async () => { const list = all.filter(m => !m.trashed && mine(m)); if (!list.length) throw new Error('There are no designs to back up'); const z: Record<string, Uint8Array> = {}, was: Record<string, Listed> = {}; for (const m of list) { const f = folders.find(x => x.id === m.folder)?.name, k = `${f ? `${fileName(f)}/` : ''}${fileName(m.name)} [${m.id}]${DESIGN_FILE}`; z[k] = strToU8(writeDesign((await api.get('designs', m.id)).doc)); was[k] = { folder: f, tags: m.tags }; } z[LIST] = strToU8(JSON.stringify(was)); download(`3D_4_Me ${fileName(person.name)} ${new Date().toISOString().slice(0, 10)}.zip`, zipSync(z)); };
  const sendCopy = async (m: Meta) => {
    const others = (await api.people()).filter(p => p.id !== person.id); if (!others.length) throw new Error('Add another person first: choose your name at the top, then Add person');
    const to = h('select', { 'aria-label': 'Send to' }, ...others.map(p => h('option', { value: p.id }, p.name)));
    dialog('Send a copy', [h('p', {}, `They get their own copy of "${m.name}". Yours stays as it is.`), h('label', { class: 'field' }, 'Send to', to)], [{ label: 'Cancel' }, { label: 'Send copy', primary: true, run: async () => { await api.copy(m.id, to.value); toast(`Sent to ${others.find(p => p.id === to.value)!.name}`); } }]);
  };
  const allTags = () => { const out: string[] = []; for (const m of all) for (const t of m.tags ?? []) if (!out.some(x => sameTag(x, t))) out.push(t); return out.sort((a, b) => a.localeCompare(b)); };
  const card = (m: Meta, where?: string) => {
    const tagIt = { label: 'Tags…', icon: 'tag', run: () => tagsDialog(m, allTags(), refresh) };
    const dots = h('button', { class: 'ghost', 'aria-label': `Options for ${m.name}`, onclick: () => menu(dots, m.trashed ? [{ label: 'Restore', icon: 'undo', run: async () => { await api.update('designs', m.id, { trashed: false }); refresh(); } }, { label: 'Delete forever', icon: 'trash', danger: true, run: async () => { if (await confirmBox('Delete forever?', `"${m.name}" and its earlier versions will be gone for good.`, 'Delete forever')) { await api.remove('designs', m.id); refresh(); } } }]
      : !mine(m) ? [tagIt, { label: 'Make my own copy', icon: 'copy', run: async () => { await api.copy(m.id, person.id); refresh(); } }, ...(m.shared?.includes(person.id) && !folders.some(f => f.id === m.folder) ? [{ label: 'Remove from my list', icon: 'trash', danger: true, run: async () => { const now = await api.meta(m.id); await api.update('designs', m.id, { shared: (now.shared ?? []).filter(p => p !== person.id) }); refresh(); } }] : [])]
      : [{ label: 'Share…', icon: 'people', run: () => openShare(m.id, () => refresh()) }, { label: 'Move to folder…', icon: 'folder', run: () => moveDialog(m, refresh) }, tagIt, { label: 'Rename', icon: 'pen', run: async () => { const n = await ask('Rename design', m.name); if (n) { await api.update('designs', m.id, { name: n }); refresh(); } } }, { label: 'Duplicate', icon: 'copy', run: async () => { await api.copy(m.id); refresh(); } }, { label: 'Send a copy to…', icon: 'out', run: () => sendCopy(m) }, { label: 'Move to trash', icon: 'trash', danger: true, run: async () => { await api.update('designs', m.id, { trashed: true }); refresh(); } }]) }, icon('more'));
    const img = h('img', { src: api.thumb('designs', m), alt: '', loading: 'lazy', draggable: 'false' }); img.onerror = () => img.replaceWith(h('div', { class: 'nopic' }, icon('plane'))); return h('article', { class: 'card', ...(mine(m) && !m.trashed ? { draggable: 'true', ondragstart: (e: DragEvent) => { e.dataTransfer!.setData(DRAG, m.id); e.dataTransfer!.effectAllowed = 'move'; } } : {}) }, m.trashed ? h('div', { class: 'pic' }, img) : h('a', { href: `#/d/${m.id}`, class: 'pic', draggable: 'false', 'aria-label': `Open ${m.name}` }, img), h('div', { class: 'meta' }, h('div', {}, h('strong', {}, m.name), h('small', {}, `${ago(m.updated)} · ${m.count} object${m.count === 1 ? '' : 's'}`), mine(m) ? (m.shared?.length ? h('small', { class: 'with' }, icon('people'), m.shared.map(p => names.get(p)).filter(Boolean).join(', ')) : null) : h('small', { class: 'with' }, icon('people'), `From ${names.get(m.owner!) ?? 'someone'}`), where ? h('small', { class: 'with' }, icon('folder'), where) : null, m.tags?.length ? h('div', { class: 'tags' }, ...m.tags.map(t => h('span', { class: 'tag' }, t))) : null), dots));
  };
  const binBtn = h('button', { onclick: () => { trash = !trash; draw(); } });
  /** Designs dragged from the list carry this, so they are not mistaken for dropped files. */
  const target = (el: HTMLElement, f: Folder | null) => {
    el.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes(DRAG)) { e.preventDefault(); el.classList.add('into'); } }); el.addEventListener('dragleave', () => el.classList.remove('into'));
    el.addEventListener('drop', async e => { el.classList.remove('into'); const m = all.find(x => x.id === e.dataTransfer?.getData(DRAG)); if (!m) return; e.preventDefault(); try { await moveTo(m, f); await refresh(); } catch (x) { fail(x); } }); return el;
  };
  const inFolder = (f: Folder) => all.filter(m => !m.trashed && m.folder === f.id), sharedWith = (ids: string[]) => ids.map(p => names.get(p)).filter(Boolean).join(', ');
  const folderInfo = (f: Folder) => (f.owner !== person.id ? h('small', { class: 'with' }, icon('people'), `From ${names.get(f.owner) ?? 'someone'}`) : f.shared.length ? h('small', { class: 'with' }, icon('people'), sharedWith(f.shared)) : null);
  const folderMenu = (f: Folder) => {
    const left = async () => { if (folder) location.hash = '#/'; else await refresh(); };
    const b = h('button', { class: 'ghost', 'aria-label': `Options for folder ${f.name}`, onclick: () => menu(b, f.owner === person.id ? [{ label: 'Share folder…', icon: 'people', run: () => openFolderShare(f.id, refresh) }, { label: 'Rename folder', icon: 'pen', run: async () => { const n = await ask('Rename folder', f.name); if (n) { await api.editFolder(f.id, { name: n }); await refresh(); } } }, { label: 'Delete folder…', icon: 'trash', danger: true, run: () => deleteFolder(f, inFolder(f).length, left) }]
      : [{ label: 'Remove from my list', icon: 'trash', danger: true, run: async () => { const now = (await api.folders()).find(x => x.id === f.id); if (now) await api.editFolder(f.id, { shared: now.shared.filter(p => p !== person.id) }); await left(); } }]) }, icon('more')); return b;
  };
  const folderTile = (f: Folder) => { const n = inFolder(f).length, el = h('article', { class: 'folder' }, h('a', { href: `#/f/${f.id}`, draggable: 'false' }, icon('folder'), h('div', {}, h('strong', {}, f.name), h('small', {}, `${n} design${n === 1 ? '' : 's'}`), folderInfo(f))), folderMenu(f)); return f.owner === person.id ? target(el, f) : el; };
  const addFolder = h('button', { onclick: async () => { try { if (await newFolder()) await refresh(); } catch (e) { fail(e); } } }, icon('folder'), 'New folder'), up = target(h('a', { class: 'up', href: '#/', draggable: 'false' }, icon('back'), 'All designs'), null), headEnd = h('div', { class: 'headend' });
  const lessons = lessonCards(() => all.filter(mine).map(m => m.name), go), learnHint = h('p', { class: 'learnhint' }, 'Open one to get your own copy, with numbered tips on it. Click a piece, press Ungroup, and see what it is made of. You cannot break anything here.');
  function draw() {
    // The Learn folder shows the lessons until someone searches or opens the trash.
    if (learning && !trash && !search.value.trim()) { head.textContent = 'Learn'; up.hidden = false; headEnd.replaceChildren(); binBtn.replaceChildren(icon('trash'), `Trash (${all.filter(m => m.trashed).length})`); tagBar.hidden = folderGrid.hidden = sharedBox.hidden = true; learnHint.hidden = false; grid.replaceChildren(...lessons); return; }
    learnHint.hidden = true;
    const known = new Map(folders.map(f => [f.id, f])), here = folder && known.get(folder), q = search.value.trim().toLowerCase();
    if (folder && !here) { folder = null; place.list = '#/'; history.replaceState(null, '', '#/'); toast('That folder is no longer there. Here are all your designs.', 'error'); }
    const scope = all.filter(m => !!m.trashed === trash && (trash || !here || m.folder === here.id)), counts = new Map<string, number>(); for (const m of scope) for (const t of m.tags ?? []) { const k = [...counts.keys()].find(x => sameTag(x, t)) ?? t; counts.set(k, (counts.get(k) ?? 0) + 1); }
    picked = picked.filter(t => [...counts.keys()].some(x => sameTag(x, t))); const finding = !!q || !!picked.length;
    tagBar.replaceChildren(...[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, n]) => { const on = picked.some(x => sameTag(x, t)); return h('button', { class: `tag${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: () => { picked = on ? picked.filter(x => !sameTag(x, t)) : [...picked, t]; draw(); } }, t, h('small', {}, String(n))); })); tagBar.hidden = !counts.size;
    const hit = (m: Meta) => (!q || m.name.toLowerCase().includes(q) || !!m.tags?.some(t => t.toLowerCase().includes(q))) && picked.every(t => m.tags?.some(x => sameTag(x, t)));
    // On the front page, looking for something looks inside folders too.
    const loose = (m: Meta) => trash || !!here || finding || !known.has(m.folder ?? ''), found = scope.filter(m => hit(m) && loose(m)), l = here ? found : found.filter(mine), sh = here ? [] : found.filter(m => !mine(m)), where = (m: Meta) => (!here && !trash && finding ? known.get(m.folder ?? '')?.name : undefined);
    head.textContent = trash ? 'Trash' : here ? here.name : title; up.hidden = trash || !here; headEnd.replaceChildren(...(trash ? [] : here ? [folderInfo(here), folderMenu(here)].filter(x => x !== null) : [addFolder]));
    binBtn.replaceChildren(icon(trash ? 'back' : 'trash'), trash ? 'Back to designs' : `Trash (${all.filter(m => m.trashed).length})`);
    const tiles = trash || here || picked.length ? [] : folders.filter(f => f.name.toLowerCase().includes(q)), own = tiles.filter(f => f.owner === person.id), theirs = tiles.filter(f => f.owner !== person.id);
    const learn = !trash && !here && !picked.length && 'learn'.includes(q); folderGrid.replaceChildren(...own.map(folderTile), ...(learn ? [learnTile()] : [])); folderGrid.hidden = !own.length && !learn; sharedFolders.replaceChildren(...theirs.map(folderTile)); sharedFolders.hidden = !theirs.length;
    const empty = finding ? (own.length || theirs.length || sh.length ? '' : 'Nothing matches that search.') : trash ? 'The trash is empty.' : here ? (here.owner === person.id ? 'This folder is empty. Start a new design here, or drag one in from the main list.' : 'This folder is empty.') : own.length ? 'Every design is in a folder.' : 'No designs yet. Start a new one, open Learn to see how things are made, or drop STL files here to bring in work from elsewhere.';
    grid.replaceChildren(...(l.length ? l.map(m => card(m, where(m))) : empty ? [h('p', { class: 'empty' }, empty)] : [])); sharedBox.hidden = !sh.length && !theirs.length; sharedGrid.replaceChildren(...sh.map(m => card(m, where(m)))); sharedGrid.hidden = !sh.length;
  }
  search.oninput = draw; // Pick up things other people have just shared.
  const again = () => { if (!document.querySelector('dialog,.menu')) refresh().catch(() => {}); }; addEventListener('focus', again); const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }, drop = (e: DragEvent) => { if (e.dataTransfer?.files.length && !e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); bring([...e.dataTransfer.files]); } }; addEventListener('dragover', over); addEventListener('drop', drop);
  const more = h('button', { 'aria-label': 'More', onclick: () => menu(more, [{ label: 'Download backup of these designs', icon: 'download', run: backup }, { label: 'Light or dark', icon: 'moon', run: toggleTheme }, ...(hasPassword ? [{ label: 'Sign out', icon: 'out', run: async () => { await api.logout(); location.reload(); } }] : [])]) }, icon('more'));
  root.replaceChildren(h('div', { class: 'gallery' }, h('header', {}, h('div', { class: 'brand' }, h('img', { src: '/icon.svg', alt: '' }), '3D_4_Me'), search, binBtn, h('button', { onclick: async () => bring(await pickFiles(`${MODEL_TYPES},.json,.3d4me,.zip`)) }, icon('upload'), 'Import'), h('button', { class: 'primary', onclick: () => api.create('designs', 'Untitled design', blank(), undefined, { folder: into() }).then(go, fail) }, icon('plus'), 'New design'), more, h('button', { class: 'whoami', title: 'Switch person', 'aria-label': `${person.name}: switch person`, onclick: leave }, face(person), person.name)), h('main', {}, up, h('div', { class: 'headrow' }, head, headEnd), tagBar, learnHint, folderGrid, grid, sharedBox), claudeButton(), versionTag())); draw();
  return async () => { removeEventListener('focus', again); removeEventListener('dragover', over); removeEventListener('drop', drop); };
}
function coverOf(d: Doc): string | undefined { try { const { nodes } = fromDoc(d); return nodes.length ? pictures([nodes.length === 1 ? nodes[0] : group(nodes)], 320)[0] : undefined; } catch { return undefined; } }
/** Which folder and tags each design in a backup had. Older backups have no list. */
interface Listed { folder?: string; tags?: string[] }
function readList(u?: Uint8Array): Record<string, Listed> { if (!u) return {}; try { return JSON.parse(strFromU8(u)); } catch { return {}; } }
