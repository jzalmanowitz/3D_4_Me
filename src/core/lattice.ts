import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Params, Vec3 } from './types';

/**
 * Organic open patterns: Voronoi cells, Delaunay triangles and honeycombs, laid
 * over a flat panel, a disc, a tube or a ball. Every pattern starts as a list of
 * cells that fill the surface; each cell is then shrunk by half a wall, rounded
 * and cut out, so what is left is an even net of struts.
 */
export type P2 = [number, number];
export type Pattern = 'voronoi' | 'delaunay' | 'honeycomb';
const num = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
const SEGS = 96;

/** Working out where the cells go is the slow part, and most settings do not change it. */
const kept = new Map<string, unknown>();
function keep<T>(key: string, make: () => T): T { let v = kept.get(key) as T | undefined; if (v === undefined) { v = make(); if (kept.size >= 24) kept.delete(kept.keys().next().value!); kept.set(key, v); } return v; }
/** Small repeatable random source, so a design looks the same every time it opens. */
export function random(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const area = (p: P2[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
const centroid = (p: P2[]): P2 => { let x = 0, y = 0, a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length], c = p[i][0] * q[1] - q[0] * p[i][1]; a += c; x += (p[i][0] + q[0]) * c; y += (p[i][1] + q[1]) * c; } return [x / (3 * a), y / (3 * a)]; };
/** Keep the part of a convex outline where nx*x + ny*y <= d. */
function clip(poly: P2[], nx: number, ny: number, d: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = nx * a[0] + ny * a[1] - d, db = nx * b[0] + ny * b[1] - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
  }
  return out;
}

/** The Voronoi cell of `c`, relative to the plane, among `others`. */
function cell(c: P2, others: P2[], reach: number): P2[] {
  let poly: P2[] = [[c[0] - reach, c[1] - reach], [c[0] + reach, c[1] - reach], [c[0] + reach, c[1] + reach], [c[0] - reach, c[1] + reach]];
  const near = others.map(o => ({ o, d: (o[0] - c[0]) ** 2 + (o[1] - c[1]) ** 2 })).filter(e => e.d > 1e-12 && e.d < 4 * reach * reach).sort((a, b) => a.d - b.d);
  for (const { o, d } of near) {
    const far = Math.max(...poly.map(q => (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2)); if (d > 4 * far) break;
    const nx = o[0] - c[0], ny = o[1] - c[1]; poly = clip(poly, nx, ny, (o[0] ** 2 + o[1] ** 2 - c[0] ** 2 - c[1] ** 2) / 2);
  }
  return poly;
}
/** Copies of the sites around a W x H tile, so patterns run on past every edge. */
function tiled(sites: P2[], W: number, H: number, margin: number): P2[] {
  const kx = Math.ceil(margin / W), ky = Math.ceil(margin / H), out: P2[] = [];
  for (let i = -kx; i <= kx; i++) for (let j = -ky; j <= ky; j++) for (const [x, y] of sites) { const a = x + i * W, b = y + j * H; if (a > -margin && a < W + margin && b > -margin && b < H + margin) out.push([a, b]); }
  return out;
}
/** Random points that repeat over a W x H tile, evened out by Lloyd's method. */
function scatter(W: number, H: number, count: number, even: number, seed: number): P2[] {
  const rnd = random(seed), gap = Math.sqrt((W * H) / count), wrap = (v: number, n: number) => ((v % n) + n) % n; let s: P2[] = [];
  const dist = (a: P2, b: P2) => { const x = Math.abs(a[0] - b[0]), y = Math.abs(a[1] - b[1]); return Math.min(x, W - x) ** 2 + Math.min(y, H - y) ** 2; };
  // Best of a few tries: never two points on top of each other, even at evenness 0.
  for (let i = 0; i < count; i++) { let best: P2 = [0, 0], far = -1; for (let k = 0; k < 4; k++) { const c: P2 = [rnd() * W, rnd() * H]; let d = Infinity; for (const q of s) d = Math.min(d, dist(c, q)); if (d > far) { far = d; best = c; } } s.push(best); }
  for (let n = Math.round((even / 100) * 14); n > 0; n--) { const all = tiled(s, W, H, gap * 5); s = s.map(c => { const q = centroid(cell(c, all, gap * 2.5)); return [wrap(q[0], W), wrap(q[1], H)] as P2; }); }
  return s;
}
/** Delaunay triangles by adding one point at a time (Bowyer-Watson). */
export function triangulate(pts: P2[]): [number, number, number][] {
  const n = pts.length, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), D = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0, 1e-6) * 50;
  const all: P2[] = [...pts, [x0 - D, y0 - D], [x0 + D, y0 - D], [x0, y0 + D]];
  interface T { a: number; b: number; c: number; x: number; y: number; r: number }
  const make = (a: number, b: number, c: number): T => {
    const [ax, ay] = all[a], bx = all[b][0] - ax, by = all[b][1] - ay, cx = all[c][0] - ax, cy = all[c][1] - ay, d = 2 * (bx * cy - by * cx), b2 = bx * bx + by * by, c2 = cx * cx + cy * cy, x = (cy * b2 - by * c2) / d, y = (bx * c2 - cx * b2) / d;
    return { a, b, c, x: x + ax, y: y + ay, r: x * x + y * y };
  };
  // Sorted by x, a triangle whose circle lies wholly behind can never change again.
  const order = [...pts.keys()].sort((i, j) => xs[i] - xs[j]), done: T[] = []; let open: T[] = [make(n, n + 1, n + 2)];
  for (const i of order) {
    const [px, py] = all[i], edges = new Map<string, [number, number]>(), keep: T[] = [];
    for (const t of open) {
      const dx = px - t.x; if (dx > 0 && dx * dx > t.r) { done.push(t); continue; }
      if (dx * dx + (py - t.y) ** 2 >= t.r * (1 - 1e-12)) { keep.push(t); continue; }
      for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as P2[]) if (!edges.delete(`${v},${u}`)) edges.set(`${u},${v}`, [u, v]);
    }
    for (const [u, v] of edges.values()) keep.push(make(u, v, i)); open = keep;
  }
  return [...done, ...open].filter(t => t.a < n && t.b < n && t.c < n).map(t => [t.a, t.b, t.c]);
}

