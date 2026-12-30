import type { Doc } from '../core/types';
export interface Meta { id: string; name: string; created: number; updated: number; rev: number; count: number; trashed?: number; owner?: string; shared?: string[]; folder?: string; /** Only yours, and only in lists. */ tags?: string[] }
export interface Folder { id: string; name: string; owner: string; shared: string[] }
/** The list last looked at, so leaving a design goes back to its folder. */
export const place = { list: '#/' };
export interface Person { id: string; name: string; color: string; shape: string; designs?: number }
/** Who is designing in this tab. Forgotten when the browser closes, so shared computers ask again. */
export const me = { get id() { return sessionStorage.getItem('person') ?? undefined; }, set(id: string | null) { if (id) sessionStorage.setItem('person', id); else sessionStorage.removeItem('person'); } };
declare const __APP_VERSION__: string;
export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api/${path}`, { method, headers: { 'X-3D4Me': '1', ...(body ? { 'Content-Type': body instanceof Uint8Array ? 'application/octet-stream' : 'application/json' } : {}) }, body: body instanceof Uint8Array ? (body as BodyInit) : body ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, 'The server cannot be reached'); }
  const live = r.headers.get('X-App-Version'); if (live && live !== __APP_VERSION__) dispatchEvent(new Event('newversion'));
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'login') dispatchEvent(new Event('signedout'));
  if (!r.ok) throw new ApiError(r.status, d.error ?? `The server answered ${r.status}`);
  return d as T;
}
export type Kind = 'designs' | 'parts';
export const api = {
  session: () => call<{ authed: boolean; password: boolean }>('GET', 'session'),
  login: (password: string) => call('POST', 'login', { password }), logout: () => call('POST', 'logout'),
  list: (k: Kind) => call<Meta[]>('GET', `${k}?owner=${me.id ?? ''}`), get: (k: Kind, id: string) => call<Meta & { doc: Doc }>('GET', `${k}/${id}`),
  create: (k: Kind, name: string, doc: Doc, thumb?: string, more: { folder?: string; tags?: string[] } = {}) => call<Meta>('POST', k, { name, doc, thumb, owner: me.id, ...more }),
  update: (k: Kind, id: string, b: { name?: string; trashed?: boolean; doc?: Doc; baseRev?: number; thumb?: string; keepVersion?: boolean; shared?: string[]; folder?: string | null }) => call<Meta>('PUT', `${k}/${id}`, b),
  setTags: (id: string, tags: string[]) => call<Meta>('PUT', `designs/${id}`, { tags, person: me.id }),
  folders: () => call<Folder[]>('GET', `folders?owner=${me.id ?? ''}`), addFolder: (name: string) => call<Folder>('POST', 'folders', { name, owner: me.id }), editFolder: (id: string, b: { name?: string; shared?: string[] }) => call<Folder>('PUT', `folders/${id}`, b), removeFolder: (id: string, designs?: 'keep' | 'trash') => call('DELETE', `folders/${id}`, { designs }),
  /** Your folder with this name, made if it is not there yet. */
  folderNamed: async (name: string) => (await api.folders()).find(f => f.owner === me.id && f.name.toLowerCase() === name.trim().toLowerCase()) ?? api.addFolder(name),
  copy: (id: string, owner?: string) => call<Meta>('POST', `designs/${id}/copy`, { owner }),
  people: () => call<Person[]>('GET', 'people'), addPerson: (p: Partial<Person>) => call<Person>('POST', 'people', p), editPerson: (id: string, p: Partial<Person>) => call<Person>('PUT', `people/${id}`, p), removePerson: (id: string, moveTo?: string) => call('DELETE', `people/${id}`, { moveTo }), remove: (k: Kind, id: string) => call('DELETE', `${k}/${id}`),
  versions: (id: string) => call<number[]>('GET', `designs/${id}/versions`), version: (id: string, v: number) => call<Doc>('GET', `designs/${id}/versions/${v}`),
  meta: (id: string) => call<Meta>('GET', `designs/${id}/meta`),
  /** Put a file where a program on this computer can fetch it once or twice in the next few minutes. */
  handoff: (file: Uint8Array, name: string) => call<{ path: string }>('POST', `handoff?name=${encodeURIComponent(name)}`, file),
  thumb: (k: Kind, m: Meta) => `/api/${k}/${m.id}/thumb?r=${m.rev}`,
};
