// Zdi propustí v jezech (vorové propusti Staroměstského a Šítkovského jezu, jez Troja). V OSM jsou to úzké díry ve vodní
// ploše. Výšková mřížka po deseti metrech je neumí nakreslit, místo zdi z ní trčely hromady a klíny s dlažbou země.
// Čistá logika bez three.js; kreslí a kolize přidává RiverLocks.
import { pointInRing } from '../core/util';
import type { AreaRec, TerrainData } from '../data/types';
import type { LockSite } from './lockSites';
import type { RiverMask } from './river';

/**
 * Díl propusti. Vorová propust má na každé straně hlavu z kvádrů u jezu, nižší zeď po proudu a proti proudu svodidlo z klád
 * (podle fotografií Šítkovského a Staroměstského jezu na Wikimedia Commons). Výšky nad vodou jsou odhad z fotografií.
 */
export interface WeirWall {
  kind: 'stone' | 'logs';
  /** odstín kamene: bez údaje kvádry hlavy, jinak chladnější zdivo po proudu nebo beton jezu v Troji */
  tone?: 'rubble' | 'concrete';
  /** obrys po nejvýš čtyřech metrech, x a z střídavě, vždy stejným směrem */
  p: number[];
  /** výška koruny a hladina u zdi v každém bodě obrysu */
  top: number[]; water: number[];
  base: number;
  /** osa zdi po proudu: počátek a směr */
  axis: [x: number, z: number, tx: number, tz: number];
}

const DEPTH = 3, MAX_WIDTH = 3.6, MAX_LENGTH = 80, MAX_DIVIDER = 4.2, MIN_DIVIDER = 20, MAX_PIER = 7, MIN_PIER = 40;
/** koruna nad vodou (odhad z fotografií): hlava nad horní, zeď za jezem a její snížený konec nad dolní */
const HEAD = 1.15, WALL = 1.55, TAIL = 0.95;

/** nejbližší bod lomené čáry a směr jejího úseku */
function nearest(p: ArrayLike<number>, x: number, z: number, closed = false, reach = Infinity): { d: number; x: number; z: number; tx: number; tz: number } {
  let best = { d: Infinity, x, z, tx: 1, tz: 0 };
  const n = p.length;
  for (let i = 0; i < (closed ? n : n - 2); i += 2) {
    const ax = p[i], az = p[i + 1], dx = p[(i + 2) % n] - ax, dz = p[(i + 3) % n] - az, l2 = dx * dx + dz * dz;
    if (!l2 || Math.min(ax, ax + dx) - x > reach || x - Math.max(ax, ax + dx) > reach || Math.min(az, az + dz) - z > reach || z - Math.max(az, az + dz) > reach) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(x - qx, z - qz);
    if (d < best.d) { const l = Math.sqrt(l2); best = { d, x: qx, z: qz, tx: dx / l, tz: dz / l }; }
  }
  return best;
}

/** nejdelší spojnice bodů obrysu */
function longest(h: ArrayLike<number>): [x: number, z: number, tx: number, tz: number, length: number] {
  let best: [number, number, number, number, number] = [0, 0, 1, 0, 0];
  for (let i = 0; i < h.length; i += 2) for (let j = 0; j < i; j += 2) {
    const dx = h[j] - h[i], dz = h[j + 1] - h[i + 1], l = Math.hypot(dx, dz);
    if (l > best[4]) best = [h[i], h[i + 1], dx / l, dz / l, l];
  }
  return best;
}

/** část obrysu mezi dvěma příčnými řezy (m podél osy), hrany po nejvýš `step` metrech */
function slice(h: ArrayLike<number>, along: (x: number, z: number) => number, from: number, to: number, step = 4): number[] {
  let p = Array.from(h);
  for (const [at, sign] of [[from, 1], [to, -1]]) {
    const q: number[] = [], n = p.length;
    for (let i = 0; i < n; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[(i + 2) % n], bz = p[(i + 3) % n], a = (along(ax, az) - at) * sign, b = (along(bx, bz) - at) * sign;
      if (a >= 0) q.push(ax, az);
      if (a >= 0 !== b >= 0) { const t = a / (a - b); q.push(ax + (bx - ax) * t, az + (bz - az) * t); }
    }
    p = q;
  }
  const out: number[] = [], n = p.length;
  for (let i = 0; i < n; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[(i + 2) % n], bz = p[(i + 3) % n], l = Math.hypot(bx - ax, bz - az), k = Math.ceil(l / step);
    if (l > 0.02) for (let j = 0; j < k; j++) out.push(ax + ((bx - ax) * j) / k, az + ((bz - az) * j) / k);
  }
  return out;
}

