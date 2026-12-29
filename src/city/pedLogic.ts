// Čistá logika chodců: chodníky odsazené od osy silnice a cílová hustota podle času, počasí a místa.
import { crossingThreat, type RoadHazard } from './pedHazard';
import { CROWD_DAY } from './ambienceMix';
import { hash01, mulberry32 } from '../core/util';
import { carriageLift, CROSSING_LIFT, FOOTWAY_LIFT, PEDESTRIAN_LIFT, SIDEWALK_LIFT } from '../roads/surfaceLevels';
import { hours as lodgingHours, type LodgingKind } from '../activities/lodgingLogic';

import { SIDEWALK_MIN_W, SIDEWALK_W, WALKER_GAUGE, walkerOffset } from '../roads/walkGauge';

/** koleje v okolí (TramClearance) */
export interface NearRails { railDistance(x: number, z: number, bridge?: boolean, along?: readonly [number, number], cos?: number): number; between(x: number, z: number, along?: readonly [number, number]): boolean }
/**
 * Odstup chodce od osy silnice v bodě (cx, cz) ve směru (nx, nz): jen po chodníku, který se u kolejí opravdu kreslí
 * (walkGauge.ts), ne v průjezdu tramvaje ani mezi kolejemi. Null = tudy chodec nejde.
 */
export function walkerSpot(tram: NearRails, r: { t: string; w: number }, bridge: boolean, oneway: boolean, want: number, cx: number, cz: number, nx: number, nz: number): number | null {
  // kolej, kterou ulice jen kříží, trasu nepřeruší: chodec před ní dá tramvaji přednost
  const along = [-nz, nx] as const, rail = (u: number) => tram.railDistance(cx + nx * u, cz + nz * u, bridge, along, 0.5);
  const o = bridge ? (rail(want) < WALKER_GAUGE ? null : want)
    : walkerOffset(want, r.w / 2, SIDEWALK_W[r.t.replace('_link', '')] ?? SIDEWALK_MIN_W, rail, oneway);
  return o === null || tram.between(cx + nx * o, cz + nz * o, along) ? null : o;
}

/** úsek trasy mezi dvěma volnými body smí vést jen mimo průjezd: v oblouku koleje nebo při změně odstupu by ho přetnul */
export function walkerClear(tram: NearRails, bridge: boolean, ax: number, az: number, bx: number, bz: number): boolean {
  const l = Math.hypot(bx - ax, bz - az) || 1, along = [(bx - ax) / l, (bz - az) / l] as const;
  for (const t of [0, 0.25, 0.5, 0.75, 1]) if (tram.railDistance(ax + (bx - ax) * t, az + (bz - az) * t, bridge, along) < WALKER_GAUGE - 0.1) return false;
  return true;
}

export interface LodgingTravelSite { readonly x: number; readonly z: number; readonly kind: LodgingKind }
export interface TransitTravelSite { readonly x: number; readonly z: number }
export type TouristTravel = 'arrival' | 'departure';

/** Arrival and departure peaks aligned with the modelled check-in and check-out times. */
export function touristTravelAt(hour: number, kind: LodgingKind = 'hotel'): TouristTravel | null {
  const h = ((hour % 24) + 24) % 24;
  const { from, to, out } = lodgingHours(kind);
  if (h >= Math.max(0, out - 3) && h < out) return 'departure';
  if (h >= from && h < Math.min(from + 3, to)) return 'arrival';
  return null;
}

