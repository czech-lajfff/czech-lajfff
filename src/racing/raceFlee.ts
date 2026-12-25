// Kudy lidé utečou ze srazu, když přijede policie (#1144): kolem aut a zdí, mimo jízdní pruhy, každý pokud možno svým
// směrem. Čistá logika nad mřížkou kolem srazu; při razii se plánuje jeden člověk za snímek.

export interface FleeCar { x: number; z: number; h: number; length: number; width: number }
export interface FleeWall { ax: number; az: number; bx: number; bz: number }
/** ulice, do které se nevbíhá: úsek osy a polovina šířky */
export interface FleeLane extends FleeWall { half: number }
export interface FleeWorld { cars: readonly FleeCar[]; walls: readonly FleeWall[]; lanes: readonly FleeLane[]; wet(x: number, z: number): boolean; /** čas od začátku razie (s) */ now(): number;
  /** hráč na nohou: úsečka odtud tam, kde bude za chvíli; s ním plán pokračuje, dokud ho volající krokuje */ me?(): FleeWall | null }
export type Point = { x: number; z: number };
/** kdo (pořadí na vstupu) kudy poběží a kdy vyběhne; prázdná dráha = není kam utéct */
export interface Escape { who: number; route: Point[]; start: number }

/** dosah mřížky od středu srazu, na který se ptá i volající (m) */
export const FLEE_R = 60;
const CELL = 0.5, N = Math.round((2 * FLEE_R) / CELL) + 1, WET = 6;
/** odstup středu postavy od auta a zdi v mřížce a při napřimování dráhy (m) */
const ROOM = 0.4, CLOSE = 0.3;
/** nejmenší rozestup lidí na konci útěku (m) */
const APART = 1;
/** rychlost běhu (m/s) a rozestup, který si lidé za běhu drží (m); plán má proti slibovaným 0,8 m rezervu na délku snímku */
export const RUN_SPEED = 3.6;
const SPACE = 1;
/** nejdelší čekání na volnou cestu (s) a kolik cílů se zkouší */
const PATIENCE = 4, GOALS = 3;
/** odstup dráhy od hráče (m), při kterém už člověk hledá jinou, jak daleko dopředu se dívá a jak často smí hledat (s) */
const ME_ROOM = 1.1, ME_NEAR = 0.95, AHEAD = 1.5, AGAIN = 0.15;
/** jak často se smí opakovat neúspěšné hledání (s): projde celou mřížku */
const RETRY = 0.5;
const SECTORS = 24, PART = 6000;
const FREE = 0, LANE = 1, WALL = 2;
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];

/** protne úsečka obdélník auta zvětšený o `room`? */
export function hitsCar(c: FleeCar, ax: number, az: number, bx: number, bz: number, room = 0): boolean {
  const sin = Math.sin(c.h), cos = Math.cos(c.h), half = [c.length / 2 + room, c.width / 2 + room];
  const along = (x: number, z: number) => (x - c.x) * sin + (z - c.z) * cos, side = (x: number, z: number) => (x - c.x) * cos - (z - c.z) * sin;
  const p = [along(ax, az), side(ax, az)], d = [along(bx, bz) - p[0], side(bx, bz) - p[1]];
  let from = 0, to = 1;
  for (let k = 0; k < 2; k++) {
    if (Math.abs(d[k]) < 1e-9) { if (Math.abs(p[k]) >= half[k]) return false; continue; }
    const a = (-half[k] - p[k]) / d[k], b = (half[k] - p[k]) / d[k];
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
  }
  return from < to;
}

export const toSeg = (w: FleeWall, x: number, z: number): number => {
  const dx = w.bx - w.ax, dz = w.bz - w.az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((x - w.ax) * dx + (z - w.az) * dz) / l)) : 0;
  return Math.hypot(w.ax + dx * t - x, w.az + dz * t - z);
};

/** protnou se dvě úsečky? */
export function crosses(w: FleeWall, ax: number, az: number, bx: number, bz: number): boolean {
  const side = (px: number, pz: number, qx: number, qz: number, x: number, z: number) => (qx - px) * (z - pz) - (qz - pz) * (x - px);
  return side(w.ax, w.az, w.bx, w.bz, ax, az) * side(w.ax, w.az, w.bx, w.bz, bx, bz) <= 0 && side(ax, az, bx, bz, w.ax, w.az) * side(ax, az, bx, bz, w.bx, w.bz) <= 0;
}

