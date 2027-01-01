// Členění fasád LOD0 sdílené stavbou geometrie (worker) a shaderem budov (Buildings.ts):
// aFac = (u od začátku průčelí, v nad terénem, délka průčelí [s plánem parteru nebo kód profilu × PROFILE_FLAG], okap nad terénem + STYLE_FLAG × styl).
// Osy oken se rozpočítají na délku průčelí a patra na výšku po okap, takže okno nikdy neuřízne nároží ani střecha.
// Délka a okap se zaokrouhlují na 5 cm: počet os a pater pak nezávisí na zaokrouhlení při interpolaci v shaderu.
import { isLetnaHistoricalFront } from './districtFacadeProfiles';
import type { BuildingClass } from './buildingClass';
import { PROFILE_FLAG, type ModernFacadeProfile } from './modernFacadeProfile';
import { hash01, ringArea } from '../core/util';

/** rozteč os oken a výška patra, ke kterým se zaokrouhluje (m) */
export const BAY_W = 3.1, FLOOR_H = 3.3;
/** posun zaokrouhlení: délky a výšky po 5 cm nikdy neleží na hranici dvou počtů */
export const BAY_ROUND = 0.503;
export const PARTER_H = 3.6;
/** Aby se vešlo ostění portálu (1,74 m), stačí užší průčelí než pro okna pater. */
export const MIN_PORTAL_WALL = 1.8;
export const MIN_WINDOW_WALL = 2.4, MIN_STUCCO_WALL = 5;
/** hrany, které se lámou méně, tvoří jedno průčelí (sin úhlu, ~17°) */
const RUN_SIN = 0.3;

/**
 * Výzdoba podle fotografií Mostecké, Celetné a Staroměstského náměstí (docs/VISUALS.md):
 * 0 = hladká omítka, 1 = bosovaná nároží a rovné nadokenní římsy, 2 = bosované přízemí a trojúhelné frontony
 * v prvním patře, 3 = lizény mezi osami a rovné nadokenní římsy; jen konkrétní domy (FACADE_HOUSES):
 * 4 = psaníčkové sgrafito, 5 = sgrafitové vlysy mezi patry a pole mezi okny, 6 = malovaná fasáda s rostlinným ornamentem;
 * 7 = panel, 8 = kancelář, 9 = hala
 */
export type FacadeStyle = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export const PANEL_STYLE = 7, OFFICE_STYLE = 8, HALL_STYLE = 9;
export const STYLE_FLAG = 800;
/** Záporné aFac.w je průčelí ve svahu: spodní část = původní kód po 5 cm
 * (styl 0–9, bez štítu), horní = chodník nad patou domu po 25 cm.
 * I maximum je přesné celé číslo ve Float32 (< 2^24). */
export const STREET_FLAG = 160000;
export function streetRise(rise: number): number {
  return Math.round(Math.max(0, Math.min(25, rise)) * 4) * 0.25;
}
/** nejvíc o kolik se výška parteru změní na metr zdi, stejné omezení jako v shaderu oken */
const MAX_RISE_SLOPE = 0.3;
/**
 * Lom průčelí uprostřed okna: každá hrana dopočítá výšku parteru v ose okna ze svého sklonu, a když vyjde jinak,
 * jedna půlka okna zmizí. Takovému rohu stačí posunout zaokrouhlený chodník o jeden krok (0,25 m).
 * `eave` = výška okapu nad patou domu u hrany; vrací jen rohy, kterým se výška mění.
 */
export function jointRises(p: ArrayLike<number>, runs: ReturnType<typeof wallRuns>, rise: (corner: number) => number, eave: (edge: number) => number): Map<number, number> {
  const n = p.length / 2, out = new Map<number, number>();
  const plain = (i: number): number => streetRise(rise(i % n)), at = (i: number): number => out.get(i % n) ?? plain(i);
  const len = (i: number): number => Math.hypot(p[2 * ((i + 1) % n)] - p[2 * i], p[2 * ((i + 1) % n) + 1] - p[2 * i + 1]);
  // posunutý roh změní sklon i sousedním hranám, jejich lomy se proto prohlédnou znovu
  for (let round = 0, moved = true; moved && round < 3; round++) {
    moved = false;
    for (let i = 0; i < n; i++) {
      if (runs.start[i] < 0.05 || runs.len[i] < MIN_WINDOW_WALL || len(i) < 0.05) continue;
      const bay = snapFacade(runs.len[i]) / bayCount(runs.len[i]), cell = runs.start[i] / bay, axis = (Math.floor(cell) + 0.5 - cell) * bay;
      if (Math.abs(axis) > 0.8) continue; // lom vede mezi okny
      // zdvojené body jsou jeden roh: předchozí hrana je první nenulová, stejně jako ve wallRuns
      const corner = [i];
      let k = (i + n - 1) % n;
      while (k !== i && len(k) < 0.05) { corner.push(k); k = (k + n - 1) % n; }
      const a = at(k), s = at(i), e = at(i + 1), height = snapFacade(eave(i));
      if (a === s && s === e) continue;
      const floors = floorCount(height), pitch = Math.max(1.4, (height - FLOOR_H) / floors), scale = Math.min(pitch, 3.9) / FLOOR_H;
      const slope = (d: number, l: number): number => Math.max(-MAX_RISE_SLOPE, Math.min(MAX_RISE_SLOPE, d / l));
      const cut = (h: number): boolean => {
        const left = h + slope(h - a, len(k)) * axis, right = h + slope(e - h, len(i)) * axis;
        for (let floor = 1; floor <= floors; floor++) {
          const q = PARTER_H - FLOOR_H - (floor - 1) * pitch;
          // dvě meze: běžné okno a okno v Ultra
          for (const limit of [2.6, 2.4]) if ((left + q > limit * scale - 0.75) !== (right + q > limit * scale - 0.75)) return true;
        }
        return false;
      };
      if (!cut(s)) continue;
      const was = plain(i), fixed = [was, was - 0.25, was + 0.25].find((h) => h !== s && h >= 0 && h <= Math.max(a, was, e) && !cut(h));
      if (fixed === undefined) continue;
      moved = true;
      for (const c of corner) if (fixed === was) out.delete(c); else out.set(c, fixed);
    }
  }
  return out;
}
export function packStreet(facade: number, rise: number): number {
  const q = streetRise(rise) * 4;
  return q ? -(q * STREET_FLAG + Math.round(facade * 20)) : facade;
}

