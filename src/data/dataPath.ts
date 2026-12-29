// #223: build s VITE_DATA_FINGERPRINT=<otisk> čte neměnnou kopii v data/<otisk>/.
// Bez otisku zůstávají dnešní cesty i nasazení beze změny.
export const dataPath = `${import.meta.env.BASE_URL}data/${import.meta.env.VITE_DATA_FINGERPRINT ? import.meta.env.VITE_DATA_FINGERPRINT + '/' : ''}`;

/** Starší odpověď smíme použít bez ověření jen u neměnné sady dat z obrazu. */
export function tileCacheMode(base: string): RequestCache {
  return /(?:^|\/)data\/[a-f0-9]{64}\/$/.test(base) ? 'force-cache' : 'default';
}
