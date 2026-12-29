// Vozy MHD se neprojíždějí: druhý vůz počká za prvním (společná zastávka, souběh linek) a na křížení dá přednost tomu,
// kdo je u něj dřív. Každý vůz se přepočítá 5× za sekundu; mezi přepočty platí poslední místo, před kterým má stát.
import type { Polyline } from '../core/util';
import type { CarKind } from './transitMotion';

export interface Spaced { /** řídí ho hráč: přednost si hlídá sám, do vozu před sebou ale nevjede */ driven?: boolean; line: { track: Polyline; /** přejezdy přes koleje [od, do, …], kde vůz nezůstane stát */ boxes?: number[] }; kind: CarKind; s: number; speed: number; length: number; dwell: number }

/** nejmenší vzdálenost os dvou vozů (m): souběžné protisměrné koleje mají přes 3 m */
export const SIDE = 2.6;
/** mezera za vozem před sebou a před křížením, krok po trase, dohled za brzdnou dráhou (m) */
const GAP = 1.5, CROSS = 4, STEP = 2, LOOK = 14;
/** perioda přepočtu vozu (s), delší, dokud kolem něj a před ním nikdo není, a volné místo kolem vozu, který vjíždí na trasu (m) */
const PERIOD = 0.2, ALONE = 0.6, ENTRY = 12;
const GROUND: ReadonlySet<CarKind> = new Set<CarKind>(['tram', 'bus', 'trolleybus']);
const DECEL = 1.2, BRAKE = 2;
/** po jaké době se kruh čekajících rozpojí a jak dlouho má vůz volno (s) */
const PATIENCE = 4, PASS = 8;
/** po jaké době se rozpojí i kruh, ve kterém si všichni stojí v cestě (s): jinak by se nehnul už nikdy */
const STUCK = 40;
/** vůz, který má za sebou volno, vycouvá ze společného úseku: nejvýš o tolik (m), jak rychle (m/s) a jak dlouho pak pouští druhého (s) */
const BACK = 80, BACK_SPEED = 1.5, YIELD = 15;
/** nejdelší úsek (m), na kterém se protijedoucí vozy střídají; koleje tramvají jsou přesné a nejdelší splítka v datech má 179 m */
const SHARED = 60, SHARED_TRAM = 190, TRAMS = 2.1;

interface Info { car: Spaced; slot: number; s: number; /** čas přepočtu: do dalšího vůz popojede */ at: number; /** čas dalšího přepočtu */ due: number; order: number; body: number[]; ahead: number[]; x: number; z: number;
  /** obdélník kolem vozu a cesty před ním */
  x0: number; x1: number; z0: number; z1: number; hold: number; since: number; speed: number; dwell: number; ground: boolean;
  /** na koho čeká; v kruhu čekajících dostane jeden vůz přednost: na chvíli nečeká na `skip`, ale do jeho vozu nevjede */
  by: Info | null; /** čeká za vozem téhož směru: tím nikdy neprojede */ behind: boolean; /** překáží mu přímo stojící vůz, ne jen přednost */ solid: boolean; skip: Info | null; skipFor: number; through: boolean;
  /** kolik metrů ještě couvá, komu uvolňuje cestu a jak dlouho ho pak pustí */ back: number; to: Info | null; yieldFor: number;
  /** místo na trase, kde čelo narazí do vozu před sebou (jen vozy řízené hráčem), a rychlost toho vozu */ wall: number; pace: number }

/** čelo a záď vozu na trase: u začátku trasy stojí vůz středem na prvním bodu (`Transit.place`) */
const nose = (c: Spaced) => Math.max(c.s, Math.min(c.length / 2, c.line.track.length));