// Kladný rozsah nad ostatními kódy aFac.w. Přenáší stejný kvantovaný okap a chodník
// jako packStreet, včetně nulového sklonu. I 100 * STREET_FLAG + 159999 + příznak < 2^24.
const PLINTH_FLAG = 200000;

export function withFacadePlinth(code: number): number {
  return PLINTH_FLAG + (code < 0 ? -code : Math.round(code * 20));
}

export function hasFacadePlinth(code: number): boolean {
  return code >= PLINTH_FLAG;
}

/** Původní kód včetně údaje o svahu, bez příznaku soklu. */
export function streetFacadeCode(code: number): number {
  if (!hasFacadePlinth(code)) return code;
  const data = code - PLINTH_FLAG;
  return data >= STREET_FLAG ? -data : data / 20;
}

export function facadeStreetRise(code: number): number {
  return Math.floor(Math.max(0, -streetFacadeCode(code)) / STREET_FLAG) * 0.25;
}

export function plainFacadeCode(code: number): number {
  const packed = streetFacadeCode(code);
  return packed < 0 ? (-packed % STREET_FLAG) * 0.05 : packed;
}

/** Rozbalení atributu před interpolací. Záporné kódy mají stejnou cestu jako před příznakem. */
export const facadeCodeGLSL = /* glsl */ `
bool facadePlinth = facadeCode >= ${PLINTH_FLAG}.0;
if (facadePlinth) {
  float data = facadeCode - ${PLINTH_FLAG}.0;
  facadeCode = data >= ${STREET_FLAG}.0 ? -data : (floor(data / 20.0) + mod(data, 20.0) / 20.0);
}
if (facadeCode < 0.0) {
  streetCode = floor(-facadeCode / ${STREET_FLAG}.0);
  facadeCode = (-facadeCode - streetCode * ${STREET_FLAG}.0) * 0.05;
}
`;

/**
 * Doložené sgrafitové a malované fasády (OSM id): renesanční sgrafita Schwarzenberského a Martinického paláce a domu
 * U Minuty, malby Štorchova domu podle Mikoláše Alše (1897). Hra kreslí obecný vzor, ne konkrétní výjevy.
 */
export const FACADE_HOUSES = new Map<number, { style: FacadeStyle; color: string; roof?: string }>([
  // Václavské náměstí u pasáže Rokoko. I přes typ industrial má průčelí běžná patra.
  // https://commons.wikimedia.org/wiki/File:2017-06-03_Václavské_náměstí,_Praha.jpg
  [27850909, { style: 0, color: '#c4aa8d' }],
  [34119273, { style: 2, color: '#e5d6bd' }], // náměstí I. P. Pavlova 1
  [303388, { style: 2, color: '#dfd1b3' }], // Palác Lažanských
  [15317893, { style: 4, color: '#d8d0bd' }], // Schwarzenberský palác
  [295829, { style: 5, color: '#dccfb2' }], // Martinický palác
  [27859033, { style: 5, color: '#dccaa6' }], // U Minuty
  [34114711, { style: 6, color: '#e9e1cd' }], // Štorchův dům
  // České muzeum hudby (kostel sv. Máří Magdalény přestavěný v 19. století): okrové pilastry mezi osami, valba z tašek; OSM má roof:shape=many
  [28921026, { style: 3, color: '#d9c9a3', roof: 'hipped' }],
  // Profesní dům vlevo od sv. Mikuláše: bílá omítka s rovnými nadokenními římsami (výška patra TALL_STOREYS)
  // https://commons.wikimedia.org/wiki/File:Prag_St.Nikolaus_Kleinseite.jpg
  [7645354, { style: 1, color: '#e9e6de' }],
  // Jiřská (západ → východ), ověřeno na BugWarp (20, 21, 23, 25, 26) (2025-05-19) a panoramio (16) (2010)
  [1568419041, { style: 0, color: '#cfb083' }], // teplá okrová západně od kamenné zdi
  [26426933, { style: 4, color: '#c7baa6' }], // sgrafitové kvádrování (bez letopočtů)
  [26426934, { style: 0, color: '#e3dac5' }], // krémově bílý barokní dům
  [26426932, { style: 0, color: '#a5463c' }], // cihlově červený dům se světlými šambránami
  [26426929, { style: 1, color: '#a3a19a' }], // světle šedý nárožní dům s bosovanými nárožími
]);
/** malba je jen na průčelí s arkýřem, ostatní stěny mají štuk stylu 1 */
export const PAINTED_STYLE = 6;
/** domy s arkýřem bez ohledu na podíl (Štorchův dům) */
export const ORIEL_HOUSES = new Set([34114711]);
/** příznak štítu nad okapem (násobek STYLE_FLAG přičtený ke stylu): místo řady oken jedno okno podkroví v ose */
export const GABLE_STYLE = 16;

const PLAIN_TYPES = new Set(['industrial', 'warehouse', 'retail', 'commercial', 'office', 'garage', 'garages', 'roof', 'greenhouse', 'hangar', 'service', 'shed', 'hut', 'construction', 'train_station', 'transportation', 'stadium', 'sports_centre', 'supermarket', 'parking', 'kiosk', 'school', 'kindergarten', 'hospital', 'house', 'detached', 'bunker', 'ruins']);

