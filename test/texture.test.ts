import { describe, expect, it } from 'vitest';
import { bounds, localSolid, volume, worldSurface } from '../src/core/engine';
import { exportNodes, fromDoc, parseSTL, repair, toDoc } from '../src/core/io';
import * as ops from '../src/core/ops';
import { runCommands } from '../src/core/commands';
import { shapeDef } from '../src/core/shapes';
import { DEFAULT_TEXTURE, imageStore, PATTERN_NAMES } from '../src/core/texture';
import { DEFAULT_SETTINGS, WORLD, type Node, type Texture } from '../src/core/types';

const mk = (k: string, t: Partial<Texture> = {}, e: Partial<Node> = {}) => ({ ...ops.createNode(shapeDef(k)!, WORLD, [0, 0, 0], e), texture: { ...DEFAULT_TEXTURE, ...t } }), plain = (n: Node) => ({ ...n, texture: undefined });
describe('surface bumps', () => {
  for (const p of PATTERN_NAMES.filter(x => x !== 'Picture')) it(`${p} is real, printable geometry on flat and round shapes`, () => {
    for (const k of ['box', 'cylinder']) {
      const n = mk(k, { pattern: p, scale: 5 }), v = volume(n), v0 = volume(plain(n)); expect(String(localSolid(n).status())).toBe('NoError'); expect(v, k).toBeGreaterThan(v0 * 1.01); expect(v, k).toBeLessThan(v0 * 1.2); expect(volume({ ...n, texture: { ...n.texture!, carve: true } }), k).toBeLessThan(v0 * 0.995);
      const b = bounds(n, WORLD); expect(b.min[2]).toBeCloseTo(0, 2); expect(b.max[0]).toBeLessThanOrEqual(10 + 0.8 + 0.01); expect(b.max[0]).toBeGreaterThan(10.4);
    }
  });
  it('survives STL export and import with its bumps', () => { const n = mk('cylinder'), u = exportNodes([n], 'stl'), s = parseSTL(u.buffer.slice(0) as ArrayBuffer), r = repair(s.v, s.t); expect(s.t.length / 3).toBeGreaterThan(5000); expect(volume(ops.meshNode(r.mesh, 'x')) / volume(n)).toBeCloseTo(1, 3); });
  it('works on every shape', () => {
    for (const k of ['sphere', 'cone', 'torus', 'tube', 'wedge', 'star', 'text', 'gear', 'twist', 'heart', 'dome']) { const n = mk(k, { scale: 3, depth: 0.4 }); expect(volume(n), k).toBeGreaterThan(volume(plain(n))); }
  }, 20000);
  it('works on groups and cut-outs', () => {
    const g = ops.group([ops.createNode(shapeDef('box')!), ops.createNode(shapeDef('cylinder')!, WORLD, [18, 0, 0]), ops.createNode(shapeDef('cylinder')!, WORLD, [0, 0, 0], { hole: true, size: [8, 8, 40] })]), t = { ...g, texture: { ...DEFAULT_TEXTURE, on: 'Top' } }; expect(volume(t)).toBeGreaterThan(volume(g)); expect(new Set(worldSurface(t).triColor!).size).toBeGreaterThan(1);
    expect(volume(ops.group([mk('box'), mk('box', {}, { hole: true, size: [5, 5, 60] })]))).toBeGreaterThan(1000);
  });
  it('stays within its triangle limit on big parts with fine bumps', () => { const n = mk('box', { scale: 0.5 }, { size: [200, 200, 50] }), t0 = Date.now(); expect(localSolid(n).numTri()).toBeLessThan(200000); expect(Date.now() - t0).toBeLessThan(8000); }, 20000);
  it('uses a picture: light is high, and it is saved with the design', () => {
    imageStore.set('pic', { w: 16, h: 16, px: new Uint8Array(256).map((_, i) => (i % 16 >= 8 ? 255 : 0)) }); const n = mk('box', { pattern: 'Picture', image: 'pic', fit: true, on: 'Top', depth: 2 }), m = localSolid(n), r = m.trimByPlane([1, 0, 0], 0).volume(), l = m.trimByPlane([-1, 0, 0], 0).volume(); expect(l / 4000).toBeCloseTo(1, 2); expect(r).toBeGreaterThan(4300);
    const d = JSON.parse(JSON.stringify(toDoc([n], DEFAULT_SETTINGS))); imageStore.delete('pic'); fromDoc(d); expect(imageStore.get('pic')!.px[15]).toBe(255);
  });
  it('is available as a command', () => { const r = runCommands([], [{ do: 'add', shape: 'cylinder', name: 'Grip', texture: { pattern: 'Ridges', scale: 3, on: 'Sides' } }]); expect(r.results[0]).toMatchObject({ texture: { pattern: 'Ridges', depth: 0.8, scale: 3, on: 'Sides' } }); expect(runCommands(r.nodes, { do: 'change', target: 'Grip', texture: null }).nodes[0].texture).toBeUndefined(); expect(() => runCommands([], { do: 'add', shape: 'box', texture: { pattern: 'Fur' } })).toThrow(/Ridges/); });
});
