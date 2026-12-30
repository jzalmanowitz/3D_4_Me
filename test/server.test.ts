import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import type { AddressInfo } from 'node:net';
// @ts-expect-error plain JavaScript module
import { createServer } from '../server/index.js';

const doc = (nodes: unknown[] = []) => ({ format: '3d4me', version: 1, settings: {}, nodes, meshes: {} });
const open: http.Server[] = [], dirs: string[] = [];
async function start(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '3d4me-')); dirs.push(dir);
  fs.mkdirSync(path.join(dir, 'www')); fs.writeFileSync(path.join(dir, 'www/index.html'), 'home'); fs.writeFileSync(path.join(dir, 'private.txt'), 'no');
  const s = createServer({ dataDir: path.join(dir, 'data'), staticDir: path.join(dir, 'www'), ...opts }) as http.Server; open.push(s);
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r)); const port = (s.address() as AddressInfo).port;
  const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/${p}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'X-3D4Me': '1', ...headers } });
    return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie') };
  };
  return { call, port };
}
afterAll(() => { open.forEach(s => s.close()); dirs.forEach(d => fs.rmSync(d, { recursive: true })); });

describe('slicer handoff', () => {
  it('serves a model by private link without a sign-in, and nothing else', async () => {
    const s = await start({ password: 'pw' }), at = `http://127.0.0.1:${s.port}`, file = new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]), H = { 'X-3D4Me': '1' };
    expect((await fetch(`${at}/api/handoff?name=Cup`, { method: 'POST', headers: H, body: file })).status).toBe(401);
    const cookie = (await s.call('POST', 'login', { password: 'pw' })).cookie!.split(';')[0], put = (body: BodyInit, name = 'Cup') => fetch(`${at}/api/handoff?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { ...H, cookie }, body });
    expect((await put('hello')).status).toBe(400); const { path: p } = await (await put(file, '../a b/Cup')).json(); expect(p).toMatch(/^\/api\/handoff\/[0-9a-f]{48}\/abCup\.3mf$/);
    const r = await fetch(at + p); expect(r.status).toBe(200); expect(new Uint8Array(await r.arrayBuffer())).toEqual(file); expect((await fetch(at + p, { method: 'HEAD' })).headers.get('content-length')).toBe('7');
    expect((await fetch(`${at}/api/handoff/${'0'.repeat(48)}/Cup.3mf`)).status).toBe(404); expect((await fetch(`${at}/api/handoff`)).status).toBe(401);
  });
  it('forgets a model after ten minutes, and the oldest when full', async () => {
    const s = await start({ maxBody: 3000 }), at = `http://127.0.0.1:${s.port}`, put = async () => { const b = new Uint8Array(1200); b.set([0x50, 0x4b, 3, 4]); return at + (await (await fetch(`${at}/api/handoff`, { method: 'POST', headers: { 'X-3D4Me': '1' }, body: b })).json()).path; };
    const [a, b, c] = [await put(), await put(), await put()]; expect([(await fetch(a)).status, (await fetch(b)).status, (await fetch(c)).status]).toEqual([404, 200, 200]);
    const now = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60e3); expect((await fetch(c)).status).toBe(404); vi.restoreAllMocks();
  });
});

