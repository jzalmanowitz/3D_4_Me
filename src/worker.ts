import { buffers, perform, type Request } from './core/remote';
import { loadEngine } from './load';

const ready = loadEngine();
self.onmessage = async (e: MessageEvent<Request>) => {
  try { await ready; const r = perform(e.data); (self as unknown as Worker).postMessage({ ok: r }, buffers(r.solids, r.looks, r.file)); }
  catch (x) { postMessage({ error: x instanceof Error ? x.message : String(x) }); }
};
