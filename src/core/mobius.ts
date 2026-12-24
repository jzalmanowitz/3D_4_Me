import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Params, Vec3 } from './types';

const num = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
/** Points across the band and through its thickness: twisted faces are curved, so they need a few. */
const ACROSS = 8, LOOP = 2 * (ACROSS + 1);

/** Corners of a flat bar carried round a ring of radius R, turning by half a turn `twists` times. */
function points(p: Params, R: number, w: number, t: number): Float32Array {
  const N = Math.round(num(p, 'steps', 120)), k = Math.round(num(p, 'twists', 1)), v = new Float32Array(N * LOOP * 3); let o = 0;
  for (let i = 0; i < N; i++) {
    const a = (i * 2 * Math.PI) / N, turn = (k * a) / 2, c = Math.cos(turn), s = Math.sin(turn);
    for (let j = 0; j < LOOP; j++) {
      // The second half of the loop is the first half turned by 180 degrees, so the ends meet exactly.
      const f = j <= ACROSS ? 1 : -1, x = f * w * ((j % (ACROSS + 1)) / ACROSS - 0.5), y = (-f * t) / 2, r = R + x * c - y * s;
      v[o++] = r * Math.cos(a); v[o++] = r * Math.sin(a); v[o++] = x * s + y * c;
    }
  }
  return v;
}
function extent(v: Float32Array): Vec3 {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  v.forEach((x, i) => { lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); });
  return [0, 1, 2].map(i => hi[i] - lo[i]) as Vec3;
}
/** The band that is `width` across from side to side. It is kept narrow enough to leave the middle open. */
export function mobiusBand(p: Params, width: number) {
  const w = Math.min(num(p, 'band', 14), width * 0.42), t = Math.min(num(p, 'thick', 3), w); let R = (width - w) / 2, v = points(p, R, w, t);
  for (let i = 0; i < 12; i++) { const off = width - extent(v)[0]; if (Math.abs(off) < 1e-4) break; R += off / 2; v = points(p, R, w, t); }
  return { R, w, t, v, size: extent(v) };
}
export function mobius(m: ManifoldToplevel, p: Params, s: Vec3): Manifold {
  const { v } = mobiusBand(p, s[0]), N = v.length / 3 / LOOP, shift = (Math.round(num(p, 'twists', 1)) % 2) * (LOOP / 2), tri = new Uint32Array(N * LOOP * 6); let o = 0;
  for (let i = 0; i < N; i++) {
    const last = i === N - 1, next = last ? 0 : i + 1, at = (j: number) => next * LOOP + ((j + (last ? shift : 0)) % LOOP);
    // Splitting every face the same way would shave a little off a twisted band, so the splits take turns.
    for (let j = 0; j < LOOP; j++) { const j2 = (j + 1) % LOOP, a = i * LOOP + j, b = i * LOOP + j2, c = at(j), d = at(j2); tri.set((i + j) % 2 ? [a, c, d, a, d, b] : [a, c, b, c, d, b], o); o += 6; }
  }
  return new m.Manifold(new m.Mesh({ numProp: 3, vertProperties: v, triVerts: tri }));
}
