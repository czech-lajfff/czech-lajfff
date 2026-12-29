import type { Vector3, Vector4 } from 'three';

/** Strom nebo lampa, která může zakrýt postavu: svislý kmen a koruna kolem něj. Rozměry v metrech, y = pata. */
export interface Obstacle {
  x: number; y: number; z: number;
  trunk: number; height: number;
  crown?: { base: number; radius: number; cone: number };
}
type Point = Readonly<Vector3>;

/** za jak dlouho předmět zmizí nebo se vrátí (s) */
export const FADE_TIME = 0.2;
/** kolik předmětů může být schovaných najednou (velikost pole v shaderu) */
export const MAX_GONE = 16;
/** rezerva (m), o kterou musí schovaný předmět výhled minout, než se vrátí; jinak by na hraně blikal */
const PAD = 0.35;
/** volno kolem kmene u kamery a u postavy (m) */
const CLEAR_EYE = 0.7, CLEAR_BODY = 0.25;
/** výška, na kterou se kamera dívá, a část dráhy, za kterou předmět stojí vedle postavy a zůstane */
const CHEST = 1.2, END = 0.88, STEP = 0.2;

/** poloměr koruny ve výšce `t` (0 spodek, 1 vrchol); tvar jako v shaderu stromů (world/trees.ts) */
function crownRadius(c: NonNullable<Obstacle['crown']>, t: number): number {
  const taper = 1 + ((1 - t) * 1.5 + 0.08 - 1) * Math.max(c.cone, 0), top = 1 + Math.min(c.cone, 0) * (1 - 2 * t);
  return c.radius * Math.min(1, taper * top) * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2));
}

/** Stojí kmen nebo koruna u kamery či mezi ní a postavou? */
export function obstacleCovers(o: Obstacle, eye: Point, feet: Point, pad = 0): boolean {
  const dx = feet.x - eye.x, dy = feet.y + CHEST - eye.y, dz = feet.z - eye.z, n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy + dz * dz) * END / STEP));
  for (let i = 0; i <= n; i++) {
    const t = i / n * END, h = eye.y + dy * t - o.y, d = Math.sqrt((eye.x + dx * t - o.x) ** 2 + (eye.z + dz * t - o.z) ** 2);
    if (h < -pad || h > o.height + pad) continue;
    if (d < o.trunk + CLEAR_EYE + (CLEAR_BODY - CLEAR_EYE) * t + pad) return true;
    const c = o.crown;
    if (!c || h < c.base - pad) continue;
    if (d < crownRadius(c, Math.min(1, Math.max(0, (h - c.base) / (o.height - c.base)))) + pad) return true;
  }
  return false;
}

/** Předměty, které mizí nebo se vracejí. Poznají se podle polohy: seznamy instancí se za chůze přestavují. */
export class WholeFades {
  private readonly gone = new Map<string, { o: Obstacle; v: number }>();

  /** Volat jednou za snímek; `feet` null = nic neschovávat. Do `slots` zapíše (x, z, podíl zmizení), vrací jejich počet. */
  update(near: Iterable<Obstacle>, eye: Point, feet: Point | null, dt: number, slots: Vector4[]): number {
    if (feet) for (const o of near) {
      const key = `${o.x},${o.z}`;
      if (this.gone.size < MAX_GONE && !this.gone.has(key) && obstacleCovers(o, eye, feet)) this.gone.set(key, { o, v: 0 });
    }
    let n = 0;
    for (const [key, g] of this.gone) {
      const step = dt / FADE_TIME;
      g.v = feet && obstacleCovers(g.o, eye, feet, PAD) ? Math.min(1, g.v + step) : g.v - step;
      if (g.v <= 0) this.gone.delete(key); else slots[n++].set(g.o.x, g.o.z, g.v, 0);
    }
    return n;
  }
}
