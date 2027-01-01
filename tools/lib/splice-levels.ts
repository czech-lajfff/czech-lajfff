// Přepočet jen ve výřezu: z nového výsledku `build-street-levels.ts` se do uloženého `streetLevels.json` přenesou jen záznamy
// uvnitř obdélníku, všude jinde zůstanou uložené hodnoty bajtově stejné (generátor nad dnešními daty jinde nedává
// přesně uložený soubor).

export interface Box { x0: number; z0: number; x1: number; z1: number }
export const inBox = (b: Box, x: number, z: number): boolean => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

/** záznamy `packLevels` po uzlech: index → 4 bajty (výška a země), beze změny hodnot */
export function levelRecords(text: string): Map<number, string> {
  const raw = atob(text), out = new Map<number, string>();
  for (let k = 0, i = 0; k < raw.length; k += 6) {
    const step = raw.charCodeAt(k) | raw.charCodeAt(k + 1) << 8;
    if (step === 65535) { i += 65534; continue; }
    i += step; out.set(i, raw.slice(k + 2, k + 6));
  }
  return out;
}
export function packRecords(records: ReadonlyMap<number, string>): string {
  let out = '', last = 0;
  const put = (v: number) => { out += String.fromCharCode(v & 255, v >> 8 & 255); };
  for (const [i, rec] of [...records].sort((a, b) => a[0] - b[0])) {
    for (; i - last >= 65535; last += 65534) { put(65535); put(0); put(0); }
    put(i - last); out += rec; last = i;
  }
  return btoa(out);
}
/** uzly ve výřezu z `fresh`, ostatní z `old` */
export function spliceLevels(old: string, fresh: string, inside: (i: number) => boolean): string {
  const a = levelRecords(old), b = levelRecords(fresh), out = new Map([...a].filter(([i]) => !inside(i)));
  for (const [i, rec] of b) if (inside(i)) out.set(i, rec);
  return packRecords(out);
}
/** trojice [šířka, staničení, výška] zídek podle polohy klíče `šířka,staničení` */
export function spliceWalls(old: readonly number[], fresh: readonly number[], inside: (key: string) => boolean): number[] {
  const triples = (l: readonly number[]) => Array.from({ length: l.length / 3 }, (_, k) => l.slice(k * 3, k * 3 + 3));
  const key = (t: number[]) => `${t[0]},${t[1]}`;
  return [...triples(old).filter((t) => !inside(key(t))), ...triples(fresh).filter((t) => inside(key(t)))].sort((a, b) => a[1] - b[1] || a[0] - b[0]).flat();
}
