// Řidič soupeře v nočním závodě (#1144). Auto má stejný výkon, brzdy a přilnavost jako auto hráče (roadPhysics.ts),
// rozdíl dělá povaha: jak blízko mezi si troufne, kudy předjíždí a jak často chybuje. Čistá logika.
import {
  brakingDecelerationMps2, centreOfGravityHeightM, driveAccelerationMps2, lateralLimitMps2, roadFriction,
} from '../vehicles/roadPhysics';
import type { CarSpec } from '../vehicles/carSpecs';
import type { RaceTrack } from './raceTrack';

export type Persona = 'careful' | 'steady' | 'risky';
export interface Traits {
  /** ochota jet těsně, protisměrem a na červenou (0–1) */
  nerve: number;
  /** chyb na kilometr */
  errors: number;
  /** násobek zručnosti podle stupně závodu */
  pace: number;
}
export const PERSONAS: Readonly<Record<Persona, Traits>> = {
  careful: { nerve: 0.2, errors: 0.08, pace: 0.94 },
  steady: { nerve: 0.5, errors: 0.15, pace: 1 },
  risky: { nerve: 0.9, errors: 0.7, pace: 1.05 },
};

/** překážka v souřadnicích dráhy: `along` od středu soupeře dopředu, rychlosti podél a napříč */
export interface Obstacle {
  along: number; lat: number; v: number; latV: number; half: number; halfW: number;
  /** pořadí tělesa ve vstupu `obstaclesFor`; -1 = člověk, tomu se jen vyhýbá */
  who?: number;
}

export interface Rival {
  spec: CarSpec;
  traits: Traits;
  skill: number;
  s: number;
  lat: number;
  latV: number;
  v: number;
  accel: number;
  /** racing = jede, stunned = po ťuknutí se vzpamatovává, crashed = nepojede dál, finished = dobrzdí za cílem */
  state: 'racing' | 'stunned' | 'crashed' | 'finished';
  /** poslední náraz: do čeho (`Obstacle.who`, null = mimo vozovku), rychlost a směr k překážce v osách dráhy */
  struck: { who: number | null; speed: number; along: number; lat: number } | null;
  wait: number;
  /** přehnaný odhad rychlosti do dalšího úseku a kde skončí */
  over: number;
  overTo: number;
  nextRoll: number;
  /** jak dlouho stojí a jak dlouho ještě couvá (s) */
  idle: number;
  back: number;
  profile: Float32Array;
}

export interface Surface { wet: number; snow: number }
export const TOP_SPEED = 38;
const SIDE = 0.35;
/** po kolika sekundách stání soupeř couvne */
const STUCK = 3;

/** nejvyšší příčné zrychlení auta na daném místě (m/s²) */
const grip = (spec: CarSpec, tr: RaceTrack, s: number, w: Surface): number =>
  lateralLimitMps2(roadFriction(tr.surfaceAt(s), w.wet, w.snow), spec.track, centreOfGravityHeightM(spec, 0));

/** Rychlost v každém bodě dráhy: v zatáčce podle přilnavosti, před ní podle brzdné dráhy. */
export function speedProfile(tr: RaceTrack, spec: CarSpec, skill: number, w: Surface): Float32Array {
  const n = tr.n, v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.abs(tr.bend[i]), a = grip(spec, tr, i * tr.ds, w) * skill;
    v[i] = Math.min(TOP_SPEED, k > 1e-5 ? Math.sqrt(a / k) : TOP_SPEED);
  }
  // u okruhu dva průchody, aby brzdění před startem znalo první zatáčku
  for (let pass = tr.closed ? 2 : 1; pass > 0; pass--) {
    if (tr.closed) v[n - 1] = Math.min(v[n - 1], v[0]);
    for (let i = n - 2; i >= 0; i--) {
      const mu = roadFriction(tr.surfaceAt(i * tr.ds), w.wet, w.snow), b = brakingDecelerationMps2(spec, 0, mu) * skill * 0.9;
      v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * b * tr.ds));
    }
  }
  return v;
}