const TRADITIONAL_HALL_TYPES = new Set(['industrial', 'warehouse', 'retail']);
const TRADITIONAL_HALL_AREA = { min: 900, max: 2600 };
const TRADITIONAL_HALL_HEIGHT = { min: 6, max: 14 };
const RETAIL_FRONTAGE_MAX_AREA = TRADITIONAL_HALL_AREA.min;
/** Kód profilu ve volném rozsahu 26; odliší zděnou halu bez změny `aFac.w` a balení chodníku. */
export const MARKET_HALL_PROFILE_CODE = 26;
const OFFICE_PANE_PITCH = 5.2, OFFICE_LOBBY_PITCH = 24, OFFICE_LOBBY_HALF = 1.65;
const OFFICE_GLASS_SILL = 0.18, OFFICE_GLASS_TOP = 3.25, OFFICE_FRAME = 0.075;

/**
 * Starší nízké haly mimo historické jádro mívají zděné pilíře a opakovaná vysoká okna místo plechového pláště.
 * Rozhoduje obecný typ, velikost a výška; výslovně plochá střecha i budovy v jádru zůstávají beze změny.
 */
export function traditionalHall(b: { p?: ArrayLike<number>; t?: string; h: number; minH?: number; holes?: ArrayLike<unknown>; built?: string; roof?: string }, area: number, roofShape = b.roof): boolean {
  if (!TRADITIONAL_HALL_TYPES.has(b.t ?? '') || area < TRADITIONAL_HALL_AREA.min || area > TRADITIONAL_HALL_AREA.max ||
      b.h < TRADITIONAL_HALL_HEIGHT.min || b.h > TRADITIONAL_HALL_HEIGHT.max || (b.minH ?? 0) > 0 || b.holes?.length ||
      roofShape === 'flat' || (roofShape && !['gabled', 'half-hipped', 'mansard'].includes(roofShape))) return false;
  // Preserve the irregular historic rooflines of the old centre until a local photo audit justifies a hall profile.
  if (!b.p || Math.hypot(b.p[0], b.p[1]) < 1400) return false;
  const year = Number.parseInt(b.built ?? '', 10);
  if (Number.isFinite(year)) return year < 1945;
  // A retail building needs a known historic date; compact warehouses are common on market sites.
  return b.t !== 'retail';
}

/** Malá budova se značkou `building=retail` dostane obchodní parter i bez samostatného bodu provozovny. */
export function hasRetailParter(b: { t?: string; h: number; minH?: number; holes?: ArrayLike<unknown> }, area: number): boolean {
  return b.t === 'retail' && area >= 30 && area < RETAIL_FRONTAGE_MAX_AREA && b.h >= 2.8 && b.h <= 16 &&
    !(b.minH ?? 0) && !b.holes?.length;
}

/** styl domu: zdobí se zděné domy se šikmou střechou (činžovní a měšťanské), ploché střechy a účelové stavby ne */
export function facadeStyle(b: { id: number; h: number; t?: string; minH?: number }, roofShape: string): FacadeStyle {
  const known = FACADE_HOUSES.get(b.id);
  if (known) return known.style;
  if (roofShape !== 'hipped' && roofShape !== 'gabled' && roofShape !== 'mansard' && roofShape !== 'half-hipped') return 0;
  if (b.h < 9 || b.h > 32 || (b.minH ?? 0) > 0 || PLAIN_TYPES.has(b.t ?? '')) return 0;
  // Doložené rovné nadokenní římsy v Křižíkově (#416) a ve frontě U Letenského sadu (#558).
  if (b.id === 42148562 || isLetnaHistoricalFront(b.id)) return 1;
  const r = hash01(b.id * 7 + 5);
  return r < 0.25 ? 0 : r < 0.55 ? 1 : r < 0.8 ? 2 : 3;
}

/** Na malé objekty s tradiční šikmou střechou nestačí samotné OSM building=industrial k odhadu plechového pláště. */
function compactPitchedWorkshop(b: { t?: string; h: number; minH?: number; holes?: ArrayLike<unknown>; built?: string; roof?: string; rm?: string }, area: number): boolean {
  const built = Number.parseInt(b.built ?? '', 10);
  return (b.t === 'industrial' || b.t === 'warehouse') && !b.minH && !b.holes?.length &&
    b.h >= 4 && b.h <= TRADITIONAL_HALL_HEIGHT.max && area >= 55 && area < TRADITIONAL_HALL_AREA.min &&
    (b.roof === 'gabled' || b.roof === 'half-hipped' || b.roof === 'hipped' || b.roof === 'mansard') &&
    !/metal|steel|zinc|tin/i.test(b.rm ?? '') && !(built >= 1945);
}

/** Volba pláště LOD0 nezávisle na tvaru střechy a vzhledu vzdálených bloků. */
export function cladStyle(b: Parameters<typeof facadeStyle>[0] & { holes?: ArrayLike<unknown>; built?: string; roof?: string; rm?: string },
  kind: BuildingClass, roofShape: string, area: number): FacadeStyle {
  const known = FACADE_HOUSES.get(b.id);
  if (known) return known.style;
  if (kind === 'panel') return PANEL_STYLE;
  if (kind === 'office') return OFFICE_STYLE;
  // Samotný obchod není hala: požadujeme nízkou samostatnou velkoplošnou prodejnu.
  const retailHall = b.t === 'retail' && area >= 1000 && b.h <= 11 && !b.holes?.length && roofShape === 'flat';
  if ((kind === 'hall' || retailHall) && !b.minH && !compactPitchedWorkshop(b, area)) return HALL_STYLE;
  return facadeStyle(b, roofShape);
}

