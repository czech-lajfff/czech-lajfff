/**
 * Kde na cestě přechodu leží zebra. Cesta `footway=crossing` vede v OSM buď od obrubníku k obrubníku, nebo až k ose
 * chodníku; jen ve druhém případě zebra po celé její délce přesahuje přes obrubník a zkrátí se na vozovku.
 */
export interface Lane { p: ArrayLike<number>; hw: number }

/** krok, po kterém se přechod prochází (m); krajní bod se pak dohledá půlením na 1 cm */
const STEP = 0.5;
/** kratší kus zebry není přechod, jen dotyk okraje vozovky (m) */
const MIN = 1.5;
/** o kolik smí konec u obrubníku přesahovat kreslenou vozovku, aby se na ni zkrátil (m): zbytek je jen rozdíl šířek a pruhy by ležely na chodníku */
const OVERHANG = 2;

const inside = (list: readonly Lane[], x: number, z: number): boolean => list.some(({ p, hw }) => {
  for (let k = 0; k + 3 < p.length; k += 2) {
    const ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= hw) return true;
  }
  return false;
});

/** obálka vozovky i s její šířkou [x0, x1, z0, z1]; stejné vozovky se ptá každá pěší cesta dlaždice */
const boxes = new WeakMap<Lane, readonly [number, number, number, number]>();
function laneBox(lane: Lane): readonly [number, number, number, number] {
  let b = boxes.get(lane);
  if (!b) {
    const { p, hw } = lane;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k + 1 < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); z0 = Math.min(z0, p[k + 1]); z1 = Math.max(z1, p[k + 1]); }
    boxes.set(lane, b = [x0 - hw, x1 + hw, z0 - hw, z1 + hw]);
  }
  return b;
}

/** jen úseky vozovek v dosahu čáry */
function nearLanes(p: ArrayLike<number>, roads: readonly Lane[]): Lane[] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let k = 0; k + 1 < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); z0 = Math.min(z0, p[k + 1]); z1 = Math.max(z1, p[k + 1]); }
  const out: Lane[] = [];
  for (const lane of roads) {
    const b = laneBox(lane), { p: q, hw } = lane;
    if (b[1] < x0 || b[0] > x1 || b[3] < z0 || b[2] > z1) continue;
    for (let k = 0; k + 3 < q.length; k += 2) {
      if (Math.max(q[k], q[k + 2]) < x0 - hw || Math.min(q[k], q[k + 2]) > x1 + hw) continue;
      if (Math.max(q[k + 1], q[k + 3]) < z0 - hw || Math.min(q[k + 1], q[k + 3]) > z1 + hw) continue;
      out.push({ p: [q[k], q[k + 1], q[k + 2], q[k + 3]], hw });
    }
  }
  return out;
}

/** leží bod čáry ve staničení `s` ve vozovce? */
function onLanes(p: ArrayLike<number>, lanes: readonly Lane[], s: number): boolean {
  let c = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz);
    if (len > 0 && s <= c + len) return inside(lanes, p[k] + dx * (s - c) / len, p[k + 1] + dz * (s - c) / len);
    c += len;
  }
  return inside(lanes, p[p.length - 2], p[p.length - 1]);
}

/** úsek lomené čáry mezi staničeními `s0` a `s1` */
export function sliceLine(p: ArrayLike<number>, s0: number, s1: number): number[] {
  const out: number[] = [];
  let s = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], len = Math.hypot(dx, dz);
    if (len > 0 && s + len > s0 && s < s1) {
      const a = Math.max(0, (s0 - s) / len), b = Math.min(1, (s1 - s) / len);
      if (!out.length) out.push(p[k] + dx * a, p[k + 1] + dz * a);
      out.push(p[k] + dx * b, p[k + 1] + dz * b);
    }
    s += len;
  }
  return out;
}

/**
 * Zda přechod končí na chodníku, ne u obrubníku: konec leží na cestě pro pěší, která z něj pokračuje aspoň dvěma směry
 * (osa chodníku). Z konce u obrubníku vede dál jediná spojka k chodníku. Ověřeno na obrubnících zanesených v OSM
 * (`kerb=*`): jediné pokračování má v 97 % obrubník na konci, víc pokračování v 78 % obrubník uvnitř cesty.
 */
export function endsOnWalk(x: number, z: number, others: readonly ArrayLike<number>[]): boolean {
  let arms = 0;
  for (const p of others) for (let k = 0; k + 1 < p.length; k += 2) {
    if (Math.abs(p[k] - x) > 0.06 || Math.abs(p[k + 1] - z) > 0.06) continue;
    arms += (k > 0 ? 1 : 0) + (k + 3 < p.length ? 1 : 0);
  }
  return arms >= 2;
}

