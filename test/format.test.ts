import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { designName, fromDoc, isDesignFile } from '../src/core/io';
import { volume } from '../src/core/engine';

it('knows design files by their new and old names', () => {
  for (const f of ['Mount.3d4me.json', 'Mount.3d4me', 'Mount.json', 'Mount.3D4ME.JSON']) { expect(isDesignFile(f)).toBe(true); expect(designName(f)).toBe('Mount'); }
  expect(designName('Mount.3d4me (1).json')).toBe('Mount (1)'); expect(designName('v1.2 arm.3d4me.json')).toBe('v1.2 arm'); expect(isDesignFile('Mount.stl')).toBe(false);
});
it('opens the example in the format guide, written by hand', () => {
  const text = readFileSync('docs/FORMAT.md', 'utf8').match(/```json\n([\s\S]*?)```/)![1], { nodes } = fromDoc(JSON.parse(text));
  expect(nodes[0].children!.map(c => c.name)).toEqual(['Plate', 'Bore']);
  const v = 40 * 20 * 5 - Math.PI * 25 * 5; expect(Math.abs(volume(nodes[0]) / v - 1)).toBeLessThan(0.01);
});
