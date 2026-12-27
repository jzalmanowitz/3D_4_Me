import { toDoc } from '../core/io';
import { guide } from '../core/guide';
import { DEFAULT_SETTINGS } from '../core/types';
import { api, me } from './api';
import { fail, h, icon, toast } from './dom';
import type { Script } from './script';

/** What an assistant can do on any page. An open design adds the building commands. */
export interface Base { guide(): string; start(): Promise<object>; designs(): Promise<object>; open(design: string): Promise<object>; create(name: string): Promise<object>; file(design: string, to: { folder?: string | null; tags?: string[] }): Promise<object>; person(name: string): Promise<object> }
declare global { interface Window { app3d4me?: Base & Partial<Script> } }

const pageNow = () => (window.app3d4me?.run ? 'design' : document.querySelector('.gallery') ? 'list of designs' : document.querySelector('.people') ? 'who is designing' : document.querySelector('form.login') ? 'sign in' : 'loading');
async function until<T>(f: () => T | false | null | undefined, what: string): Promise<T> { for (let i = 0; i < 300; i++) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } throw new Error(what); }
const somebody = async () => { const p = (await api.people()).find(x => x.id === me.id); if (!p) throw new Error('Nobody is chosen yet. Ask who is designing, then use person("Name")'); return p; };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
async function show(id: string) {
  const hash = `#/d/${id}`; if (location.hash !== hash) { const old = window.app3d4me?.run; location.hash = hash; await until(() => { const r = window.app3d4me?.run; return r && r !== old; }, 'The design did not open'); }
  return window.app3d4me!.state!();
}
async function find(design: string) {
  await somebody(); const all = (await api.list('designs')).filter(m => !m.trashed), hit = all.filter(m => m.id === design), l = hit.length ? hit : all.filter(m => same(m.name, design));
  if (l.length !== 1) throw new Error(l.length ? `${l.length} designs are called "${design}". Use an id: ${l.map(m => m.id).join(', ')}` : `There is no design called "${design}". designs() lists them`); return l[0];
}
let choose: (() => void) | null = null;
const base: Base = {
  guide,
  async start() {
    await until(() => pageNow() !== 'loading', 'The page is still loading'); const page = pageNow(), a = window.app3d4me!; if (page === 'sign in') return { guide: guide(), page, next: 'The person has to sign in first' };
    const people = await api.people(), who = people.find(p => p.id === me.id);
    return { guide: guide(), page, person: who?.name ?? null, ...(who ? {} : { people: people.map(p => p.name) }), ...(a.state ? { canvas: a.state() } : who ? await base.designs() : {}) };
  },
  async designs() { await somebody(); const at = new Map((await api.folders()).map(f => [f.id, f.name])); return { designs: (await api.list('designs')).filter(m => !m.trashed).map(m => ({ name: m.name, id: m.id, objects: m.count, ...(at.has(m.folder ?? '') ? { folder: at.get(m.folder!) } : {}), ...(m.tags?.length ? { tags: m.tags } : {}), ...(m.owner === me.id ? {} : { shared: true }) })) }; },
  async open(design) { return show((await find(design)).id); },
  async file(design, to) {
    const m = await find(design); if (!to || typeof to !== 'object' || (to.folder === undefined && to.tags === undefined)) throw new Error('Say where: file("Name", {folder: "Drone", tags: ["to print"]})');
    if (to.tags !== undefined && !Array.isArray(to.tags)) throw new Error('tags must be a list, such as ["to print"]');
    if (to.folder !== undefined) { if (m.owner !== me.id) throw new Error('Only the owner can move a shared design. You can still tag it'); await api.update('designs', m.id, { folder: to.folder === null ? null : (await api.folderNamed(String(to.folder))).id }); }
    if (to.tags) await api.setTags(m.id, to.tags); const all = (await base.designs()) as { designs: { id: string }[] }; return all.designs.find(x => x.id === m.id)!;
  },
  async create(name) { await somebody(); if (typeof name !== 'string' || !name.trim()) throw new Error('Give the design a name: create("Name")'); return show((await api.create('designs', name.trim(), toDoc([], DEFAULT_SETTINGS))).id); },
  async person(name) {
    const all = await api.people(), l = all.filter(p => same(p.name, name)); if (l.length !== 1) throw new Error(`Choose one of: ${all.map(p => p.name).join(', ')}`);
    if (me.id !== l[0].id) { if (window.app3d4me?.run) throw new Error('Go back to the list of designs before switching person'); me.set(l[0].id); choose?.(); await until(() => pageNow() === 'list of designs', 'The designs did not open'); } return { person: l[0].name, ...(await base.designs()) };
  },
};
/** Put the page object in place, with the building commands when a design is open. */
export function offer(script?: Script) { window.app3d4me = { ...base, ...script }; }
export function startAssist(reroute: () => void) {
  choose = reroute; offer();
  // Read by assistants and screen readers. The button beside the version number shows people the same thing.
  document.body.append(h('section', { class: 'sr', 'aria-label': 'For browser assistants' }, 'For browser assistants such as Claude: 3D_4_Me can be driven by page script. In JavaScript, await window.app3d4me.start() returns a short guide, the open design and every command. Without JavaScript, open a design and press K for the Commands panel.'));
}

/** Works on plain http too, where the clipboard API is not available. */
async function copyText(t: string) {
  try { await navigator.clipboard.writeText(t); return; } catch { /* use the older way */ }
  const a = h('textarea', { class: 'sr', readonly: true }); a.value = t; (document.querySelector('dialog') ?? document.body).append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); if (!ok) throw new Error('The browser did not allow copying');
}
export const prompt = () => `I have 3D_4_Me open in my browser at ${location.href}. Please work in that tab, using its page script. You do not need to explore the page first. Here is its guide:

${guide()}
What I would like you to make: `;
export const copyPrompt = async (want = '') => { await copyText(prompt() + want); toast(want ? 'Copied. Paste it into a Claude chat.' : 'Copied. Paste it into a new Claude chat and add what you want.'); };
export const claudeButton = () => h('button', { class: 'forclaude', title: 'Copy instructions to paste into a new Claude chat', onclick: () => { copyPrompt().catch(fail); } }, icon('copy'), 'Copy guide for Claude');
