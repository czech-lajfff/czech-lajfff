export const IPRC_MAGIC: number;
export const IPRC_MAX_BYTES: number;
export function expandIprBlock(data: DataView): DataView<ArrayBuffer>;
export function standaloneIprRange(tx: number, tz: number): { first: number; added: number } | undefined;