/**
 * Úsek přechodu se zebrou a odříznuté konce, kde přechod pokračuje jako chodník. `trim` říká, který konec se smí
 * zkrátit na okraj vozovky bez omezení; ostatní konce (u obrubníku) jen o OVERHANG, delší kus tam vede přes trať nebo
 * plochu, která v datech vozovkou není. Bez vozovky v dosahu (přechod přes samotnou trať nebo vozovku v sousední dlaždici) zůstane
 * zebra celá.
 */
export function crossingSpan(p: ArrayLike<number>, roads: readonly Lane[], trim: readonly [boolean, boolean]): { zebra: number[]; walk: number[][] } {
  const whole = { zebra: Array.from(p), walk: [] };
  let total = 0;
  for (let k = 2; k + 1 < p.length; k += 2) total += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  const lanes = nearLanes(p, roads);
  if (!lanes.length || !(total > 0)) return whole;
  const on = (s: number): boolean => onLanes(p, lanes, s);
  const n = Math.ceil(total / STEP), at = (i: number) => total * i / n;
  let first = 0, last = n;
  while (first <= n && !on(at(first))) first++;
  if (first > n) return whole;
  while (!on(at(last))) last--;
  const edge = (from: number, to: number) => { // from ve vozovce, to mimo ni
    while (Math.abs(to - from) > 0.01) { const m = (from + to) / 2; if (on(m)) from = m; else to = m; }
    return from;
  };
  let a = first > 0 ? edge(at(first), at(first - 1)) : 0, b = last < n ? edge(at(last), at(last + 1)) : total;
  if (!trim[0] && a > OVERHANG) a = 0;
  if (!trim[1] && total - b > OVERHANG) b = total;
  if (b - a < MIN) return whole;
  const walk: number[][] = [];
  if (a > 0.05) walk.push(sliceLine(p, 0, a));
  if (total - b > 0.05) walk.push(sliceLine(p, b, total));
  return { zebra: sliceLine(p, a, b), walk };
}

/** Široká pěší zóna může běžet podél ulice. Zkrátíme jen její příčné ústí
 * ve společném uzlu, ve kterém vozovka pokračuje na obě strany. */
export function pedestrianEnds(line: ArrayLike<number>, roads: readonly Lane[], halfWidth: number): ArrayLike<number>[] {
  const lanes = nearLanes(line, roads);
  const reach = (i: number, step: number) => {
    const x = line[i], z = line[i + 1], dx = line[i + step] - x, dz = line[i + step + 1] - z;
    const length = Math.hypot(dx, dz);
    if (!length) return 0;
    let left = false, right = false, trim = 0;
    for (const { p, hw } of lanes) {
      for (const k of [0, 2]) {
        if (p[k] !== x || p[k + 1] !== z) continue;
        const u = p[2 - k] - x, v = p[3 - k] - z, scale = length * Math.hypot(u, v);
        if (!scale) continue;
        const cos = Math.abs(dx * u + dz * v) / scale;
        if (cos > 0.35) return 0; // odchylka od kolmice přes 20°, včetně pokračování ulice
        const sin = (dx * v - dz * u) / scale;
        if (sin < 0) left = true; else right = true;
        // I bližší roh dlažby musí skončit mimo jízdní pruh.
        trim = Math.max(trim, (hw + halfWidth * cos) / Math.abs(sin));
      }
    }
    // Směr platí jen po první vrchol. Za ním už může dlažba vést podél ulice.
    return left && right ? Math.min(trim, length) : 0;
  };
  const start = reach(0, 2), end = reach(line.length - 2, -2);
  if (!start && !end) return [line];
  let length = 0;
  for (let k = 2; k < line.length; k += 2) length += Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]);
  return length - start - end > 0.3 ? [sliceLine(line, start, length - end)] : [];
}

/** části pěší cesty mimo vozovky: napříč ulicí vede vozovka, dlažba chodníku by jí jinak prosvítala. Zbytky kratší než 0,3 m vynechá. */
export function offRoads(p: ArrayLike<number>, roads: readonly Lane[]): number[][] {
  let total = 0;
  for (let k = 2; k + 1 < p.length; k += 2) total += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  const lanes = nearLanes(p, roads);
  if (!lanes.length || !(total > 0)) return [Array.from(p)];
  const out: number[][] = [];
  let start = NaN, before = true, c = 0;
  const cut = (at: number, on: boolean) => {
    if (!on) start = at; else if (at - start > 0.3) out.push(sliceLine(p, start, at));
    before = on;
  };
  // po úsecích: každý zkouší jen vozovky ve svém dosahu
  for (let k = 0; k + 3 < p.length; k += 2) {
    const ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, len = Math.hypot(dx, dz);
    if (!(len > 0)) continue;
    const near = nearLanes([ax, az, p[k + 2], p[k + 3]], lanes), on = (t: number) => near.length > 0 && inside(near, ax + dx * t, az + dz * t);
    const n = near.length ? Math.ceil(len / STEP) : 1;
    let last = 0, state = on(0);
    if (state !== before) cut(c, state);
    for (let i = 1; i <= n; i++) {
      const t = i / n, now = on(t);
      if (now !== state) {
        let from = last, to = t;
        while ((to - from) * len > 0.01) { const m = (from + to) / 2; if (on(m) === state) from = m; else to = m; }
        cut(c + from * len, now);
        state = now;
      }
      last = t;
    }
    c += len;
  }
  if (!before) cut(total, true);
  return out;
}

