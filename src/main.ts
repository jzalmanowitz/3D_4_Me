import '@fontsource/rubik/latin-400.css'; import '@fontsource/rubik/latin-500.css'; import '@fontsource/rubik/latin-700.css'; import './style.css';
import { loadEngine } from './load';
import { api, me } from './ui/api';
import { errorText, fail, h, toast, versionTag } from './ui/dom';
import { startAssist } from './ui/assist';
import { openEditor } from './ui/editor';
import { openGallery } from './ui/gallery';
import { openPeople } from './ui/people';

document.documentElement.dataset.theme = localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const root = document.getElementById('app')!; let close: (() => Promise<void>) | null = null, hasPassword = false, turn = 0;
function login() {
  const i = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Password', required: true }), err = h('p', { class: 'err', role: 'alert' });
  root.replaceChildren(h('form', { class: 'login', onsubmit: async (e: Event) => { e.preventDefault(); try { await api.login(i.value); route(); } catch (x) { err.textContent = errorText(x); i.select(); } } }, h('img', { src: '/icon.svg', alt: '' }), h('h1', {}, '3D_4_Me'), h('label', { class: 'field' }, 'Password', i), err, h('button', { class: 'primary' }, 'Sign in'), versionTag())); i.focus();
}
async function route() {
  const mine = ++turn; const was = close; close = null; await was?.(); if (mine !== turn) return;
  try {
    const s = await api.session(); hasPassword = s.password; if (!s.authed) return login();
    const person = (await api.people()).find(p => p.id === me.id); if (mine !== turn) return; if (!person) { me.set(null); return await openPeople(root, route); }
    const m = /^#\/d\/([a-f0-9]{16})$/.exec(location.hash), f = /^#\/f\/([a-f0-9]{16})$|^#\/(learn)$/.exec(location.hash);
    if (!m && !f && !/^#?\/?$/.test(location.hash)) { history.replaceState(null, '', '#/'); toast('That link does not lead to a design. Here are your designs instead.', 'error'); }
    const c = m ? await openEditor(root, m[1]) : await openGallery(root, hasPassword, person, f?.[1] ?? f?.[2] ?? null, () => { me.set(null); history.replaceState(null, '', '#/'); route(); }); if (mine !== turn) await c(); else close = c;
  } catch (e) { fail(e); root.replaceChildren(h('div', { class: 'login' }, h('h1', {}, 'Something went wrong'), h('p', {}, errorText(e)), h('button', { onclick: () => { location.hash = '#/'; route(); } }, 'Back to designs'))); }
}
addEventListener('hashchange', route);
// The server was updated while this tab was open. Offer a refresh; nothing is forced, and work is saved first.
addEventListener('newversion', () => {
  if (document.querySelector('.update')) return;
  const go = h('button', { class: 'primary', onclick: async () => { go.disabled = true; try { await close?.(); } catch (e) { fail(e); } close = null; location.reload(); } }, 'Refresh');
  document.body.append(h('div', { class: 'update', role: 'status' }, h('span', {}, 'A new version of 3D_4_Me is ready.'), go));
}); addEventListener('signedout', () => { if (!document.querySelector('.login')) fail(new Error('You have been signed out. Open a new tab and sign in, then keep working here.')); });
startAssist(() => { route(); }); root.replaceChildren(h('div', { class: 'login' }, h('p', {}, 'Loading…')));
loadEngine().then(route, e => { fail(e); root.replaceChildren(h('div', { class: 'login' }, h('p', {}, `3D_4_Me could not start: ${errorText(e)}`))); });
