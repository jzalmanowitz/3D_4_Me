import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import rubikB from '@fontsource/rubik/files/rubik-latin-700-normal.woff?url';
import rubik from '@fontsource/rubik/files/rubik-latin-400-normal.woff?url';
import bitter from '@fontsource/bitter/files/bitter-latin-700-normal.woff?url';
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff?url';
import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff?url';
import mono from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff?url';
import unbounded from '@fontsource/unbounded/files/unbounded-latin-700-normal.woff?url';
import allo from '@fontsource/allo/files/allo-latin-700-normal.woff?url';
import zalandosansexpanded from '@fontsource/zalando-sans-expanded/files/zalando-sans-expanded-latin-700-normal.woff?url';
import spicyrice from '@fontsource/spicy-rice/files/spicy-rice-latin-400-normal.woff?url';
import yatraone from '@fontsource/yatra-one/files/yatra-one-latin-400-normal.woff?url';
import silkscreen from '@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff?url';
import museomoderno from '@fontsource/museomoderno/files/museomoderno-latin-700-normal.woff?url';
import freeman from '@fontsource/freeman/files/freeman-latin-400-normal.woff?url';
import bungee from '@fontsource/bungee/files/bungee-latin-400-normal.woff?url';
import vt323 from '@fontsource/vt323/files/vt323-latin-400-normal.woff?url';
import { initEngine } from './core/engine';
import { FONT_NAMES, registerFont } from './core/fonts';

/** The geometry engine and the fonts, for the page and for its worker. */
export async function loadEngine() {
  const [m] = await Promise.all([Module({ locateFile: () => wasmUrl }), ...[rubikB, rubik, bitter, pacifico, bangers, mono, unbounded, allo, zalandosansexpanded, spicyrice, yatraone, silkscreen, museomoderno, freeman, bungee, vt323].map(async (u, i) => { const r = await fetch(u); if (!r.ok) throw new Error('A font could not be loaded'); registerFont(FONT_NAMES[i], await r.arrayBuffer()); })]);
  m.setup(); initEngine(m);
}
