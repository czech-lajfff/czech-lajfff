export function gardenTreeFile(tx: number, tz: number): string;
export function encodeGardenTrees(list: number[][]): Uint8Array;
export function decodeGardenTrees(buf: ArrayBuffer | Uint8Array, tx: number, tz: number, size?: number): Promise<Float32Array>;
