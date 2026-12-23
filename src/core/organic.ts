import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import type { P2 } from './lattice';
import type { Params, Vec3 } from './types';

const num = (p: Params, k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
export const CURVES = ['Hook', 'Wave', 'Scroll'];

/** How sharply each curve bends along its length, and how wide it is. */
const SPINES: Record<string, { bend: (t: number) => number; wide: (t: number) => number }> = {
  Hook: { bend: t => 0.9 + 7.5 * t ** 2.4, wide: t => 0.055 + 0.075 * Math.sin(Math.PI * t ** 0.7) ** 1.3 * (1 - 0.45 * t) },
  Wave: { bend: t => 6.4 * Math.cos(Math.PI * t) + 1.1, wide: t => 0.045 + 0.075 * Math.sin(Math.PI * t) ** 1.5 },
  Scroll: { bend: t => { const u = 2 * t - 1; return 0.6 + 10.5 * Math.sign(u) * Math.abs(u) ** 1.7; }, wide: t => 0.036 + 0.066 * Math.sin(Math.PI * t) ** 2 },
};
/**
 * A drawing curve in the French-curve family. The bend changes steadily along
 * the spine, so every edge runs smoothly from nearly straight to tight.
 */
export function frenchCurve(m: ManifoldToplevel, p: Params, s: Vec3): Manifold {
  const { bend, wide } = SPINES[String(p.style)] ?? SPINES.Hook, curl = num(p, 'curl', 100) / 100, girth = num(p, 'girth', 100) / 100, N = 110, pts: { x: number; y: number; r: number }[] = [];
  let x = 0, y = 0, a = 0; for (let i = 0; i <= N; i++) { const t = i / N; pts.push({ x, y, r: wide(t) * girth }); const h = a + (bend(t) * curl) / N / 2; x += Math.cos(h) / N; y += Math.sin(h) / N; a += (bend(t) * curl) / N; }
  const w = Math.max(...pts.map(q => q.x + q.r)) - Math.min(...pts.map(q => q.x - q.r)), k = s[0] / w;
  const sweep = (from: number, to: number, inset: number): CrossSection | null => {
    const c: CrossSection[] = []; for (let i = from; i <= to; i++) { const q = pts[i], r = q.r * k - inset; if (r > 0.05) { const o = m.CrossSection.circle(r, 72); c.push(o.translate([q.x * k, q.y * k])); o.delete(); } }
    if (c.length < 2) { c.forEach(o => o.delete()); return null; }
    const h = c.slice(1).map((o, i) => m.CrossSection.hull([c[i], o])), u = m.CrossSection.union(h), out = u.simplify(0.004); [...c, ...h, u].forEach(o => o.delete()); return out;
  };
  const rim = num(p, 'rim', 4), windows = Math.round(num(p, 'windows', 3)); let shape = sweep(0, N, 0)!;
  // Openings follow the same spine, with a strut the width of the rim between them.
  for (let i = 0; i < windows; i++) {
    const a = 0.06, span = (0.94 - a) / windows, strut = Math.min(rim / k, span * 0.6), pad = (q: number) => { const c = Math.min(N, Math.max(0, Math.round(q * N))); return Math.max(0, pts[c].r - rim / k); };
    let lo = a + i * span + strut / 2, hi = a + (i + 1) * span - strut / 2; lo += pad(lo); hi -= pad(hi); if (hi - lo < 1 / N) continue;
    const h = sweep(Math.ceil(lo * N), Math.floor(hi * N), rim); if (h) { const d = shape.subtract(h); shape.delete(); h.delete(); shape = d; }
  }
  const out = shape.extrude(s[2]); shape.delete(); return out;
}

export const MUSHROOM_PARTS = ['Whole mushroom', 'Cap and gills', 'Gill disc'];
/** Mushroom: a domed cap over thin blades that fan out from the stem. */
export function mushroom(m: ManifoldToplevel, p: Params, s: Vec3): Manifold {
  const part = String(p.part), disc = part === 'Gill disc', R = (s[0] + s[1]) / 4, H = s[2], n = Math.round(num(p, 'gills', 36)), short = Math.round(num(p, 'short', 1)), wave = num(p, 'wave', 25) / 100,
    // Crowded gills get thinner, so there is always air between them at the rim.
    thin = Math.min(num(p, 'thin', 1), (0.6 * 2 * Math.PI * R) / (n * 2 ** short)), skin = Math.min(num(p, 'skin', 3), H * 0.6), stem = (R * num(p, 'stem', 26)) / 100;
  const S = 96, lathe = (o: P2[]) => m.Manifold.revolve([o], S), free: Manifold[] = [], use = <T extends Manifold>(x: T) => { free.push(x); return x; };
  // Seen from below, each blade is a gently waving strip.
  const strip = (a: number, r0: number, r1: number): P2[] => {
    const L: P2[] = [], Q: P2[] = [], K = 18;
    for (let i = 0; i <= K; i++) { const t = i / K, r = r0 + (r1 - r0) * t, w = wave * Math.min((Math.PI * r) / n, R * 0.12) * Math.sin(r / R * 11 + 0.6) * (r / R), g = (thin / 2) * (disc ? 1 : 1 - 0.25 * t), c = Math.cos(a), d = Math.sin(a); L.push([r * c - (w - g) * d, r * d + (w - g) * c]); Q.push([r * c - (w + g) * d, r * d + (w + g) * c]); }
    return [...Q, ...L.reverse()].reverse();
  };
  const fan: P2[][] = []; for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n, d = (2 * Math.PI) / n; fan.push(strip(a, stem * 0.5, R)); if (short > 0) fan.push(strip(a + d / 2, R * 0.55, R)); if (short > 1) for (const f of [0.25, 0.75]) fan.push(strip(a + d * f, R * 0.76, R)); }
  const plan = m.CrossSection.nonZero(fan); let out: Manifold;
  if (disc) {
    const blades = use(plan.extrude(H)), hub = Math.max(stem, 0.5), prof: P2[] = [[0, 0], [R, 0], [R, skin]];
    for (let i = 1; i <= 24; i++) { const t = i / 24, r = R + (hub - R) * t; prof.push([r, skin + (H - skin) * Math.sin((Math.PI / 2) * Math.min(1, t * 1.25)) ** 0.8]); } prof.push([0, H]);
    out = use(use(blades.intersect(use(lathe(prof)))).add(use(m.Manifold.cylinder(skin, R, R, S))));
    out = use(out.add(use(m.Manifold.cylinder(H, hub, hub, S))));
  } else {
    const whole = part === 'Whole mushroom', capH = whole ? H * 0.42 : H, z0 = H - capH, lip = Math.min(skin * 0.5, capH * 0.2), dome = (r: number, h: number, base: number): P2[] => Array.from({ length: 33 }, (_, i) => { const t = (i / 32) * (Math.PI / 2); return [r * Math.cos(t) ** 0.85, base + h * Math.sin(t)] as P2; }).map((q, i) => (i === 32 ? [0, base + h] : q));
    const full = use(lathe([[0, z0 + capH * 0.12], [stem, z0 + capH * 0.12], [R * 0.7, z0 + capH * 0.02], [R - lip, z0], ...dome(R, capH - lip, z0 + lip)])), hollow = use(lathe([[0, z0 - 1], ...dome(R - skin * 0.8, Math.max(capH - skin, 0.2) + 1, z0 - 1)]));
    const blades = use(use(plan.extrude(capH + 2)).translate([0, 0, z0 - 1]));
    out = use(full.subtract(use(hollow.subtract(blades))));
    // The stem swells at the foot and runs up into the cap.
    const top = z0 + capH * 0.75, prof: P2[] = [[0, whole ? 0 : z0 + capH * 0.12]]; if (whole) for (let i = 0; i <= 28; i++) { const t = i / 28; prof.push([stem * (1 + 0.55 * (1 - t) ** 3 - 0.1 * Math.sin(Math.PI * t)) * (i === 0 ? 0.88 : 1), t * z0]); } else prof.push([stem, z0 + capH * 0.12]); prof.push([stem, top], [0, top]);
    const inside = use(lathe([[0, -1], [R, -1], [R, z0 + lip], ...dome(R, capH - lip, z0 + lip)]));
    out = use(out.add(use(use(lathe(prof)).intersect(inside))));
  }
  plan.delete(); const keep = out; free.forEach(x => { if (x !== keep) x.delete(); }); return keep;
}
