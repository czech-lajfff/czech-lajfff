import type { CameraPoint } from './cameraObstruction';

/** Krátké záběry: nástup do MHD, příjezd a splněný úkol. Čistá logika bez three.js. */
export type ShotKind = 'board' | 'arrive' | 'done';
export interface ShotSubject {
  x: number; y: number; z: number;
  heading: number;
  /** půlka délky vozu; u postavy 0 */
  half: number;
  /** nástup: místo u dveří na zemi a směr od vozu ven (jednotkový) */
  door?: { x: number; y: number; z: number; outX: number; outZ: number };
  /** kam se má kamera dívat za postavou (místo, kterého se splněný krok týká) */
  toward?: { x: number; z: number };
}
/** Místo, které může být za postavou; `own` je přímo cíl splněného kroku. */
export interface ShotPlace { x: number; z: number; own?: boolean }
export interface ShotView {
  from: CameraPoint; to: CameraPoint; look: CameraPoint;
  /** body, které má být vidět (postava na cestě ke dveřím); vybere se postavení, odkud jich je zakryto nejméně */
  see?: readonly CameraPoint[];
}

export const SHOT_TIME: Readonly<Record<ShotKind, number>> = { board: 1.9, arrive: 1.5, done: 1.7 };
/** Stejný záběr se nevrátí dřív než za tolik sekund, aby při častém přestupování neobtěžoval. */
export const SHOT_REST: Readonly<Record<ShotKind, number>> = { board: 180, arrive: 180, done: 20 };
/** po tak dlouhou dobu se nepočítá stisk, který záběr sám vyvolal (E u dveří) */
export const SKIP_GRACE = 0.2;

/** Možná postavení kamery od nejlepšího; `side` +1 je vpravo ve směru předmětu, kde bývá zastávka. */
export function shotViews(kind: ShotKind, s: ShotSubject): ShotView[] {
  const f = { x: Math.sin(s.heading), z: Math.cos(s.heading) }, r = { x: -f.z, z: f.x };
  const at = (ahead: number, side: number, up: number): CameraPoint => ({ x: s.x + f.x * ahead + r.x * side, y: s.y + up, z: s.z + f.z * ahead + r.z * side });
  const views: ShotView[] = [];
  let see: CameraPoint[] | undefined;
  if (kind === 'board' && s.door) {
    // zblízka podél vozu, aby byla vidět postava u dveří i vůz za ní
    const { x, y, z, outX, outZ } = s.door, by = (ahead: number, out: number, up: number): CameraPoint => ({ x: x + f.x * ahead + outX * out, y: y + up, z: z + f.z * ahead + outZ * out });
    see = [by(0, 0.2, 0.7), by(0, 0.2, 1.5), by(0, 1.3, 0.7), by(0, 1.3, 1.5)];
    for (const [ahead, out] of [[4.8, 3.2], [4.8, 1.8], [3.4, 1.7]]) for (const front of [1, -1]) views.push({ from: by(front * ahead, out, 1.55), to: by(front * (ahead - 0.6), out - 0.3, 1.6), look: by(0, 0.3, 1.2), see });
  }
  if (kind === 'done' && s.toward) {
    const dx = s.toward.x - s.x, dz = s.toward.z - s.z, d = Math.hypot(dx, dz);
    if (d > 1) {
      const u = { x: dx / d, z: dz / d }, off = (back: number, side: number, up: number): CameraPoint => ({ x: s.x - u.x * back - u.z * side, y: s.y + up, z: s.z - u.z * back + u.x * side });
      for (const side of [1.1, -1.1]) views.push({ from: off(3.6, side, 1.3), to: off(3, side * 1.2, 1.45), look: off(0, side * 0.3, 1.75) });
    }
  }
  for (const [front, side] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    if (kind === 'board') views.push({ from: at(front * (s.half + 6.5), side * 5.2, 1.7), to: at(front * (s.half + 5.6), side * 4.8, 1.75), look: at(front * s.half * 0.55, 0, 1.7), see });
    else if (kind === 'arrive') views.push({ from: at(front * 4.6, side * 2.4, 1.35), to: at(front * 4, side * 2, 1.45), look: at(0, 0, 1.45) });
    else views.push({ from: at(front * 3.4, side * 1.6, 1.25), to: at(front * 2.7, side * 2, 1.45), look: at(0, 0, 1.4) });
  }
  return views;
}

/** nejdál, kde je místo za postavou ještě poznat, a nejblíž, kde se vejde do záběru; cíl kroku smí být blíž */
export const PLACE_FAR = 220, PLACE_NEAR = 12, OWN_NEAR = 4;
/** Místo za postavu: nejdřív to, kterého se krok týká, jinak nejbližší nezakryté. */
export function shotPlace(at: { x: number; z: number }, places: readonly ShotPlace[], visible: (p: ShotPlace) => boolean): ShotPlace | null {
  const d = (p: ShotPlace) => Math.hypot(p.x - at.x, p.z - at.z);
  return places.filter(p => d(p) >= (p.own ? OWN_NEAR : PLACE_NEAR) && d(p) <= PLACE_FAR).sort((a, b) => Number(!!b.own) - Number(!!a.own) || d(a) - d(b)).find(visible) ?? null;
}

/** Nástup: postava dojde od `from` ke dveřím a za `BOARD_WALK` s zmizí ve voze. */
export const BOARD_WALK = 0.9, BOARD_STEP = 1.5;
export function boardingStep(door: NonNullable<ShotSubject['door']>, time: number): { x: number; z: number } | null {
  if (time >= BOARD_WALK) return null;
  const out = BOARD_STEP * (1 - Math.max(0, time) / BOARD_WALK) - 0.1;
  return { x: door.x + door.outX * out, z: door.z + door.outZ * out };
}

/** Poloha v čase: pomalý nájezd, který na konci nezastaví prudce. */
export function shotPoint(view: ShotView, time: number, total: number): CameraPoint {
  const t = Math.max(0, Math.min(1, time / total)), k = t * (2 - t);
  const mix = (a: number, b: number) => a + (b - a) * k;
  return { x: mix(view.from.x, view.to.x), y: mix(view.from.y, view.to.y), z: mix(view.from.z, view.to.z) };
}

/** Postavení, odkud je zakryto nejméně bodů `see`; při shodě platí pořadí. Když je i tam zakrytá víc než polovina, žádné. */
export function clearestView(views: readonly ShotView[], hidden: (from: CameraPoint, point: CameraPoint) => boolean): ShotView | null {
  let best: ShotView | null = null, least = 0.5;
  for (const v of views) {
    if (!v.see) return best ?? v;
    const share = v.see.reduce((sum, p) => sum + Number(hidden(v.from, p)) + Number(hidden(v.to, p)), 0) / (2 * v.see.length);
    if (!share) return v;
    if (share < least || (!best && share <= least)) { least = share; best = v; }
  }
  return best;
}
