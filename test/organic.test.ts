import { describe, expect, it, vi } from 'vitest';
import { bounds, localSolid, volume, worldSolid } from '../src/core/engine';
import { exportNodes, parseSTL, repair } from '../src/core/io';
import * as ops from '../src/core/ops';
import { shapeDef } from '../src/core/shapes';
import { WORLD, type Node, type Params } from '../src/core/types';

const mk = (k: string, params: Params = {}) => ops.setParams(ops.createNode(shapeDef(k)!), params), pieces = (n: Node) => { const d = localSolid(n).decompose(), k = d.length; d.forEach(x => x.delete()); return k; };
const box = (n: Node) => { const b = bounds(n, WORLD); return b.max.map((v, i) => v - b.min[i]); };
const clash = (a: Node, b: Node) => { const x = worldSolid(a), y = worldSolid(b), i = x.intersect(y), v = i.volume(); [x, y, i].forEach(m => m.delete()); return v; };

vi.setConfig({ testTimeout: 40_000 });
describe('open patterns', () => {
  for (const kind of ['voronoi', 'delaunay', 'honeycomb']) for (const form of shapeDef(kind)!.params[0].options!) it(`${kind} ${form} is one printable piece`, () => {
    const n = mk(kind, { form }), v = volume(n), s = n.size;
    expect(pieces(n)).toBe(1); box(n).forEach((x, i) => expect(x).toBeCloseTo(s[i], 3));
    if (!form.startsWith('Low')) { expect(localSolid(n).genus()).toBeGreaterThan(10); expect(v).toBeLessThan(0.75 * s[0] * s[1] * s[2]); }
    const m = parseSTL(exportNodes([n], 'stl').slice().buffer as ArrayBuffer); expect(repair(m.v, m.t).notes).toEqual([]);
  });
  it('repeats exactly for the same variation and differs for another', () => { const v = (seed: number) => volume(mk('voronoi', { seed })); expect(v(3)).toBe(v(3)); expect(v(3)).not.toBe(v(4)); });
  it('keeps honeycomb cells at the asked size', () => {
    // One cell of width c takes c^2 * sqrt(3)/2 of area: count holes from the lost volume.
    const n = mk('honeycomb', { cell: 10, edge: 'Whole cells only' }), lost = 80 * 60 * 3 - volume(n), one = 100 * (Math.sqrt(3) / 2) * 3; expect(lost / one).toBeCloseTo(localSolid(n).genus(), 2);
  });
  it('adds a solid back and a closed bottom', () => { expect(localSolid(mk('voronoi', { floor: 1 })).genus()).toBe(0); const a = mk('voronoi', { form: 'Tube' }), b = mk('voronoi', { form: 'Tube', floor: 2 }), core = mk('cylinder'), c = { ...core, size: [10, 10, 1] as [number, number, number], pos: [0, 0, 0.5] as [number, number, number] }; expect(clash(a, c)).toBe(0); expect(clash(b, c)).toBeGreaterThan(70); });
  it('gives each form a sensible size', () => { const n = mk('voronoi', { form: 'Tube' }); expect(n.size[2]).toBe(70); expect(bounds(n, WORLD).min[2]).toBeCloseTo(0); });
});
describe('curves and mushrooms', () => {
  for (const style of shapeDef('frenchcurve')!.params[0].options!) it(`${style} curve is one piece with openings`, () => { const n = mk('frenchcurve', { style }); expect(pieces(n)).toBe(1); expect(localSolid(n).genus()).toBeGreaterThanOrEqual(2); });
  for (const part of shapeDef('mushroom')!.params[0].options!) it(`${part} is one piece`, () => { for (const e of [{}, { gills: 100, wave: 100, thin: 0.6 }, { short: 0, stem: 6 }]) expect(pieces(mk("mushroom", { part, ...(e as Params) })), JSON.stringify(e)).toBe(1); });
});
it('keeps air between crowded gills', () => { const v = (gills: number) => volume(mk('mushroom', { part: 'Gill disc', gills, short: 2 })); expect(v(120)).toBeLessThan(0.85 * Math.PI * 900 * 12); expect(v(120)).toBeGreaterThan(v(12)); });
