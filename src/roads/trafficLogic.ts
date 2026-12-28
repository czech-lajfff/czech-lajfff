// Čistá logika dopravní AI (bez three.js): model řidiče IDM, hustota provozu, volba odbočení, pruhy a přednost.
import type { WeatherType } from '../city/weatherModel';

/** Vozidlo jedoucí rychleji než tato mez (m/s) už nestojí. */
export const MOVING = 0.5;

/** parametry modelu IDM (Intelligent Driver Model) */
export const IDM = { accel: 1.6, brake: 3.0, minGap: 2.2, headway: 1.3, delta: 4 };

/**
 * Zrychlení podle IDM: v = rychlost, v0 = přání (limit), gap = mezera k překážce před vozem (m, Infinity = volno),
 * dv = rozdíl rychlostí vůči překážce (kladný = přibližuji se).
 */
export function idmAccel(v: number, v0: number, gap: number, dv: number, p = IDM): number {
  const free = 1 - Math.pow(Math.max(0, v) / Math.max(0.1, v0), p.delta);
  if (!Number.isFinite(gap)) return p.accel * free;
  const sStar = p.minGap + Math.max(0, v * p.headway + (v * dv) / (2 * Math.sqrt(p.accel * p.brake)));
  const g = Math.max(0.1, gap);
  return p.accel * (free - (sStar / g) * (sStar / g));
}

/** omezení zrychlení: tvrdé brzdění max. 8 m/s² */
export const clampAccel = (a: number) => Math.max(-8, Math.min(IDM.accel, a));
export const PURSUIT_BACKUP_DELAY = 28;

/** Slightly urgent driver: never more than 12% over the road wish or 2.5 m/s extra. */
export function fleeingSpeed(limit: number): number {
  return Math.min(limit * 1.12, limit + 2.5);
}

/** podíl provozu podle hodiny (0–1): ranní a odpolední špička, v noci málo */
export function hourFactor(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const peaks = [[0, 0.12], [5, 0.15], [6, 0.5], [7.5, 1], [9, 0.8], [12, 0.7], [15, 0.85], [16.5, 1], [18.5, 0.85], [20, 0.55], [22, 0.3], [24, 0.12]];
  for (let i = 1; i < peaks.length; i++) {
    const [h1, v1] = peaks[i], [h0, v0] = peaks[i - 1];
    if (h <= h1) return v0 + (v1 - v0) * ((h - h0) / (h1 - h0));
  }
  return 0.12;
}

/** vliv počasí na hustotu provozu (déšť = víc aut, sníh a vítr méně) */
export const WEATHER_TRAFFIC: Record<WeatherType, number> = { clear: 1, cloudy: 1, fog: 0.85, rain: 1.15, snow: 0.7, wind: 0.95 };

/** cílový počet aut kolem hráče */
export function trafficTarget(hour: number, weather: WeatherType, maxCars: number, density = 1): number {
  return Math.round(maxCars * density * hourFactor(hour) * (WEATHER_TRAFFIC[weather] ?? 1));
}

/** rozdíl úhlů v (-π, π] */
export function angleDelta(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Volba další hrany v křižovatce: kandidáti s úhlem odbočení (rad) a vahou třídy. Rovně je pravděpodobnější,
 * otočení (|úhel| > 150°) jen když nic jiného nejde. Vrací index kandidáta nebo −1.
 */
export function chooseNext(cands: { turn: number; weight: number }[], r: number): number {
  const w = cands.map((c) => (Math.abs(c.turn) > (150 * Math.PI) / 180 ? 0 : c.weight * (Math.abs(c.turn) < 0.5 ? 3 : 1)));
  let sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) {
    // jen otočka
    if (!cands.length) return -1;
    return 0;
  }
  let x = r * sum;
  for (let i = 0; i < w.length; i++) { x -= w[i]; if (x <= 0 && w[i] > 0) return i; }
  sum = 0;
  return w.findIndex((v) => v > 0);
}

/** bezpečná rychlost průjezdu zatáčkou v křižovatce podle úhlu odbočení (m/s) */
export function turnSpeed(turn: number): number {
  const a = Math.abs(turn);
  if (a < 0.35) return Infinity;
  if (a < 1.0) return 9;
  return 5.5;
}

// ---------- Police direction at junctions ----------

export type PoliceGesture = 'stop' | 'caution' | 'go';

/** Flow that was previously free. For signals, these are the actual green approaches, not the whole controller. */
export type PolicePreviousFlow =
  | { kind: 'signals'; greenHeadings: readonly number[] }
  | { kind: 'officer'; heading: number; gesture: 'stop' | 'go' };

/** Active police control at one physical junction. Nodes cover split road edges and crossings. */
export interface PoliceTrafficControl {
  node: number;
  nodes: readonly number[];
  ctrl: number;
  x: number;
  z: number;
  /** Radius of the junction centre (m), not of the whole signal-controller group. */
  radius: number;
  /** Officer's facing direction; travel heading uses atan2(dx, dz). */
  heading: number;
  gesture: PoliceGesture;
  /** Previous free flow during Caution; null on the initial takeover. */
  previous: PolicePreviousFlow | null;
  revision: number;
}

export type PoliceApproachSide = 'front' | 'back' | 'left' | 'right';

/** Approach direction relative to the officer; front/back share the body axis, sides are perpendicular. */
export function policeApproachSide(officerHeading: number, approachHeading: number): PoliceApproachSide {
  const d = angleDelta(officerHeading, approachHeading);
  if (Math.abs(d) < Math.PI / 4) return 'back';
  if (Math.abs(d) > 3 * Math.PI / 4) return 'front';
  return d > 0 ? 'right' : 'left';
}

/** Comfortable stopping distance from reaction distance and normal-driver deceleration (m). */
export function policeStoppingDistance(speed: number, deceleration = IDM.brake, reaction = 1): number {
  const v = Math.max(0, speed), a = Math.max(0.1, deceleration);
  return v * Math.max(0, reaction) + v * v / (2 * a);
}

function stablePolicePasses(officerHeading: number, approachHeading: number): boolean {
  const side = policeApproachSide(officerHeading, approachHeading);
  // § 75 odst. 1 písm. a) a c): čelem/zády „Stůj“, bokem „Volno“.
  return side === 'left' || side === 'right';
}

