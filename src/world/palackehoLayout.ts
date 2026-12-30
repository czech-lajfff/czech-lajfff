// Osa: střed mezi vozovkami OSM 28311614 a 476017586 (© přispěvatelé OpenStreetMap, ODbL).
// Pilíře, šířka a výšky IPR jsou zvlášť v iprPalackehoProfile.ts (CC BY 4.0).
// Postup a předlohy: docs/visuals/palackeho-most.md.
import { deckFrame } from './bridgeEdges';
import { PALACKEHO_ABUTMENT, PALACKEHO_HALF_WIDTH, PALACKEHO_PIERS, PALACKEHO_SURVEY as SURVEY } from './iprPalackehoProfile';

export { PALACKEHO_ABUTMENT, PALACKEHO_PIERS };

export const PALACKEHO = 'Palackého most';
const ax = -540.29, az = 1612.87, bx = -790.5, bz = 1650.3, hw = PALACKEHO_HALF_WIDTH;
const frame = deckFrame(ax, az, bx, bz);
export const PALACKEHO_FRAME = {
  ax, az, bx, bz, hw, ...frame,
  at: (s: number, o = 0) => ({ x: ax + s * frame.ux + o * frame.uz, z: az + s * frame.uz - o * frame.ux }),
};

/** Líc poprsních zdí původního mostu; širší mostovku z let 1950–1951 nesou konzoly. */
export const PALACKEHO_FACE = 5.6;
/** Vozovka 10,3 m, zbytek šířky jsou chodníky. */
export const PALACKEHO_ROAD = 5.15;
export const PALACKEHO_PARAPET = { offset: 7.1, width: 0.45, height: 1.1 };
export const PALACKEHO_PIER_HALF = 2.65;
/** Za opěrou vede pod mostem Hořejší nábřeží. */
export const PALACKEHO_UNDERPASS = 236.5;

/**
 * Podélný profil: mezi pilíři podle zaměření, na obou koncích přímka k ulici (`ends`: výška na začátku a konci mostu).
 * Oporou předmostí není země: ta za nábřežní zdí v mřížce po 10 m klesá k náplavce, i když ulice leží výš než most.
 */
export function palackehoProfile(datum: number, [east, west]: readonly number[]) {
  const [at, low] = SURVEY[SURVEY.length - 1];
  // poslední pole před Smíchovem je vodorovné, most se v něm neláme o víc než 2 %
  const line = [[0, east], ...SURVEY.map(([s, h]) => [s, h - datum]), [at + 12, low - datum], [frame.length, west]];
  const height = (s: number) => {
    const t = Math.max(0, Math.min(frame.length, s)), i = Math.max(1, line.findIndex(([a]) => a >= t));
    const [a, ha] = line[i - 1], [b, hb] = line[i];
    return ha + (hb - ha) * (t - a) / (b - a);
  };
  return { height, breaks: line.map(([s]) => s) };
}

/** Předmostí na Palackého náměstí: od konce mostu k líci nábřežní zdi se rozšiřuje do křižovatky; [staničení, polovina vozovky, polovina celku]. */
export const PALACKEHO_APRON = { near: [0, PALACKEHO_ROAD + 0.17, hw], far: [-6.9, 11.5, 13.8] } as const;
/** Leží bod na předmostí? */
export function onPalackehoApron(s: number, o: number): boolean {
  const { near, far } = PALACKEHO_APRON;
  return s <= 0 && s >= far[0] && Math.abs(o) <= near[2] + (far[2] - near[2]) * s / far[0];
}
/** Šířka obrubníku na předmostí; vozovka končí o tolik uvnitř vnějšího okraje pásu vozovky. */
export const PALACKEHO_APRON_CURB = 0.27;
/** Polovina jízdní plochy předmostí ve staničení `s`, bez obrubníků. */
export function palackehoApronRoadHalf(s: number): number {
  const { near, far } = PALACKEHO_APRON;
  return near[1] + (far[1] - near[1]) * s / far[0] - PALACKEHO_APRON_CURB;
}

export interface PalackehoSpan { a: number; b: number; crown: number; rise: number }

/** Sedm segmentových kleneb nad řekou. Koruna drží pod mostovkou i tam, kde nájezd klesá. */
export function palackehoSpans(height: (s: number) => number, water: number,
  arch: (a: number, b: number, crown: number, rise: number, s: number) => { y: number }): PalackehoSpan[] {
  const setback = PALACKEHO_PIER_HALF - 0.45;
  const ends = [0.8, ...PALACKEHO_PIERS.flatMap(s => [s - setback, s + setback]), PALACKEHO_ABUTMENT];
  return Array.from({ length: PALACKEHO_PIERS.length + 1 }, (_, i) => {
    const a = ends[i * 2], b = ends[i * 2 + 1];
    let rise = Math.min(4.3, (b - a) * 0.145), crown = Infinity;
    for (let k = 0; k <= 24; k++) {
      const s = a + (b - a) * k / 24;
      crown = Math.min(crown, height(s) - 1.75 - arch(a, b, 0, rise, s).y);
    }
    rise = Math.min(rise, crown - water - 0.9);
    return { a, b, crown, rise };
  });
}

/** Stožáry stojí v arkýřích nad pilíři (předloha: pohled z mostu ke Smíchovu). */
export function palackehoLamps() {
  return PALACKEHO_PIERS.flatMap(s => ([-1, 1] as const).map(side => ({
    s, side, ...PALACKEHO_FRAME.at(s, side * 7.3),
    yaw: Math.atan2(-side * frame.uz, side * frame.ux), // výložník nad vozovku
  })));
}

// Jen cesty po mostovce; ulice a schody na předmostích si generované lampy nechají.
const WAYS = new Set([28311614, 476017586, 397818112, 397819197, 397818269]);
export const hasPalackehoLamps = (id: number) => WAYS.has(id);