/** Cells of a pattern that touch a W x H sheet. With `wrap`, each cell appears once around X. */
function cells(kind: Pattern, W: number, H: number, wall: number, p: Params, wrap: boolean): P2[][] {
  if (kind === 'honeycomb') {
    let pitch = Math.max(num(p, 'cell', 8), 0.5) + wall; pitch = Math.max(pitch, Math.sqrt((W * H) / 1000));
    const cols = Math.max(3, Math.round(W / pitch)), px = wrap ? W / cols : pitch, R = pitch / Math.sqrt(3), py = 1.5 * R, k = px / pitch, out: P2[][] = [];
    const nx = wrap ? cols : Math.ceil(W / px / 2) + 1, ny = Math.ceil(H / py / 2) + 1;
    for (let j = -ny; j <= ny; j++) for (let i = wrap ? 0 : -nx; i < (wrap ? nx : nx + 1); i++) {
      const x = (wrap ? 0 : W / 2) + (i + (j & 1) / 2) * px, y = H / 2 + j * py;
      out.push(Array.from({ length: 6 }, (_, q) => { const a = Math.PI / 6 + (q * Math.PI) / 3; return [x + R * k * Math.cos(a), y + R * Math.sin(a)] as P2; }));
    }
    return out;
  }
  const n = Math.round(num(p, 'cells', 40)), gap = Math.sqrt((W * H) / n), m = gap * 6, key = [W, H, n, num(p, 'even', 60), num(p, 'seed', 1)].join(), all = tiled(keep(key, () => scatter(W, H, n, num(p, 'even', 60), num(p, 'seed', 1))), W, H, m), inX = (x: number) => (wrap ? x >= 0 && x < W : x > -gap * 3 && x < W + gap * 3), inY = (y: number) => y > -gap * 3 && y < H + gap * 3;
  return keep(`${kind},${wrap},${key}`, () => (kind === 'voronoi' ? all.filter(c => inX(c[0]) && inY(c[1])).map(c => cell(c, all, gap * 3)) : triangulate(all).map(t => t.map(i => all[i]) as P2[]).filter(t => { const c = centroid(t); return inX(c[0]) && inY(c[1]); })));
}

