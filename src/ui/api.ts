import type { Doc } from '../core/types';
export interface Meta { id: string; name: string; created: number; updated: number; rev: number; count: number; trashed?: number; owner?: string; shared?: string[] }
export interface Person { id: string; name: string; color: string; shape: string; designs?: number }
/** Who is designing in this tab. Forgotten when the browser closes, so shared computers ask again. */
export const me = { get id() { return sessionStorage.getItem('person') ?? undefined; }, set(id: string | null) { if (id) sessionStorage.setItem('person', id); else sessionStorage.removeItem('person'); } };
declare const __APP_VERSION__: string;
export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api/${path}`, { method, headers: { 'X-3D4Me': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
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
  create: (k: Kind, name: string, doc: Doc, thumb?: string) => call<Meta>('POST', k, { name, doc, thumb, owner: me.id }),
  update: (k: Kind, id: string, b: { name?: string; trashed?: boolean; doc?: Doc; baseRev?: number; thumb?: string; keepVersion?: boolean; shared?: string[] }) => call<Meta>('PUT', `${k}/${id}`, b),
  copy: (id: string, owner?: string) => call<Meta>('POST', `designs/${id}/copy`, { owner }),
  people: () => call<Person[]>('GET', 'people'), addPerson: (p: Partial<Person>) => call<Person>('POST', 'people', p), editPerson: (id: string, p: Partial<Person>) => call<Person>('PUT', `people/${id}`, p), removePerson: (id: string, moveTo?: string) => call('DELETE', `people/${id}`, { moveTo }), remove: (k: Kind, id: string) => call('DELETE', `${k}/${id}`),
  versions: (id: string) => call<number[]>('GET', `designs/${id}/versions`), version: (id: string, v: number) => call<Doc>('GET', `designs/${id}/versions/${v}`),
  meta: (id: string) => call<Meta>('GET', `designs/${id}/meta`),
  thumb: (k: Kind, m: Meta) => `/api/${k}/${m.id}/thumb?r=${m.rev}`,
};
