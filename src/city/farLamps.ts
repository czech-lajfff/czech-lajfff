// Lampy ulic celého města pro noční pohled z výšky (Ultra). StreetLamps staví lampy jen v načtených dlaždicích (asi 850 m
// kolem hráče), dál by město bylo černé. Tady stačí poloha podél ulic z overview.bin: bez domů, parkování a křižovatek,
// protože z kilometru je lampa jeden bod. Čistá logika, běží ve workeru světa.
import type { RoadRec } from '../data/types';

/** rozestup lamp (m) a jestli stojí po obou stranách; obslužné cesty (dvory, garáže) z dálky nesvítí */
const FAR_RULES: Readonly<Record<string, readonly [number, boolean]>> = {
  trunk: [34, true], primary: [32, true], secondary: [32, true], tertiary: [32, false], unclassified: [34, false],
  residential: [32, false], living_street: [26, false], pedestrian: [24, false], busway: [36, false],
  trunk_link: [34, false], primary_link: [34, false], secondary_link: [34, false], tertiary_link: [34, false],
};
/** nejkratší ulice, která dostane lampu (m) */
const MIN_LENGTH = 14;

/** polohy lamp [x, z]… podél silnic; tunely a průchody domy nesvítí, za okraj mapy `b` lampy nevedou (dálnice z ní vybíhají až o 800 m) */
export function layoutFarLamps(roads: readonly RoadRec[], b: { minX: number; minZ: number; maxX: number; maxZ: number }): Float32Array {
  const out: number[] = [];
  const put = (x: number, z: number) => { if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) out.push(x, z); };
  for (const r of roads) {
    const rule = FAR_RULES[r.t];
    if (!rule || r.tunnel || r.bp || r.p.length < 4) continue;
    let len = 0;
    for (let i = 2; i < r.p.length; i += 2) len += Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]);
    if (!(len >= MIN_LENGTH)) continue;
    const n = Math.max(1, Math.round(len / rule[0])), step = len / n, off = r.w / 2 + 0.6;
    // střídání stran podle cesty, ať souvislá řada nepřeskakuje u každého kousku ulice
    let at = 0, k = 0;
    for (let i = 2; i < r.p.length && k < n; i += 2) {
      const dx = r.p[i] - r.p[i - 2], dz = r.p[i + 1] - r.p[i - 1], l = Math.hypot(dx, dz);
      if (!l) continue;
      for (; k < n && (k + 0.5) * step <= at + l; k++) {
        const t = ((k + 0.5) * step - at) / l, x = r.p[i - 2] + dx * t, z = r.p[i - 1] + dz * t, nx = -dz / l * off, nz = dx / l * off;
        put(x + nx, z + nz);
        if (rule[1]) put(x - nx, z - nz);
      }
      at += l;
    }
  }
  return new Float32Array(out);
}

/** lampy po buňkách `cell` m: klíč „ix,iz“ → [x, z]… */
export function cellsOf(lamps: Float32Array, cell: number): Map<string, number[]> {
  const cells = new Map<string, number[]>();
  for (let i = 0; i < lamps.length; i += 2) {
    const k = `${Math.floor(lamps[i] / cell)},${Math.floor(lamps[i + 1] / cell)}`, c = cells.get(k);
    if (c) c.push(lamps[i], lamps[i + 1]); else cells.set(k, [lamps[i], lamps[i + 1]]);
  }
  return cells;
}

/** od jaké výšky kamery nad zemí (m) se vzdálené lampy rozsvěcejí a kdy svítí naplno; z ulice se obraz nemění */
export const FAR_LAMPS_FROM = [40, 140] as const;
export const farLampsAt = (above: number): number => {
  const t = Math.min(1, Math.max(0, (above - FAR_LAMPS_FROM[0]) / (FAR_LAMPS_FROM[1] - FAR_LAMPS_FROM[0])));
  return t * t * (3 - 2 * t);
};