/** body [x, z, …] trasy od `from` po `n` krocích `step` (záporný = dozadu); mimo trasu pokračuje rovně */
function along(track: Polyline, from: number, n: number, step: number, out: number[]): number[] {
  const { pts, cum } = track, last = cum.length - 1;
  let lo = 0, hi = last;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= from) lo = m; else hi = m; }
  // Zápis podle indexu a zkrácení až na konci: `length = 0` zahodí úložiště a `push` ho pak každým přepočtem roste znovu.
  let m = 0;
  for (let i = 0, s = from; i <= n; i++, s += step) {
    while (lo > 0 && cum[lo] > s) lo--;
    while (lo < last - 1 && cum[lo + 1] < s) lo++;
    const k = (s - cum[lo]) / (cum[lo + 1] - cum[lo] || 1), a = lo * 2;
    out[m++] = pts[a] + (pts[a + 2] - pts[a]) * k; out[m++] = pts[a + 1] + (pts[a + 3] - pts[a + 1]) * k;
  }
  if (out.length > m) out.length = m;
  return out;
}

/**
 * index prvního bodu `a`, který leží do `r` od některého bodu `b`, a index toho bodu; [-1, -1] = žádný.
 * Body jsou nejvýš STEP od sebe, proto se od vzdáleného bodu dá o jeho vzdálenost přeskočit.
 */
