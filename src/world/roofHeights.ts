// Výšky budov z IPR (#1419, docs/VYSKY-IPR.md): kóty jsou mimo dlaždice (jiná licence než OSM) a na výšku nad
// terénem se převedou až za běhu, hned po dekódování dlaždice nebo LOD.
import centreIds from '../data/centreRoofsLinks.json';
import centreLevels from '../data/centreRoofs.json';
import slopeIds from '../data/slopeRoofsLinks.json';
import slopeLevels from '../data/slopeRoofs.json';
import { hasSplitWings, measuredWing } from './roofWings';
import { babaEstimate } from '../data/babaColony';
import { joinRoofColours, type RoofColour } from '../data/roofColoursFile.mjs';
import { joinRoofHeights } from '../data/roofHeightsFile.mjs';

// Pouze jednoznačné obrysy. Vydané kóty mají dál přednost.
const centre = new Map<number, readonly [number, number]>();
for (const key of Object.keys(centreIds) as (keyof typeof centreIds)[]) {
  const [asl, rise] = centreLevels[key];
  centre.set(centreIds[key], [asl, rise]);
}

/** ID cesty nebo relace OSM → kóta střechy v m n. m. (null = neznámá), výška střechy nad okapem v m (0 = plochá, null = neznámá) a barva krytiny */
export type RoofHeights = ReadonlyMap<number, readonly [asl: number | null, rise: number | null, colour?: RoofColour, keepRidge?: true, facadeRows?: number]>;

/** Nejdelší čekání světa na kóty (stejně jako na střechy IPR, iprTileCache.ts). Potom až do nového načtení platí OSM. */
export const ROOF_HEIGHTS_WAIT_MS = 3200;
const PAUSES = [300, 900];
/** O kolik smějí barvy střech (asi 70 kB po síti) zdržet hotové kóty; celkovou lhůtu světa to neprodlouží. */
const COLOURS_WAIT_MS = 1500;

/** nejvyšší terén pod vrcholy obrysu: k němu worker přičítá výšku budovy */
export function highFoot(p: ArrayLike<number>, height: (x: number, z: number) => number): number {
  let max = -Infinity;
  for (let k = 0; k < p.length; k += 2) max = Math.max(max, height(p[k], p[k + 1]));
  return max;
}

// Výběr z tools/build-slope-roofs.mjs. Na prudkém svahu může být střecha pod horní patou.
// Bez vzorků IPR u drobné veřejné stavby počítáme jedno podlaží od dolní paty.
const slopes = new Map(slopeIds.map((id, i) => [id, slopeLevels[i]] as const));

export function roofFoot(id: number, p: ArrayLike<number>, height: (x: number, z: number) => number, heights: RoofHeights | null): number {
  if (!heights?.size || !slopes.has(id) || heights.get(id)?.[0] != null) return highFoot(p, height);
  let low = Infinity;
  for (let k = 0; k < p.length; k += 2) low = Math.min(low, height(p[k], p[k + 1]));
  return low;
}

/**
 * Nastaví výšku budov se známou kótou tak, aby střecha skončila v ní. Každá úroveň detailu má vlastní obrys, proto se
 * terén vzorkuje pro každý zvlášť. Výška je absolutní a na 0,1 m, opakované použití ani zápis do LOD ji nezmění.
 */
export function applyRoofHeights(buildings: { id: number; h: number; p: ArrayLike<number>; fixedTop?: true; rise?: number; roofColour?: RoofColour; keepRidge?: true; facadeRows?: number }[], heights: RoofHeights | null | undefined,
  waterLevelAsl: number, height: (x: number, z: number) => number): number {
  let changed = 0;
  if (!heights?.size) return changed;
  for (const b of buildings) {
    const published = heights.get(b.id), colour = published?.[2];
    const roof = published?.[0] == null ? centre.get(b.id) ?? published : published;
    const wing = roof?.[0] != null || hasSplitWings(b.id) ? measuredWing(b, buildings) : undefined;
    const asl = wing?.asl ?? roof?.[0];
    if (colour) b.roofColour = colour;
    if (asl == null) {
      const slope = slopes.get(b.id);
      if (slope !== undefined) {
        const h = slope === null ? 4.3 : Math.round((slope - waterLevelAsl - roofFoot(b.id, b.p, height, heights)) * 10) / 10;
        if (h > 1) {
          b.h = h;
          b.fixedTop = true;
          b.rise = 0;
          changed++;
        }
        continue;
      }
      // Nároží čp. 1787, IPR Praha Prah62, objekt 101996. Nízký dvůr leží mimo obrys.
      if (b.id === 34119273) {
        const h = Math.round((256.51 - waterLevelAsl - highFoot(b.p, height)) * 10) / 10;
        if (h > 1 && h <= 6553.5) {
          b.h = h;
          b.fixedTop = true;
          b.rise = 5.15;
          changed++;
        }
        continue;
      }
      const estimate = babaEstimate(b.id, b.h);
      if (estimate && b.h !== estimate) { b.h = estimate; changed++; } // jen výška, tvar střechy odhad nemění
      continue;
    }
    const rise = wing?.rise ?? roof?.[1];
    const h = Math.round((asl - waterLevelAsl - highFoot(b.p, height)) * 10) / 10;
    // Kóta pod terénem nebo mimo rozsah formátu: dům zůstane podle OSM.
    if (!(h > 1 && h <= 6553.5)) continue;
    b.h = h;
    b.fixedTop = true;
    if (rise != null) b.rise = rise;
    if (published?.[3]) b.keepRidge = true;
    if (published?.[4] !== undefined) b.facadeRows = published[4];
    changed++;
  }
  return changed;
}

