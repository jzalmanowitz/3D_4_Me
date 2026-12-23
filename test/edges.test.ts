import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { runCommands } from '../src/core/commands';
import { volume, worldSolid } from '../src/core/engine';
import { fitCutter, touching } from '../src/core/edges';
import * as ops from '../src/core/ops';
import { shapeDef } from '../src/core/shapes';
import { WORLD, type Node, type Params, type Vec3 } from '../src/core/types';

const mk = (k: string, p: Params = {}, e: Partial<Node> = {}) => { const n = ops.createNode(shapeDef(k)!, WORLD, [0, 0, 0], e); return Object.keys(p).length ? ops.setParams(n, p) : n; };
const box = (s: Vec3 = [20, 30, 10]) => mk('box', {}, { size: s });
/** How much a cutter takes off, after grouping. */
const off = (part: Node, ...c: Node[]) => volume(part) - volume(ops.group([part, ...c]));
const waste = (r: number) => r * r * (1 - Math.PI / 4);
const near = (a: number, b: number, tol = 0.02) => expect(Math.abs(a / b - 1), `${a} should be ${b}`).toBeLessThan(tol);
const pieces = (n: Node) => { const s = worldSolid(n), d = s.decompose(), k = d.length; d.forEach(x => x.delete()); s.delete(); return k; };

