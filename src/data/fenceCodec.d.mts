export const FENCE_KINDS: readonly ['mesh', 'planks', 'metal', 'plinth', 'wall'];
export const FENCE_UNKNOWN: 255;
export function fenceFile(tx: number, tz: number): string;
export function encodeFences(list: number[][], tx: number, tz: number, size?: number): Uint8Array;
export function decodeFences(buf: ArrayBuffer | Uint8Array, tx: number, tz: number, size?: number): Promise<Float32Array>;