/** Plocha, délka a obrys díry vždy stejným směrem, aby stěny koukaly ven. */
function measure(hole: ArrayLike<number>): { h: number[]; area: number; half: number } {
  let area = 0, round = 0;
  const n = hole.length, h: number[] = [];
  for (let i = 0; i < n; i += 2) {
    const ax = hole[i], az = hole[i + 1], bx = hole[(i + 2) % n], bz = hole[(i + 3) % n];
    area += (ax * bz - bx * az) / 2; round += Math.hypot(bx - ax, bz - az);
  }
  if (area < 0) for (let i = n - 2; i >= 0; i -= 2) h.push(hole[i], hole[i + 1]); else h.push(...Array.from(hole));
  return { h, area: Math.abs(area), half: round / 2 };
}

/** `used` dostane díry, ze kterých zdi propustí vznikly */
export function weirWalls(water: readonly AreaRec[], river: RiverMask, used = new Set<ArrayLike<number>>()): WeirWall[] {
  const weirs = river.cuts.filter((c) => c.kind === 'weir'), out: WeirWall[] = [];
  if (!weirs.length) return out;
  for (const hole of water.flatMap((a) => a.holes ?? [])) {
    const { h, area, half } = measure(hole), n = h.length;
    if (half > MAX_LENGTH || area / half > MAX_WIDTH || half < 20) continue;
    // zeď stojí v jezu: řez jí prochází, nebo na ni navazuje
    let hit: ReturnType<typeof nearest> | null = null;
    const fine = slice(h, () => 0, -1, 1);
    for (const c of weirs) for (let i = 0; i < fine.length; i += 2) { const q = nearest(c.p, fine[i], fine[i + 1]); if (q.d < 2.5 && (!hit || q.d < hit.d)) hit = q; }
    if (!hit) continue;
    let fx = -hit.tz, fz = hit.tx;
    const at = (s: number) => { const k = river.poolNear(hit!.x + fx * s, hit!.z + fz * s, 2); return k ? river.levels[k] : NaN; };
    const a = at(12), b = at(-12);
    if (!(Math.abs(a - b) > 0.15)) continue;
    if (a > b) { fx = -fx; fz = -fz; }
    used.add(hole);
    const high = Math.max(a, b), low = Math.min(a, b);
    let [ox, oz, tx, tz, length] = longest(h);
    if (tx * fx + tz * fz < 0) { ox += tx * length; oz += tz * length; tx = -tx; tz = -tz; }
    const along = (x: number, z: number) => (x - ox) * tx + (z - oz) * tz, weir = along(hit.x, hit.z);
    const add = (kind: WeirWall['kind'], from: number, to: number, top: (s: number) => number, level: (s: number) => number, tone?: WeirWall['tone']) => {
      const p = slice(h, along, from, to), s = Array.from({ length: p.length / 2 }, (_, i) => along(p[i * 2], p[i * 2 + 1]));
      if (p.length >= 6) out.push({ kind, tone, p, top: s.map(top), water: s.map(level), base: low - DEPTH, axis: [ox, oz, tx, tz] });
    };
    const level = (s: number) => s < weir ? high : low;
    // hlava propusti je širší než svodidlo i zeď: v obrysu má příčné zuby
    let head = Infinity, end = -Infinity;
    for (let i = 0; i < n; i += 2) {
      const s = along(h[i], h[i + 1]), t = along(h[(i + 2) % n], h[(i + 3) % n]), across = Math.hypot(h[(i + 2) % n] - h[i], h[(i + 3) % n] - h[i + 1]);
      if (Math.min(s, t) < 6 || Math.max(s, t) > length - 6 || Math.abs(s - t) > 1.4 || across < 0.35) continue;
      // celý zub patří hlavě, řez uprostřed šikmého zubu by sousednímu dílu nechal výběžek nulové šířky
      head = Math.min(head, Math.min(s, t) - 0.02); end = Math.max(end, Math.max(s, t) + 0.02);
    }
    if (end - head > 4) {
      add('logs', -1, head, (s) => high + 0.2 + (HEAD - 0.4) * Math.max(0, s / head), () => high);
      add('stone', head, end, () => high + HEAD, () => high);
      // kratší zeď Staroměstského jezu končí nižším stupněm, Šítkovská je rovná
      const rest = length - end, tail = rest < 25 && weir + 2 < length - 3 ? Math.max(end + rest * 0.6, weir + 2) : length + 1;
      add('stone', end, tail, () => low + WALL, level, 'rubble');
      if (tail < length) add('stone', tail, length + 1, () => low + TAIL, level, 'rubble');
    } else {
      // pilíř bez hlavy (Troja): proti proudu drží výš než horní voda, za jezem klesá s vodou
      add('stone', -1, length + 1, (s) => high + 0.5 - (high - low - 0.4) * Math.max(0, (s - weir - 2) / (length - weir - 2)), level, 'concrete');
    }
  }
  out.push(...dividers(water, river, weirs), ...piers(water, river, weirs));
  return out;
}