describe('edge cutters', () => {
  it('start as holes and sit where they are dropped', () => {
    for (const form of ['Straight edge', 'Around a post', 'Around a box', 'Floor of a round pocket', 'Floor of a box pocket', 'Corner']) { const n = mk('cove', { form }); expect(n.hole).toBe(false); expect(volume(n)).toBeGreaterThan(0.5); }
    for (const k of ['fillet', 'chamfer']) for (const form of ['Straight edge', 'Round edge', 'Edge of a hole', 'Top of a box', 'Corner']) { const n = mk(k, { form }); expect(n.hole).toBe(true); expect(volume(n)).toBeGreaterThan(0.5); expect(n.pos[2] - n.size[2] / 2, `${k} ${form}`).toBeCloseTo(0, 4); }
  });
  it('fit all twelve edges of a box exactly', () => {
    const b = box(), at: [Vec3, number][] = [];
    for (const i of [-1, 1]) for (const j of [-1, 1]) at.push([[0, i * 15, 5 + j * 5], 20], [[i * 10, 0, 5 + j * 5], 30], [[i * 10, j * 15, 5], 10]);
    for (const [p, len] of at) { near(off(b, fitCutter(mk('fillet', { r: 2, steps: 32 }), b, p)), waste(2) * len); near(off(b, fitCutter(mk('chamfer', { r: 2, ratio: 50 }), b, p)), 0.5 * 2 * 1 * len, 0.002); }
    const all = ops.group([b, ...at.map(([p]) => fitCutter(mk('chamfer', { r: 1 }), b, p))]); expect(pieces(all)).toBe(1); all.size.forEach((v, i) => expect(v).toBeCloseTo(b.size[i], 3));
  });
  it('follow parts that are turned, and edges that are not square', () => {
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.8), b = { ...box(), quat: [q.x, q.y, q.z, q.w] as Node['quat'] }, p = new Vector3(10, 0, 5).applyQuaternion(q).add(new Vector3(...b.pos));
    near(off(b, fitCutter(mk('fillet', { r: 2, steps: 32 }), b, [p.x, p.y, p.z])), waste(2) * 30);
    const hex = mk('polygon', {}, { size: [20, 17.3205, 10] }), c = fitCutter(mk('chamfer', { r: 2 }), hex, [10, 0, 5]); expect(c.params.corner).toBeCloseTo(120, 0); near(off(hex, c), 0.5 * 4 * Math.sin((2 * Math.PI) / 3) * 10, 0.01);
    const f = fitCutter(mk('fillet', { r: 3, steps: 40 }), hex, [10, 0, 5]); near(off(hex, f), 9 * (Math.tan(Math.PI / 6) - Math.PI / 6) * 10, 0.02);
  });
  it('recognise the rim of a cylinder and of a hole, on both ends', () => {
    const c = mk('cylinder'), ring = (r: number, inner: boolean) => { const A = waste(r), g = r * (10 - 3 * Math.PI) / (12 - 3 * Math.PI); return 2 * Math.PI * (inner ? 5 + g : 10 - g) * A; };
    for (const z of [0, 20]) { const f = fitCutter(mk('fillet', { r: 2, steps: 32 }), c, [10, 0, z]); expect(f.params).toMatchObject({ form: 'Round edge', sides: 48 }); near(off(c, f), ring(2, false)); }
    const plate = ops.group([mk('box', {}, { size: [40, 40, 10] }), { ...mk('cylinder', {}, { size: [10, 10, 14] }), hole: true, pos: [0, 0, 5] }]);
    for (const z of [0, 10]) { const f = fitCutter(mk('fillet', { r: 2, steps: 32 }), plate, [5, 0, z]); expect(f.params).toMatchObject({ form: 'Edge of a hole', sides: 48 }); expect(f.params.dia).toBeCloseTo(10, 1); near(off(plate, f), ring(2, true)); }
  });
  it('do a whole box top in one go, and finish a corner', () => {
    const b = box(), t = fitCutter(mk('chamfer', { form: 'Top of a box', r: 2 }), b, [10, 0, 10]); expect([t.params.w, t.params.d].map(Number).sort((x, y) => x - y)).toEqual([20, 30]);
    near(off(b, t), 2 * (600 - 0) - (2 / 6) * (600 + 4 * (18 * 28) + 16 * 26), 0.002);
    const c = box([20, 20, 20]), r = 4, p: Vec3[] = [[10, 0, 20], [0, 10, 20], [10, 10, 10]], e = p.map(x => fitCutter(mk('fillet', { r, steps: 16 }), c, x)), k = fitCutter(mk('fillet', { form: 'Corner', r, steps: 16 }), c, [10, 10, 20]);
    near(off(c, ...e, k), 3 * waste(r) * 16 + r ** 3 * (1 - Math.PI / 6), 0.02);
    const e2 = p.map(x => fitCutter(mk('chamfer', { r }), c, x)), k2 = fitCutter(mk('chamfer', { form: 'Corner', r }), c, [10, 10, 20]); near(off(c, ...e2, k2), 3 * 8 * 16 + 64 - 64 / 6, 0.002);
  });
  it('stay on the edge when the size changes', () => {
    const b = box(), one = fitCutter(mk('fillet', { r: 1, steps: 32 }), b, [10, 0, 10]); near(off(b, ops.setParams(one, { r: 4 })), waste(4) * 30); near(off(b, ops.setParams(ops.mirror(one, WORLD, 1, [0, 0, 5]), { r: 4 })), waste(4) * 30);
    const c = mk('cylinder'), rim = fitCutter(mk('chamfer', { r: 1 }), c, [10, 0, 20]), more = ops.setParams(rim, { r: 3 }); expect(off(c, more)).toBeGreaterThan(off(c, rim) * 7); near(volume(ops.group([c, more])), volume(ops.group([c, fitCutter(mk('chamfer', { r: 3 }), c, [10, 0, 20])])), 1e-4);
  });
  it('say why an edge does not work', () => {
    const l = ops.group([mk('box', {}, { size: [40, 20, 10] }), { ...mk('box', {}, { size: [10, 20, 30] }), pos: [-15, 0, 15] }]);
    expect(() => fitCutter(mk('fillet'), l, [-10, 0, 10])).toThrow(/inside corner/); expect(() => fitCutter(mk('fillet'), mk('sphere'), [0, 0, 20])).toThrow(/no sharp edges/);
    expect(() => fitCutter(mk('fillet', { form: 'Round edge' }), l, [20, 0, 10])).toThrow(/full circle/); expect(() => fitCutter(mk('fillet', { form: 'Corner' }), mk('cylinder'), [10, 0, 0])).toThrow(/square corner/);
  });
  it('work through commands', () => {
    const r = runCommands([], [{ do: 'add', shape: 'box', name: 'B', size: [20, 30, 10] }, { do: 'edge', target: 'B', near: [10, 0, 10], cut: 'fillet', size: 2, name: 'F' }, { do: 'change', target: 'F', params: { r: 3, steps: 32 } }, { do: 'group', targets: ['B', 'F'], name: 'Done' }]);
    near(6000 - volume(r.nodes[0]), waste(3) * 30); expect(() => runCommands(r.nodes, { do: 'edge', target: 'Done', near: [0, 0, 0], cut: 'round' })).toThrow(/fillet or chamfer/);
  });

  describe('inside corners', () => {
    const plate = mk('box', {}, { size: [60, 50, 5] }), on = (n: Node, x = 0, y = 0): Node => ({ ...n, pos: [x, y, 5 + n.size[2] / 2] }), cove = (p: Params = {}) => mk('cove', { steps: 32, ...p });
    const added = (parts: Node[], ...c: Node[]) => { const a = ops.group(parts), b = ops.group([...parts, ...c]); expect(pieces(b)).toBe(1); b.size.forEach((v, i) => expect(v).toBeCloseTo(a.size[i], 3)); return volume(b) - volume(a); };
    const out = (r: number) => (r * (10 - 3 * Math.PI)) / (12 - 3 * Math.PI);
    it('fill the corner between two parts that only touch', () => {
      const wall = on(mk('box', {}, { size: [60, 5, 30] })), both = touching(plate, [plate, wall, on(mk('box'), 500)]); expect(both.length).toBe(2); const whole = ops.group(both);
      for (const y of [-2.5, 2.5]) { const c = fitCutter(cove({ r: 6 }), whole, [0, y, 5]); expect(c.hole).toBe(false); near(added(both, c), waste(6) * 60); near(added(both, fitCutter(cove({ r: 6, style: 'Slanted', ratio: 200 }), whole, [0, y, 5])), 0.5 * 6 * 12 * 60, 0.002); near(added(both, ops.setParams(c, { r: 10 })), waste(10) * 60); }
    });
    it('go around a post and a box', () => {
      const post = on(mk('cylinder', {}, { size: [16, 16, 20] })), c = fitCutter(cove({ r: 4 }), ops.group([plate, post]), [8, 0, 5]); expect(c.params).toMatchObject({ form: 'Around a post', sides: 48 }); near(added([plate, post], c), 2 * Math.PI * (8 + out(4)) * waste(4));
      const block = on(mk('box', {}, { size: [20, 14, 20] })), w = ops.group([plate, block]), b = fitCutter(cove({ r: 4, form: 'Around a box' }), w, [10, 0, 5]); near(added([plate, block], b), waste(4) * 68 + 2 * Math.PI * out(4) * waste(4)); near(added([plate, block], ops.setParams(b, { r: 5 })), waste(5) * 68 + 2 * Math.PI * out(5) * waste(5));
    });
    it('round the floor of pockets, and their corners', () => {
      const deep = (h: Node) => ops.group([mk('box', {}, { size: [60, 50, 20] }), { ...h, hole: true, pos: [0, 0, 15] }]), round = deep(mk('cylinder', {}, { size: [30, 30, 20] })), square = deep(mk('box', {}, { size: [30, 20, 20] }));
      const c = fitCutter(cove({ r: 4 }), round, [15, 0, 5]); expect(c.params.form).toBe('Floor of a round pocket'); near(added([round], c), 2 * Math.PI * (15 - out(4)) * waste(4));
      expect(added([square], fitCutter(cove({ r: 4, form: 'Floor of a box pocket' }), square, [15, 0, 5]))).toBeGreaterThan(waste(4) * 84);
      const e = ([[0, 10, 5], [15, 0, 5], [15, 10, 10]] as Vec3[]).map(p => fitCutter(cove({ r: 4, steps: 16 }), square, p)), k = fitCutter(cove({ r: 4, steps: 16, form: 'Corner' }), square, [15, 10, 5]); near(added([square], ...e, k), waste(4) * (26 + 16 + 11) + 64 * (1 - Math.PI / 6), 0.02);
    });
    it('fit slanted walls and turned parts', () => {
      const wall = on(mk('wedge', {}, { size: [20, 40, 20] })), q = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.7), turn = (n: Node): Node => { const p = new Vector3(...n.pos).applyQuaternion(q); return { ...n, pos: [p.x, p.y, p.z], quat: [q.x, q.y, q.z, q.w] }; }, two = [turn(plate), turn(wall)], p = new Vector3(10, 0, 5).applyQuaternion(q), whole = ops.group(two);
      const c = fitCutter(cove({ r: 5 }), whole, [p.x, p.y, p.z]); expect(c.params.corner).toBeCloseTo(135, 1); near(volume(ops.group([...two, c])) - volume(whole), 25 * (Math.tan(Math.PI / 8) - Math.PI / 8) * 40, 0.02);
    });
    it('say why a place does not work, and work through commands', () => {
      expect(() => fitCutter(cove(), plate, [30, 0, 5])).toThrow(/outside edge/); expect(() => fitCutter(cove({ form: 'Around a box' }), ops.group([plate, on(mk('cylinder'))]), [10, 0, 5])).toThrow(/box standing/);
      const r = runCommands([], [{ do: 'add', shape: 'box', name: 'P', size: [60, 50, 5] }, { do: 'add', shape: 'cylinder', name: 'Post', size: [16, 16, 20], at: [0, 0, 5], color: '#3aa66a' }, { do: 'edge', target: 'Post', near: [8, 0, 5], cut: 'inside', size: 4 }, { do: 'group', targets: '*' }]); expect(r.results[2]).toMatchObject({ hole: false, color: '#3aa66a' }); expect(volume(r.nodes[0])).toBeGreaterThan(15000 + Math.PI * 64 * 20);
    });
  });
});
