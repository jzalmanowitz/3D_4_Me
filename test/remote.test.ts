import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import * as E from '../src/core/engine';
import { HELP, runCommands } from '../src/core/commands';
import { draw, drawn } from '../src/core/look';
import { heavy } from '../src/ui/work';
import * as ops from '../src/core/ops';
import { ask, perform, receive, type Work } from '../src/core/remote';
import { shapeDef } from '../src/core/shapes';
import { WORLD, type Node } from '../src/core/types';

const mk = (k: string, e: Partial<Node> = {}) => ops.createNode(shapeDef(k)!, WORLD, [0, 0, 0], e);
/** What the page and the worker do together; cloning makes every list a new object, as posting a message does. */
const send = (w: Work, nodes: Node[]) => { const sent = new Set<string>(), r = structuredClone(perform(structuredClone(ask(w, nodes, sent)))); return { r, nodes: receive(r, nodes) }; };
vi.setConfig({ testTimeout: 40_000 });

describe('background jobs', () => {
  const parts = [mk('box'), mk('cylinder', { hole: true, size: [8, 8, 40], color: '#123456' }), ops.translate(mk('sphere'), [14, 0, 0])];
  it('groups to the same shape and colours as doing it here, ready to use', () => {
    const here = ops.group(parts), { nodes: [g] } = send({ task: 'group', op: 'union' }, parts);
    expect(E.isReady(g)).toBe(true); expect(E.volume(g)).toBeCloseTo(E.volume(here), 1); expect(g.size).toEqual(here.size); expect(g.children!.length).toBe(3);
    const count = (n: Node) => { const m: Record<string, number> = {}; E.worldSurface(n).triColor!.forEach(c => { m[String(c)] = (m[String(c)] ?? 0) + 1; }); return Object.keys(m).sort(); }; expect(count(g)).toEqual(count(here));
    // It can be stretched, mirrored, cut again and taken apart like any other group.
    const more = ops.group([ops.mirror(ops.resize(g, [60, 20, 20], [1, 0, 0]), WORLD, 0, [0, 0, 0]), mk('box', { hole: true, size: [4, 90, 4] })]); expect(E.volume(more)).toBeGreaterThan(1000); expect(ops.ungroup(g).map(n => n.kind)).toEqual(['box', 'cylinder', 'sphere']);
  });
  it('runs commands and keeps untouched groups as they were', () => {
    const g = ops.group(parts), { r, nodes } = send({ task: 'commands', input: [{ do: 'add', shape: 'cone', name: 'New' }, { do: 'move', target: g.id, by: [5, 0, 0] }], selected: [] }, [g]);
    expect(nodes[0].children).toBe(g.children); expect(nodes[0].pos[0]).toBeCloseTo(g.pos[0] + 5); expect(nodes[1].name).toBe('New'); expect(r.solids).toEqual([]);
    expect(() => send({ task: 'commands', input: { do: 'nope' }, selected: [] }, [g])).toThrow(/Unknown command/);
  });
  it('builds slow shapes, imported meshes and exports', () => {
    const slow = [ops.setParams(mk('mushroom'), { gills: 20 }), { ...mk('box'), texture: { pattern: 'Knurl', depth: 1, scale: 5, on: 'Sides' } }]; expect(slow.map(E.isReady)).toEqual([false, false]); send({ task: 'solids' }, slow); expect(slow.map(E.isReady)).toEqual([true, true]);
    const s = E.worldSurface(mk('wedge')), m = ops.meshNode({ v: s.v, t: s.t }, 'in'); expect(send({ task: 'export', format: 'stl' }, [m]).r.file!.length).toBe(84 + 50 * 8);
  });
  it('does not cut a group twice', () => {
    const cut = vi.spyOn(E.wasm().Manifold.prototype, 'subtract'), g = ops.group([mk('box'), mk('cylinder', { hole: true, size: [7, 7, 40] })]); E.localSurface({ ...g, multicolor: true }); E.volume(g); expect(cut.mock.calls.length).toBeLessThanOrEqual(1); cut.mockRestore();
  });
});
describe('problems found in testing', () => {
  it('turning back and forth ends where it began', () => {
    let n = ops.group([mk('box'), ops.translate(mk('wedge'), [30, 7, 0])]); const start = n.pos; for (let i = 0; i < 20; i++) for (const degrees of [37, -37]) n = runCommands([n], { do: 'turn', target: n.id, axis: i % 2 ? 'x' : 'z', degrees }).nodes[0];
    n.pos.forEach((v, i) => expect(v).toBeCloseTo(start[i], 3));
    let two = [mk('box'), ops.translate(mk('wedge'), [30, 7, 0])]; const at = two.map(x => x.pos); for (let i = 0; i < 20; i++) for (const a of [0.6, -0.6]) { const p = ops.pivot(two); two = two.map(x => ops.rotateAbout(x, new Vector3(1, 0, 0), a, p)); } two.forEach((x, k) => x.pos.forEach((v, i) => expect(v).toBeCloseTo(at[k][i], 3)));
  });
  it('never mistakes an object called "all" for everything', () => {
    const list = [mk('box', { name: 'all' }), mk('cone')]; expect(() => runCommands(list, { do: 'delete', target: 'all' })).toThrow(/ambiguous/); expect(runCommands(list, { do: 'delete', target: list[0].id }).nodes.length).toBe(1); expect(runCommands(list, { do: 'delete', target: '*' }).nodes.length).toBe(0); expect(() => runCommands([], { do: 'add', shape: 'box', name: 'All' })).toThrow(/command word/);
  });
  it('limits text, distance and characters it cannot draw', () => {
    const text = (t: string) => () => runCommands([], { do: 'add', shape: 'text', params: { text: t } }); expect(text('a'.repeat(501))).toThrow(/at most 500/); expect(text('日本')).toThrow(/cannot draw: 日 本/); expect(text('Hi\nthere!')).not.toThrow();
    expect(() => runCommands([], { do: 'add', shape: 'box', at: [1e12, 0, 0] })).toThrow(/too far/); expect(() => runCommands([mk('box', { name: 'b' })], { do: 'copy', target: 'b', by: [300, 0, 0], times: 100 })).toThrow(/too far/);
  });
  it('lists the sizes you really get', () => { for (const k of ['text', 'malethread', 'femalethread', 'frenchcurve', 'box']) { const got = (runCommands([], { do: 'add', shape: k }).results[0] as { size: number[] }).size; HELP.shapes[k].size.forEach((v, i) => expect(v).toBeCloseTo(got[i], 1)); } });
  it('sends shading and outlines along, the same as the page would make', () => {
    const n = mk('mushroom'), { r, nodes } = send({ task: 'solids' }, [n]), d = r.looks[0][1];
    expect(drawn(nodes[0])).toBe(d); const own = draw(nodes[0]); expect(d.pos.length).toBe(own.pos.length); expect(d.nor.length).toBe(own.nor.length); expect(d.edges?.length).toBe(own.edges?.length);
  });
  it('knows which commands to run in the background', () => {
    const m = [mk('mushroom')], b = [mk('box')]; send({ task: 'solids' }, m);
    expect(heavy(m, { do: 'change', target: '*', params: { gills: 90 } })).toBe(true); expect(heavy(m, { do: 'move', target: '*', by: [1, 0, 0] })).toBe(false);
    expect(heavy(b, { do: 'change', target: '*', size: [5, 5, 5] })).toBe(false); expect(heavy(b, { do: 'add', shape: 'text', params: { text: 'x'.repeat(400) } })).toBe(true);
  });
});
