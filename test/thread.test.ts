import { describe, expect, it, vi } from 'vitest';
import { localSolid, volume, worldSolid } from '../src/core/engine';
import * as ops from '../src/core/ops';
import { shapeDef } from '../src/core/shapes';
import { PIPE_SIZES, spec, STANDARDS } from '../src/core/thread';
import { WORLD, type Node, type Params } from '../src/core/types';

const mk = (k: string, params: Params = {}) => ops.setParams(ops.createNode(shapeDef(k)!), params), pieces = (n: Node) => { const d = localSolid(n).decompose(), k = d.length; d.forEach(x => x.delete()); return k; };

vi.setConfig({ testTimeout: 40_000 });
describe('threads', () => {
  it('matches published pitch diameters', () => {
    // ASME B1.20.1 E0 and E1 in inches.
    const s = spec({ std: STANDARDS[0], pipe: '1/2' }); expect(s.tip / 25.4).toBeCloseTo(0.75843, 5); expect(s.mouth / 25.4).toBeCloseTo(0.77843, 5);
    const b = spec({ std: STANDARDS[2], pipe: '1/2' }); expect(b.tip + 2 * b.crest).toBeCloseTo(20.955, 3); expect(b.tip - 2 * b.root).toBeCloseTo(18.631, 2);
  });
  for (const std of STANDARDS) it(`${std}: male and female are solid and screw together`, () => {
    for (const [i, pipe] of PIPE_SIZES.entries()) {
      const size: Params = std === STANDARDS[3] ? { metric: ['M4', 'M8', 'M10', 'M20', 'M36'][i % 5] } : { pipe }, s = spec({ std, ...size }), m = mk('malethread', { std, ...size }), f = mk('femalethread', { std, ...size });
      expect(pieces(m)).toBe(1); expect(pieces(f)).toBe(1); expect(localSolid(m).genus()).toBe(0); expect(localSolid(f).genus()).toBe(1);
      // Turn the female upside down over the male, tip in by hand-tight length (or half way), at the matching angle.
      const depth = s.taper ? (s.mouth - s.tip) / s.taper : m.size[2] / 3, over = ops.rotateAbout(f, ops.frameAxis(WORLD, 0), Math.PI, f.pos), z = m.size[2] - depth;
      // Where each thread's crest crosses angle 0 tells exactly how far to turn the female one.
      const Z = z + f.size[2] / 2, crest = Z + 1 + f.size[2] / 2, turn = (360 * (crest - 6 + 0.01)) / s.pitch, M = worldSolid(m), F = worldSolid({ ...over, pos: [0, 0, Z] });
      const [best, worst] = [turn, turn + 180].map(a => { const g = F.rotate([0, 0, a % 360]), x = M.intersect(g), v = x.volume(); g.delete(); x.delete(); return v; }); M.delete(); F.delete();
      const full = Math.PI * s.tip * depth * s.crest; expect(best / full, `${pipe} best ${best} worst ${worst}`).toBeLessThan(0.02); expect(worst / full, pipe).toBeGreaterThan(0.2);
    }
  });
  it('keeps true width when resized and cuts a threaded hole', () => {
    const m = mk('malethread'), r = ops.resize(m, [99, 99, 40], [0, 0, 1]); expect(r.size[2]).toBe(40); expect(r.size[0]).toBeLessThan(35);
    const c = mk('femalethread', { form: 'Hole cutter' }); expect(c.hole).toBe(true); const b = mk('box'), block = { ...b, size: [40, 40, 30] as [number, number, number], pos: [0, 0, 15] as [number, number, number] }, top = ops.translate(c, [0, 0, 31 - c.size[2]]), g = ops.group([block, top]); expect(volume(g)).toBeLessThan(48000 - 3000); expect(g.size).toEqual([40, 40, 30]);
  });
});
