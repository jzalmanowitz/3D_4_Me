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
      list: () => fs.readdirSync(root).filter(d => ID.test(d)).flatMap(id => { try { return [meta(id)]; } catch { return []; } }).sort((a, b) => b.updated - a.updated),
      create(b) {
        checkDoc(b.doc);
        const id = crypto.randomBytes(8).toString('hex'), now = Date.now();
        fs.mkdirSync(dir(id)); write(at(id, 'doc.json'), JSON.stringify(b.doc)); thumb(id, b.thumb);
        return saveMeta({ id, name: name(b.name), created: now, updated: now, rev: 1, count: b.doc.nodes.length });
      },
      doc: id => { meta(id); return readJSON(at(id, 'doc.json')); },
      update(id, b) {
        const m = meta(id);
        if (b.name !== undefined) m.name = name(b.name);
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
      copy(id) {
        const m = meta(id), nid = crypto.randomBytes(8).toString('hex'), now = Date.now();
        fs.mkdirSync(dir(nid));
        for (const f of ['doc.json', 'thumb.png']) if (fs.existsSync(at(id, f))) fs.copyFileSync(at(id, f), at(nid, f));
        return saveMeta({ id: nid, name: name(`${m.name} copy`), created: now, updated: now, rev: 1, count: m.count });
      },
      // Designs must go through the trash first; saved parts have no trash.
      remove(id) { const m = meta(id); if (kind === 'designs' && !m.trashed) throw new HttpError(409, 'Move the design to the trash first'); fs.rmSync(dir(id), { recursive: true }); },
      version(id, v) { meta(id); if (!versions(id).includes(+v)) throw new HttpError(404, 'Not found'); return JSON.parse(zlib.gunzipSync(fs.readFileSync(at(id, `versions/${+v}.json.gz`)))); },
      thumbFile: id => { meta(id); return at(id, 'thumb.png'); },
    };
  }
  const stores = { designs: store('designs'), parts: store('parts') };

  const body = req => new Promise((ok, no) => {
    const parts = []; let n = 0;
    if (+(req.headers['content-length'] ?? 0) > maxBody) { req.resume(); return no(new HttpError(413, 'The design is too large to save')); }
    req.on('data', c => { n += c.length; if (n > maxBody) { no(new HttpError(413, 'The design is too large to save')); req.destroy(); } else parts.push(c); });
    req.on('end', () => { try { ok(n ? JSON.parse(Buffer.concat(parts)) : {}); } catch { no(new HttpError(400, 'Invalid request')); } });
    req.on('error', no);
  });
  const send = (req, res, status, data, headers = {}) => {
    let buf = Buffer.from(JSON.stringify(data)); const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers };
    if (buf.length > 2048 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) { buf = zlib.gzipSync(buf, { level: 4 }); h['Content-Encoding'] = 'gzip'; }
    res.writeHead(status, { ...h, 'Content-Length': buf.length }); res.end(buf);
  };

  async function api(req, res, url) {
    const parts = url.pathname.split('/').slice(2), write = req.method !== 'GET';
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
    if (!authed(req)) throw new HttpError(401, 'Sign in first');
    const s = Object.hasOwn(stores, parts[0]) ? stores[parts[0]] : null, [, id, sub, v] = parts, m = req.method;
    if (!s) throw new HttpError(404, 'Not found');
    if (!id) {
      if (m === 'GET') return send(req, res, 200, s.list());
      if (m === 'POST') return send(req, res, 201, s.create(await body(req)));
    } else if (!sub) {
      if (m === 'GET') return send(req, res, 200, { ...s.meta(id), doc: s.doc(id) });
      if (m === 'PUT') { const b = await body(req); return send(req, res, 200, s.update(id, b)); }
      if (m === 'DELETE') { s.remove(id); return send(req, res, 200, { ok: true }); }
    } else if (sub === 'copy' && m === 'POST') return send(req, res, 201, s.copy(id));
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
