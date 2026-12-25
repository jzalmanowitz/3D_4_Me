import { describe, expect, it } from 'vitest';
import { HELP, runCommands } from '../src/core/commands';
import { guide } from '../src/core/guide';
import { SHAPES } from '../src/core/shapes';

describe('guide for assistants', () => {
  it('names every shape, setting and command, and stays short', () => {
    const g = guide(); for (const s of SHAPES) { const l = g.split('\n').find(x => x.startsWith(`${s.kind} `)); expect(l, s.kind).toBeTruthy(); for (const p of s.params) expect(l).toContain(`${p.key} `); }
    for (const k of Object.values(HELP.commands)) expect(g).toContain(`"do":"${k.do}"`); expect(g.length).toBeLessThan(12_000);
  });
  it('gives advice that works: sunk lettering joins, and a gap can be measured', () => {
    const r = runCommands([], [{ do: 'add', shape: 'box', name: 'Tag', size: [60, 20, 3] }, { do: 'add', shape: 'text', name: 'Words', params: { text: 'HI' }, size: [20, 10, 2], at: [0, 0, 2.5] }, { do: 'group', targets: ['Tag', 'Words'], name: 'Label' }, { do: 'add', shape: 'box', name: 'Mover', size: [10, 10, 10], at: [35.4, 0, 0] }, { do: 'measure', target: 'Label', other: 'Mover' }], []);
    expect(r.nodes).toHaveLength(2); expect(JSON.stringify(r.results[4])).toMatch(/0\.4/);
  });
});
