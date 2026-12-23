import type { Manifold } from 'manifold-3d';
import { Euler, Quaternion } from 'three';
import { bounds, boundsOf, volume, worldSolid } from './engine';
import { CORNER, FORMS, INSIDE_FORMS } from './cutter';
import { fitCutter, touching } from './edges';
import { MAX_TEXT, missingChars } from './fonts';
import * as ops from './ops';
import { shapeDef, SHAPES, SKETCH } from './shapes';
import { DEFAULT_TEXTURE, PATTERN_NAMES, PLACES } from './texture';
import { FINISHES, WORLD, type Node, type Params, type Texture, type Vec3 } from './types';

/**
 * Text commands for scripts and AI assistants. Pure: takes a node list and
 * returns a new one, so a failing batch changes nothing.
 */
export type Command = { do: string } & Record<string, unknown>;
export interface Outcome { nodes: Node[]; selection: string[] | null; results: unknown[] }
const r2 = (v: number) => { const x = Math.round(v * 1000) / 1000; return x === 0 ? 0 : x; };
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const FIELDS = ['name', 'size', 'at', 'rotation', 'color', 'hole', 'params', 'texture', 'finish', 'locked', 'hidden'];
const KEYS: Record<string, string[]> = {
  list: [], add: ['shape', 'outline', ...FIELDS], change: ['target', ...FIELDS], move: ['target', 'by'], turn: ['target', 'axis', 'degrees'],
  group: ['targets', 'name', 'mode', 'color'], ungroup: ['target'], copy: ['target', 'by', 'times', 'name'], delete: ['target'], select: ['target'],
  align: ['targets', 'axis', 'to', 'with'], mirror: ['target', 'axis'], drop: ['target'], measure: ['target', 'other'],
  edge: ['target', 'near', 'cut', 'size', 'form', 'name', 'params'],
};
const MAX_AT = 10_000;
/** Nothing useful is more than ten metres away, and the view and exports lose precision out there. */
const inReach = (n: Node): Node => { if (n.pos.some(v => !(Math.abs(v) <= MAX_AT))) throw new Error(`"${n.name}" would be too far away. Keep positions within ${MAX_AT} mm of the centre`); return n; };
let shapeHelp: Record<string, { size: number[]; params: Record<string, unknown> }> | undefined;
export const HELP = {
  about: 'Send one command or a list. A list is all-or-nothing and is one undo step. Lengths are mm, angles are degrees, Z is up and the plane is z=0.',
  target: 'An object id or its exact name. Most commands also take a list, or "selected", or "all" ("*" means the same).',
  at: '[x, y, z]: x and y are the centre of the object, z is its lowest point. Leave z out to rest it on the plane.',
  commands: {
    list: { do: 'list' },
    add: { do: 'add', shape: 'box', name: 'Base', size: [40, 30, 10], at: [0, 0, 0], rotation: [0, 0, 0], color: '#2d9cdb', hole: false, params: { radius: 2 } },
    'add outline': { do: 'add', shape: 'sketch', outline: [[[0, 0], [30, 0], [0, 20]]], size: [30, 20, 5] },
    change: { do: 'change', target: 'Base', size: [50, 30, 10], color: '#3aa66a' }, move: { do: 'move', target: 'Base', by: [5, 0, 0] }, turn: { do: 'turn', target: 'Base', axis: 'z', degrees: 45 },
    group: { do: 'group', targets: ['Base', 'Screw hole'], name: 'Bracket', mode: 'join (default: solids join, holes cut) or overlap (keep the shared part)' }, ungroup: { do: 'ungroup', target: 'Bracket' },
    copy: { do: 'copy', target: 'Peg', by: [10, 0, 0], times: 4 }, delete: { do: 'delete', target: 'Peg' }, select: { do: 'select', target: 'Base' },
    align: { do: 'align', targets: ['A', 'B'], axis: 'x', to: 'min, centre or max', with: 'optional object that stays put' }, mirror: { do: 'mirror', target: 'Base', axis: 'x' }, drop: { do: 'drop', target: 'Base' },
    edge: { do: 'edge', target: 'Base', near: [10, 0, 20], cut: 'fillet', size: 2, name: 'Round front' },
    measure: { do: 'measure', target: 'A', other: 'B (optional: gives the gap and whether they overlap)' },
  },
  tips: ['A hole only cuts once it is grouped with a solid.', 'Make holes poke out past the surface they cut (e.g. 1 mm each side) so no thin skin is left.', 'Give objects names so later commands can find them.', 'To pattern any shape with voronoi, delaunay or honeycomb, put the panel over it and group with mode overlap.', 'For a threaded hole in your own part: add femalethread with form "Hole cutter", leave its top 1 mm above the surface, and group it with the part. Threads keep their true width; only height can be set.', `To round or bevel an edge use edge: it finds the edge of the target nearest to "near", and adds a fillet or chamfer cutter (a hole) that fits it. Full circles are recognised. Then group the cutters with the part. Set form to "Top of a box" for all four sides of a face at once, or "${CORNER}" to finish a corner where three rounded edges meet.`, 'To strengthen an inside corner use edge with cut "inside": it adds a solid that fills the corner nearest to "near". Parts that touch the target are taken into account, so it works for a post standing on a plate before they are grouped. Set form to "Around a box" for all sides of a box at once, and params: {style: "Slanted"} for a flat brace.'],
  texture: { about: 'Raised or carved surface patterns. They are real geometry, so they are in the STL and they print. Use with add or change; texture: null removes it.', example: { do: 'change', target: 'Grip', texture: { pattern: 'Knurl', depth: 0.8, scale: 4, on: 'Sides', carve: false } }, patterns: PATTERN_NAMES.filter(p => p !== 'Picture'), on: PLACES, scale: 'mm per repeat, 0.5 to 200', depth: 'mm, 0.05 to 20', tip: 'For a 0.4 mm nozzle use scale 2 or more and depth 0.4 or more. A picture can only be added by hand in the side panel.' },
  finish: `Screen look only, never in the STL: ${FINISHES.join(', ')}`,
  /** Worked out on first use: some starting sizes follow the text or the thread standard. */
  get shapes(): Record<string, { size: number[]; params: Record<string, unknown> }> { return (shapeHelp ??= Object.fromEntries(SHAPES.map(s => [s.kind, { size: ops.createNode(s).size.map(r2), params: Object.fromEntries(s.params.map(p => [p.key, p.options ? p.options : p.type === 'text' ? 'text' : `${p.min} to ${p.max}, default ${p.def}`])) }]))); },
};