/** Shrink a cell by half a wall and round its corners. */
function opening(m: ManifoldToplevel, raw: P2[], region: CrossSection | null, wall: number, round: number, whole: boolean): P2[][] {
  if (Math.abs(area(raw)) < 1e-9) return [];
  let c = m.CrossSection.nonZero([area(raw) < 0 ? [...raw].reverse() : raw]);
  if (region) { const full = c.area(), k = c.intersect(region); c.delete(); c = k; if (c.isEmpty() || (whole && c.area() < full * 0.999)) { c.delete(); return []; } }
  const shrunk = c.offset(-wall / 2, 'Miter', 4); c.delete();
  if (shrunk.isEmpty()) { shrunk.delete(); return []; }
  const pts = shrunk.toPolygons() as unknown as P2[][], A = shrunk.area(), L = pts.reduce((s, q) => s + q.reduce((t, a, i) => { const b = q[(i + 1) % q.length]; return t + Math.hypot(a[0] - b[0], a[1] - b[1]); }, 0), 0), size = (2 * A) / L;
  let out = pts;
  // Slivers too thin to print are left solid.
  if (size < 0.15 * Math.min(1, wall)) out = [];
  else for (let r = size * 0.92 * (round / 100); r > size * 0.05; r /= 1.6) {
    const a = shrunk.offset(-r, 'Miter', 4), b = a.isEmpty() ? null : a.offset(r, 'Round', 2, 28); a.delete();
    if (b) { out = b.toPolygons() as unknown as P2[][]; b.delete(); break; }
  }
  shrunk.delete(); return out;
}
/** Add points along straight runs so they can follow a curve. */
const dense = (p: P2[], step: number): P2[] => p.flatMap((a, i) => { const b = p[(i + 1) % p.length], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); return Array.from({ length: k }, (_, j) => [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k] as P2); });
const ellipse = (a: number, b: number): P2[] => Array.from({ length: SEGS }, (_, i) => { const t = (i * 2 * Math.PI) / SEGS; return [a + a * Math.cos(t), b + b * Math.sin(t)] as P2; });

function flat(m: ManifoldToplevel, kind: Pattern, p: Params, s: Vec3): Manifold {
  const [W, H, T] = s, wall = num(p, 'wall', 2), rim = num(p, 'rim', 3), back = Math.min(num(p, 'floor', 0), T);
  const outline = m.CrossSection.nonZero([p.form === 'Round panel' ? ellipse(W / 2, H / 2) : [[0, 0], [W, 0], [W, H], [0, H]]]), region = outline.offset(-(rim - wall / 2), 'Miter', 4);
  const holes = region.isEmpty() ? [] : cells(kind, W, H, wall, p, false).flatMap(c => opening(m, c, region, wall, num(p, 'round', 60), p.edge === 'Whole cells only'));
  let net = outline; if (holes.length) { const h = m.CrossSection.nonZero(holes); net = outline.subtract(h); h.delete(); }
  const body = net.extrude(T); let out = body;
  if (back > 0.001 && holes.length) { const b = outline.extrude(back); out = body.add(b); b.delete(); body.delete(); }
  region.delete(); if (net !== outline) net.delete(); outline.delete(); return out;
}
function tube(m: ManifoldToplevel, kind: Pattern, p: Params, s: Vec3): Manifold {
  const R = (s[0] + s[1]) / 4, H = s[2], T = Math.min(num(p, 'thick', 2.5), R * 0.9), W = 2 * Math.PI * R, wall = num(p, 'wall', 2), rim = num(p, 'rim', 3), floor = Math.min(num(p, 'floor', 0), H);
  const outer = m.Manifold.cylinder(H, R, R, SEGS), inner = m.Manifold.cylinder(H + 2, R - T, R - T, SEGS).translate([0, 0, floor > 0.001 ? floor : -1]); let body = outer.subtract(inner); outer.delete(); inner.delete();
  const lo = Math.max(rim, floor) - wall / 2, hi = H - rim + wall / 2; if (hi - lo < 0.1) return body;
  const region = m.CrossSection.nonZero([[[-W, lo], [2 * W, lo], [2 * W, hi], [-W, hi]]]);
  const holes = cells(kind, W, H, wall, p, true).flatMap(c => opening(m, c, region, wall, num(p, 'round', 60), p.edge === 'Whole cells only')).map(h => dense(h, W / 90)); region.delete();
  if (holes.length) {
    // Cut each opening straight through towards the axis, stopping before the far side.
    const inR = (R - T) * 0.5, outR = R * 2.6, a = m.Manifold.extrude(holes, outR - inR), b = a.warp(v => { const t = v[0] / R, r = v[2] + inR, z = v[1]; v[0] = r * Math.cos(t); v[1] = r * Math.sin(t); v[2] = z; }), c = body.subtract(b); a.delete(); b.delete(); body.delete(); body = c;
  }
  return body;
}

