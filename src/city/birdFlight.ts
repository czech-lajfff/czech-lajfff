// Let ptáka mezi dvěma místy na zemi tak, aby neprolétl lidmi (bez three.js).
export interface Point { x: number; y: number; z: number }
/**
 * Běžný let je oblouk o převýšení `h`. Strmý let (`steep` > 0) má tři části: vystoupá na výšku `top`,
 * přeletí a klesne; `steep` 1 = vodorovně letí až nahoře.
 */
export interface Flight {
  a: Point; c: Point; h: number; steep: number; /** vybočení doleva (m) */ bend: number;
  /** doba letu (s) */ time: number; top: number;
  /** podíl doby na stoupání a klesání */ up: number; down: number;
  /** podíl doby bez vodorovného pohybu na začátku a na konci */ wait: number; settle: number;
  /** let navazuje ve vzduchu: vodorovně se nerozjíždí z klidu */ aloft: boolean;
}

/** člověk jako válec (m) a rezerva na tělo a křídla ptáka */
export const BODY_R = 0.45, BODY_H = 1.9;
/** nejvyšší svislá a vodorovná rychlost strmého letu (m/s) */
export const CLIMB = 5, CRUISE = 8;
const WINGS = 0.2, STEPS = 48;
/** po dosednutí pták popochází do 35 cm */
const LANDING = BODY_R + 0.35;

const smooth = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** `h` převýšení nad zemí, `time` doba běžného letu; ve vzduchu (`aloft`) se výška nepřičítá znovu. */
export function makeFlight(a: Point, c: Point, h: number, time: number, steep = 0, bend = 0, aloft = false): Flight {
  const top = aloft ? Math.max(a.y + 0.1, c.y + h) : Math.max(a.y, c.y) + h;
  const f: Flight = { a, c, h: aloft ? Math.max(0.1, h - Math.max(0, a.y - c.y)) : h, steep, bend, time, top, up: 0, down: 0, wait: 0, settle: 0, aloft };
  if (!steep) return f;
  // nejvyšší rychlost plynulého rozjezdu a dojezdu je 1,5násobek průměrné, z letu ve vzduchu dvojnásobek
  const up = (1.5 * (top - a.y)) / CLIMB, down = (1.5 * (top - c.y)) / CLIMB;
  const across = Math.max(0.8, ((aloft ? 2 : 1.5) * Math.hypot(c.x - a.x, c.z - a.z, Math.PI * bend)) / CRUISE);
  f.time = Math.max(time, up + down, steep * (up + down) + across);
  f.up = up / f.time; f.down = down / f.time;
  f.wait = steep * f.up; f.settle = steep * f.down;
  return f;
}

/** Podíl vodorovné cesty. */
function along(f: Flight, u: number): number {
  if (!f.steep) return u;
  const v = Math.min(1, Math.max(0, (u - f.wait) / (1 - f.wait - f.settle)));
  return f.aloft ? v * (2 - v) : smooth(v);
}

export function flightPoint(f: Flight, u: number, out: Point): Point {
  const { a, c } = f, w = along(f, u), dx = c.x - a.x, dz = c.z - a.z;
  let x = a.x + dx * w, z = a.z + dz * w;
  if (f.bend) {
    const l = Math.hypot(dx, dz) || 1, side = f.bend * Math.sin(Math.PI * w);
    x += (dz / l) * side; z -= (dx / l) * side;
  }
  out.y = !f.steep ? a.y + (c.y - a.y) * u + f.h * 4 * u * (1 - u)
    : u < f.up ? a.y + (f.top - a.y) * smooth(u / f.up)
      : u > 1 - f.down ? c.y + (f.top - c.y) * smooth((1 - u) / f.down) : f.top;
  out.x = x; out.z = z;
  return out;
}

/** Směr letu (0 = +z). */
export function flightHeading(f: Flight, u: number): number {
  const dx = f.c.x - f.a.x, dz = f.c.z - f.a.z, l = Math.hypot(dx, dz) || 1, side = f.bend * Math.PI * Math.cos(Math.PI * along(f, u));
  return Math.atan2(dx + (dz / l) * side, dz - (dx / l) * side);
}

const P: Point = { x: 0, y: 0, z: 0 };
const path = new Float32Array((STEPS + 1) * 3);
/**
 * Nejmenší rezerva letu od `from` vůči lidem (m); záporná = prolétl by tělem nebo dosedl těsně u něj.
 * Jakmile rezerva klesne na `worst`, další lidé se už nezkoumají.
 */
export function flightClearance(f: Flight, people: readonly Point[], from = 0, worst = -Infinity): number {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, best = Infinity;
  for (let i = 0, k = 0; i <= STEPS; i++) {
    const { x, y, z } = flightPoint(f, from + ((1 - from) * i) / STEPS, P);
    path[k++] = x; path[k++] = y; path[k++] = z;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  for (const p of people) {
    // kdo je mimo obdélník letu, má rezervu vždy
    if (p.x < x0 - LANDING || p.x > x1 + LANDING || p.z < z0 - LANDING || p.z > z1 + LANDING) continue;
    // kdo stojí hned u ptáka, od toho se smí jen vzdalovat
    const need = Math.min(BODY_R + WINGS, Math.hypot(p.x - path[0], p.z - path[2]) - 0.01);
    let near = Infinity;
    for (let k = 0; k < STEPS * 3; k += 3) {
      const y = path[k + 1];
      if (y > p.y + BODY_H + WINGS || y < p.y - 0.5) continue;
      const dx = p.x - path[k], dz = p.z - path[k + 2], d = dx * dx + dz * dz;
      if (d < near) near = d;
    }
    best = Math.min(best, Math.sqrt(near) - need);
    const e = STEPS * 3;
    if (Math.abs(path[e + 1] - p.y) < BODY_H) best = Math.min(best, Math.hypot(p.x - path[e], p.z - path[e + 2]) - LANDING);
    if (best <= worst) break;
  }
  return best;
}

/** strmost, převýšení navíc a vybočení, od běžného letu po kolmý vzlet */
const TRIES: readonly (readonly [number, number, number])[] = [
  [0, 0, 0], [0.4, 0.3, 0], [0.4, 0.3, 1.5], [0.4, 0.3, -1.5], [0.75, 0.5, 0], [0.75, 0.5, 2.5], [0.75, 0.5, -2.5], [1, 0.6, 0], [1, 0.6, 1.5], [1, 0.6, -1.5],
];

/** První volný let na některé z míst (v pořadí `pads`); když volný není, ten s největší rezervou. */
export function planFlight(a: Point, pads: readonly Point[], h: number, time: number, people: readonly Point[], aloft = false, blocked?: (x: number, z: number, y: number) => boolean): Flight {
  let best: Flight | null = null, bc = -Infinity;
  for (const [steep, more, bend] of TRIES) for (const c of pads) {
    const f = makeFlight(a, c, h + more, time, steep, bend, aloft);
    if (!people.length) return f;
    if (bend && blocked && [0.3, 0.5, 0.7].some((u) => { flightPoint(f, u, P); return blocked(P.x, P.z, P.y); })) continue;
    const free = flightClearance(f, people, 0, Math.min(bc, 0));
    if (free >= 0) return f;
    if (free > bc) { bc = free; best = f; }
  }
  return best!;
}