/** nejužší okraj chodníku vedle vozovky, který se ještě nakreslí, a nejkratší jeho úsek (m) */
const EDGE_MIN = 0.4, EDGE_RUN = 3;
/** průřez okraje: vnitřní a vnější bod a jejich odstup od osy cesty */
export interface EdgeCut { ax: number; az: number; bx: number; bz: number; u: number; s: number }

/**
 * Okraje pěší cesty, jejíž osa leží ve vozovce, ale kus šířky je mimo ni (chodník podél ulice, kterou data kreslí širší):
 * offRoads takový úsek vynechá celý, tady zůstane jeho část od kraje vozovky ven. Průřezy jdou po 2 m a v lomech cesty.
 */
export function besideRoads(p: ArrayLike<number>, roads: readonly Lane[], hw: number): { side: 1 | -1; cuts: EdgeCut[] }[] {
  const lanes = nearLanes(p, roads), out: { side: 1 | -1; cuts: EdgeCut[] }[] = [];
  if (!lanes.length) return out;
  for (const side of [1, -1] as const) {
    let run: EdgeCut[] = [], c = 0;
    const end = () => { if (run.length > 1 && run[run.length - 1].s - run[0].s >= EDGE_RUN) out.push({ side, cuts: run }); run = []; };
    for (let k = 0; k + 3 < p.length; k += 2) {
      const ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, len = Math.hypot(dx, dz);
      if (!(len > 0)) continue;
      const near = nearLanes([ax, az, p[k + 2], p[k + 3]], lanes), nx = -dz / len * side, nz = dx / len * side, n = Math.max(1, Math.ceil(len / 2));
      for (let i = 0; i <= n; i++) {
        const x = ax + dx * i / n, z = az + dz * i / n;
        let u = hw;
        if (near.length && inside(near, x, z)) while (u > 0 && !inside(near, x + nx * u, z + nz * u)) u -= 0.1;
        if (hw - u < EDGE_MIN) { end(); continue; }
        run.push({ ax: x + nx * u, az: z + nz * u, bx: x + nx * hw, bz: z + nz * hw, u, s: c + len * i / n });
      }
      c += len;
    }
    end();
  }
  return out;
}

export interface Rect { minX: number; minZ: number; maxX: number; maxZ: number }

/** části lomené čáry uvnitř obdélníku (dlaždice); `s` = staničení začátku části na celé čáře */
export function clipLine(p: ArrayLike<number>, r: Rect): { p: number[]; s: number }[] {
  const out: { p: number[]; s: number }[] = [];
  let cur: number[] = [], from = 0, s = 0;
  const flush = () => { if (cur.length) out.push({ p: cur, s: from }); cur = []; };
  for (let k = 0; k + 3 < p.length; k += 2) {
    const x = p[k], z = p[k + 1], dx = p[k + 2] - x, dz = p[k + 3] - z, s0 = s;
    s += Math.hypot(dx, dz);
    let t0 = 0, t1 = 1;
    for (const [d, room] of [[-dx, x - r.minX], [dx, r.maxX - x], [-dz, z - r.minZ], [dz, r.maxZ - z]]) {
      if (d === 0) { if (room < 0) t1 = -1; } else if (d < 0) t0 = Math.max(t0, room / d); else t1 = Math.min(t1, room / d);
    }
    if (t1 - t0 <= 1e-9) { flush(); continue; }
    if (!cur.length || t0 > 0) { flush(); cur = [x + dx * t0, z + dz * t0]; from = s0 + (s - s0) * t0; }
    cur.push(x + dx * t1, z + dz * t1);
    if (t1 < 1) flush();
  }
  flush();
  return out;
}

/** Přechod podle silničního grafu: které konce se smějí zkrátit, a u přechodu přes hranici dlaždice i celá čára a vozovky za ní. */
export interface CrossingWay { trim: [boolean, boolean]; whole?: { p: number[]; roads: Lane[] } }
