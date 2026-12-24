import type { Font } from 'opentype.js';
import { parse } from 'opentype.js';

export const FONT_NAMES = ['Rubik Bold', 'Rubik', 'Bitter Bold', 'Pacifico', 'Bangers', 'JetBrains Mono Bold',
  'Unbounded Bold', 'Allo Bold', 'Zalando Sans Expanded Bold', 'Spicy Rice', 'Yatra One', 'Silkscreen', 'MuseoModerno Bold', 'Freeman', 'Bungee', 'VT323'];
const fonts = new Map<string, Font>();
export const registerFont = (name: string, data: ArrayBuffer) => { fonts.set(name, parse(data)); };

export const MAX_TEXT = 500;
/** Characters this font has no drawing for. */
export function missingChars(text: string, fontName: string): string[] { const f = fonts.get(fontName) ?? fonts.values().next().value; return f ? [...new Set(text)].filter(c => c.trim() && !f.charToGlyph(c).index) : []; }
/** Text as closed outlines, with curves flattened. Y points up. */
export function textContours(text: string, fontName: string, spacing: number): [number, number][][] {
  const font = fonts.get(fontName) ?? fonts.values().next().value;
  if (!font) throw new Error('Fonts are not loaded');
  const out: [number, number][][] = [];
  text.split('\n').forEach((line, li) => {
    const path = font.getPath(line, 0, 0, 100, { letterSpacing: spacing / 100 });
    let cur: [number, number][] = [], x = 0, y = 0;
    const put = (a: number, b: number) => { cur.push([a, -b - li * 120]); };
    const end = () => {
      const c = cur.filter((p, i) => { const q = cur[(i + cur.length - 1) % cur.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6; });
      if (c.length > 2) out.push(c); cur = [];
    };
    const N = 8;
    for (const c of path.commands) {
      if (c.type === 'M') { end(); put(c.x, c.y); }
      else if (c.type === 'L') put(c.x, c.y);
      else if (c.type === 'Q') for (let i = 1; i <= N; i++) { const t = i / N, u = 1 - t; put(u * u * x + 2 * u * t * c.x1 + t * t * c.x, u * u * y + 2 * u * t * c.y1 + t * t * c.y); }
      else if (c.type === 'C') for (let i = 1; i <= N; i++) { const t = i / N, u = 1 - t; put(u ** 3 * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x, u ** 3 * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y); }
      else { end(); continue; }
      x = c.x; y = c.y;
    }
    end();
  });
  return out;
}
