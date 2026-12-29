// Generátor vzhledu postavy (C1a #62): seed + počasí → archetyp (tělo × střih), paleta 12 barev a výška.
// Čistá a deterministická funkce (stejný seed a počasí = stejná postava); chodec si vzhled vybere při vzniku a drží
// ho po celý život (C2a). Oblečení podle teploty, srážek a ročního období: tričko, košile, svetr, bunda, kabát,
// kalhoty, kraťasy, sukně a šaty, zimní čepice a šála. Barvy jsou sRGB 0xRRGGBB v pořadí PART.
import { SCHOOL_VEST, kitColors, tradeOf } from './workwear';
import { GOLD, HORN, SOOT, costumeWear, fits, isCostume } from './festive';
import { mulberry32 } from '../core/util';
import { PALETTE_SIZE, PART } from './rig';
import { ARCHETYPES, BODIES, CUT, archetypeIndex, type BodyKind, type Cut } from './archetypes';
import type { VisitorOrigin } from '../data/visitorOrigins';
import { FABRIC_COLORS, KNIT, KNIT_VIVID, WET, chooseWear, type HeadWear, type Hoodie, type Occasion, type Wear } from './wear';

/** počasí pro výběr oblečení (z `Weather`: `temp`, `p.rain`, `p.snow`; měsíc z `GameTime.today.m`) */
export interface DressWeather {
  /** teplota vzduchu, °C */
  temp: number;
  /** déšť 0–1 */
  rain?: number;
  /** sněžení 0–1 */
  snow?: number;
  /** sněhová pokrývka na zemi 0–1 */
  snowCover?: number;
  /** měsíc 1–12 (zimní měsíce: lidé se oblékají tepleji, i když je zrovna obleva) */
  month?: number;
  /** uvnitř budovy: prosinec ani sníh venku lidi do čepic neobléká, svršek ale odpovídá ročnímu období venku (`month`) */
  indoors?: boolean;
  /** člověk nese deštník; `false` = nemá ho a za deště si vezme bundu s kapucí; bez údaje se neví */
  umbrella?: boolean;
  /** obsluha: uvnitř má odložený kabát i bundu */
  staff?: boolean;
  /** ve voze MHD nebo pod střechou haly: lidé mají venkovní oblečení, ale část si sundá čepici a šálu a svlékne kapuci */
  sheltered?: boolean;
  /** svítí slunce; bez údaje ano (brýle proti slunci) */
  sun?: boolean;
  /** právě proběhl skok v čase (jiné datum, spánek): lidé se převléknou hned, i v záběru */
  jumped?: boolean;
}

export type TopWear = 'tshirt' | 'shirt' | 'sweater' | 'jacket' | 'coat';
export type BottomWear = 'trousers' | 'shorts' | 'skirt' | 'dress';

export interface Outfit { top: TopWear; bottom: BottomWear; winter: boolean }

export interface PersonLook {
  /** index v ARCHETYPES */
  arch: number;
  body: number;
  cut: Cut;
  /** rovnoměrné měřítko instance (výška = BODIES[body].height × scale) */
  scale: number;
  height: number;
  /** sRGB 0xRRGGBB podle PART */
  palette: number[];
  outfit: Outfit;
  /** osobní styl (látky, vzory, doplňky); u uniforem chybí */
  wear?: Wear;
}

const SKIN = [0xf3d2b8, 0xeac0a0, 0xd9a47c, 0xc08a62, 0x9a6845, 0x6e4a32];
/** plavá je v Česku spíš popelavá: žlutší odstíny na slunci svítily */
export const HAIR_YOUNG = [0x1f1610, 0x2e2018, 0x4a3020, 0x6b4a2c, 0x83694a, 0xaa9370, 0xc2b294, 0x7a3a22];

/** kde se člověk pohybuje: mezi místními, nebo na turistické trase středem města */
export type CrowdOrigin = 'local' | 'centre';
/**
 * Váhy odstínů pleti v % (pořadí SKIN). Barvu pleti žádná česká statistika neuvádí: je to náš ODHAD z původu obyvatel a hostů
 * podle ČSÚ. Praha k 31. 12. 2025: 26,0 % cizinců, z nich téměř polovina z Ukrajiny, dál Slovensko, Rusko, Vietnam, USA a Čína.
 * Hosté v ubytovacích zařízeních 2025: 81 % ze zahraničí, z nich 71,4 % z Evropy, 15,2 % z Asie, 8,7 % ze Severní Ameriky.
 * Zdroje a postup: docs/DEMOGRAFIE.md.
 */
export const SKIN_WEIGHTS: Record<CrowdOrigin, readonly number[]> = {
  local: [35, 45, 14.8, 4, 0.8, 0.4],
  centre: [28, 42, 18.5, 8, 2.2, 1.3],
};
/** váhy barev vlasů v % (pořadí HAIR_YOUNG) podle odstínu pleti: ve střední Evropě převažují hnědé a tmavě blond, zrzavé jsou vzácné */
const HAIR_FAIR = [3, 12, 25, 26, 20, 8, 4, 2], HAIR_WARM = [16, 30, 30, 16, 6, 1.5, 0, 0.5], HAIR_DARK = [60, 32, 8, 0, 0, 0, 0, 0];
export const HAIR_WEIGHTS: readonly (readonly number[])[] = [HAIR_FAIR, HAIR_FAIR, HAIR_WARM, HAIR_DARK, HAIR_DARK, HAIR_DARK];
const HAIR_ASIA = [72, 21, 5, 1, 0.5, 0, 0, 0.5], HAIR_SOUTH = [26, 34, 26, 9, 3, 1, 0, 1], HAIR_NORTH = [3, 9, 20, 25, 24, 11, 6, 2];
export type VisitorCountry = VisitorOrigin['id'];
/**
 * Váhy pleti a vlasů hosta podle země (ODHAD ze složení obyvatel, docs/DEMOGRAFIE.md). `hair` platí pro dva nejsvětlejší odstíny,
 * u východní Asie pro všechny; bez záznamu (`other`) zůstává rozložení středu města. Tvar tváře se podle země nemění.
 */
