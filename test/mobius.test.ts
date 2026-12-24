import { describe, expect, it } from 'vitest';
import { bounds, localSolid, volume } from '../src/core/engine';
import { exportNodes, parseSTL, repair } from '../src/core/io';
import { mobiusBand } from '../src/core/mobius';
import * as ops from '../src/core/ops';
import { shapeDef } from '../src/core/shapes';
import { WORLD, type Node, type Params } from '../src/core/types';

const mk = (params: Params = {}) => ops.setParams(ops.createNode(shapeDef('mobius')!), params);
const loops = (n: Node) => { const m = localSolid(n), g = m.genus(), d = m.decompose(), k = d.length; d.forEach(x => x.delete()); return { g, k }; };

describe('Möbius strip', () => {
  for (const twists of [1, 2, 3, 5, 9]) it(`${twists} half twists: one closed ring of the right volume`, () => {
    const n = mk({ twists, steps: 360 }), b = bounds(n, WORLD), { R, w, t } = mobiusBand(n.params, n.size[0]);
    expect(loops(n)).toEqual({ g: 1, k: 1 }); expect(n.size[0]).toBeCloseTo(50, 3); expect(b.min[2]).toBeCloseTo(0, 3); expect([w, t]).toEqual([14, 3]);
    // A bar carried round a ring has the volume of its cross-section times the length of the middle line.
    expect(volume(n) / (2 * Math.PI * R * w * t)).toBeCloseTo(1, 2);
    const m = parseSTL(exportNodes([n], 'stl').slice().buffer as ArrayBuffer); expect(repair(m.v, m.t).notes).toEqual([]);
  });
  it('has one side and one edge when the twists are odd, two when they are even', () => {
    // A flat bar has four corner lines. Joined with a half twist they run into each other and make two; otherwise all four stay apart.
    const corners = (twists: number) => {
      const g = localSolid(mk({ twists })).getMesh(), P = (i: number) => Array.from(g.vertProperties.slice(i * g.numProp, i * g.numProp + 3)), seen = new Map<string, number[]>(), up = new Map<number, number>();
      const find = (x: number): number => { const y = up.get(x) ?? x; return y === x ? x : find(y); };
      for (let i = 0; i < g.triVerts.length; i += 3) {
        const v = [...g.triVerts.slice(i, i + 3)], [a, b, c] = v.map(P), u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
        for (let k = 0; k < 3; k++) { const e = [v[k], v[(k + 1) % 3]], id = [...e].sort((x, y) => x - y).join(), o = seen.get(id); if (!o) seen.set(id, n.map(x => x / l)); else if (Math.abs(o.reduce((q, x, z) => q + (x * n[z]) / l, 0)) < 0.5) { up.set(e[0], up.get(e[0]) ?? e[0]); up.set(e[1], up.get(e[1]) ?? e[1]); up.set(find(e[0]), find(e[1])); } }
      }
      return new Set([...up.keys()].map(find)).size;
    };
    expect([1, 2, 3, 4].map(corners)).toEqual([2, 4, 2, 4]);
  });
  it('keeps the band open and solid at extreme settings', () => { for (const e of [{ band: 200, thick: 50 }, { band: 1, thick: 50 }, { band: 200, thick: 0.4, twists: 9, steps: 48 }] as Params[]) { expect(loops(mk(e)), JSON.stringify(e)).toEqual({ g: 1, k: 1 }); expect(volume(mk(e))).toBeGreaterThan(0); } });
  it('starts at the size its settings give', () => { const n = ops.createNode(shapeDef('mobius')!), b = mobiusBand(n.params, n.size[0]).size; n.size.forEach((v, i) => expect(v).toBeCloseTo(b[i], 2)); });
});