interface Track { from: Point; route: readonly Point[]; start: number }

/** kde člověk je v čase t */
export function runnerAt(r: Track, t: number, out: Point = { x: 0, z: 0 }): Point {
  let left = Math.max(0, (t - r.start) * RUN_SPEED), a = r.from;
  if (left > 0) for (const b of r.route) {
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    if (left < l) { out.x = a.x + ((b.x - a.x) * left) / l; out.z = a.z + ((b.z - a.z) * left) / l; return out; }
    left -= l; a = b;
  }
  out.x = a.x; out.z = a.z;
  return out;
}
const lasts = (r: Track): number => {
  let l = 0, a = r.from;
  for (const b of r.route) { l += Math.hypot(b.x - a.x, b.z - a.z); a = b; }
  return r.route.length ? r.start + l / RUN_SPEED : 0;
};
const PA: Point = { x: 0, z: 0 }, PB: Point = { x: 0, z: 0 };
/** nejmenší vzdálenost dvou lidí od času t0; dokud oba stojí na srazu, nepočítá se */
function closest(a: Track, b: Track, t0: number): number {
  const end = Math.max(lasts(a), lasts(b));
  let room = Infinity;
  for (let t = Math.max(t0, Math.min(a.start, b.start)); t <= end + 0.1; ) {
    runnerAt(a, t, PA); runnerAt(b, t, PB);
    const d = Math.hypot(PA.x - PB.x, PA.z - PB.z);
    room = Math.min(room, d);
    // dva lidé se k sobě blíží nejvýš dvojnásobkem rychlosti běhu
    t += Math.max(0.05, (d - SPACE) / (2 * RUN_SPEED));
  }
  return room;
}

/**
 * Postupně pro každého člověka dráha až k místu, kde zmizí, a čas, kdy vyběhne, aby na nikoho nenarazil. Kroky s null jen
 * připravují mřížku, aby nezdržely snímek. Do jízdního pruhu se nevbíhá, kdo v něm už stojí, ten z něj vyběhne.
 */