class MissingFile extends Error {}

/** Barvy střech centra (docs/BARVY-STRECH.md). Bez nich platí barva odvozená z OSM. */
async function loadRoofColours(dataUrl: string): Promise<ReadonlyMap<number, RoofColour>> {
  const read = async (cache?: RequestCache) => {
    const [colours, links] = await Promise.all(['roof-colours.json', 'roof-colours-links.json'].map(f => readJson(`${dataUrl}${f}`, cache)));
    return [colours, links] as const;
  };
  const first = await read();
  try { return joinRoofColours(...first); } catch { return joinRoofColours(...await read('reload')); }
}

/** Přidá barvy ke kótám; dům bez kóty dostane jen barvu. */
export function withRoofColours(heights: RoofHeights, colours: ReadonlyMap<number, RoofColour>): RoofHeights {
  const out = new Map(heights);
  for (const [id, colour] of colours) {
    const [asl, rise, , ...layout] = heights.get(id) ?? [null, null];
    out.set(id, [asl, rise, colour, ...layout]);
  }
  return out;
}

async function readJson(url: string, cache?: RequestCache): Promise<unknown> {
  const res = await fetch(url, { cache });
  if (!res.ok) throw new (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429 ? MissingFile : Error)(`HTTP ${res.status} ${url}`);
  return res.json();
}

/**
 * Stáhne oba soubory. Když k sobě nepatří (nová verze a starý soubor v mezipaměti), jednou je načte znovu ze sítě.
 * Při neúspěchu vrátí null a zapíše varování: výšky zůstanou všude podle OSM. `late.aborted` zruší další pokusy;
 * běžící přenos nechá doběhnout (desítky kB, do mezipaměti pro příští spuštění).
 */
export async function loadRoofHeights(dataUrl: string, late: AbortSignal): Promise<RoofHeights | null> {
  const read = async (cache?: RequestCache) => {
    const [heights, links] = await Promise.all(['building-heights.json', 'building-heights-links.json'].map(f => readJson(`${dataUrl}${f}`, cache)));
    return [heights, links] as const;
  };
  let error: unknown;
  for (let attempt = 0; attempt <= PAUSES.length && !late.aborted; attempt++) {
    try {
      const first = await read();
      try { return joinRoofHeights(...first); } catch { return joinRoofHeights(...await read('reload')); }
    } catch (e) {
      error = e;
      if (e instanceof MissingFile || attempt === PAUSES.length) break;
      await new Promise(r => setTimeout(r, PAUSES[attempt]));
    }
  }
  if (!late.aborted) console.warn('Výšky budov se nenačetly, platí OSM:', (error as Error)?.message);
  return null;
}

export interface RoofHeightsRequest {
  /** Výsledek; nejpozději `ms` po zavolání null. Pozdní odpověď se zahodí, aby domy před hráčem nezměnily výšku. */
  within(ms: number): Promise<RoofHeights | null>;
}

/** Začne stahovat hned; lhůta běží až od chvíle, kdy na kóty čeká svět. */
export function requestRoofHeights(dataUrl: string): RoofHeightsRequest {
  const late = new AbortController();
  const colours = loadRoofColours(dataUrl).catch((error: unknown) => {
    if (!late.signal.aborted) console.warn('Barvy střech se nenačetly, platí OSM:', (error as Error)?.message);
    return null;
  });
  let ready: RoofHeights | null = null;
  const loading = loadRoofHeights(dataUrl, late.signal).catch(() => null).then(async heights => {
    ready = heights;
    const found = await Promise.race([colours, new Promise<null>(r => setTimeout(r, COLOURS_WAIT_MS, null))]);
    return found ? withRoofColours(heights ?? new Map(), found) : heights;
  });
  return {
    within: ms => new Promise(resolve => {
      const timer = setTimeout(() => {
        // Hotové kóty nesmějí propadnout jen proto, že se ještě čeká na barvy.
        console.warn(ready ? 'Barvy střech nedorazily včas, platí OSM.' : 'Výšky budov nedorazily včas, platí OSM.');
        resolve(ready);
        late.abort();
      }, ms);
      void loading.then(heights => { clearTimeout(timer); resolve(heights); });
    }),
  };
}