describe('server', () => {
  let s: Awaited<ReturnType<typeof start>>; beforeAll(async () => { s = await start({ maxBody: 5000 }); });
  it('saves, conflicts, versions, trashes and deletes', async () => {
    const { data: d } = await s.call('POST', 'designs', { name: ' Cup ', doc: doc(), thumb: 'data:image/png;base64,AAAA' }); expect(d).toMatchObject({ name: 'Cup', rev: 1 });
    expect((await s.call('PUT', `designs/${d.id}`, { baseRev: 1, doc: doc([{}]) })).data).toMatchObject({ rev: 2, count: 1 });
    expect((await s.call('PUT', `designs/${d.id}`, { baseRev: 1, doc: doc() })).status).toBe(409);
    expect((await s.call('GET', `designs/${d.id}`)).data.doc.nodes.length).toBe(1);
    const v = (await s.call('GET', `designs/${d.id}/versions`)).data; expect(v.length).toBe(1); expect((await s.call('GET', `designs/${d.id}/versions/${v[0]}`)).data.nodes).toEqual([]);
    expect((await s.call('POST', `designs/${d.id}/copy`)).data.name).toBe('Cup copy');
    expect((await s.call('DELETE', `designs/${d.id}`)).status).toBe(409); await s.call('PUT', `designs/${d.id}`, { trashed: true });
    expect((await s.call('DELETE', `designs/${d.id}`)).status).toBe(200); expect((await s.call('GET', `designs/${d.id}`)).status).toBe(404);
  });
  it('gives each person their own designs', async () => {
    const p = await start(), old = (await p.call('POST', 'designs', { name: 'old', doc: doc() })).data, add = async (name: string) => (await p.call('POST', 'people', { name, color: '#e4572e', shape: 'gear' })).data;
    const a = await add('Ann'), b = await add('Bo'), mine = async (id: string) => (await p.call('GET', `designs?owner=${id}`)).data.map((m: { name: string }) => m.name); expect(await mine(a.id)).toEqual(['old']); expect(await mine(b.id)).toEqual([]);
    expect((await p.call('POST', 'people', { name: ' ann ' })).status).toBe(409); expect((await p.call('POST', 'people', { name: ' ' })).status).toBe(400); expect((await p.call('POST', 'designs', { doc: doc(), owner: 'zz' })).status).toBe(400);
    await p.call('POST', `designs/${old.id}/copy`, { owner: b.id }); expect(await mine(b.id)).toEqual(['old']); await p.call('PUT', `designs/${old.id}`, { baseRev: 1, doc: doc() }); expect(await mine(a.id)).toEqual(['old']);
    expect((await p.call('PUT', `people/${a.id}`, { name: 'Anna' })).data).toMatchObject({ name: 'Anna', shape: 'gear' }); expect((await p.call('DELETE', `people/${a.id}`, {})).status).toBe(409); expect((await p.call('DELETE', `people/${a.id}`, { moveTo: b.id })).status).toBe(200);
    expect(await mine(b.id)).toEqual(['old', 'old']); expect((await p.call('GET', 'people')).data).toMatchObject([{ name: 'Bo', designs: 2 }]);
  });
  it('shares one design between people', async () => {
    const p = await start(), add = async (name: string) => (await p.call('POST', 'people', { name })).data.id, a = await add('A'), b = await add('B'), c = await add('C'), d = (await p.call('POST', 'designs', { name: 'x', doc: doc(), owner: a })).data.id, sees = async (w: string) => (await p.call('GET', `designs?owner=${w}`)).data.length;
    expect((await p.call('PUT', `designs/${d}`, { shared: [b, b, a] })).data).toMatchObject({ shared: [b], owner: a, rev: 1 }); expect([await sees(a), await sees(b), await sees(c)]).toEqual([1, 1, 0]); expect((await p.call('PUT', `designs/${d}`, { shared: ['nope'] })).status).toBe(400); expect((await p.call('GET', `designs/${d}/meta`)).data.shared).toEqual([b]);
    await p.call('PUT', `designs/${d}`, { trashed: true }); expect([await sees(a), await sees(b)]).toEqual([1, 0]); await p.call('PUT', `designs/${d}`, { trashed: false }); expect((await p.call('GET', 'people')).data.map((x: { designs: number }) => x.designs)).toEqual([1, 0, 0]);
    await p.call('DELETE', `people/${b}`, {}); expect((await p.call('GET', `designs/${d}`)).data.shared).toEqual([]); await p.call('PUT', `designs/${d}`, { shared: [c] }); await p.call('DELETE', `people/${a}`, { moveTo: c }); expect((await p.call('GET', `designs/${d}`)).data).toMatchObject({ owner: c, shared: [] });
  });
  it('keeps designs in folders, shares whole folders, and asks before deleting one', async () => {
    const p = await start(), add = async (name: string) => (await p.call('POST', 'people', { name })).data.id, a = await add('A'), b = await add('B'), f = (await p.call('POST', 'folders', { name: ' Drone ', owner: a })).data; expect(f).toMatchObject({ name: 'Drone', owner: a, shared: [] });
    const make = async (name: string, more = {}) => (await p.call('POST', 'designs', { name, doc: doc(), owner: a, ...more })).data.id, sees = async (w: string) => (await p.call('GET', `designs?owner=${w}`)).data.map((m: { name: string }) => m.name).sort(), put = (id: string, x: unknown) => p.call('PUT', `designs/${id}`, x);
    const x = await make('x', { folder: f.id }), y = await make('y'), theirs = (await p.call('POST', 'designs', { name: 'z', doc: doc(), owner: b })).data.id;
    expect((await p.call('POST', 'folders', { name: 'drone', owner: a })).status).toBe(409); expect((await p.call('POST', 'folders', { name: ' ', owner: a })).status).toBe(400); expect((await p.call('POST', 'folders', { name: 'q' })).status).toBe(400); expect((await put(theirs, { folder: f.id })).status).toBe(400);
    await p.call('PUT', `folders/${f.id}`, { shared: [b, a] }); expect(await sees(b)).toEqual(['x', 'z']); await put(y, { folder: f.id }); expect(await sees(b)).toEqual(['x', 'y', 'z']); expect((await p.call('GET', `folders?owner=${b}`)).data).toMatchObject([{ id: f.id, shared: [b] }]);
    expect((await p.call('POST', `designs/${x}/copy`, {})).data.folder).toBe(f.id); expect((await p.call('POST', `designs/${x}/copy`, { owner: b })).data.folder).toBeUndefined();
    await put(y, { folder: null }); expect(await sees(b)).toEqual(['x', 'x', 'x copy', 'z']); expect((await p.call('DELETE', `folders/${f.id}`, {})).status).toBe(409); await p.call('DELETE', `folders/${f.id}`, { designs: 'keep' });
    expect(await sees(a)).toEqual(['x', 'x copy', 'y']); expect(await sees(b)).toEqual(['x', 'z']); expect((await p.call('GET', `designs/${x}`)).data).not.toHaveProperty('folder');
    const g = (await p.call('POST', 'folders', { name: 'Old', owner: a })).data.id; await put(x, { folder: g }); await p.call('DELETE', `folders/${g}`, { designs: 'trash' }); expect((await p.call('GET', `designs/${x}`)).data.trashed).toBeGreaterThan(0); expect((await p.call('GET', `designs/${y}`)).data.trashed).toBeUndefined(); await put(x, { trashed: false }); expect(await sees(a)).toContain('x');
    expect((await p.call('PUT', `folders/${g}`, { name: 'n' })).status).toBe(404);
  });
  it('gives each person their own tags, and hands folders on with the designs', async () => {
    const p = await start(), add = async (name: string) => (await p.call('POST', 'people', { name })).data.id, a = await add('A'), b = await add('B'), f = (await p.call('POST', 'folders', { name: 'Kit', owner: a })).data.id, g = (await p.call('POST', 'folders', { name: 'kit', owner: b })).data.id;
    const d = (await p.call('POST', 'designs', { name: 'x', doc: doc(), owner: a, folder: f, tags: ['Drone'] })).data.id, tags = async (w: string) => (await p.call('GET', `designs?owner=${w}`)).data.find((m: { id: string }) => m.id === d)?.tags, set = (person: unknown, t: unknown) => p.call('PUT', `designs/${d}`, { person, tags: t }); await p.call('PUT', `folders/${f}`, { shared: [b] });
    expect(await tags(b)).toEqual([]); await set(b, [' #to  print ', 'To Print', '', 'a,b']); expect(await tags(b)).toEqual(['to print', 'a b']); expect(await tags(a)).toEqual(['Drone']); expect((await set('nope', ['x'])).status).toBe(400); expect((await set(a, 'x')).status).toBe(400); expect((await set(a, Array.from({ length: 21 }, (_, i) => `t${i}`))).status).toBe(400);
    expect((await p.call('GET', `designs/${d}`)).data.rev).toBe(1); await set(b, []); await p.call('DELETE', `people/${a}`, { moveTo: b }); expect(await tags(b)).toEqual(['Drone']);
    expect((await p.call('GET', 'folders')).data).toMatchObject([{ id: g, name: 'kit' }, { id: f, name: 'Kit (A)', owner: b, shared: [] }]); expect((await p.call('GET', `designs/${d}`)).data).toMatchObject({ owner: b, folder: f });
  });
  it('rejects bad input', async () => {
    expect((await s.call('POST', 'designs', { doc: {} })).status).toBe(400); expect((await s.call('POST', 'designs', { doc: doc(['x'.repeat(6000)]) })).status).toBe(413);
    for (const p of ['designs/..%2f..', 'designs/zz', 'constructor', 'designs/0123456789abcdef']) expect((await s.call('GET', p)).status).toBe(404);
    expect((await s.call('POST', 'designs', { doc: doc() }, { 'X-3D4Me': '' })).status).toBe(403);
  });
  it('answers HEAD health checks from uptime monitors', async () => { const r = await fetch(`http://127.0.0.1:${s.port}/api/health`, { method: 'HEAD' }); expect(r.status).toBe(200); });
  it('serves only its own static files', async () => {
    const raw = (p: string) => new Promise<number>(r => http.get({ port: s.port, host: '127.0.0.1', path: p }, x => { x.resume(); r(x.statusCode!); }));
    expect(await raw('/')).toBe(200); for (const p of ['/../private.txt', '/..%2fprivate.txt', '/%2e%2e/private.txt', '/%zz']) expect(await raw(p)).toBeGreaterThanOrEqual(400);
  });
  it('protects designs with a password and limits guesses', async () => {
    const p = await start({ password: 'hunter' }); expect((await p.call('GET', 'designs')).status).toBe(401);
    const ok = await p.call('POST', 'login', { password: 'hunter' }), c = ok.cookie!.split(';')[0]; expect((await p.call('GET', 'designs', undefined, { Cookie: c })).status).toBe(200);
    expect((await p.call('GET', 'designs', undefined, { Cookie: c.replace(/.$/, x => (x === '0' ? '1' : '0')) })).status).toBe(401);
    for (let i = 0; i < 10; i++) expect((await p.call('POST', 'login', { password: 'x' })).status).toBe(401); expect((await p.call('POST', 'login', { password: 'hunter' })).status).toBe(429);
  });
});