/**
 * Dělicí zdi mezi řekou a samostatným kanálem u jezu (slalomová dráha v Troji). V OSM jsou to dvě vodní plochy s úzkým pruhem souše,
 * terén mezi nimi drží dno a v hladině by zůstala díra. Zeď vyplní pruh mezi oběma břehy, výškou kopíruje vyšší hladinu.
 */
function dividers(water: readonly AreaRec[], river: RiverMask, weirs: RiverMask['cuts']): WeirWall[] {
  const out: WeirWall[] = [], big = (a: AreaRec) => a.p.length > 400;
  for (const canal of water) {
    if (big(canal)) continue;
    let near = false;
    for (let i = 0; i < canal.p.length && !near; i += 2) near = weirs.some((c) => nearest(c.p, canal.p[i], canal.p[i + 1], false, 30).d < 30);
    if (!near) continue;
    const c = slice(canal.p, () => 0, -1, 1), n = c.length / 2;
    for (const main of water) {
      if (!big(main)) continue;
      const far = Array.from({ length: n }, (_, i) => nearest(main.p, c[i * 2], c[i * 2 + 1], true, MAX_DIVIDER));
      const gap = far.map((q, i) => q.d > 1 && q.d < MAX_DIVIDER && !pointInRing((q.x + c[i * 2]) / 2, (q.z + c[i * 2 + 1]) / 2, main.p));
      const first = gap.findIndex((g, i) => g && !gap[(i + n - 1) % n]);
      if (first < 0) continue;
      for (let k = 0, run: number[] = []; k <= n; k++) {
        const i = (first + k) % n;
        if (k < n && gap[i]) { run.push(i); continue; }
        const length = run.length > 1 ? Math.hypot(c[run[0] * 2] - c[run[run.length - 1] * 2], c[run[0] * 2 + 1] - c[run[run.length - 1] * 2 + 1]) : 0;
        if (length > MIN_DIVIDER) out.push(divider(run.map((j) => [c[j * 2], c[j * 2 + 1], far[j].x, far[j].z]), river));
        run = [];
      }
    }
  }
  return out;
}

/** nejširší a nejkratší zeď u komor, délka mostního pilíře a krok obrysu (m) */
const LOCK_WIDTH = 6.5, LOCK_LENGTH = 10, PIER = 60, LOCK_STEP = 10;
/** zeď do této vzdálenosti od obrysu komory drží její plnou hladinu (m) */
const LOCK_SIDE = 4;
/** koruna nad vyšší z obou hladin: dělicí zeď pod krycí deskou komory, pata mostního pilíře jen těsně nad vodou */
const LOCK_TOP = 1, PIER_TOP = 0.45;

/**
 * Dělicí zdi plavebních komor a paty mostních pilířů: ostatní úzké díry ve Vltavě (Štvanice, Janáčkovo nábřeží, Mánes).
 * Výšková mřížka je nezná, zůstávalo po nich suché dno nebo hromady. Koruna drží výšku podle vyšší hladiny v okolí,
 * vedle komory podle plné komory: maska řeky v ní zná jen dolní vodu.
 */
