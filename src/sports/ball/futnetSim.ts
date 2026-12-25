// Nohejbal dvojic a trojic podle pravidel ČNS (platných od 8. 3. 2015): hřiště 18 × 9 m, síť 110 cm, nejvýš tři dotyky,
// mezi dotyky jeden dopad a nejvýš dva dopady za akci, set do 10 bodů bez rozdílu, zápas na dva vítězné sety.
import { sideOf } from './matchPose';
import { clamp, gesture, lingers, other, runTo, seeded, separate, type Athlete, type HumanInput, type MatchBall, type Side, type Vec3 } from './matchTypes';

export const FUTNET = { radius: 0.11, mass: 0.41, restitution: 0.74, net: 1.1, serveLine: 2.55, touches: 3, points: 10, sets: 2 } as const;
const G = 9.81, RUN = 5.6, REACH = 0.95;

export type Fault = 'out' | 'net' | 'bounce' | 'touches' | 'ground' | 'serve' | 'around';
export type FutnetPhase = 'serve' | 'rally' | 'point' | 'over';
interface Plan { who: Athlete; t: number; x: number; y: number; z: number }

/** Domácí (0) hrají na záporné polovině a útočí ke kladnému z. */
export const ownSign = (s: Side): 1 | -1 => s === 0 ? -1 : 1;

export class FutnetSim {
  readonly athletes: Athlete[] = [];
  readonly points: [number, number] = [0, 0];
  readonly sets: [number, number] = [0, 0];
  readonly stats = { rallies: 0, touches: 0, longest: 0, faults: {} as Partial<Record<Fault, number>> };
  phase: FutnetPhase = 'serve';
  server: Side = 0;
  /** strana, která je na řadě, a počet jejích dotyků a dopadů v této akci */
  turn: Side = 0;
  touches = 0;
  bounces = 0;
  lastFault: Fault | null = null;
  lastWinner: Side | null = null;
  plan: Plan | null = null;
  private consecutive = 0;
  private toucher: Athlete | null = null;
  private lastSide: Side = 0;
  private grounded = false;
  private serveLive = false;
  private wait = 1.2;
  private order: [number, number] = [0, 0];
  private crossings = 0;
  private want: { kind: 'over' | 'pass'; left: number; input: HumanInput } | null = null;
  private prev: Vec3 = { x: 0, y: 0, z: 0 };
  private prevVy = 0;
  private readonly L: number;
  private readonly W: number;
  private readonly rnd: () => number;

  constructor(readonly width: number, readonly length: number, readonly perSide: 2 | 3, readonly ball: MatchBall, seed: number, human = true) {
    this.rnd = seeded(seed); this.L = length / 2; this.W = width / 2;
    for (const side of [0, 1] as const) for (let slot = 0; slot < perSide; slot++) {
      const at = this.base(side, slot);
      this.athletes.push({ side, slot, keeper: false, human: human && side === 0 && slot === 0, x: at.x, z: at.z,
        heading: side === 0 ? 0 : Math.PI, speed: 0, gesture: 'none', gestureLeft: 0, gestureTotal: 0, touch: { y: 0, side: 0, power: 0 } });
    }
    this.readyServe(0);
  }

  get human(): Athlete | null { return this.athletes.find((a) => a.human) ?? null; }
  get serving(): Athlete { return this.athletes.find((a) => a.side === this.server && a.slot === this.order[this.server] % this.perSide)!; }
  get humanServes(): boolean { return this.phase === 'serve' && this.serving.human; }
  /** člověk má jít na míč (značka na zemi) */
  get humanPlan(): Readonly<Plan> | null { return this.plan?.who.human ? this.plan : null; }
  get winner(): Side | null { return this.sets[0] >= FUTNET.sets ? 0 : this.sets[1] >= FUTNET.sets ? 1 : null; }

