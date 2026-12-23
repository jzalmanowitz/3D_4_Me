import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Params, Vec3 } from './types';

/**
 * Cutters that round (fillet) or bevel (chamfer) an edge. The raw solid has the
 * edge itself at its origin: the part lies towards -x and -z, the cut faces
 * look along +x and +z, and a straight edge runs along y. For a rim the origin
 * is the middle of the rim, with the flat face looking up.
 *
 * An inside fillet is the same solid, added instead of taken away: it lies in
 * the empty space of an inside corner as a cutter lies in the part.
 */
export const FORMS = ['Straight edge', 'Round edge', 'Edge of a hole', 'Top of a box', 'Corner'], [STRAIGHT, ROUND, HOLE, TOP, CORNER] = FORMS, FRAME = 'Around a box';
/** The same places, as they are called when filling an inside corner. */
const INSIDE: Record<string, string> = { [STRAIGHT]: STRAIGHT, [HOLE]: 'Around a post', [FRAME]: FRAME, [ROUND]: 'Floor of a round pocket', [TOP]: 'Floor of a box pocket', [CORNER]: CORNER };
export const INSIDE_FORMS = Object.values(INSIDE), insideName = (form: string) => INSIDE[form];
/** What a setting means, whichever name it goes by. */
export const formOf = (p: Params) => Object.keys(INSIDE).find(k => INSIDE[k] === p.form) ?? String(p.form);
/** How far cutters stick out of the part, so no thin skin is left. */
const poke = (kind: string) => (kind === 'cove' ? 0.05 : 0.5);
type P2 = [number, number];
const num = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
export const isRim = (p: Params) => [ROUND, HOLE].includes(formOf(p));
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
function outline(cut: P2[], angle: number, OUT: number): P2[] {
  const t = ((270 + angle) * Math.PI) / 180, nb: P2 = [Math.cos(t), Math.sin(t)], f = OUT / (1 + nb[1]), a = cut[0], b = cut[cut.length - 1];
  return [...cut, [b[0] + OUT * nb[0], b[1] + OUT * nb[1]], [f * nb[0], f * (1 + nb[1])], [a[0], a[1] + OUT]];
}
const ccw = (q: P2[]) => (q.reduce((s, [x, y], i) => { const [u, v] = q[(i + 1) % q.length]; return s + x * v - u * y; }, 0) < 0 ? [...q].reverse() : q);

function raw(m: ManifoldToplevel, shape: string, p: Params, length: number): Manifold {
  const OUT = poke(shape), form = formOf(p), kind = shape === 'cove' ? (p.style === 'Slanted' ? 'chamfer' : 'fillet') : shape, angle = form === TOP || form === CORNER || form === FRAME ? 90 : num(p, 'corner', 90);
  if (isRim(p)) {
    const k = Math.round(num(p, 'sides', 48)), R = num(p, 'dia', 20) / 2, sign = form === HOLE ? -1 : 1, most = sign > 0 ? R * 0.98 : Infinity, grow = 1 / Math.cos(Math.PI / k);
    return m.Manifold.revolve([ccw(outline(curve(kind, p, most, angle), angle, OUT).map(([x, z]) => [Math.max(0, R + sign * x) * grow, z] as P2))], k).rotate([0, 0, (flatPhase(k) * 180) / Math.PI]);
  }
  if (form === FRAME) { // Four sides, and a quarter turn at each corner
    const w = num(p, 'w', 20), d = num(p, 'd', 20), side = ccw(outline(curve(kind, p, Infinity, 90), 90, OUT).map(([x, z]) => [-x, z] as P2)), turns = 4 * Math.max(2, Math.round(num(p, 'steps', 12)));
    return m.Manifold.union([0, 1, 2, 3].flatMap(i => { const [along, away] = i % 2 ? [d, w] : [w, d]; return [m.Manifold.extrude([side], along).translate([0, 0, -along / 2]).rotate([90, 0, 0]).translate([away / 2, 0, 0]), m.Manifold.revolve([side], turns, 90).translate([away / 2, along / 2, 0])].map(x => x.rotate([0, 0, 90 * i + 90])); }));
  }
  if (form === TOP) {
    const w = num(p, 'w', 20) / 2, d = num(p, 'd', 20) / 2, cut = curve(kind, p, Math.min(w, d) * 0.98, 90), low = cut[cut.length - 1][1];
    const core = m.Manifold.hull(cut.flatMap(([x, z]) => [-1, 1].flatMap(i => [-1, 1].map(j => [i * (w + x), j * (d + x), z] as Vec3))));
    return m.Manifold.cube([2 * (w + OUT), 2 * (d + OUT), OUT - low]).translate([-w - OUT, -d - OUT, low]).subtract(core);
  }
  if (form === CORNER) {
    const r = num(p, 'r', 3), block = m.Manifold.cube([r + OUT, r + OUT, r + OUT]).translate([-r, -r, -r]);
    return kind === 'chamfer' ? block.trimByPlane([1, 1, 1], (-2 * r) / Math.sqrt(3)) : block.subtract(m.Manifold.sphere(r, 4 * Math.max(2, Math.round(num(p, 'steps', 12)))).translate([-r, -r, -r]));
  }
  return m.Manifold.extrude([ccw(outline(curve(kind, p, Infinity, angle), angle, OUT))], length).translate([0, 0, -length / 2]).rotate([90, 0, 0]);
}
export const buildCutter = (kind: string) => (m: ManifoldToplevel, p: Params, s: Vec3) => raw(m, kind, p, s[1]);

const boxes = new Map<string, { size: Vec3; mid: Vec3 }>();
function measured(m: ManifoldToplevel, kind: string, p: Params, length: number) {
  const key = `${kind}|${JSON.stringify(p)}|${formOf(p) === STRAIGHT ? length : ''}`; let b = boxes.get(key);
  if (!b) { const s = raw(m, kind, p, length), { min, max } = s.boundingBox(); s.delete(); b = { size: max.map((v, i) => v - min[i]) as Vec3, mid: max.map((v, i) => (v + min[i]) / 2) as Vec3 }; if (boxes.size > 60) boxes.clear(); boxes.set(key, b); }
  return b;
}
/** Settings decide the size. Only the length of a straight edge can be dragged. */
export const cutterSize = (kind: string) => (m: ManifoldToplevel, p: Params, s: Vec3, changed: string[] | null): Vec3 => measured(m, kind, p, changed?.includes('form') ? 20 : s[1]).size;
/** Where the edge is, measured from the middle of the shape. */
export const cutterAnchor = (kind: string) => (m: ManifoldToplevel, p: Params, s: Vec3): Vec3 => measured(m, kind, p, s[1]).mid.map(v => -v) as Vec3;
