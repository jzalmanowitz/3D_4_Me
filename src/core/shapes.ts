import type { ManifoldToplevel, Manifold, CrossSection } from 'manifold-3d';
import type { Params, Vec3 } from './types';
import { buildCutter, CORNER, cutterAnchor, cutterSize, formOf, FORMS, FRAME, INSIDE_FORMS, isRim, STRAIGHT, TOP } from './cutter';
import { textContours, FONT_NAMES } from './fonts';
import { lattice, type Pattern } from './lattice';
import { mobius, mobiusBand } from './mobius';
import { CURVES, frenchCurve, mushroom, MUSHROOM_PARTS } from './organic';
import { CUTTER, FEMALE, female, male, METRIC_SIZES, PIPE_SIZES, STANDARDS, threadBox, threadHeight } from './thread';

export interface ParamDef {
  key: string; label: string; type: 'int' | 'number' | 'text' | 'select' | 'bool';
  min?: number; max?: number; step?: number; options?: string[]; def: number | string | boolean;
  /** Hide the setting when it would do nothing. */
  when?(p: Params): boolean;
}
export interface ShapeDef {
  kind: string; label: string; color: string; size: Vec3; params: ParamDef[];
  /** Heading in the shape list. */
  family?: string; hint?: string;
  /** The size this shape should have. `changed` lists edited settings, or is null when it is being resized. */
  natural?(m: ManifoldToplevel, p: Params, size: Vec3, changed: string[] | null): Vec3;
  /** True when these settings make a cutter, which starts out as a hole. */
  cuts?(p: Params): boolean;
  /** The point that stays put when settings change, measured from the middle of the shape. */
  anchor?(m: ManifoldToplevel, p: Params, size: Vec3): Vec3;
  /** Returns any solid; the engine then fits it exactly to `size`. */
  build(m: ManifoldToplevel, p: Params, s: Vec3): Manifold;
}
type P2 = [number, number];
const n = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const int = (key: string, label: string, def: number, min: number, max: number): ParamDef => ({ key, label, type: 'int', min, max, step: 1, def });
const num = (key: string, label: string, def: number, min: number, max: number, step = 0.5): ParamDef => ({ key, label, type: 'number', min, max, step, def });

const ring = (r: number, sides: number, phase = 0): P2[] =>
  Array.from({ length: sides }, (_, i) => { const a = phase + (i * 2 * Math.PI) / sides; return [r * Math.cos(a), r * Math.sin(a)] as P2; });
/** Phase that gives a polygon a flat front edge. */
const flat = (sides: number) => -Math.PI / 2 + Math.PI / sides;

/** Quarter-circle steps used by rounded edges. */
function roundedBox(m: ManifoldToplevel, s: Vec3, r: number, steps: number, edges: string): Manifold {
  const seg = steps * 4;
  if (edges === 'Upright only') {
    r = Math.min(r, s[0] / 2 - 1e-3, s[1] / 2 - 1e-3);
    const c = m.CrossSection.circle(r, seg);
    const pts = [-1, 1].flatMap(x => [-1, 1].map(y => c.translate([x * (s[0] / 2 - r), y * (s[1] / 2 - r)])));
    return m.CrossSection.hull(pts).extrude(s[2]);
  }
  r = Math.min(r, s[0] / 2 - 1e-3, s[1] / 2 - 1e-3, s[2] / 2 - 1e-3);
  const ball = m.Manifold.sphere(r, seg);
  const all: Manifold[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1])
    all.push(ball.translate([x * (s[0] / 2 - r), y * (s[1] / 2 - r), z * (s[2] / 2 - r)]));
  return m.Manifold.hull(all);
}
/** Lathe a (radius, height) outline around Z. */
const lathe = (m: ManifoldToplevel, pts: P2[], sides: number) => m.Manifold.revolve([pts], sides);

function gear(p: Params, s: Vec3): P2[] {
  const teeth = n(p, 'teeth', 12), R = s[0] / 2, r = R * (1 - clamp(n(p, 'depth', 18), 2, 60) / 100);
  const out: P2[] = [], step = (2 * Math.PI) / teeth;
  for (let i = 0; i < teeth; i++)
    for (const [f, rad] of [[-0.29, r], [-0.14, R], [0.14, R], [0.29, r]] as P2[]) {
      const a = (i + f) * step; out.push([rad * Math.cos(a), rad * Math.sin(a)]);
    }
  return out;
}
function heart(): P2[] {
  return Array.from({ length: 72 }, (_, i) => {
    const t = (i / 72) * 2 * Math.PI;
    return [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)] as P2;
  }).reverse();
}