/** May a vehicle cross the stop line under the police direction, even if the signals are active? */
export function policeVehicleMayProceed(
  control: PoliceTrafficControl,
  approachHeading: number,
  stopDistance: number,
  speed: number,
  deceleration = IDM.brake,
): boolean {
  if (control.gesture !== 'caution') return stablePolicePasses(control.heading, approachHeading);
  const prior = control.previous;
  if (!prior || stopDistance > policeStoppingDistance(speed, deceleration)) return false;
  if (prior.kind === 'signals') {
    // During Caution, only an approach that was actually green may clear if it cannot stop safely.
    return prior.greenHeadings.some(h => Math.abs(angleDelta(h, approachHeading)) < Math.PI / 4);
  }
  return stablePolicePasses(prior.heading, approachHeading);
}

/** A pedestrian may start across a stopped vehicle axis; groups already crossing continue. */
export function policePedestrianMayStart(control: PoliceTrafficControl, crossingHeading: number): boolean {
  if (control.gesture === 'caution') return false;
  // Crossing travel is perpendicular to stopped traffic, so it is perpendicular to the officer's body axis.
  return Math.abs(Math.cos(crossingHeading - control.heading)) < Math.sin(Math.PI / 4);
}

/** Nearby auxiliary stop-line nodes must not extend an instruction to a neighbouring junction. */
export function policeControlsNode(control: Pick<PoliceTrafficControl, 'nodes'>, node: number): boolean {
  return control.nodes.includes(node);
}

/** Find crosswalks belonging to the same signal controller when OSM gives the crossing its own node. */
export function policeControlsCrossing(control: PoliceTrafficControl, node: number, ctrl: number, x: number, z: number): boolean {
  return policeControlsNode(control, node) || (ctrl === control.ctrl && Math.hypot(x - control.x, z - control.z) <= control.radius + 18);
}

/** odstup čela auta od konce slepé ulice při otočce (m) */
export const UTURN_FRONT_GAP = 1;
/** jak daleko před otočkou (m polohy středu) se auto začne posouvat k ose silnice */
export const UTURN_SHIFT_ZONE = 20;

/** krok trasy je otočka na stejné hraně (slepá ulice) */
export function isUturn(step: { edge: number; forward: boolean }, edge: number, forward: boolean): boolean {
  return step.edge === edge && step.forward !== forward;
}

/**
 * Poloha středu auta na hraně (od začátku ve směru jízdy), ve které se ve slepé ulici otočí: čelo zůstane
 * UTURN_FRONT_GAP před koncem hrany (#109: dřív se otáčelo až se středem v koncovém uzlu a předek vozu přejel
 * za konec silnice na chodník a přechod). Na krátké hraně nejdřív v polovině.
 */
export function uturnPoint(edgeLen: number, carLen: number): number {
  return Math.max(edgeLen / 2, edgeLen - carLen / 2 - UTURN_FRONT_GAP);
}

/**
 * Příčná poloha středu pruhu vpravo od osy cesty (m) ve směru jízdy. lane 0 = pravý krajní pruh.
 * Obousměrná cesta má polovinu pruhů v každém směru, jednosměrka všechny.
 */
export function laneOffset(width: number, lanes: number, oneway: boolean, lane: number): number {
  const total = Math.max(1, lanes);
  const perDir = oneway ? total : Math.max(1, Math.floor(total / 2));
  const lw = Math.max(2.6, Math.min(3.6, width / Math.max(oneway ? perDir : perDir * 2, 1)));
  const j = perDir - 1 - Math.min(lane, perDir - 1); // j = 0 nejblíž ose (u obousměrné) / levý okraj (u jednosměrky)
  if (oneway) {
    const used = lw * perDir;
    return -used / 2 + (j + 0.5) * lw;
  }
  return (j + 0.5) * lw;
}

export function lanesPerDirection(lanes: number, oneway: boolean): number {
  return oneway ? Math.max(1, lanes) : Math.max(1, Math.floor(Math.max(1, lanes) / 2));
}

/**
 * Přednost v neřízené křižovatce: hlavní silnice (vyšší pořadí třídy) má přednost; při stejné třídě zprava.
 * myH / otherH = směry příjezdu (atan2). Vrací true, když mám dát přednost.
 */
export function mustYield(myRank: number, otherRank: number, myH: number, otherH: number): boolean {
  if (otherRank !== myRank) return otherRank > myRank;
  // druhé vozidlo přijíždí zprava: jeho směr je vůči mému otočený doleva o ~90° (např. jedu na sever, on na západ)
  const d = angleDelta(myH, otherH);
  return d > (30 * Math.PI) / 180 && d < (150 * Math.PI) / 180;
}

/** pořadí třídy silnice pro přednost */
export const RANK: Record<string, number> = { motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 2, living_street: 1, service: 0, service_minor: 0 };
export const rankOfClass = (cls: string) => RANK[cls.replace('_link', '')] ?? 1;

/**
 * Váha úseku při výběru místa, kde auto vznikne (na metr délky): na hlavních třídách jezdí víc aut než v bočních
 * ulicích (#213). Dřív se vybíral úsek bez ohledu na třídu i délku a auta se rozptýlila do obytných ulic.
 */
export const SPAWN_CLASS: Record<string, number> = { motorway: 4, trunk: 4, primary: 4, secondary: 3, tertiary: 2, unclassified: 0.8, residential: 0.6, living_street: 0.15, service: 0.1, service_minor: 0.05 };
export function spawnWeight(cls: string, len: number): number {
  return (SPAWN_CLASS[cls.replace('_link', '')] ?? 0.5) * len;
}

// ---------- přechody pro chodce ----------

/** přechod na hraně (podmnožina CrossingRef z crossings.ts, aby logika nezávisela na indexu) */
export interface XRef<C = unknown> { c: C; s: number; h: number }

/** přechod před autem: dist = vzdálenost čela k bližšímu okraji zóny (záporná = čelo už je na přechodu) */
export interface XAhead<C = unknown> { c: C; dist: number; h: number; next: boolean }

/**
 * Přechody před autem na vlastní hraně a na prvních metrech příští hrany (odbočující auta). zone = poloviční
 * šířka zóny přechodu podél silnice. Přechody, které auto celé projelo, a přechody dál než `look` vynechá.
 * Zapisuje do znovupoužívaného pole `out` (bez alokací v každém snímku) a vrací počet.
 */