/** Stable luggage-carrying share near lodgings and transit hubs; reuses existing pedestrians and routes. */
export function touristLuggageTrip(
  x: number, z: number, hour: number, seed: number,
  lodgings: readonly LodgingTravelSite[], transit: readonly TransitTravelSite[],
): TouristTravel | null {
  let hotelD2 = Infinity, hotelKind: LodgingKind = 'hotel';
  for (const site of lodgings) {
    const dx = x - site.x, dz = z - site.z, d2 = dx * dx + dz * dz;
    if (d2 < hotelD2) { hotelD2 = d2; hotelKind = site.kind; }
  }
  let transitD2 = Infinity;
  for (const site of transit) {
    const dx = x - site.x, dz = z - site.z, d2 = dx * dx + dz * dz;
    if (d2 < transitD2) transitD2 = d2;
  }
  const hotelD = Math.sqrt(hotelD2), transitD = Math.sqrt(transitD2);
  if (hotelD > 260 && transitD > 260) return null;

  // Individual bookings are unknown at transit hubs, so use the representative hotel schedule there.
  const hotelPhase = touristTravelAt(hour, hotelKind);
  const transitPhase = touristTravelAt(hour, 'hotel');
  let phase: TouristTravel | null = null, chance = 0;
  if (hotelD <= 260) {
    phase = touristTravelAt(hour, hotelKind);
    if (phase) chance = Math.max(chance, 0.025 + 0.085 * (1 - hotelD / 260));
  }
  if (transitD <= 260 && transitPhase) {
    phase ??= transitPhase;
    chance = Math.max(chance, 0.02 + 0.075 * (1 - transitD / 260));
  }
  // Raise the chance slightly on short pedestrian links between a lodging and a station.
  if (hotelD < 360 && transitD < 360 && (hotelPhase || transitPhase)) {
    phase ??= hotelPhase ?? transitPhase;
    chance = Math.min(0.14, chance + 0.025 * (1 - Math.max(hotelD, transitD) / 360));
  }
  if (!phase || chance <= 0) return null;
  const roll = mulberry32((seed ^ 0x6d2b79f5) | 0)();
  return roll < chance ? phase : null;
}

/** Arrival trips head for the nearest lodging; departures head for the nearest rail or metro entrance. */
export function touristDestination(
  x: number, z: number, phase: TouristTravel,
  lodgings: readonly LodgingTravelSite[], transit: readonly TransitTravelSite[],
): TransitTravelSite | null {
  const sites: readonly TransitTravelSite[] = phase === 'arrival' ? lodgings : transit;
  let best: TransitTravelSite | null = null, bestD2 = 750 * 750;
  for (const site of sites) {
    const dx = x - site.x, dz = z - site.z, d2 = dx * dx + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; best = site; }
  }
  return best;
}

/** typy silnic, podél kterých vedou chodníky (odsazení od osy podle šířky) */
export const SIDEWALK_ROADS = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'primary_link', 'secondary_link', 'tertiary_link', 'living_street']);
/** pěší cesty, po kterých se chodí přímo (malé odsazení podle směru chůze) */
export const FOOT_ROADS = new Set(['footway', 'pedestrian', 'path', 'steps']);

/** Výška chodcovy podrážky nad kolizním terénem podle vykresleného pásu, bez posunu na holém okraji silnice. */
export function pedestrianSurfaceLift(roadType: string | undefined, sidewalkTagged = false, bridge = false, crossing = false): number {
  if (bridge) return 0;
  if (crossing) return CROSSING_LIFT;
  if (roadType === 'pedestrian') return PEDESTRIAN_LIFT;
  if (roadType === 'footway' || roadType === 'path') return FOOTWAY_LIFT;
  if (roadType === 'steps') return 0; // výšku schodiště už dodá příčný profil povrchu
  if (sidewalkTagged && roadType && SIDEWALK_ROADS.has(roadType)) return carriageLift(roadType) + SIDEWALK_LIFT;
  return 0;
}

/**
 * Převzorkuje polyline (krok ≤ step) a odsadí body kolmo doprava (side = 1) nebo doleva (side = -1).
 * offsetAt vrací skutečné odsazení pro bod osy a normálu, nebo null, pokud tu chodník být nemůže
 * (voda, budova přímo na ose). Výsledkem jsou souvislé úseky delší než minLen.
 */