export function describe(n: Node): Record<string, unknown> {
  const b = bounds(n, WORLD), e = new Euler().setFromQuaternion(new Quaternion(...n.quat), 'ZYX');
  const o: Record<string, unknown> = { id: n.id, name: n.name, shape: n.kind, hole: n.hole, color: n.color, size: n.size.map(r2), at: [r2((b.min[0] + b.max[0]) / 2), r2((b.min[1] + b.max[1]) / 2), r2(b.min[2])],
    rotation: [e.x, e.y, e.z].map(v => r2((v * 180) / Math.PI)), min: b.min.map(r2), max: b.max.map(r2), volume_mm3: r2(volume(n)) };
  if (n.kind !== 'sketch' && Object.keys(n.params).length) o.params = n.params;
  if (n.texture) { const { image: _, ...t } = n.texture; o.texture = t; }
  if (n.finish) o.finish = n.finish;
  if (n.locked) o.locked = true; if (n.hidden) o.hidden = true; if (n.children) o.parts = n.children.map(c => `${c.name} (${c.hole ? 'hole' : c.kind})`);
  return o;
}
const vec = (v: unknown, what: string, min = 3): number[] => { if (!Array.isArray(v) || v.length < min || v.length > 3 || !v.every(isNum)) throw new Error(`"${what}" must be a list of ${min === 3 ? '3' : '2 or 3'} numbers`); return v; };
const axisOf = (v: unknown) => { const i = ['x', 'y', 'z'].indexOf(String(v).toLowerCase()); if (i < 0) throw new Error('"axis" must be x, y or z'); return i; };

