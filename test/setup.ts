import fs from 'node:fs';
import Module from 'manifold-3d';
import { initEngine } from '../src/core/engine';
import { registerFont } from '../src/core/fonts';
const m = await Module(); m.setup(); initEngine(m);
const f = fs.readFileSync('node_modules/@fontsource/rubik/files/rubik-latin-700-normal.woff');
registerFont('Rubik Bold', f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer);