const pick = (key: string, label: string, options: string[], def = options[0]): ParamDef => ({ key, label, type: 'select', options, def });
const when = (d: ParamDef, f: (p: Params) => boolean): ParamDef => ({ ...d, when: f });
const measure = (s: Manifold): Vec3 => { const b = s.boundingBox(); s.delete(); return [0, 1, 2].map(i => b.max[i] - b.min[i]) as Vec3; };

function net(kind: Pattern, label: string, color: string): ShapeDef {
  const low = (p: Params) => String(p.form).startsWith('Low-poly'), curved = (p: Params) => p.form === 'Tube' || p.form === 'Ball', open = (p: Params) => !low(p), forms = ['Flat panel', 'Round panel', 'Tube', 'Ball', ...(kind === 'delaunay' ? ['Low-poly block', 'Low-poly round'] : [])];
  const sizes: Record<string, Vec3> = { 'Flat panel': [80, 60, 3], 'Round panel': [70, 70, 3], Tube: [50, 50, 70], Ball: [60, 60, 60], 'Low-poly block': [80, 60, 14], 'Low-poly round': [70, 70, 14] };
  return { kind, label, color, size: sizes['Flat panel'], family: 'Organic', build: (m, p, s) => lattice(m, kind, p, s),
    natural: (_m, p, s, changed) => (changed?.includes('form') ? sizes[String(p.form)] ?? s : s),
    params: [pick('form', 'Form', forms), kind === 'honeycomb' ? num('cell', 'Cell width (mm)', 8, 1, 60) : int('cells', kind === 'voronoi' ? 'Cells' : 'Triangles', kind === 'voronoi' ? 40 : 60, 6, 300),
      when(num('wall', 'Wall between cells (mm)', 2, 0.4, 20, 0.1), open), when(num('round', 'Round corners %', kind === 'voronoi' ? 70 : kind === 'delaunay' ? 25 : 0, 0, 100, 1), open), when(num('rim', 'Edge width (mm)', 3, 0.4, 50), p => open(p) && p.form !== 'Ball'),
      when(num('thick', 'Shell thickness (mm)', 2.5, 0.4, 50, 0.1), curved), when(num('floor', 'Solid back or bottom (mm)', 0, 0, 50), p => open(p) && p.form !== 'Ball'), when(pick('edge', 'At the edges', ['Cut to fit', 'Whole cells only']), p => open(p) && p.form !== 'Ball'),
      ...(kind === 'delaunay' ? [when(num('rough', 'Roughness %', 50, 0, 100, 1), low)] : []), ...(kind === 'honeycomb' ? [] : [num('even', 'Evenness %', 60, 0, 100, 1), int('seed', 'Variation', 1, 1, 999)])] };
}
const metric = (p: Params) => p.std === STANDARDS[3];
const THREAD = [pick('std', 'Standard', STANDARDS), when(pick('pipe', 'Pipe size (inches)', PIPE_SIZES, '1/2'), p => !metric(p)), when(pick('metric', 'Size', METRIC_SIZES, 'M10'), metric), num('gap', 'Print gap (mm)', 0.1, 0, 1, 0.05)];
/** Threads only fit at true size, so width and depth always follow the standard. */
const threadSize = (isFemale: boolean) => (m: ManifoldToplevel, p: Params, s: Vec3, changed: string[] | null): Vec3 => {
  const z = threadHeight(p, isFemale, changed && (!changed.length || changed.some(k => ['std', 'pipe', 'metric', 'form', 'grip'].includes(k))) ? null : s[2]); return threadBox(p, isFemale, z) ?? measure(male(m, p, [s[0], s[1], z]));
};
const THREAD_HINT = 'Width follows the standard; only the height can change. Print a short test piece first. Not for gas or pressure.';

