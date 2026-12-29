// Skupina za průvodcem: řady po dvou až třech, zástup v úzkém místě a půlkruh při výkladu. Čistá logika bez three.js.
// Místa ve dvojstupu a krok má společné s ostatními chodci (`pedGroupLogic.ts`).
import { ABREAST, columnSlot, followStep, ROW_GAP, type Slot } from './pedGroupLogic';

export interface Spot { x: number; z: number }

/** první řada jde za průvodcem (m) */
export const LEAD = 2;
/** užší místo projdou jeden za druhým (m) */
export const TIGHT = 1.8;
/** nejrychlejší chůze při dohánění průvodce (m/s) */
const MAX_SPEED = 3;
const ACCEL = 3, SIDE_SPEED = 0.6;
/** v zástupu při výkladu stojí blíž, aby každý slyšel (m) */
const FILE_LEAD = 1.4, FILE_GAP = 0.9;
/** kdy průvodce stojí: tak dlouho (s) se nevzdálil od místa zastavení (m) */
const STILL_TIME = 0.9, STILL_DIST = 0.6;
const ARC_RADIUS = 1.9, ARC_GAP = 1.05;
/** osobní prostor (m) */
const APART = 0.55;
/** tak daleko od svého místa na stopě cíl na člověka počká (m) */
const OFF_PATH = 1.5;
/** odstup spojnice od rohu, aby o něj člověk nezavadil čelem (m) */
const SHOULDER = 0.18;
/** kdo tak dlouho (s) stojí za překážkou, jde po stopě průvodce i skrz ni */
const STUCK = 2;

const noise = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };

/** Místo `i`-tého z `n` lidí za průvodcem, `back` už s odstupem první řady. Lichý poslední se přidá k předchozí dvojici. */
export function guidedSlot(i: number, n: number, narrow = false): Slot {
  const slot = columnSlot(i, n, narrow);
  if (narrow) return { lat: 0, back: LEAD + slot.back + noise(i + 1) * 0.1 };
  const three = n >= 3 && n % 2 === 1 && i >= n - 3, row = three ? (n - 3) / 2 : Math.floor(i / 2);
  const lat = three ? (i === n - 1 ? 0 : i % 2 === 0 ? -ABREAST : ABREAST) : slot.lat;
  return { lat: lat + noise(i + 40) * 0.03, back: LEAD + row * ROW_GAP + noise(row + 1) * 0.06 + noise(i + 80) * 0.04 };
}

/** S kým jde vedle sebe; ve trojici se krajní dívá na prostředního. */
export function partnerOf(i: number, n: number): number {
  if (n < 2) return i;
  if (n % 2 === 1 && i >= n - 3) return i === n - 1 ? n - 3 : n - 1;
  return i ^ 1;
}

/** Dvojice se na sebe občas podívá, každá jindy: asi 2,5 s z každých 11 s. */
export function pairGlance(i: number, n: number, seconds: number): boolean {
  const pair = Math.min(i, partnerOf(i, n));
  return (((seconds + pair * 3.7) % 11) + 11) % 11 < 2.5;
}

/** Bod směrem k památce, na který se lidé podívají; hlava se otáčí jen za blízkým, tak je ve směru k ní nejvýš 30 m daleko. `ground` = výška země u průvodce. */
export function sightPoint(from: Spot, ground: number, look: Spot & { up: number }): Spot & { y: number } {
  const dx = look.x - from.x, dz = look.z - from.z, k = Math.min(1, 30 / Math.max(1, Math.hypot(dx, dz)));
  return { x: from.x + dx * k, y: ground + 1.6 + (look.up - 1.6) * k, z: from.z + dz * k };
}

/**
 * Pořadí na půlkruhu zleva doprava z pohledu skupiny: přední řada jde na kraje, zadní doprostřed, takže si lidé
 * nezkříží cestu. Vrací místo (0 až n − 1) pro každého člena.
 */
export function arcOrder(n: number): number[] {
  const left: number[] = [], right: number[] = [];
  for (let i = 0; i < n; i++) (i % 2 ? right : left).push(i);
  const order: number[] = [];
  [...left, ...right.reverse()].forEach((member, place) => { order[member] = place; });
  return order;
}

/** Úhel místa na oblouku od jeho středu (rad), kladný vpravo. */
export function arcAngle(place: number, n: number, radius: number): number {
  const step = n > 1 ? Math.min(ARC_GAP / radius, Math.PI / (n - 1)) : 0;
  return (place - (n - 1) / 2) * step;
}