export function scanCrossings<C>(
  own: readonly XRef<C>[] | undefined, len: number, forward: boolean, s: number, carLen: number,
  next: { refs: readonly XRef<C>[] | undefined; len: number; forward: boolean } | null,
  zone: number, out: XAhead<C>[], look = 45, nextLook = 30,
): number {
  let n = 0;
  const front = s + carLen / 2;
  const put = (c: C, dist: number, h: number, nx: boolean) => {
    const o = out[n] ?? (out[n] = { c, dist, h, next: nx });
    o.c = c; o.dist = dist; o.h = h; o.next = nx;
    n++;
  };
  if (own) for (const r of own) {
    const sT = forward ? r.s : len - r.s;
    const dist = sT - zone - front;
    if (dist > look || dist < -(carLen + 2 * zone)) continue;
    put(r.c, dist, forward ? r.h : r.h + Math.PI, false);
  }
  if (next?.refs) for (const r of next.refs) {
    const sT = next.forward ? r.s : next.len - r.s;
    if (sT > nextLook) continue;
    const dist = len - front + sT - zone;
    if (dist > look) continue;
    put(r.c, dist, next.forward ? r.h : r.h + Math.PI, true);
  }
  return n;
}

/**
 * Chodec na přechodu blokuje pruh auta: u = příčná poloha chodce vpravo od osy silnice ve směru jízdy auta,
 * du = jeho příčná rychlost, lat = střed pruhu auta, laneHalf = polovina šířky pruhu. Blokuje, když je v pruhu
 * (s rezervou) nebo do něj teprve dojde; když pruh už přešel, auto smí jet.
 */
export function pedBlocksLane(u: number, du: number, lat: number, laneHalf: number, margin = 1.2): boolean {
  const lo = lat - laneHalf - margin, hi = lat + laneHalf + margin;
  if (u >= lo && u <= hi) return true;
  if (u < lo) return du > 0.05;
  return du < -0.05;
}

/** stav přechodu, jak ho vidí auto */
export interface XState { x: number; z: number; ctrl: number; waiting: number; peds: readonly { x: number; z: number; vx: number; vz: number }[] }

/**
 * Musí auto před přechodem zastavit? Chodec na přechodu v pruhu auta (nebo na cestě do něj) zastaví vždy;
 * chodec čekající u nesemaforového přechodu jen tehdy, když auto pohodlně zastaví (`comfortable`).
 * h = směr jízdy auta v místě přechodu, lat = střed jeho pruhu.
 */
export function crossingBlocks(x: XState, h: number, lat: number, laneHalf: number, comfortable: boolean): boolean {
  const rx = -Math.cos(h), rz = Math.sin(h);
  for (const p of x.peds) {
    const u = (p.x - x.x) * rx + (p.z - x.z) * rz;
    const du = p.vx * rx + p.vz * rz;
    if (pedBlocksLane(u, du, lat, laneHalf)) return true;
  }
  return x.ctrl < 0 && x.waiting > 0 && comfortable;
}

// ---------- trasa před autem a řazení do pruhů (A2a) ----------

/** důvod, proč auto stojí (Traffic: `hold`, auto ve frontě ho přebírá od vozu před sebou) */
export const HOLD = { none: 0, crossing: 1, red: 2, yield: 3, player: 4, transit: 5, deadEnd: 6, merge: 7, parked: 8, box: 9 } as const;

/** krok trasy: příští hrana ve směru jízdy, úhel odbočení na jejím začátku (+ vlevo, − vpravo), délka a pruhy */
export interface RouteStep {
  edge: number;
  forward: boolean;
  turn: number;
  len: number;
  /** pruhy v tomto směru */
  lanes: number;
  /** vstupní uzel je křižovatka (≥ 3 hrany pro auta) */
  junction: boolean;
}

/** jak daleko dopředu auto plánuje trasu (m od své polohy ke konci posledního kroku) */
export const ROUTE_AHEAD = 120;
/** nejvýš kroků ve frontě (pojistka proti velmi krátkým hranám) */
export const ROUTE_MAX = 24;
/** zóna řazení: křižovatka s odbočkou nebo zúžení blíž než tolik metrů určuje povolené pruhy */
export const LANE_ZONE = 110;
/** úhel, od kterého je průjezd křižovatkou odbočením (rad, ~29°) */
export const TURN_LANE = 0.5;
/** doba přejetí do vedlejšího pruhu (s) a odstup od konce přejetí do dalšího (s) */
export const LANE_CHANGE_TIME = 2.5;
export const LANE_COOLDOWN = 6;

/** strana odbočení: −1 vpravo, 1 vlevo, 0 rovně */
export function turnSide(turn: number): -1 | 0 | 1 {
  return turn < -TURN_LANE ? -1 : turn > TURN_LANE ? 1 : 0;
}

/** povolené pruhy na aktuální hraně (0 = pravý) a vzdálenost místa, které je určuje */
export interface LaneTarget {
  lo: number;
  hi: number;
  /** vzdálenost nejbližšího omezení (odbočka nebo zúžení) od auta; Infinity = bez omezení */
  dist: number;
  /** index kroku s rozhodující odbočkou (−1 = žádná v zóně) a jeho vzdálenost */
  turnIdx: number;
  turnDist: number;
}

/**
 * Povolené pruhy podle trasy: první odbočka v zóně řazení určí pravý (`0`) nebo levý (`lanes-1`) pruh,
 * zúžení cestou k ní omezí horní pruh. Průjezd rovně křižovatkou nic neurčuje, hledá se dál. lanes = pruhy
 * aktuální hrany, rem = zbytek aktuální hrany před autem. Zapisuje do `out` (bez alokací).
 */
export function laneTarget(steps: readonly RouteStep[], lanes: number, rem: number, zone: number, out: LaneTarget): LaneTarget {
  let lo = 0, hi = Math.max(0, lanes - 1), d = rem;
  out.dist = Infinity; out.turnIdx = -1; out.turnDist = Infinity;
  for (let i = 0; i < steps.length && d <= zone; i++) {
    const st = steps[i];
    const side = st.junction ? turnSide(st.turn) : 0;
    if (side !== 0) {
      if (side < 0) hi = lo; else lo = hi;
      out.turnIdx = i; out.turnDist = d;
      if (d < out.dist) out.dist = d;
      break;
    }
    if (st.lanes - 1 < hi) { hi = Math.max(0, st.lanes - 1); if (d < out.dist) out.dist = d; }
    d += st.len;
  }
  out.lo = lo; out.hi = hi;
  return out;
}