/** Původní styl průčelí; místní profily ho přebíjejí až ve shaderu. */
export function wallRunStyle(style: FacadeStyle, length: number, inner: boolean, painted: boolean): FacadeStyle {
  if (inner || length < MIN_STUCCO_WALL) return 0;
  return style === PAINTED_STYLE && !painted ? 1 : style;
}

/** Kód místního profilu je nezávislý na parteru odvozeném z POI i na výšce chodníku. */
export function packProfileRun(length: number, profile: Pick<ModernFacadeProfile, 'code'>): number {
  return snapFacade(length) + profile.code * PROFILE_FLAG;
}


export const DOOR_GROUP = 5;
export function doorAxisInGroup(count: number): number;
export function doorAxisInGroup(count: string): string;
export function doorAxisInGroup(count: number | string): number | string {
  return typeof count === 'number' ? Math.floor(count * 0.5) : `floor(${count} * 0.5)`;
}
const SHOP_DOOR = { half: 0.72, sill: 0.05 };
export const SHOP_WINDOW = { fraction: 0.44, cap: 1.48, sill: 0.34 };
const SHOP_TOP = 2.85, SHOP_TRIM = 0.13, SHOP_TRIM_TOP = 2.98;
const PORTAL = { half: 0.65, spring: 2.25, sill: 0.02, trim: 0.22, top: 3.12 };
export const WINDOW = { half: 0.5, sill: 1.2, top: 2.7, trimHalf: 0.64, trimSill: 1.08, trimTop: 2.84 };
const HALL_GATE = { pitch: 25, minLen: 6, half: 2.25, top: 4.4, eaveGap: 0.35, minTop: 2.4 };
/** Nejvyšší horní hrana otvoru parteru nad prahem včetně ostění (portál 3,12 m, výloha 2,98 m, okno 2,84 m).
 * Vrata hal se okapu přizpůsobí sama (HALL_GATE.eaveGap). */
export const PARTER_TOP = Math.max(PORTAL.top, SHOP_TRIM_TOP, WINDOW.trimTop);
/**
 * Nejnižší okap zaměřené střechy IPR nad patou budovy (m), společný pro osazení střechy ve workeru
 * (panelRoof, fitIprRoof, plášť cutShell) i pro doplnění LOD1 (iprLodAdditions). Nad nejvyšším otvorem
 * parteru zůstane nadpraží o šířce ostění výlohy (SHOP_TRIM), zaokrouhleno na mřížku fasády 5 cm:
 * okna ani dveře přízemí pak nesahají do střechy. Nižší okapy (od IPR_LOW_EAVE) mají holou fasádu.
 */
export const IPR_MIN_EAVE = 3.25;
/**
 * Nejnižší okap zaměřené střechy IPR nad patou vůbec (m), D191: výška paty oblouku portálu parteru
 * (PORTAL.spring), na mřížce fasády 5 cm. Okap pod IPR_MIN_EAVE (nízké přízemní stavby, garáže a dvorní
 * křídla) dostane holou fasádu bez otvorů parteru (`iprPlainFacade`), takže okna ani dveře nesahají do střechy.
 * Stejná mez platí pro osazení střechy ve workeru i pro doplnění LOD1.
 */
export const IPR_LOW_EAVE = PORTAL.spring;

/** Nízký plášť se na svahu může od paty po okap jevit vyšší než stavební výška nad terénem. */
export function lowFacadeShell(b: { h: number; minH?: number }): boolean {
  return !b.minH && b.h < PORTAL.spring;
}
/** D191: střecha IPR s okapem pod parterem. Stěny pod ní nemají otvory parteru ani výlohy. */
export function iprPlainFacade(eave: number, base: number): boolean {
  return eave < base + IPR_MIN_EAVE;
}
const f = (v: number) => Number.isInteger(v) ? v.toFixed(1) : String(v);

export interface WallRect { u0: number; u1: number; y0: number; y1: number }

export function shopOpening(u: number, bay: number, door: boolean, fullFrontage = false, edge = false): WallRect {
  const windowHalf = fullFrontage ? Math.min(4.4, bay * 0.42) : Math.min(SHOP_WINDOW.cap, bay * SHOP_WINDOW.fraction);
  const half = (door ? SHOP_DOOR.half : edge ? Math.max(windowHalf, bay * 0.5 - 0.8) : windowHalf) + SHOP_TRIM;
  return { u0: u - half, u1: u + half, y0: door ? SHOP_DOOR.sill : SHOP_WINDOW.sill, y1: SHOP_TRIM_TOP };
}

export function residentialDoorOpening(u: number): WallRect {
  return { u0: u - PORTAL.half - PORTAL.trim, u1: u + PORTAL.half + PORTAL.trim, y0: 0, y1: PORTAL.top };
}

/** Obálky otvorů včetně ostění; u od začátku průčelí (wallRuns), y od prahu shaderu.
 * Shader níže používá stejnou rozteč, skupiny os a rozměry. Oblouk portálu rezervuje celý opsaný obdélník. */