export function lockWalls(water: readonly AreaRec[], river: RiverMask, used: ReadonlySet<ArrayLike<number>>, bridges: readonly { p: ArrayLike<number> }[] = [], locks: readonly Pick<LockSite, 'outline' | 'high'>[] = []): WeirWall[] {
  const out: WeirWall[] = [], chambers = locks.map(({ outline, high }) => ({ ring: outline.flat(), high }));
  for (const hole of water.flatMap((a) => a.holes ?? [])) {
    if (used.has(hole)) continue;
    const { h, area, half } = measure(hole);
    if (half < LOCK_LENGTH || area / half > LOCK_WIDTH) continue;
    const level = (x: number, z: number) => { const k = river.poolNear(x, z, 3); return k ? river.levels[k] : NaN; };
    if (!Number.isFinite(level(h[0], h[1]))) continue; // rybník, ne řeka
    const [ox, oz, tx, tz, length] = longest(h), along = (x: number, z: number) => (x - ox) * tx + (z - oz) * tz;
    const p = slice(h, along, -1, length + 1, LOCK_STEP), n = p.length / 2;
    if (n < 3) continue;
    const s = Array.from({ length: n }, (_, i) => along(p[i * 2], p[i * 2 + 1])), at = s.map((_, i) => level(p[i * 2], p[i * 2 + 1])), any = Math.max(...at.filter(Number.isFinite));
    const own = at.map((y) => Number.isFinite(y) ? y : any);
    const pier = half < 20 || (half < PIER && bridges.some(({ p: q }) => nearest(q, ox + tx * length / 2, oz + tz * length / 2).d < 12));
    const full = own.map((y, i) => Math.max(y, ...chambers.filter(({ ring }) => nearest(ring, p[i * 2], p[i * 2 + 1], true).d < LOCK_SIDE).map((c) => c.high)));
    // obě strany zdi mají v témže místě stejnou korunu
    const top = s.map((v) => Math.max(...full.filter((_, i) => Math.abs(s[i] - v) <= LOCK_STEP)) + (pier ? PIER_TOP : LOCK_TOP));
    out.push({ kind: 'stone', p, top, water: own, base: Math.min(...own) - DEPTH, axis: [ox, oz, tx, tz] });
  }
  return out;
}

/** Terén, který by zdí komory prorostl, pod její korunu; dům na zdi tak zůstane stát na ní. */
export function lowerUnder(data: TerrainData, walls: readonly WeirWall[]): number {
  const { x0, z0, cell, nx, nz, heights } = data;
  let count = 0;
  for (const { p, top } of walls) {
    const lid = Math.min(...top) - 0.15, xs = p.filter((_, i) => !(i % 2)), zs = p.filter((_, i) => i % 2);
    for (let iz = Math.max(0, Math.ceil((Math.min(...zs) - cell - z0) / cell)); iz <= Math.min(nz - 1, Math.floor((Math.max(...zs) + cell - z0) / cell)); iz++)
      for (let ix = Math.max(0, Math.ceil((Math.min(...xs) - cell - x0) / cell)); ix <= Math.min(nx - 1, Math.floor((Math.max(...xs) + cell - x0) / cell)); ix++) {
        const x = x0 + ix * cell, z = z0 + iz * cell, i = iz * nx + ix;
        if (heights[i] <= lid) continue;
        const q = nearest(p, x, z, true);
        if (q.d > 6 && !pointInRing(x, z, p)) continue;
        // koruna klesá s hladinou, rozhoduje její nejbližší bod
        let near = 0, d = Infinity;
        for (let k = 0; k < top.length; k++) { const e = (p[k * 2] - x) ** 2 + (p[k * 2 + 1] - z) ** 2; if (e < d) { d = e; near = k; } }
        if (heights[i] > top[near] - 0.15) { heights[i] = top[near] - 0.15; count++; }
      }
  }
  return count;
}

/**
 * Betonový pilíř podle obrysu z OSM. Každá strana má hladinu, která u ní opravdu je, koruna drží nad vyšší z nich.
 */