export interface Walker extends Spot {
  heading: number;
  /** ušlá dráha po stopě průvodce (m) */
  s: number;
  lat: number;
  speed: number;
  /** místo v půlkruhu, dokud výklad trvá */
  stand: Spot | null;
  /** jak dlouho ho drží překážka (s) */
  stuck: number;
}

export interface GroupSpace {
  /** vejde se sem člověk: žádná zeď, sloupek, voda ani vozovka; `people` = nestojí tu ani nikdo cizí */
  clear(x: number, z: number, people?: boolean): boolean;
  /** dá se tam rovně dojít */
  open(ax: number, az: number, bx: number, bz: number): boolean;
  /** vytlačí postavu z pevné překážky */
  settle(x: number, z: number): Spot;
}

export function walker(x: number, z: number, heading = 0, s = 0): Walker {
  return { x, z, heading, s, lat: 0, speed: 0, stand: null, stuck: 0 };
}

/** Půlkruh kolem průvodce na straně, odkud skupina přišla (`dx`, `dz`). Kdo na své místo nedosáhne, má `null`. */
export function arcSpots(guide: Spot, dx: number, dz: number, n: number, space: GroupSpace): (Spot | null)[] {
  const len = Math.hypot(dx, dz), fx = len > 0.01 ? dx / len : 0, fz = len > 0.01 ? dz / len : 1;
  const radius = Math.max(ARC_RADIUS, (n - 1) * 0.85 / Math.PI);
  return arcOrder(n).map((place) => {
    const a = arcAngle(place, n, radius), c = Math.cos(a), s = Math.sin(a);
    // skupina přichází proti směru (fx, fz): vpravo pro ni je (fz, −fx)
    const ux = fx * c + fz * s, uz = fz * c - fx * s;
    for (const r of [radius, radius - 0.4, radius + 0.7]) {
      const x = guide.x + ux * r, z = guide.z + uz * r;
      if (space.clear(x, z, true) && space.open(guide.x, guide.z, x, z)) return { x, z };
    }
    return null;
  });
}

/** Je místo na trase (směr `dx`, `dz`) užší než `TIGHT`, nebo se v něm vedle sebe nevejdou? */
export function isTight(p: Spot, dx: number, dz: number, n: number, space: GroupSpace): boolean {
  if (n < 2) return false;
  const half = Math.max(TIGHT / 2, n % 2 === 1 ? ABREAST : 0);
  for (const side of [-half, half]) {
    if (!space.open(p.x, p.z, p.x - dz * side, p.z + dx * side)) return true;
    const lat = Math.sign(side) * (n % 2 === 1 ? ABREAST : ABREAST / 2);
    if (!space.clear(p.x - dz * lat, p.z + dx * lat)) return true;
  }
  return false;
}

/** Vede skupinu po stopě průvodce. Stopa a uložení zůstávají v misi, tady je jen pohyb. */
export class GuidedGroup {
  readonly walkers: Walker[] = [];
  narrow = false;
  standing = false;
  private tight: boolean[] = [];
  private cum: number[] = [0];
  private anchor: Spot = { x: 0, z: 0 };
  private still = 0;
  private stopAt = 0;

  constructor(private readonly space: GroupSpace) {}

  /** `trail` = stopa průvodce, `cursors` = body stopy, ke kterým členové právě jdou */
  start(people: readonly (Spot & { heading?: number })[], trail: readonly Spot[], cursors: readonly number[]): void {
    this.tight = [];
    this.measure(trail, trail[trail.length - 1]);
    this.walkers.length = 0;
    people.forEach((p, i) => this.walkers.push(walker(p.x, p.z, p.heading ?? 0, this.cum[Math.min(cursors[i], trail.length - 1)])));
    this.anchor = { ...trail[trail.length - 1] };
    this.still = 0;
    this.standing = this.narrow = false;
  }

  /** Bod stopy, ke kterému každý právě jde (pro uložení a zkracování stopy). */
  cursors(length: number): number[] {
    return this.walkers.map((w) => {
      let i = 0;
      while (i < length - 1 && this.cum[i] < w.s - 1e-6) i++;
      return i;
    });
  }