export function parterOpenings(runLen: number, shop: boolean, hall = false): WallRect[] {
  if (runLen < MIN_PORTAL_WALL) return [];
  const len = snapFacade(runLen);
  if (hall && !shop) {
    if (len < HALL_GATE.minLen) return [];
    const count = Math.max(1, Math.floor(len / HALL_GATE.pitch + 0.5));
    return Array.from({ length: count }, (_, i) => {
      const u = (i + 0.5) * len / count;
      // Výška vrat se u nízké či šikmé stěny zkracuje, plná obálka ale bezpečně kryje celý otvor.
      return { u0: u - HALL_GATE.half, u1: u + HALL_GATE.half, y0: 0, y1: HALL_GATE.top };
    });
  }
  const count = bayCount(len), bay = len / count;
  return Array.from({ length: count }, (_, i) => {
    const group = Math.floor(i / DOOR_GROUP) * DOOR_GROUP;
    const door = i - group === doorAxisInGroup(Math.min(DOOR_GROUP, count - group));
    const u = (i + 0.5) * bay;
    if (shop) return shopOpening(u, bay, door);
    const half = door ? PORTAL.half + PORTAL.trim : WINDOW.trimHalf;
    return {
      u0: u - half, u1: u + half,
      y0: door ? 0 : WINDOW.trimSill,
      y1: door ? PORTAL.top : WINDOW.trimTop,
    };
  });
}

// Sestavení shaderu ze stejných parametrů; žádná tabulka ani smyčka v GPU.
export const parterAxisGLSL = `
  if (ground > 0.5) {
    float grp = floor(bi / ${f(DOOR_GROUP)}) * ${f(DOOR_GROUP)};
    float inGrp = min(${f(DOOR_GROUP)}, floor(len / bay + 0.5) - grp);
    isDoor = step(abs(bi - grp - ${doorAxisInGroup("inGrp")}), 0.5);
  }`;

export const shopOpeningsGLSL = `
      float halfW = isDoor > 0.5 ? ${f(SHOP_DOOR.half)} : shopFull > 0.5 ? min(4.4, bay * 0.42) : min(${f(SHOP_WINDOW.cap)}, bay * ${f(SHOP_WINDOW.fraction)});
      if (isDoor < 0.5 && (bi < 0.5 || bi >= floor(len / bay + 0.5) - 1.0)) halfW = max(halfW, bay * 0.5 - 0.8);
      float sill = isDoor > 0.5 ? ${f(SHOP_DOOR.sill)} : ${f(SHOP_WINDOW.sill)};
      isWin = step(cx, halfW) * step(sill, v) * step(v, ${f(SHOP_TOP)}) * wall;
      surround = step(cx, halfW + ${f(SHOP_TRIM)}) * step(sill, v) * step(v, ${f(SHOP_TRIM_TOP)}) * wall * (1.0 - isWin);
      frame = max(step(halfW - 0.075, cx), max(step(2.77, v), step(v, sill + 0.08)));
      frame = max(frame, step(abs(v - 2.32), 0.045));
      if (isDoor > 0.5) frame = max(frame, max(step(v, 0.58), step(abs(cx - 0.45), 0.025) * step(abs(v - 1.1), 0.18)));
      // Narrow mezzanine panes repeat with shop modules, not with randomly spaced upper-floor windows.
      float mezzHalf = shopFull > 0.5 ? min(3.6, bay * 0.38) : min(0.58, bay * 0.27);
      // Na štukové fasádě leží v tomto pásu kordonová římsa (3,30–3,55 m).
      // Rozhoduje styl i v dálce, kde už samotná římsa mizí.
      shopMezz = step(3.08, v) * step(v, 3.46) * step(cx, mezzHalf) * wall * (1.0 - shopFull) * step(style, 0.5);
      shopMezzFrame = max(max(1.0 - step(0.045, abs(v - 3.42)),
        1.0 - step(0.045, abs(v - 3.08))), 1.0 - step(0.04, cx));
      shopMezzFrame *= shopMezz;
      if (isDoor < 0.5 && passageCutsWindow(vPassageFacade, passageAxis,
        halfW + ${f(SHOP_TRIM)}, groundLevel + sill, slope)) {
        isWin = 0.0; surround = 0.0;
      }
      if (shopMezz > 0.0 && passageCutsWindow(vPassageFacade, passageAxis, mezzHalf, groundLevel + 3.08, slope)) {
        shopMezz = 0.0; shopMezzFrame = 0.0;
      }
      // A wider reveal keeps piers legible between the continuous shop windows.
      frame = max(frame, step(cx, bay * 0.5) * step(halfW + 0.10, cx) * step(sill, v) * step(v, ${f(SHOP_TOP)}));`;

export const residentialOpeningsGLSL = `
      if (isDoor > 0.5) {
        float dy = max(v - ${f(PORTAL.spring)}, 0.0);
        float hw = sqrt(max(${(PORTAL.half ** 2).toFixed(4)} - dy * dy, 0.0));
        door = step(cx, hw) * step(v, ${f(PORTAL.spring + PORTAL.half)}) * step(${f(PORTAL.sill)}, v) * wall;
        float portal = step(cx, hw + ${f(PORTAL.trim)}) * step(v, ${f(PORTAL.top)}) * (1.0 - door) * wall;
        surround = portal * mix(0.35, 1.0, fine);
      } else {
        isWin = step(cx, ${f(WINDOW.half)}) * step(${f(WINDOW.sill)}, v) * step(v, ${f(WINDOW.top)}) * wall;
        frame = max(max(step(0.44, cx), 1.0 - step(0.03, cx)), max(1.0 - step(1.26, v), step(2.64, v)));
        frame = max(frame, 1.0 - step(0.03, abs(v - 2.25)));
        float band = step(cx, ${f(WINDOW.trimHalf)}) * step(${f(WINDOW.trimSill)}, v) * step(v, ${f(WINDOW.trimTop)});
        surround = band * (1.0 - isWin) * wall * mix(0.35, 1.0, fine);
      }`;

/** V metrech podél průčelí: jeden vjezd na úsek cca 25 m, vysoko jen jednotlivá pásová okna.
 * Jemné prolisy s odstupem zmizí. Bez textury, smyček a dalších průchodů. */