  base(side: Side, slot: number): { x: number; z: number } {
    const s = ownSign(side), w = this.W * 0.5;
    const at = this.perSide === 2 ? [[-w, 0.6], [w, 0.6]] : [[-w, 0.68], [w, 0.68], [0, 0.32]];
    return { x: at[slot][0], z: s * at[slot][1] * this.L };
  }

  private readyServe(side: Side): void {
    this.phase = 'serve'; this.server = this.turn = this.lastSide = side; this.wait = 1.1 + this.rnd() * 0.5;
    this.touches = this.bounces = this.consecutive = this.crossings = 0; this.toucher = null; this.plan = null;
    this.grounded = this.serveLive = false; this.want = null;
  }

  step(dt: number, input: HumanInput): void {
    if (dt <= 0) return;
    for (const a of this.athletes) if (a.gestureLeft > 0 && (a.gestureLeft -= dt) <= 0) a.gesture = 'none';
    if (input.primary) this.want = { kind: 'over', left: 0.38, input: { ...input } };
    else if (input.secondary) this.want = { kind: 'pass', left: 0.38, input: { ...input } };
    else if (this.want && (this.want.left -= dt) <= 0) this.want = null;
    if (this.phase === 'serve') this.stepServe(dt);
    else if (this.phase === 'rally') this.stepRally(dt);
    else {
      for (const a of this.athletes) { const at = lingers(a) ? a : this.base(a.side, a.slot); runTo(a, at.x, at.z, 2.4, dt, { x: 0, z: 0 }); }
      if (this.phase === 'point' && (this.wait -= dt) <= 0) this.readyServe(this.server);
    }
    separate(this.athletes, 0.7);
    this.prev = { ...this.ball.p }; this.prevVy = this.ball.v.y;
  }

  private stepServe(dt: number): void {
    const s = ownSign(this.server), who = this.serving, b = this.ball;
    for (const a of this.athletes) {
      const at = a === who ? { x: clamp(this.base(a.side, a.slot).x, -this.W + 0.6, this.W - 0.6), z: s * (this.L + 0.55) } : this.base(a.side, a.slot);
      runTo(a, at.x, at.z, 3.6, dt, { x: 0, z: 0 });
    }
    // Míč drží podávající před sebou v ruce a pustí si jej na nohu.
    b.p.x = who.x + Math.sin(who.heading) * 0.38; b.p.z = who.z + Math.cos(who.heading) * 0.38; b.p.y = 0.85;
    b.v.x = b.v.y = b.v.z = 0; b.dirty = true;
    this.wait -= dt;
    const behind = s * who.z > this.L - 0.05 && Math.abs(who.x) <= this.W + 0.2;
    if (!behind || (who.human ? !this.want : this.wait > 0)) return;
    b.p.y = 0.5;
    let tx: number, tz: number;
    const deep = this.L - FUTNET.serveLine;
    if (who.human) {
      const aim = this.want!.input.aim, dir = Math.cos(aim) * -s;
      tz = -s * deep * (0.52 + 0.4 * clamp(this.want!.input.power, 0, 1));
      tx = dir > 0.25 ? clamp(who.x + Math.tan(aim) * (tz - who.z), -this.W - 0.8, this.W + 0.8) : 0;
      if (Math.abs(tx) < this.W + 0.3) tx = clamp(tx, -this.W + 0.35, this.W - 0.35);
    } else {
      tx = (this.rnd() - 0.5) * 2 * (this.W - 0.7); tz = -s * deep * (0.55 + this.rnd() * 0.36);
      if (this.rnd() < 0.06) tz = -s * (deep + 0.6);
    }
    this.want = null; this.phase = 'rally'; this.serveLive = true; this.touches = FUTNET.touches; this.stats.rallies++;
    this.strike(who, tx, tz, 15);
  }

