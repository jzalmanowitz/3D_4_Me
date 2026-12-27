import { describe, expect, it } from 'vitest';
import { runCommands } from '../src/core/commands';
import { worldSurface, type Surface } from '../src/core/engine';
import { badEdges, exportNodes, parseSTL, withoutCrumbs, writeSTL } from '../src/core/io';
import type { Vec3 } from '../src/core/types';

const boxes = (...b: [Vec3, Vec3][]) => runCommands([], b.map(([size, at], i) => ({ do: 'add', shape: 'box', name: `B${i}`, size, at })), []).nodes;
const both = (a: Surface, b: Surface): Surface => ({ v: new Float32Array([...a.v, ...b.v]), t: new Uint32Array([...a.t, ...[...b.t].map(i => i + a.v.length / 3)]), triColor: null });

describe('exported files', () => {
  it('leave out loose crumbs that touch the part along an edge', () => {
    // A sliver sharing one edge with the box, as cuts that almost line up leave behind.
    const box = worldSurface(boxes([[20, 20, 20], [0, 0, 0]])[0]), sliver: Surface = { v: new Float32Array([10, 10, 0, 10, 10, 20, 10.001, 10.02, 10, 10.002, 10.01, 10]), t: new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]), triColor: null }, s = both(box, sliver);
    expect(badEdges(writeSTL(s))).toBeGreaterThan(0); const c = withoutCrumbs(s); expect([...c.t]).toEqual([...box.t]); expect(badEdges(writeSTL(c))).toBe(0);
    expect([...withoutCrumbs({ ...s, triColor: Array.from({ length: s.t.length / 3 }, (_, i) => String(i)) }).triColor!]).toEqual(Array.from({ length: box.t.length / 3 }, (_, i) => String(i)));
  });
  it('keep small parts, and tiny designs', () => {
    const two = boxes([[100, 100, 100], [0, 0, 0]], [[0.4, 0.4, 0.4], [80, 0, 0]]), s = both(worldSurface(two[0]), worldSurface(two[1])); expect(withoutCrumbs(s)).toBe(s);
    const tiny = boxes([[0.05, 0.05, 0.05], [0, 0, 0]]); expect(parseSTL(exportNodes(tiny, 'stl').buffer as ArrayBuffer).t.length).toBe(36);
  });
  it('are checked for shapes that only share an edge', () => {
    expect(badEdges(exportNodes(boxes([[10, 10, 10], [0, 0, 0]], [[10, 10, 10], [10, 10, 0]]), 'stl'))).toBeGreaterThan(0);
    expect(badEdges(exportNodes(boxes([[10, 10, 10], [0, 0, 0]], [[10, 10, 10], [9.5, 9.5, 0]]), 'stl'))).toBe(0); expect(badEdges(exportNodes(boxes([[10, 10, 10], [0, 0, 0]], [[10, 10, 10], [30, 0, 0]]), 'stl'))).toBe(0);
  });
});
