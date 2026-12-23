import { isReady, isSlow, triangles } from '../core/engine';
import { exportNodes, type Format } from '../core/io';
import * as ops from '../core/ops';
import { ask, buffers, perform, receive, type Reply, type Work } from '../core/remote';
import type { Node } from '../core/types';
import { h } from './dom';

export class Cancelled extends Error { constructor() { super('Cancelled'); } }
let worker: Worker | null = null, sent = new Set<string>(), broken = false, stop: ((e: Error) => void) | null = null, line: Promise<unknown> = Promise.resolve(), era = 0;

/** One job at a time. Falls back to working on the page if the worker cannot start. */
function post(work: Work, nodes: Node[]): Promise<{ reply: Reply; nodes: Node[] }> {
  const mine = era, job = async (): Promise<{ reply: Reply; nodes: Node[] }> => {
    if (mine !== era) throw new Cancelled();
    if (broken) { const reply = perform(ask(work, nodes, new Set())); return { reply, nodes: receive(reply, nodes) }; }
    worker ??= new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
    const w = worker, r = ask(work, nodes, sent), reply = await new Promise<Reply | null>((ok, no) => {
      stop = no; w.onmessage = e => (e.data.ok ? ok(e.data.ok) : no(new Error(e.data.error)));
      // For example when the file is gone because the server was updated.
      w.onerror = () => { broken = true; end(); ok(null); }; w.postMessage(r, buffers(r.solids));
    }).finally(() => { stop = null; });
    if (!reply) return job(); return { reply, nodes: receive(reply, nodes) };
  };
  const p = line.then(job, job); line = p.catch(() => {}); return p;
}
function end() { worker?.terminate(); worker = null; sent = new Set(); }
/** Stops the running job and any waiting behind it. */
function cancel() { era++; const s = stop; end(); s?.(new Cancelled()); }

let modal = 0;
export const working = () => modal > 0;
/** Hold the editor still while a job runs. If it takes a moment, show progress and offer a way out. */
export async function hold<T>(title: string, job: Promise<T>): Promise<T> {
  const editor = document.querySelector<HTMLElement>('.editor'), t0 = performance.now(), secs = h('span', { class: 'hint' }); let d: HTMLDialogElement | null = null; modal++; if (editor) editor.inert = true;
  const show = setTimeout(() => {
    d = h('dialog', { class: 'working', 'aria-label': title }, h('h2', {}, title), h('progress', { 'aria-label': title }), h('div', { class: 'actions' }, secs, h('button', { onclick: cancel }, 'Cancel')));
    d.addEventListener('cancel', e => { e.preventDefault(); cancel(); }); d.addEventListener('keydown', e => e.stopPropagation()); document.body.append(d); d.showModal();
  }, 300), tick = setInterval(() => { secs.textContent = `${Math.round((performance.now() - t0) / 1000)} s`; }, 500);
  try { return await job; } finally { clearTimeout(show); clearInterval(tick); if (d) { (d as HTMLDialogElement).close(); (d as HTMLDialogElement).remove(); } modal--; if (editor && !modal) editor.inert = false; }
}
export const waiting = (nodes: Node[]) => nodes.filter(n => isSlow(n) && !isReady(n));
const big = (nodes: Node[]) => waiting(nodes).length > 0 || nodes.length > 10 || nodes.reduce((s, n) => s + (isSlow(n) || isReady(n) ? triangles(n) : 500), 0) > 4000;

/** Build slow shapes without holding anything up. */
export const prepare = (nodes: Node[]) => post({ task: 'solids' }, nodes);
/** Make sure exact shapes are there before something needs to measure them. */
export async function settle(nodes: Node[]) { const w = waiting(nodes); if (w.length) await hold('Building shapes…', prepare(w)); }
export async function group(nodes: Node[], op: 'union' | 'intersect'): Promise<Node> { return big(nodes) ? (await hold(op === 'union' ? 'Grouping…' : 'Finding the overlap…', post({ task: 'group', op }, nodes))).nodes[0] : ops.group(nodes, op); }
export async function exporting(nodes: Node[], format: Format): Promise<Uint8Array> { return big(nodes) ? (await hold('Exporting…', post({ task: 'export', format }, nodes))).reply.file! : exportNodes(nodes, format); }
export async function commands(nodes: Node[], input: unknown, selected: string[]) { const { reply, nodes: out } = await hold('Running commands…', post({ task: 'commands', input, selected }, nodes)); return { nodes: out, selection: reply.selection ?? null, results: reply.results ?? [] }; }
/** Could these commands take long enough to notice? */
export const heavy = (nodes: Node[], input: unknown) => { const s = JSON.stringify(input); return waiting(nodes).length > 0 || (/"(params|size)"/.test(s) && nodes.some(n => isSlow(n) && (n.kind !== 'group' || !!n.texture))) || (/"text"/.test(s) && s.length > 200) || (/"group"/.test(s) && (big(nodes) || s.length > 1500)) || /"(voronoi|delaunay|honeycomb|frenchcurve|mushroom)"|"texture"/.test(s) || (/"measure"/.test(s) && nodes.reduce((t, n) => t + (isReady(n) ? triangles(n) : 0), 0) > 3000) || s.length > 5000; };