function place(n: Node, at: number[]): Node { const b = bounds(n, WORLD); return ops.translate(n, [at[0] - (b.min[0] + b.max[0]) / 2, at[1] - (b.min[1] + b.max[1]) / 2, (at[2] ?? 0) - b.min[2]]); }
function applyFields(n: Node, c: Command, isNew: boolean): Node {
  const was = describe(n).at as number[];
  if (c.name !== undefined) { if (typeof c.name !== 'string' || !c.name.trim()) throw new Error('"name" must be text'); if (/^(all|selected|\*)$/i.test(c.name.trim())) throw new Error(`"${c.name.trim()}" is a command word. Choose another name`); n = { ...n, name: c.name.trim().slice(0, 80) }; }
  if (c.color !== undefined) { if (!/^#[0-9a-f]{6}$/i.test(String(c.color))) throw new Error('"color" must look like #2d9cdb'); n = { ...n, color: String(c.color).toLowerCase(), ...(n.kind === 'group' ? { multicolor: false } : {}) }; }
  for (const k of ['hole', 'locked', 'hidden'] as const) if (c[k] !== undefined) { if (typeof c[k] !== 'boolean') throw new Error(`"${k}" must be true or false`); n = { ...n, [k]: c[k] }; }
  if (c.params !== undefined) {
    const defs = shapeDef(n.kind)?.params ?? [], p: Params = {};
    for (const [k, v] of Object.entries(c.params as object)) {
      const d = defs.find(x => x.key === k); if (!d) throw new Error(`${n.kind} has no setting "${k}". It has: ${defs.map(x => x.key).join(', ') || 'none'}`);
      if (d.options ? !d.options.includes(v) : d.type === 'text' ? typeof v !== 'string' : !isNum(v) || v < d.min! || v > d.max!) throw new Error(`"${k}" must be ${d.options ? `one of: ${d.options.join(', ')}` : d.type === 'text' ? 'text' : `a number from ${d.min} to ${d.max}`}`);
      if (d.type === 'text' && v.length > MAX_TEXT) throw new Error(`"${k}" can be at most ${MAX_TEXT} characters`);
      p[k] = d.type === 'int' ? Math.round(v) : v;
    }
    if (n.kind === 'text') { const t = { ...n.params, ...p }, gone = missingChars(String(t.text), String(t.font)); if (gone.length) throw new Error(`The font ${t.font} cannot draw: ${gone.slice(0, 20).join(' ')}`); }
    n = ops.setParams(n, p); if (c.hole !== undefined) n = { ...n, hole: !!c.hole };
  }
  if (c.finish !== undefined) { if (!FINISHES.includes(String(c.finish))) throw new Error(`"finish" must be one of: ${FINISHES.join(', ')}`); n = { ...n, finish: String(c.finish) }; }
  if (c.texture === null) n = { ...n, texture: undefined };
  else if (c.texture !== undefined) {
    const t = c.texture as Texture, was = n.texture ?? DEFAULT_TEXTURE; if (typeof t !== 'object') throw new Error('"texture" must be a set of options, or null to remove it');
    for (const k of Object.keys(t)) if (!['pattern', 'depth', 'scale', 'on', 'carve', 'invert', 'fit'].includes(k)) throw new Error(`"texture" does not take "${k}". It takes: pattern, depth, scale, on, carve, invert, fit`);
    const next = { ...was, ...t }; if (!PATTERN_NAMES.includes(next.pattern) || (next.pattern === 'Picture' && !next.image)) throw new Error(`"pattern" must be one of: ${PATTERN_NAMES.filter(p => p !== 'Picture').join(', ')}`);
    if (!PLACES.includes(next.on)) throw new Error(`"on" must be one of: ${PLACES.join(', ')}`); if (!isNum(next.depth) || next.depth < 0.05 || next.depth > 20) throw new Error('"depth" must be a number from 0.05 to 20'); if (!isNum(next.scale) || next.scale < 0.5 || next.scale > 200) throw new Error('"scale" must be a number from 0.5 to 200');
    n = { ...n, texture: { ...next, carve: !!next.carve, invert: !!next.invert, fit: !!next.fit } };
  }
  if (c.size !== undefined) { const s = vec(c.size, 'size'); if (s.some(v => v < 0.01 || v > 10000)) throw new Error('Every size must be from 0.01 to 10000 mm'); n = { ...n, size: ops.sized(n, s as Vec3, null) }; }
  if (c.rotation !== undefined) { const [x, y, z] = vec(c.rotation, 'rotation').map(v => (v * Math.PI) / 180), q = new Quaternion().setFromEuler(new Euler(x, y, z, 'ZYX')); n = { ...n, quat: [q.x, q.y, q.z, q.w] }; }
  // Resizing or turning keeps the object where it stood unless told otherwise.
  if (c.at !== undefined) n = place(n, vec(c.at, 'at', 2)); else if (isNew || c.size !== undefined || c.rotation !== undefined || (c.params !== undefined && !shapeDef(n.kind)?.anchor)) n = place(n, was);
  return n;
}

/** Looks close by first and only then further out: a wide search compares every triangle with every other. */
function minGap(a: Manifold, b: Manifold): number {
  const p = a.boundingBox(), q = b.boundingBox(), apart = Math.hypot(...[0, 1, 2].map(i => Math.max(0, p.min[i] - q.max[i], q.min[i] - p.max[i])));
  for (let reach = apart + 0.2; ; reach = apart + (reach - apart) * 3) { const g = a.minGap(b, reach); if (g < reach * (1 - 1e-6) || reach > 1e6) return g; }
}
export function runCommands(start: Node[], input: unknown, selected: string[] = []): Outcome {
  const list = (Array.isArray(input) ? input : [input]) as Command[]; if (!list.length) throw new Error('No commands were given'); if (list.length > 500) throw new Error('Send at most 500 commands at a time');
  let nodes = start, selection: string[] | null = null; const results: unknown[] = [];
  const find = (v: unknown): Node[] => {
    if (v === '*') return nodes; if (v === 'all' || v === 'selected') { const own = nodes.filter(n => n.name === v); if (own.length) throw new Error(`"${v}" is ambiguous: an object has that name. For that object use its id (${own.map(n => n.id).join(', ')})${v === 'all' ? '; for every object use "*"' : ''}`); }
    if (v === 'all') return nodes; if (v === 'selected') { const s = new Set(selection ?? selected), f = nodes.filter(n => s.has(n.id)); if (!f.length) throw new Error('Nothing is selected'); return f; }
    if (Array.isArray(v)) { const f = [...new Set(v.flatMap(find))]; if (!f.length) throw new Error('No objects were given'); return f; }
    if (typeof v !== 'string') throw new Error('Say which object with "target": an id or a name');
    const id = nodes.find(n => n.id === v); if (id) return [id]; const m = nodes.filter(n => n.name === v);
    if (m.length > 1) throw new Error(`${m.length} objects are called "${v}". Use an id: ${m.map(n => n.id).join(', ')}`);
    if (!m.length) throw new Error(`There is no object "${v}". There are: ${nodes.slice(0, 30).map(n => n.name).join(', ') || 'none'}`); return m;
  };
  const open = (v: unknown) => { const f = find(v), l = f.find(n => n.locked); if (l) throw new Error(`"${l.name}" is locked. Unlock it with change, locked: false`); return f; };
  const swap = (out: Node[]) => { out.forEach(inReach); const m = new Map(out.map(n => [n.id, n])); nodes = nodes.map(n => m.get(n.id) ?? n); return out.map(describe); };
  const trade = (gone: Node[], put: Node[]) => { put.forEach(inReach); const g = new Set(gone); nodes = [...nodes.filter(n => !g.has(n)), ...put]; return put.map(describe); };
  const centre = (f: Node[]) => { const b = boundsOf(f, WORLD); return b.min.map((v, i) => (v + b.max[i]) / 2) as Vec3; };

  const one = (c: Command): unknown => {
    if (!c || typeof c !== 'object' || typeof c.do !== 'string') throw new Error('Each command needs a "do", for example {"do":"list"}');
    const ok = Object.hasOwn(KEYS, c.do) ? KEYS[c.do] : null; if (!ok) throw new Error(`Unknown command "${c.do}". Commands: ${Object.keys(KEYS).join(', ')}`);
    for (const k of Object.keys(c)) if (k !== 'do' && !ok.includes(k)) throw new Error(`"${c.do}" does not take "${k}". It takes: ${ok.join(', ') || 'nothing'}`);
    switch (c.do) {
      case 'list': return nodes.map(describe);
      case 'add': {
        const def = c.shape === 'sketch' ? SKETCH : SHAPES.find(s => s.kind === c.shape); if (!def) throw new Error(`Unknown shape "${c.shape}". Shapes: ${SHAPES.map(s => s.kind).join(', ')}, sketch`);
        let n = ops.createNode(SHAPES[0]);
        if (def === SKETCH) {
          const o = c.outline as number[][][]; if (!Array.isArray(o) || !o.length || !o.every(l => Array.isArray(l) && l.length > 2 && l.every(p => Array.isArray(p) && p.length === 2 && p.every(isNum)))) throw new Error('"outline" must be a list of outlines, each with at least three [x, y] corners');
          const xs = o.flat().map(p => p[0]), ys = o.flat().map(p => p[1]), lo = (a: number[]) => a.reduce((x, y) => Math.min(x, y)), hi = (a: number[]) => a.reduce((x, y) => Math.max(x, y)), w = hi(xs) - lo(xs), d = hi(ys) - lo(ys); if (w < 0.01 || d < 0.01) throw new Error('That outline has no area');
          n = ops.createNode(SKETCH, WORLD, [lo(xs) + w / 2, lo(ys) + d / 2, 0], { size: [w, d, 5], params: { contours: o } });
        } else { if (c.outline !== undefined) throw new Error('"outline" is only for shape "sketch"'); n = ops.createNode(def); }
        n = inReach(applyFields(n, c, true)); const d = describe(n); nodes = [...nodes, n]; return d;
      }
      case 'change': return swap((c.locked === false ? find(c.target) : open(c.target)).map(n => applyFields(n, c, false)));
      case 'move': { const by = vec(c.by, 'by') as Vec3; return swap(open(c.target).map(n => ops.translate(n, by))); }
      case 'turn': { const f = open(c.target), a = axisOf(c.axis), p = ops.pivot(f); if (!isNum(c.degrees)) throw new Error('"degrees" must be a number'); return swap(f.map(n => ops.rotateAbout(n, ops.frameAxis(WORLD, a), ((c.degrees as number) * Math.PI) / 180, p))); }
      case 'group': {
        const f = open(c.targets), mode = c.mode ?? 'join'; if (f.length < 2) throw new Error('Group needs two or more objects'); if (mode !== 'join' && mode !== 'overlap') throw new Error('"mode" must be join or overlap');
        let g = mode === 'overlap' ? ops.group(f.map(n => ({ ...n, hole: false })), 'intersect') : ops.group(f); g = applyFields(g, { do: '', name: c.name, color: c.color }, false); return trade(f, [g])[0];
      }
      case 'ungroup': { const f = open(c.target); if (f.some(n => n.kind !== 'group')) throw new Error('Only groups can be ungrouped'); return trade(f, f.flatMap(ops.ungroup)); }
      case 'copy': {
        const f = find(c.target), by = c.by === undefined ? [0, 0, 0] : vec(c.by, 'by'), t = c.times ?? 1; if (!isNum(t) || t < 1 || t > 200 || t % 1) throw new Error('"times" must be a whole number from 1 to 200');
        return trade([], Array.from({ length: t }, (_, i) => f.map(n => ({ ...ops.translate(ops.clone(n), by.map(v => v * (i + 1)) as Vec3), name: `${c.name ?? n.name} ${i + 2}`, locked: false }))).flat());
      }
      case 'delete': { const f = open(c.target); trade(f, []); return { deleted: f.map(n => n.name) }; }
      case 'select': { const f = find(c.target); selection = f.map(n => n.id); return { selected: f.map(n => n.name) }; }
      case 'align': { const f = open(c.targets), w = ['min', 'centre', 'max'].indexOf(String(c.to).replace('center', 'centre')) as 0 | 1 | 2; if (w < 0) throw new Error('"to" must be min, centre or max'); return swap(ops.align(f, WORLD, axisOf(c.axis), w, c.with === undefined ? undefined : boundsOf(find(c.with), WORLD))); }
      case 'mirror': { const f = open(c.target), p = centre(f); return swap(f.map(n => ops.mirror(n, WORLD, axisOf(c.axis), p))); }
      case 'edge': {
        const f = find(c.target), cut = c.cut ?? 'fillet', near = vec(c.near, 'near') as Vec3; if (f.length !== 1 || f[0].hole) throw new Error('"target" must be one solid object'); if (cut !== 'fillet' && cut !== 'chamfer' && cut !== 'inside') throw new Error('"cut" must be fillet or chamfer (outside edges), or inside'); const forms = cut === 'inside' ? INSIDE_FORMS : FORMS; if (c.form !== undefined && !forms.includes(String(c.form))) throw new Error(`"form" must be one of: ${forms.join(', ')}`);
        const near2 = cut === 'inside' ? touching(f[0], nodes) : f, whole = near2.length > 1 ? ops.group(near2) : f[0];
        const n = fitCutter(applyFields(ops.createNode(shapeDef(cut === 'inside' ? 'cove' : cut)!, WORLD, [0, 0, 0], cut === 'inside' ? { color: f[0].color } : {}), { do: '', name: c.name, params: { ...(c.params as object), ...(c.size === undefined ? {} : { r: c.size }), ...(c.form === undefined ? {} : { form: c.form }) } }, true), whole, near); return trade([], [n])[0];
      }
      case 'drop': return swap(open(c.target).map(n => ops.dropToPlane(n, WORLD)));
      default: { // measure
        const [a] = find(c.target); if (c.other === undefined) return describe(a); const [b] = find(c.other), A = worldSolid(a), B = worldSolid(b), I = A.intersect(B);
        const v = I.volume(), ca = centre([a]), cb = centre([b]), gap = v > 1e-9 ? 0 : minGap(A, B); [A, B, I].forEach(m => m.delete());
        return { overlap: v > 1e-6, overlap_mm3: r2(v), gap: r2(gap), centre_to_centre: cb.map((x, i) => r2(x - ca[i])) };
      }
    }
  };
  list.forEach((c, i) => { try { results.push(one(c)); } catch (e) { throw new Error(`${list.length > 1 ? `Command ${i + 1} (${c?.do ?? '?'}): ` : ''}${e instanceof Error ? e.message : e}${list.length > 1 ? '. Nothing was changed' : ''}`); } });
  return { nodes, selection, results };
}
