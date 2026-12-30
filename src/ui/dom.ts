type Kid = Element | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = String(v);
    else if (k === 'value') (e as unknown as HTMLInputElement).value = String(v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c) e.append(c);
  return e;
}
const P: Record<string, string> = {
  undo: 'M9 7 4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2', redo: 'm15 7 5 5-5 5M20 12H10a5 5 0 0 0 0 10h2', copy: 'M8 8h12v12H8zM16 8V4H4v12h4', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  group: 'M4 4h10v10H4zM10 10h10v10H10z', ungroup: 'M3 3h8v8H3zM13 13h8v8h-8z', overlap: 'M9 4a7 7 0 1 0 0 14A7 7 0 0 0 9 4zM15 6a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', align: 'M4 3v18M8 6h12v4H8zM8 14h7v4H8z', mirror: 'M12 3v18M9 7 3 17h6zM15 7l6 10h-6z',
  drop: 'M12 3v11M7 10l5 5 5-5M4 20h16', plane: 'm3 14 9-5 9 5-9 5zM12 9V3', measure: 'M3 16 16 3l5 5L8 21zM8 11l2 2M11 8l2 2M14 5l2 2', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', download: 'M12 4v12M7 11l5 5 5-5M4 20h16', fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  mark: 'M12 4c5 0 9 3 9 7s-4 7-9 7c-1 0-2 0-3-.4L4 20l1.500-4C4 15 3 13 3 11c0-4 4-7 9-7zM12 8v3M12 14v.01',
  folder: 'M3 6h6l2 3h10v10H3z', learn: 'M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5M22 9v6', tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
  home: 'm3 11 9-8 9 8M6 9v11h12V9', persp: 'M4 7l16-3v16L4 17zM12 5.5v13', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', hidden: 'M3 3l18 18M6 7c-3 2-4 5-4 5s4 7 10 7c2 0 4-1 5-2M10 5c7-1 12 7 12 7l-2 3', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7-2.5',
  people: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 20c0-4 2-6 6-6s6 2 6 6M16 5a3 3 0 0 1 0 6M17 14c3 0 4 2 4 5', prompt: 'M3 5h18v14H3zM7 9l3 3-3 3M12 15h5', help: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 18h.01', gear: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3', history: 'M4 12a8 8 0 1 0 3-6L4 8M4 3v5h5M12 8v5l3 2', pen: 'm4 20 1-5L16 4l4 4L9 19z', star: 'm12 3 3 6 6 1-4.500 4.500 1 6.500-5.500-3-5.500 3 1-6.500L3 10l6-1z', back: 'M15 5l-7 7 7 7', plus: 'M12 4v16M4 12h16', moon: 'M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z', more: 'M5 11v2M12 11v2M19 11v2', out: 'M10 4H4v16h6M15 8l4 4-4 4M19 12H9',
};
export function icon(name: string): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'icon'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[name] ?? ''); s.append(p); return s;
}
declare const __APP_VERSION__: string;
/** The version comes from package.json at build time. */
export const versionTag = () => h('footer', { class: 'version' }, `3D_4_Me v${__APP_VERSION__}`);
export function toast(msg: string, kind: 'info' | 'error' = 'info') {
  // The same message again just stays a little longer instead of filling the screen.
  for (const o of document.querySelectorAll('.toast')) if (o.textContent === msg) o.remove();
  const t = h('div', { class: `toast ${kind}` }, msg); document.getElementById('toasts')!.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 8000 : 4000);
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const fail = (e: unknown) => { console.error(e); toast(errorText(e), 'error'); };

export function dialog(title: string, body: Kid[], actions: { label: string; primary?: boolean; danger?: boolean; run?: () => unknown }[], cls = ''): HTMLDialogElement {
  const d = h('dialog', { class: cls, 'aria-label': title });
  const f = h('form', { method: 'dialog', onsubmit: (e: Event) => { e.preventDefault(); act(actions.find(a => a.primary) ?? actions[0]); } }, h('h2', {}, title), h('div', { class: 'body' }, ...body),
    h('div', { class: 'actions' }, ...actions.map(a => h('button', { type: a.primary ? 'submit' : 'button', class: a.primary ? 'primary' : a.danger ? 'danger' : '', onclick: a.primary ? undefined : () => act(a) }, a.label))));
  const act = async (a: { run?: () => unknown }) => { try { if ((await a.run?.()) !== false) d.close(); } catch (e) { fail(e); } };
  d.append(f); d.addEventListener('close', () => d.remove()); d.addEventListener('keydown', e => e.stopPropagation());
  document.body.append(d); d.showModal(); return d;
}
export const ask = (title: string, value: string, label = 'Name') => new Promise<string | null>(r => {
  const i = h('input', { type: 'text', value, maxlength: 120 }); let out: string | null = null;
  const d = dialog(title, [h('label', { class: 'field' }, label, i)], [{ label: 'Cancel' }, { label: 'Save', primary: true, run: () => { out = i.value.trim() || null; } }]);
  d.addEventListener('close', () => r(out)); i.select();
});
export const confirmBox = (title: string, text: string, yes: string, danger = true) => new Promise<boolean>(r => {
  let ok = false; const d = dialog(title, [h('p', {}, text)], [{ label: 'Cancel' }, { label: yes, danger, primary: !danger, run: () => { ok = true; } }]); d.addEventListener('close', () => r(ok));
});
export function menu(anchor: Element, items: { label: string; icon?: string; danger?: boolean; run: () => unknown }[]) {
  document.querySelector('.menu')?.remove();
  const close = () => { m.remove(); removeEventListener('pointerdown', out, true); removeEventListener('keydown', key, true); };
  const out = (e: Event) => { if (!m.contains(e.target as globalThis.Node)) close(); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const m = h('div', { class: 'menu', role: 'menu' }, ...items.map(i => h('button', { role: 'menuitem', class: i.danger ? 'danger' : '', onclick: async () => { close(); try { await i.run(); } catch (e) { fail(e); } } }, i.icon ? icon(i.icon) : null, i.label)));
  document.body.append(m); const r = anchor.getBoundingClientRect();
  m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8))}px`; m.style.top = `${r.bottom + m.offsetHeight + 8 > innerHeight ? Math.max(8, r.top - m.offsetHeight - 4) : r.bottom + 4}px`;
  addEventListener('pointerdown', out, true); addEventListener('keydown', key, true); (m.firstElementChild as HTMLElement).focus();
}
export const pickFiles = (accept: string) => new Promise<File[]>(r => { const i = h('input', { type: 'file', accept, multiple: true }); i.onchange = () => r([...(i.files ?? [])]); i.click(); });
export function download(name: string, data: Uint8Array | string) {
  const u = URL.createObjectURL(new Blob([data as BlobPart])), a = h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000);
}
export const fileName = (s: string) => s.replace(/[^\p{L}\p{N} _.-]+/gu, '_').trim() || 'design';
export function toggleTheme() { const d = document.documentElement, t = d.dataset.theme === 'dark' ? 'light' : 'dark'; d.dataset.theme = t; localStorage.setItem('theme', t); dispatchEvent(new Event('themechange')); }