export function newRival(tr: RaceTrack, spec: CarSpec, persona: Persona, skill: number, lat: number, s: number, w: Surface): Rival {
  const traits = PERSONAS[persona], k = Math.min(0.98, skill * traits.pace);
  return {
    spec, traits, skill: k, s, lat, latV: 0, v: 0, accel: 0, state: 'racing', struck: null, wait: 0, over: 1, overTo: -1, nextRoll: 100, idle: 0, back: 0,
    profile: speedProfile(tr, spec, k, w),
  };
}

export interface DriveInput {
  dt: number;
  obstacles: readonly Obstacle[];
  surface: Surface;
  /** vzdálenost k nejbližší červené před autem (Infinity = žádná) */
  redAhead: number;
  rnd: () => number;
}
export type DriveEvent = 'hit' | 'crash' | null;

/** nejmenší mezera (m), kterou se soupeř krokem protáhne kolem stojícího auta */
const SQUEEZE = 0.2;
/** příčná rychlost, od které je auto křižující, ne jen přejíždějící mezi pruhy */
const CROSSING = 2.5;

/** Křižující auto: buď je soupeř pryč dřív, než mu vjede do dráhy, nebo přijede až po něm. */
function crossingSpeed(r: Rival, lat: number, o: Obstacle, gap: number, margin: number, brake: number): number {
  const side = r.spec.width / 2 + o.halfW + margin, dir = Math.sign(o.latV), speed = Math.abs(o.latV);
  const enter = ((lat - o.lat) * dir - side) / speed, leave = ((lat - o.lat) * dir + side) / speed;
  const reserve = 0.6 - 0.4 * r.traits.nerve;
  if (leave < 0 || enter > 5) return TOP_SPEED;
  // projet stihne jen auto, které už jede dost rychle na to, aby křižovatku opustilo
  const through = gap + r.spec.length + 2 * o.half;
  if (r.v > 1 && through / r.v < enter - reserve) return TOP_SPEED;
  const room = Math.max(0, gap - 2.5);
  if (r.v > 1 && gap / r.v > leave + reserve) return TOP_SPEED;
  // přijede až po něm: buď volněji, nebo tak, aby ještě zastavil
  return Math.min(Math.sqrt(2 * brake * 0.7 * room), Math.max(room / (leave + reserve), 0));
}

/** rychlost, se kterou se do překážky v příčné poloze `lat` ještě vejde */
function freeSpeed(r: Rival, lat: number, obs: readonly Obstacle[], brake: number): number {
  const own = r.spec.length / 2, margin = SIDE + (1 - r.traits.nerve) * 0.35;
  let v = TOP_SPEED;
  for (const o of obs) {
    const gap = o.along - own - o.half;
    if (o.along <= 0 || gap > 140) continue;
    if (Math.abs(o.latV) > CROSSING && Math.abs(o.latV) > Math.abs(o.v)) { v = Math.min(v, crossingSpeed(r, lat, o, gap, margin, brake)); continue; }
    const closing = r.v - o.v, t = closing > 0.5 ? Math.max(0, Math.min(3, gap / closing)) : 3;
    const side = r.spec.width / 2 + o.halfW + margin;
    // kde bude soupeř, až se potkají: volný pruh za cizím autem nepomůže, když k němu nestihne přejet
    const move = r.v < 5 ? Math.max(0, gap) * 0.5 : Math.min(3, r.v * 0.2) * 0.8 * Math.max(0, t - 0.35), reach = r.lat + Math.max(-move, Math.min(move, lat - r.lat));
    const now = Math.abs(o.lat - reach), then = Math.abs(o.lat + o.latV * t - reach);
    if (now >= side && then >= side) {
      // auto vedle může kdykoli odbočit nebo změnit pruh: čím těsněji a opatrněji, tím menší rozdíl rychlostí
      const room = Math.min(now, then) - side;
      if (o.v > 0.5 && room < 2.5) {
        const pass = o.v + 7 + 9 * r.traits.nerve + 4 * room;
        v = Math.min(v, Math.sqrt(pass * pass + 2 * brake * 0.6 * Math.max(0, gap - 4)));
      }
      continue;
    }
    // kolem stojícího auta se dá krokem protáhnout i těsnou mezerou, kolem člověka ne
    if (o.who !== -1 && Math.abs(o.v) < 0.5 && Math.abs(o.latV) < 0.3 && now >= side - margin + SQUEEZE) {
      v = Math.min(v, Math.sqrt(9 + 2 * brake * 0.6 * Math.max(0, gap - 4)));
      continue;
    }
    if (o.v < -1) {
      // protijedoucí: dál než pár sekund se ještě stihne vrátit
      if (gap / Math.max(1, closing) < 5.5 - 2.5 * r.traits.nerve) v = Math.min(v, Math.sqrt(2 * brake * 0.5 * Math.max(0, gap - 4)));
      continue;
    }
    const keep = 2 + Math.max(0, o.v) * (0.7 - 0.45 * r.traits.nerve);
    // opatrný počítá s tím, že auto před ním zabrzdí až do zastavení, riskující s tím, že pojede dál
    const ahead = Math.max(0, o.v), room = 2 * brake * 0.7 * Math.max(0, gap - keep);
    const safe = Math.sqrt(ahead * ahead + room), bold = ahead + Math.sqrt(room);
    v = Math.min(v, safe + (bold - safe) * r.traits.nerve * 0.6);
  }
  return v;
}