/** auto zabírá pruh `lane`: svůj, a během přejíždění i ten, ze kterého vyjíždí */
export function occupiesLane(o: { lane: number; fromLane: number; laneT: number }, lane: number): boolean {
  return o.lane === lane || (o.laneT < 1 && o.fromLane === lane);
}

/** pruhy dvou aut se překrývají (pruhy auta `a` promítnuté na hranu s `lanes` pruhy, kde jede `b`) */
export function lanesShared(a: { lane: number; fromLane: number; laneT: number }, b: { lane: number; fromLane: number; laneT: number }, lanes: number, extra = 0): boolean {
  const top = Math.max(0, lanes - 1);
  if (occupiesLane(b, Math.min(a.lane + extra, top))) return true;
  return a.laneT < 1 && occupiesLane(b, Math.min(a.fromLane + extra, top));
}

/**
 * Vozidlo vedle auta, které chce přejet: along = poloha podél směru jízdy (+ vpředu), lo/hi = příčný rozsah
 * pruhů, které zabírá (v rámci auta, vpravo +; během přejíždění oba pruhy), v a len.
 */
export interface NearCar { along: number; lo: number; hi: number; v: number; len: number; /** rychlost přání (MOBIL; bez ní = v) */ v0?: number }

/** příčná vzdálenost středů, pod kterou se auta v sousedních pruzích překrývají (šířka 1,8 m a rezerva) */
export const LANE_SEP = 2;

/**
 * Je v cílovém pruhu (příčně `target` vůči autu) místo pro přejetí? Vpředu i vzadu musí zbýt mezera podle
 * rychlostí (rychlejší auto vzadu potřebuje víc). Vozidla, která do pruhu teprve přejíždějí, ho už zabírají,
 * takže dvě auta nepřejedou do stejné mezery.
 */
export function laneChangeClear(me: { v: number; len: number }, target: number, others: readonly NearCar[], n = others.length, ignoreStoppedBehind = false): boolean {
  for (let i = 0; i < n; i++) {
    const o = others[i];
    if (target < o.lo - LANE_SEP || target > o.hi + LANE_SEP) continue;
    const half = (o.len + me.len) / 2;
    // vyjíždění od okraje: stojící vozidlo vzadu čeká, až vůz odjede
    if (ignoreStoppedBehind && o.along < 0 && o.v < 0.5) continue;
    if (o.along >= 0) {
      if (o.along - half < 3 + me.v * 0.4 + Math.max(0, me.v - o.v) * 1.5) return false;
    } else if (-o.along - half < 3 + o.v * 0.6 + Math.max(0, o.v - me.v) * 2) return false;
  }
  return true;
}

/** Vybere sousední pruh, který je bezpečný a zvětší odstup od měkké překážky ve stejném směru provozu. */
export function chooseAvoidanceLane(current: number, currentOffset: number, leftOffset: number, leftSafe: boolean,
                                    rightOffset: number, rightSafe: boolean, hazardOffset: number, clearance: number): number {
  const currentGap = Math.abs(currentOffset - hazardOffset);
  let lane = -1, bestGap = currentGap;
  if (leftSafe) {
    const gap = Math.abs(leftOffset - hazardOffset);
    if (gap >= clearance && gap > bestGap + 0.25) { lane = current - 1; bestGap = gap; }
  }
  if (rightSafe) {
    const gap = Math.abs(rightOffset - hazardOffset);
    if (gap >= clearance && gap > bestGap + 0.25) lane = current + 1;
  }
  return lane;
}

/** doba držení zipem u zúžení, po které se vůz zařadí i bez mezery */
export const MERGE_ZIP_WAIT = 10;
/** stav čekání u zúžení: doba držení a uvolnění, které krátké popojetí nezruší */
export interface MergeZipState { wait: number; released: boolean }

/**
 * Krok zipu před zúžením: `need` = vůz je mimo povolené pruhy a musí se zařadit, `inZone` = zúžení je v dosahu
 * (méně než 10,5 m). Po MERGE_ZIP_WAIT s držení zipem se zip jednou uvolní; `released` zůstane, dokud `need`
 * trvá, takže krátké popojetí ani reset počítadla `wait` ho nezruší. Vrací true, když má vůz stát na zipu.
 */
export function mergeZipStep(s: MergeZipState, need: boolean, inZone: boolean, dt: number): boolean {
  if (!need || !inZone) { s.wait = 0; s.released = false; return false; }
  if (s.released) return false;
  s.wait += dt;
  if (s.wait >= MERGE_ZIP_WAIT) s.released = true;
  return !s.released;
}

/** plynulý průběh přejetí 0–1 */
export const laneEase = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

/**
 * Musí auto odbočující vlevo dát přednost protijedoucímu? oRem = vzdálenost protijedoucího ke středu
 * křižovatky, oV jeho rychlost, half = poloviční šířka křižovatky, oSide = jeho odbočení (vlevo odbočující
 * protijedoucí se míjí, nepřekáží), headway = požadovaný časový odstup (s). Stojící protijedoucí (červená,
 * fronta) nepřekáží, dokud nevjede.
 */
export function oncomingThreat(oRem: number, oV: number, half: number, oSide: number, headway = 4): boolean {
  if (oSide > 0) return false;
  if (oRem < half + 2) return oV > 0.3 || oRem < half;
  return oV > 1 && oRem - half < 6 + oV * headway;
}


// ---------- osobní rychlost, předjíždění (MOBIL) a zastavení u okraje (A2b) ----------

/** osobní faktor rychlosti řidiče (násobek limitu); průměr 0,95 jako dřív u všech aut */
export const DRIVE_MIN = 0.85, DRIVE_MAX = 1.05;
/** faktor ze dvou náhodných čísel 0–1 (součet: častěji kolem průměru než na krajích) */
export const driverFactor = (r1: number, r2: number) => DRIVE_MIN + (DRIVE_MAX - DRIVE_MIN) * (r1 + r2) / 2;

/**
 * Zjednodušený MOBIL: politeness = ohled na nového následníka, threshold = práh výhody (m/s²), bSafe = nejsilnější
 * brzdění, které auto smí vnutit následníkovi v cílovém pruhu, rightBias = mírná přednost pravého pruhu, look =
 * dosah hledání vozidel (m), period = rozmezí odstupu vyhodnocení (s).
 */
