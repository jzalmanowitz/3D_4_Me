import { describe, expect, it, vi } from 'vitest';
import { localSolid } from '../src/core/engine';
import * as ops from '../src/core/ops';
import { shapeDef } from '../src/core/shapes';
import type { Node, Params } from '../src/core/types';

const mk = (k: string, params: Params = {}) => ops.setParams(ops.createNode(shapeDef(k)!), params), pieces = (n: Node) => { const d = localSolid(n).decompose(), k = d.length; d.forEach(x => x.delete()); return k; };
vi.setConfig({ testTimeout: 40_000 });
describe('open patterns', () => {
  for (const kind of ['voronoi', 'delaunay', 'honeycomb']) it(`${kind} stays in one piece at busy and sparse settings`, () => {
    for (const form of ['Flat panel', 'Tube', 'Ball']) for (const e of [{ cells: 6, even: 0 }, { cells: 200, even: 0, wall: 1 }, { seed: 77, round: 100 }]) { const p = Object.fromEntries(Object.entries(e).filter(([k]) => shapeDef(kind)!.params.some(d => d.key === k))); expect(pieces(mk(kind, { form, ...p })), `${kind} ${form} ${JSON.stringify(p)}`).toBe(1); }
  });
});