export const hallFacadeGLSL = `
    float modules = max(1.0, floor(len / ${f(HALL_GATE.pitch)} + 0.5));
    float spacing = len / modules;
    float axis = abs(fract(u / spacing) - 0.5) * spacing;
    float above = vFac.y - vFac.w;
    float top = min(${f(HALL_GATE.top)}, H - vFac.w - ${f(HALL_GATE.eaveGap)});
    float gate = (1.0 - shop) * step(${f(HALL_GATE.minLen)}, len) * step(${f(HALL_GATE.minTop)}, top) * step(axis, ${f(HALL_GATE.half)}) * step(0.0, above) * step(above, top);
    float rib = abs(fract(u * 3.2) - 0.5);
    float slat = step(0.89, fract(above * 2.8));
    float moduleAxis = (floor(u / spacing) + 0.5) * spacing;
    if (gate > 0.0 && passageCutsOpening(vPassageFacade, moduleAxis, ${f(HALL_GATE.half)}, vFac.w)) gate = 0.0;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.44, 0.47, 0.48), 0.57)
                     * (1.0 - 0.24 * rib * broad);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.23, 0.24) * (1.0 - slat * fine * 0.38), gate);
    glass = step(2.9, axis) * step(axis, 5.2) * step(H - 1.65, vFac.y) * step(vFac.y, H - 0.72)
          * step(2.4, above) * step(0.045, cx);
    float paneAxis = moduleAxis + (u < moduleAxis ? -4.05 : 4.05);
    float paneSill = max(H - 1.65, vFac.w + slope * (paneAxis - u) + 2.4);
    if (glass > 0.0 && passageCutsWindow(vPassageFacade, paneAxis, 1.15, paneSill, 0.0)) glass = 0.0;
    gPane = vec3(floor(u / spacing) + 0.5 * step(0.5, fract(u / spacing)), 1.0, len);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.125, 0.14), glass);
`;

/** Kancelářský parter: celoplošné zasklení s úzkým rastrem a vstupní pole zhruba po 24 m. */
export const officeParterGLSL = `
    float modules = max(1.0, floor(len / ${f(OFFICE_PANE_PITCH)} + 0.5));
    float spacing = len / modules;
    float axis = abs(fract(u / spacing) - 0.5) * spacing;
    float lobbyCount = max(1.0, floor(len / ${f(OFFICE_LOBBY_PITCH)} + 0.5));
    float lobbyPitch = len / lobbyCount;
    float lobbyAxis = abs(fract(u / lobbyPitch) - 0.5) * lobbyPitch;
    float top = min(${f(OFFICE_GLASS_TOP)}, H - 0.3);
    float facade = step(${f(OFFICE_GLASS_SILL)}, v) * step(v, top) * wall;
    float paneAxis = (floor(u / spacing) + 0.5) * spacing;
    float paneSill = vFac.w + slope * (paneAxis - u) + ${f(OFFICE_GLASS_SILL)};
    if (passageCutsWindow(vPassageFacade, paneAxis, spacing * 0.5, paneSill, slope)) facade = 0.0;
    float lobby = step(lobbyAxis, ${f(OFFICE_LOBBY_HALF)}) * facade;
    isWin = step(axis, spacing * 0.5 - ${f(OFFICE_FRAME)}) * facade;
    frame = max(1.0 - step(${f(OFFICE_FRAME)}, axis), step(spacing * 0.5 - ${f(OFFICE_FRAME)}, axis));
    frame = max(frame, max(1.0 - step(${f(OFFICE_FRAME)}, abs(v - 1.62)), 1.0 - step(${f(OFFICE_FRAME)}, abs(v - top))));
    frame *= 1.0 - lobby * (1.0 - step(${f(OFFICE_LOBBY_HALF - 0.12)}, lobbyAxis));
    officeFront = 1.0;
    gPane = vec3(floor(u / spacing), step(1.62, v), len);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.82, 0.84), facade * 0.24);
    glass = isWin * (1.0 - frame);
`;

/** Nízká velkoplošná zděná hala: kódovaná jako profil průčelí, odděleně od aFac.w a svahového parteru. */
export const marketHallProfileGLSL = `
    float hallU = vFac.x, hallV = vFac.y, hallLen = floor(vFac.z * 20.0 + 0.5) * 0.05, hallH = vWal.z;
    float bays = max(1.0, floor(hallLen / ${f(6)} + 0.5));
    float spacing = hallLen / bays;
    float axis = abs(fract(hallU / spacing) - 0.5) * spacing;
    float halfW = min(1.25, spacing * 0.29);
    float rows = max(1.0, floor(hallH / ${f(5.4)} + 0.5));
    float rowH = hallH / rows, row = floor(hallV / rowH), rowBottom = row * rowH;
    float sill = rowBottom + 0.62, top = min(rowBottom + rowH - 0.55, hallH - 0.55), spring = top - halfW;
    float dy = max(hallV - spring, 0.0);
    float archW = sqrt(max(halfW * halfW - dy * dy, 0.0));
    float openingW = mix(halfW, archW, step(spring, hallV));
    float arch = step(axis, openingW) * step(sill, hallV) * step(hallV, top) * step(1.6, top);
    float doorPitch = hallLen / max(1.0, floor(hallLen / ${f(24)} + 0.5));
    float doorAxis = abs(fract(hallU / doorPitch) - 0.5) * doorPitch;
    float gate = step(doorAxis, ${f(1.05)}) * step(0.08, hallV) * step(hallV, min(3.3, rowH - 0.55)) * (1.0 - step(0.5, row));
    float pier = 1.0 - step(0.23, abs(axis - (spacing * 0.5 - 0.13)));
    float belt = max(1.0 - step(0.055, abs(hallV - 0.55)), 1.0 - step(0.07, abs(hallV - rowH)));
    float hallFrame = max(1.0 - step(0.045, axis), 1.0 - step(0.045, abs(hallV - (spring - 0.06))));
    float broadHall = 1.0 - smoothstep(0.08, 0.25, fwidth(hallU));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.18, 0.13), max(pier, belt) * broadHall * 0.82);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.12, 0.135), arch * (1.0 - gate));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.44, 0.26, 0.18), arch * hallFrame * (1.0 - gate));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.14, 0.11), gate);
    isWin = arch * (1.0 - gate);
    glass = isWin * (1.0 - hallFrame);
    gPane = vec3(floor(hallU / spacing) + 0.5 * step(0.5, fract(hallU / spacing)), row, hallLen);
    lit = glass * step(1.0 - uLit.x, bh(vec3(floor(hallU / spacing), row, hallLen))) * 0.48;
    wash = 1.0 - smoothstep(3.0, 12.0, hallV);
`;