type V3 = Vec3;
const unit = (v: number[]): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Two axes square to `c`; the three together are right-handed. */
const axes = (c: V3): [V3, V3] => { const u = unit(cross(Math.abs(c[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], c)); return [u, cross(c, u)]; };
/** A cell on the unit ball, flattened onto the plane that touches it at `c`. */
function ballCell(c: V3, u: V3, v: V3, sites: V3[]): P2[] {
  let poly: P2[] = [[-2.5, -2.5], [2.5, -2.5], [2.5, 2.5], [-2.5, 2.5]];
  for (const o of sites) { if (o === c) continue; const d: V3 = [o[0] - c[0], o[1] - c[1], o[2] - c[2]], k = -dot(d, c); if (k < 1.7) poly = clip(poly, dot(d, u), dot(d, v), k); }
  return poly;
}
const HEDRON = (() => { const t = (1 + Math.sqrt(5)) / 2; return { v: [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit), f: [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]] }; })();
/** Points whose cells are hexagons, plus the twelve pentagons every such ball needs. */
function hexSites(f: number): V3[] {
  const seen = new Map<string, V3>();
  for (const [a, b, c] of HEDRON.f) for (let i = 0; i <= f; i++) for (let j = 0; j <= f - i; j++) { const v = unit([0, 1, 2].map(k => HEDRON.v[a][k] * (f - i - j) + HEDRON.v[b][k] * i + HEDRON.v[c][k] * j)); seen.set(v.map(x => Math.round(x * 1e5)).join(), v); }
  return [...seen.values()];
}
function ballSites(n: number, even: number, seed: number): V3[] {
  const rnd = random(seed); let s: V3[] = [];
  for (let i = 0; i < n; i++) { let best: V3 = [0, 0, 1], far = 9; for (let k = 0; k < 6; k++) { const z = rnd() * 2 - 1, a = rnd() * 2 * Math.PI, q = Math.sqrt(1 - z * z), c: V3 = [q * Math.cos(a), q * Math.sin(a), z]; let d = -1; for (const o of s) d = Math.max(d, dot(c, o)); if (d < far) { far = d; best = c; } } s.push(best); }
  for (let k = 2 + Math.round((even / 100) * 12); k > 0; k--) s = s.map(c => { const [u, v] = axes(c), [x, y] = centroid(ballCell(c, u, v, s)); return unit([0, 1, 2].map(i => c[i] + x * u[i] + y * v[i])); });
  return s;
}
function ball(m: ManifoldToplevel, kind: Pattern, p: Params, s: Vec3): Manifold {
  const R = (s[0] + s[1] + s[2]) / 6, T = Math.min(num(p, 'thick', 2.5), R * 0.9), wall = num(p, 'wall', 2) / R, n = Math.max(12, Math.round(num(p, 'cells', 40)));
  const sites = kind === 'honeycomb' ? hexSites(Math.min(9, Math.max(1, Math.round(Math.sqrt(Math.max(1, (4 * Math.PI * R * R) / (0.866 * (num(p, 'cell', 8) + wall * R) ** 2) - 2) / 10))))) : keep(`ball,${kind},${n},${num(p, 'even', 60)},${num(p, 'seed', 1)}`, () => ballSites(kind === 'delaunay' ? Math.max(12, Math.round(n / 2 + 2)) : n, num(p, 'even', 60), num(p, 'seed', 1)));
  const flatCells: { c: V3; u: V3; v: V3; poly: P2[] }[] = [];
  if (kind === 'delaunay') {
    const hull = m.Manifold.hull(sites), g = hull.getMesh(), at = (i: number): V3 => [0, 1, 2].map(k => g.vertProperties[i * g.numProp + k]) as V3;
    for (let i = 0; i < g.triVerts.length; i += 3) { const q = [0, 1, 2].map(k => at(g.triVerts[i + k])), c = unit([0, 1, 2].map(k => q[0][k] + q[1][k] + q[2][k])), [u, v] = axes(c); flatCells.push({ c, u, v, poly: q.map(a => { const d = dot(a, c); return [dot(a, u) / d, dot(a, v) / d] as P2; }) }); }
    hull.delete();
  } else for (const c of sites) { const [u, v] = axes(c); flatCells.push({ c, u, v, poly: ballCell(c, u, v, sites) }); }
  const segs = 72, a = m.Manifold.sphere(R, segs), b = m.Manifold.sphere(R - T, segs), shell = a.subtract(b); a.delete(); b.delete();
  const k0 = ((R - T) / R) * 0.4, k1 = 2.2, cut: Manifold[] = [];
  for (const { c, u, v, poly } of flatCells) {
    const o = opening(m, poly, null, wall, num(p, 'round', 60), false); if (!o.length) continue;
    const e = m.Manifold.extrude(o.map(l => l.map(([x, y]) => [x * k0 * R, y * k0 * R] as P2)), (k1 - k0) * R, 0, 0, [k1 / k0, k1 / k0]);
    cut.push(e.transform([...u, 0, ...v, 0, ...c, 0, c[0] * k0 * R, c[1] * k0 * R, c[2] * k0 * R, 1] as never)); e.delete();
  }
  if (!cut.length) return shell;
  const all = m.Manifold.union(cut), out = shell.subtract(all); cut.forEach(x => x.delete()); all.delete(); shell.delete(); return out;
}

