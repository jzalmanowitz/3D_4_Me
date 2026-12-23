import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { bounds, boundsOf, localSolid, volume, worldSolid, worldSurface } from '../src/core/engine';
import { SHAPES, shapeDef } from '../src/core/shapes';
import * as ops from '../src/core/ops';
import { exportNodes, fromDoc, parse3MF, parseModel, parseSTL, repair, toDoc } from '../src/core/io';
import { DEFAULT_SETTINGS, WORLD, type Node, type Vec3 } from '../src/core/types';

const mk = (k: string, e: Partial<Node> = {}) => ops.createNode(shapeDef(k)!, WORLD, [0, 0, 0], e);
const wvol = (n: Node) => { const m = worldSolid(n), v = m.volume(); m.delete(); return v; };
const near = (a: number[], b: number[], d = 3) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], d));
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

vi.setConfig({ testTimeout: 40_000 });
describe('shapes', () => {
  for (const d of SHAPES) it(`${d.kind} is a valid solid of its exact size, resting on the plane`, () => {
    const n = mk(d.kind), b = bounds(n, WORLD);
    expect(volume(n)).toBeGreaterThan(1); expect(String(localSolid(n).status())).toBe('NoError');
    near([b.min[2]], [0]); near(b.max.map((v, i) => v - b.min[i]), n.size);
    if (d.natural) expect(ops.sized(n, n.size, null)).toEqual(n.size);
    const s = { ...n, size: [7, 31, 4] as Vec3 }, sb = bounds(s, WORLD); near(sb.max.map((v, i) => v - sb.min[i]), s.size);
    // Every parameter must survive both ends of its range.
    for (const p of d.params) for (const v of p.type === 'select' ? p.options! : p.type === 'text' ? ['a', 'O i!'] : [p.min!, p.max!])
      expect(volume({ ...n, params: { ...n.params, [p.key]: v } }), `${p.key}=${v}`).toBeGreaterThan(0.01);
  });
  it('rounds boxes and cylinders without changing their size', () => {
    for (const k of ['box', 'cylinder']) { const a = mk(k), b = ops.setParams(a, { radius: 3, bevel: 3 }); expect(volume(b)).toBeLessThan(volume(a)); near(bounds(b, WORLD).max, bounds(a, WORLD).max); }
  });
  it('keeps letter height when text changes', () => { const a = mk('text'), b = ops.setParams(a, { text: 'LONGER TEXT' }); expect(b.size[1]).toBe(a.size[1]); expect(b.size[0]).toBeGreaterThan(a.size[0] * 1.8); });
});