export const MOBIL = { politeness: 0.3, threshold: 0.4, bSafe: 3, rightBias: 0.1, look: 60, period: [0.25, 0.5] as const };
/** zákaz předjíždění do této vzdálenosti před stopčárou a křižovatkou (m) */
export const OVERTAKE_NO_ZONE = 30;
/** zákaz předjíždění bezprostředně před přechodem (m) a dosah, ve kterém obsazený přechod předjíždění zakáže */
export const OVERTAKE_CROSSING = 15;
export const OVERTAKE_BUSY_LOOK = 45;

export const WASTE_PASS_LOOK = 24;
export const WASTE_PASS_SPEED = 5.5;
export interface OncomingGap { distance: number; speed: number }
export interface WastePassConditions {
  gap: number;
  carLength: number;
  truckLength: number;
  passSpeed: number;
  carWidth: number;
  truckWidth: number;
  carSide: number;
  truckSide: number;
  roadAhead: number;
  roadWidth: number;
  lanesPerDirection: number;
  oneWay: boolean;
  tramTrack: boolean;
  bridge: boolean;
  stopDistance: number;
  crossingDistance: number;
  oncoming: readonly OncomingGap[];
}

/** Prostor podélně potřebný, aby i záď auta minula svozový vůz s rezervou. */
export function wastePassDistance(gap: number, carLength: number, truckLength: number): number {
  return Math.max(0, gap) + Math.max(0, carLength) + Math.max(0, truckLength) + 6;
}

/** Předjetí stojícího svozového vozu: jen bez protisměru, na dost široké vozovce a před volným úsekem. */
export function canPassWasteTruck(c: WastePassConditions): boolean {
  if (![c.gap, c.carLength, c.truckLength, c.passSpeed, c.carWidth, c.truckWidth, c.carSide, c.truckSide,
    c.roadAhead, c.roadWidth].every(Number.isFinite) ||
      Number.isNaN(c.stopDistance) || Number.isNaN(c.crossingDistance) || c.stopDistance < 0 || c.crossingDistance < 0 ||
      c.gap < 0 || c.gap > WASTE_PASS_LOOK || c.carLength <= 0 || c.truckLength <= 0 || c.passSpeed <= 0 ||
      c.carWidth <= 0 || c.truckWidth <= 0 || Math.abs(c.carSide - c.truckSide) < (c.carWidth + c.truckWidth) / 2 + 0.3 ||
      c.roadWidth < 5.6 || c.lanesPerDirection !== 1 || c.oneWay || c.tramTrack || c.bridge) return false;
  const clearDistance = wastePassDistance(c.gap, c.carLength, c.truckLength);
  const roadClearance = clearDistance + 8;
  if (c.roadAhead < roadClearance || c.stopDistance < roadClearance || c.crossingDistance < roadClearance) return false;
  return c.oncoming.every(o => Number.isFinite(o.distance) && Number.isFinite(o.speed) &&
    o.distance >= clearDistance * (1 + Math.max(0, o.speed) / c.passSpeed) + 5);
}

/** vozidlo před autem: mezera nárazník–nárazník a rychlost */
export interface Leader { gap: number; v: number }
/** vozidlo za autem v cílovém pruhu: mezera, rychlost a rychlost přání */
export interface Follower { gap: number; v: number; v0: number }

const accelBehind = (v: number, v0: number, l: Leader | null) => clampAccel(l ? idmAccel(v, v0, l.gap, v - l.v) : idmAccel(v, v0, Infinity, 0));

/**
 * Výhoda přejetí do vedlejšího pruhu podle MOBIL: zlepšení vlastního zrychlení (IDM s vozidlem vpředu v cílovém
 * pruhu místo současného) plus politeness × změna zrychlení nového následníka a mírná přednost pravého pruhu.
 * Vrací −Infinity, když by následník musel brzdit silněji než bSafe. Auto přejede, když výhoda > threshold.
 */
export function mobilGain(
  me: { v: number; v0: number; len: number }, cur: Leader | null, tLead: Leader | null, tFollow: Follower | null, toRight: boolean, p = MOBIL,
): number {
  let follow = 0;
  if (tFollow) {
    const after = accelBehind(tFollow.v, tFollow.v0, { gap: tFollow.gap, v: me.v });
    if (after < -p.bSafe) return -Infinity;
    const before = accelBehind(tFollow.v, tFollow.v0, tLead ? { gap: tFollow.gap + me.len + tLead.gap, v: tLead.v } : null);
    follow = after - before;
  }
  return accelBehind(me.v, me.v0, tLead) - accelBehind(me.v, me.v0, cur) + p.politeness * follow + (toRight ? p.rightBias : -p.rightBias);
}

/** okolí auta pro rozhodnutí o předjíždění */
export interface OvertakeScene {
  /** vzdálenost ke stopčáře semaforu před autem (Infinity = žádná) */
  stopDist: number;
  /** vzdálenost ke křižovatce před autem po trase */
  junctionDist: number;
  /** auto je na vjezdu nebo výjezdu křižovatky */
  inJunction: boolean;
  /** nejbližší přechod před autem a obsazený přechod v dosahu OVERTAKE_BUSY_LOOK */
  crossingDist: number;
  crossingBusy: boolean;
  /** proč stojí nebo brzdí vozidlo vpředu (HOLD) */
  leaderHold: number;
}

/**
 * Smí auto předjíždět? Ne v křižovatce, do 30 m před stopčárou a křižovatkou, bezprostředně před přechodem
 * a před obsazeným přechodem. Vozidlo vpředu se objíždí, jen když jede pomaleji nebo stojí u okraje (frontu
 * na červenou, před přechodem, v křižovatce nebo za tramvají auto neobjíždí).
 */
export function overtakeAllowed(o: OvertakeScene): boolean {
  if (o.inJunction || o.crossingBusy || o.crossingDist < OVERTAKE_CROSSING) return false;
  if (o.stopDist < OVERTAKE_NO_ZONE || o.junctionDist < OVERTAKE_NO_ZONE) return false;
  return o.leaderHold === HOLD.none || o.leaderHold === HOLD.parked;
}

/**
 * Nejbližší vozidlo vpředu a vzadu v cílovém pruhu (příčně `target` vůči autu) mezi okolními vozidly. Zapisuje
 * indexy do `out` (−1 = žádné).
 */
export function laneNeighbors(target: number, others: readonly NearCar[], n: number, out: { ahead: number; behind: number }): { ahead: number; behind: number } {
  out.ahead = -1; out.behind = -1;
  for (let i = 0; i < n; i++) {
    const o = others[i];
    if (target < o.lo - LANE_SEP || target > o.hi + LANE_SEP) continue;
    if (o.along >= 0) { if (out.ahead < 0 || o.along < others[out.ahead].along) out.ahead = i; }
    else if (out.behind < 0 || o.along > others[out.behind].along) out.behind = i;
  }
  return out;
}

