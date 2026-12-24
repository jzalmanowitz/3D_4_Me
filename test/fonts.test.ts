import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { bounds, localSolid, volume } from '../src/core/engine';
import { FONT_NAMES, missingChars, registerFont } from '../src/core/fonts';
import * as ops from '../src/core/ops';
import { shapeDef } from '../src/core/shapes';
import { WORLD } from '../src/core/types';

// The same files the page loads, in the same order.
const files = [...fs.readFileSync('src/load.ts', 'utf8').matchAll(/from '(@fontsource\/[^']+\.woff)\?url'/g)].map(m => m[1]);
beforeAll(() => { files.forEach((f, i) => { const d = fs.readFileSync(`node_modules/${f}`); registerFont(FONT_NAMES[i], d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer); }); });
const text = (font: string, t: string) => ops.setParams(ops.createNode(shapeDef('text')!), { font, text: t });

describe('fonts', () => {
  it('has one file for each name, and each name matches its file', () => { expect(files).toHaveLength(FONT_NAMES.length); FONT_NAMES.forEach((n, i) => expect(files[i].split('/')[1].replace(/-/g, ''), n).toBe(n.replace(/ Bold$/, '').replace(/ /g, '').toLowerCase())); });
  for (const font of FONT_NAMES) it(`${font} makes solid letters`, () => {
    const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?&+-'; expect(missingChars(all, font)).toEqual([]);
    const n = text(font, all), b = bounds(n, WORLD); expect(localSolid(n).status()).toBe('NoError'); expect(b.max[2] - b.min[2]).toBeCloseTo(4, 3);
    // An O has a hole through it and an I does not.
    expect(localSolid(text(font, 'O')).genus()).toBe(1); expect(localSolid(text(font, 'I')).genus()).toBeLessThanOrEqual(0);
  });
  it('draws a different word in every font', () => { expect(new Set(FONT_NAMES.map(f => { const n = text(f, 'Hello'); return `${n.size[0].toFixed(3)} ${volume(n).toFixed(2)}`; })).size).toBe(FONT_NAMES.length); });
});