describe('groups', () => {
  const box = mk('box'), hole = mk('cylinder', { hole: true, size: [10, 10, 40] });
  it('cuts holes', () => { const g = ops.group([box, hole]); const cut = 8000 - volume(g), circle = 25 * Math.PI * 20; expect(cut / circle).toBeGreaterThan(1); expect(cut / circle).toBeLessThan(1.002); near(g.size, [20, 20, 20]); });
  it('intersects', () => { near(ops.group([box, ops.translate(box, [10, 0, 0])], 'intersect').size, [10, 20, 20]); });
  it('refuses empty results', () => { expect(() => ops.group([mk('box', { size: [5, 5, 5] }), mk('box', { hole: true })])).toThrow(/remove everything/); expect(() => ops.group([box, ops.translate(box, [50, 0, 0])], 'intersect')).toThrow(/overlap/); });
  it('keeps separate colours', () => { const g = ops.group([box, ops.translate(mk('sphere'), [30, 0, 0])]); const c = new Set(worldSurface(g).triColor); expect(c).toEqual(new Set([box.color, shapeDef('sphere')!.color])); });
  const same = (g: Node) => {
    const parts = ops.ungroup(g), h = ops.group(parts);
    expect(wvol(h) / wvol(g)).toBeCloseTo(1, 3); const a = bounds(g, WORLD), b = bounds(h, WORLD); near(b.min, a.min, 2); near(b.max, a.max, 2); return parts;
  };
  const kids = [box, ops.translate(mk('wedge'), [18, 4, 2]), ops.translate(hole, [3, 2, 0])];
  it('ungroups back to the same shape after moving, turning, mirroring and stretching', () => {
    const g = ops.rotateAbout(ops.translate(ops.group(kids), [5, 6, 7]), new Vector3(1, 2, 3).normalize(), 0.7, [1, 1, 1]);
    same(g); same(ops.resize(g, [g.size[0] * 2, g.size[1], g.size[2] * 0.5], [1, 1, 1])); same(ops.mirror(g, WORLD, 1, [0, 0, 0]));
    same(ops.resize(ops.mirror(g, WORLD, 0, [3, 0, 0]), g.size.map((v, i) => v * (i + 1)) as Vec3, [0, 0, 0]));
  });
  it('bakes tilted parts of a stretched group instead of distorting them', () => {
    const t = ops.rotateAbout(mk('wedge'), new Vector3(0, 0, 1), 0.5, [0, 0, 0]), g = ops.group([box, ops.translate(t, [15, 0, 0])]);
    for (const x of [g, ops.mirror(g, WORLD, 0, [0, 0, 0])]) { const p = same(ops.resize(x, [g.size[0] * 3, g.size[1], g.size[2]], [1, 1, 1])); expect(p.map(n => n.kind)).toEqual(['box', 'mesh']); }
  });
  it('nests', () => { const g = ops.group([ops.group([box, hole]), ops.translate(mk('sphere'), [20, 0, 0])]); expect(volume(g)).toBeGreaterThan(volume(ops.group([box, hole]))); same(g); });
});

describe('operations', () => {
  it('mirrors twice back to the start', () => { const n = ops.rotateAbout(mk('wedge'), new Vector3(1, 1, 0).normalize(), 1, [0, 0, 0]); const m = ops.mirror(ops.mirror(n, WORLD, 2, [1, 2, 3]), WORLD, 2, [1, 2, 3]); expect(m.flip).toBe(false); near(m.pos, n.pos); near(bounds(m, WORLD).max, bounds(n, WORLD).max); });
  it('mirrors geometry', () => { const w = mk('wedge'), a = localSolid(w), b = worldSolid(ops.mirror(w, WORLD, 0, [0, 0, 10])); const l = a.trimByPlane([1, 0, 0], 0).volume(), r = b.trimByPlane([-1, 0, 0], 0).volume(); expect(l).toBeCloseTo(r, 2); expect(l).not.toBeCloseTo(4000, 0); });
  it('resizes from one side', () => { const n = ops.rotateAbout(mk('box'), new Vector3(0, 0, 1), Math.PI / 2, [0, 0, 0]), r = ops.resize(n, [30, 20, 20], [1, 0, 0]); near(bounds(r, WORLD).min, [-10, -10, 0]); near(bounds(r, WORLD).max, [10, 20, 20]); });
  it('aligns and drops', () => { const a = mk('box'), b = ops.translate(mk('box', { size: [5, 5, 5] }), [40, 3, 9]); const [x, y] = ops.align([a, b], WORLD, 0, 0); expect(bounds(y, WORLD).min[0]).toBeCloseTo(bounds(x, WORLD).min[0]); expect(bounds(ops.dropToPlane(b, WORLD), WORLD).min[2]).toBeCloseTo(0); });
  it('repeats the last change', () => { const a = mk('box'), b = ops.translate(ops.clone(a), [25, 0, 0]); near(ops.repeat([a], [b])[0].pos, [50, 0, 10]); });
  it('works on a tilted workplane', () => { const f = { pos: [5, 0, 0] as Vec3, quat: [0, Math.SQRT1_2, 0, Math.SQRT1_2] as [number, number, number, number] }; const n = ops.createNode(shapeDef('box')!, f, [1, 2, 0]); near(bounds(n, f).min, [-9, -8, 0]); near([bounds(n, WORLD).min[0]], [5]); });
});