/** zaokrouhlení na 5 cm (shader dělá totéž) */
export function snapFacade(m: number): number { return Math.round(m * 20) / 20; }

/** aFac.w: výška okapu nad terénem a styl */
export function packFacade(eave: number, style: number, gable = false): number {
  return snapFacade(Math.min(STYLE_FLAG - 1, Math.max(0.05, eave))) + STYLE_FLAG * (style + (gable ? GABLE_STYLE : 0));
}

/** počet os oken na průčelí délky len */
export function bayCount(len: number): number { return Math.max(1, Math.floor(snapFacade(len) / BAY_W + BAY_ROUND)); }

/** počet pater nad přízemím pod okapem ve výšce eave */
export function floorCount(eave: number): number { return Math.max(1, Math.floor((snapFacade(eave) - FLOOR_H) / FLOOR_H + BAY_ROUND)); }

/**
 * Průčelí obrysu: sousední hrany bez rohu (mírně lomená uliční čára) tvoří jeden úsek. Pro každou hranu vrátí
 * vzdálenost jejího začátku od začátku úseku a délku celého úseku.
 */
export function wallRuns(p: ArrayLike<number>): { start: Float64Array; len: Float64Array } {
  const n = p.length / 2;
  const start = new Float64Array(n), len = new Float64Array(n), L = new Float64Array(n);
  const dx = new Float64Array(n), dz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    dx[i] = p[j * 2] - p[i * 2]; dz[i] = p[j * 2 + 1] - p[i * 2 + 1];
    L[i] = Math.hypot(dx[i], dz[i]);
  }
  /** začíná hranou i nové průčelí? (roh proti předchozí nenulové hraně) */
  const corner = (i: number): boolean => {
    let k = (i - 1 + n) % n;
    while (k !== i && L[k] < 0.05) k = (k - 1 + n) % n;
    const d = L[i] * L[k];
    if (k === i || d === 0) return false;
    return Math.abs(dx[k] * dz[i] - dz[k] * dx[i]) > RUN_SIN * d || dx[k] * dx[i] + dz[k] * dz[i] < 0;
  };
  let first = 0;
  for (let i = 0; i < n; i++) if (L[i] >= 0.05 && corner(i)) { first = i; break; }
  for (let k = 0; k < n;) {
    let total = 0, m = k;
    do {
      const i = (first + m) % n;
      start[i] = total;
      total += L[i];
      m++;
    } while (m < n && (L[(first + m) % n] < 0.05 || !corner((first + m) % n)));
    for (let q = k; q < m; q++) len[(first + q) % n] = total;
    k = m;
  }
  return { start, len };
}

export interface FacadeFirePoint { x: number; y: number; z: number }
export interface FacadeFirePlan {
  buildingId: number;
  base: number;
  /** Centre of the selected windows; smoke and flame particles originate here. */
  anchor: FacadeFirePoint;
  /** Position for the fire engine and crew in front of the facade. */
  approach: { x: number; z: number };
  /** Horizontal outward facade normal, from the windows towards the crew. */
  normal: { x: number; z: number };
  tangent: { x: number; z: number };
  /** Window centres on the procedural facade, not arbitrary points on the wall. */
  windows: FacadeFirePoint[];
  entry?: FacadeFirePoint;
  halfWidth: number;
  halfHeight: number;
}

type FireBuilding = {
  id: number;
  p: ArrayLike<number>;
  h: number;
  minH?: number;
  t?: string;
  roof?: string;
  holes?: ArrayLike<unknown>[];
};

const FIRE_EXCLUDED_TYPES = new Set([
  'church', 'chapel', 'cathedral', 'synagogue', 'mosque', 'temple',
  'industrial', 'warehouse', 'office', 'commercial', 'retail', 'garage', 'garages',
]);
const FIRE_APEX_ROOFS = new Set(['pyramidal', 'spire', 'cone', 'dome', 'onion', 'round']);

/** Estimate the eave using the same simplified roof profile as ordinary buildings. */
function fireEave(rec: FireBuilding, height: number, area: number, perimeter: number): number {
  const modern = rec.h > 32 || area > 4000 || ['industrial', 'warehouse', 'retail', 'commercial', 'office', 'garage', 'garages'].includes(rec.t ?? '');
  const shape = rec.roof ?? (modern ? 'flat' : 'hipped');
  let rise = 0;
  if (FIRE_APEX_ROOFS.has(shape) && !rec.holes?.length) {
    rise = Math.max(1.5, Math.min(shape === 'spire' ? rec.h * 0.5 : rec.h * 0.32,
      Math.sqrt(area) * (shape === 'dome' || shape === 'onion' || shape === 'round' ? 0.55 : 1.2), 35));
  } else if (shape !== 'flat' && rec.h > 6) {
    const inset = Math.max(1, Math.min(5, (area / Math.max(perimeter, 0.01)) * 0.9));
    rise = Math.min(7, rec.h * 0.4, inset * 1.1);
  }
  return Math.max(0, height - rise);
}

