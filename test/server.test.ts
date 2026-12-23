import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  it('rejects bad input', async () => {
    expect((await s.call('POST', 'designs', { doc: {} })).status).toBe(400); expect((await s.call('POST', 'designs', { doc: doc(['x'.repeat(6000)]) })).status).toBe(413);
    for (const p of ['designs/..%2f..', 'designs/zz', 'constructor', 'designs/0123456789abcdef']) expect((await s.call('GET', p)).status).toBe(404);
    expect((await s.call('POST', 'designs', { doc: doc() }, { 'X-3D4Me': '' })).status).toBe(403);
  });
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