/** fáze zastavení u okraje (taxi, dodávka): příjezd, stání, čekání na mezeru, zařazení zpět */
export const PARK = { none: 0, approach: 1, stopped: 2, waiting: 3, merging: 4 } as const;
/** od kolika metrů před místem zastavení auto bliká vpravo a od kolika se posouvá k okraji */
export const PARK_BLINK = 60, PARK_SHIFT = 25;

/** doba stání u okraje (s): 10–40 s; na silnici s jedním pruhem ve směru kratší (stojí v cestě) */
export const parkDuration = (r: number, lanes: number) => (lanes >= 2 ? 10 + 30 * r : 10 + 10 * r);
/** odstup dalšího zastavení téhož vozu (s) */
export const parkInterval = (r: number) => 45 + 120 * r;

/**
 * Místo zastavení na hraně: nejbližší střed `x` ≥ from (ve směru jízdy), kde vůz (± half) nezasahuje do žádného
 * zakázaného úseku (křižovatky, stopčáry, přechody, zastávky MHD) a x ≤ to. bans = dvojice [od, do] za sebou,
 * nb = počet dvojic. Vrací −1, když místo není.
 */
export function parkSpot(from: number, to: number, half: number, bans: ArrayLike<number>, nb: number): number {
  let x = from;
  for (let iter = 0; iter <= nb; iter++) {
    let moved = false;
    for (let i = 0; i < nb; i++) {
      const a = bans[i * 2], b = bans[i * 2 + 1];
      if (x + half > a && x - half < b) { x = b + half; moved = true; }
    }
    if (x > to) return -1;
    if (!moved) return x;
  }
  return -1;
}

/**
 * Příčný posun k pravému okraji vůči středu pravého pruhu: okraj vozovky (w/2) minus půl šířky vozu a rezerva,
 * nejvýš `max` (široká vozovka se špatnou šířkou v datech) a nikdy doleva.
 */
export function curbOffset(roadWidth: number, laneLat: number, carWidth: number, max = 1.6): number {
  return Math.max(0, Math.min(max, roadWidth / 2 - carWidth / 2 - 0.35 - laneLat));
}

// ---------- vozidla IZS: sanitka, hasiči, policie (A3) ----------

/**
 * Parametry IZS: interval = odstup náhodného výjezdu (reálné s, 8–15 min), minRank = nejnižší třída silnice (tertiary),
 * drive = násobek limitu a maxSpeed strop (m/s), redSpeed = rychlost průjezdu na červenou (15 km/h) a junctionSpeed
 * v neřízené křižovatce (25 km/h), brake = brzdění k nim (m/s²). Uhýbání: look = dosah před IZS a behind za ní (m),
 * shiftRate = rychlost příčného posunu (m/s), edge = střed vozu nejvýš hw − edge od osy, left/right = posun levého
 * a ostatních pruhů v záchranářské uličce, pass = příčný odstup IZS od vozu u okraje, gapLat = příčný odstup středů,
 * od kterého IZS vůz vpředu míjí, slow = zpomalení uhýbajících aut, notify = dosah hlášky v HUD (m).
 */
export const IZS = {
  interval: [480, 900] as const, minRank: 3, drive: 1.25, maxSpeed: 22, redSpeed: 15 / 3.6, junctionSpeed: 25 / 3.6, brake: 2,
  look: 110, behind: 6, shiftRate: 1.1, edge: 0.9, left: 1.2, right: 0.9, pass: 2.1, gapLat: 1.9, slow: 0.55, notify: 160,
};

/** odstup dalšího náhodného výjezdu IZS (s) z náhodného čísla 0–1 */
export const emergencyInterval = (r: number) => IZS.interval[0] + (IZS.interval[1] - IZS.interval[0]) * Math.max(0, Math.min(1, r));
/** silnice, na které IZS vyjíždí a kterou při volbě trasy upřednostní (tertiary a širší, i `_link`) */
export const emergencyRoad = (cls: string) => rankOfClass(cls) >= IZS.minRank;

/**
 * Nejvyšší rychlost IZS ve vzdálenosti `dist` (m) před stopčárou na červenou: plynulé brzdění na IZS.redSpeed
 * (`target`) na stopčáře, nejvýš v0.
 */
export function emergencyRedSpeed(dist: number, v0: number, target = IZS.redSpeed, brake = IZS.brake): number {
  return Math.min(v0, Math.sqrt(target * target + 2 * brake * Math.max(0, dist)));
}

/** role auta vůči IZS: 0 = nic, 1 = IZS za ním ve stejném směru (uhýbá), 2 = IZS proti němu (k pravému okraji), 3 = IZS vjíždí do vozovky napříč (auto před ní zastaví) */
export type YieldRole = 0 | 1 | 2 | 3;

/**
 * Výjezd vozu s majáky z vrat: reach = úsek vozovky na obě strany od místa vjezdu, který vůz při vytáčení zabere,
 * nose = nejdál, kde vůz před vozovkou ještě platí za vyjíždějící, cross / straight = |sin| úhlu k vozovce, od kterého
 * jede napříč a pod kterým už je srovnaný, idle = po jak dlouhém stání (s) provoz přestane čekat, look = odkud auta zpomalí,
 * creep = o kolik smí stojící auto do úseku zasahovat (m), gate = tak daleko před vraty (m) ještě počká auto stojící uvnitř úseku, brake = brzdění, na které se řidič před majáky odhodlá (m/s²).
 */
export const EXIT = { reach: 14, nose: 18, cross: 0.6, straight: 0.3, idle: 12, look: 60, creep: 1.5, gate: 2, brake: 5 };

/** Role auta před vjezdem vozu s majáky: `front` = vzdálenost čela k zabranému úseku. Které už nedobrzdí, projede. */
export function exitRole(front: number, v: number): YieldRole {
  if (front > EXIT.look) return 0;
  // uvnitř úseku dojede, jen stojící auto, které ještě není před vraty, už nepopojede
  if (front < -EXIT.creep) return v < 0.5 && front > EXIT.gate - EXIT.reach ? 3 : 0;
  return v < 0.5 || front > v * v / (2 * EXIT.brake) ? 3 : 0;
}