  /** Stopa přišla o `n` bodů na začátku. */
  dropped(n: number): void {
    if (n <= 0) return;
    const cut = this.cum[n];
    this.tight.splice(0, n);
    this.stopAt -= cut;
    for (const w of this.walkers) w.s = Math.max(0, w.s - cut);
    this.cum = this.cum.slice(n).map((c) => c - cut);
  }

  private measure(trail: readonly Spot[], guide: Spot): number {
    this.cum.length = 1;
    this.cum[0] = 0;
    for (let i = 1; i <= trail.length; i++) {
      const a = trail[i - 1], b = i < trail.length ? trail[i] : guide;
      this.cum.push(this.cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
    }
    return this.cum[trail.length];
  }

  private at(trail: readonly Spot[], guide: Spot, s: number): Spot {
    let i = 1;
    while (i < trail.length && this.cum[i] < s) i++;
    const a = trail[i - 1], b = i < trail.length ? trail[i] : guide, len = this.cum[i] - this.cum[i - 1];
    const k = len > 1e-6 ? Math.max(0, Math.min(1, (s - this.cum[i - 1]) / len)) : 0;
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  }

  update(dt: number, guide: Spot, guideSpeed: number, trail: readonly Spot[]): void {
    const n = this.walkers.length;
    if (!n || !(dt > 0)) return;
    const total = this.measure(trail, guide);
    // šířka se měří jednou u každého nového bodu stopy
    for (let i = this.tight.length; i < trail.length; i++) {
      const a = trail[Math.max(0, i - 1)], b = i ? trail[i] : trail[1] ?? guide, len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1e-6) { if (i) this.tight.push(this.tight[i - 1]); else break; }
      else this.tight.push(isTight(trail[i], (b.x - a.x) / len, (b.z - a.z) / len, n, this.space));
    }
    const last = Math.min(...this.walkers.map((w) => w.s));
    this.narrow = this.tight.some((t, i) => t && this.cum[i] >= last - 0.5);
    this.stop(dt, guide, total, trail);

    for (let i = 0; i < n; i++) this.step(i, dt, guide, guideSpeed, trail, total);
  }

  private stop(dt: number, guide: Spot, total: number, trail: readonly Spot[]): void {
    const { walkers } = this, dx = guide.x - this.anchor.x, dz = guide.z - this.anchor.z;
    if (Math.hypot(dx, dz) > STILL_DIST) {
      if (this.standing) for (const w of walkers) {
        if (!w.stand) continue;
        // když průvodce projde skupinou zpátky, čeká, až bude před ní; jinak vyjde hned za ním
        const through = dx * (w.x - this.anchor.x) + dz * (w.z - this.anchor.z) > 0;
        w.s = through ? this.stopAt : Math.max(0, this.stopAt - LEAD);
        // naváže na bod stopy, na který z půlkruhu dohlédne, ne na bod za zdí
        for (let s = w.s; s >= 0; s -= 0.25) if (this.fits(w, this.at(trail, guide, s))) { w.s = s; break; }
        w.stand = null;
      }
      this.standing = false;
      this.still = 0;
      this.anchor = { x: guide.x, z: guide.z };
      return;
    }
    this.still += dt;
    if (this.standing || this.still < STILL_TIME) return;
    // půlkruh až když dojde i poslední řada
    const cx = walkers.reduce((a, w) => a + w.x, 0) / walkers.length - guide.x, cz = walkers.reduce((a, w) => a + w.z, 0) / walkers.length - guide.z;
    if (walkers.some((w) => Math.hypot(w.x - guide.x, w.z - guide.z) > LEAD + ROW_GAP * walkers.length)) return;
    this.standing = true;
    this.stopAt = total;
    arcSpots(guide, cx, cz, walkers.length, this.space).forEach((spot, i) => {
      const w = walkers[i];
      w.stand = spot && this.space.open(w.x, w.z, spot.x, spot.z) ? spot : null;
    });
  }

  private fits(a: Spot, b: Spot): boolean {
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    if (d < 1e-6) return true;
    const x = -dz / d * SHOULDER, z = dx / d * SHOULDER;
    return this.space.open(a.x + x, a.z + z, b.x + x, b.z + z) && this.space.open(a.x - x, a.z - z, b.x - x, b.z - z);
  }

