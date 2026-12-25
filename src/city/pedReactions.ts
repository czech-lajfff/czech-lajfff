/** Pozornost chodce na chodníku. Na přechodu má přednost dopravní logika. */
type Point = { x: number; y: number; z: number };
export interface Attention {
  greeting?: boolean;
  greetUntil?: number;
  nearPlayer?: boolean;
  lookUntil?: number;
  lastSiren?: Point;
}

export function personalSpace(vehicle: boolean, bike: boolean): number {
  return vehicle ? (bike ? 2.8 : 5) : 1.8;
}

/** Hodiny v sekundách; pozdrav jen na začátku setkání, ohlédnutí jednou za konkrétním vozem. */
export function attention(p: Point & Attention, player: Point, foot: boolean, siren: Point | null, now: number): Point | null {
  const d2 = (p.x - player.x) ** 2 + (p.z - player.z) ** 2;
  if (!foot || d2 > 16 || Math.abs(p.y - player.y) > 2) p.nearPlayer = false;
  else if (d2 < 2.3 ** 2 && !p.nearPlayer) {
    p.nearPlayer = true;
    p.greetUntil = now + 0.8;
  }
  p.greeting = foot && !!p.nearPlayer && now < (p.greetUntil ?? 0);
  if (p.greeting) return player;
  if (siren && Math.abs(p.y - siren.y) < 4 && (p.x - siren.x) ** 2 + (p.z - siren.z) ** 2 < 35 ** 2) {
    if (p.lastSiren !== siren) { p.lastSiren = siren; p.lookUntil = now + 1.4; }
    if (now < (p.lookUntil ?? 0)) return siren;
  } else p.lastSiren = undefined;
  return null;
}

/** Předstih úhybu od kola: nejbližší bod během příští půlsekundy, nikoli odhad po teleportu. */
export function passingDistance(dx: number, dz: number, vx: number, vz: number): number {
  const v2 = vx * vx + vz * vz;
  if (v2 < 1 || v2 > 25 ** 2) return Math.hypot(dx, dz);
  const t = Math.max(0, Math.min(0.5, (dx * vx + dz * vz) / v2));
  return Math.hypot(dx - t * vx, dz - t * vz);
}
