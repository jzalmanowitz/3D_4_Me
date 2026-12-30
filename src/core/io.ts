import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Matrix4, Vector3 } from 'three';
import { GeometryError, meshStore, surfaceFrom, wasm, worldSolid, worldSurface, type Surface } from './engine';
import { imageStore } from './texture';
import { DEFAULT_SETTINGS, type Doc, type MeshData, type Node, type Settings } from './types';
import { readNotes, type Note } from './notes';

/* ---------- design files ---------- */
/** Design files are plain JSON, described in docs/FORMAT.md. Before 1.9 they were called just .3d4me. */
export const DESIGN_FILE = '.3d4me.json';
export const isDesignFile = (name: string) => /\.(3d4me|json)$/i.test(name);
/** "Mount.3d4me.json" is Mount, and a browser's second copy "Mount.3d4me (1).json" is Mount (1). */
export const designName = (name: string) => name.replace(/\.json$/i, '').replace(/\.3d4me( \(\d+\))?$/i, '$1');
export const writeDesign = (d: Doc) => JSON.stringify(d, null, 1);
const CHUNK = 0x8000;
function b64(a: ArrayBufferView): string {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = '';
  for (let i = 0; i < u.length; i += CHUNK) s += String.fromCharCode(...u.subarray(i, i + CHUNK));
  return btoa(s);
}
const unb64 = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
export const meshIds = (nodes: Node[], out = new Set<string>()) => { for (const n of nodes) { if (n.mesh) out.add(n.mesh); if (n.children) meshIds(n.children, out); } return out; };
export const imageIds = (nodes: Node[], out = new Set<string>()) => { for (const n of nodes) { if (n.texture?.image) out.add(n.texture.image); if (n.children) imageIds(n.children, out); } return out; };
const encoded = new Map<string, { v: string; t: string }>();

export function toDoc(nodes: Node[], settings: Settings, notes: Note[] = []): Doc {
  const meshes: Doc['meshes'] = {};
  for (const id of meshIds(nodes)) {
    const m = meshStore.get(id); if (!m) continue;
    let e = encoded.get(id); if (!e) encoded.set(id, (e = { v: b64(m.v), t: b64(m.t) }));
    meshes[id] = e;
  }
  const images: NonNullable<Doc['images']> = {}; for (const id of imageIds(nodes)) { const m = imageStore.get(id); if (m) images[id] = { w: m.w, h: m.h, px: b64(m.px) }; }
  return { format: '3d4me', version: 1, settings, nodes, meshes, ...(Object.keys(images).length ? { images } : {}), ...(notes.length ? { notes } : {}) };
}
export function fromDoc(d: Doc): { nodes: Node[]; settings: Settings; notes: Note[] } {
  if (d?.format !== '3d4me' || !Array.isArray(d.nodes)) throw new Error('This is not a 3D_4_Me design file');
  if (d.version > 1) throw new Error('This design was made with a newer version of 3D_4_Me');
  for (const [id, m] of Object.entries(d.meshes ?? {})) if (!meshStore.has(id)) meshStore.set(id, { v: new Float32Array(unb64(m.v)), t: new Uint32Array(unb64(m.t)) });
  for (const [id, m] of Object.entries(d.images ?? {})) if (!imageStore.has(id)) imageStore.set(id, { w: m.w, h: m.h, px: new Uint8Array(unb64(m.px)) });
  return { nodes: d.nodes, settings: { ...DEFAULT_SETTINGS, ...d.settings }, notes: readNotes(d.notes) };
}

/* ---------- mesh repair ---------- */
export interface Repaired { mesh: MeshData; notes: string[] }