/** A solid block whose top is a crumpled sheet of Delaunay triangles. */
function facets(m: ManifoldToplevel, p: Params, s: Vec3): Manifold {
  const [W, H, T] = s, n = Math.round(num(p, 'cells', 40) / 2) + 2, rough = num(p, 'rough', 50) / 100, seed = num(p, 'seed', 1), gap = Math.sqrt((W * H) / n), pts = tiled(scatter(W, H, n, num(p, 'even', 60), seed), W, H, gap * 3), rnd = random(seed + 7919);
  const tris = triangulate(pts).map(t => (area(t.map(i => pts[i])) < 0 ? [t[0], t[2], t[1]] : t)), N = pts.length, v = new Float32Array(N * 6), t: number[] = [], edge = new Set<string>();
  pts.forEach(([x, y], i) => { v.set([x, y, T * (1 - rough * rnd() * 0.95)], i * 3); v.set([x, y, -1], (N + i) * 3); });
  for (const [a, b, c] of tris) { t.push(a, b, c, N + a, N + c, N + b); for (const [i, j] of [[a, b], [b, c], [c, a]]) if (!edge.delete(`${j},${i}`)) edge.add(`${i},${j}`); }
  for (const e of edge) { const [a, b] = e.split(',').map(Number); t.push(a, N + a, b, b, N + a, N + b); }
  const block = new m.Manifold(new m.Mesh({ numProp: 3, vertProperties: v, triVerts: new Uint32Array(t) }));
  const o = p.form === 'Low-poly round' ? m.CrossSection.nonZero([ellipse(W / 2, H / 2)]) : m.CrossSection.square([W, H]), pr = o.extrude(T * 2), out = block.intersect(pr); [block, o, pr].forEach(x => x.delete()); return out;
}

export function lattice(m: ManifoldToplevel, kind: Pattern, p: Params, s: Vec3): Manifold {
  const f = String(p.form); return f.startsWith('Low-poly') ? facets(m, p, s) : f === 'Tube' ? tube(m, kind, p, s) : f === 'Ball' ? ball(m, kind, p, s) : flat(m, kind, p, s);
}
