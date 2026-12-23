import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import rubikB from '@fontsource/rubik/files/rubik-latin-700-normal.woff?url';
import rubik from '@fontsource/rubik/files/rubik-latin-400-normal.woff?url';
import bitter from '@fontsource/bitter/files/bitter-latin-700-normal.woff?url';
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff?url';
import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff?url';
import mono from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff?url';
import '@fontsource/rubik/latin-400.css'; import '@fontsource/rubik/latin-500.css'; import '@fontsource/rubik/latin-700.css'; import './style.css';
import { initEngine } from './core/engine';
import { FONT_NAMES, registerFont } from './core/fonts';
import { api, me } from './ui/api';
import { errorText, fail, h, versionTag } from './ui/dom';
import { openEditor } from './ui/editor';
import { openGallery } from './ui/gallery';
import { openPeople } from './ui/people';

document.documentElement.dataset.theme = localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const root = document.getElementById('app')!; let close: (() => Promise<void>) | null = null, hasPassword = false, turn = 0;
async function loadEngine() {
  const [m] = await Promise.all([Module({ locateFile: () => wasmUrl }), ...[rubikB, rubik, bitter, pacifico, bangers, mono].map(async (u, i) => { const r = await fetch(u); if (!r.ok) throw new Error('A font could not be loaded'); registerFont(FONT_NAMES[i], await r.arrayBuffer()); })]);
  m.setup(); initEngine(m);
}
function login() {
  const i = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Password', required: true }), err = h('p', { class: 'err', role: 'alert' });
  root.replaceChildren(h('form', { class: 'login', onsubmit: async (e: Event) => { e.preventDefault(); try { await api.login(i.value); route(); } catch (x) { err.textContent = errorText(x); i.select(); } } }, h('img', { src: '/icon.svg', alt: '' }), h('h1', {}, '3D_4_Me'), h('label', { class: 'field' }, 'Password', i), err, h('button', { class: 'primary' }, 'Sign in'), versionTag())); i.focus();
}
async function route() {
  const mine = ++turn; const was = close; close = null; await was?.(); if (mine !== turn) return;
  try {
    const s = await api.session(); hasPassword = s.password; if (!s.authed) return login();
    const person = (await api.people()).find(p => p.id === me.id); if (mine !== turn) return; if (!person) { me.set(null); return await openPeople(root, route); }
    const m = /^#\/d\/([a-f0-9]{16})$/.exec(location.hash);
    const c = m ? await openEditor(root, m[1]) : await openGallery(root, hasPassword, person, () => { me.set(null); location.hash = '#/'; route(); }); if (mine !== turn) await c(); else close = c;
  } catch (e) { fail(e); root.replaceChildren(h('div', { class: 'login' }, h('h1', {}, 'Something went wrong'), h('p', {}, errorText(e)), h('button', { onclick: () => { location.hash = '#/'; route(); } }, 'Back to designs'))); }
}
addEventListener('hashchange', route); addEventListener('signedout', () => { if (!document.querySelector('.login')) fail(new Error('You have been signed out. Open a new tab and sign in, then keep working here.')); });
root.replaceChildren(h('div', { class: 'login' }, h('p', {}, 'Loading…')));
loadEngine().then(route, e => { fail(e); root.replaceChildren(h('div', { class: 'login' }, h('p', {}, `3D_4_Me could not start: ${errorText(e)}`))); });
