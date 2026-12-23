declare module 'opentype.js' {
  export type Command =
    | { type: 'M' | 'L'; x: number; y: number }
    | { type: 'Q'; x: number; y: number; x1: number; y1: number }
    | { type: 'C'; x: number; y: number; x1: number; y1: number; x2: number; y2: number }
    | { type: 'Z' };
  export interface Font { charToGlyph(c: string): { index: number }; getPath(t: string, x: number, y: number, size: number, o?: { letterSpacing?: number }): { commands: Command[] } }
  export function parse(b: ArrayBuffer): Font;
}
