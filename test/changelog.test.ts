import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { expect, it } from 'vitest';

const notes = (v: string) => execFileSync('node', ['scripts/notes.mjs', v], { encoding: 'utf8', stdio: 'pipe' });
it('has release notes for this version, and only this version', () => {
  const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8')), n = notes(`v${version}`);
  expect(n).toMatch(/^- \S/); expect(n).not.toMatch(/^## /m); expect(n).toContain(`3d_4_me:${version}`); expect(() => notes('0.0.0')).toThrow();
});
