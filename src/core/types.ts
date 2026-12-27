export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type ParamValue = number | string | boolean | number[][][];
export type Params = Record<string, ParamValue>;

/**
 * One object in a design. A node's shape is centred on its own origin and is
 * exactly `size` big; `flip` mirrors it across local X; then `quat` and `pos`
 * place it. Nodes are never mutated: every edit makes a new object, so history
 * and caches can compare by identity.
 */
export interface Node {
  id: string;
  name: string;
  kind: string; // a primitive kind, 'mesh' or 'group'
  pos: Vec3;
  quat: Quat;
  size: Vec3;
  flip?: boolean;
  color: string;
  hole: boolean;
  locked?: boolean;
  hidden?: boolean;
  params: Params;
  texture?: Texture;
  /** How it looks on screen. Never affects exports. */
  finish?: string;
  /** The id this had inside a group it was taken out of, so marks can find it again. */
  was?: string;
  // kind === 'mesh'
  mesh?: string;
  // kind === 'group'
  children?: Node[];
  baseSize?: Vec3;
  op?: 'union' | 'intersect';
  multicolor?: boolean;
}

/** Bumps on the surface, built as real geometry so they print. Lengths in mm. */
export interface Texture { pattern: string; depth: number; scale: number; on: string; carve?: boolean; invert?: boolean; image?: string; /** Picture only: stretch once over each side instead of repeating. */ fit?: boolean }
export interface MeshData { v: Float32Array; t: Uint32Array }
/** A workplane: origin plus orientation. Local Z is "up" from the plane. */
export interface Frame { pos: Vec3; quat: Quat }
export interface Settings { snap: number; planeW: number; planeD: number; units: 'mm' | 'in'; light?: string }
export interface Doc { format: '3d4me'; version: 1; settings: Settings; nodes: Node[]; /** Marks people drew, see notes.ts. */ notes?: unknown[]; meshes: Record<string, { v: string; t: string }>; images?: Record<string, { w: number; h: number; px: string }> }

export const DEFAULT_SETTINGS: Settings = { snap: 1, planeW: 200, planeD: 200, units: 'mm' };
export const FINISHES = ['Plastic', 'Matte', 'Glossy', 'Metal', 'Glass'], LIGHTS = ['Soft', 'Sun', 'Studio'];
export const WORLD: Frame = { pos: [0, 0, 0], quat: [0, 0, 0, 1] };
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