export function offsetRuns(pts: ArrayLike<number>, side: 1 | -1, step: number, offsetAt: (cx: number, cz: number, nx: number, nz: number) => number | null, minLen = 10, clear?: (ax: number, az: number, bx: number, bz: number) => boolean): number[][] {
  // převzorkování
  const res: number[] = [];
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < n; k++) res.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
  }
  res.push(pts[pts.length - 2], pts[pts.length - 1]);
  const m = res.length / 2;
  const runs: number[][] = [];
  let cur: number[] = [];
  let curLen = 0;
  const flush = () => { if (cur.length >= 4 && curLen >= minLen) runs.push(cur); cur = []; curLen = 0; };
  for (let i = 0; i < m; i++) {
    const p = Math.max(0, i - 1), q = Math.min(m - 1, i + 1);
    const tx = res[q * 2] - res[p * 2], tz = res[q * 2 + 1] - res[p * 2 + 1];
    const tl = Math.hypot(tx, tz) || 1;
    // normála doprava v (x = východ, z = jih)
    const nx = (-tz / tl) * side, nz = (tx / tl) * side;
    const cx = res[i * 2], cz = res[i * 2 + 1];
    const o = offsetAt(cx, cz, nx, nz);
    if (o === null) { flush(); continue; }
    const x = cx + nx * o, z = cz + nz * o;
    if (clear && cur.length && !clear(cur[cur.length - 2], cur[cur.length - 1], x, z)) flush();
    if (cur.length) curLen += Math.hypot(x - cur[cur.length - 2], z - cur[cur.length - 1]);
    cur.push(x, z);
  }
  flush();
  return runs;
}

/** plocha mnohoúhelníku (m²) */
export function polyArea(p: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i] * p[j + 1] - p[j] * p[i + 1]; }
  return Math.abs(s / 2);
}

/** m² náměstí na jednotku váhy procházek (jednotka ≈ 60 m ulice s chodníky po obou stranách) */
export const SQUARE_M2 = 300;
/**
 * Váha procházek po náměstí podle plochy: dřív byla omezená jako u krátké ulice a velké náměstí v historickém jádru
 * mezi stovkami okolních chodníků skoro zmizelo. Hranice náměstí (`plaza`) zahrnuje i vozovky a parky, počítá se
 * proto slaběji než pěší plocha (`square`).
 */
export function squareWeight(kind: 'square' | 'plaza', m2: number, core: boolean): number {
  return Math.min(60, (m2 / SQUARE_M2) * (core ? 1.5 : 1) * (kind === 'plaza' ? 0.6 : 1));
}

/** okruhů procházek po ploše: na velkém náměstí víc, aby lidé nechodili jen po dvou */
export function squareLoops(m2: number): number {
  return Math.max(2, Math.min(8, Math.round(m2 / 2500)));
}

/** cílový počet chodců v okolí hráče; nulová váha místa, počasí nebo maxima znamená nikoho */
export function pedTarget(max: number, hour: number, weatherFactor: number, localFactor: number): number {
  if (!(max > 0 && weatherFactor > 0 && localFactor > 0 && Number.isFinite(hour))) return 0;
  const x = ((hour % 24) + 24) % 24;
  const i = Math.floor(x), f = x - i;
  const day = CROWD_DAY[i] + (CROWD_DAY[(i + 1) % 24] - CROWD_DAY[i]) * f;
  return Math.round(max * Math.max(0.06, day) * weatherFactor * Math.max(0.2, Math.min(1, localFactor)));
}

/** Při nočním řídnutí davu se nesmějí odebírat osoby držené misí ani chodci právě na přechodu. */
export function densityCullCandidates<T extends {
  x: number; z: number; missionHold?: boolean; xing?: { walking?: boolean } | null;
}>(
  people: readonly T[], origin: { x: number; z: number }, excess: number,
): T[] {
  const distance = (person: T) => Math.hypot(person.x - origin.x, person.z - origin.z);
  return people.filter(person => !person.missionHold && !person.xing?.walking && distance(person) > 70)
    .sort((a, b) => distance(b) - distance(a)).slice(0, Math.max(0, Math.floor(excess)));
}

/** Local Prague joggers are a small park-path population, not an all-day crowd. */
export function runnerHours(hour: number): boolean {
  if (!Number.isFinite(hour)) return false;
  const h = ((hour % 24) + 24) % 24;
  return (h >= 5.5 && h < 10) || (h >= 16 && h < 20.5);
}