/**
 * Select a windowed residential facade facing the arriving crew. Window coordinates match
 * the Buildings shader grid (BAY_W, FLOOR_H and eave height); bay centres outside the source
 * polygon are excluded.
 */
export function facadeFirePlan(
  rec: FireBuilding,
  base: number,
  top: number,
  from: { x: number; z: number },
  approachDistance = 8,
): FacadeFirePlan | null {
  if (![base, top, from.x, from.z, approachDistance].every(Number.isFinite) ||
      rec.p.length < 8 || rec.p.length % 2 || rec.h < 8 || (rec.minH ?? 0) > 0 ||
      FIRE_EXCLUDED_TYPES.has(rec.t ?? '')) return null;

  const area = Math.abs(ringArea(rec.p));
  let perimeter = 0;
  const n = rec.p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    perimeter += Math.hypot(rec.p[j * 2] - rec.p[i * 2], rec.p[j * 2 + 1] - rec.p[i * 2 + 1]);
  }
  if (area < 20 || perimeter < 12) return null;

  const height = Math.max(rec.h, top - base);
  const eave = fireEave(rec, height, area, perimeter);
  if (eave < FLOOR_H + 2.9) return null;
  const floors = floorCount(eave);
  const floorHeight = Math.max(1, (eave - FLOOR_H) / floors);
  // Use the first upper floor on low houses and one floor higher on taller facades.
  const floor = Math.min(1, Math.max(0, floors - 2));
  const windowV = FLOOR_H + floor * floorHeight + 1.8 * Math.min(floorHeight, 3.9) / FLOOR_H;
  const halfHeight = 0.95 * Math.min(floorHeight, 3.9) / FLOOR_H;
  const runs = wallRuns(rec.p);
  const sign = ringArea(rec.p) > 0 ? 1 : -1;
  let best: { score: number; edge: number; midpoint: { x: number; z: number }; normal: { x: number; z: number }; tangent: { x: number; z: number }; edgeLength: number; runStart: number; runLength: number; windowIndices: number[] } | null = null;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = rec.p[i * 2], az = rec.p[i * 2 + 1];
    const bx = rec.p[j * 2], bz = rec.p[j * 2 + 1];
    const dx = bx - ax, dz = bz - az, edgeLength = Math.hypot(dx, dz);
    const runLength = snapFacade(runs.len[i]);
    if (edgeLength < 7.2 || runLength < 7.2) continue;
    const tangent = { x: dx / edgeLength, z: dz / edgeLength };
    // For a CCW footprint, building geometry uses (dz,−dx) as the outward normal in (x,z).
    const normal = { x: sign * tangent.z, z: -sign * tangent.x };
    const midpoint = { x: (ax + bx) * 0.5, z: (az + bz) * 0.5 };
    const toUnit = { x: from.x - midpoint.x, z: from.z - midpoint.z };
    const distance = Math.hypot(toUnit.x, toUnit.z) || 1;
    const facing = (toUnit.x * normal.x + toUnit.z * normal.z) / distance;
    if (facing < 0.15) continue;

    const bays = bayCount(runLength), bay = runLength / bays, runStart = runs.start[i];
    const centers: number[] = [];
    for (let k = 0; k < bays; k++) {
      const u = (k + 0.5) * bay;
      if (u >= runStart + 0.58 && u <= runStart + edgeLength - 0.58) centers.push(k);
    }
    if (centers.length < 2) continue;
    const middle = runStart + edgeLength * 0.5;
    const count = centers.length >= 3 && centers.length % 2 === 1 ? 3 : Math.min(2, centers.length);
    const chosen = [...centers].sort((a, b) =>
      Math.abs((a + 0.5) * bay - middle) - Math.abs((b + 0.5) * bay - middle) || a - b)
      .slice(0, count).sort((a, b) => a - b);
    const score = edgeLength * (0.55 + facing * 0.45);
    if (!best || score > best.score) best = { score, edge: i, midpoint, normal, tangent, edgeLength, runStart, runLength, windowIndices: chosen };
  }
  if (!best) return null;

  const i = best.edge, j = (i + 1) % n;
  const ax = rec.p[i * 2], az = rec.p[i * 2 + 1];
  const bays = bayCount(best.runLength), bay = best.runLength / bays;
  const bx = rec.p[j * 2], bz = rec.p[j * 2 + 1];
  const pointAt = (u: number): FacadeFirePoint => {
    const along = u - best!.runStart;
    const fraction = Math.max(0, Math.min(1, along / best!.edgeLength));
    return { x: ax + (bx - ax) * fraction, y: base + windowV, z: az + (bz - az) * fraction };
  };
  const windows = best.windowIndices.map(k => pointAt((k + 0.5) * bay));
  const anchor = windows[Math.floor(windows.length / 2)];
  const doors = parterOpenings(best.runLength, false)
    .filter(opening => opening.y0 === 0)
    .map(opening => (opening.u0 + opening.u1) * 0.5)
    .filter(u => u >= best.runStart + 0.6 && u <= best.runStart + best.edgeLength - 0.6)
    .map(pointAt);
  const door = doors.sort((a, b) => Math.hypot(a.x - anchor.x, a.z - anchor.z) - Math.hypot(b.x - anchor.x, b.z - anchor.z))[0];
  return {
    buildingId: rec.id,
    base,
    anchor,
    approach: { x: best.midpoint.x + best.normal.x * approachDistance, z: best.midpoint.z + best.normal.z * approachDistance },
    normal: best.normal,
    tangent: best.tangent,
    windows,
    entry: door ? { ...door, y: base } : undefined,
    halfWidth: 0.54,
    halfHeight: Math.min(0.92, halfHeight * 0.94),
  };
}
