import type { ManifoldToplevel, Manifold, CrossSection } from 'manifold-3d';
import type { Params, Vec3 } from './types';
import { textContours, FONT_NAMES } from './fonts';

export interface ParamDef {
  key: string; label: string; type: 'int' | 'number' | 'text' | 'select' | 'bool';
  min?: number; max?: number; step?: number; options?: string[]; def: number | string | boolean;
}
export interface ShapeDef {
  kind: string; label: string; color: string; size: Vec3; params: ParamDef[];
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
];
/** Drawn or imported outline: stored as contours, filled even-odd. */
export const SKETCH: ShapeDef = { kind: 'sketch', label: 'Sketch', color: '#2f8f83', size: [20, 20, 5], params: [],
  build: (m, p) => (m.CrossSection.evenOdd((p.contours as number[][][]) as unknown as P2[][]) as CrossSection).extrude(1) };

const byKind = new Map([...SHAPES, SKETCH].map(s => [s.kind, s]));
export const shapeDef = (kind: string) => byKind.get(kind);
export const defaultParams = (d: ShapeDef): Params => Object.fromEntries(d.params.map(p => [p.key, p.def]));