function weld(v: ArrayLike<number>, t: ArrayLike<number>, tol: number): MeshData {
  const map = new Map<string, number>(), idx = new Uint32Array(v.length / 3), out: number[] = [];
  for (let i = 0; i < idx.length; i++) {
    const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
    const k = `${Math.round(x / tol)},${Math.round(y / tol)},${Math.round(z / tol)}`;
    let j = map.get(k); if (j === undefined) { j = out.length / 3; map.set(k, j); out.push(x, y, z); }
    idx[i] = j;
  }
  const tris: number[] = [];
  for (let i = 0; i < t.length; i += 3) { const a = idx[t[i]], b = idx[t[i + 1]], c = idx[t[i + 2]]; if (a !== b && b !== c && a !== c) tris.push(a, b, c); }
  return { v: new Float32Array(out), t: new Uint32Array(tris) };
}
/** Drop repeated faces, then close any open edge loops with a fan. */
function patch(d: MeshData): { mesh: MeshData; filled: number } {
  const seen = new Set<string>(), t: number[] = [];
  for (let i = 0; i < d.t.length; i += 3) {
    const f = [d.t[i], d.t[i + 1], d.t[i + 2]], k = [...f].sort((a, b) => a - b).join();
    if (!seen.has(k)) { seen.add(k); t.push(...f); }
  }
  const N = d.v.length / 3, open = new Map<number, number>();
  for (let i = 0; i < t.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = t[i + j], b = t[i + ((j + 1) % 3)], back = b * N + a;
    if (open.has(back)) open.delete(back); else open.set(a * N + b, 1);
  }
  const next = new Map<number, number[]>();
  for (const k of open.keys()) { const a = Math.floor(k / N), b = k % N; next.set(b, [...(next.get(b) ?? []), a]); }
  const v = [...d.v]; let filled = 0;
  for (const start of [...next.keys()]) {
    while (next.get(start)?.length) {
      const loop = [start]; let cur = next.get(start)!.pop()!;
      while (cur !== start) { loop.push(cur); const o = next.get(cur); if (!o?.length) break; cur = o.pop()!; }
      if (cur !== start || loop.length < 3) continue;
      filled++;
      if (loop.length === 3) { t.push(...loop); continue; }
      const c = [0, 0, 0]; for (const p of loop) for (let j = 0; j < 3; j++) c[j] += v[p * 3 + j] / loop.length;
      const ci = v.length / 3; v.push(...c);
      loop.forEach((p, i) => t.push(p, loop[(i + 1) % loop.length], ci));
    }
  }
  return { mesh: { v: new Float32Array(v), t: new Uint32Array(t) }, filled };
}
function check(d: MeshData): MeshData | null {
  if (d.t.length < 12) return null;
  const M = wasm();
  try {
    const mesh = new M.Mesh({ numProp: 3, vertProperties: d.v, triVerts: d.t }); mesh.merge();
    const m = new M.Manifold(mesh);
    try {
      if (String(m.status()) !== 'NoError' || m.isEmpty()) return null;
      const inside = m.volume() < 0, s = surfaceFrom(m);
      if (inside) for (let i = 0; i < s.t.length; i += 3) [s.t[i], s.t[i + 1]] = [s.t[i + 1], s.t[i]];
      return { v: s.v, t: s.t };
    } finally { m.delete(); }
  } catch { return null; }
}
/** Turn triangle soup into a watertight solid, trying gentler fixes first. */
export function repair(v: ArrayLike<number>, t: ArrayLike<number>): Repaired {
  if (!t.length) throw new Error('No triangles were found in the file');
  let hi = 0; for (let i = 0; i < v.length; i++) { const a = Math.abs(v[i]); if (!(a < Infinity)) throw new Error('The file contains invalid coordinates'); if (a > hi) hi = a; }
  const unit = Math.max(hi, 1e-3);
  for (const k of [1e-6, 1e-5, 1e-4]) { const ok = check(weld(v, t, unit * k)); if (ok) return { mesh: ok, notes: k > 1e-6 ? ['joined nearly touching corners'] : [] }; }
  for (const k of [1e-6, 1e-4]) {
    const p = patch(weld(v, t, unit * k)), ok = check(p.mesh);
    if (ok) return { mesh: ok, notes: [p.filled ? `closed ${p.filled} gap${p.filled > 1 ? 's' : ''} in the surface` : 'removed repeated faces'] };
  }
  throw new Error('The surface is not watertight and could not be repaired automatically. Try repairing it in a slicer first');
}