function edgeCutter(kind: string, label: string, color: string, size: Vec3, own: ParamDef[], end: ParamDef[]): ShapeDef {
  const cove = kind === 'cove', boxy = (p: Params) => [TOP, FRAME].includes(formOf(p));
  return { kind, label, color, size, family: 'Edges', ...(cove ? {} : { cuts: () => true }), build: buildCutter(kind), natural: cutterSize(kind), anchor: cutterAnchor(kind), hint: cove ? 'Fills an inside corner to make a joint stronger. Set the size, put it in the corner, then group.' : 'Set the size, then put it on an edge. Group it with the part to cut.',
    params: [pick('form', 'For', cove ? INSIDE_FORMS : FORMS), ...own, when(num('dia', 'Width of the round (mm)', 20, 0.5, 2000, 0.1), isRim), when(int('sides', 'Sides', 48, 3, 360), isRim), when(num('w', 'Box width (mm)', 20, 0.5, 2000, 0.1), boxy), when(num('d', 'Box depth (mm)', 20, 0.5, 2000, 0.1), boxy),
      when(num('corner', 'Angle of the edge °', 90, 20, 170, 1), p => p.form === STRAIGHT || isRim(p)), ...end] };
}
export const SHAPES: ShapeDef[] = [
  { kind: 'box', label: 'Box', color: '#e4572e', size: [20, 20, 20],
    params: [num('radius', 'Edge radius', 0, 0, 50), { key: 'edges', label: 'Round', type: 'select', options: ['All edges', 'Upright only'], def: 'All edges' }, int('steps', 'Smoothness', 6, 1, 20)],
    build: (m, p, s) => n(p, 'radius', 0) > 0.001 ? roundedBox(m, s, n(p, 'radius', 0), n(p, 'steps', 6), String(p.edges)) : m.Manifold.cube(s, true) },
  { kind: 'cylinder', label: 'Cylinder', color: '#f2a541', size: [20, 20, 20],
    params: [int('sides', 'Sides', 48, 3, 160), num('bevel', 'Edge radius', 0, 0, 50), int('steps', 'Edge smoothness', 5, 1, 16)],
    build: (m, p, s) => {
      const sides = n(p, 'sides', 48), R = s[0] / 2, b = Math.min(n(p, 'bevel', 0), R - 1e-3, s[1] / 2 - 1e-3, s[2] / 2 - 1e-3);
      if (b <= 0.001) return m.Manifold.extrude([ring(R, sides, flat(sides))], s[2]);
      const k = n(p, 'steps', 5), arc = (cz: number, a0: number): P2[] =>
        Array.from({ length: k + 1 }, (_, i) => { const a = a0 + (i / k) * (Math.PI / 2); return [R - b + b * Math.cos(a), cz + b * Math.sin(a)] as P2; });
      return lathe(m, [[0, 0], ...arc(b, -Math.PI / 2), ...arc(s[2] - b, 0), [0, s[2]]], sides);
    } },
  { kind: 'sphere', label: 'Sphere', color: '#2d9cdb', size: [20, 20, 20], params: [int('detail', 'Detail', 48, 8, 128)],
    build: (m, p) => m.Manifold.sphere(10, Math.round(n(p, 'detail', 48) / 4) * 4) },
  { kind: 'cone', label: 'Cone', color: '#8e5bd0', size: [20, 20, 20], params: [num('top', 'Top width %', 0, 0, 100, 1), int('sides', 'Sides', 48, 3, 160)],
    build: (m, p) => { const k = n(p, 'sides', 48); return m.Manifold.extrude([ring(10, k, flat(k))], 10, 0, 0, clamp(n(p, 'top', 0) / 100, 0, 1)); } },
  { kind: 'pyramid', label: 'Pyramid', color: '#f7c948', size: [20, 20, 20], params: [int('sides', 'Sides', 4, 3, 12)],
    build: (m, p) => { const k = n(p, 'sides', 4); return m.Manifold.extrude([ring(10, k, flat(k))], 10, 0, 0, 0); } },
  { kind: 'wedge', label: 'Wedge', color: '#3aa66a', size: [20, 20, 20], params: [],
    build: m => m.Manifold.extrude([[[0, 0], [1, 0], [0, 1]]], 1).rotate([90, 0, 0]) },
  { kind: 'roof', label: 'Roof', color: '#2f8f83', size: [20, 20, 12], params: [],
    build: m => m.Manifold.extrude([[[-1, 0], [1, 0], [0, 1]]], 1).rotate([90, 0, 0]) },
  { kind: 'dome', label: 'Dome', color: '#d9488b', size: [20, 20, 10], params: [int('detail', 'Detail', 48, 8, 128)],
    build: (m, p) => m.Manifold.sphere(10, Math.round(n(p, 'detail', 48) / 4) * 4).trimByPlane([0, 0, 1], 0) },
  { kind: 'arch', label: 'Half round', color: '#5b8c3a', size: [20, 20, 10], params: [int('sides', 'Smoothness', 32, 4, 96)],
    build: (m, p) => { const k = n(p, 'sides', 32); return m.Manifold.extrude([Array.from({ length: k + 1 }, (_, i) => [Math.cos((i / k) * Math.PI), Math.sin((i / k) * Math.PI)] as P2)], 1).rotate([90, 0, 0]); } },
  { kind: 'tube', label: 'Tube', color: '#c96f3b', size: [20, 20, 20], params: [num('wall', 'Wall', 2.5, 0.2, 100, 0.1), int('sides', 'Sides', 48, 3, 160)],
    build: (m, p, s) => {
      const k = n(p, 'sides', 48), w = n(p, 'wall', 2.5);
      const outer = m.Manifold.extrude([ring(1, k, flat(k))], s[2]).scale([s[0] / 2, s[1] / 2, 1]);
      const ix = s[0] / 2 - w, iy = s[1] / 2 - w;
      if (ix <= 0.01 || iy <= 0.01) return outer;
      return outer.subtract(m.Manifold.extrude([ring(1, k, flat(k))], s[2] + 2).scale([ix, iy, 1]).translate([0, 0, -1]));
    } },
  { kind: 'torus', label: 'Torus', color: '#19b5c9', size: [24, 24, 6], params: [int('sides', 'Sides', 48, 3, 160), int('steps', 'Ring smoothness', 20, 3, 64)],
    build: (m, p, s) => {
      const r = Math.min(s[2] / 2, s[0] / 4 - 1e-3), R = s[0] / 2 - r;
      return lathe(m, ring(r, n(p, 'steps', 20)).map(([x, y]) => [x + R, y] as P2), n(p, 'sides', 48));
    } },
  { kind: 'mobius', label: 'Möbius strip', color: '#d9488b', size: [50, 46, 14], hint: 'An odd number of half twists gives a true Möbius strip, with one side and one edge. It needs supports to print.', build: mobius,
    natural: (_m, p, s, changed) => { if (!changed) return s; const b = mobiusBand(p, s[0]).size; return [s[0], b[1], b[2]]; },
    params: [num('band', 'Band width (mm)', 14, 1, 200), num('thick', 'Thickness (mm)', 3, 0.4, 50, 0.1), int('twists', 'Half twists', 1, 1, 9), int('steps', 'Smoothness', 120, 48, 360)] },
  { kind: 'polygon', label: 'Polygon', color: '#7a86d6', size: [20, 17.32, 10], params: [int('sides', 'Sides', 6, 3, 24)],
    build: (m, p) => { const k = n(p, 'sides', 6); return m.Manifold.extrude([ring(10, k, flat(k))], 1); } },
  { kind: 'star', label: 'Star', color: '#ffb400', size: [24, 24, 6], params: [int('points', 'Points', 5, 3, 32), num('inner', 'Inner size %', 45, 5, 95, 1)],
    build: (m, p) => {
      const k = n(p, 'points', 5), q = n(p, 'inner', 45) / 100;
      return m.Manifold.extrude([Array.from({ length: k * 2 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / k, r = i % 2 ? q : 1; return [r * Math.cos(a), r * Math.sin(a)] as P2; })], 1);
    } },
  { kind: 'heart', label: 'Heart', color: '#e0314b', size: [22, 20, 6], params: [], build: m => m.Manifold.extrude([heart()], 1) },
  { kind: 'gear', label: 'Gear', color: '#7d8590', size: [30, 30, 6], params: [int('teeth', 'Teeth', 14, 5, 80), num('depth', 'Tooth depth %', 18, 2, 60, 1), num('bore', 'Centre hole', 6, 0, 200)],
    build: (m, p, s) => {
      const body = m.Manifold.extrude([gear(p, s)], s[2]), b = Math.min(n(p, 'bore', 6), s[0] * 0.6);
      return b > 0.05 ? body.subtract(m.Manifold.cylinder(s[2] + 2, b / 2, b / 2, 48).translate([0, 0, -1])) : body;
    } },
  { kind: 'paraboloid', label: 'Bullet', color: '#a0522d', size: [20, 20, 24], params: [int('sides', 'Sides', 48, 6, 128)],
    build: (m, p) => lathe(m, [[0, 0], ...Array.from({ length: 24 }, (_, i) => { const r = 1 - i / 24; return [r, 1 - r * r] as P2; }), [0, 1]], n(p, 'sides', 48)) },
  { kind: 'twist', label: 'Twist', color: '#9b5de5', size: [18, 18, 30], params: [int('sides', 'Sides', 5, 3, 16), num('turn', 'Turn °', 120, -1080, 1080, 5), num('top', 'Top width %', 70, 1, 100, 1)],
    build: (m, p) => { const k = n(p, 'sides', 5), t = n(p, 'turn', 120); return m.Manifold.extrude([ring(10, k)], 30, Math.max(8, Math.ceil(Math.abs(t) / 5)), t, n(p, 'top', 70) / 100); } },
  { kind: 'text', label: 'Text', color: '#e4572e', size: [40, 12, 4],
    params: [{ key: 'text', label: 'Text', type: 'text', def: 'TEXT' }, { key: 'font', label: 'Font', type: 'select', options: FONT_NAMES, def: FONT_NAMES[0] }, num('spacing', 'Letter spacing', 0, -20, 100, 1)],
    build: (m, p) => {
      const c = textContours(String(p.text ?? ''), String(p.font), n(p, 'spacing', 0));
      return m.CrossSection.nonZero(c).extrude(1);
    } },
  net('voronoi', 'Voronoi', '#3aa66a'), net('delaunay', 'Delaunay', '#2d9cdb'), net('honeycomb', 'Honeycomb', '#f2a541'),
  { kind: 'frenchcurve', label: 'French curve', color: '#19b5c9', size: [120, 60, 3], family: 'Organic', build: frenchCurve,
    natural: (m, p, s, changed) => (changed && (!changed.length || changed.some(k => ['style', 'curl', 'girth'].includes(k))) ? [s[0], measure(frenchCurve(m, p, s))[1], s[2]] : s),
    params: [pick('style', 'Curve', CURVES), num('curl', 'Curl %', 100, 10, 130, 1), num('girth', 'Width %', 100, 40, 160, 1), int('windows', 'Openings', 3, 0, 8), num('rim', 'Edge width (mm)', 4, 0.8, 40)] },
  { kind: 'mushroom', label: 'Mushroom gills', color: '#d98c5f', size: [60, 60, 60], family: 'Organic', build: mushroom, hint: 'To print a cap, turn it upside down so the gills face up.',
    natural: (_m, p, s, changed) => (changed?.includes('part') ? [s[0], s[1], s[0] * (p.part === MUSHROOM_PARTS[0] ? 1 : p.part === MUSHROOM_PARTS[1] ? 0.42 : 0.2)] : s),
    params: [pick('part', 'Part', MUSHROOM_PARTS), int('gills', 'Gills', 36, 8, 120), num('thin', 'Gill thickness (mm)', 1, 0.4, 6, 0.1), int('short', 'Short gills between', 1, 0, 2), num('wave', 'Wavy %', 25, 0, 100, 1), num('skin', 'Cap thickness (mm)', 3, 0.6, 30), num('stem', 'Stem width %', 26, 5, 70, 1)] },
  edgeCutter('fillet', 'Fillet cutter', '#19b5c9', [3.5, 20, 3.5], [num('r', 'Radius (mm)', 3, 0.1, 100, 0.1)], [int('steps', 'Smoothness', 12, 1, 48)]),
  edgeCutter('chamfer', 'Chamfer cutter', '#7a86d6', [2.5, 20, 2.5], [num('r', 'Width (mm)', 2, 0.1, 100, 0.1), when(num('ratio', 'Height (% of width)', 100, 10, 500, 5), p => p.form !== CORNER)], []),
  edgeCutter('cove', 'Inside fillet', '#3aa66a', [3.05, 20, 3.05], [pick('style', 'Style', ['Round', 'Slanted']), num('r', 'Size (mm)', 3, 0.1, 100, 0.1), when(num('ratio', 'Other side (% of size)', 100, 10, 500, 5), p => p.style === 'Slanted' && p.form !== CORNER)], [when(int('steps', 'Smoothness', 12, 1, 48), p => p.style === 'Round' || p.form === FRAME)]),
  { kind: 'malethread', label: 'Male thread', color: '#7d8590', size: [27.2, 24, 20], family: 'Threads', hint: THREAD_HINT, build: male, natural: threadSize(false),
    params: [...THREAD, num('bore', 'Hole through (mm)', 0, 0, 60), num('grip', 'Hex grip height (mm)', 6, 0, 50)] },
  { kind: 'femalethread', label: 'Female thread', color: '#a0522d', size: [33, 29, 14], family: 'Threads', hint: THREAD_HINT, build: female, natural: threadSize(true), cuts: p => p.form === CUTTER,
    params: [pick('form', 'Make', [FEMALE, CUTTER]), ...THREAD, when(num('wall', 'Wall (mm)', 4, 1, 50), p => p.form === FEMALE)] },
];
/** Drawn or imported outline: stored as contours, filled even-odd. */
export const SKETCH: ShapeDef = { kind: 'sketch', label: 'Sketch', color: '#2f8f83', size: [20, 20, 5], params: [],
  build: (m, p) => (m.CrossSection.evenOdd((p.contours as number[][][]) as unknown as P2[][]) as CrossSection).extrude(1) };

const byKind = new Map([...SHAPES, SKETCH].map(s => [s.kind, s]));
export const shapeDef = (kind: string) => byKind.get(kind);
export const defaultParams = (d: ShapeDef): Params => Object.fromEntries(d.params.map(p => [p.key, p.def]));
