import type { Node } from '../core/types';
import { api } from './api';
import * as work from './work';

/**
 * Hand a design to a slicer on this computer. The slicer fetches the 3MF itself from a
 * short-lived link on this server, then you check, slice and print there.
 * The link shapes were read from each slicer's own source code.
 */
export const SLICERS = {
  'Bambu Studio': (file: string, mac: boolean) => (mac ? `bambustudioopen://${encodeURIComponent(file)}` : `bambustudio://open?file=${encodeURIComponent(file)}`),
  OrcaSlicer: (file: string, _mac: boolean) => `orcaslicer://open?file=${encodeURIComponent(file)}`,
};
export type Slicer = keyof typeof SLICERS;

/** Slicers name the part after the link, and some trip over spaces, dots and accents in it. */
export const linkName = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'design';

export async function openInSlicer(which: Slicer, nodes: Node[], name: string) {
  const { path } = await api.handoff(await work.exporting(nodes, '3mf'), linkName(name));
  location.href = SLICERS[which](location.origin + path, /Mac/.test(navigator.platform));
}