/**
 * Role auta vůči IZS: along / side = poloha auta vůči IZS podél a napříč jejího směru (m, + vpředu a vpravo),
 * dh = rozdíl směrů. Stejný směr do IZS.look m před IZS (a kousek vedle ní), protisměr do 60 % dosahu.
 */
export function yieldRole(along: number, side: number, dh: number, look = IZS.look): YieldRole {
  if (Math.abs(side) > 12) return 0;
  const a = Math.abs(dh);
  if (a < 0.8) return along > -IZS.behind && along < look ? 1 : 0;
  // i protijedoucí zůstane u kraje, dokud se vozy celé neminou
  if (a > 2.3) return along > -IZS.behind && along < look * 0.6 ? 2 : 0;
  return 0;
}

/** posun pravých pruhů v záchranářské uličce: o IZS.right, ale jen kolik dovolí pravý okraj u pravého pruhu (pruhy se nepřekryjí) */
export const rescueRightShift = (rightLaneLat: number, hw: number) => Math.max(0, Math.min(IZS.right, hw - IZS.edge - rightLaneLat));

/** nejlevější střed vozu v levém pruhu záchranářské uličky: levý okraj jednosměrky, u obousměrné silnice kousek za osou */
const rescueLeftMin = (hw: number, oneway: boolean) => (oneway ? -(hw - IZS.edge) : IZS.edge - 0.4);

/**
 * Cílový příčný posun auta při uhýbání IZS (m, vpravo +) vůči jeho poloze `base` (střed pruhu + posun k okraji z A2b,
 * posuny se sčítají). Role 1 na silnici s víc pruhy ve směru: záchranářská ulička, levý pruh vlevo o IZS.left, ostatní
 * vpravo o `rightShift`; s jedním pruhem k pravému okraji. Role 2: s jedním pruhem k pravému okraji, s víc pruhy
 * všechny o `rightShift`. Střed vozu nikdy dál než hw − IZS.edge od osy (hw = polovina šířky vozovky).
 */
export function yieldShift(role: YieldRole, lane: number, lanes: number, base: number, hw: number, oneway: boolean, rightShift: number): number {
  if (role === 0 || role === 3) return 0;
  const maxR = hw - IZS.edge;
  if (role === 1 && lanes >= 2 && lane >= lanes - 1) return Math.min(0, Math.max(rescueLeftMin(hw, oneway), base - IZS.left) - base);
  const want = lanes >= 2 ? rightShift : maxR - base;
  return Math.max(0, Math.min(want, maxR - base));
}

/**
 * Příčná poloha IZS (vpravo + od osy): s víc pruhy ve směru v levém pruhu uprostřed uličky mezi uhnutým levým
 * a vedlejším pruhem (v jiném pruhu ve středu pruhu), s jedním pruhem o IZS.pass vlevo od vozů u pravého okraje,
 * nejvýš ve středu svého pruhu (u obousměrné silnice nejdál 0,3 m za osou).
 */
export function izsLat(lane: number, lanes: number, laneLat: number, nextLaneLat: number, hw: number, oneway: boolean, rightShift: number): number {
  if (lanes >= 2) {
    if (lane < lanes - 1) return laneLat;
    const left = Math.max(rescueLeftMin(hw, oneway), laneLat - IZS.left);
    return (left + nextLaneLat + rightShift) / 2;
  }
  const minL = oneway ? -(hw - IZS.edge) : IZS.edge - 1.2;
  return Math.max(minL, Math.min(laneLat, hw - IZS.edge - IZS.pass));
}

/**
 * Brání vozidlo z jiného směru IZS v průjezdu křižovatkou na červenou? front = vzdálenost čela ke středu křižovatky,
 * v = rychlost, half = poloviční šířka křižovatky. Ano, když je v křižovatce, nebo před ní už nezastaví.
 */
export function crossThreat(front: number, v: number, half: number, brake = 4): boolean {
  if (front < half + 0.5) return true;
  return v > 0.5 && front - half - 1 < (v * v) / (2 * brake) + v * 0.5;
}

/**
 * Brání tramvaj nebo autobus MHD v průjezdu? dist = vzdálenost nejbližšího konce vozu ke středu křižovatky,
 * vr = rychlost směrem ke středu (záporná = odjíždí). Ano, když je v křižovatce nebo u ní, nebo dojede do 5 s.
 */
export function transitThreat(dist: number, vr: number, half: number): boolean {
  if (dist < half + 3) return true;
  return vr > 0.5 && (dist - half) / vr < 5;
}

// ---------- obsazenost křižovatky (A2a, #51) ----------

/**
 * Parametry hlídání obsazenosti křižovatky: step = rozestup bodů dráhy (m), margin = příčná rezerva mezi kapslemi
 * (m), extra = přesah dráhy za okraj křižovatky (m), minHalf = nejmenší poloviční šířka křižovatky, decideBrake
 * = brzdění, se kterým auto před vjezdem pohodlně zastaví (m/s², podle něj vzdálenost rozhodnutí), decideMin =
 * rozhodovací vzdálenost ve stoje (auto čeká ~2,7 m před vjezdem, u semaforu za stopčárou ~4 m), hardBrake =
 * nejsilnější brzdění, se kterým auto ještě před vjezdem zastaví (jinak je rozhodnuté a vjede), maxPts = nejvýš
 * bodů dráhy, room = rezerva za vozem, který za křižovatkou zastaví (minimální mezera IDM a kousek), claimAfter =
 * po kolika sekundách čekání před obsazenou křižovatkou si auto dráhu zabere (auta, která ještě pohodlně zastaví
 * a čekají kratší dobu, ho pustí: proud z jiného vjezdu ho nevyhladoví).
 */
export const BOX = { step: 1.5, margin: 0.5, extra: 1, minHalf: 3, decideBrake: 3.5, decideMin: 5.5, hardBrake: 6, maxPts: 64, room: 2.5, claimAfter: 5, roomClaimAfter: 30, cycleRepickMin: 1, maxLink: 12 };

/** Cyklus může změnit výjezd, dokud střed auta zůstává alespoň metr před uzlem. */
export function boxCanRepickCycle(distToNode: number): boolean {
  return distToNode > BOX.cycleRepickMin;
}

/**
 * Dráha auta přes křižovatku: body osy (x, z) s polohou `u` podél trasy (0 = střed uzlu, záporná = před ním),
 * poloměr kapsle vozu a obalový obdélník bodů.
 */