export function* fleeRoutes(site: Point, people: readonly Point[], w: FleeWorld): Generator<Escape | null, void, void> {
  const x0 = site.x - FLEE_R, z0 = site.z - FLEE_R, map = new Uint8Array(N * N);
  const cx = (k: number) => x0 + (k % N) * CELL, cz = (k: number) => z0 + Math.floor(k / N) * CELL;
  const cell = (v: number, o: number) => Math.max(0, Math.min(N - 1, Math.round((v - o) / CELL)));
  const paint = (xa: number, za: number, xb: number, zb: number, r: number, kind: number, inside: (x: number, z: number) => boolean) => {
    if (Math.max(xa, xb) + r < x0 || Math.min(xa, xb) - r > x0 + 2 * FLEE_R || Math.max(za, zb) + r < z0 || Math.min(za, zb) - r > z0 + 2 * FLEE_R) return;
    for (let j = cell(Math.min(za, zb) - r, z0); j <= cell(Math.max(za, zb) + r, z0); j++) for (let i = cell(Math.min(xa, xb) - r, x0); i <= cell(Math.max(xa, xb) + r, x0); i++) {
      const k = j * N + i;
      if (map[k] < kind && inside(cx(k), cz(k))) map[k] = kind;
    }
  };
  for (const l of w.lanes) paint(l.ax, l.az, l.bx, l.bz, l.half, LANE, (x, z) => toSeg(l, x, z) < l.half);
  yield null;
  for (const s of w.walls) paint(s.ax, s.az, s.bx, s.bz, ROOM, WALL, (x, z) => toSeg(s, x, z) < ROOM);
  for (const c of w.cars) paint(c.x, c.z, c.x, c.z, Math.hypot(c.length, c.width) / 2 + ROOM, WALL, (x, z) => hitsCar(c, x, z, x + 1e-4, z, ROOM));
  yield null;
  for (let j = 0; j < N; j += WET) for (let i = 0; i < N; i += WET) {
    const m = WET >> 1;
    if (w.wet(x0 + (i + m) * CELL, z0 + (j + m) * CELL)) for (let b = j; b < Math.min(N, j + WET); b++) map.fill(WALL, b * N + i, b * N + Math.min(N, i + WET));
  }

  // hráč se hýbe, proto není v mřížce; kdo stojí blíž než ME_ROOM, smí jen od něj
  let me: FleeWall | null = null;
  const past = (a: Point, x: number, z: number): boolean => {
    if (!me) return true;
    const d = toSeg(me, x, z);
    return d >= ME_ROOM || d > toSeg(me, a.x, a.z);
  };
  /** krok na sousední buňku; do pruhu jen z pruhu, šikmo jen když jsou volné obě strany rohu */
  const step = (k: number, d: number): number => {
    const i = (k % N) + DX[d], j = Math.floor(k / N) + DZ[d], q = j * N + i;
    if (i < 0 || j < 0 || i >= N || j >= N || map[q] > map[k]) return -1;
    if (d > 3 && (map[k + DX[d]] > map[k] || map[k + DZ[d] * N] > map[k])) return -1;
    return q;
  };
  /** přímá cesta mezi dvěma body bez aut, zdí a vběhnutí do pruhu */
  const clear = (a: Point, b: Point): boolean => {
    if (w.cars.some((c) => hitsCar(c, a.x, a.z, b.x, b.z, CLOSE))) return false;
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL / 2));
    let last = map[cell(a.z, z0) * N + cell(a.x, x0)];
    for (let i = 1; i <= n; i++) {
      const now = map[cell(a.z + ((b.z - a.z) * i) / n, z0) * N + cell(a.x + ((b.x - a.x) * i) / n, x0)];
      if (now > last) return false;
      last = now;
      if (me && !past(a, a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    }
    return true;
  };
  /** nejbližší volná buňka, ke které se od člověka dojde mimo auta */
  const enter = (p: Point): number => {
    let best = -1, near = 2;
    for (let j = cell(p.z - 2, z0); j <= cell(p.z + 2, z0); j++) for (let i = cell(p.x - 2, x0); i <= cell(p.x + 2, x0); i++) {
      const k = j * N + i, d = Math.hypot(cx(k) - p.x, cz(k) - p.z);
      if (map[k] !== WALL && d < near && past(p, cx(k), cz(k)) && !w.cars.some((c) => hitsCar(c, p.x, p.z, cx(k), cz(k)))) { near = d; best = k; }
    }
    return best;
  };

  const from = new Int32Array(N * N), seen = new Uint16Array(N * N), cost = new Float32Array(N * N), queue = new Int32Array(N * N);
  // kam až se dá doběhnout: nejvzdálenější buňka v každém směru; volnou plochu mají všichni na ní společnou
  const area = new Uint16Array(N * N), exits: Int32Array[] = [];
  const spread = function* (start: number): Generator<null, Int32Array, void> {
    const lane = map[start] === LANE, mark = lane ? new Uint16Array(N * N) : area;
    if (mark[start]) return exits[mark[start] - 1];
    const ends = new Int32Array(SECTORS).fill(-1), far = new Float64Array(SECTORS), id = exits.push(ends);
    let head = 0, tail = 0;
    queue[tail++] = start; mark[start] = id;
    while (head < tail) {
      if (head % PART === PART - 1) yield null;
      const k = queue[head++], x = cx(k) - site.x, z = cz(k) - site.z, r = Math.min(FLEE_R - 2, Math.hypot(x, z));
      const s = Math.floor(((Math.atan2(x, z) / (2 * Math.PI)) * SECTORS + SECTORS) % SECTORS);
      if (map[k] === FREE && r > far[s]) { far[s] = r; ends[s] = k; }
      for (let d = 0; d < 8; d++) { const q = step(k, d); if (q >= 0 && !mark[q]) { mark[q] = id; queue[tail++] = q; } }
    }
    return ends;
  };

  const heap: number[] = [], rank: number[] = [];
  const push = (k: number, f: number) => {
    let i = heap.length;
    heap.push(k); rank.push(f);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (rank[up] <= f) break;
      heap[i] = heap[up]; rank[i] = rank[up]; i = up;
    }
    heap[i] = k; rank[i] = f;
  };
  const pop = (): number => {
    const top = heap[0], k = heap.pop()!, f = rank.pop()!, n = heap.length;
    let i = 0;
    if (!n) return top;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && rank[c + 1] < rank[c]) c++;
      if (rank[c] >= f) break;
      heap[i] = heap[c]; rank[i] = rank[c]; i = c;
    }
    heap[i] = k; rank[i] = f;
    return top;
  };

  /** A* v mřížce; `run` odlišuje jednotlivá hledání v poli `seen` */
  const path = (a: number, b: number, run: number): number[] => {
    const bi = b % N, bj = Math.floor(b / N);
    const left = (k: number) => { const i = Math.abs((k % N) - bi), j = Math.abs(Math.floor(k / N) - bj); return CELL * 1.001 * (Math.max(i, j) + (Math.SQRT2 - 1) * Math.min(i, j)); };
    heap.length = rank.length = 0;
    seen[a] = run; cost[a] = 0; from[a] = -1;
    push(a, left(a));
    while (heap.length) {
      const k = pop();
      if (k === b) break;
      for (let d = 0; d < 8; d++) {
        const q = step(k, d), c = cost[k] + (d > 3 ? CELL * Math.SQRT2 : CELL);
        if (q < 0 || (seen[q] === run && cost[q] <= c + 1e-6)) continue;
        if (me && Math.abs(cx(q) - me.ax) < 6 && Math.abs(cz(q) - me.az) < 6 && !past({ x: cx(k), z: cz(k) }, cx(q), cz(q))) continue;
        seen[q] = run; cost[q] = c; from[q] = k;
        push(q, c + left(q));
      }
    }
    if (seen[b] !== run) return [];
    const out: number[] = [];
    for (let k = b; k >= 0; k = from[k]) out.push(k);
    return out.reverse();
  };

  const taken = new Map<number, Point>();
  /** kdo běží na stejné místo jako někdo před ním, zastaví na své dráze o kus dřív */
  const spaced = (n: number, p: Point, route: Point[]): Point[] => {
    const crowded = (q: Point) => [...taken].some(([who, o]) => who !== n && Math.hypot(o.x - q.x, o.z - q.z) < APART);
    for (let i = route.length - 1; i >= 0; i--) {
      const a = i ? route[i - 1] : p, b = route[i], l = Math.hypot(b.x - a.x, b.z - a.z);
      for (let d = l; d > 0; d -= 0.3) {
        const q = { x: a.x + ((b.x - a.x) * d) / l, z: a.z + ((b.z - a.z) * d) / l };
        if (crowded(q) || map[cell(q.z, z0) * N + cell(q.x, x0)] !== FREE) continue;
        return [...route.slice(0, i), q];
      }
    }
    return route;
  };
  /** nejlepší cíle pro člověka: daleko od srazu a jeho směrem */
  const goals = function* (p: Point, start: number): Generator<null, number[], void> {
    const ends = yield* spread(start), out = Math.atan2(p.x - site.x, p.z - site.z), list: { k: number; score: number }[] = [];
    ends.forEach((k, s) => {
      if (k < 0 || k === start) return;
      const a = ((s + 0.5) / SECTORS) * 2 * Math.PI - out, turn = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      list.push({ k, score: Math.hypot(cx(k) - site.x, cz(k) - site.z) - 14 * turn });
    });
    return list.sort((q, r) => r.score - q.score).slice(0, GOALS).map((q) => q.k);
  };
  let run = 0;
  const routeTo = (n: number, p: Point, start: number, goal: number): Point[] => {
    const pts: Point[] = path(start, goal, ++run).map((k) => ({ x: cx(k), z: cz(k) })), route: Point[] = [];
    // napřímit: vždy k nejvzdálenějšímu bodu, na který je přímo vidět
    let at: Point = p, i = 0;
    while (i < pts.length) {
      let j = i;
      for (let q = Math.min(pts.length - 1, i + 80); q > i; q--) if (clear(at, pts[q])) { j = q; break; }
      route.push(at = pts[j]);
      i = j + 1;
    }
    return spaced(n, p, route);
  };

  yield null;
  // krajní vybíhají první, vnitřní až za nimi; kdo by do někoho vběhl, chvíli počká nebo se zařadí na konec
  const tracks: Track[] = people.map((p) => ({ from: p, route: [], start: Infinity }));
  const far = (n: number) => Math.hypot(people[n].x - site.x, people[n].z - site.z);
  const order = people.map((_, n) => n).sort((a, b) => far(b) - far(a)), tries = new Uint8Array(people.length);
  /** nejlepší dráha a čas výběhu; `at` = kdy nejdřív smí vyběhnout, `alone` = jako by tu hráč nebyl */
  const plan = function* (n: number, p: Point, at: () => number, alone = false): Generator<null, { route: Point[]; start: number; room: number } | null, void> {
    me = alone ? null : w.me?.() ?? null;
    const start = enter(p);
    let best: { route: Point[]; start: number; room: number } | null = null;
    if (start >= 0) for (const goal of yield* goals(p, start)) {
      me = alone ? null : w.me?.() ?? null;
      const route = routeTo(n, p, start, goal);
      if (!route.length) continue;
      const t0 = at();
      for (let wait = 0; wait <= PATIENCE && (best?.room ?? 0) < SPACE; wait += 0.25) {
        const own: Track = { from: p, route, start: t0 + wait };
        let room = Infinity;
        for (let k = 0; k < tracks.length && room >= (best?.room ?? 0); k++) if (k !== n) room = Math.min(room, closest(own, tracks[k], t0));
        if (room > (best?.room ?? -1)) best = { route, start: own.start, room };
      }
      if (best && best.room >= SPACE) break;
      yield null;
    }
    return best;
  };
  const keep = (n: number, p: Point, route: Point[], start: number): Escape => {
    tracks[n] = { from: p, route, start };
    if (route.length) taken.set(n, route[route.length - 1]);
    return { who: n, route, start };
  };
  const again = new Float64Array(people.length);
  /** komu se hráč postavil do cesty */
  const blocked = (): number => {
    const now = w.now(), wall = w.me?.() ?? null;
    if (wall) for (let n = 0; n < tracks.length; n++) {
      const r = tracks[n];
      if (now < again[n] || !r.route.length || now >= lasts(r)) continue;
      const here = toSeg(wall, runnerAt(r, now, PA).x, PA.z), from = Math.max(now, r.start);
      if (here > ME_NEAR + AHEAD * RUN_SPEED) continue;
      for (let t = from; t <= from + AHEAD; t += 0.1) { const d = toSeg(wall, runnerAt(r, t, PA).x, PA.z); if (d < ME_NEAR && d < here - 0.01) return n; }
    }
    return -1;
  };
  // komu cestu zavřel hráč, ten to zkusí znovu, až se hráč pohne
  const stuck: number[] = [], hope = new Uint8Array(people.length);
  let shut: FleeWall | null = null, retry = 0;
  const moved = (): boolean => { const q = w.me?.(); return !q || !shut || Math.max(Math.hypot(q.ax - shut.ax, q.az - shut.az), Math.hypot(q.bx - shut.bx, q.bz - shut.bz)) > 0.2; };
  while (order.length || w.me) {
    const b = blocked();
    if (b >= 0) {
      const now = w.now(), old = tracks[b], p = runnerAt(old, now);
      again[b] = now + AGAIN;
      // kdo už běží, zatočí hned
      const best = yield* plan(b, p, () => (old.start <= now ? now : Math.max(old.start, w.now() + 0.05)));
      if (!best) again[b] = w.now() + RETRY;
      yield best ? keep(b, p, best.route, best.start) : null;
      continue;
    }
    if (!order.length) {
      if (stuck.length && w.now() >= retry && moved()) order.push(stuck.shift()!);
      else { yield null; continue; }
    }
    const n = order.shift()!, wall = w.me?.() ?? null, soon = () => w.now() + 0.05, best = yield* plan(n, people[n], soon);
    if (!best && wall) {
      yield null;
      // kdo nemá kudy ani bez hráče, zůstane stát natrvalo
      if (hope[n] ||= (yield* plan(n, people[n], soon, true)) ? 1 : 0) { stuck.push(n); shut = wall; retry = w.now() + RETRY; yield null; continue; }
    }
    if (best && best.room < SPACE && order.length && tries[n]++ < 3) { order.push(n); yield null; continue; }
    yield keep(n, people[n], best?.route ?? [], best?.start ?? 0);
  }
}
