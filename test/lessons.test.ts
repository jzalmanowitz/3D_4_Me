import { describe, expect, it } from 'vitest';
import { bounds, worldSolid } from '../src/core/engine';
import { badEdges, exportNodes, fromDoc, toDoc } from '../src/core/io';
import { buildLesson, LESSONS } from '../src/core/lessons';
import { follow } from '../src/core/notes';
import * as ops from '../src/core/ops';
import { imageStore } from '../src/core/texture';
import { DEFAULT_SETTINGS, WORLD, type Node } from '../src/core/types';

imageStore.set('moon', { w: 32, h: 32, px: new Uint8Array(1024).map((_, i) => (i * 37) % 256) });
const touching = (nodes: Node[]) => { let all = worldSolid(nodes[0]); for (const n of nodes.slice(1)) all = all.add(worldSolid(n)); return all.decompose().filter(p => p.volume() > 0.01).length; };
describe.each(LESSONS.map(l => [l.id, l] as const))('lesson %s', (id, l) => {
  const { nodes, notes } = buildLesson(l, 'moon');
  it('is sound, sits on the plane and fits on it', () => {
    for (const n of nodes) { const b = bounds(n, WORLD); expect(b.min[2], n.name).toBeGreaterThan(-0.01); for (const k of [0, 1]) { expect(b.min[k], n.name).toBeGreaterThan(-100); expect(b.max[k], n.name).toBeLessThan(100); } }
    expect(badEdges(exportNodes(nodes, 'stl'))).toBe(0); expect(touching(nodes)).toBe(id === 'moon' ? 6 : 1);
  });
  it('has tips on real pieces that stay when it is taken apart', () => {
    expect(notes.length).toBeGreaterThan(3); const apart = nodes.flatMap(n => (n.kind === 'group' ? ops.ungroup(n) : [n]));
    for (const t of notes) { expect(t.text.length).toBeLessThanOrEqual(500); const f = follow(t, apart, nodes); expect(f.anchor, t.text).toBeTruthy(); f.pos.forEach((v, k) => expect(v).toBeCloseTo(t.pos[k], 1)); }
    expect(fromDoc(JSON.parse(JSON.stringify(toDoc(nodes, DEFAULT_SETTINGS, notes)))).notes).toEqual(notes);
  });
});
