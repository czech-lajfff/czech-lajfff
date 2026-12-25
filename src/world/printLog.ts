// Stopy ve sněhu a v mokré hlíně (#1408): kdo kudy prošel nebo projel. Čistá logika bez three.js; do textury je kreslí
// `ultra/printMap.ts`. Záznam drží otisky i mimo dohled, takže po návratu na místo stopy v okolí zůstanou.

/** `trod` = udusaný sníh bez tvaru podrážky, tam kudy prošlo hodně lidí; `ski` = hladká rýha lyže, `hole` = vpich hole s kruhem od košíčku */
export const PRINT = { boot: 0, tyre: 1, paw: 2, trod: 3, ski: 4, hole: 5 } as const;
export type PrintKind = (typeof PRINT)[keyof typeof PRINT];
/** x, z, směr (rad, 0 = +z), délka, šířka, druh, strana (−1 levá, 1 pravá; co je nad 1, je ujetá pata), hodnota `cover` při vzniku, vrstva a výška mostovky */
export const PRINT_FIELDS = 10;
/** kde otisk leží: na zemi, na mostovce, nebo na zemi pod mostem; `deck` = výška mostovky v tom místě */
export interface PrintLayer { side: 0 | 1 | -1; deck: number }
export const GROUND_LAYER: PrintLayer = { side: 0, deck: 0 };

/** jeden krok chodce nebo zvířete */
export interface Step { x: number; z: number; angle: number; len: number; paw: boolean; layer: PrintLayer }

const BOOTS = 6000, TYRES = 5000, PAST = 48000;
/** víc než tolik metrů za snímek není krok, ale přenesení na jiné místo */
const JUMP = 3;
/** delší stání se do rychlosti prvního kroku nepočítá (s) */
const IDLE = 0.25;
/** po této době klidu (s) má stojící postava otisky pod nohama */
const STAND = 0.4;
/** kolo klade stopu po takto dlouhých dílech; v zatáčce po kratších, aby se oblouk nelámal */
const TYRE_STEP = 1.4, TYRE_BEND = 0.35, TYRE_ANGLE = 0.06;
/** lyže za botou je dlouhá 0,77 m: delší díl by za její patkou nechal mezeru */
const SKI_STEP = 0.6;

/** kruhová paměť otisků jednoho druhu: nejstarší přepíše nový */
export class PrintRing {
  readonly data: Float32Array;
  /** kolik otisků vzniklo celkem; poslední má pořadí `total − 1` */
  total = 0;
  /** kolikrát se záznam vyprázdnil: co z něj bylo nakreslené, už neplatí */
  cleared = 0;
  constructor(readonly capacity: number) { this.data = new Float32Array(capacity * PRINT_FIELDS); }
  get size(): number { return Math.min(this.total, this.capacity); }
  clear(): void { this.total = 0; this.cleared++; }
  push(x: number, z: number, angle: number, len: number, wid: number, kind: PrintKind, side: number, cover: number, layer: PrintLayer = GROUND_LAYER): void {
    const o = (this.total++ % this.capacity) * PRINT_FIELDS, d = this.data;
    d[o] = x; d[o + 1] = z; d[o + 2] = angle; d[o + 3] = len; d[o + 4] = wid; d[o + 5] = kind; d[o + 6] = side; d[o + 7] = cover; d[o + 8] = layer.side; d[o + 9] = layer.deck;
  }
}

interface Walker { x: number; z: number; left: number; side: number; seen: number; /** čas od posledního započítaného posunu (s) */ time: number; /** jak dlouho stojí (s); záporné = otisky stání už má */ still: number }
interface Wheel { x: number; z: number; angle: number; seen: number }

/** délka kroku (m) podle rychlosti chůze (m/s) */
export const stride = (speed: number): number => Math.min(1.5, 0.45 + 0.2 * speed);

export class PrintLog {
  readonly boots = new PrintRing(BOOTS);
  readonly tyres = new PrintRing(TYRES);
  /** stopy z doby před příchodem hráče (`trodden.ts`) */
  readonly past = new PrintRing(PAST);
  /** kolik nového sněhu (nebo deště) už napadlo; starší otisky podle toho mizí */
  cover = 0;
  /** zavolá se za každý krok (odletující sníh); stání ani kola se nepočítají */
  onStep: ((s: Step) => void) | null = null;
  /** kroky se hlásí, ale otisky nevznikají (sucho s listím, první kapky deště) */
  quiet = false;
  private walkers = new Map<unknown, Walker>();
  private wheels = new Map<unknown, [Wheel, Wheel]>();
  private frame = 0;

  clear(): void { this.boots.clear(); this.tyres.clear(); this.past.clear(); this.cover = 0; this.walkers.clear(); this.wheels.clear(); }

  /** jednou za snímek; zapomene chodce a auta, kteří zmizeli */
  tick(): void {
    if (++this.frame % 300) return;
    for (const [k, w] of this.walkers) if (this.frame - w.seen > 300) this.walkers.delete(k);
    for (const [k, w] of this.wheels) if (this.frame - w[0].seen > 300) this.wheels.delete(k);
  }