export const COUNTRY_LOOKS: Partial<Record<VisitorCountry, { skin: readonly number[]; hair: readonly number[]; dark?: boolean }>> = {
  germany: { skin: [38, 43, 12, 4.5, 1.5, 1], hair: HAIR_NORTH }, austria: { skin: [36, 45, 13, 4, 1.2, 0.8], hair: HAIR_FAIR },
  netherlands: { skin: [40, 38, 11, 6, 3, 2], hair: HAIR_NORTH }, uk: { skin: [44, 35, 7, 7, 4, 3], hair: HAIR_FAIR },
  poland: { skin: [42, 49, 8, 0.7, 0.2, 0.1], hair: HAIR_NORTH }, slovakia: { skin: [36, 48, 12.5, 3, 0.4, 0.1], hair: HAIR_FAIR }, ukraine: { skin: [38, 49, 12, 0.7, 0.2, 0.1], hair: HAIR_FAIR },
  usa: { skin: [32, 31, 14, 9, 7, 7], hair: HAIR_FAIR }, france: { skin: [27, 41, 17, 7, 4, 4], hair: HAIR_WARM },
  italy: { skin: [16, 45, 32, 5, 1.2, 0.8], hair: HAIR_SOUTH }, spain: { skin: [16, 43, 33, 6, 1.2, 0.8], hair: HAIR_SOUTH }, israel: { skin: [14, 36, 34, 12, 2.5, 1.5], hair: HAIR_SOUTH },
  'south-korea': { skin: [36, 46, 17, 1, 0, 0], hair: HAIR_ASIA, dark: true }, china: { skin: [28, 45, 24, 3, 0, 0], hair: HAIR_ASIA, dark: true }, 'other-asia': { skin: [12, 27, 27, 20, 11, 3], hair: HAIR_ASIA, dark: true },
};
const HAIR_SENIOR = [0x9a9a9a, 0xb8b8b4, 0xd8d6d0, 0x6e6a66, 0xc8c2b8];
const TSHIRT = [0xf2f2f0, 0x1c1c1e, 0xc8352e, 0x2f6fb0, 0x3a8a4a, 0xe8c547, 0x7a4a8c, 0xe07a3a, 0x9ac0d8, 0xe89ab0, 0x5a6470, 0x2a3a5a];
const SHIRT = [0xf6f6f2, 0xd8e4f0, 0xa8c4e0, 0xe8e0d0, 0xc8d8c0, 0x8aa0b8, 0xf0d8d8, 0x4a5a78];
const SWEATER = [0x6a2a2a, 0x2a3a5a, 0x4a5a3a, 0x8a8478, 0x3a3a3e, 0xb89a6a, 0x5a3a5a, 0x2a5a6a, 0xc8b8a0];
const JACKET = [0x1e2228, 0x2a3446, 0x3e4a32, 0x5a4632, 0x7a1e22, 0x2a4a6a, 0x1a1a1c, 0x6a6e72, 0xb0402a, 0x2a6a5a];
/** odlišné rukávy bundy: jen tmavé neutrální, ladí s každou barvou trupu */
export const SLEEVE_TONES = [0x1a1a1c, 0x1e2228, 0x2a3446, 0x33363c, 0x4a4d52];
const RAIN_JACKET = [0xd8b02a, 0xc8352e, 0x2a5aa0, 0x1e6a4a, 0x1a1a1c, 0x3a4250];
const COAT = [0x2a2a2e, 0x3a3228, 0x8a6a48, 0x1e2638, 0x5a1e26, 0x4a4a50, 0x6a5a48, 0x2e3a2e, 0xa89070];
const TROUSERS = [0x22283a, 0x2f3b55, 0x1c1c1c, 0x4a4a4f, 0x8a7a5c, 0x3b2f2a, 0x46506a, 0x6a6458, 0x2a2a30];
const SHORTS = [0x2f3b55, 0x8a7a5c, 0x4a5a3a, 0x1c1c1c, 0x6a7a8a, 0xc8b890, 0x3a4a6a];
const SKIRT = [0x1c1c1e, 0x2a3446, 0x7a1e22, 0x4a3a5a, 0x8a7a5c, 0x2f5a4a, 0xc8a0a8, 0x5a5a60];
const DRESS = [0xc8352e, 0x2f6fb0, 0xe8c547, 0x1c1c1e, 0xf2f2f0, 0x3a8a4a, 0xe89ab0, 0x7a4a8c, 0x9ac0d8];
const TIGHTS = [0x1a1a1c, 0x2a2a30, 0x3a3030, 0x4a3a32];
const SHOES = [0x1a1a1a, 0x3a2a1c, 0x5a5a5a, 0xe6e6e6, 0x6a4a2c, 0x2a3a5a, 0xc8c8c8];
const BOOTS = [0x1a1a1a, 0x3a2a1c, 0x4a3a2a, 0x2a2a2e];
const ACCENT = [0xb02a2a, 0x2a3a6a, 0x3a3a3e, 0xd8c8a0, 0x2a5a3a, 0x6a2a5a, 0xe8e8e0, 0xc87a2a, 0x5a7a9a];
// v prosinci a na sněhu má bundu nebo kabát každý, proto je výběr barev širší: jinak by dav splynul do tmavě modré a hnědé
// tmavé a přírodní barvy jsou v seznamu dvakrát, v pražské zimě převažují
const WINTER_JACKET = [0x1a1a1c, 0x2a2e34, 0x232c3c, 0x4a4d52, 0x454a38, 0x8c7f68, 0x33302e, 0x3a4a5c, 0x1e2228, 0xa82a2a, 0x24508a, 0xc8962a, 0x2f6a4a, 0x6a6e72, 0x7a1e22, 0xb85a2a, 0x2a7a8a, 0x5a3a6a, 0xd0cabc, 0x3e4a32, 0x2a3446, 0xa04a6a, 0x5a4632, 0x7a9ab0];
const WINTER_COAT = [0x1c1c1f, 0x232c3c, 0x5c5c60, 0xa08a6a, 0x3a3634, 0x2a2a2e, 0x9a7648, 0x5a1e26, 0x1e2638, 0x8a8a8c, 0x2e4a3a, 0xb8a888, 0x6a3a2a, 0x4a4a50, 0xc0b8a8, 0x7a3a4a, 0x3a5a7a, 0x6a5a48, 0x8a2a2a];
const SPORT = [0x1c1c1e, 0x2f6fb0, 0xc8352e, 0xe07a3a, 0x3a8a4a, 0x5a6470, 0x7a4a8c, 0xd2dc46, 0xf2f2f0];
/** běžecké legíny, šortky přes ně a boty: tmavé spodní díly, výrazné boty */
const LEGGINGS = [0x1a1a1d, 0x1a1a1d, 0x232a3a, 0x2c2f36, 0x33233a, 0x1f3238];
const RUN_SHORTS = [0x1c1c1e, 0x2a2e36, 0x22304a, 0x4a4d52, 0x2f5a6a];
const RUN_SHOES = [0xe6e6e6, 0xd2dc46, 0xe0563a, 0x2f8ac0, 0x1a1a1a, 0xd86a9a, 0x3aa08a, 0x5a5a5a];
const OFFICE_TOP = [0xf6f6f2, 0xd8e4f0, 0xa8c4e0, 0xe8e0d0, 0x2a3a5a, 0x3a3a3e, 0x8a8478];
const OFFICE_COAT = [0x2a2a2e, 0x1e2638, 0x4a4a50, 0x3a3228, 0x8a6a48, 0xa89070, 0x5a5a60];
const OFFICE_BOTTOM = [0x22283a, 0x1c1c1c, 0x4a4a4f, 0x2a2a30, 0x6a6458];
const DARK_SHOES = [0x1a1a1a, 0x3a2a1c, 0x2a2a2e];
const SNEAKERS = [0xe6e6e6, 0xc8c8c8, 0x5a5a5a, 0x1a1a1a, 0x2a3a5a];
const LINEN = [0xd8ccb4, 0xe6e0d2, 0xb8a888, 0x9aa6a8, 0xc8b8a0, 0x7a8478];
const LEATHERS = [0x1a1a1a, 0x3a2a1c, 0x6a4a2c, 0x5a3a28];
const WELLIES = [0x1f2b3a, 0x2f4a38, 0x1c1c1e, 0x5a2a30, 0xc8a22a, 0xb0352e, 0x2a6a9a];
const SANDALS = [0x3a2a1c, 0x6a4a2c, 0x1c1c1e, 0x9a7850, 0x4a3a30];
const EVENING_DRESS = [0x1c1c1e, 0x5a1e26, 0x1e2638, 0x2e4a3a, 0x4a3a5a];
const SWIMWEAR = [0x1f2b4a, 0x1c1c1e, 0x1f6a7a, 0xb0352e, 0x2f6fb0, 0x2f6a4a, 0xd07a4a, 0x5a3a5a, 0xc8a24a, 0x7a2a3a];
const WARDROBE = new Set([LINEN, LEATHERS, WELLIES, SANDALS, SWIMWEAR, TSHIRT, SHIRT, SWEATER, JACKET, SLEEVE_TONES, RAIN_JACKET, COAT, TROUSERS, SHORTS, SKIRT, DRESS, SHOES, BOOTS, ACCENT, WINTER_JACKET, WINTER_COAT, KNIT, KNIT_VIVID, SPORT, LEGGINGS, RUN_SHORTS, RUN_SHOES, OFFICE_TOP, OFFICE_COAT, EVENING_DRESS, ...Object.values(FABRIC_COLORS)].flat());
/** barva pochází z běžného šatníku generátoru (ne z dresu nebo uniformy, kterou dosadil jiný systém) */
export const isWardrobeColor = (c: number): boolean => WARDROBE.has(c);
const BLUE_EYES = 0x26373a, DARK_EYES = 0x241c17;
const EYES = [0x171719, DARK_EYES, BLUE_EYES, 0x34251d, 0x302a20];
const DETAILS = [0x5a5348, 0x72716b, 0x403a36, 0x817766, 0x454c50];

