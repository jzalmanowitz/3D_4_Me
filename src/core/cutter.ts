import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Params, Vec3 } from './types';

/**
 * Cutters that round (fillet) or bevel (chamfer) an edge. The raw solid has the
 * edge itself at its origin: the part lies towards -x and -z, the cut faces
 * look along +x and +z, and a straight edge runs along y. For a rim the origin
 * is the middle of the rim, with the flat face looking up.
 */
export const FORMS = ['Straight edge', 'Round edge', 'Edge of a hole', 'Top of a box', 'Corner'], [STRAIGHT, ROUND, HOLE, TOP, CORNER] = FORMS;
/** How far cutters stick out of the part, so no thin skin is left. */
const OUT = 0.5;
type P2 = [number, number];
const num = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
export const isRim = (p: Params) => p.form === ROUND || p.form === HOLE;
/** Angle that gives a regular polygon a flat front side, like the Cylinder shape. */
export const flatPhase = (k: number) => -Math.PI / 2 + Math.PI / k;

/** The new surface seen from the end of the edge, from the top face round to the side. `most` limits how far it reaches along the top. */
function curve(kind: string, p: Params, most: number, angle: number): P2[] {
  const at = (deg: number, l: number): P2 => [l * Math.cos((deg * Math.PI) / 180), l * Math.sin((deg * Math.PI) / 180)], half = Math.tan((angle * Math.PI) / 360);
  if (kind === 'chamfer') { const a = Math.min(num(p, 'r', 2), most), b = (a * num(p, 'ratio', 100)) / 100; return [[-a, 0], at(180 + angle, b)]; }
  const r = Math.min(num(p, 'r', 3), most * half), c = at(180 + angle / 2, r / Math.sin((angle * Math.PI) / 360)), k = Math.max(1, Math.round(num(p, 'steps', 12)));
  return Array.from({ length: k + 1 }, (_, i) => { const q = at(90 - (i / k) * (180 - angle), r); return [c[0] + q[0], c[1] + q[1]] as P2; });
}
/** The cutter seen from the end: the curve, closed off outside the part. */
function outline(cut: P2[], angle: number): P2[] {
  const t = ((270 + angle) * Math.PI) / 180, nb: P2 = [Math.cos(t), Math.sin(t)], f = OUT / (1 + nb[1]), a = cut[0], b = cut[cut.length - 1];
  return [...cut, [b[0] + OUT * nb[0], b[1] + OUT * nb[1]], [f * nb[0], f * (1 + nb[1])], [a[0], a[1] + OUT]];
}
const ccw = (q: P2[]) => (q.reduce((s, [x, y], i) => { const [u, v] = q[(i + 1) % q.length]; return s + x * v - u * y; }, 0) < 0 ? [...q].reverse() : q);

function raw(m: ManifoldToplevel, kind: string, p: Params, length: number): Manifold {
  const angle = p.form === TOP || p.form === CORNER ? 90 : num(p, 'corner', 90);
  if (isRim(p)) {
    const k = Math.round(num(p, 'sides', 48)), R = num(p, 'dia', 20) / 2, sign = p.form === HOLE ? -1 : 1, most = sign > 0 ? R * 0.98 : Infinity, grow = 1 / Math.cos(Math.PI / k);
    return m.Manifold.revolve([ccw(outline(curve(kind, p, most, angle), angle).map(([x, z]) => [Math.max(0, R + sign * x) * grow, z] as P2))], k).rotate([0, 0, (flatPhase(k) * 180) / Math.PI]);
  }
  if (p.form === TOP) {
    const w = num(p, 'w', 20) / 2, d = num(p, 'd', 20) / 2, cut = curve(kind, p, Math.min(w, d) * 0.98, 90), low = cut[cut.length - 1][1];
    const core = m.Manifold.hull(cut.flatMap(([x, z]) => [-1, 1].flatMap(i => [-1, 1].map(j => [i * (w + x), j * (d + x), z] as Vec3))));
    return m.Manifold.cube([2 * (w + OUT), 2 * (d + OUT), OUT - low]).translate([-w - OUT, -d - OUT, low]).subtract(core);
  }
  if (p.form === CORNER) {
    const r = num(p, 'r', 3), block = m.Manifold.cube([r + OUT, r + OUT, r + OUT]).translate([-r, -r, -r]);
    return kind === 'chamfer' ? block.trimByPlane([1, 1, 1], (-2 * r) / Math.sqrt(3)) : block.subtract(m.Manifold.sphere(r, 4 * Math.max(2, Math.round(num(p, 'steps', 12)))).translate([-r, -r, -r]));
  }
  return m.Manifold.extrude([ccw(outline(curve(kind, p, Infinity, angle), angle))], length).translate([0, 0, -length / 2]).rotate([90, 0, 0]);
}
export const buildCutter = (kind: string) => (m: ManifoldToplevel, p: Params, s: Vec3) => raw(m, kind, p, s[1]);

const boxes = new Map<string, { size: Vec3; mid: Vec3 }>();
function measured(m: ManifoldToplevel, kind: string, p: Params, length: number) {
  const key = `${kind}|${JSON.stringify(p)}|${p.form === STRAIGHT ? length : ''}`; let b = boxes.get(key);
  if (!b) { const s = raw(m, kind, p, length), { min, max } = s.boundingBox(); s.delete(); b = { size: max.map((v, i) => v - min[i]) as Vec3, mid: max.map((v, i) => (v + min[i]) / 2) as Vec3 }; if (boxes.size > 60) boxes.clear(); boxes.set(key, b); }
  return b;
}
/** Settings decide the size. Only the length of a straight edge can be dragged. */
export const cutterSize = (kind: string) => (m: ManifoldToplevel, p: Params, s: Vec3, changed: string[] | null): Vec3 => measured(m, kind, p, changed?.includes('form') ? 20 : s[1]).size;
/** Where the edge is, measured from the middle of the shape. */
export const cutterAnchor = (kind: string) => (m: ManifoldToplevel, p: Params, s: Vec3): Vec3 => measured(m, kind, p, s[1]).mid.map(v => -v) as Vec3;