/** barvy deštníků chodců */
export const UMBRELLA_COLORS = ['#1b1b1b', '#20304a', '#7a1f2b', '#2f4f3a', '#3b3b44', '#b8892c', '#1b1b1b', '#46657d', '#8f2f38', '#5d7a5c', '#b9ae97', '#5f4668', '#26262a'] as const;

/**
 * Barva deštníku chodce jen ze semínka (postavu dává `generatePerson` v src/people/generator.ts): stejný seed dává
 * stejný deštník bez ohledu na to, kolik chodců žije a jaké id postavy chodec dostal.
 */
export function pedUmbrella(seed: number): number {
  const r = mulberry32(seed ^ 0x2545f491);
  r();
  return Math.floor(r() * UMBRELLA_COLORS.length);
}

// ---------- přechody ----------

/** brzdné zpoždění auta, se kterým chodec počítá (m/s²) */
export const PED_BRAKE = 3.5;

/**
 * Ohrožuje auto chodce, který chce vstoupit na přechod? d = vzdálenost čela auta k okraji zóny přechodu
 * (záporná = auto je na přechodu), v = rychlost, len = délka auta, gap = vzdálenost, na kterou auto právě brzdí
 * (IDM, Infinity = nebrzdí). Bezpečná mezera: auto je dál než v²/(2·3,5) + 4 m, nebo prokazatelně zastaví před ním.
 */
export function carThreat(d: number, v: number, len: number, gap: number, zone = 2): boolean {
  if (d < -(len + 2 * zone)) return false; // už projelo
  if (d < 0) return true; // stojí nebo jede přes přechod
  const stop = (v * v) / (2 * PED_BRAKE);
  if (d >= stop + 4) return false;
  const stops = gap <= d + 0.5 && stop <= gap + 0.5;
  return !stops;
}

/** kolej (trasa) vozu MHD: vzorkování [x, z, …] podle vzdálenosti od začátku (Polyline) */
export interface TrackLike { readonly length: number; sample(s: number): ArrayLike<number> }

/**
 * vozidlo MHD: střed soupravy, směr tětivy atan2(dx, dz), rychlost a délka; volitelně kolej s polohou čela
 * (front, m od začátku koleje) a zbývající stání v zastávce (dwell, s)
 */
export interface TransitBody { x: number; z: number; h: number; speed: number; length: number; track?: TrackLike; front?: number; dwell?: number }

/** rozjezd MHD, se kterým chodec počítá (tramvaj i autobus 1,4 m/s², nejvýš 12 m/s; Transit.ts) */
export const TRANSIT_ACCEL = 1.4;
export const TRANSIT_VMAX = 12;
/** pás vozu MHD na přechodu: polovina vozu 1,25 m, chodec 0,3 m a rezerva 1 m (m od osy koleje) */
export const TRANSIT_CROSS_BAND = 2.5;
/** časová rezerva chodce na přechodu přes koleje (s) */
export const TRANSIT_MARGIN = 1.5;

/**
 * Nejdelší dráha vozu MHD za čas t: nejdřív dostojí v zastávce (dwell), pak jede z rychlosti v a zrychluje
 * do vMax (i vůz, který právě stojí nebo brzdí, se může hned rozjet).
 */
export function transitReach(v: number, t: number, dwell = 0, a = TRANSIT_ACCEL, vMax = TRANSIT_VMAX): number {
  if (dwell > 0) { t -= dwell; v = 0; }
  if (t <= 0) return 0;
  v = Math.max(0, v);
  const top = Math.max(v, vMax);
  const tAcc = (top - v) / a;
  if (t <= tAcc) return v * t + 0.5 * a * t * t;
  return v * tAcc + 0.5 * a * tAcc * tAcc + top * (t - tAcc);
}

/** průsečík koleje s přechodem: u = poloha na přechodu e0 → e1 (0–1), d = vzdálenost před čelem po koleji, sin = sinus úhlu */
export interface TrackHit { u: number; d: number; sin: number }