/* ---------- STL ---------- */
type Soup = { v: number[] | Float32Array; t: number[] | Uint32Array; name?: string; color?: string };
export function parseSTL(buf: ArrayBuffer): Soup {
  const dv = new DataView(buf), count = buf.byteLength >= 84 ? dv.getUint32(80, true) : -1;
  const head = strFromU8(new Uint8Array(buf, 0, Math.min(1024, buf.byteLength)), true);
  const ascii = /^\s*solid/.test(head) && /facet|endsolid/.test(head) && buf.byteLength !== 84 + count * 50;
  let v: number[] | Float32Array;
  if (ascii) {
    v = []; const s = strFromU8(new Uint8Array(buf), true), re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
    for (let m; (m = re.exec(s)); ) v.push(+m[1], +m[2], +m[3]);
  } else {
    if (count < 0 || buf.byteLength < 84 + count * 50) throw new Error('The STL file is incomplete');
    v = new Float32Array(count * 9);
    for (let i = 0; i < count; i++) for (let j = 0; j < 9; j++) v[i * 9 + j] = dv.getFloat32(84 + i * 50 + 12 + j * 4, true);
  }
  return { v, t: Uint32Array.from({ length: Math.floor(v.length / 9) * 3 }, (_, i) => i) };
}
export function writeSTL(d: MeshData): Uint8Array {
  const n = d.t.length / 3, out = new Uint8Array(84 + n * 50), dv = new DataView(out.buffer);
  out.set(strToU8('3D_4_Me binary STL (mm)')); dv.setUint32(80, n, true);
  const p = (i: number, k: number) => d.v[d.t[i] * 3 + k];
  for (let i = 0, o = 84; i < n; i++, o += 50) {
    const a = i * 3, u = [0, 1, 2].map(k => p(a + 1, k) - p(a, k)), w = [0, 1, 2].map(k => p(a + 2, k) - p(a, k));
    const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...c) || 1;
    c.forEach((x, k) => dv.setFloat32(o + k * 4, x / l, true));
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) dv.setFloat32(o + 12 + j * 12 + k * 4, p(a + j, k), true);
  }
  return out;
}

/* ---------- OBJ ---------- */
export function parseOBJ(text: string): Soup {
  const v: number[] = [], t: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') v.push(+p[1], +p[2], +p[3]);
    else if (p[0] === 'f') {
      const f = p.slice(1).map(s => { const i = parseInt(s); return i < 0 ? v.length / 3 + i : i - 1; });
      if (f.some(i => !(i >= 0 && i < v.length / 3))) throw new Error('The OBJ file refers to missing corners');
      for (let i = 1; i + 1 < f.length; i++) t.push(f[0], f[i], f[i + 1]);
    }
  }
  return { v, t };
}
export function writeOBJ(d: MeshData): Uint8Array {
  const l = ['# 3D_4_Me (mm)', 'o design'];
  for (let i = 0; i < d.v.length; i += 3) l.push(`v ${d.v[i]} ${d.v[i + 1]} ${d.v[i + 2]}`);
  for (let i = 0; i < d.t.length; i += 3) l.push(`f ${d.t[i] + 1} ${d.t[i + 1] + 1} ${d.t[i + 2] + 1}`);
  return strToU8(l.join('\n') + '\n');
}

/* ---------- 3MF ---------- */
const attr = (s: string, k: string) => new RegExp(`(?:^|\\s)${k}\\s*=\\s*["']([^"']*)["']`).exec(s)?.[1];
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const UNIT: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const mat = (s?: string) => { const m = new Matrix4(), a = s?.trim().split(/\s+/).map(Number); return a?.length === 12 ? m.set(a[0], a[3], a[6], a[9], a[1], a[4], a[7], a[10], a[2], a[5], a[8], a[11], 0, 0, 0, 1) : m; };

