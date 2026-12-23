import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { P2 } from './lattice';
import type { Params, Vec3 } from './types';

/**
 * Screw threads at true size. NPT: 60 degree flanks, flat crests, 1:16 taper
 * (ASME B1.20.1). BSPT and BSPP: 55 degree flanks, round crests; BSPT tapers 1:16
 * (ISO 7-1), BSPP is straight (ISO 228-1). Metric: 60 degrees, coarse pitch (ISO 68-1).
 */
export const STANDARDS = ['NPT (US, tapered)', 'BSPT (British, tapered)', 'BSPP / G (British, straight)', 'Metric (straight)'];
export const PIPE_SIZES = ['1/16', '1/8', '1/4', '3/8', '1/2', '3/4', '1', '1 1/4', '1 1/2', '2'];
/** Inches: pipe outside diameter, threads per inch, hand-tight length L1, effective length L2. */
const NPT = [[0.3125, 27, 0.16, 0.2611], [0.405, 27, 0.1615, 0.2639], [0.54, 18, 0.2278, 0.4018], [0.675, 18, 0.24, 0.4078], [0.84, 14, 0.32, 0.5337], [1.05, 14, 0.339, 0.5457], [1.315, 11.5, 0.4, 0.6828], [1.66, 11.5, 0.42, 0.7068], [1.9, 11.5, 0.42, 0.7235], [2.375, 11.5, 0.436, 0.7565]];
/** Major diameter in mm, threads per inch, gauge length in mm. */
const BSP = [[7.723, 28, 4], [9.728, 28, 4], [13.157, 19, 6], [16.662, 19, 6.4], [20.955, 14, 8.2], [26.441, 14, 9.5], [33.249, 11, 10.4], [41.91, 11, 12.7], [47.803, 11, 12.7], [59.614, 11, 15.9]];
const METRIC: Record<string, number> = { M4: 0.7, M5: 0.8, M6: 1, M8: 1.25, M10: 1.5, M12: 1.75, M16: 2, M20: 2.5, M24: 3, M30: 3.5, M36: 4 };
export const METRIC_SIZES = Object.keys(METRIC);
const num = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);

export interface Spec {
  pitch: number;
  /** Pitch diameter at the small end of a male thread, and at the mouth of a female one. */
  tip: number; mouth: number;
  /** Growth in diameter per mm of length. */
  taper: number;
  /** Height of the crest above, and the root below, the pitch line. */
  crest: number; root: number;
  length: number; round: boolean;
}
export function spec(p: Params): Spec {
  const std = STANDARDS.indexOf(String(p.std)), i = Math.max(0, PIPE_SIZES.indexOf(String(p.pipe)));
  if (std === 3) { const size = String(p.metric) in METRIC ? String(p.metric) : 'M10', d = +size.slice(1), P = METRIC[size], e = d - 0.649519 * P; return { pitch: P, tip: e, mouth: e, taper: 0, crest: 0.32476 * P, root: 0.216506 * P, length: Math.round(d * 1.5), round: false }; }
  if (std === 1 || std === 2) { const [D, tpi, gauge] = BSP[i], P = 25.4 / tpi, h = 0.640327 * P, taper = std === 1 ? 1 / 16 : 0; return { pitch: P, tip: D - h - gauge * taper, mouth: D - h, taper, crest: h / 2, root: h / 2, length: gauge + 2.75 * P, round: true }; }
  const [D, tpi, L1, L2] = NPT[i], P = 1 / tpi, E0 = D - (0.05 * D + 1.1) * P;
  return { pitch: P * 25.4, tip: E0 * 25.4, mouth: (E0 + L1 / 16) * 25.4, taper: 1 / 16, crest: 0.4 * P * 25.4, root: 0.4 * P * 25.4, length: L2 * 25.4, round: false };
}
/** Half a tooth, from the middle of the crest to the middle of the root: [along, out] in mm. */
function tooth(s: Spec): P2[] {
  const P = s.pitch;
  if (!s.round) { const t = Math.tan(Math.PI / 6); return [[P / 4 - s.crest * t, s.crest], [P / 4 + s.root * t, -s.root]]; }
  const r = 0.137329 * P, a = (62.5 * Math.PI) / 180, K = 4, arc = Array.from({ length: K + 1 }, (_, i) => { const t = (a * i) / K; return [r * Math.sin(t), s.crest - r + r * Math.cos(t)] as P2; });
  return [...arc, ...arc.map(([x, y]) => [P / 2 - x, -y] as P2).reverse()];
}
/** A right-handed threaded rod from z = a to z = b. `at(z)` is the pitch radius there. */
function rod(m: ManifoldToplevel, s: Spec, at: (z: number) => number, a: number, b: number): Manifold {
  const half = tooth(s), P = s.pitch, right = half[0][0] < 1e-9 ? half.slice(1) : half, down = half.map(([x, y]) => [x, y] as P2), up = right.map(([x, y]) => [P - x, y] as P2).reverse();
  if (Math.abs(down.at(-1)![0] - up[0][0]) < 1e-9) up.shift();
  const row = [...down, ...up], K = row.length, turns = Math.ceil((b - a) / P) + 4, J = K * turns, N = at(0) > 12 ? 128 : 96, v: number[] = [], z0 = a - 2 * P;
  // Rows climb one pitch per turn, so column N of row j is column 0 of row j + K.
  const put = (i: number, j: number) => { const z = z0 + (Math.floor(j / K) + i / N) * P + row[j % K][0], r = Math.max(0.05, at(z) + row[j % K][1]), t = (i * 2 * Math.PI) / N; v.push(r * Math.cos(t), r * Math.sin(t), z); };
  for (let j = 0; j < J; j++) for (let i = 0; i < N; i++) put(i, j); for (let j = J; j < J + K; j++) put(0, j);
  const id = (i: number, j: number): number => (i === N ? id(0, j + K) : j >= J ? J * N + j - J : j * N + i), t: number[] = [];
  for (let j = 0; j < J - 1; j++) for (let i = 0; i < N; i++) { const A = id(i, j), B = id(i + 1, j), C = id(i + 1, j + 1), D = id(i, j + 1); t.push(A, B, C, A, C, D); }
  const lo = v.length / 3; v.push(0, 0, z0 - P, 0, 0, z0 + (turns + 3) * P); 
  // Each end is a one-turn ramp plus a step; close both with a fan to the axis.
  for (let i = 0; i < N; i++) t.push(id(i + 1, 0), id(i, 0), lo, id(i, J - 1), id(i + 1, J - 1), lo + 1); for (let j = 0; j < K; j++) t.push(id(0, j), id(0, j + 1), lo, id(0, J + j), id(0, J - 1 + j), lo + 1);
  const raw = new m.Manifold(new m.Mesh({ numProp: 3, vertProperties: new Float32Array(v), triVerts: new Uint32Array(t) })), c = raw.trimByPlane([0, 0, 1], a), d = c.trimByPlane([0, 0, -1], -b); raw.delete(); c.delete(); return d;
}
const hex = (flats: number): P2[] => Array.from({ length: 6 }, (_, i) => { const a = ((i + 0.0) * Math.PI) / 3; return [(flats / Math.sqrt(3)) * Math.cos(a), (flats / Math.sqrt(3)) * Math.sin(a)] as P2; });
const RIM = 1;

