import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import rubikB from '@fontsource/rubik/files/rubik-latin-700-normal.woff?url';
import rubik from '@fontsource/rubik/files/rubik-latin-400-normal.woff?url';
import bitter from '@fontsource/bitter/files/bitter-latin-700-normal.woff?url';
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff?url';
import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff?url';
import mono from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff?url';
import { initEngine } from './core/engine';
import { FONT_NAMES, registerFont } from './core/fonts';

/** The geometry engine and the fonts, for the page and for its worker. */
export async function loadEngine() {
  const [m] = await Promise.all([Module({ locateFile: () => wasmUrl }), ...[rubikB, rubik, bitter, pacifico, bangers, mono].map(async (u, i) => { const r = await fetch(u); if (!r.ok) throw new Error('A font could not be loaded'); registerFont(FONT_NAMES[i], await r.arrayBuffer()); })]);
  m.setup(); initEngine(m);
}