function meet(a: readonly number[], b: readonly number[], r: number): [number, number] {
  for (let i = 0; i < a.length;) {
    let best = r, at = -1, closest = Infinity;
    for (let j = 0; j < b.length;) {
      const dx = a[i] - b[j], dz = a[i + 1] - b[j + 1], d = Math.sqrt(dx * dx + dz * dz);
      if (d < best) { best = d; at = j; }
      if (d < closest) closest = d;
      j += d > closest + STEP * 2 ? Math.floor((d - closest) / STEP) * 2 : 2;
    }
    if (at >= 0) return [i / 2, at / 2];
    i += closest > r + STEP * 2 ? Math.floor((closest - r) / STEP) * 2 : 2;
  }
  return [-1, -1];
}
/** kosinus úhlu směrů dvou lomených čar v bodech i a j; `flip` = druhá čára jde od čela k zádi */
function facing(a: readonly number[], i: number, b: readonly number[], j: number, flip: boolean): number {
  const dir = (p: readonly number[], k: number): [number, number] => {
    const n = p.length / 2, q = Math.min(k, n - 2) * 2, dx = p[q + 2] - p[q], dz = p[q + 3] - p[q + 1], l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  const [ax, az] = dir(a, i), [bx, bz] = dir(b, j);
  return (ax * bx + az * bz) * (flip ? -1 : 1);
}

export class TransitSpacing<T extends Spaced> {
  private info = new Map<T, Info>();
  private list: Info[] = [];
  /** obdélníky všech vozů [x0, x1, z0, z1] v pořadí `list`; vlaky leží stranou, silniční vozy na ně nečekají */
  private boxes = new Float32Array(4 * 256);
  private count = 0;
  private now = 0;
  /** vidí hráč vůz? Skrz jiný se pak neprojede, počká se */
  watched?: (car: T) => boolean;

  private refresh(car: T): Info {
    let f = this.info.get(car);
    if (!f) { f = { car, slot: this.list.length, s: NaN, at: 0, due: 0, order: this.count++, body: [], ahead: [], x: 0, z: 0, x0: 0, x1: 0, z0: 0, z1: 0, hold: Infinity, since: 0, speed: 0, dwell: 0, ground: GROUND.has(car.kind), by: null, behind: false, solid: false, skip: null, skipFor: 0, through: false, back: 0, to: null, yieldFor: 0, wall: Infinity, pace: 0 }; this.info.set(car, f); this.list.push(f); }
    if (f.body.length && f.s === car.s && f.speed === 0 && car.speed === 0) { f.at = this.now; f.dwell = car.dwell; return f; }
    f.s = car.s;
    const { track } = car.line, front = nose(car), look = LOOK + car.speed * 1.5 + car.speed * car.speed / (2 * DECEL);
    along(track, front, Math.ceil(car.length / STEP), -car.length / Math.ceil(car.length / STEP), f.body);
    along(track, front, Math.max(1, Math.floor(Math.min(track.length - front, look) / STEP)), STEP, f.ahead);
    f.at = this.now; f.speed = car.speed; f.dwell = car.dwell;
    const m = f.body.length >> 2 << 1;
    f.x = f.body[m]; f.z = f.body[m + 1];
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of [f.body, f.ahead]) for (let i = 0; i < p.length; i += 2) {
      if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i];
      if (p[i + 1] < z0) z0 = p[i + 1]; if (p[i + 1] > z1) z1 = p[i + 1];
    }
    f.x0 = x0; f.x1 = x1; f.z0 = z0; f.z1 = z1;
    this.box(f);
    return f;
  }

  private box(f: Info): void {
    if (f.slot * 4 >= this.boxes.length) { const more = new Float32Array(this.boxes.length * 2); more.set(this.boxes); this.boxes = more; }
    const aside = f.ground ? 0 : 1e5, i = f.slot * 4;
    this.boxes[i] = f.x0 + aside; this.boxes[i + 1] = f.x1 + aside; this.boxes[i + 2] = f.z0; this.boxes[i + 3] = f.z1;
  }

  /** vůz jede: započítá se do odstupů ostatních */
  add(car: T): void { if (!this.info.has(car)) { this.refresh(car).due = this.now; } }
  remove(car: T): void {
    const f = this.info.get(car);
    if (!f) return;
    this.info.delete(car);
    const last = this.list.pop()!;
    if (last !== f) { this.list[last.slot = f.slot] = last; this.box(last); }
  }
  has(car: T): boolean { return this.info.has(car); }

  /** místo na trase, před kterým má vůz zastavit; Infinity = volno */
  hold(car: T): number { return this.info.get(car)?.hold ?? Infinity; }
  /** místo na trase, za které čelo vozu řízeného hráčem nepustí vůz před ním; přednost v něm není */
  wall(car: T): { at: number; pace: number } { const f = this.info.get(car); return { at: f?.wall ?? Infinity, pace: f?.pace ?? 0 }; }
  /** stojí za vozem téhož směru, který právě odbavuje? */
  queued(car: T): boolean { const f = this.info.get(car); return !!f?.by && f.behind && f.by.car.dwell > 2; }
  /** čeká na tento vůz jiný vůz (např. další tramvaj za zastávkou nebo na křížení)? */
  holding(car: T): boolean {
    const f = this.info.get(car);
    if (!f) return false;
    for (const other of this.list) if (other !== f && other.by === f) return true;
    return false;
  }
  /** o kolik metrů má vůz v tomto kroku couvnout; 0 = jede dál podle `hold` */
  backs(car: T, dt: number): number {
    const f = this.info.get(car);
    if (!f || f.back <= 0) return 0;
    const d = Math.min(f.back, BACK_SPEED * dt);
    f.back -= d;
    return d;
  }
  /** jak dlouho už vůz čeká na jiný (s) */
  waited(car: T): number { return this.info.get(car)?.since ?? 0; }

  /** vejde se vůz na své místo trasy, aniž by někomu vjel do cesty? */
  free(car: T): boolean {
    const { track } = car.line, front = nose(car), body = along(track, front + ENTRY, Math.ceil((car.length + 2 * ENTRY) / STEP), -STEP, []);
    const m = body.length >> 2 << 1;
    for (const [b, f] of this.info) {
      if (b === car || GROUND.has(b.kind) !== GROUND.has(car.kind) || Math.hypot(f.x - body[m], f.z - body[m + 1]) > car.length + b.length + ENTRY) continue;
      if (meet(body, f.body, SIDE + 0.4)[0] >= 0) return false;
    }
    return true;
  }

  /** překrývají se obrysy dvou vozů na jejich místech trasy? */
  touch(car: T, other: T): boolean {
    const f = this.info.get(other), { track } = car.line, n = Math.ceil(car.length / STEP);
    return !!f && GROUND.has(other.kind) === GROUND.has(car.kind) && meet(along(track, nose(car), n, -car.length / n, []), f.body, SIDE)[0] >= 0;
  }

  /** přepočte vozy, na které je řada */
  update(dt: number): void {
    this.now += dt;
    for (const [car, f] of this.info) if (f.due <= this.now) this.evaluate(car, f);
  }

  private evaluate(car: T, a: Info): void {
    const gone = this.now - a.at, front = nose(car);
    let room = Infinity, near = false;
    this.refresh(car);
    a.by = null; a.behind = false; a.solid = false; a.wall = Infinity; a.pace = 0;
    this.crossings.length = 0;
    if (a.skip && (a.skipFor -= gone) <= 0) a.skip = null;
    const { boxes: all, list } = this, aside = a.ground ? 0 : 1e5, x0 = a.x0 - SIDE + aside, x1 = a.x1 + SIDE + aside, z0 = a.z0 - SIDE, z1 = a.z1 + SIDE;
    if (car.dwell < 1) for (let i = 0, n = list.length; i < n; i++) {
      const k = i * 4;
      if (all[k] > x1 || all[k + 1] < x0 || all[k + 2] > z1 || all[k + 3] < z0 || i === a.slot) continue;
      const b = list[i];
      near = true;
      this.solid = this.body = false;
      const d = b === a.skip ? a.through ? Infinity : this.block(a, b) : this.clear(a, b);
      if (car.driven && this.body && d < Infinity) {
        const wall = front + this.contact(a, b);
        if (wall < a.wall) { a.wall = wall; a.pace = this.same ? b.speed : 0; }
      }
      if (d < room) { room = d; a.by = b; a.behind = this.same; a.solid = this.solid; }
    }
    if (a.to) this.retreat(car, a, gone);
    if (a.yieldFor > 0) { room = 0; a.by = a.to; a.behind = a.solid = false; }
    const { boxes } = car.line;
    if (boxes) for (let i = 0; i < boxes.length; i += 2) if (boxes[i] > front) {
      if (boxes[i] > front + 90) break;
      this.crossings.push({ at: Math.max(0, boxes[i] - front - 1.5), to: boxes[i + 1] - front, by: null });
    }
    // do křížení nevjede, když by v něm musel zůstat stát
    for (let again = room < Infinity; again;) {
      again = false;
      for (const c of this.crossings) if (c.at < room && c.to > room - car.length - GAP) { room = c.at; a.by = c.by ?? a.by; a.behind = a.solid = false; again = true; }
    }
    // vozy se vidí navzájem, proto ani ten druhý nečeká na další přepočet dlouho; rozprostření drží `order`
    a.due = this.now + (near || car.dwell > 0 && car.dwell < 2 ? PERIOD : ALONE + (a.order % 7) * 0.02);
    a.hold = room === Infinity ? Infinity : front + room;
    a.since = room < 1 && car.speed < 0.3 && car.dwell <= 0 ? a.since + gone : 0;
    // přednost dostane ten, kdo má před sebou aspoň kus volna; skrz se projede, až když se nehne nikdo
    if (a.since > PATIENCE && !a.behind && this.ring(a)) {
      const room = this.block(a, a.by!) >= 1;
      if (!room && a.since > STUCK && !car.driven && this.rear(car, a) > 12) { a.to = this.behindRing(a); a.back = BACK; a.yieldFor = YIELD; a.since = 0; this.rings++; this.retreats++; }
      else if (room || a.since > STUCK && !this.watched?.(car) && !this.watched?.(a.by!.car as T)) { a.skip = a.by; a.skipFor = PASS; a.through = !room; a.since = 0; this.rings++; if (!room) this.passes++; }
    }
  }

  /** začátky křížení před právě počítaným vozem (m) */
  private crossings: { at: number; to: number; by: Info | null }[] = [];
  private same = false;
  private solid = false;
  /** před vozem stojí v cestě přímo druhý vůz, ne jen křížení tras */
  private body = false;
  /** kolikrát se musel rozpojit kruh čekajících (počítá simulace) */
  rings = 0;
  /** z toho kolikrát si všichni stáli v cestě a vůz musel projet skrz */
  passes = 0;
  /** kdo v kruhu čeká na vůz `a` */
  private behindRing(a: Info): Info {
    let b = a.by!;
    while (b.by !== a) b = b.by!;
    return b;
  }
  /** kolikrát vůz vycouval */
  retreats = 0;
  /** kolik metrů volné trasy má vůz za zádí (nejvýš BACK) */
  private rear(car: T, a: Info): number {
    const tail = nose(car) - car.length, free = Math.min(BACK, tail);
    if (free < STEP) return 0;
    const path = along(car.line.track, tail, Math.floor(free / STEP), -STEP, []);
    let room = free;
    for (const b of this.list) {
      if (b === a || b.ground !== a.ground || Math.hypot(b.x - a.x, b.z - a.z) > BACK + car.length + b.car.length) continue;
      const [i] = meet(path, b.body, SIDE - 0.3);
      if (i >= 0) room = Math.min(room, i * STEP - GAP);
    }
    return room;
  }
  /** couvá, dokud druhému stojí v cestě a má kam; pak ho pustí */
  private retreat(car: T, a: Info, gone: number): void {
    const b = a.to!;
    if (!this.info.has(b.car as T)) { a.to = null; a.back = a.yieldFor = 0; return; }
    if (a.back > 0) {
      const way = along(b.car.line.track, nose(b.car as T), Math.ceil((SHARED_TRAM + 30) / STEP), STEP, []);
      if (meet(way, a.body, SIDE)[0] < 0 || this.rear(car, a) < 3) a.back = 0;
      else return;
    }
    // druhý už je za ním, nebo se nehnul
    if ((a.yieldFor -= gone) <= 0) { a.to = null; a.yieldFor = 0; }
  }
  /** čekají vozy v kruhu? První, kdo to zjistí, ho rozpojí */
  private ring(a: Info): boolean {
    let b = a.by;
    for (let n = 0; b && n < 60; n++, b = b.by) {
      if (b === a) return true;
      if (!b.since) return false;
    }
    return false;
  }

  /** kolik metrů zbývá k samotnému vozu `b`, ať má přednost kdokoli */
  private block(a: Info, b: Info): number {
    this.same = false;
    const [i] = meet(a.ahead, b.body, SIDE - 0.3);
    if (i < 0) return Infinity;
    this.solid = this.body = true;
    return Math.max(0, i * STEP - GAP);
  }

  /** kolik metrů zbývá čelu vozu `a` do nárazu do `b`: vzorky jsou po STEP, proto se k zádi vozu téhož směru dopočítá zbytek */
  private contact(a: Info, b: Info): number {
    const p = a.ahead, [i, j] = meet(p, b.body, SIDE - 0.3);
    if (i < 0) return Infinity;
    if (facing(p, i, b.body, j, true) < 0.5) return Math.max(0, i * STEP - 0.5);
    const k = Math.min(i, p.length / 2 - 2) * 2, dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], l = Math.hypot(dx, dz) || 1, end = b.body.length - 2;
    const rest = ((b.body[end] - p[i * 2]) * dx + (b.body[end + 1] - p[i * 2 + 1]) * dz) / l;
    return Math.max(0, i * STEP + Math.max(0, Math.min(STEP + SIDE, rest)) - 0.3);
  }

  /** kolik metrů smí `a` ujet, než by se dostal k `b` */
  private clear(a: Info, b: Info): number {
    this.same = false;
    const first = a.order < b.order, [i, j] = meet(a.ahead, b.body, SIDE);
    if (i >= 0) {
      this.body = true;
      const same = facing(a.ahead, i, b.body, j, true);
      this.same = same > 0.5;
      if (same < -0.5) return this.opposite(a, b);
      if (same > 0.2 && i < 3) {
        // souběh a spojení dvou směrů: jede ten, kdo je čelem vpředu (osa obou vozů, aby to viděly stejně)
        const unit = (p: readonly number[], flip: number) => { const x = (p[2] - p[0]) * flip, z = (p[3] - p[1]) * flip, l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
        const [ux, uz] = unit(a.body, -1), [vx, vz] = unit(b.body, -1), wx = ux + vx, wz = uz + vz, l = Math.hypot(wx, wz) || 1;
        const lead = ((b.body[0] - a.body[0]) * wx + (b.body[1] - a.body[1]) * wz) / l + b.speed * (this.now - b.at);
        const [back] = meet(b.ahead, a.body, SIDE);
        if (back >= 0 && back < 3 || i < 2) return lead > 0.3 || lead > -0.3 && !first ? Math.max(0, i * STEP - GAP) : Infinity;
      }
      this.solid = true;
      return Math.max(0, i * STEP - (same > 0.5 ? GAP : CROSS)); // vzájemné čekání rozpojí `ring`
    }
    const [p, q] = meet(a.ahead, b.ahead, SIDE);
    if (p * STEP > CROSS && facing(a.ahead, p, b.ahead, q, false) < 0.7) this.crossings.push({ at: p * STEP - CROSS, to: p * STEP - CROSS, by: b });
    if (b.dwell > 3) return Infinity; // stojí v zastávce před křížením, zatím nepojede
    if (p >= 0 && facing(a.ahead, p, b.ahead, q, false) < -0.5) return this.opposite(a, b);
    if (p < 0 || meet(b.ahead, a.body, SIDE)[0] >= 0) return Infinity;
    const [k] = meet(b.ahead, a.ahead, SIDE);
    // kdo už před křížením nezastaví, jede; jinak má přednost ten, kdo je u něj dřív
    const late = (c: Info, i: number) => c.speed * c.speed / (2 * BRAKE) > i * STEP - CROSS, la = late(a, p), lb = late(b, k);
    return (la === lb ? k < p || k === p && !first : lb) ? Math.max(0, p * STEP - CROSS) : Infinity;
  }

  /**
   * Protijedoucí vůz: kde se trasy na kousku překryjí (autobus přejíždí koleje šikmo, zhlaví nádraží), projede nejdřív jeden.
   * Delší společná stopa je nepřesnost trasy z jízdního řádu a čekat na ní nejde, vozy by se nevyhnuly nikdy.
   */
  private opposite(a: Info, b: Info): number {
    const trams = a.car.kind === 'tram' && b.car.kind === 'tram', shared = trams ? SHARED_TRAM : SHARED, side = trams ? TRAMS : SIDE;
    const way = (c: Info, back: number) => along(c.car.line.track, nose(c.car as T) - back, Math.ceil((back + shared + 30) / STEP), STEP, []);
    const mine = way(a, 0), other = way(b, b.car.length), near = (p: readonly number[], i: number, q: readonly number[]) => meet([p[i * 2], p[i * 2 + 1]], q, side)[0] >= 0;
    const [p] = meet(mine, other, side);
    if (p < 0) return Infinity;
    let end = p;
    for (let gap = 0, i = p; i < mine.length / 2 && gap < 4; i++) if (near(mine, i, other)) { end = i; gap = 0; } else gap++;
    if ((end - p) * STEP > shared) return Infinity;
    // druhý v úseku stojí nebo z něj vyjíždí; kdyby čekal on, rozpojí to `ring`
    const [body] = meet(mine, b.body, side);
    if (body > 0) { this.solid = body * STEP <= CROSS + STEP; return Math.max(0, Math.min(body, p) * STEP - CROSS); }
    if (p * STEP <= CROSS) return Infinity;
    this.crossings.push({ at: p * STEP - CROSS, to: end * STEP, by: b });
    const zone = mine.slice(p * 2, end * 2 + 2), tail = Math.ceil(b.car.length / STEP);
    // druhý už v úseku je, nebo v něm bude dřív
    const [k] = meet(other, zone, side);
    if (k < 0 || b.dwell > 3 && k > tail) return Infinity;
    if (k > tail) {
      const late = (c: Info, d: number) => c.speed * c.speed / (2 * BRAKE) > d - CROSS, mineD = p * STEP, otherD = (k - tail) * STEP, la = late(a, mineD), lb = late(b, otherD);
      if (la === lb ? mineD < otherD || mineD === otherD && a.order < b.order : la) return Infinity;
    }
    return p * STEP - CROSS;
  }
}