/** v boku stojí nebo jede auto, do kterého by přejetí z r.lat na lat narazilo */
function sideBlocked(r: Rival, lat: number, obs: readonly Obstacle[]): boolean {
  const lo = Math.min(r.lat, lat), hi = Math.max(r.lat, lat);
  for (const o of obs) {
    if (Math.abs(o.along) > r.spec.length / 2 + o.half + 1.5) continue;
    const side = r.spec.width / 2 + o.halfW + SIDE;
    if (o.lat > lo - side && o.lat < hi + side && Math.abs(o.lat - lat) < Math.abs(o.lat - r.lat)) return true;
  }
  return false;
}

/** Jeden krok soupeře. Polohu ve světě dá RaceTrack.at(r.s, r.lat). */
export function driveRival(r: Rival, tr: RaceTrack, o: DriveInput): DriveEvent {
  const { dt, obstacles: obs } = o;
  const mu = roadFriction(tr.surfaceAt(r.s), o.surface.wet, o.surface.snow);
  const brake = brakingDecelerationMps2(r.spec, 0, mu);
  const v0 = r.v;
  if (r.state !== 'racing') {
    r.v = Math.max(0, r.v - brake * (r.state === 'finished' ? 0.8 : 1) * dt);
    r.latV = 0;
    r.s += r.v * dt;
    r.accel = dt > 0 ? (r.v - v0) / dt : 0;
    r.wait -= dt;
    if (r.state === 'stunned' && r.wait <= 0) r.state = 'racing';
    return null;
  }
  // stojí těsně u překážky: kousek couvne, aby ji mohl objet
  r.idle = Math.abs(r.v) < 0.4 ? r.idle + dt : 0;
  if (r.idle > STUCK && r.back <= 0) { r.idle = 0; r.back = 1.2 + o.rnd(); }
  if (r.back > 0) {
    r.back -= dt;
    const own = r.spec.length / 2;
    const free = !obs.some((q) => q.along < 0 && -q.along - own - q.half < 1 && Math.abs(q.lat - r.lat) < r.spec.width / 2 + q.halfW);
    r.v = free && r.back > 0 && r.s > own ? Math.max(-2.2, Math.min(0, r.v) - 2 * dt) : 0;
    r.latV = 0;
    r.s += r.v * dt;
    r.accel = (r.v - v0) / dt;
    if (!free) r.back = 0;
    return null;
  }
  const i = tr.index(r.s);
  if (r.s >= r.nextRoll) {
    r.nextRoll += 100;
    if (o.rnd() < r.traits.errors / 10) { r.over = 1.1 + 0.25 * o.rnd(); r.overTo = r.s + 90; }
  }
  if (r.s > r.overTo) r.over = 1;
  // příčná poloha: kandidáti od vlastního kraje k protisměru
  const right = tr.right[i], left = tr.left[i], far = tr.far[i];
  const oncoming = r.traits.nerve > 0.35 && far < left - 1.5 && Math.abs(tr.bend[tr.index(r.s + r.v * 2)]) < 0.01;
  const want = r.profile[i] * r.over, home = Math.min(right, Math.max(left, left + (right - left) * 0.55));
  let lat = Math.max(far, Math.min(right, r.lat)), best = -Infinity, vMax = 0;
  const consider = (c: number) => {
    const away = c < left - 0.1;
    if (sideBlocked(r, c, obs)) return;
    const free = Math.min(want, freeSpeed(r, c, obs, brake));
    const score = free - 0.35 * Math.abs(c - r.lat) - 0.12 * Math.abs(c - home) - (away ? 1 + 5 * (1 - r.traits.nerve) : 0);
    if (score > best) { best = score; lat = c; vMax = free; }
  };
  consider(lat);
  for (let k = 0; k <= 4; k++) consider(left + ((right - left) * k) / 4);
  if (oncoming) for (let k = 1; k <= 3; k++) consider(left + ((far - left) * k) / 3);
  // dokud auto nepřejede, platí i volno v pruhu, ve kterém ještě je
  if (Math.abs(lat - r.lat) > 0.8) vMax = Math.min(vMax, freeSpeed(r, r.lat, obs, brake * 1.25));
  if (o.redAhead < 60) vMax = Math.min(vMax, 9 + 24 * r.traits.nerve);

  if (r.v > vMax + 0.3) r.v = Math.max(vMax, r.v - brake * Math.min(1, 0.4 + (r.v - vMax) / 1.5) * dt);
  else r.v = Math.min(Math.max(vMax, r.v), r.v + driveAccelerationMps2(r.spec, 0, r.v, TOP_SPEED, mu) * dt);

  // pomalu jde vytočit kola víc než v rychlosti
  const cap = Math.min(3.2, r.v * Math.max(0.22, 0.55 - 0.05 * r.v)), wantV = Math.max(-cap, Math.min(cap, (lat - r.lat) * 1.6));
  r.latV += Math.max(-5 * dt, Math.min(5 * dt, wantV - r.latV));
  r.lat += r.latV * dt;
  r.s += r.v * dt;

  // smyk: co přesahuje přilnavost, odnese auto ven ze zatáčky
  const bend = tr.bend[i], load = r.v * r.v * Math.abs(bend), limit = grip(r.spec, tr, r.s, o.surface);
  let event: DriveEvent = null;
  if (load > limit) {
    // kola nedrží stopu: řízení proti smyku nepomůže, dokud auto nezpomalí
    r.latV += (Math.sign(bend) * Math.min(5, (load - limit) * 1.1) - r.latV) * Math.min(1, 6 * dt);
    r.v = Math.max(0, r.v - mu * 9.81 * 0.45 * dt);
    if (r.lat > right + 1.2 || r.lat < far - 1.2) {
      event = r.v > 12 ? 'crash' : 'hit';
      r.struck = { who: null, speed: r.v, along: 0.5, lat: Math.sign(r.lat) };
    }
  }
  r.lat = Math.max(far - 1.2, Math.min(right + 1.2, r.lat));
  for (const q of obs) {
    if (q.who === -1) continue;
    if (Math.abs(q.along) >= r.spec.length / 2 + q.half || Math.abs(q.lat - r.lat) >= r.spec.width / 2 + q.halfW) continue;
    // počítá se jen rychlost, kterou se auta k sobě blíží ve směru dotyku; stání vedle vraku ani odjíždějící auto není náraz
    const deepS = r.spec.length / 2 + q.half - Math.abs(q.along), deepL = r.spec.width / 2 + q.halfW - Math.abs(q.lat - r.lat);
    const front = deepS < deepL, away = front ? Math.sign(q.along) : Math.sign(q.lat - r.lat) || 1;
    const rel = (front ? r.v - q.v : r.latV - q.latV) * away;
    // do auta před ním narazil soupeř, náraz zezadu patří tomu druhému
    if (front && q.along < 0) continue;
    if (rel > 1.5) r.struck = { who: q.who ?? null, speed: rel, along: front ? 1 : 0, lat: front ? 0 : away };
    if (rel > 9) event = 'crash';
    else if (rel > 1.5 && event !== 'crash') event = 'hit';
    if (!front) { r.latV = 0; r.lat -= away * Math.min(deepL, 2 * dt); continue; }
    if (q.along > 0) r.v = Math.max(0, Math.min(r.v, q.v));
  }
  if (event === 'crash') { r.state = 'crashed'; r.v *= 0.3; }
  else if (event === 'hit') { r.state = 'stunned'; r.wait = 1.5; r.v *= 0.5; }
  r.accel = dt > 0 ? (r.v - v0) / dt : 0;
  return event;
}