/** podíl dospělých mužů s oholenou hlavou (odhad) */
const SHAVED_SHARE = 0.05;
const TOTAL_WEIGHT = BODIES.reduce((s, b) => s + b.weight, 0);

/** sníh na zemi, od kterého je město bílé */
const SNOWY_GROUND = 0.15;
/** prosinec, sněžení nebo sníh na zemi: venku jsou všichni v bundě nebo kabátu a dlouhých kalhotách, většina i v čepici nebo šále */
export function deepWinter(w: DressWeather): boolean {
  return !w.indoors && (w.month === 12 || (w.snow ?? 0) > 0.05 || (w.snowCover ?? 0) > SNOWY_GROUND);
}

/** pocitová teplota pro oblékání: senioři a zimní měsíce tepleji, déšť chladněji */
export function dressTemp(w: DressWeather, senior: boolean): number {
  let t = w.temp - (senior ? 4 : 0) - 4 * (w.rain ?? 0);
  const m = w.month ?? 0;
  if (m === 12 || m === 1 || m === 2) t -= 2;
  else if (m >= 6 && m <= 8) t += 1;
  if (deepWinter(w) || (w.snow ?? 0) > 0.05) t = Math.min(t, -1);
  return t;
}

/**
 * Svršky lidí uvnitř podle měsíce: v topné sezóně dlouhý rukáv a svetr, část návštěvníků má rozepnutý kabát nebo bundu,
 * v dubnu a říjnu i pár triček; od května do září rozhoduje pokojová teplota. Podíly (součet od nuly) jsou odhad.
 * `feel` je pocitová teplota pro spodní díl, boty a punčochy.
 */
const INDOOR_SEASONS = {
  cold: { feel: 9.5, tops: [['shirt', 0.38], ['sweater', 0.82], ['jacket', 0.9], ['coat', 1]] },
  mild: { feel: 13.5, tops: [['tshirt', 0.15], ['shirt', 0.52], ['sweater', 0.88], ['jacket', 1]] },
} as const satisfies Record<string, { feel: number; tops: readonly (readonly [TopWear, number])[] }>;
const indoorSeason = (w: DressWeather) => !w.indoors || !w.month || (w.month >= 5 && w.month <= 9) ? null
  : w.month === 4 || w.month === 10 ? INDOOR_SEASONS.mild : INDOOR_SEASONS.cold;

