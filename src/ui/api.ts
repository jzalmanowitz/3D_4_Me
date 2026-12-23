import type { Doc } from '../core/types';
export interface Meta { id: string; name: string; created: number; updated: number; rev: number; count: number; trashed?: number }
export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api/${path}`, { method, headers: { 'X-3D4Me': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, 'The server cannot be reached'); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'login') dispatchEvent(new Event('signedout'));
  if (!r.ok) throw new ApiError(r.status, d.error ?? `The server answered ${r.status}`);
  return d as T;
}
export type Kind = 'designs' | 'parts';
export const api = {
  session: () => call<{ authed: boolean; password: boolean }>('GET', 'session'),
  login: (password: string) => call('POST', 'login', { password }), logout: () => call('POST', 'logout'),
  list: (k: Kind) => call<Meta[]>('GET', k), get: (k: Kind, id: string) => call<Meta & { doc: Doc }>('GET', `${k}/${id}`),
  create: (k: Kind, name: string, doc: Doc, thumb?: string) => call<Meta>('POST', k, { name, doc, thumb }),
  update: (k: Kind, id: string, b: { name?: string; trashed?: boolean; doc?: Doc; baseRev?: number; thumb?: string; keepVersion?: boolean }) => call<Meta>('PUT', `${k}/${id}`, b),
  copy: (id: string) => call<Meta>('POST', `designs/${id}/copy`), remove: (k: Kind, id: string) => call('DELETE', `${k}/${id}`),
  versions: (id: string) => call<number[]>('GET', `designs/${id}/versions`), version: (id: string, v: number) => call<Doc>('GET', `designs/${id}/versions/${v}`),
  thumb: (k: Kind, m: Meta) => `/api/${k}/${m.id}/thumb?r=${m.rev}`,
};
