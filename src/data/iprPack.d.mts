export const PACK_MAGIC: number;
export const PACK_VERSION: number;
export function isPackedIpr(bytes: ArrayBuffer): boolean;
/** Přenosový obal IPRZ rozbalí na přesné bajty chráněné otiskem; jiný soubor vrátí beze změny. */
export function unpackIprFile(bytes: ArrayBuffer): ArrayBuffer;