function pierWall(h: number[], river: RiverMask): WeirWall {
  const p = slice(h, () => 0, -1, 1, 14), n = p.length / 2, water: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, b = (i + 1) % n, dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(dx, dz) || 1;
    water.push(river.levels[river.poolNear(p[i * 2] + (dz / l) * 3, p[i * 2 + 1] - (dx / l) * 3, 3)]);
  }
  const top = water.map((_, i) => Math.max(...water.map((w, j) => w + 0.5 - 0.3 * Math.max(0, Math.hypot(p[i * 2] - p[j * 2], p[i * 2 + 1] - p[j * 2 + 1]) - 15))));
  const [ox, oz, tx, tz] = longest(p);
  return { kind: 'stone', tone: 'concrete', p, top, water, base: Math.min(...water) - DEPTH, axis: [ox, oz, tx, tz] };
}

/**
 * Pilíře na konci jezu: úzký výběžek souše mezi dvěma částmi téže vodní plochy (mezi jezem a nátokem elektrárny v Troji).
 * Mřížka terénu ho nezachytí, uvnitř zůstala jáma pod hladinou.
 */
function piers(water: readonly AreaRec[], river: RiverMask, weirs: RiverMask['cuts']): WeirWall[] {
  const out: WeirWall[] = [];
  for (const { p } of water) {
    const n = p.length / 2, X = (i: number) => p[((i % n + n) % n) * 2], Z = (i: number) => p[((i % n + n) % n) * 2 + 1];
    if (n < 200) continue;
    for (const c of weirs) for (const e of [0, c.p.length - 2]) {
      let at = -1;
      for (let i = 0; i < n; i++) if (Math.hypot(X(i) - c.p[e], Z(i) - c.p[e + 1]) < 1.5) at = i;
      if (at < 0) continue;
      // krček výběžku: nejdelší část obrysu kolem konce jezu, jejíž oba konce jsou skoro u sebe
      let best: number[] | null = null, most = MIN_PIER;
      for (let a = at, la = 0; a > at - 16 && la < 60; a--) {
        for (let b = at, lb = 0; b < at + 16 && lb < 60; b++) {
          if (la + lb > most && Math.hypot(X(a) - X(b), Z(a) - Z(b)) < MAX_PIER) {
            const ring = Array.from({ length: b - a + 1 }, (_, k) => [X(a + k), Z(a + k)]).flat(), area = ringArea(ring);
            // souš uvnitř výběžku: jeho střední šířka je malá a krček neleží ve vodě
            if (Math.abs(area) / ((la + lb) / 2) < MAX_PIER && !pointInRing((X(a) + X(b)) / 2, (Z(a) + Z(b)) / 2, p)) { best = area < 0 ? reversed(ring) : ring; most = la + lb; }
          }
          lb += Math.hypot(X(b + 1) - X(b), Z(b + 1) - Z(b));
        }
        la += Math.hypot(X(a - 1) - X(a), Z(a - 1) - Z(a));
      }
      if (best) out.push(pierWall(best, river));
    }
  }
  return out;
}

const ringArea = (p: ArrayLike<number>): number => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += (p[j] * p[i + 1] - p[i] * p[j + 1]) / 2; return a; };
const reversed = (p: number[]): number[] => { const q: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; };

/** zeď mezi dvojicemi protilehlých bodů obou břehů */
function divider(pairs: number[][], river: RiverMask): WeirWall {
  const side = (o: number) => pairs.map((q) => { const e = Math.hypot(q[2] - q[0], q[3] - q[1]) || 1, k = (o ? 1 : -1) * 3 / e, x = q[o] + (q[2] - q[0]) * k, z = q[o + 1] + (q[3] - q[1]) * k; return river.levels[river.poolNear(x, z, 3)]; });
  const a = side(0), b = side(2), s = [0];
  for (let i = 1; i < pairs.length; i++) s.push(s[i - 1] + Math.hypot(pairs[i][0] - pairs[i - 1][0], pairs[i][1] - pairs[i - 1][1]));
  // za jezem koruna klesá plynule, ne schodem
  const crown = s.map((at) => Math.max(...s.map((t, j) => Math.max(a[j], b[j]) + 0.6 - 0.3 * Math.abs(t - at))));
  const p: number[] = [], top: number[] = [], level: number[] = [], add = (x: number, z: number, y: number, w: number) => { p.push(x, z); top.push(y); level.push(w); };
  pairs.forEach((q, i) => add(q[0], q[1], crown[i], a[i]));
  for (let i = pairs.length - 1; i >= 0; i--) add(pairs[i][2], pairs[i][3], crown[i], b[i]);
  // obrys vždy stejným směrem jako u zdí propustí
  let area = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) area += p[j] * p[i + 1] - p[i] * p[j + 1];
  if (area < 0) { top.reverse(); level.reverse(); const q = p.slice(); for (let i = 0; i < top.length; i++) { p[i * 2] = q[q.length - 2 - i * 2]; p[i * 2 + 1] = q[q.length - 1 - i * 2]; } }
  const [ox, oz, tx, tz] = longest(p);
  return { kind: 'stone', tone: 'concrete', p, top, water: level, base: Math.min(...a, ...b) - DEPTH, axis: [ox, oz, tx, tz] };
}

