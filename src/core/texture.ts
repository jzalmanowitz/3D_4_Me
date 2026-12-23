import type { ManifoldToplevel, Manifold, Mesh } from 'manifold-3d';
import type { Texture, Vec3 } from './types';

/** Height pictures by id: one byte per pixel, light is high. Append-only while a design is open. */
export interface HeightImage { w: number; h: number; px: Uint8Array }
export const imageStore = new Map<string, HeightImage>();
/** Stop cutting once there are this many triangles: bumps get softer rather than the page getting slow. */
const ENOUGH_TRIS = 90_000;

const fr = (x: number) => x - Math.floor(x), mod = (a: number, n: number) => ((a % n) + n) % n, sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
/** Smooth noise that repeats every `p` cells across, so it joins up around a cylinder. */
function noise(x: number, y: number, p: number) { const i = Math.floor(x), j = Math.floor(y), a = sm(0, 1, x - i), b = sm(0, 1, y - j), g = (di: number, dj: number) => hash(mod(i + di, p), j + dj); return (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b; }

/** Heights from 0 to 1. u and v count pattern cells; every pattern repeats after one cell across (noise after p). */
const PATTERNS: Record<string, (u: number, v: number, p: number) => number> = {
  Ridges: u => 0.5 - 0.5 * Math.cos(2 * Math.PI * u),
  Rings: (_, v) => 0.5 - 0.5 * Math.cos(2 * Math.PI * v),
  Knurl: (u, v) => 1 - Math.max(Math.abs(2 * fr(u + v) - 1), Math.abs(2 * fr(u - v) - 1)),
  Dots: (u, v) => { const d = Math.hypot(fr(u) - 0.5, fr(v) - 0.5) / 0.4; return d < 1 ? Math.sqrt(1 - d * d) : 0; },
  Waves: (u, v) => 0.5 + 0.5 * Math.sin(2 * Math.PI * (v + 0.18 * Math.sin(2 * Math.PI * u))),
  Bricks: (u, v) => { const r = Math.floor(v * 2), x = fr(u + (mod(r, 2) ? 0.5 : 0)), y = fr(v * 2); return sm(0.02, 0.11, Math.min(x, 1 - x)) * sm(0.04, 0.22, Math.min(y, 1 - y)); },
  Honeycomb: (u, v) => { const s = Math.sqrt(3), d = (x: number, y: number) => { const a = Math.abs(x), b = Math.abs(y); return Math.max(a, a * 0.5 + b * (s / 2)); }, c = (x: number, y: number) => d(fr(x) - 0.5, (fr(y / s) - 0.5) * s); return sm(0.3, 0.42, Math.min(c(u, v), c(u + 0.5, v + s / 2))); },
  Weave: (u, v) => { const a = fr(u) * 2, b = fr(v) * 2, over = (Math.floor(a) + Math.floor(b)) % 2 === 0, x = fr(a), y = fr(b); return (over ? Math.sin(Math.PI * x) * (0.35 + 0.65 * Math.sin(Math.PI * y)) : Math.sin(Math.PI * y) * (0.35 + 0.65 * Math.sin(Math.PI * x))) ** 0.6; },
  Wood: (u, v, p) => { const w = noise(u, v * 0.35, p) * 2.2 + noise(u * 2, v * 0.8, p * 2) * 0.5; return 0.75 * (0.5 + 0.5 * Math.sin(2 * Math.PI * (u * 2 + w))) + 0.25 * noise(u * 8, v, p * 8); },
  Stone: (u, v, p) => 0.55 * noise(u * 2, v * 2, p * 2) + 0.3 * noise(u * 4, v * 4 + 9, p * 4) + 0.15 * noise(u * 8, v * 8 + 5, p * 8),
};
export const PATTERN_NAMES = [...Object.keys(PATTERNS), 'Picture'], PLACES = ['Sides and top', 'Sides', 'Top', 'All over'];
export const DEFAULT_TEXTURE: Texture = { pattern: 'Knurl', depth: 0.8, scale: 4, on: 'Sides and top', carve: false };

function sample(im: HeightImage, u: number, v: number, once: boolean) {
  const x = u * im.w - 0.5, y = (1 - v) * im.h - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, fix = (k: number, n: number) => (once ? Math.min(n - 1, Math.max(0, k)) : mod(k, n)), g = (p: number, q: number) => im.px[fix(q, im.h) * im.w + fix(p, im.w)] / 255;
  return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
}
const ROUND = new Set(['cylinder', 'cone', 'tube', 'sphere', 'dome', 'paraboloid', 'torus', 'twist', 'polygon', 'gear']);

/**
 * Cut triangles in half across their longest edge until every edge is short.
 * Neighbours always share the cut, so no gaps open, and long slivers turn into
 * well-shaped triangles instead of thousands of thinner slivers.
 */
function split(g: Mesh, edge: number, wanted: (nz: number) => boolean): { P: number[]; tri: Uint32Array; runIndex: Uint32Array; runOriginalID: Uint32Array } {
  const to = new Uint32Array(g.numVert).map((_, i) => i); g.mergeFromVert?.forEach((a, i) => { to[a] = g.mergeToVert[i]; }); const P: number[] = [], id = new Int32Array(g.numVert).fill(-1);
  const vert = (i: number) => { while (to[i] !== i) i = to[i]; if (id[i] < 0) { id[i] = P.length / 3; for (let k = 0; k < 3; k++) P.push(g.vertProperties[i * g.numProp + k]); } return id[i]; };
  let T: number[] = Array.from(g.triVerts, vert), R: number[] = new Array(T.length / 3).fill(0); for (let r = 0; r + 1 < g.runIndex.length; r++) R.fill(r, g.runIndex[r] / 3, g.runIndex[r + 1] / 3);
  const S = 2 ** 26, key = (a: number, b: number) => (a < b ? a * S + b : b * S + a), len = (a: number, b: number) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2, max = edge * edge;
  const faces = (a: number, b: number, c: number) => { const u = [0, 1, 2].map(k => P[b * 3 + k] - P[a * 3 + k]), w = [0, 1, 2].map(k => P[c * 3 + k] - P[a * 3 + k]), x = u[1] * w[2] - u[2] * w[1], y = u[2] * w[0] - u[0] * w[2], z = u[0] * w[1] - u[1] * w[0]; return wanted(z / (Math.hypot(x, y, z) || 1)); };
  let W: boolean[] = R.map((_, i) => faces(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]));
  for (let pass = 0; pass < 40 && T.length / 3 < ENOUGH_TRIS; pass++) {
    const mid = new Map<number, number>(), nt = T.length / 3, L = new Uint8Array(nt);
    for (let i = 0; i < nt; i++) {
      let best = -1, bk = 0; for (let j = 0; j < 3; j++) { const a = T[i * 3 + j], b = T[i * 3 + ((j + 1) % 3)], d = len(a, b), k = key(a, b); if (d > best || (d === best && k > bk)) { best = d; bk = k; L[i] = j; } } if (best > max && W[i]) mid.set(bk, -1);
    }
    if (!mid.size) break;
    for (let more = true; more; ) { more = false; for (let i = 0; i < nt; i++) { const a = T[i * 3], b = T[i * 3 + 1], c = T[i * 3 + 2]; if (mid.has(key(a, b)) || mid.has(key(b, c)) || mid.has(key(c, a))) { const l = L[i], k = key(T[i * 3 + l], T[i * 3 + ((l + 1) % 3)]); if (!mid.has(k)) { mid.set(k, -1); more = true; } } } }
    for (const k of mid.keys()) { const a = Math.floor(k / S), b = k % S; mid.set(k, P.length / 3); for (let j = 0; j < 3; j++) P.push((P[a * 3 + j] + P[b * 3 + j]) / 2); }
    const T2: number[] = [], R2: number[] = [], W2: boolean[] = [];
    for (let i = 0; i < nt; i++) {
      const l = L[i], a = T[i * 3 + l], b = T[i * 3 + ((l + 1) % 3)], c = T[i * 3 + ((l + 2) % 3)], m = mid.get(key(a, b)), r = R[i], had = R2.length; if (m === undefined) { T2.push(a, b, c); R2.push(r); W2.push(W[i]); continue; }
      const n = mid.get(key(c, a)), q = mid.get(key(b, c)); if (n === undefined) { T2.push(a, m, c); R2.push(r); } else { T2.push(a, m, n, m, c, n); R2.push(r, r); } if (q === undefined) { T2.push(m, b, c); R2.push(r); } else { T2.push(m, b, q, m, q, c); R2.push(r, r); }
      for (let k = had; k < R2.length; k++) W2.push(W[i]);
    }
    T = T2; R = R2; W = W2;
  }
  const runs = g.runOriginalID.length, at = new Uint32Array(runs + 1); for (const r of R) at[r + 1] += 3; for (let r = 0; r < runs; r++) at[r + 1] += at[r];
  const next = at.slice(), tri = new Uint32Array(T.length); R.forEach((r, i) => { tri[next[r]++] = T[i * 3]; tri[next[r]++] = T[i * 3 + 1]; tri[next[r]++] = T[i * 3 + 2]; }); return { P, tri, runIndex: at, runOriginalID: g.runOriginalID };
}