export function parse3MF(buf: ArrayBuffer): Soup[] {
  const files = unzipSync(new Uint8Array(buf), { filter: f => /\.model$/i.test(f.name) });
  const main = Object.keys(files).find(k => /3dmodel\.model$/i.test(k)) ?? Object.keys(files)[0];
  if (!main) throw new Error('The 3MF file contains no model');
  type Obj = { v: number[]; t: number[]; parts: { ref: string; m: Matrix4 }[]; name?: string; color?: string };
  const objs = new Map<string, Obj>(), strip = (s: string) => s.replace(/<(\/?)\w+:/g, '<$1'), norm = (p: string) => p.replace(/^\//, '').toLowerCase();
  for (const [file, data] of Object.entries(files)) {
    const x = strip(strFromU8(data)), colors = new Map<string, string[]>();
    for (const m of x.matchAll(/<(basematerials|colorgroup)\b([^>]*)>([\s\S]*?)<\/\1>/g))
      colors.set(attr(m[2], 'id')!, [...m[3].matchAll(/<(?:base|color)\b([^>]*)>/g)].map(b => (attr(b[1], 'displaycolor') ?? attr(b[1], 'color') ?? '#888888').slice(0, 7).toLowerCase()));
    for (const m of x.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
      const o: Obj = { v: [], t: [], parts: [], name: attr(m[1], 'name'), color: colors.get(attr(m[1], 'pid') ?? '')?.[+(attr(m[1], 'pindex') ?? 0)] };
      for (const q of m[2].matchAll(/<vertex\b([^>]*)>/g)) o.v.push(+attr(q[1], 'x')!, +attr(q[1], 'y')!, +attr(q[1], 'z')!);
      for (const q of m[2].matchAll(/<triangle\b([^>]*)>/g)) o.t.push(+attr(q[1], 'v1')!, +attr(q[1], 'v2')!, +attr(q[1], 'v3')!);
      for (const q of m[2].matchAll(/<component\b([^>]*)>/g)) o.parts.push({ ref: `${norm(attr(q[1], 'path') ?? attr(q[1], 'p:path') ?? file)}#${attr(q[1], 'objectid')}`, m: mat(attr(q[1], 'transform')) });
      objs.set(`${norm(file)}#${attr(m[1], 'id')}`, o);
    }
  }
  const x = strip(strFromU8(files[main])), scale = UNIT[attr(/<model\b([^>]*)>/.exec(x)?.[1] ?? '', 'unit') ?? 'millimeter'] ?? 1;
  const out: Soup[] = [];
  const flat = (ref: string, m: Matrix4, s: Soup & { v: number[]; t: number[] }, d = 0) => {
    const o = objs.get(ref); if (!o || d > 20) return;
    const base = s.v.length / 3, p = new Vector3();
    for (let i = 0; i < o.v.length; i += 3) { p.set(o.v[i], o.v[i + 1], o.v[i + 2]).applyMatrix4(m); s.v.push(p.x * scale, p.y * scale, p.z * scale); }
    const neg = m.determinant() < 0;
    for (let i = 0; i < o.t.length; i += 3) s.t.push(base + o.t[i], base + o.t[i + (neg ? 2 : 1)], base + o.t[i + (neg ? 1 : 2)]);
    for (const c of o.parts) flat(c.ref, m.clone().multiply(c.m), s, d + 1);
  };
  for (const m of (/<build\b[^>]*>([\s\S]*?)<\/build>/.exec(x)?.[1] ?? '').matchAll(/<item\b([^>]*)>/g)) {
    const ref = `${norm(main)}#${attr(m[1], 'objectid')}`, o = objs.get(ref), s = { v: [] as number[], t: [] as number[], name: o?.name, color: o?.color };
    flat(ref, mat(attr(m[1], 'transform')), s); if (s.t.length) out.push(s);
  }
  if (!out.length) throw new Error('The 3MF file contains no solid objects');
  return out;
}
export function write3MF(nodes: Node[]): Uint8Array {
  const palette: string[] = [], ci = (c: string) => { let i = palette.indexOf(c); if (i < 0) i = palette.push(c) - 1; return i; };
  const objects = nodes.map((n, i) => {
    const s = withoutCrumbs(worldSurface(n)), own = ci(n.color), l: string[] = [];
    l.push(`<object id="${i + 2}" type="model" name="${esc(n.name)}" pid="1" pindex="${own}"><mesh><vertices>`);
    for (let k = 0; k < s.v.length; k += 3) l.push(`<vertex x="${s.v[k]}" y="${s.v[k + 1]}" z="${s.v[k + 2]}"/>`);
    l.push('</vertices><triangles>');
    for (let k = 0; k < s.t.length; k += 3) { const c = s.triColor?.[k / 3], p = c && c !== n.color ? ` pid="1" p1="${ci(c)}"` : ''; l.push(`<triangle v1="${s.t[k]}" v2="${s.t[k + 1]}" v3="${s.t[k + 2]}"${p}/>`); }
    l.push('</triangles></mesh></object>'); return l.join('');
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">3D_4_Me</metadata><resources><basematerials id="1">${palette.map(c => `<base name="${c}" displaycolor="${c.toUpperCase()}"/>`).join('')}</basematerials>${objects.join('')}</resources><build>${nodes.map((_, i) => `<item objectid="${i + 2}"/>`).join('')}</build></model>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  });
}

/* ---------- export ---------- */
/**
 * Many cuts that almost line up can leave crumbs: loose slivers too small to print that touch
 * the part along an edge, which slicers report as non-manifold. Leave them out of the file.
 */
export function withoutCrumbs(s: Surface): Surface {
  const root = new Int32Array(s.v.length / 3).map((_, i) => i), find = (i: number) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, n = s.t.length;
  for (let i = 0; i < n; i += 3) { const a = find(s.t[i]); root[find(s.t[i + 1])] = a; root[find(s.t[i + 2])] = a; }
  const vol = new Map<number, number>(), p = (i: number, k: number) => s.v[s.t[i] * 3 + k], o = [0, 1, 2].map(k => s.v[k]); let all = 0;
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = [i, i + 1, i + 2].map(j => [0, 1, 2].map(k => p(j, k) - o[k])), x = (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, r = find(s.t[i]);
    vol.set(r, (vol.get(r) ?? 0) + x); all += x;
  }
  const crumb = new Set([...vol].filter(([, x]) => Math.abs(x) < 0.001 && Math.abs(x) < all * 1e-5).map(([r]) => r)); if (!crumb.size) return s;
  const keep: number[] = []; for (let i = 0; i < n; i += 3) if (!crumb.has(find(s.t[i]))) keep.push(i / 3);
  return { v: s.v, t: new Uint32Array(keep.flatMap(i => [s.t[i * 3], s.t[i * 3 + 1], s.t[i * 3 + 2]])), triColor: s.triColor && keep.map(i => s.triColor![i]) };
}
/** Edges in an STL where the faces do not pair up, as when two shapes touch only along a line. */
export function badEdges(stl: Uint8Array): number {
  const d = new DataView(stl.buffer, stl.byteOffset, stl.byteLength), n = d.getUint32(80, true), id = new Map<string, number>(), edges = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const t = [0, 1, 2].map(k => { const q = 96 + i * 50 + k * 12, key = `${d.getFloat32(q, true) + 0},${d.getFloat32(q + 4, true) + 0},${d.getFloat32(q + 8, true) + 0}`; let v = id.get(key); if (v === undefined) id.set(key, (v = id.size)); return v; });
    for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3], e = Math.min(a, b) * 0x4000000 + Math.max(a, b); edges.set(e, (edges.get(e) ?? 0) + 1); }
  }
  let bad = 0; for (const c of edges.values()) if (c !== 2) bad++; return bad;
}
export type Format = 'stl' | 'obj' | '3mf' | 'svg';
/** Loose holes are never exported: they only cut once grouped. */
export function exportNodes(nodes: Node[], format: Format): Uint8Array {
  const solid = nodes.filter(n => !n.hole);
  if (!solid.length) throw new GeometryError('There are no solid shapes to export');
  if (format === '3mf') return write3MF(solid);
  const M = wasm(), parts = solid.map(worldSolid), u = M.Manifold.union(parts);
  parts.forEach(p => p.delete());
  try {
    if (format === 'svg') {
      const lo = u.boundingBox(), c = u.slice(lo.min[2] + Math.min(0.01, (lo.max[2] - lo.min[2]) / 2)), b = c.bounds(), poly = c.toPolygons(); c.delete();
      const w = b.max[0] - b.min[0], h = b.max[1] - b.min[1], f = (x: number) => +x.toFixed(4);
      return strToU8(`<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}mm" height="${f(h)}mm" viewBox="0 0 ${f(w)} ${f(h)}"><path fill="none" stroke="#000" stroke-width="0.1" d="${poly.map(p => 'M' + p.map(q => `${f(q[0] - b.min[0])} ${f(b.max[1] - q[1])}`).join('L') + 'Z').join('')}"/></svg>`);
    }
    const s = withoutCrumbs(surfaceFrom(u));
    return format === 'stl' ? writeSTL(s) : writeOBJ(s);
  } finally { u.delete(); }
}
export function parseModel(name: string, buf: ArrayBuffer): Soup[] {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'stl') return [parseSTL(buf)];
  if (ext === 'obj') return [parseOBJ(strFromU8(new Uint8Array(buf)))];
  if (ext === '3mf') return parse3MF(buf);
  throw new Error(`Cannot open .${ext} files. Use STL, OBJ, 3MF or SVG`);
}