const HOODS: ReadonlySet<HeadWear | null> = new Set<HeadWear | null>(['hood', 'parka']);

type Rnd = () => number;
const pick = <T>(r: Rnd, a: readonly T[]): T => a[Math.floor(r() * a.length)];
/** index podle vah z jediného náhodného čísla, stejně jako `pick`: pořadí losů, a tím oblečení, se nemění */
function weighted(r: Rnd, weights: readonly number[]): number {
  let x = r() * weights.reduce((a, b) => a + b, 0), i = 0;
  while (i < weights.length - 1 && x >= weights[i]) x -= weights[i++];
  return i;
}

/** Podrážka je vždy tmavší než svršek boty, ale ponechá jeho barevný odstín. */
export function shoeSoleColor(color: number): number {
  const c = [(color >>> 16) & 255, (color >>> 8) & 255, color & 255];
  return c.map(v => Math.max(12, Math.round(v * 0.42))).reduce((n, v) => (n << 8) | v, 0);
}

function drawBody(r: Rnd, kind?: BodyKind): number {
  const weight = (b: (typeof BODIES)[number]) => !kind || b.kind === kind ? b.weight : 0;
  let w = r() * (kind ? BODIES.reduce((sum, b) => sum + weight(b), 0) : TOTAL_WEIGHT), body = 0;
  while (body < BODIES.length - 1 && w >= weight(BODIES[body])) { w -= weight(BODIES[body]); body++; }
  return body;
}
const personRandom = (seed: number): Rnd => {
  const r = mulberry32(Math.imul(seed | 0, 0x9e3779b1) ^ 0x5bd1e995);
  r(); // první hodnota mulberry32 pro blízké seedy koreluje
  return r;
};
/** tělo člověka z tohoto semínka (index v BODIES), bez výběru oblečení */
export const bodyOf = (seed: number): number => drawBody(personRandom(seed));
/** totéž počasí pro lidi pod střechou: ve voze MHD, v hale metra */
export const underRoof = (w: DressWeather): DressWeather => ({ ...w, sheltered: true });

/** do vody a na slunce se lidé svlékají od této teploty vzduchu (°C), jen v červnu až srpnu */
export const SWIM_TEMP = 25;
export const swimWeather = (w: DressWeather): boolean => !w.indoors && !w.sheltered && w.temp >= SWIM_TEMP && (w.rain ?? 0) < 0.1 && (w.month ?? 7) >= 6 && (w.month ?? 7) <= 8;
/** podíl dospělých na pláži, kteří jsou v plavkách; ostatní zůstávají v tričku a kraťasech */
const SWIMWEAR_SHARE = 0.78;

/** jak se lidé liší v zimomřivosti (°C na obě strany): v téže teplotě má jeden tričko a druhý mikinu */
const WARMTH_SPREAD = 2.4;

/** vrchní díl podle pocitové teploty (bez ohledu na tělo) */
function chooseTop(r: Rnd, t: number, rain: number): TopWear {
  const x = r();
  let top: TopWear;
  if (t >= 22) top = x < 0.7 ? 'tshirt' : 'shirt';
  else if (t >= 16) top = x < 0.4 ? 'tshirt' : x < 0.72 ? 'shirt' : x < 0.88 ? 'sweater' : 'jacket';
  else if (t >= 9) top = x < 0.08 ? 'shirt' : x < 0.33 ? 'sweater' : x < 0.8 ? 'jacket' : 'coat';
  else if (t >= 1) top = x < 0.05 ? 'sweater' : x < 0.55 ? 'jacket' : 'coat';
  else top = x < 0.45 ? 'jacket' : 'coat';
  // v dešti (pod 22 °C) přes tričko a svetr bunda
  if (rain > 0.3 && t < 22 && (top === 'tshirt' || top === 'shirt' || top === 'sweater') && r() < 0.6) top = 'jacket';
  return top;
}

/** svršek uvnitř; obsluha má místo kabátu a bundy svetr */
function indoorTop(r: Rnd, tops: readonly (readonly [TopWear, number])[], staff: boolean): TopWear {
  const x = r(), top = (tops.find(([, to]) => x < to) ?? tops[tops.length - 1])[0];
  return staff && (top === 'jacket' || top === 'coat') ? 'sweater' : top;
}

/**
 * Vzhled postavy ze seedu a počasí. Tělo podle vah `BODIES`, střih z oblečení (zimní = čepice nebo
 * šála), měřítko v rozsahu těla. Děti nenosí kabát (bunda), sukni a šaty jen ženská těla.
 * `country`: země hosta, mění jen váhy pleti, vlasů a očí; tvář se z nich odvozuje, proto ji drž u člověka beze změny.
 */
