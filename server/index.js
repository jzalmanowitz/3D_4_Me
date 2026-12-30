// 3D_4_Me server: static files plus a small JSON API over plain files. No dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const ID = /^[a-f0-9]{16}$/;
const VERSION_GAP = 10 * 60e3, VERSION_KEEP = 40;
class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }

export function createServer({ dataDir, staticDir = path.join(here, '../dist'), password = '', maxBody = 200 * 1024 * 1024 }) {
  for (const d of ['designs', 'parts']) fs.mkdirSync(path.join(dataDir, d), { recursive: true });
  const secretFile = path.join(dataDir, 'secret');
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  // Changing the password changes the key, which signs everyone out.
  const key = crypto.createHash('sha256').update(fs.readFileSync(secretFile, 'utf8') + '\0' + password).digest();
  const sign = s => crypto.createHmac('sha256', key).update(s).digest('hex');
  const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
  let fails = [];

  const authed = req => {
    if (!password) return true;
    const m = /(?:^|;\s*)s3d=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie ?? '');
    return !!m && +m[1] > Date.now() && same(sign(m[1]), m[2]);
  };
  const write = (file, data) => { const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, data); fs.renameSync(tmp, file); };
  const readJSON = f => JSON.parse(fs.readFileSync(f, 'utf8'));

  /* People are a convenience, not a security boundary: anyone who can open the page can pick anyone. */
  const peopleFile = path.join(dataDir, 'people.json'), readPeople = () => (fs.existsSync(peopleFile) ? readJSON(peopleFile) : []);
  const person = id => { const p = readPeople().find(x => x.id === id); if (!p) throw new HttpError(400, 'That person is no longer here. Go back and choose who is designing'); return p; };
  const cleanPerson = (b, id) => {
    const name = String(b.name ?? '').trim().slice(0, 40); if (!name) throw new HttpError(400, 'Type a name');
    if (readPeople().some(p => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `There is already someone called ${name}`);
    return { name, color: /^#[0-9a-f]{6}$/.test(b.color) ? b.color : '#2d9cdb', shape: /^[a-z]{1,20}$/.test(b.shape) ? b.shape : 'star' };
  };
  /* A folder belongs to one person and holds only their designs. Sharing it shares everything in it. */
  const foldersFile = path.join(dataDir, 'folders.json'), readFolders = () => (fs.existsSync(foldersFile) ? readJSON(foldersFile) : []), saveFolders = l => write(foldersFile, JSON.stringify(l));
  const folder = (id, owner) => { const f = readFolders().find(x => x.id === id && (owner === undefined || x.owner === owner)); if (!f) throw new HttpError(owner === undefined ? 404 : 400, 'That folder is no longer there'); return f; };
  const folderName = (v, owner, id) => {
    const name = String(v ?? '').trim().slice(0, 60); if (!name) throw new HttpError(400, 'Type a name for the folder');
    if (readFolders().some(f => f.owner === owner && f.id !== id && f.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `There is already a folder called ${name}`); return name;
  };
  const sharers = (list, owner) => { if (!Array.isArray(list)) throw new HttpError(400, 'Invalid request'); const l = [...new Set(list)].filter(p => p !== owner); l.forEach(person); return l; };
  const cleanTags = list => {
    if (!Array.isArray(list)) throw new HttpError(400, 'Invalid request'); const seen = new Map();
    for (const t of list) { const v = String(t).replace(/[,\s]+/g, ' ').trim().replace(/^#+\s*/, '').slice(0, 30).trim(); if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v); }
    if (seen.size > 20) throw new HttpError(400, 'A design can have up to 20 tags'); return [...seen.values()];
  };
  const folders = {
    list: owner => readFolders().filter(f => !owner || f.owner === owner || f.shared.includes(owner)).sort((a, b) => a.name.localeCompare(b.name)),
    add(b) {
      person(b.owner); const all = readFolders(); if (all.filter(f => f.owner === b.owner).length >= 200) throw new HttpError(400, 'There is no room for more folders');
      const f = { id: crypto.randomBytes(8).toString('hex'), owner: b.owner, name: folderName(b.name, b.owner), shared: [] }; saveFolders([...all, f]); return f;
    },
    edit(id, b) {
      const f = { ...folder(id) }; if (b.name !== undefined) f.name = folderName(b.name, f.owner, id); if (b.shared !== undefined) f.shared = sharers(b.shared, f.owner);
      saveFolders(readFolders().map(x => (x.id === id ? f : x))); return f;
    },
    remove(id, b) {
      folder(id); const inside = stores.designs.list().filter(m => m.folder === id);
      if (inside.some(m => !m.trashed) && b.designs !== 'keep' && b.designs !== 'trash') throw new HttpError(409, 'Choose what happens to the designs in this folder first');
      for (const m of inside) stores.designs.update(m.id, { folder: null, ...(b.designs === 'trash' && !m.trashed ? { trashed: true } : {}) });
      saveFolders(readFolders().filter(f => f.id !== id)); return { ok: true };
    },
    /** A person is leaving: their folders go with their designs, and nothing stays shared with them. */
    leave(who, to) {
      const taken = new Set(readFolders().filter(f => f.owner === to).map(f => f.name.toLowerCase())), from = person(who).name;
      saveFolders(readFolders().filter(f => to || f.owner !== who).map(f => {
        const g = { ...f, shared: f.shared.filter(p => p !== who && (f.owner !== who || p !== to)) }; if (f.owner !== who) return g;
        let name = f.name; for (let i = 1; taken.has(name.toLowerCase()); i++) name = `${f.name} (${from}${i > 1 ? ` ${i}` : ''})`; taken.add(name.toLowerCase()); return { ...g, owner: to, name };
      }));
    },
  };
  const owned = id => Object.values(stores).flatMap(s => s.list(id).filter(m => m.owner === id).map(m => [s, m]));
  const people = {
    list: () => readPeople().map(p => ({ ...p, designs: stores.designs.list(p.id).filter(m => m.owner === p.id && !m.trashed).length })),
    add(b) {
      const all = readPeople(); if (all.length >= 50) throw new HttpError(400, 'There is no room for more people');
      const p = { id: crypto.randomBytes(8).toString('hex'), ...cleanPerson(b) }; write(peopleFile, JSON.stringify([...all, p]));
      // Designs saved before people existed go to the first person added.
      if (!all.length) for (const s of Object.values(stores)) for (const m of s.list()) if (!m.owner) s.give(m.id, p.id);
      return p;
    },
    edit(id, b) { const old = person(id), p = { ...old, ...cleanPerson({ ...old, ...b }, id) }; write(peopleFile, JSON.stringify(readPeople().map(x => (x.id === id ? p : x)))); return p; },
    remove(id, b) {
      person(id); const things = owned(id);
      if (things.length) { if (!b.moveTo || b.moveTo === id) throw new HttpError(409, 'Choose who gets their designs first'); person(b.moveTo); for (const [s, m] of things) s.give(m.id, b.moveTo); }
      folders.leave(id, things.length ? b.moveTo : undefined); stores.designs.unshare(id); write(peopleFile, JSON.stringify(readPeople().filter(x => x.id !== id))); return { ok: true };
    },
  };

  function store(kind) {
    const root = path.join(dataDir, kind), dir = id => path.join(root, id), at = (id, f) => path.join(root, id, f);
    const meta = id => { if (!ID.test(id) || !fs.existsSync(at(id, 'meta.json'))) throw new HttpError(404, 'Not found'); return readJSON(at(id, 'meta.json')); };
    const saveMeta = m => { write(at(m.id, 'meta.json'), JSON.stringify(m)); return m; };
    const thumb = (id, t) => { const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(t ?? ''); if (m) write(at(id, 'thumb.png'), Buffer.from(m[1], 'base64')); };
    const name = v => String(v ?? '').trim().slice(0, 120) || 'Untitled';
    const versions = id => { try { return fs.readdirSync(at(id, 'versions')).filter(f => /^\d+\.json\.gz$/.test(f)).map(f => parseInt(f)).sort((a, b) => b - a); } catch { return []; } };
    const keep = id => {
      const cur = at(id, 'doc.json'); if (!fs.existsSync(cur)) return;
      fs.mkdirSync(at(id, 'versions'), { recursive: true });
      write(at(id, `versions/${Date.now()}.json.gz`), zlib.gzipSync(fs.readFileSync(cur)));
      for (const v of versions(id).slice(VERSION_KEEP)) fs.rmSync(at(id, `versions/${v}.json.gz`));
    };
    const checkDoc = d => { if (d?.format !== '3d4me' || !Array.isArray(d.nodes)) throw new HttpError(400, 'Not a 3D_4_Me design'); };
    return {
      meta, versions,
      /** Everything, or what one person can see, with only that person's own tags. */
      list(owner) {
        const all = fs.readdirSync(root).filter(d => ID.test(d)).flatMap(id => { try { return [meta(id)]; } catch { return []; } }).sort((a, b) => b.updated - a.updated); if (!owner) return all;
        const open = new Set(kind === 'designs' ? readFolders().filter(f => f.shared.includes(owner)).map(f => f.id) : []);
        return all.filter(m => m.owner === owner || (!m.trashed && (m.shared?.includes(owner) || open.has(m.folder)))).map(({ tagsBy, ...m }) => ({ ...m, tags: tagsBy?.[owner] ?? [] }));
      },
      create(b) {
        checkDoc(b.doc); if (b.owner !== undefined) person(b.owner);
        const extra = { ...(b.folder ? { folder: folder(b.folder, b.owner ?? '').id } : {}), ...(b.tags && b.owner ? { tagsBy: { [b.owner]: cleanTags(b.tags) } } : {}) };
        const id = crypto.randomBytes(8).toString('hex'), now = Date.now();
        fs.mkdirSync(dir(id)); write(at(id, 'doc.json'), JSON.stringify(b.doc)); thumb(id, b.thumb);
        return saveMeta({ id, owner: b.owner, name: name(b.name), created: now, updated: now, rev: 1, count: b.doc.nodes.length, ...extra });
      },
      doc: id => { meta(id); return readJSON(at(id, 'doc.json')); },
      update(id, b) {
        const m = meta(id);
        if (b.name !== undefined) m.name = name(b.name);
        if (b.shared !== undefined) { m.shared = sharers(b.shared, m.owner); }
        if (b.folder) m.folder = folder(b.folder, m.owner ?? '').id; else if (b.folder === null) delete m.folder;
        // Tags are personal: each person sorts a shared design their own way.
        if (b.tags !== undefined) m.tagsBy = { ...m.tagsBy, [person(b.person).id]: cleanTags(b.tags) };
        if (b.trashed !== undefined) { if (b.trashed) m.trashed = Date.now(); else delete m.trashed; }
        if (b.doc) {
          checkDoc(b.doc);
          if (b.baseRev !== m.rev) throw new HttpError(409, 'This design was changed somewhere else', { rev: m.rev });
          if (b.keepVersion || Date.now() - (versions(id)[0] ?? 0) > VERSION_GAP) keep(id);
          write(at(id, 'doc.json'), JSON.stringify(b.doc)); thumb(id, b.thumb);
          m.rev++; m.updated = Date.now(); m.count = b.doc.nodes.length;
        }
        return saveMeta(m);
      },
      give: (id, owner) => { const m = meta(id); const old = m.tagsBy?.[m.owner]; return saveMeta({ ...m, owner, shared: m.shared?.filter(p => p !== owner), ...(old && !m.tagsBy[owner]?.length ? { tagsBy: { ...m.tagsBy, [owner]: old } } : {}) }); },
      unshare(who) { for (const m of this.list()) if (m.shared?.includes(who) || m.tagsBy?.[who]) { const { [who]: _, ...tagsBy } = m.tagsBy ?? {}; saveMeta({ ...m, shared: m.shared?.filter(p => p !== who), tagsBy }); } },
      copy(id, owner) {
        const m = meta(id); if (owner !== undefined) person(owner);
        const nid = crypto.randomBytes(8).toString('hex'), now = Date.now();
        fs.mkdirSync(dir(nid));
        for (const f of ['doc.json', 'thumb.png']) if (fs.existsSync(at(id, f))) fs.copyFileSync(at(id, f), at(nid, f));
        return saveMeta({ id: nid, owner: owner ?? m.owner, name: owner && owner !== m.owner ? m.name : name(`${m.name} copy`), created: now, updated: now, rev: 1, count: m.count, ...((owner ?? m.owner) === m.owner && m.folder ? { folder: m.folder } : {}), ...(m.tagsBy?.[owner ?? m.owner] ? { tagsBy: { [owner ?? m.owner]: m.tagsBy[owner ?? m.owner] } } : {}) });
      },
      // Designs must go through the trash first; saved parts have no trash.
      remove(id) { const m = meta(id); if (kind === 'designs' && !m.trashed) throw new HttpError(409, 'Move the design to the trash first'); fs.rmSync(dir(id), { recursive: true }); },
      version(id, v) { meta(id); if (!versions(id).includes(+v)) throw new HttpError(404, 'Not found'); return JSON.parse(zlib.gunzipSync(fs.readFileSync(at(id, `versions/${+v}.json.gz`)))); },
      thumbFile: id => { meta(id); return at(id, 'thumb.png'); },
    };
  }
  const stores = { designs: store('designs'), parts: store('parts') };

  const bytes = req => new Promise((ok, no) => {
    const parts = []; let n = 0;
    if (+(req.headers['content-length'] ?? 0) > maxBody) { req.resume(); return no(new HttpError(413, 'The design is too large to save')); }
    req.on('data', c => { n += c.length; if (n > maxBody) { no(new HttpError(413, 'The design is too large to save')); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', no);
  });
  const body = async req => { const b = await bytes(req); try { return b.length ? JSON.parse(b) : {}; } catch { throw new HttpError(400, 'Invalid request'); } };

  /**
   * Models waiting for a slicer to fetch them, in memory only. The slicer is a separate program
   * without the browser's sign-in, so the long random link is the key, and it stops working soon.
   */
  const waiting = new Map(), WAIT = 10 * 60e3;
  const handoff = {
    tidy() { let size = 0; for (const [k, f] of [...waiting].reverse()) { size += f.data.length; if (f.until < Date.now() || size > maxBody) waiting.delete(k); } },
    put(data, name) {
      if (data.length < 4 || data.readUInt32LE(0) !== 0x04034b50) throw new HttpError(400, 'Not a 3MF file');
      const key = crypto.randomBytes(24).toString('hex'); waiting.set(key, { data, until: Date.now() + WAIT }); this.tidy(); setTimeout(() => this.tidy(), WAIT + 1000).unref();
      return { path: `/api/handoff/${key}/${String(name ?? '').replace(/[^A-Za-z0-9-]/g, '') || 'design'}.3mf` };
    },
    get(key) { this.tidy(); const f = waiting.get(key); if (!f) throw new HttpError(404, 'This link has run out. Press Open in slicer again'); return f.data; },
  };
  const send = (req, res, status, data, headers = {}) => {
    let buf = Buffer.from(JSON.stringify(data)); const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers };
    if (buf.length > 2048 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) { buf = zlib.gzipSync(buf, { level: 4 }); h['Content-Encoding'] = 'gzip'; }
    res.writeHead(status, { ...h, 'Content-Length': buf.length }); res.end(buf);
  };

  let appVersion = ''; try { appVersion = fs.readFileSync(path.join(staticDir, 'version.txt'), 'utf8').trim(); } catch { /* not built */ }
  async function api(req, res, url) {
    if (appVersion) res.setHeader('X-App-Version', appVersion);
    const parts = url.pathname.split('/').slice(2), write = req.method !== 'GET' && req.method !== 'HEAD';
    // A custom header cannot be sent cross-site without CORS, so this stops forged requests.
    if (write && req.headers['x-3d4me'] !== '1') throw new HttpError(403, 'Missing request header');
    if (parts[0] === 'health') return send(req, res, 200, { ok: true });
    if (parts[0] === 'session') return send(req, res, 200, { authed: authed(req), password: !!password });
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    if (parts[0] === 'login' && write) {
      fails = fails.filter(t => t > Date.now() - 60e3);
      if (fails.length >= 10) throw new HttpError(429, 'Too many attempts. Wait a minute and try again');
      const b = await body(req);
      if (!password || !same(String(b.password ?? ''), password)) { fails.push(Date.now()); throw new HttpError(401, 'That password is not right'); }
      const exp = String(Date.now() + 90 * 864e5);
      return send(req, res, 200, { ok: true }, { 'Set-Cookie': `s3d=${exp}.${sign(exp)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${90 * 86400}${secure}` });
    }
    if (parts[0] === 'logout' && write) return send(req, res, 200, { ok: true }, { 'Set-Cookie': `s3d=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}` });
    if (parts[0] === 'handoff' && parts[1] && !write) {
      const f = handoff.get(parts[1]); res.writeHead(200, { 'Content-Type': 'model/3mf', 'Content-Length': f.length, 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment' });
      return res.end(req.method === 'HEAD' ? undefined : f);
    }
    if (!authed(req)) throw new HttpError(401, 'Sign in first');
    if (parts[0] === 'handoff' && !parts[1] && req.method === 'POST') return send(req, res, 201, handoff.put(await bytes(req), url.searchParams.get('name')));
    if (parts[0] === 'people') {
      if (req.method === 'GET' && !parts[1]) return send(req, res, 200, people.list());
      if (req.method === 'POST' && !parts[1]) return send(req, res, 201, people.add(await body(req)));
      if (req.method === 'PUT' && parts[1]) return send(req, res, 200, people.edit(parts[1], await body(req)));
      if (req.method === 'DELETE' && parts[1]) return send(req, res, 200, people.remove(parts[1], await body(req)));
      throw new HttpError(405, 'Not allowed');
    }
    if (parts[0] === 'folders') {
      if (req.method === 'GET' && !parts[1]) return send(req, res, 200, folders.list(url.searchParams.get('owner')));
      if (req.method === 'POST' && !parts[1]) return send(req, res, 201, folders.add(await body(req)));
      if (req.method === 'PUT' && parts[1]) return send(req, res, 200, folders.edit(parts[1], await body(req)));
      if (req.method === 'DELETE' && parts[1]) return send(req, res, 200, folders.remove(parts[1], await body(req)));
      throw new HttpError(405, 'Not allowed');
    }
    const s = Object.hasOwn(stores, parts[0]) ? stores[parts[0]] : null, [, id, sub, v] = parts, m = req.method;
    if (!s) throw new HttpError(404, 'Not found');
    if (!id) {
      if (m === 'GET') return send(req, res, 200, s.list(url.searchParams.get('owner')));
      if (m === 'POST') return send(req, res, 201, s.create(await body(req)));
    } else if (!sub) {
      if (m === 'GET') return send(req, res, 200, { ...s.meta(id), doc: s.doc(id) });
      if (m === 'PUT') { const b = await body(req); return send(req, res, 200, s.update(id, b)); }
      if (m === 'DELETE') { s.remove(id); return send(req, res, 200, { ok: true }); }
    } else if (sub === 'copy' && m === 'POST') return send(req, res, 201, s.copy(id, (await body(req)).owner));
    else if (sub === 'meta' && m === 'GET') return send(req, res, 200, s.meta(id));
    else if (sub === 'versions' && m === 'GET') return send(req, res, 200, v ? s.version(id, v) : s.versions(id));
    else if (sub === 'thumb' && m === 'GET') {
      const f = s.thumbFile(id); if (!fs.existsSync(f)) throw new HttpError(404, 'Not found');
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=31536000' }); return fs.createReadStream(f).pipe(res);
    }
    throw new HttpError(405, 'Not allowed');
  }

  function serveStatic(req, res, url) {
    const root = path.resolve(staticDir); let p;
    try { p = path.resolve(root, '.' + decodeURIComponent(url.pathname)); } catch { throw new HttpError(400, 'Bad path'); }
    if (p !== root && !p.startsWith(root + path.sep)) throw new HttpError(404, 'Not found');
    if (p === root) p = path.join(root, 'index.html');
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new HttpError(404, 'Not found');
    const ext = path.extname(p), h = { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
    let buf = fs.readFileSync(p);
    if (['.js', '.css', '.html', '.wasm', '.svg'].includes(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) { buf = zlib.gzipSync(buf); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
    res.writeHead(200, { ...h, 'Content-Length': buf.length }); res.end(req.method === 'HEAD' ? undefined : buf);
  }

  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
      else throw new HttpError(405, 'Not allowed');
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      if (!res.headersSent) send(req, res, e.status ?? 500, { error: e instanceof HttpError ? e.message : 'The server had a problem', ...e.extra }); else res.destroy();
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +(process.env.PORT ?? 8340), dataDir = path.resolve(process.env.DATA_DIR ?? path.join(here, '../data')), password = process.env.APP_PASSWORD ?? '';
  const server = createServer({ dataDir, password, maxBody: +(process.env.MAX_DESIGN_MB ?? 200) * 1024 * 1024 });
  server.listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`3D_4_Me on port ${port}, data in ${dataDir}, password ${password ? 'on' : 'OFF'}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
}