/**
 * Kde jízdní dráha vozu MHD kříží přechod e0–e1 (prodloužený o 15 % na každou stranu)? Hledá od konce soupravy
 * (rezerva 2 m) do `ahead` m před čelem: po koleji v krocích `step` m (souprava v oblouku i kolej, která se
 * k přechodu stáčí), bez koleje po přímce ve směru tětivy soupravy. d < 0 = přechod je pod soupravou.
 */
export function transitCrossing(e0x: number, e0z: number, e1x: number, e1z: number, t: TransitBody, ahead: number, step = 2): TrackHit | null {
  const sx = e1x - e0x, sz = e1z - e0z;
  const sl = Math.hypot(sx, sz) || 1;
  // úsek jízdní dráhy a → b ve vzdálenosti da před čelem: průsečík s přímkou přechodu
  const seg = (ax: number, az: number, bx: number, bz: number, da: number): TrackHit | null => {
    const rx = bx - ax, rz = bz - az;
    const den = rx * sz - rz * sx;
    const rl = Math.hypot(rx, rz);
    if (rl < 1e-6 || Math.abs(den) < 1e-6 * rl * sl) return null; // rovnoběžně
    const qx = e0x - ax, qz = e0z - az;
    const k = (qx * sz - qz * sx) / den; // poloha na úseku 0–1
    const u = (qx * rz - qz * rx) / den; // poloha na přechodu 0–1
    if (k < 0 || k > 1 || u < -0.15 || u > 1.15) return null;
    return { u, d: da + k * rl, sin: Math.abs(den) / (rl * sl) };
  };
  const back = t.length + 2;
  if (t.track && t.front !== undefined) {
    const tr = t.track;
    const s0 = Math.max(0, t.front - back), s1 = Math.min(tr.length, t.front + ahead);
    let p = tr.sample(s0), px = p[0], pz = p[1], s = s0;
    while (s < s1) {
      const sn = Math.min(s1, s + step);
      p = tr.sample(sn);
      const hit = seg(px, pz, p[0], p[1], s - t.front);
      if (hit) return hit;
      px = p[0]; pz = p[1]; s = sn;
    }
    return null;
  }
  const fx = Math.sin(t.h), fz = Math.cos(t.h);
  const half = t.length / 2;
  return seg(t.x - fx * (half + 2), t.z - fz * (half + 2), t.x + fx * (half + ahead), t.z + fz * (half + ahead), -back);
}

/**
 * Ohrožuje vůz MHD chodce, který chce vstoupit na přechod e0 → e1 (e0 = konec, ze kterého chodec vychází)?
 * MHD chodcům nezastavuje, proto chodec počítá s nejhorším: vůz se po stání v zastávce hned rozjede a zrychluje
 * (transitReach). Hrozba, když je přechod pod soupravou nebo před čelem blíž než pás TRANSIT_CROSS_BAND, nebo když vůz
 * dojede do pásu koleje dřív, než ho chodec přejde (+ TRANSIT_MARGIN). lead = cesta chodce k e0, speed = jeho
 * rychlost na přechodu. Platí pro oba směry jízdy, celou délku soupravy i oblouky (s kolejí, #109).
 */
export function tramThreat(e0x: number, e0z: number, e1x: number, e1z: number, t: TransitBody, lead: number, speed: number): boolean {
  const len = Math.hypot(e1x - e0x, e1z - e0z);
  const v = Math.max(0.3, speed);
  const tMax = (lead + len * 1.15) / v + 4 * TRANSIT_CROSS_BAND / v + TRANSIT_MARGIN;
  const hit = transitCrossing(e0x, e0z, e1x, e1z, t, transitReach(t.speed, tMax, t.dwell) + TRANSIT_CROSS_BAND);
  if (!hit) return false;
  if (hit.d < TRANSIT_CROSS_BAND) return true;
  // šikmo přes kolej je pás pro chodce delší
  const band = TRANSIT_CROSS_BAND / Math.max(0.25, hit.sin);
  const tOut = (lead + Math.max(0, hit.u) * len + band) / v + TRANSIT_MARGIN;
  return hit.d - band < transitReach(t.speed, tOut, t.dwell);
}