/**
 * Dno u jezů pod hladinu. Pipeline zvedá uzly dolní vody vedle horní skoro k horní hladině, aby držela hráz užší než buňka
 * mřížky. Jezy vynechává jen do 12 m, ale uzel mřížky sousedí s horní vodou i ze 14 m úhlopříčně, takže podél jezu zůstaly
 * osamělé hromady. Zemi pod zdmi propustí nahrazují samotné zdi.
 */
export function sinkWeirHumps(data: TerrainData, river: RiverMask, walls: readonly WeirWall[]): number {
  const { x0, z0, cell, nx, nz, heights } = data;
  let count = 0;
  /** souš v sousední buňce uzlu, mimo vodu i mimo zdi: hluboký uzel by k ní stáhl svah a vedle hladiny by zela suchá jáma */
  const shore = (x: number, z: number): boolean => {
    for (let dz = -cell; dz <= cell; dz += cell / 2) for (let dx = -cell; dx <= cell; dx += cell / 2)
      if (!river.pool(x + dx, z + dz) && !walls.some((w) => nearest(w.p, x + dx, z + dz, true).d < 3 || pointInRing(x + dx, z + dz, w.p))) return true;
    return false;
  };
  const visit = (p: ArrayLike<number>, r: number, closed: boolean, land: boolean) => {
    let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
    for (let i = 0; i < p.length; i += 2) { ax = Math.min(ax, p[i]); bx = Math.max(bx, p[i]); az = Math.min(az, p[i + 1]); bz = Math.max(bz, p[i + 1]); }
    for (let iz = Math.max(0, Math.ceil((az - r - z0) / cell)); iz <= Math.min(nz - 1, Math.floor((bz + r - z0) / cell)); iz++)
      for (let ix = Math.max(0, Math.ceil((ax - r - x0) / cell)); ix <= Math.min(nx - 1, Math.floor((bx + r - x0) / cell)); ix++) {
        const x = x0 + ix * cell, z = z0 + iz * cell, k = river.pool(x, z) || (land ? river.poolNear(x, z, 2) : 0), i = iz * nx + ix;
        // koryto Čertovky má břehy v uzlech a dno zvlášť (canal.ts)
        if (!k || river.exact?.(x, z)) continue;
        const q = nearest(p, x, z, closed);
        if (q.d > r) continue;
        // u jezu rozhoduje nižší hladina z obou stran: uzel na hraně patří v masce k horní vodě a svah od něj by vyčníval z dolní;
        // u břehu drží vlastní hladinu
        const sides = land || q.d > cell * 1.5 || shore(x, z) ? [k] : [k, ...[-8, 8].map((o) => river.poolNear(q.x - q.tz * o, q.z + q.tx * o, 3)).filter(Boolean)];
        const level = Math.min(...sides.map((p) => river.levels[p]));
        if (heights[i] < level - 1) continue;
        heights[i] = level - DEPTH;
        count++;
      }
  };
  for (const c of river.cuts) if (c.kind === 'weir') visit(c.p, 18, false, false);
  for (const w of walls) visit(w.p, 3, true, true);
  return count;
}

/** krok masky a dosah od zdi (m) */
const CUT_CELL = 4, CUT_REACH = 14;
/** Rastr řeky po 4 m bere i pás těsně vedle zdi jako souš (m). */
const CUT_EDGE = 3.5;

