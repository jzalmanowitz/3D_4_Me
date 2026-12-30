import { Quaternion, Triangle, Vector3 } from 'three';
import { isReady, isSlow, quickBounds, worldSurface } from './engine';
import { ungroup } from './ops';
import { WORLD, type Node, type Quat, type Vec3 } from './types';

interface Pose { pos: Vec3; quat: Quat; size: Vec3; flip?: boolean }
/**
 * A mark a person drew on the design, with what they want changed there. Points are in world
 * millimetres and belong to `anchor` as it stood at `ref`, so a mark follows its object.
 */
export interface Note {
  id: string; n: number; text: string;
  /** The middle of the mark on the surface, which way that surface faces, and where the camera was from there. */
  pos: Vec3; normal: Vec3; from: Vec3;
  /** The loop as drawn. Empty for a single click. */
  path: Vec3[];
  /** Points on the surface inside the loop. */
  spots: Vec3[];
  /** Everything the mark touches, most first: objects, and the pieces inside groups. */
  ids: string[]; anchor?: string; ref?: Pose;
  done?: boolean; reply?: string;
  /** An explanation in a ready-made design, not a wish. */
  tip?: boolean;
}
export const MAX_NOTES = 50, MAX_NOTE = 500;
const V = (v: Vec3) => new Vector3(...v), arr = (v: Vector3): Vec3 => [v.x, v.y, v.z], r2 = (v: number) => Math.round(v * 100) / 100 || 0;
export const pose = (n: Node): Pose => ({ pos: n.pos, quat: n.quat, size: n.size, ...(n.flip ? { flip: true } : {}) });
const samePose = (a: Pose, b: Pose) => !a.flip === !b.flip && a.pos.every((v, i) => v === b.pos[i]) && a.quat.every((v, i) => v === b.quat[i]) && a.size.every((v, i) => v === b.size[i]);
const holds = (n: Node, id: string): boolean => n.id === id || n.was === id || !!n.children?.some(c => holds(c, id));
const deep = (n: Node, id: string): Node | undefined => { if (n.id === id || n.was === id) return n; for (const c of n.children ?? []) { const x = deep(c, id); if (x) return x; } };

/** Carry a mark along with a change of place, turn or size. */
function carry(note: Note, a: Pose, b: Pose): Note {
  const back = new Quaternion(...a.quat).invert(), on = new Quaternion(...b.quat), turn = (v: Vector3) => { v.applyQuaternion(back); if (!a.flip !== !b.flip) v.x = -v.x; return v; };
  const point = (p: Vec3) => { const v = turn(V(p).sub(V(a.pos))); v.set(...(arr(v).map((x, i) => x * (a.size[i] ? b.size[i] / a.size[i] : 1)) as Vec3)); return arr(v.applyQuaternion(on).add(V(b.pos))); }, way = (p: Vec3) => arr(turn(V(p)).applyQuaternion(on));
  return { ...note, pos: point(note.pos), path: note.path.map(point), spots: note.spots.map(point), normal: way(note.normal), from: way(note.from) };
}
/** Where an object is in the world, also when it is a piece inside a group. */
function placeOf(n: Node, id: string): Pose | undefined {
  if (n.id === id || n.was === id) return pose(n); const i = n.children?.findIndex(c => holds(c, id)) ?? -1; if (i < 0) return undefined;
  const c = n.children![i], kid = ungroup(n)[i]; if (kid.kind !== c.kind) return undefined; return c.id === id || c.was === id ? pose(kid) : placeOf(kid, id);
}
/**
 * Keep a mark on its object after the object was moved, resized, turned, grouped or ungrouped.
 * `before` is the design the mark was last right for: with it, a mark also survives several changes made in one step.
 */
export function follow(note: Note, nodes: Node[], before: Node[] = []): Note {
  const cur = note.anchor && nodes.find(n => n.id === note.anchor);
  if (cur && note.ref) { const b = pose(cur); return samePose(note.ref, b) ? note : { ...carry(note, note.ref, b), ref: b }; }
  for (const id of note.ids) {
    const n = nodes.find(x => x.id === id) ?? nodes.find(x => holds(x, id)); if (!n) continue;
    let m = note;
    // Any piece that is there both before and after shows how things moved.
    for (const k of note.ids) { const old = holds(n, k) && before.find(x => holds(x, k)), a = old && placeOf(old, k), b = a && placeOf(n, k); if (a && b) { if (!samePose(a, b)) m = carry(note, a, b); break; } }
    return { ...m, anchor: n.id, ref: pose(n), ids: note.ids.includes(n.id) ? note.ids : [...note.ids, n.id] };
  }
  return note.anchor ? { ...note, anchor: undefined, ref: undefined } : note;
}