describe('files', () => {
  const g = ops.group([mk('box'), mk('cylinder', { hole: true, size: [10, 10, 40] })]);
  for (const f of ['stl', 'obj', '3mf'] as const) it(`round-trips ${f}`, () => {
    const [s] = parseModel(`x.${f}`, ab(exportNodes([g], f))), r = repair(s.v, s.t), n = ops.meshNode(r.mesh, 'in');
    expect(volume(n) / volume(g)).toBeCloseTo(1, 4); near(n.size, g.size); near(n.pos, g.pos); expect(r.notes).toEqual([]);
    expect(volume(ops.group([n, mk('box', { hole: true, size: [4, 40, 4] })]))).toBeLessThan(volume(n)); // imported parts can be cut
  });
  it('keeps 3MF names and colours', () => { const [o] = parse3MF(ab(exportNodes([mk('box', { name: 'A & "B"', color: '#123456' })], '3mf'))); expect(o.color).toBe('#123456'); });
  it('reads ASCII STL and binary STL that starts with "solid"', () => {
    const b = exportNodes([mk('box')], 'stl'); b.set(new TextEncoder().encode('solid facet')); expect(parseSTL(ab(b)).t.length).toBe(36);
    const p = parseSTL(ab(b)); let t = 'solid x\n'; for (let i = 0; i < 12; i++) { t += 'facet normal 0 0 0\nouter loop\n'; for (let j = 0; j < 3; j++) t += `vertex ${[0, 1, 2].map(k => p.v[i * 9 + j * 3 + k].toExponential()).join(' ')}\n`; t += 'endloop\nendfacet\n'; }
    const a = parseSTL(ab(new TextEncoder().encode(t + 'endsolid x'))); expect(volume(ops.meshNode(repair(a.v, a.t).mesh, 'a'))).toBeCloseTo(8000, 1);
  });
  it('repairs missing, repeated and inside-out faces', () => {
    const s = parseSTL(ab(exportNodes([mk('box')], 'stl'))), v = (a: number[]) => volume(ops.meshNode(repair(s.v, a).mesh, 'r')), t = [...s.t];
    const r = repair(s.v, t.slice(3)); expect(r.notes[0]).toMatch(/closed 1 gap/); expect(v(t.slice(3))).toBeCloseTo(8000, 1); expect(v(t.slice(6))).toBeGreaterThan(5000);
    expect(v([...t, ...t.slice(0, 3)])).toBeCloseTo(8000, 1); const f = [...t]; for (let i = 0; i < 36; i += 3) [f[i], f[i + 1]] = [f[i + 1], f[i]]; expect(v(f)).toBeCloseTo(8000, 1);
  });
  it('explains bad files', () => { expect(() => parseSTL(new ArrayBuffer(90))).not.toThrow(); expect(() => parseSTL(new ArrayBuffer(10))).toThrow(/incomplete/); expect(() => repair([], [])).toThrow(/No triangles/); expect(() => fromDoc({} as never)).toThrow(/not a 3D_4_Me/); });
  it('saves and loads designs with imported meshes', () => { const s = parseSTL(ab(exportNodes([g], 'stl'))), n = ops.meshNode(repair(s.v, s.t).mesh, 'm'); const d = JSON.parse(JSON.stringify(toDoc([ops.group([n, mk('box')])], DEFAULT_SETTINGS))); expect(Object.keys(d.meshes)).toEqual([n.mesh]); expect(volume(fromDoc(d).nodes[0])).toBeGreaterThan(0); });
  it('writes SVG in mm', () => { const s = new TextDecoder().decode(exportNodes([g], 'svg')); expect(s).toContain('width="20mm"'); expect(s.match(/M/g)!.length).toBe(2); });
  it('merges overlapping shapes on export', () => { const b = mk('box'), s = parseSTL(ab(exportNodes([b, ops.translate(b, [10, 0, 0])], 'stl'))); const n = ops.meshNode(repair(s.v, s.t).mesh, 'u'); expect(volume(n)).toBeCloseTo(12000, 1); expect(boundsOf([n], WORLD).max[0]).toBeCloseTo(20); });
});