export function generatePerson(seed: number, weather: DressWeather, kind?: BodyKind, origin: CrowdOrigin = 'local', purpose: Occasion = 'everyday', country?: VisitorCountry): PersonLook {
  const r = personRandom(seed);
  const body = drawBody(r, kind);
  const B = BODIES[body], senior = B.kind === 'senior', child = B.kind === 'child';
  const scale = B.scale[0] + r() * (B.scale[1] - B.scale[0]);
  // povahové losy mají vlastní řadu: nemění tělo ani výšku
  const own = mulberry32(Math.imul(seed ^ 0x7f4a7c15, 0x85ebca6b));
  own();
  const chill = (own() + own() - 1) * WARMTH_SPREAD, sleeves = (own(), own());
  // pleť, vlasy a oči také: počet losů na oblečení závisí na počasí a jiný den by byl jiný člověk
  const self = mulberry32(Math.imul(seed ^ 0x2c1b3c6d, 0x9e3779b1));
  self();
  const why: Occasion = child && (purpose === 'office' || purpose === 'evening') || senior && purpose === 'run' || B.kind !== 'adult' && purpose === 'work' || !child && purpose === 'school'
    || isCostume(purpose) && !fits(purpose, B.kind, B.female) ? 'everyday' : purpose;
  const jobs = mulberry32(Math.imul(seed ^ 0x1f83d9ab, 0x5be0cd19)), trade = (jobs(), why === 'work') ? tradeOf(jobs(), B.female) : null, mask = isCostume(why) ? costumeWear(why, jobs(), jobs()) : null;
  const formal = why === 'office' || why === 'evening', running = why === 'run';
  const deep = deepWinter(weather), rain = weather.rain ?? 0;
  // běžci je tepleji o tolik, že i v mrazu stačí lehká bunda
  // u vody a při běhu se uvnitř nosí totéž celý rok
  const water = why === 'beach' || why === 'bathe', season = running || water ? null : indoorSeason(weather);
  const t = (season ? season.feel : dressTemp(weather, senior)) + (deep ? 0 : chill) + (running && !deep ? 7 : 0);

  let top = season ? indoorTop(r, season.tops, !!weather.staff) : chooseTop(r, t, rain);
  // kdo nemá deštník, jde do deště v bundě s kapucí
  if (weather.umbrella === false && rain > WET && t < 22 && !weather.sheltered && !weather.indoors && !formal) top = 'jacket';
  if (running) top = deep || t < 13 || rain > 0.5 ? 'jacket' : 'tshirt';
  else if (formal) {
    // Pod 9 °C chooseTop košili venku nepovoluje ani místo pánského svetru.
    if (top === 'sweater' && !B.female) top = !season && t < 9 ? 'coat' : 'shirt';
    else if (top === 'tshirt') top = 'shirt';
    else if (top === 'jacket' && t < 12) top = 'coat';
  }
  if (trade) top = season ? 'shirt' : t < 14 && trade !== 'kitchen' || t < 6 ? 'jacket' : t < 19 || trade !== 'craft' ? 'shirt' : 'tshirt'; // vesta jen přes dlouhý rukáv
  if (why === 'school' && top === 'tshirt') top = 'shirt';
  // Mikuláš a čert v kabátu, anděl a čarodějnice ve svetru a sukni, kluk v bundě
  if (mask) top = why === 'mikulas' || why === 'devil' ? 'coat' : B.female ? 'sweater' : 'jacket';
  // u vody za tepla tričko a kraťasy; děti jsou takhle oblečené vždy
  const beach = water && t >= 21 && rain < 0.3;
  if (beach) top = 'tshirt';
  if (child && top === 'coat') top = 'jacket';
  const has = (c: Cut) => B.cuts.includes(c);
  if (top === 'coat' && !has(CUT.COAT)) top = 'jacket';

  // spodní díl
  const x = r();
  let bottom: BottomWear = 'trousers';
  if (B.female && has(CUT.SKIRT)) {
    if (top === 'jacket' || top === 'coat') bottom = x < (t >= 9 ? 0.2 : 0.08) ? 'skirt' : 'trousers';
    else if (t >= 22) bottom = x < 0.3 ? 'dress' : x < 0.62 ? 'skirt' : x < 0.82 ? 'shorts' : 'trousers';
    else if (t >= 16) bottom = x < 0.15 ? 'dress' : x < 0.4 ? 'skirt' : x < 0.47 ? 'shorts' : 'trousers';
    else bottom = x < 0.25 ? 'skirt' : 'trousers';
    if (senior && bottom === 'shorts') bottom = 'skirt';
  } else if (t >= 22) bottom = x < (senior ? 0.25 : child ? 0.7 : 0.5) ? 'shorts' : 'trousers';
  else if (t >= 17 && rain < 0.3) bottom = x < (child ? 0.35 : 0.12) ? 'shorts' : 'trousers';
  if ((top === 'jacket' || top === 'coat') && bottom === 'dress') bottom = 'skirt';
  if (bottom === 'shorts' && (top === 'jacket' || top === 'coat') && t < 16) bottom = 'trousers';

  if (bottom === 'shorts' && rain >= 0.5 && t < 24) bottom = 'trousers';
  if (beach && (child || bottom === 'trousers')) bottom = 'shorts';
  if (running) bottom = !deep && t >= 14 ? 'shorts' : 'trousers';
  else if (formal && bottom === 'shorts') bottom = B.female && has(CUT.SKIRT) && x < 0.75 ? 'skirt' : 'trousers';
  if (why === 'evening' && B.female && has(CUT.SKIRT) && bottom === 'trousers' && x > 0.55 && t >= 9) bottom = top === 'jacket' || top === 'coat' ? 'skirt' : 'dress';
  if (deep || trade || mask) bottom = mask && B.female && why !== 'devil' ? 'skirt' : 'trousers';

  // zimní doplňky (čepice a šála) jen k bundě nebo kabátu
  const winterP = season ? 0 : t < -2 ? 0.75 : t < 3 ? 0.45 : t < 8 ? 0.15 : 0;
  const dressed = (top === 'jacket' || top === 'coat') && (r() < winterP || deep || !!mask);

  // paleta
  const pal = new Array<number>(PALETTE_SIZE).fill(0);
  const from = country && COUNTRY_LOOKS[country], tone = weighted(self, from ? from.skin : SKIN_WEIGHTS[origin]), skin = SKIN[tone];
  pal[PART.SKIN] = skin;
  pal[PART.HAIR] = senior ? pick(self, HAIR_SENIOR) : HAIR_YOUNG[weighted(self, from && (tone < 2 || from.dark) ? from.hair : HAIR_WEIGHTS[tone])];
  // pleš u starších mužů s krátkými vlasy: čepička v barvě kůže
  if (!B.female && senior && self() < 0.15) pal[PART.HAIR] = skin;
  // oholená hlava: dospělí muži, z vlastního losu, aby ostatní rysy zůstaly
  if (!B.female && B.kind === 'adult' && mulberry32(seed ^ 0x51ed270b)() < SHAVED_SHARE) pal[PART.HAIR] = skin;
  let topColor = top === 'tshirt' ? pick(r, TSHIRT) : top === 'shirt' ? pick(r, SHIRT) : top === 'sweater' ? pick(r, SWEATER)
    : top === 'jacket' ? (rain > 0.3 && r() < 0.5 ? pick(r, RAIN_JACKET) : pick(r, deep ? WINTER_JACKET : JACKET)) : pick(r, deep ? WINTER_COAT : COAT);
  const tint = own(), choose = (list: readonly number[]) => list[Math.floor(tint * list.length)];
  if (running) topColor = choose(SPORT);
  else if (formal && top !== 'jacket') topColor = choose(top === 'coat' ? OFFICE_COAT : OFFICE_TOP);
  pal[PART.TOP] = topColor;
  pal[PART.SLEEVE] = top === 'tshirt' ? skin : topColor;
  const cold = t < 12;
  if (bottom === 'dress') {
    pal[PART.BOTTOM] = why === 'evening' ? pick(r, EVENING_DRESS) : pick(r, DRESS);
    pal[PART.TOP] = pal[PART.BOTTOM];
    pal[PART.SLEEVE] = r() < 0.6 ? skin : pal[PART.BOTTOM];
  } else pal[PART.BOTTOM] = bottom === 'shorts' ? pick(r, SHORTS) : bottom === 'skirt' ? pick(r, SKIRT) : pick(r, TROUSERS);
  if (bottom !== 'dress' && (formal || running)) { r(); pal[PART.BOTTOM] = OFFICE_BOTTOM[Math.floor(own() * (running ? 4 : OFFICE_BOTTOM.length))]; }
  // holeň: kraťasy a sukně v teple holé nohy, v chladu punčocháče (od 20 °C jen k večerním šatům); kalhoty v barvě kalhot
  const tights = (bottom === 'skirt' || bottom === 'dress') && (cold || r() < 0.2) ? pick(r, TIGHTS) : skin;
  pal[PART.SHIN] = bottom === 'shorts' || bottom === 'skirt' || bottom === 'dress' ? (t < 20 || why === 'evening' ? tights : skin) : pal[PART.BOTTOM];
  pal[PART.SHOES] = t < 3 ? pick(r, BOOTS) : pick(r, SHOES);
  if (t >= 3 && formal) pal[PART.SHOES] = DARK_SHOES[pal[PART.SHOES] % DARK_SHOES.length];
  else if (running || bottom === 'shorts' || why === 'tourist' && t >= 3) pal[PART.SHOES] = SNEAKERS[pal[PART.SHOES] % SNEAKERS.length];
  pal[PART.ACCENT] = pick(r, ACCENT);
  // Barevné bloky zimních sportovních bund a vyhrnuté rukávy v horku:
  // mění se jen paleta, ne střih ani počet dílů (také v redukovaném LOD).
  if (top === 'jacket' && r() < 0.4) { const c = pick(r, SLEEVE_TONES); if (sleeves < 0.4 && !formal) pal[PART.SLEEVE] = c; }
  if (top === 'shirt' && bottom !== 'dress' && t >= 22 && r() < 0.55) pal[PART.SLEEVE] = skin;
  const kit = trade && kitColors(trade, jobs(), jobs());
  if (kit) {
    pal[PART.TOP] = topColor = kit.top;
    pal[PART.SLEEVE] = top === 'tshirt' ? skin : kit.sleeve;
    pal[PART.BOTTOM] = pal[PART.SHIN] = kit.bottom; pal[PART.SHOES] = kit.shoes;
  }
  if (mask) { pal[PART.TOP] = pal[PART.SLEEVE] = topColor = mask.top; pal[PART.BOTTOM] = mask.bottom; pal[PART.SHIN] = bottom === 'trousers' ? mask.bottom : why === 'angel' ? 0xe4e2dc : TIGHTS[0]; pal[PART.SHOES] = mask.shoes; }
  // vesta přes bundu: rukávy zůstávají v její barvě
  if (why === 'school') { if (pal[PART.SLEEVE] === skin) pal[PART.SLEEVE] = topColor; pal[PART.TOP] = topColor = SCHOOL_VEST; }
  // tmavší pleť má jen hnědé oči
  const eyes = pick(self, EYES);
  pal[PART.FACE] = (tone > 2 || from?.dark) && eyes === BLUE_EYES ? DARK_EYES : eyes;
  pal[PART.DETAIL] = pick(self, DETAILS);
  const wear = chooseWear({ seed, kind: B.kind, female: B.female, hat: !!B.hat, occasion: why, t, rain: weather.indoors || weather.sheltered ? 0 : rain, snow: weather.snow ?? 0, sun: weather.sun ?? true, top, topColor, winter: dressed, inside: weather.sheltered || weather.indoors, deep, bare: pal[PART.SHIN] === skin, dress: bottom === 'dress', umbrella: weather.umbrella });
  // pracovní oděv: pevná látka, zapnutý, bez kabelky; čepice a šála zůstávají vlastní
  if (trade) Object.assign(wear, { trade, fabric: top === 'jacket' ? 'shell' : 'cotton', topColor, pattern: 'plain', closed: top === 'jacket', trousers: 'chino', shoes: 'boot', tank: false, bag: null, sunglasses: false });
  if (mask) Object.assign(wear, { ...mask.wear, fabric: top === 'coat' ? 'wool' : top === 'jacket' ? 'shell' : why === 'angel' ? 'cotton' : 'knit' });
  if (why === 'school') Object.assign(wear, { vest: true, fabric: 'shell', topColor, pattern: 'plain', closed: top === 'jacket', tank: false, bag: null });
  if (running) {
    // spodní díl a boty z vlastní řady: barva legín a šortek pod sebou se smí lišit, holá noha zůstane
    if (bottom === 'shorts') pal[PART.BOTTOM] = RUN_SHORTS[Math.floor(jobs() * RUN_SHORTS.length)];
    else if (wear.leggings) { pal[PART.SHIN] = LEGGINGS[Math.floor(jobs() * LEGGINGS.length)]; pal[PART.BOTTOM] = wear.leggings === 'under' ? RUN_SHORTS[Math.floor(jobs() * RUN_SHORTS.length)] : pal[PART.SHIN]; if (wear.leggings === 'under') bottom = 'shorts'; }
    pal[PART.SHOES] = RUN_SHOES[Math.floor(own() * RUN_SHOES.length)];
  }
  if (HOODS.has(wear.head)) wear.headColor = wear.topColor; // pracovní bunda a vesta mají vlastní barvu
  // lněné kalhoty mají světlé přírodní barvy
  if (wear.trousers === 'linen' && bottom === 'trousers') { pal[PART.BOTTOM] = pal[PART.SHIN] = LINEN[pal[PART.BOTTOM] % LINEN.length]; }
  // barva bot podle druhu; los barvy zůstává
  if (running) { /* běžecké boty už barvu mají */ } else if (wear.shoes === 'sneaker') { if (!SNEAKERS.includes(pal[PART.SHOES])) pal[PART.SHOES] = SNEAKERS[pal[PART.SHOES] % SNEAKERS.length]; }
  else if (wear.shoes === 'wellies') pal[PART.SHOES] = (child ? WELLIES : WELLIES.slice(0, 4))[pal[PART.SHOES] % (child ? WELLIES.length : 4)];
  else if (wear.shoes === 'sandal') pal[PART.SHOES] = SANDALS[pal[PART.SHOES] % SANDALS.length];
  else if (wear.shoes === 'boot') { if (!trade && !BOOTS.includes(pal[PART.SHOES])) pal[PART.SHOES] = BOOTS[pal[PART.SHOES] % BOOTS.length]; }
  else if (SNEAKERS.includes(pal[PART.SHOES]) && !DARK_SHOES.includes(pal[PART.SHOES])) pal[PART.SHOES] = LEATHERS[pal[PART.SHOES] % LEATHERS.length];
  if (wear.topColor !== topColor) { if (pal[PART.SLEEVE] === topColor || wear.fabric === 'leather') pal[PART.SLEEVE] = wear.topColor; pal[PART.TOP] = wear.topColor; }
  // uvnitř rozepnuto a bez pokrývky hlavy (klobouk seniora, kšiltovka)
  if (season && !mask) { wear.closed = false; wear.head = null; }
  if (weather.sheltered || weather.indoors) { wear.gloves = null; wear.sunglasses = false; if (wear.head === 'hood' || wear.head === 'parka') wear.head = null; }
  // Jednoduchá postava má čepici (ACCENT) i šálu (SPARE) v jediném zimním střihu: chybějící šála je límec v barvě svršku,
  // chybějící čepice vlasy. Klobouk s krempou má starší muž jen tehdy, když ho nosí i v Ultra, jinak střih s čepicí.
  const capped = wear.head !== null && wear.head !== 'headband' && wear.head !== 'sweatband', winter = dressed && (capped || wear.scarf !== null), plain = !!B.hat && wear.head !== 'hat';
  // kapuci má i jednoduchá postava, mimo zimu ji kreslí zimní střih v barvě bundy
  const covered = winter || top === 'jacket' && HOODS.has(wear.head);
  if (covered) { pal[PART.ACCENT] = capped ? wear.headColor : pal[PART.HAIR]; pal[PART.SPARE] = wear.scarf ?? pal[PART.TOP]; }
  if (mask) { pal[PART.ACCENT] = wear.headColor; pal[PART.SPARE] = why === 'devil' ? HORN : why === 'mikulas' ? GOLD : wear.scarf ?? pal[PART.TOP]; if (why === 'mikulas') pal[PART.HAIR] = 0xdedbd4; if (why === 'devil') pal[PART.DETAIL] = SOOT; }
  const cut: Cut = why === 'mikulas' ? CUT.COAT_MITRE : why === 'witch' && B.female ? CUT.SKIRT_WITCH : why === 'devil' ? CUT.COAT_HORNS : why === 'angel' ? CUT.SKIRT_HALO : top === 'coat' ? (winter ? (plain ? CUT.COAT_CAP : CUT.COAT_WINTER) : CUT.COAT)
    : top === 'jacket' ? (covered ? (plain ? CUT.JACKET_CAP : CUT.JACKET_WINTER) : CUT.JACKET)
    : bottom === 'skirt' || bottom === 'dress' ? CUT.SKIRT : CUT.CASUAL;
  const arch = archetypeIndex(body, cut);
  if (arch < 0) throw new Error(`tělo ${B.id} nenosí střih ${cut}`);
  pal[PART.SOLE] = shoeSoleColor(pal[PART.SHOES]);
  if (beach) wear.socks = skin; // k vodě se nenosí ponožky
  if (water && !child && swimWeather(weather)) {
    const wears = own(), style = own(), dye = SWIMWEAR[Math.floor(own() * SWIMWEAR.length)];
    if (why === 'bathe' || wears < SWIMWEAR_SHARE) {
      wear.swim = { style: B.female ? (style < (senior ? 0.85 : 0.45) ? 'onepiece' : 'bikini') : style < 0.72 ? 'trunks' : 'fitted', color: dye };
      Object.assign(wear, { head: null, scarf: null, gloves: null, bag: null, sunglasses: wear.sunglasses && why === 'beach' });
      // jednoduchá postava: muž trup v barvě kůže a kraťasy, žena jednobarevný úbor
      pal[PART.TOP] = B.female ? dye : skin;
      pal[PART.BOTTOM] = dye;
      pal[PART.SLEEVE] = pal[PART.SHIN] = pal[PART.SHOES] = pal[PART.SOLE] = skin;
      return { arch: archetypeIndex(body, CUT.CASUAL), body, cut: CUT.CASUAL, scale, height: B.height * scale, palette: pal, outfit: { top: 'tshirt', bottom: 'shorts', winter: false }, wear };
    }
  }
  const look: PersonLook = { arch, body, cut, scale, height: B.height * scale, palette: pal, outfit: { top, bottom, winter }, wear };
  // kapsáčová bunda ani šála k běhu nepatří: v chladu mikina na zip
  return running && top === 'jacket' ? inHoodie(look, 'zip') : look;
}

