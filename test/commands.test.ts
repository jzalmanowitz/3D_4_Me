import { describe, expect, it } from 'vitest';
import { HELP, runCommands, type Command } from '../src/core/commands';
import { volume } from '../src/core/engine';
import type { Node } from '../src/core/types';
const run = (c: unknown, n: Node[] = []) => runCommands(n, c), last = (r: ReturnType<typeof run>) => r.results.at(-1) as Record<string, any>;

describe('commands', () => {
  it('builds a bracket with exact measurements', () => {
    const r = run([{ do: 'add', shape: 'box', name: 'Base', size: [40, 30, 10] }, { do: 'add', shape: 'cylinder', name: 'Hole', size: [6, 6, 12], at: [10, 0, -1], hole: true }, { do: 'copy', target: 'Hole', by: [-20, 0, 0] }, { do: 'group', targets: 'all', name: 'Bracket' }]);
    expect(r.nodes.length).toBe(1); expect(last(r)).toMatchObject({ name: 'Bracket', size: [40, 30, 10], at: [0, 0, 0], parts: ['Base (box)', 'Hole (hole)', 'Hole 2 (hole)'] }); expect(volume(r.nodes[0]) / (12000 - 2 * Math.PI * 9 * 10)).toBeCloseTo(1, 3);
  });
  it('places by centre and lowest point, even when turned', () => {
    expect(last(run({ do: 'add', shape: 'wedge', size: [10, 20, 30], rotation: [90, 0, 45], at: [5, 6, 7] })).at).toEqual([5, 6, 7]);
    expect(last(run([{ do: 'add', shape: 'box', name: 'a', at: [5, 6, 7] }, { do: 'change', target: 'a', size: [1, 2, 3] }]))[0]).toMatchObject({ at: [5, 6, 7], size: [1, 2, 3] });
  });
  it('accepts every documented example', () => {
    const names = ['Base', 'Screw hole', 'Peg', 'A', 'B'], base = run(names.map((name, i) => ({ do: 'add', shape: 'box', name, at: [i * 15, 0] }))).nodes;
    for (const c of Object.values(HELP.commands)) { const x = JSON.parse(JSON.stringify(c)) as Command; if (x.do === 'group') x.mode = 'join'; if (x.do === 'align') { x.to = 'centre'; x.with = 'A'; } if (x.do === 'measure') x.other = 'B'; const n = x.do === 'ungroup' ? run({ do: 'group', targets: ['A', 'B'], name: 'Bracket' }, base).nodes : base; expect(() => run(x, n), JSON.stringify(x)).not.toThrow(); }
  });
  it('measures gaps and overlaps', () => {
    const n = run([{ do: 'add', shape: 'box', name: 'a' }, { do: 'add', shape: 'box', name: 'b', at: [25, 0] }, { do: 'add', shape: 'box', name: 'c', at: [10, 0] }]).nodes;
    expect(last(run({ do: 'measure', target: 'a', other: 'b' }, n))).toMatchObject({ overlap: false, gap: 5, centre_to_centre: [25, 0, 0] }); expect(last(run({ do: 'measure', target: 'a', other: 'c' }, n))).toMatchObject({ overlap: true, overlap_mm3: 4000 });
  });
  it('measures threads quickly, near and far', () => {
    const std = { std: 'Metric (straight)', metric: 'M20' }, n = run([{ do: 'add', shape: 'malethread', name: 'bolt', params: std }, { do: 'add', shape: 'femalethread', name: 'nut', params: std, at: [500, 0] }]).nodes, t = performance.now(), far = last(run({ do: 'measure', target: 'bolt', other: 'nut' }, n)).gap;
    expect(far).toBeGreaterThan(460); expect(far).toBeLessThan(475); expect(last(run([{ do: 'move', target: 'nut', by: [-460, 0, 0] }, { do: 'measure', target: 'bolt', other: 'nut' }], n)).gap).toBeLessThan(15); expect(performance.now() - t).toBeLessThan(4000);
  });
  it('explains mistakes and changes nothing', () => {
    const n = run([{ do: 'add', shape: 'box', name: 'a' }, { do: 'add', shape: 'box', name: 'a' }, { do: 'add', shape: 'box', name: 'L', locked: true }]).nodes, bad = (c: unknown, m: RegExp) => expect(() => run(c, n)).toThrow(m);
    bad([{ do: 'delete', target: 'all' }], /locked/); bad([{ do: 'add', shape: 'cone' }, { do: 'zap' }], /Command 2 \(zap\).*Unknown command.*Nothing was changed/); bad({ do: 'move', target: 'a', by: [1, 0, 0] }, /2 objects are called/); bad({ do: 'move', target: 'q', by: [1, 0, 0] }, /no object "q"/);
    bad({ do: 'add', shape: 'blob' }, /Shapes: box/); bad({ do: 'add', shape: 'box', colour: 1 }, /does not take "colour"/); bad({ do: 'add', shape: 'box', size: [0, 1, 1] }, /0\.01/); bad({ do: 'add', shape: 'box', size: ['5', 1, 1] }, /3 numbers/); bad({ do: 'add', shape: 'gear', params: { teeth: 9999 } }, /5 to 80/); bad({ do: 'constructor' }, /Unknown command/); bad('hi', /needs a "do"/); expect(n.length).toBe(3);
  });
});
