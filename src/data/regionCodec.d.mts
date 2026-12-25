// Typy pro kodek linií okolí (regionCodec.mjs).
export type LineKind = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'link' | 'rail' | 'river';
export const LINES_MAGIC: number;
export const LINES_VERSION: number;
export const LINE_KINDS: LineKind[];
export function encodeLines(lines: { k: LineKind; p: ArrayLike<number> }[]): Uint8Array;
export function decodeLines(buf: ArrayBuffer | Uint8Array): { k: LineKind; p: Float32Array }[];