  /** poloha chodce, zvířete nebo hráče v tomto snímku; otisky klade po krocích střídavě vlevo a vpravo */
  walk(key: unknown, x: number, z: number, dt: number, size = 1, paw = false, layer = GROUND_LAYER, pawStep = 0.22): void {
    let w = this.walkers.get(key);
    if (!w) { this.walkers.set(key, w = { x, z, left: 0.2, side: 1, seen: this.frame, time: 0, still: 0 }); return; }
    const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz), gone = this.frame - w.seen > 2;
    w.seen = this.frame;
    if (d > JUMP || gone) { w.x = x; w.z = z; w.time = 0; return; }
    // drobné přešlapování na místě stopu neudělá; posun se sčítá i s časem, aby délka kroku nezávisela na FPS
    w.time = Math.min(w.time + dt, IDLE);
    if (d < 0.02) return;
    const angle = Math.atan2(dx, dz), step = paw ? pawStep : stride(d / Math.max(w.time, 1e-3)) * size, fx = dx / d, fz = dz / d;
    let at = w.left;
    for (; at <= d; at += step) {
      const off = (paw ? 0.05 : 0.095) * w.side * size, turn = paw ? 0 : 0.1 * w.side;
      // vpravo od směru chůze je (−cos, sin): osa x míří na východ, z na jih
      if (!this.quiet) this.boots.push(w.x + fx * at - fz * off, w.z + fz * at + fx * off, angle - turn, (paw ? 0.075 : 0.3) * size, (paw ? 0.065 : 0.108) * size, paw ? PRINT.paw : PRINT.boot, w.side, this.cover, layer);
      this.onStep?.({ x: w.x + fx * at, z: w.z + fz * at, angle, len: (paw ? 0.075 : 0.3) * size, paw, layer });
      w.side = -w.side;
    }
    w.left = at - d; w.x = x; w.z = z; w.time = 0; w.still = 0;
  }

  /** postava stojí nebo sedí (`ahead` = chodidla před tělem); po chvilce klidu má pod nohama jeden pár otisků */
  stand(key: unknown, x: number, z: number, heading: number, dt: number, size = 1, ahead = 0, layer = GROUND_LAYER): void {
    let w = this.walkers.get(key);
    if (!w) this.walkers.set(key, w = { x, z, left: 0.2, side: 1, seen: this.frame, time: 0, still: 0 });
    const moved = Math.hypot(x - w.x, z - w.z);
    w.seen = this.frame; w.time = 0;
    if (moved > 0.02) { w.x = x; w.z = z; w.still = 0; return; }
    if (w.still < 0 || (w.still += dt) < STAND) return;
    w.still = -1;
    const fx = Math.sin(heading), fz = Math.cos(heading);
    if (!this.quiet) for (const s of [-1, 1]) this.boots.push(x + fx * ahead - fz * 0.11 * s * size, z + fz * ahead + fx * 0.11 * s * size, heading - 0.16 * s, 0.3 * size, 0.108 * size, PRINT.boot, s, this.cover, layer);
  }

  /** přetržená stopa: skok, jízda, plavání */
  lift(key: unknown): void { this.walkers.delete(key); this.wheels.delete(key); }

  /** dvě kola jedné nápravy nebo dvě lyže (u kola a koloběžky `track` = 0, jediná stopa) */
  drive(key: unknown, x: number, z: number, heading: number, axle: number, track: number, width: number, layer = GROUND_LAYER, kind: PrintKind = PRINT.tyre): void {
    const long = kind === PRINT.ski ? SKI_STEP : TYRE_STEP, bx = x + Math.sin(heading) * axle, bz = z + Math.cos(heading) * axle, rx = -Math.cos(heading) * track / 2, rz = Math.sin(heading) * track / 2;
    let pair = this.wheels.get(key);
    if (!pair) {
      this.wheels.set(key, pair = [-1, 1].map((s) => ({ x: bx + rx * s, z: bz + rz * s, angle: heading, seen: this.frame })) as [Wheel, Wheel]);
      return;
    }
    const gone = this.frame - pair[0].seen > 2;
    pair.forEach((w, i) => {
      w.seen = this.frame;
      if (i && !track) return;
      const s = i ? 1 : -1, nx = bx + rx * s, nz = bz + rz * s, dx = nx - w.x, dz = nz - w.z, d = Math.hypot(dx, dz);
      if (d > JUMP * 2 || gone) { w.x = nx; w.z = nz; w.angle = heading; return; }
      const bend = Math.abs(Math.atan2(Math.sin(heading - w.angle), Math.cos(heading - w.angle)));
      if (d < TYRE_BEND || (d < long && bend < TYRE_ANGLE)) return;
      this.tyres.push((w.x + nx) / 2, (w.z + nz) / 2, Math.atan2(dx, dz), d, width, kind, s, this.cover, layer);
      w.x = nx; w.z = nz; w.angle = heading;
    });
  }
}