/** Which pieces of a group lie at these surface points, most touched first. */
export function piecesAt(group: Node, points: Vec3[]): string[] {
  const leaves: { id: string; tris: Triangle[]; min: Vec3; max: Vec3 }[] = []; let total = 0;
  const walk = (n: Node) => { ungroup(n).forEach((c, k) => { if (c.kind === 'group') return walk(c); if (isSlow(c) && !isReady(c)) return; const b = quickBounds(c, WORLD), { v, t } = worldSurface(c), at = (i: number) => new Vector3(v[t[i] * 3], v[t[i] * 3 + 1], v[t[i] * 3 + 2]); total += t.length / 3; if (total > 40000 || leaves.length > 300) return; const tris: Triangle[] = []; for (let i = 0; i < t.length; i += 3) tris.push(new Triangle(at(i), at(i + 1), at(i + 2))); leaves.push({ id: n.children![k].id, tris, min: b.min, max: b.max }); }); };
  walk(group); const votes = new Map<string, number>(), q = new Vector3();
  for (const p of points) {
    let best = Infinity, id = ''; const P = V(p);
    for (const l of leaves) { if (Math.hypot(...p.map((x, i) => Math.max(l.min[i] - x, 0, x - l.max[i]))) >= best) continue; for (const t of l.tris) { const d = t.closestPointToPoint(P, q).distanceTo(P); if (d < best - 1e-4) { best = d; id = l.id; } } }
    if (id) votes.set(id, (votes.get(id) ?? 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

const WAYS: [string, Vec3][] = [['top', [0, 0, 1]], ['underside', [0, 0, -1]], ['front', [0, -1, 0]], ['back', [0, 1, 0]], ['left side', [-1, 0, 0]], ['right side', [1, 0, 0]]];
/** A mark in words and numbers, for an assistant. */
export function describeNote(m: Note, nodes: Node[]): Record<string, unknown> {
  const on = nodes.find(n => n.id === m.anchor), label = (n: Node) => `${n.name}${n.hole ? ' (hole)' : ''}`, uniq = (l: string[]) => [...new Set(l)];
  const parts = on?.children ? uniq(m.ids.filter(i => i !== on.id).flatMap(i => { const n = deep(on, i); return n && n.kind !== 'group' ? [label(n)] : []; })) : [], also = uniq(nodes.filter(n => n !== on && m.ids.some(i => holds(n, i))).map(label));
  const way = WAYS.find(([, v]) => v.reduce((s, x, i) => s + x * m.normal[i], 0) > 0.98), at = m.spots.length ? m.spots : [m.pos], lo = [0, 1, 2].map(i => r2(Math.min(...at.map(p => p[i])))), hi = [0, 1, 2].map(i => r2(Math.max(...at.map(p => p[i]))));
  return { mark: m.n, asks: m.text || '(no words: ask the person)', object: on ? label(on) : null, ...(parts.length ? { pieces: parts } : {}), ...(also.length ? { also } : {}), at: m.pos.map(r2), surface: way?.[0] ?? m.normal.map(r2), ...(m.path.length ? { circled: { min: lo, max: hi } } : {}), ...(m.done ? { done: true, ...(m.reply ? { reply: m.reply } : {}) } : {}) };
}

/** Marks from a file, dropping anything that is not one. */
export function readNotes(list: unknown): Note[] {
  if (!Array.isArray(list)) return []; const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite), many = (v: unknown) => Array.isArray(v) && v.length <= 200 && v.every(vec);
  return list.filter(m => m && typeof m.id === 'string' && Number.isInteger(m.n) && vec(m.pos) && vec(m.normal) && vec(m.from) && many(m.path) && many(m.spots) && Array.isArray(m.ids)).slice(0, MAX_NOTES).map(m => {
    const r = m.ref, ok = r && vec(r.pos) && vec(r.size) && Array.isArray(r.quat) && r.quat.length === 4 && r.quat.every(Number.isFinite);
    return { id: m.id, n: m.n, text: String(m.text ?? '').slice(0, MAX_NOTE), pos: m.pos, normal: m.normal, from: m.from, path: m.path, spots: m.spots, ids: m.ids.map(String), ...(ok && typeof m.anchor === 'string' ? { anchor: m.anchor, ref: r } : {}), ...(m.tip ? { tip: true } : {}), ...(m.done ? { done: true } : {}), ...(m.reply ? { reply: String(m.reply).slice(0, MAX_NOTE) } : {}) };
  });
}