/**
 * Zasahuje vůz MHD bod (x, z)? Pás ± r od osy po délce soupravy: s kolejí po ní (souprava v oblouku), bez ní
 * obdélník podél tětivy (v oblouku by zasáhl i chodník vedle koleje, #109).
 */
export function transitBodyHit(x: number, z: number, t: TransitBody, r = 1.5): boolean {
  if (t.track && t.front !== undefined) {
    const tr = t.track, r2 = r * r;
    for (let k = 0; k <= t.length; k += 1) {
      const s = t.front - k;
      if (s < 0 || s > tr.length) continue;
      const p = tr.sample(s), dx = p[0] - x, dz = p[1] - z;
      if (dx * dx + dz * dz < r2) return true;
    }
    return false;
  }
  const dx = x - t.x, dz = z - t.z, fx = Math.sin(t.h), fz = Math.cos(t.h);
  return Math.abs(dx * fx + dz * fz) < t.length / 2 + 0.2 && Math.abs(dx * fz - dz * fx) < r;
}

/** semaforový přechod: vstoupit jen na zelenou pro chodce, když zbývající zelená pokryje celé přejití */
export function signalEntry(greenLeft: number, crossLen: number, speed: number): boolean {
  return greenLeft > 0 && greenLeft >= crossLen / Math.max(0.3, speed);
}

/**
 * Pozdržení chodců při dlouhé frontě aut: když auto čeká před přechodem déle než `maxWait`, další chodci
 * nevstupují (kdo už jde, dojde) a ještě `hold` s po rozjezdu fronty počkají. Vrací nový čas konce pozdržení.
 */
export function holdForQueue(carWait: number, now: number, holdUntil: number, maxWait = 10, hold = 7): number {
  return carWait > maxWait ? Math.max(holdUntil, now + hold) : holdUntil;
}

/** kolmý průmět bodu na polyline: s = vzdálenost od začátku, d = vzdálenost bodu od polyline */
export function projectOnPolyline(pts: ArrayLike<number>, cum: ArrayLike<number>, x: number, z: number): { s: number; d: number } {
  let bs = 0, bd = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < bd) { bd = d; bs = cum[i / 2] + t * Math.sqrt(l2); }
  }
  return { s: bs, d: bd };
}

/**
 * Rozřízne polyline v úsecích [s0, s1] (vzdálenosti od začátku, mohou se překrývat) a vrátí zbylé souvislé
 * části delší než minLen. Slouží k přerušení chodníků na vozovkách, kudy se smí jen po přechodu.
 */
export function cutPolyline(pts: ArrayLike<number>, cum: ArrayLike<number>, cuts: [number, number][], minLen = 8): number[][] {
  const len = cum[cum.length - 1];
  const sorted = cuts.map(([a, b]) => [Math.max(0, Math.min(a, b)), Math.min(len, Math.max(a, b))] as [number, number]).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
  const keep: [number, number][] = [];
  let at = 0;
  for (const [a, b] of sorted) {
    if (a > at) keep.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < len) keep.push([at, len]);
  const pointAt = (s: number): [number, number] => {
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < s) i++;
    const t = (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1);
    return [pts[i * 2] + (pts[i * 2 + 2] - pts[i * 2]) * t, pts[i * 2 + 1] + (pts[i * 2 + 3] - pts[i * 2 + 1]) * t];
  };
  const out: number[][] = [];
  for (const [a, b] of keep) {
    if (b - a < minLen) continue;
    const run = [...pointAt(a)];
    for (let i = 1; i < cum.length - 1; i++) if (cum[i] > a + 1e-6 && cum[i] < b - 1e-6) run.push(pts[i * 2], pts[i * 2 + 1]);
    run.push(...pointAt(b));
    out.push(run);
  }
  return out;
}

/**
 * Tětivy rovného vozu MHD délky `len` v obloucích jízdní dráhy: vůz se kreslí jako rovný kvádr mezi čelem
 * a koncem na koleji, takže v oblouku vybočí z osy koleje. Vrací úsečky [ax, az, bx, bz, …] po `step` m tam,
 * kde je odchylka středu tětivy od koleje větší než minSag (na přímé trati nic).
 */