/** Místa u zdí v řece, kde se terén nekreslí: 255 = vynechat. */
export interface WallCut { x0: number; z0: number; nx: number; nz: number; cell: number; data: Uint8Array }

/**
 * Uzel terénu pod zdí stojí vysoko a svah od něj k uzlu ve vodě je dlouhý deset metrů, takže trčí z vody jako kužel. Výšky
 * se nemění (s uzlem by klesl i břeh vedle), jen se tu terén nekreslí: zeď i neprůhledná hladina ho zakryjí. Co je blíž
 * k břehu než ke zdi, zůstane.
 */
export function wallCut(river: RiverMask, walls: readonly WeirWall[]): WallCut | null {
  if (!walls.length) return null;
  let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
  const boxes = walls.map(({ p }) => {
    const xs = p.filter((_, i) => !(i % 2)), zs = p.filter((_, i) => i % 2), b = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    ax = Math.min(ax, b[0]); az = Math.min(az, b[1]); bx = Math.max(bx, b[2]); bz = Math.max(bz, b[3]);
    return b;
  });
  const C = CUT_CELL, pad = CUT_REACH + 2 * C, x0 = Math.floor((ax - pad) / C) * C, z0 = Math.floor((az - pad) / C) * C;
  const nx = Math.ceil((bx + pad - x0) / C) + 1, nz = Math.ceil((bz + pad - z0) / C) + 1, data = new Uint8Array(nx * nz);
  /** vzdálenost k nejbližší zdi do dosahu, 0 uvnitř */
  const gap = (x: number, z: number): number => walls.reduce((d, { p }, i) => {
    const b = boxes[i];
    if (x < b[0] - d || x > b[2] + d || z < b[1] - d || z > b[3] + d) return d;
    return pointInRing(x, z, p) ? 0 : Math.min(d, nearest(p, x, z, true).d);
  }, CUT_REACH);
  const dry = new Map<number, boolean>();
  /** souš, která není zdí */
  const land = (ix: number, iz: number): boolean => {
    const k = iz * nx + ix; let v = dry.get(k);
    if (v === undefined) { const x = x0 + ix * C, z = z0 + iz * C; dry.set(k, v = !river.pool(x, z) && gap(x, z) > CUT_EDGE); }
    return v;
  };
  const R = Math.ceil(CUT_REACH / C);
  boxes.forEach((b) => {
    for (let iz = Math.floor((b[1] - CUT_REACH - z0) / C); iz <= Math.ceil((b[3] + CUT_REACH - z0) / C); iz++)
      for (let ix = Math.floor((b[0] - CUT_REACH - x0) / C); ix <= Math.ceil((b[2] + CUT_REACH - x0) / C); ix++) {
        const k = iz * nx + ix; if (data[k]) continue;
        const d = gap(x0 + ix * C, z0 + iz * C); if (d >= CUT_REACH || land(ix, iz)) continue;
        let shore = Infinity;
        for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
          const l = Math.hypot(i, j) * C;
          if (l < shore && land(ix + i, iz + j)) shore = l;
        }
        // hranice masky leží půl kroku za posledním uzlem
        if (shore > Math.max(d, C) + 1) data[k] = 255;
      }
  });
  return { x0, z0, nx, nz, cell: C, data };
}

/** Maska po bitech, 16 v každém slově: takhle ji čte shader terénu (pořadí uzlů jako v `data`). */
export function wallBits({ data }: WallCut): Uint16Array {
  const out = new Uint16Array(Math.ceil(data.length / 16));
  data.forEach((v, k) => { if (v) out[k >> 4] |= 1 << (k & 15); });
  return out;
}

/** Je tu terén vynechaný? Stejné lineární čtení jako v shaderu. */
export function inWallCut({ x0, z0, nx, nz, cell, data }: WallCut, x: number, z: number): boolean {
  const u = (x - x0) / cell, v = (z - z0) / cell, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  if (i < 0 || j < 0 || i > nx - 2 || j > nz - 2) return false;
  const k = j * nx + i;
  return (data[k] * (1 - a) + data[k + 1] * a) * (1 - b) + (data[k + nx] * (1 - a) + data[k + nx + 1] * a) * b > 127.5;
}