export interface BoxPath {
  n: number;
  x: Float32Array;
  z: Float32Array;
  u: Float32Array;
  r: number;
  x0: number; x1: number; z0: number; z1: number;
}

export function newBoxPath(max = BOX.maxPts): BoxPath {
  return { n: 0, x: new Float32Array(max), z: new Float32Array(max), u: new Float32Array(max), r: 1, x0: 0, x1: 0, z0: 0, z1: 0 };
}

/** přidá bod dráhy (nad kapacitu tiše ignoruje) a rozšíří obalový obdélník */
export function boxPathPush(p: BoxPath, x: number, z: number, u: number): void {
  if (p.n >= p.x.length) return;
  if (p.n === 0) { p.x0 = p.x1 = x; p.z0 = p.z1 = z; }
  else { if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x; if (z < p.z0) p.z0 = z; if (z > p.z1) p.z1 = z; }
  p.x[p.n] = x; p.z[p.n] = z; p.u[p.n] = u; p.n++;
}

/**
 * Kříží se dráhy dvou aut? Bere jen části drah od `aFrom` a `bFrom` do `bTo` (u; část za zádí vozu už je volná,
 * u stojícího vozu lze vzít jen karoserii); konflikt, když se některé dva body přiblíží na méně než součet
 * poloměrů kapslí a rezervu.
 */
export function pathsConflict(a: BoxPath, aFrom: number, b: BoxPath, bFrom: number, margin = BOX.margin, bTo = Infinity): boolean {
  const sep = a.r + b.r + margin;
  if (a.x0 - sep > b.x1 || b.x0 - sep > a.x1 || a.z0 - sep > b.z1 || b.z0 - sep > a.z1) return false;
  const s2 = sep * sep;
  for (let i = 0; i < a.n; i++) {
    if (a.u[i] < aFrom) continue;
    const ax = a.x[i], az = a.z[i];
    if (ax < b.x0 - sep || ax > b.x1 + sep || az < b.z0 - sep || az > b.z1 + sep) continue;
    for (let j = 0; j < b.n; j++) {
      if (b.u[j] < bFrom || b.u[j] > bTo) continue;
      const dx = b.x[j] - ax, dz = b.z[j] - az;
      if (dx * dx + dz * dz < s2) return true;
    }
  }
  return false;
}

/**
 * Kde na dráze `a` (u) začíná karoserie vozu, který stojí na úseku `bFrom` až `bTo` své dráhy `b`? Bere jen část dráhy
 * od `aFrom`; Infinity = nepřekáží. Body dráhy jsou řazené podle úseků, ne podle `u`, proto se hledá nejmenší `u`.
 */
export function pathHit(a: BoxPath, aFrom: number, b: BoxPath, bFrom: number, bTo: number, margin: number): number {
  const sep = a.r + b.r + margin;
  if (a.x0 - sep > b.x1 || b.x0 - sep > a.x1 || a.z0 - sep > b.z1 || b.z0 - sep > a.z1) return Infinity;
  const s2 = sep * sep;
  let hit = Infinity;
  for (let j = 0; j < b.n; j++) {
    if (b.u[j] < bFrom || b.u[j] > bTo) continue;
    for (let i = 0; i < a.n; i++) {
      if (a.u[i] < aFrom || a.u[i] >= hit) continue;
      const dx = b.x[j] - a.x[i], dz = b.z[j] - a.z[i];
      if (dx * dx + dz * dz < s2) hit = a.u[i];
    }
  }
  return hit;
}

/** vzdálenost čela před vjezdem do křižovatky, od které se auto rozhoduje, zda vjede (pohodlně ještě zastaví) */
export const boxDecideDist = (v: number) => (v * v) / (2 * BOX.decideBrake) + BOX.decideMin;

/** zastaví auto rychlostí v ještě před vjezdem vzdáleným `front` m (nejvýš brzděním BOX.hardBrake)? */
export const boxCanStop = (front: number, v: number) => front - 0.5 > (v * v) / (2 * BOX.hardBrake);

/** rozhodnutí před vjezdem: auto stejně zastaví před křižovatkou / zastavilo by v ní / smí vjet při volné dráze */
export type BoxEntry = 'held' | 'block' | 'go';

/**
 * Vjezd do křižovatky (do not block the box): front = vzdálenost čela k vjezdu, stopGap = vzdálenost čela ke stojící
 * nebo velmi pomalé překážce na trase (červená, přednost, přechod, stojící fronta; Infinity = žádná), span = délka
 * dráhy přes křižovatku, len = délka vozu. Překážka před vjezdem: auto stejně zastaví před křižovatkou ('held').
 * Překážka za vjezdem tak blízko, že by vůz zastavil s částí karoserie v křižovatce: čekat před ní ('block').
 * Jinak smí vjet, je-li dráha volná ('go').
 */
export function boxEntry(front: number, stopGap: number, span: number, len: number, room = BOX.room): BoxEntry {
  if (stopGap < front - 0.3) return 'held';
  if (stopGap < front + span + len + room) return 'block';
  return 'go';
}

/**
 * Vejde se vůz délky `len` mezi vlastní a výjezdovou stopčáru? `own` a `exit` jsou vzdálenosti stopčar od středu
 * vozu ve směru jízdy (výjezdová je dál). Mezi stopčarami musí zbýt délka vozu a brzdná mezera IDM, aby vůz mohl
 * zastavit před červenou výjezdovou stopčárou, aniž by jeho záď zůstala před vlastní stopčárou.
 */
export function fitsBetweenStopLines(own: number, exit: number, len: number, gap = IDM.minGap): boolean {
  return exit - own >= len + gap;
}

/** Volný prostor před nárazníkem: půdorys odstaveného vozidla promítnutý do směru jízdy. */
export function parkedGap(c: { x: number; y: number; z: number; len: number }, p: { x: number; y: number; z: number },
  heading: number, length: number, width: number, fx: number, fz: number): number {
  const dx = p.x - c.x, dz = p.z - c.z;
  if (Math.abs(dx) > 60 || Math.abs(dz) > 60 || Math.abs(p.y - c.y) >= 3) return Infinity;
  const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
  const sx = Math.sin(heading), sz = Math.cos(heading);
  const cos = Math.abs(sx * fx + sz * fz), sin = Math.abs(sx * fz - sz * fx);
  if (along < 0 || along > 50 || side > 1.1 + (length * sin + width * cos) / 2) return Infinity;
  return along - (c.len + length * cos + width * sin) / 2;
}
