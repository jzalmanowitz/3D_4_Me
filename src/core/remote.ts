import { runCommands, type Outcome } from './commands';
import { adopt, baseKey, isReady, isSlow, meshStore, pack, type Packed } from './engine';
import { draw, drawnBuffers, keepDrawn, type Drawn } from './look';
import { exportNodes, imageIds, meshIds, type Format } from './io';
import * as ops from './ops';
import { imageStore, type HeightImage } from './texture';
import type { MeshData, Node } from './types';

/**
 * Jobs for the background worker. The worker has its own engine, so a job
 * carries the solids that are already finished, and the answer brings back the
 * new ones. Parts lists are compared by identity everywhere else, so lists the
 * page already has travel back as a number instead of a copy.
 */
export type Work = { task: 'solids' } | { task: 'group'; op: 'union' | 'intersect' } | { task: 'commands'; input: unknown; selected: string[] } | { task: 'export'; format: Format };
type Wire = Omit<Node, 'children'> & { children?: Wire[] | number };
type Solids = [index: number, solid: Packed][];
interface Goods { meshes: [string, MeshData][]; images: [string, HeightImage][] }
export interface Request extends Goods { work: Work; nodes: Node[]; solids: Solids }
export interface Reply extends Goods { nodes: Wire[]; solids: Solids; looks: [index: number, look: Drawn][]; selection?: string[] | null; results?: unknown[]; file?: Uint8Array }

/** Every parts list inside these nodes, always in the same order. */
const lists = (nodes: Node[]): Node[][] => nodes.flatMap(n => (n.children ? [n.children, ...lists(n.children)] : []));
const toWire = (nodes: Node[], known: Map<Node[], number>): Wire[] => nodes.map(n => ({ ...n, children: n.children && (known.get(n.children) ?? toWire(n.children, known)) }));
const fromWire = (w: Wire[], known: Node[][]): Node[] => w.map(n => { const { children, ...rest } = n; return (children === undefined ? rest : { ...rest, children: typeof children === 'number' ? known[children] : fromWire(children, known) }) as Node; });
const goods = (nodes: Node[], had: { has(id: string): boolean }): Goods => ({ meshes: [...meshIds(nodes)].filter(i => !had.has(i) && meshStore.has(i)).map(i => [i, meshStore.get(i)!]), images: [...imageIds(nodes)].filter(i => !had.has(i) && imageStore.has(i)).map(i => [i, imageStore.get(i)!]) });
const store = (g: Goods) => { for (const [i, m] of g.meshes) if (!meshStore.has(i)) meshStore.set(i, m); for (const [i, m] of g.images) if (!imageStore.has(i)) imageStore.set(i, m); };

/** `sent` remembers which imported meshes and pictures this worker already holds. */
export function ask(work: Work, nodes: Node[], sent: Set<string>): Request {
  const g = goods(nodes, sent); for (const [i] of [...g.meshes, ...g.images]) sent.add(i);
  return { work, nodes, ...g, solids: nodes.flatMap((n, i) => (isSlow(n) && isReady(n) ? [[i, pack(n)] as [number, Packed]] : [])) };
}
/** Runs in the worker. */
export function perform(r: Request): Reply {
  store(r); for (const [i, p] of r.solids) adopt(r.nodes[i], p);
  const known = new Map(lists(r.nodes).map((l, i) => [l, i])), had = new Set([...meshIds(r.nodes), ...imageIds(r.nodes)]), sentIn = new Set(r.solids.map(([i]) => baseKey(r.nodes[i]))), w = r.work;
  let nodes = r.nodes, extra: Partial<Outcome> & { file?: Uint8Array } = {};
  if (w.task === 'group') nodes = [ops.group(r.nodes, w.op)];
  else if (w.task === 'commands') { const o = runCommands(r.nodes, w.input, w.selected); nodes = o.nodes; extra = { selection: o.selection, results: o.results }; }
  else if (w.task === 'export') { extra.file = exportNodes(r.nodes, w.format); nodes = []; }
  const solids: Solids = nodes.flatMap((n, i) => (isSlow(n) && !sentIn.has(baseKey(n)) ? [[i, pack(n)] as [number, Packed]] : []));
  // Shading and outlines take longer than handing them over, so they are made here too.
  const looks: Reply['looks'] = solids.map(([i]) => [i, draw(nodes[i])]);
  return { nodes: toWire(nodes, known), solids, looks, ...goods(nodes, had), ...extra };
}
/** Back on the page: take in the new solids and return the nodes. */
export function receive(r: Reply, asked: Node[]): Node[] {
  store(r); const nodes = fromWire(r.nodes, lists(asked)); for (const [i, p] of r.solids) adopt(nodes[i], p); for (const [i, d] of r.looks) keepDrawn(nodes[i], d); return nodes;
}
/** Buffers to hand over instead of copying. Solids are always fresh copies; meshes are not. */
export const buffers = (s: Solids, looks: Reply['looks'] = [], file?: Uint8Array): ArrayBuffer[] => [...looks.flatMap(([, d]) => drawnBuffers(d)), ...s.flatMap(([, p]) => [p.v, p.t, p.from, p.to, p.runs, p.ids, p.faces].map(a => a.buffer as ArrayBuffer)), ...(file ? [file.buffer as ArrayBuffer] : [])];