/**
 * Týž člověk v mikině s kapucí (rozcvička, hřiště, procházka). `color` nahradí barvu svršku. Tělo, tvář, vlasy, nohy i čepice
 * zůstanou; jednoduchá postava má dlouhé rukávy v barvě mikiny. Sukně a šaty zůstanou pod ní.
 */
export function inHoodie(look: PersonLook, hoodie: Hoodie, color = look.palette[PART.TOP]): PersonLook {
  const skirt = look.outfit.bottom === 'skirt' || look.outfit.bottom === 'dress', cut = skirt ? CUT.SKIRT : CUT.CASUAL, palette = look.palette.slice();
  palette[PART.TOP] = palette[PART.SLEEVE] = color;
  const head = look.wear && HOODS.has(look.wear.head) ? null : look.wear?.head ?? null;
  return { ...look, arch: archetypeIndex(look.body, cut), cut, palette, outfit: { ...look.outfit, top: 'sweater', bottom: look.outfit.bottom === 'dress' ? 'skirt' : look.outfit.bottom, winter: false },
    wear: look.wear && { ...look.wear, fabric: 'sweat', hoodie, topColor: color, pattern: 'plain', closed: false, tank: false, scarf: null, head, print: undefined } };
}

/** Člověk při práci (řidič, obsluha): kdo ze semínka vyjde jako dospělý, zůstane stejný, místo dítěte a seniora nastoupí dospělý. */
export function generateWorker(seed: number, weather: DressWeather, origin?: CrowdOrigin): PersonLook {
  const look = generatePerson(seed, weather, undefined, origin);
  return BODIES[look.body].kind === 'adult' ? look : generatePerson(seed, weather, 'adult', origin);
}