/**
 * Bumps as real geometry: split the surface into small triangles, then move
 * each corner along its normal. Corners on sharp edges stay put, so edges keep
 * their line and the solid stays watertight. The caller owns both solids.
 */
export function applyTexture(M: ManifoldToplevel, base: Manifold, t: Texture, size: Vec3, kind: string): Manifold {
  const im = t.pattern === 'Picture' ? imageStore.get(t.image ?? '') : undefined, f = PATTERNS[t.pattern]; if (!im && !f) return base.translate([0, 0, 0]);
  const cell = Math.max(t.scale, 0.2), want = im ? (t.fit ? Math.max(...size) : cell) / Math.min(160, Math.max(im.w, im.h)) : cell / 7, edge = Math.max(want, Math.sqrt(base.surfaceArea() / (0.25 * ENOUGH_TRIS)));
  const depth = Math.min(t.depth, Math.min(...size) * 0.4) * (t.carve ? -1 : 1), skip = t.on === 'All over' ? 2 : 0.8, g = split(base.getMesh(), edge, (nz: number) => (t.on === 'Top' ? nz > 0.55 : nz > -skip && (t.on !== 'Sides' || nz < skip))), { P, tri } = g, nv = P.length / 3;
  const N = new Float64Array(nv * 3), F = new Float64Array(tri.length), low = new Float64Array(nv).fill(1);
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i] * 3, b = tri[i + 1] * 3, c = tri[i + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2], x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z);
    if (l < edge * edge * 1e-5) continue; F[i] = x / l; F[i + 1] = y / l; F[i + 2] = z / l; for (const q of [a, b, c]) { N[q] += x; N[q + 1] += y; N[q + 2] += z; }
  }
  for (let i = 0; i < nv; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 3 + k] /= l; }
  for (let i = 0; i < tri.length; i += 3) if (F[i] || F[i + 1] || F[i + 2]) for (let j = 0; j < 3; j++) { const q = tri[i + j]; low[q] = Math.min(low[q], F[i] * N[q * 3] + F[i + 1] * N[q * 3 + 1] + F[i + 2] * N[q * 3 + 2]); }

  const [sx, sy, sz] = size, wrap = ROUND.has(kind), around = Math.max(3, Math.round((Math.PI * (sx + sy)) / 2 / cell)), sharp = Math.cos((20 * Math.PI) / 180), once = !!(im && t.fit);
  const height = (u: number, v: number, p: number) => { const h = im ? sample(im, u, im && !once ? v * (im.w / im.h) : v, once) : f(u, v, p); return t.invert ? 1 - h : h; };
  const flat = (a: number, b: number, sa: number, sb: number) => (once ? height(a / sa + 0.5, b / sb + 0.5, 1) : height(a / cell, b / cell, 4096));
  for (let i = 0; i < nv; i++) {
    if (low[i] < sharp) continue; const [x, y, z] = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], [nx, ny, nz] = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], top = sm(0.6, 0.8, nz), under = sm(0.6, 0.8, -nz), on = t.on === 'All over' ? 1 : t.on === 'Top' ? top : t.on === 'Sides' ? 1 - top - under : 1 - under;
    if (on < 1e-3) continue; let h = 0;
    if (wrap) {
      const cap = top + under; if (cap < 1) { const q = Math.atan2(y / sy, x / sx) / (2 * Math.PI); h += (1 - cap) * (once ? height(fr(q + 0.75), z / sz + 0.5, 1) : height((q + 1) * around, z / cell, around)); } if (cap > 0) h += cap * flat(nz < 0 ? -x : x, y, sx, sy);
    } else {
      const wx = nx ** 8, wy = ny ** 8, wz = nz ** 8, s = wx + wy + wz; if (wx / s > 0.01) h += (wx / s) * flat(nx < 0 ? -y : y, z, sy, sz); if (wy / s > 0.01) h += (wy / s) * flat(ny > 0 ? -x : x, z, sx, sz); if (wz / s > 0.01) h += (wz / s) * flat(nz < 0 ? -x : x, y, sx, sy);
    }
    for (let k = 0; k < 3; k++) P[i * 3 + k] += N[i * 3 + k] * h * depth * on;
  }
  // Runs carry the original surface ids, so multicolour groups keep their colours.
  const bumpy = new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: new Float32Array(P), triVerts: tri, runIndex: g.runIndex, runOriginalID: g.runOriginalID })), lean = bumpy.simplify(Math.min(0.01, Math.abs(depth) * 0.02)); bumpy.delete(); return lean;
}