export function curveChords(pts: ArrayLike<number>, len: number, step = 4, minSag = 0.4): number[] {
  const n = pts.length / 2;
  if (n < 2) return [];
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]));
  const L = cum[n - 1];
  let seg = 0;
  const at = (s: number, out: number[]) => {
    // s jen roste po malých krocích: ukazatel úseku se posouvá dopředu, pro menší s se vrací
    while (seg > 0 && cum[seg] > s) seg--;
    while (seg < n - 2 && cum[seg + 1] < s) seg++;
    const t = (s - cum[seg]) / ((cum[seg + 1] - cum[seg]) || 1);
    out[0] = pts[seg * 2] + (pts[seg * 2 + 2] - pts[seg * 2]) * t;
    out[1] = pts[seg * 2 + 1] + (pts[seg * 2 + 3] - pts[seg * 2 + 1]) * t;
  };
  const f = [0, 0], b = [0, 0], m = [0, 0];
  const out: number[] = [];
  for (let s = len; s <= L; s += step) {
    at(s - len, b); at(s - len / 2, m); at(s, f);
    const sag = Math.hypot((f[0] + b[0]) / 2 - m[0], (f[1] + b[1]) / 2 - m[1]);
    if (sag > minSag) out.push(b[0], b[1], f[0], f[1]);
  }
  return out;
}

/** Na kraji zebry čekat, když by ji vůz obsadil dřív, než se chodec dostane na druhou stranu. */
export function vehicleBlocksCrossing(y: number, x: { pts: readonly number[]; len: number; speed: number }, v: RoadHazard | null): boolean {
  return !!v && Math.abs(y - v.y) < 2 && crossingThreat(v, x.pts[2], x.pts[3], x.pts[4], x.pts[5], x.len / x.speed);
}

/** nosí v tašce skládací deštník? (náš odhad, asi každý osmý) */
export const packsUmbrella = (seed: number): boolean => hash01((seed % 65521) + 40009) < 0.12;

/**
 * o kolik smí postava popojít, než se znovu měří výška pod nohama (m): na hranách chodníků a svazích pak nohy od země
 * dělí nejvýš 8 cm (`tests/dev/ped-ground.ts`; s 25 cm to bylo až 15 cm)
 */
const GROUND_REUSE = 0.12;
/** slabý stroj v režimu Auto popojde dál; na mostě ne, i ručně profilované schody tam bývají bez označení `steps` (m) */
const WEAK_REUSE = 0.25;
/** a po kolika snímcích se změří tak jako tak (i u stojícího: mezitím se mohla načíst dlaždice) */
const GROUND_REFRESH = 15;

/** do téhle vzdálenosti od kamery se výška měří v každém snímku (jen slabý stroj ji podrží i tady) */
const GROUND_EXACT = 12;

export const groundNear = (x: number, z: number, cam: { x: number; z: number }): boolean => (x - cam.x) ** 2 + (z - cam.z) ** 2 < GROUND_EXACT ** 2;


/** naposledy změřená výška: místo a hodnota */
export interface GroundMemo { id?: number; x: number; y: number; z: number; gx?: number; gy?: number; gz?: number }

/** Platí ještě změřená výška? Jen když ji mezitím nepřepsal nikdo jiný. */
export function groundHolds(ped: GroundMemo, x: number, z: number, frame: number, reach = GROUND_REUSE): boolean {
  return ped.y === ped.gy && (frame + (ped.id ?? 0)) % GROUND_REFRESH !== 0 && (x - ped.gx!) ** 2 + (z - ped.gz!) ** 2 <= reach ** 2;
}

/**
 * Musí se výška pod nohama změřit? Na schodech vždy, zblízka také (slabý stroj ji podrží i tady, jen ne na mostě),
 * jinak až po popojití nebo po několika snímcích.
 */
export function mustMeasure(ped: GroundMemo, x: number, z: number, frame: number, bridge: boolean, steps: boolean, near: boolean, weak: boolean): boolean {
  return steps || near && (!weak || bridge) || !groundHolds(ped, x, z, frame, weak && !bridge ? WEAK_REUSE : GROUND_REUSE);
}