  /** Dráha z místa míče na cíl na zemi: co nejrychleji, ale vždy s rezervou nad sítí. */
  private strike(a: Athlete, tx: number, tz: number, speed: number, high = 0): void {
    const b = this.ball, d = Math.hypot(tx - b.p.x, tz - b.p.z), r = FUTNET.radius;
    let T = Math.max(high, d / speed, 0.2);
    if (b.p.z * tz < 0) {
      const f = Math.abs(b.p.z) / Math.abs(tz - b.p.z);
      for (let i = 0; i < 80; i++, T += 0.03) {
        const vy = (r - b.p.y) / T + G * T / 2, tn = f * T;
        if (b.p.y + vy * tn - G * tn * tn / 2 > FUTNET.net + r + 0.12) break;
      }
    }
    b.v.x = (tx - b.p.x) / T; b.v.z = (tz - b.p.z) / T; b.v.y = (r - b.p.y) / T + G * T / 2; b.dirty = true;
    this.toucher = a; this.lastSide = a.side; this.consecutive = 0; this.grounded = false; this.plan = null;
    this.stats.touches++;
    if (!a.human) a.heading = Math.atan2(tx - a.x, tz - a.z);
    gesture(a, b.p.y > 1.35 ? 'header' : 'kick', 0.38, { y: Math.max(0.3, b.p.y), side: sideOf(a, b.p.x, b.p.z), power: clamp(d / T / 15, 0.2, 1) });
  }

  private stepRally(dt: number): void {
    const b = this.ball;
    if (this.crossNet()) return;
    if (b.v.y > this.prevVy + 0.9 && b.p.y < 0.75 && !b.dirty && this.landed(dt)) return;
    if (b.p.y < -1 || !Number.isFinite(b.p.x + b.p.y + b.p.z)) { this.fault(this.consecutive ? this.turn : this.lastSide, 'out'); return; }
    if (this.humanTouch()) return;
    if (this.plan) {
      this.plan.t -= dt;
      const p = this.plan;
      if (!p.who.human && p.t <= 0.02) {
        const d = Math.hypot(p.who.x - b.p.x, p.who.z - b.p.z);
        if (d < REACH && b.p.y < 2.15) { this.aiTouch(p.who); return; }
        if (p.t < -0.12) this.plan = null;
      } else if (p.who.human && p.t < -0.3) this.plan = null;
    } else if (!this.serveLive || this.turn !== this.server) this.makePlan();
    for (const a of this.athletes) {
      if (this.plan?.who === a) {
        const s = ownSign(a.side);
        runTo(a, this.plan.x, this.plan.z + s * 0.3, RUN, dt, b.p);
      } else {
        const at = this.base(a.side, a.slot), mine = a.side === this.turn && this.touches > 0;
        runTo(a, at.x * (mine ? 0.8 : 1), at.z * (mine ? 0.72 : 1), 4, dt, b.p);
      }
    }
    // Vedená postava stojí před sítí; simulace ji neposouvá, přešlap přes střed je chyba.
  }

  private crossNet(): boolean {
    const b = this.ball, p = this.prev;
    if (p.z * b.p.z > 0 || p.z === b.p.z) return false;
    const f = Math.abs(p.z) / Math.abs(b.p.z - p.z), x = p.x + (b.p.x - p.x) * f, y = p.y + (b.p.y - p.y) * f;
    const from: Side = p.z < 0 ? 0 : 1;
    if (Math.abs(x) > this.W + 0.15) { this.fault(this.lastSide, 'around'); return true; }
    if (y < FUTNET.net + FUTNET.radius * 0.6) {
      const s = ownSign(from);
      b.p.x = x; b.p.y = y; b.p.z = s * 0.2; b.v.z = s * Math.min(1.4, Math.abs(b.v.z) * 0.12); b.v.x *= 0.3; b.v.y = Math.min(b.v.y, 0.4); b.dirty = true;
      if (this.serveLive || this.touches >= FUTNET.touches) { this.fault(from, 'net'); return true; }
      this.plan = null; this.prev = { ...b.p };
      return false;
    }
    if (this.grounded) { this.fault(from, 'ground'); return true; }
    this.turn = other(from); this.touches = this.bounces = this.consecutive = 0; this.toucher = null; this.plan = null;
    this.crossings++; this.stats.longest = Math.max(this.stats.longest, this.crossings);
    return false;
  }

