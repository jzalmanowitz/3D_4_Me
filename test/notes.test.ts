import { describe, expect, it } from 'vitest';
import { runCommands } from '../src/core/commands';
import { fromDoc, toDoc } from '../src/core/io';
import { describeNote, follow, piecesAt, pose, readNotes, type Note } from '../src/core/notes';
import * as ops from '../src/core/ops';
import { DEFAULT_SETTINGS, type Node, type Vec3 } from '../src/core/types';

const build = (c: unknown[], from: Node[] = []) => runCommands(from, c, []).nodes;
const mark = (n: Node, pos: Vec3, more: Partial<Note> = {}): Note => ({ id: 'm', n: 1, text: 'Wider', pos, normal: [0, 0, 1], from: [0, -50, 50], path: [], spots: [pos], ids: [n.id], anchor: n.id, ref: pose(n), ...more });
const near = (a: Vec3, b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 4));
const plate = () => build([{ do: 'add', shape: 'box', name: 'Plate', size: [60, 40, 6] }, { do: 'add', shape: 'cylinder', name: 'Bore', size: [10, 10, 10], at: [20, 0, -2], hole: true }, { do: 'add', shape: 'box', name: 'Rib', size: [4, 40, 10], at: [-20, 0, 6] }]);

describe('marks', () => {
  it('stay on their object when it is moved, stretched, turned and mirrored', () => {
    const [box] = build([{ do: 'add', shape: 'box', name: 'Base', size: [40, 20, 10] }]); let m = mark(box, [20, 10, 10], { path: [[18, 10, 10]] });
    const go = (c: unknown, to: number[]) => { nodes = build([c], nodes); m = follow(m, nodes); near(m.pos, to); expect(follow(m, nodes)).toBe(m); }; let nodes = [box];
    go({ do: 'move', target: 'Base', by: [5, 0, 1] }, [25, 10, 11]); go({ do: 'move', target: 'Base', by: [-5, 0, -1] }, [20, 10, 10]); go({ do: 'change', target: 'Base', size: [80, 20, 30] }, [40, 10, 30]); near(m.path[0], [36, 10, 30]);
    go({ do: 'turn', target: 'Base', axis: 'z', degrees: 90 }, [-10, 40, 30]); near(m.from, [50, 0, 50]); go({ do: 'turn', target: 'Base', axis: 'z', degrees: -90 }, [40, 10, 30]); go({ do: 'mirror', target: 'Base', axis: 'x' }, [-40, 10, 30]);
  });
  it('survive grouping, moving the group, ungrouping, deleting and undo', () => {
    const start = plate(), bore = start[1]; let m = mark(bore, [20, 0, 6]); const at = (n: Node[]) => { m = follow(m, n); return n; };
    let n = at(build([{ do: 'group', targets: 'all', name: 'Bracket' }], start)); expect(m.anchor).toBe(n[0].id); expect(describeNote(m, n)).toMatchObject({ mark: 1, asks: 'Wider', object: 'Bracket', pieces: ['Bore (hole)'], at: [20, 0, 6], surface: 'top' });
    n = at(build([{ do: 'move', target: 'Bracket', by: [0, 0, 10] }], n)); near(m.pos, [20, 0, 16]); n = at(build([{ do: 'ungroup', target: 'Bracket' }], n)); expect(describeNote(m, n).object).toBe('Bore (hole)'); n = at(build([{ do: 'move', target: 'Bore', by: [1, 0, 0] }], n)); near(m.pos, [21, 0, 16]);
    at(build([{ do: 'delete', target: 'Bore' }], n)); expect(describeNote(m, []).object).toBeNull(); near(m.pos, [21, 0, 16]); at(n); expect(describeNote(m, n).object).toBe('Bore (hole)');
  });
  it('follow their piece through many changes made in one step', () => {
    const g = build([{ do: 'group', targets: 'all', name: 'Bracket' }], plate()), rib = g[0].children![2].id; let m = follow(mark(g[0], [-20, 0, 16], { ids: [g[0].id, rib] }), g);
    const n = build([{ do: 'ungroup', target: 'Bracket' }, { do: 'change', target: 'Bore', size: [6, 6, 10] }, { do: 'group', targets: 'all', name: 'Bracket' }, { do: 'move', target: 'Bracket', by: [0, 0, 10] }], g); m = follow(m, n, g); near(m.pos, [-20, 0, 26]); expect(describeNote(m, n)).toMatchObject({ object: 'Bracket', pieces: ['Rib'] });
    m = follow(m, g, n); near(m.pos, [-20, 0, 16]);
    const o = build([{ do: 'group', targets: ['Bracket', 'Cap'], name: 'Whole' }, { do: 'turn', target: 'Whole', axis: 'z', degrees: 180 }], build([{ do: 'add', shape: 'box', name: 'Cap', size: [60, 40, 2], at: [0, 0, 30] }], g)); near(follow(m, o, g).pos, [20, 0, 16]);
  });
  it('know which pieces of a group they touch', () => {
    const [g] = build([{ do: 'group', targets: 'all', name: 'Bracket' }, { do: 'turn', target: 'Bracket', axis: 'z', degrees: 90 }], plate()), id = (name: string) => g.children!.find(c => c.name === name)!.id;
    const c = g.pos, turned = (x: number, y: number, z: number): Vec3 => [c[0] - (y - 0), c[1] + x, z]; expect(piecesAt(g, [turned(25, 0, 3), turned(15, 0, 3), turned(-10, 5, 6)])).toEqual([id('Bore'), id('Plate')]); expect(piecesAt(g, [turned(-20, 3, 16)])).toEqual([id('Rib')]);
    const outer = ops.group([g, ...build([{ do: 'add', shape: 'sphere', name: 'Knob', size: [8, 8, 8], at: [0, 60, 0] }])]); expect(piecesAt(outer, [turned(-20, 3, 16)])).toEqual([id('Rib')]);
  });
  it('are saved with the design, and nonsense in a file is ignored', () => {
    const n = plate(), m = mark(n[0], [0, 0, 6], { done: true, reply: 'Done it' }), d = JSON.parse(JSON.stringify(toDoc(n, DEFAULT_SETTINGS, [m]))); expect(fromDoc(d).notes).toEqual([m]); expect(toDoc(n, DEFAULT_SETTINGS)).not.toHaveProperty('notes'); expect(fromDoc({ ...d, notes: undefined }).notes).toEqual([]);
    for (const bad of [null, 'x', {}, [null], [{ ...m, pos: [1, 2] }], [{ ...m, path: [['a', 0, 0]] }], [{ ...m, ids: 3 }], [{ ...m, from: [1, null, 2] }]]) expect(readNotes(bad)).toEqual([]); expect(readNotes([{ ...m, text: 'x'.repeat(900), ref: { pos: 1 } }])[0]).toMatchObject({ text: 'x'.repeat(500) });
  });
  it('list everything a loop covers, with its size', () => {
    const n = plate(), m = mark(n[0], [0, 0, 6], { path: [[0, 0, 6], [1, 0, 6], [1, 1, 6]], spots: [[-20, 3, 16], [-10, -4, 6]], ids: [n[0].id, n[2].id], text: '' }); expect(describeNote(m, n)).toMatchObject({ object: 'Plate', also: ['Rib'], circled: { min: [-20, -4, 6], max: [-10, 3, 16] } }); expect(String(describeNote(m, n).asks)).toMatch(/ask the person/);
  });
});