  private step(i: number, dt: number, guide: Spot, guideSpeed: number, trail: readonly Spot[], total: number): void {
    const { walkers } = this, w = walkers[i], n = walkers.length;
    let tx = w.x, tz = w.z, ahead = 0, blocked = false;
    if (w.stand) { tx = w.stand.x; tz = w.stand.z; }
    else {
      const slot = guidedSlot(i, n, this.narrow);
      const gap = total - (this.standing ? FILE_LEAD + i * FILE_GAP : slot.back) - w.s;
      const lat = this.standing ? 0 : slot.lat, side = SIDE_SPEED * dt;
      const path = this.at(trail, guide, w.s);
      if (gap > 0) {
        // koho drží překážka, tomu cíl po stopě neuteče za roh
        if (Math.hypot(path.x - w.x, path.z - w.z) < OFF_PATH) w.s += ahead = Math.min(MAX_SPEED * dt, followStep(gap, Math.max(guideSpeed, Math.min(1.5, gap)), dt));
        w.lat += Math.max(-side, Math.min(side, lat - w.lat));
      } else if (this.standing) w.lat += Math.max(-side, Math.min(side, lat - w.lat));
      // průvodce už stojí a cíl po stopě došel na místo, ale člověk zůstal kus za ním
      const late = !this.standing && w.s > 0 && this.still >= STILL_TIME && Math.hypot(path.x - w.x, path.z - w.z) > 0.3 + Math.abs(w.lat);
      if (gap > 0 || late || w.speed > 0.05) {
        const p = this.at(trail, guide, w.s), a = this.at(trail, guide, w.s - 0.7), b = this.at(trail, guide, w.s + 0.7);
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
        tx = p.x; tz = p.z;
        if (len > 1e-6) { tx -= dz / len * w.lat; tz += dx / len * w.lat; }
        blocked = gap > 0 && !this.fits(w, { x: tx, z: tz });
        // za roh nemíří přes zeď: jde po stopě průvodce k poslednímu místu, kam se rovně vejde, nebo aspoň o kousek dál po ní
        if (blocked) for (let s = w.s, t: Spot = { x: tx, z: tz }, next: Spot = t; s > w.s - 3 * OFF_PATH; next = t, t = this.at(trail, guide, s -= 0.25)) {
          const here = Math.hypot(t.x - w.x, t.z - w.z) < 0.15;
          if (here || this.fits(w, t)) { ({ x: tx, z: tz } = here ? next : t); break; }
        }
      }
    }
    // odstup od ostatních a od průvodce, který jde skrz skupinu
    let px = 0, pz = 0;
    const away = (o: Spot, r: number) => {
      const dx = w.x - o.x, dz = w.z - o.z, d = Math.hypot(dx, dz);
      if (d < r && d > 1e-6) { px += dx / d * (r - d); pz += dz / d * (r - d); }
    };
    for (const o of walkers) if (o !== w) away(o, APART);
    away(guide, 0.8);
    tx += px; tz += pz;
    const dx = tx - w.x, dz = tz - w.z, d = Math.hypot(dx, dz);
    // za jdoucím cílem jde jeho tempem a zbytek dorovná plynule, takže nohy necukají při žádné délce snímku
    const want = w.stand ? (d < 0.03 ? 0 : Math.max(0.4, Math.min(1.3, d * 1.6))) : ahead > 0 ? ahead / dt + Math.max(0, d - ahead) * 3 : d < 0.03 ? 0 : Math.max(0.4, d * 3);
    w.speed += Math.max(-2 * ACCEL * dt, Math.min(ACCEL * dt, Math.min(MAX_SPEED, want) - w.speed));
    const x = w.x, z = w.z;
    if (w.speed > 0 && d > 1e-6) {
      const go = Math.min(d, w.speed * dt), to = { x: w.x + dx / d * go, z: w.z + dz / d * go }, next = w.stuck > STUCK ? to : this.space.settle(to.x, to.z);
      w.x = next.x; w.z = next.z;
    }
    const moved = Math.hypot(w.x - x, w.z - z);
    w.speed = Math.min(w.speed, moved / dt);
    w.stuck = !blocked ? 0 : w.stuck > STUCK || w.speed < 0.3 ? w.stuck + dt : w.stuck;
    if (w.speed > 0.25) w.heading = Math.atan2(w.x - x, w.z - z);
    else if (Math.hypot(guide.x - w.x, guide.z - w.z) > 0.2) w.heading = Math.atan2(guide.x - w.x, guide.z - w.z);
  }
}