  private landed(dt: number): boolean {
    const b = this.ball, back = Math.min(dt, Math.max(0, (b.p.y - FUTNET.radius) / Math.max(1, b.v.y)));
    const x = b.p.x - b.v.x * back, z = b.p.z - b.v.z * back, r = FUTNET.radius;
    const inside = Math.abs(x) <= this.W + r && Math.abs(z) <= this.L + r, side: Side = z < 0 ? 0 : 1;
    if (this.serveLive) {
      if (!inside || side === this.server || Math.abs(z) > this.L - FUTNET.serveLine + r) { this.fault(this.server, 'serve'); return true; }
      this.serveLive = false;
    }
    if (!inside || side !== this.turn) { this.fault(this.consecutive ? this.turn : this.lastSide, this.consecutive ? 'bounce' : 'out'); return true; }
    this.consecutive++; this.bounces++; this.grounded = true; this.plan = null;
    if (this.touches >= FUTNET.touches) { this.fault(this.turn, 'touches'); return true; }
    if (this.consecutive > 1 || this.bounces > 2) { this.fault(this.turn, 'bounce'); return true; }
    return false;
  }

  /** Předpověď dráhy s jedním dopadem a nejlepší hráč pro příští dotyk. */
  private makePlan(): void {
    if (this.touches >= FUTNET.touches) return;
    const s = ownSign(this.turn), p = { ...this.ball.p }, v = { ...this.ball.v }, h = 0.03;
    const mates = this.athletes.filter((a) => a.side === this.turn && a !== this.toucher);
    let ground = this.consecutive, total = this.bounces, best: Plan | null = null, bestCost = Infinity;
    for (let t = h; t < 2.8; t += h) {
      v.y -= G * h; p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;
      if (p.y < FUTNET.radius && v.y < 0) {
        if (++ground > 1 || ++total > 2) break;
        // Míč, který dopadne za čáru, se nechává být: bod je náš.
        if (Math.abs(p.x) > this.W + 0.3 || Math.abs(p.z) > this.L + 0.3) { if (this.lastSide !== this.turn) return; break; }
        p.y = FUTNET.radius; v.y *= -FUTNET.restitution; v.x *= 0.78; v.z *= 0.78;
      }
      if (s * p.z < 0.3 || p.y < 0.28 || p.y > 1.95) continue;
      const attack = this.touches === 2;
      const height = attack ? Math.abs(p.y - 1.55) * 0.35 + s * p.z * 0.07 : Math.abs(p.y - 0.7) * 0.45;
      for (const a of mates) {
        const need = Math.max(0, Math.hypot(p.x - a.x, p.z + s * 0.3 - a.z) - 0.45) / (RUN * 0.86) + 0.1;
        const late = Math.max(0, need - t);
        const cost = late * 8 + height + t * 0.22 + Math.hypot(p.x - a.x, p.z - a.z) * 0.12 - (ground > 0 && !attack ? 0.25 : 0);
        if (cost < bestCost) { bestCost = cost; best = { who: a, t, x: p.x, y: p.y, z: p.z }; }
      }
    }
    this.plan = best;
  }

  private spot(a: Athlete): { x: number; z: number } {
    // Přihrávka k síti na spoluhráče, který může hrát dál.
    const s = ownSign(a.side), mates = this.athletes.filter((m) => m.side === a.side && m !== a);
    const m = mates.reduce((p, q) => Math.abs(p.z) < Math.abs(q.z) ? p : q), last = this.touches >= 1;
    return { x: clamp(m.x * 0.7 + (this.rnd() - 0.5) * 1.2, -this.W + 0.8, this.W - 0.8), z: s * (last ? 1.5 + this.rnd() * 0.7 : 2.8 + this.rnd()) };
  }

