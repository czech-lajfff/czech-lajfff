/** Od této délky karoserie (m) jde o dlouhý vůz; osobní auta a dodávky zůstávají pod ní. */
export const LONG_BODY = 6;
/** Volno za zádí dlouhého vozu, aby se kamera vešla za vůz a viděla silnici (m). */
export const REAR_CLEAR = 14;

/** Kamera dlouhého vozu: odstup aspoň půl délky a 8 m. Výška zůstane běžný pohled za vozem. */
export function chaseCamera(length: number, _roof: number, dist: number, height: number): [number, number] {
  if (length < LONG_BODY) return [dist, height];
  return [Math.max(dist, length / 2 + 8), height];
}

/** Za zádí není 14 m volna: zeď, dům nebo jiná překážka. Dráha se bere od zádi souvisle, ne po metrových bodech. */
export function rearBlocked(x: number, z: number, heading: number, length: number, hit: (x: number, z: number) => boolean): boolean {
  const sx = Math.sin(heading), sz = Math.cos(heading), back = length / 2, end = back + REAR_CLEAR;
  // resolve tenké zdi má poloměr 0,3 m; krok 0,2 m ji na úseku od zádi nemine
  for (let s = back; s < end; s += 0.2) if (hit(x - sx * s, z - sz * s)) return true;
  return hit(x - sx * end, z - sz * end);
}

/** Rychlost, do které ještě jde o nástup a rozjezd (m/s). Nad ní se pohled sám nezapne. */
export const PULL_AWAY = 2.5;
/** Jak dlouho musí být za zádí volno, než se nouzový pohled vrátí za vůz (s). */
export const FREE_HOLD = 1.5;

/** Po překročení rychlosti rozjezdu už nejde o první nástup, i když se kabina ještě nezapnula. */
export function chaseEyesSpent(used: boolean, speed: number): boolean {
  return used || Math.abs(speed) > PULL_AWAY;
}

/** Nouzový pohled řidiče: zapne se jen při nástupu a rozjezdu, nejvýš jednou za jízdu. Po překročení `PULL_AWAY` je `used`. */
export function longChaseAction(o: {
  blocked: boolean; speed: number; auto: boolean; used: boolean; chosen: boolean; driving: boolean; clearFor: number;
}): 'enter' | 'leave' | 'idle' {
  if (!o.driving || o.chosen) return o.auto ? 'leave' : 'idle';
  if (o.auto) return !o.blocked && o.clearFor >= FREE_HOLD ? 'leave' : 'idle';
  const pull = Math.abs(o.speed) <= PULL_AWAY;
  if (o.used || !pull || !o.blocked) return 'idle';
  return 'enter';
}