/** Shortest useful height for these settings. */
export const threadHeight = (p: Params, female: boolean, z: number | null) => { const s = spec(p), extra = female ? (String(p.form) === CUTTER ? RIM : 0) : num(p, 'grip', 6); return Math.max(extra + 2 * s.pitch, z ?? extra + s.length); };
/** Overall size without building the shape, or null when it has to be measured. */
export function threadBox(p: Params, isFemale: boolean, z: number): Vec3 | null {
  const s = spec(p), g = num(p, 'gap', 0.1) / 2, base = num(p, 'grip', 6), hexagon = (f: number): Vec3 => [(2 * f) / Math.sqrt(3), f, z];
  if (isFemale) { const big = s.mouth / 2 + g + s.crest; return String(p.form) === CUTTER ? [2 * big + 0.3, 2 * big + 0.3, z] : hexagon(2 * (big + num(p, 'wall', 4))); }
  return base > 0.001 ? hexagon(s.tip + (z - base) * s.taper - 2 * g + 2 * s.crest + 6) : null;
}
export const FEMALE = 'Fitting', CUTTER = 'Hole cutter';

export function male(m: ManifoldToplevel, p: Params, size: Vec3): Manifold {
  const s = spec(p), g = num(p, 'gap', 0.1) / 2, H = threadHeight(p, false, size[2]), base = num(p, 'grip', 6), at = (z: number) => (s.tip + (H - z) * s.taper) / 2 - g, r = (z: number) => at(z) + s.crest, core = (z: number) => at(z) - s.root;
  const c = Math.min(s.crest + s.root, (H - base) / 3), foot = base > 0.001 ? r(base) + 1 : core(0), prof: P2[] = [[0, 0], [foot, 0], ...(base > 0.001 ? [[r(base) + 1, base]] as P2[] : [[core(0) + c, c]] as P2[]), [core(H) + c + 0.01, H - c], [core(H), H], [0, H]];
  // The ends are cut back to the root so the thread starts cleanly.
  const screw = rod(m, s, at, base > 0.001 ? base - 0.01 : 0, H), env = m.Manifold.revolve([prof], 128); let out = screw.intersect(env); screw.delete(); env.delete();
  if (base > 0.001) { const h = m.Manifold.extrude([hex(2 * r(base) + 6)], base), o = out.add(h); out.delete(); h.delete(); out = o; }
  const bore = Math.min(num(p, 'bore', 0) / 2, core(H) - 0.8); if (bore > 0.1) { const b = m.Manifold.cylinder(H + 2, bore, bore, 64).translate([0, 0, -1]), o = out.subtract(b); out.delete(); b.delete(); out = o; }
  return out;
}
export function female(m: ManifoldToplevel, p: Params, size: Vec3): Manifold {
  const s = spec(p), g = num(p, 'gap', 0.1) / 2, cutter = String(p.form) === CUTTER, H = threadHeight(p, true, size[2]), top = cutter ? H - RIM : H, at = (z: number) => (s.mouth - (top - z) * s.taper) / 2 + g, big = (z: number) => at(z) + s.crest, c = Math.min(s.crest + s.root, H / 4);
  const wide = big(top) + 0.15, cone = (z0: number, z1: number, r0: number, r1: number) => m.Manifold.cylinder(z1 - z0, r0, r1, 128).translate([0, 0, z0]);
  if (cutter) { const a = rod(m, s, at, 0, top), b = cone(top - c, top, wide - c, wide), d = cone(top - 0.001, H, wide, wide), out = m.Manifold.union([a, b, d]); [a, b, d].forEach(x => x.delete()); return out; }
  const body = m.Manifold.extrude([hex(2 * (big(top) + num(p, 'wall', 4)))], H), low = big(0) + 0.15, a = rod(m, s, at, -1, H + 1), b = cone(H - c, H + 0.5, wide - c, wide + 0.5), d = cone(-0.5, c, low + 0.5, low - c), cut = m.Manifold.union([a, b, d]), out = body.subtract(cut); [body, a, b, d, cut].forEach(x => x.delete()); return out;
}