  private aiTouch(a: Athlete): void {
    const s = ownSign(a.side), n = ++this.touches, pace = Math.hypot(this.ball.v.x, this.ball.v.y, this.ball.v.z);
    if (n === 3 || (n === 2 && this.rnd() < 0.16)) { this.attack(a); return; }
    const at = this.spot(a), miss = 0.25 + pace * 0.045;
    // Tvrdý míč se občas odrazí špatně; bez toho by výměna nikdy neskončila.
    const wild = this.rnd() < 0.02 + pace * 0.007 ? 3.2 : 1;
    this.strike(a, at.x + (this.rnd() - 0.5) * 2 * miss * wild, at.z + s * (this.rnd() - 0.3) * miss * wild, 5, n === 1 ? 1.15 : 1.25);
  }

  private attack(a: Athlete): void {
    const s = ownSign(a.side), foes = this.athletes.filter((f) => f.side !== a.side);
    let x = 0, z = 0, gap = -1;
    for (let i = 0; i < 7; i++) {
      const tx = (this.rnd() - 0.5) * 2 * (this.W - 0.55), tz = -s * (2.2 + this.rnd() * (this.L - 2.9));
      const d = Math.min(...foes.map((f) => Math.hypot(f.x - tx, f.z - tz)));
      if (d > gap) { gap = d; x = tx; z = tz; }
    }
    // Riskantní smeč blízko čáry občas skončí v autu nebo v síti.
    const err = this.rnd() < 0.2 ? 4.2 : 1.1;
    this.strike(a, x + (this.rnd() - 0.5) * err, z + (this.rnd() - 0.5) * err * 1.3, 12.5 + this.rnd() * 3);
  }

  private humanTouch(): boolean {
    const h = this.human, b = this.ball, w = this.want;
    if (!h || !w || this.turn !== h.side || this.toucher === h || this.touches >= FUTNET.touches || this.serveLive && this.server === h.side) return false;
    const s = ownSign(h.side);
    if (Math.hypot(h.x - b.p.x, h.z - b.p.z) > REACH + 0.15 || b.p.y > 2.15 || s * b.p.z < 0.05) return false;
    this.want = null; this.serveLive = false; this.touches++;
    if (w.kind === 'pass' && this.touches < FUTNET.touches) {
      const at = this.spot(h);
      this.strike(h, at.x, at.z, 5, 1.2);
      return true;
    }
    const aim = w.input.aim, power = clamp(w.input.power, 0, 1), tz = -s * (2.6 + power * (this.L - 3.2));
    let tx = Math.cos(aim) * -s > 0.2 ? b.p.x + Math.tan(aim) * (tz - b.p.z) : b.p.x * 0.5;
    if (Math.abs(tx) < this.W + 0.8) tx = clamp(tx, -this.W + 0.3, this.W - 0.3);
    this.strike(h, tx, tz, 9 + power * 6);
    return true;
  }

  private fault(loser: Side, why: Fault): void {
    const win = other(loser);
    this.stats.faults[why] = (this.stats.faults[why] ?? 0) + 1;
    this.lastFault = why; this.lastWinner = win; this.plan = null; this.want = null; this.serveLive = false;
    this.points[win]++; this.server = win; this.order[win]++;
    this.phase = 'point'; this.wait = 1.7;
    for (const a of this.athletes) if (a.side === win) gesture(a, 'cheer', 1.2);
    if (this.points[win] < FUTNET.points) return;
    this.sets[win]++;
    if (this.sets[win] >= FUTNET.sets) { this.phase = 'over'; for (const a of this.athletes) gesture(a, a.side === win ? 'cheer' : 'sad', 6); return; }
    this.points[0] = this.points[1] = 0; this.wait = 3.2;
    // Zahajovací podání se po setech střídá.
    this.server = (this.sets[0] + this.sets[1]) % 2 as Side;
  }
}