/** Řidič soukromého auta: kdokoli dospělý včetně seniorů, jen místo dítěte nastoupí dospělý. */
export function generateDriver(seed: number, weather: DressWeather, origin?: CrowdOrigin): PersonLook {
  const look = generatePerson(seed, weather, undefined, origin);
  return BODIES[look.body].kind === 'child' ? generatePerson(seed, weather, 'adult', origin) : look;
}

/** ověří, že archetyp patří k tělu (pro testy a ladění) */
export function lookIsConsistent(l: PersonLook): boolean {
  const a = ARCHETYPES[l.arch];
  return !!a && a.body === l.body && a.cut === l.cut && l.palette.length === PALETTE_SIZE;
}

const KNITTED: ReadonlySet<HeadWear> = new Set<HeadWear>(['beanie', 'pom', 'slouch', 'beret']);
/** jak daleko se dva lidé ve stejném svršku ještě vidí vedle sebe (m) */
const NEIGHBOUR_R = 8;
/** Při vzniku chodce rozliš sousedy barvou svršku a čepice, ať stojí vedle sebe v jakémkoli střihu.
 * Nevybírá jinou geometrii (stín i vzdálené LOD mají stále stejnou cenu). */
export function distinguishNeighbours(look: PersonLook, x: number, z: number,
  neighbours: readonly { x: number; z: number; look: PersonLook }[]): PersonLook {
  let tops: Set<number> | undefined, caps: Set<number> | undefined;
  for (const n of neighbours) {
    if ((x - n.x) ** 2 + (z - n.z) ** 2 > NEIGHBOUR_R ** 2) continue;
    (tops ??= new Set()).add(n.look.palette[PART.TOP]);
    if (n.look.outfit.winter && n.look.wear?.head !== null) (caps ??= new Set()).add(n.look.palette[PART.ACCENT]);
  }
  const { top, bottom, winter } = look.outfit, dyes = look.wear && FABRIC_COLORS[look.wear.fabric], old = look.palette[PART.TOP], cap = look.palette[PART.ACCENT];
  const free = (list: readonly number[], from: number, used: Set<number>): number => {
    const start = list.indexOf(from);
    for (let i = 1; i <= list.length; i++) { const c = list[(start + i) % list.length]; if (!used.has(c)) return c; }
    return from;
  };
  let out = look;
  if (look.wear?.swim || look.wear?.trade || look.wear?.vest || look.wear?.costume) return out; // plavky, pracovní oděv, vesta a maska mají barvu svou
  if (tops?.has(old)) {
    const next = free(dyes ?? (bottom === 'dress' ? DRESS : top === 'coat' ? (winter ? WINTER_COAT : COAT) : top === 'jacket' ? (winter ? WINTER_JACKET : JACKET)
      : top === 'sweater' ? SWEATER : top === 'shirt' ? SHIRT : TSHIRT), old, tops);
    if (next !== old) {
      const pal = look.palette.slice();
      pal[PART.TOP] = next;
      if (pal[PART.SLEEVE] === old) pal[PART.SLEEVE] = next;
      // límec místo šály a kapuce mají barvu bundy
      const hood = HOODS.has(look.wear?.head ?? null);
      if ((winter || hood) && !look.wear?.scarf) pal[PART.SPARE] = next;
      if (hood) pal[PART.ACCENT] = next;
      if (bottom === 'dress') pal[PART.BOTTOM] = next;
      out = { ...out, palette: pal, wear: out.wear && { ...out.wear, topColor: next, ...(hood && { headColor: next }) } };
    }
  }
  if (winter && look.wear?.head && KNITTED.has(look.wear.head) && out.wear && KNIT.includes(cap) && caps?.has(cap)) {
    const next = free(KNIT, cap, caps);
    if (next !== cap) {
      const pal = out.palette.slice();
      pal[PART.ACCENT] = next;
      out = { ...out, palette: pal, wear: { ...out.wear, headColor: next } };
    }
  }
  return out;
}

/** Koho déšť zastihne v bundě bez deštníku, ten si jen přetáhne kapuci; barvy, střih ani tělo se nemění. `null`, když kapuci nemá nebo ji už má na hlavě. */
export function raiseHood(look: PersonLook): PersonLook | null {
  const w = look.wear;
  if (!w || look.outfit.top !== 'jacket' || (w.fabric !== 'shell' && w.fabric !== 'puffer') || w.costume || w.trade || w.vest || !(w.head === null || w.head === 'beanie' || w.head === 'cap')) return null;
  const cut: Cut = BODIES[look.body].hat ? CUT.JACKET_CAP : CUT.JACKET_WINTER, arch = archetypeIndex(look.body, cut);
  if (arch < 0) return null;
  const palette = look.palette.slice();
  palette[PART.ACCENT] = w.topColor; palette[PART.SPARE] = w.scarf ?? palette[PART.TOP];
  return { ...look, arch, cut, palette, wear: { ...w, head: 'hood', headColor: w.topColor } };
}
