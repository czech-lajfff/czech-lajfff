// Malá kopaná bez vykreslování: pravidla, rozestavení, přihrávky, střely, brankáři. Míč počítá fyzika mimo tento modul.
import { clamp, gesture, lingers, other, react, runTo, seeded, separate, type Athlete, type HumanInput, type MatchBall, type Side } from './matchTypes';
import { sideOf } from './matchPose';

/** Míč velikosti 5 (obvod 68–70 cm, 410–450 g). */
export const FOOTBALL = { radius: 0.11, mass: 0.43, restitution: 0.62 } as const;
export const GOAL = { half: 1.5, height: 2 } as const;
const ROLL_DECEL = 1.9, CONTROL = 0.85, KEEP_OFF = 3;
const RUN = 5.6, JOG = 3.6;

export interface FootballRules { goals: number | null; seconds: number | null }
export type FootballPhase = 'restart' | 'play' | 'goal' | 'over';
export type RestartKind = 'kickoff' | 'kickin' | 'corner' | 'goalkick';
export interface FootballStats { passes: [number, number]; completed: [number, number]; shots: [number, number]; saves: [number, number] }

interface Restart { kind: RestartKind; side: Side; x: number; z: number; wait: number }

/** Domácí (0) útočí ke kladnému z. */
export const attackSign = (s: Side): 1 | -1 => s === 0 ? 1 : -1;

/** Vzdálenost bodu od úsečky přihrávky. */
function laneGap(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

export class FootballSim {
  readonly athletes: Athlete[] = [];
  readonly score: [number, number] = [0, 0];
  readonly stats: FootballStats = { passes: [0, 0], completed: [0, 0], shots: [0, 0], saves: [0, 0] };
  phase: FootballPhase = 'restart';
  elapsed = 0;
  owner: Athlete | null = null;
  /** strana, která se míče dotkla naposled */
  lastSide: Side = 0;
  restart: Restart = { kind: 'kickoff', side: 0, x: 0, z: 0, wait: 1.4 };
  /** člen, komu letí přihrávka */
  receiver: Athlete | null = null;
  protected pause = 0;
  private think = 0;
  private hold = 0;
  private free = 0;
  private contest = 0;
  private kicker: Athlete | null = null;
  protected kickerFree = 0;
  private shotLive = false;
  private saveTried = false;
  protected prev = { x: 0, y: 0, z: 0 };
  protected readonly rnd: () => number;

  constructor(readonly width: number, readonly length: number, readonly perSide: number, readonly rules: FootballRules,
    readonly ball: MatchBall, seed: number, human = true) {
    this.rnd = seeded(seed);
    for (const side of [0, 1] as const) for (let slot = 0; slot < perSide; slot++) {
      // Slot 0 je útočník, poslední brankář; člověk dostane pole, ne bránu.
      const home = this.slotAt(side, slot, false, 0, 0);
      this.athletes.push({ side, slot, keeper: slot === perSide - 1, human: human && side === 0 && slot === 0,
        x: home.x, z: home.z, heading: side === 0 ? 0 : Math.PI, speed: 0, gesture: 'none', gestureLeft: 0, gestureTotal: 0, touch: { y: 0, side: 0, power: 0 } });
    }
    this.placeBall(0, 0);
  }

  get human(): Athlete | null { return this.athletes.find((a) => a.human) ?? null; }
  get canShoot(): boolean { return this.phase !== 'over' && !!this.owner?.human; }
  get winner(): Side | null { return this.score[0] === this.score[1] ? null : this.score[0] > this.score[1] ? 0 : 1; }
  private team(side: Side): Athlete[] { return this.athletes.filter((a) => a.side === side); }

  /** Rozestavení: čím dál vpředu je míč, tím výš tým stojí; při útoku se rozestupuje do šířky. */
  slotAt(side: Side, slot: number, attacking: boolean, bx: number, bz: number): { x: number; z: number } {
    const s = attackSign(side), L = this.length / 2, W = this.width / 2, field = this.perSide - 1;
    if (slot === field) return { x: clamp(bx * 0.18, -GOAL.half * 0.7, GOAL.half * 0.7), z: -s * (L - 0.7 - clamp((L + s * bz) * 0.05, 0, 1.2)) };
    const depth = field === 1 ? 0 : slot / (field - 1);
    const line = (attacking ? 0.42 : 0.02) - depth * (attacking ? 0.62 : 0.55);
    const lane = field === 1 ? 0 : field === 2 ? (slot === 0 ? 0.42 : -0.42) : [0, -0.72, 0.72, -0.3, 0.3][slot] ?? 0;
    return { x: clamp(lane * W * (attacking ? 1 : 0.62) + bx * (attacking ? 0.12 : 0.4), -W + 0.8, W - 0.8),
      z: clamp(s * line * L + bz * 0.55, -L + 1.6, L - 1.6) };
  }

  protected placeBall(x: number, z: number): void {
    const b = this.ball;
    b.p.x = x; b.p.y = FOOTBALL.radius; b.p.z = z; b.v.x = b.v.y = b.v.z = 0; b.dirty = true;
    this.prev = { ...b.p };
  }

  step(dt: number, input: HumanInput): void {
    if (dt <= 0) return;
    for (const a of this.athletes) if (a.gestureLeft > 0 && (a.gestureLeft -= dt) <= 0) a.gesture = 'none';
    if (this.phase === 'over') return this.idle(dt);
    this.elapsed += dt;
    this.kickerFree = Math.max(0, this.kickerFree - dt);
    if (this.phase === 'goal') {
      this.idle(dt);
      if ((this.pause -= dt) <= 0) this.begin('kickoff', this.restart.side, 0, 0);
    } else if (this.phase === 'restart') this.stepRestart(dt, input);
    else this.stepPlay(dt, input);
    separate(this.athletes);
    if (this.rules.seconds !== null && this.elapsed >= this.rules.seconds && this.phase !== 'goal') this.finish();
    this.prev = { ...this.ball.p };
  }

  protected finish(): void {
    this.phase = 'over'; this.owner = this.receiver = null;
    const w = this.winner;
    for (const a of this.athletes) if (w !== null) gesture(a, a.side === w ? 'cheer' : 'sad', 6);
  }

  private idle(dt: number): void {
    for (const a of this.athletes) {
      const at = lingers(a) ? a : this.slotAt(a.side, a.slot, false, 0, 0);
      runTo(a, at.x, at.z, 2.2, dt, this.ball.p);
    }
    this.roll(dt);
  }

  protected begin(kind: RestartKind, side: Side, x: number, z: number): void {
    this.phase = 'restart'; this.owner = this.receiver = null; this.shotLive = false;
    this.restart = { kind, side, x, z, wait: kind === 'kickoff' ? 1.6 : 0.9 };
    this.placeBall(x, z);
  }

  /** Rozehrání: vlastní tým dojde k míči, soupeř drží odstup. Člověk rozehrává, když je nejblíž; po 6 s to převezme spoluhráč. */
  private stepRestart(dt: number, input: HumanInput): void {
    const r = this.restart, mates = this.team(r.side);
    const pool = r.kind === 'goalkick' ? mates.filter((a) => a.keeper) : mates.filter((a) => !a.keeper);
    const human = pool.find((a) => a.human);
    const nearHuman = !!human && Math.hypot(human.x - r.x, human.z - r.z) < 1.3;
    const ai = pool.filter((a) => !a.human).sort((a, b) => Math.hypot(a.x - r.x, a.z - r.z) - Math.hypot(b.x - r.x, b.z - r.z))[0];
    const waitForHuman = !!human && (nearHuman || r.wait > -5) && (!ai || Math.hypot(human.x - r.x, human.z - r.z) < Math.hypot(ai.x - r.x, ai.z - r.z) + 1.5);
    const taker = waitForHuman ? human! : ai ?? human;
    r.wait -= dt;
    for (const a of this.athletes) {
      if (a === taker) {
        const back = attackSign(r.side) * 0.5;
        runTo(a, r.x, r.z - (r.kind === 'goalkick' || r.kind === 'kickoff' ? back : 0), JOG + 0.8, dt, { x: 0, z: 0 });
        continue;
      }
      let at = this.slotAt(a.side, a.slot, a.side === r.side, r.x, r.z);
      if (r.kind === 'kickoff') at = { x: at.x, z: -attackSign(a.side) * Math.max(1.2, -attackSign(a.side) * at.z) };
      if (a.side !== r.side) {
        const dx = at.x - r.x, dz = at.z - r.z, d = Math.hypot(dx, dz);
        if (d < KEEP_OFF) at = { x: r.x + (d > 0.1 ? dx / d : 0) * KEEP_OFF, z: r.z + (d > 0.1 ? dz / d : -attackSign(a.side)) * KEEP_OFF };
      }
      runTo(a, at.x, at.z, JOG, dt, this.ball.p);
    }
    if (!taker || Math.hypot(taker.x - r.x, taker.z - r.z) > (taker.human ? 1.2 : 0.95) || r.wait > 0) return;
    if (taker.human && !input.primary && !input.secondary) return;
    this.take(taker);
    this.phase = 'play';
    if (taker.human) this.humanAction(taker, input);
    else if (!this.pass(taker, true)) this.launch(taker, 0, attackSign(taker.side), 9, 2.5);
  }

  private take(a: Athlete): void {
    if (this.receiver && this.receiver.side === a.side && this.lastSide === a.side && a !== this.kicker) this.stats.completed[a.side]++;
    this.owner = a; this.lastSide = a.side; this.receiver = null; this.shotLive = false; this.contest = 0; this.free = 0;
    this.think = 0.25 + this.rnd() * 0.25; this.hold = 0;
  }

  private stepPlay(dt: number, input: HumanInput): void {
    if (this.boundary()) return;
    const b = this.ball;
    if (!this.owner) {
      this.free += dt;
      this.trySave();
      if (!this.owner) this.claim();
    }
    const o = this.owner;
    if (o) {
      this.hold += dt;
      if (o.human) this.humanAction(o, input);
      else if ((this.think -= dt) <= 0) { this.think = 0.22; this.decide(o); }
    } else if (input.secondary && this.human) this.receiver ??= null;
    this.move(dt, input);
    if (this.owner) this.dribble(this.owner, dt);
    else this.roll(dt);
    if (b.p.y < -1 || !Number.isFinite(b.p.x + b.p.y + b.p.z)) this.begin('kickoff', other(this.lastSide), 0, 0);
  }

  /** Valení po umělé trávě: míč zpomaluje stále stejně. */
  protected roll(dt: number): void {
    const b = this.ball, sp = Math.hypot(b.v.x, b.v.z);
    if (b.p.y > FOOTBALL.radius + 0.06 || sp < 1e-3) return;
    const k = Math.max(0, sp - ROLL_DECEL * dt) / sp;
    b.v.x *= k; b.v.z *= k; b.dirty = true;
  }

  private dribble(o: Athlete, dt: number): void {
    const b = this.ball, sx = Math.sin(o.heading), cz = Math.cos(o.heading);
    if (Math.hypot(b.p.x - o.x, b.p.z - o.z) > 1.7) { this.owner = null; return; }
    // Míč ťukne nohou dopředu a hráč jej dobíhá, proto se předsazení mění s krokem.
    const lead = 0.42 + Math.min(0.28, o.speed * 0.05) * (0.6 + 0.4 * Math.sin(this.hold * (4 + o.speed)));
    const tx = o.x + sx * lead, tz = o.z + cz * lead, k = Math.min(12, 0.8 / dt);
    b.v.x = sx * o.speed + (tx - b.p.x) * k; b.v.z = cz * o.speed + (tz - b.p.z) * k;
    b.v.y = Math.min(b.v.y, 0);
    b.dirty = true;
  }

  /** Volný míč získá nejbližší hráč, který na něj dosáhne; prudký nebo vysoký míč nezpracuje. */
  private claim(): void {
    const b = this.ball, sp = Math.hypot(b.v.x, b.v.z);
    if (b.p.y > 1.1) return;
    let best: Athlete | null = null, bd = CONTROL;
    for (const a of this.athletes) {
      if (a === this.kicker && this.kickerFree > 0) continue;
      // Bránící potřebuje na zachycení přihrávky z bezprostřední blízkosti chvíli na reakci.
      if (a.side !== this.lastSide && this.free < 0.28) continue;
      const d = Math.hypot(a.x - b.p.x, a.z - b.p.z);
      const limit = a === this.receiver ? 17 : a.human ? 14 : a.side === this.lastSide ? 11 : 7;
      if (d < bd && sp < limit) { best = a; bd = d; }
    }
    if (best) this.take(best);
  }

  /** Brankář sáhne po střele, která jde na bránu a mine jej do metru a čtvrt; tvrdou jen vyrazí. */
  protected trySave(): void {
    const b = this.ball;
    for (const k of this.athletes) {
      if (!k.keeper || (k === this.kicker && this.kickerFree > 0)) continue;
      const s = attackSign(k.side), toward = -s * b.v.z;
      if (toward < 2.5 || this.saveTried) continue;
      const dz = Math.abs(b.p.z - k.z), t = dz / toward;
      if (t > 0.16 || dz > 2) continue;
      const x = b.p.x + b.v.x * t, y = b.p.y + b.v.y * t - 4.9 * t * t, miss = Math.hypot(x - k.x, Math.max(0, y - 1.5));
      const onGoal = Math.abs(x) < GOAL.half + 0.6 && y < GOAL.height + 0.3;
      if (!onGoal) continue;
      this.saveTried = true;
      gesture(k, 'save', 0.7, { y, side: sideOf(k, x, b.p.z) });
      const speed = Math.hypot(b.v.x, b.v.z), chance = clamp(1.12 - miss * 0.72 - speed * 0.021, 0.04, 0.96);
      if (miss > 1.35 || this.rnd() > chance) continue;
      this.stats.saves[k.side]++;
      this.lastSide = k.side;
      if (speed < 13 && miss < 0.8) { this.take(k); b.v.x = b.v.y = b.v.z = 0; b.dirty = true; return; }
      const away = Math.sign(x - k.x || this.rnd() - 0.5);
      b.v.x = away * (3 + this.rnd() * 3); b.v.z = s * (2 + this.rnd() * 2.5); b.v.y = 1.5; b.dirty = true;
      this.kicker = k; this.kickerFree = 0.35; this.shotLive = false;
      return;
    }
  }

  private pressure(o: Athlete): number {
    let d = 99;
    for (const a of this.athletes) if (a.side !== o.side) d = Math.min(d, Math.hypot(a.x - o.x, a.z - o.z));
    return d;
  }

  private openness(from: Athlete, tx: number, tz: number): number {
    let gap = 9;
    for (const a of this.athletes) if (a.side !== from.side) gap = Math.min(gap, laneGap(from.x, from.z, tx, tz, a.x, a.z));
    return gap;
  }

  private decide(o: Athlete): void {
    const s = attackSign(o.side), L = this.length / 2, gz = s * L, dist = Math.hypot(o.x, gz - o.z), press = this.pressure(o);
    if (o.keeper) { if (this.hold > 1.1) { if (!this.pass(o, true)) this.launch(o, (this.rnd() - 0.5) * 6, s * 8, 13, 5); } return; }
    const range = Math.min(12, L * 0.62);
    if (dist < range && Math.abs(o.x) < Math.abs(gz - o.z) * 1.3 + 1.5) {
      const corner = (this.rnd() < 0.5 ? -1 : 1) * GOAL.half * 0.72, lane = this.openness(o, corner, gz);
      if ((lane > 0.6 && this.rnd() < 0.3) || (lane > 0.4 && dist < 5.5)) {
        const spread = dist * 0.075, tx = corner + (this.rnd() - 0.5) * 2 * spread, power = 12 + this.rnd() * 6;
        this.shoot(o, tx, gz, power, 0.4 + this.rnd() * 1.7 + (this.rnd() - 0.5) * dist * 0.08);
        return;
      }
    }
    if ((press < 1.7 && this.hold > 0.6) || this.hold > 2.4) this.pass(o, press < 0.9 && this.hold > 1);
  }

  /** Najde volného spoluhráče a předloží mu míč do běhu. Bez přesného adresáta vrátí false. */
  pass(o: Athlete, force: boolean, aim?: number): boolean {
    const s = attackSign(o.side);
    let best: Athlete | null = null, bestScore = force ? -99 : 1.5;
    for (const m of this.athletes) {
      if (m === o || m.side !== o.side || (m.keeper && !force)) continue;
      const dx = m.x - o.x, dz = m.z - o.z, d = Math.hypot(dx, dz);
      if (d < 2.2) continue;
      let score = Math.min(3, this.openness(o, m.x, m.z)) + s * dz * 0.12 - Math.abs(d - 9) * 0.06 - (m.keeper ? 2.5 : 0) + this.rnd() * 0.5;
      if (aim !== undefined) score += Math.cos(Math.atan2(dx, dz) - aim) * 5;
      if (score > bestScore) { best = m; bestScore = score; }
    }
    if (!best) return false;
    const d0 = Math.hypot(best.x - o.x, best.z - o.z), speed0 = Math.sqrt(30 + 2 * ROLL_DECEL * d0), t = d0 / (speed0 * 0.82);
    const lead = best.human ? 0.8 : 1, W = this.width / 2 - 0.6, L = this.length / 2 - 1;
    const tx = clamp(best.x + Math.sin(best.heading) * best.speed * t * lead, -W, W), tz = clamp(best.z + Math.cos(best.heading) * best.speed * t * lead, -L, L);
    const dx = tx - o.x, dz = tz - o.z, d = Math.hypot(dx, dz) || 1, err = (this.rnd() - 0.5) * 0.09;
    const speed = Math.sqrt(30 + 2 * ROLL_DECEL * d), blocked = this.openness(o, tx, tz) < 0.7;
    const a = Math.atan2(dx, dz) + err;
    this.launch(o, Math.sin(a), Math.cos(a), blocked ? speed * 0.86 : speed, blocked ? 3.6 : 0.25);
    this.receiver = best; this.stats.passes[o.side]++;
    return true;
  }

  private shoot(o: Athlete, tx: number, gz: number, speed: number, height: number): void {
    const dx = tx - o.x, dz = gz - o.z, d = Math.hypot(dx, dz) || 1, t = d / speed;
    this.launch(o, dx / d, dz / d, speed, (height - FOOTBALL.radius) / t + 4.905 * t);
    this.stats.shots[o.side]++; this.shotLive = true;
  }

  private launch(o: Athlete, dx: number, dz: number, speed: number, up: number): void {
    const b = this.ball, l = Math.hypot(dx, dz) || 1;
    b.v.x = dx / l * speed; b.v.z = dz / l * speed; b.v.y = up; b.dirty = true;
    b.p.y = Math.max(b.p.y, FOOTBALL.radius + 0.01);
    this.owner = null; this.receiver = null; this.kicker = o; this.kickerFree = 0.45; this.lastSide = o.side; this.free = 0;
    this.saveTried = false;
    if (!o.human) o.heading = Math.atan2(dx, dz);
    gesture(o, 'kick', 0.38, { y: b.p.y, side: sideOf(o, b.p.x, b.p.z), power: clamp(speed / 20, 0.2, 1) });
  }

  protected humanAction(o: Athlete, input: HumanInput): void {
    if (input.primary) {
      const gz = attackSign(o.side) * this.length / 2, dz = gz - o.z, power = clamp(input.power, 0, 1), speed = 8 + power * 15;
      let aim = input.aim;
      // Mírná pomoc: pohled zhruba na bránu srovná střelu mezi tyče, ne přesně na střed.
      const at = o.x + Math.tan(aim) * dz;
      if (Math.cos(aim) * Math.sign(dz) > 0.2 && Math.abs(at) < GOAL.half + 1.2) aim = Math.atan2(clamp(at, -GOAL.half * 0.86, GOAL.half * 0.86) - o.x, dz);
      this.launch(o, Math.sin(aim), Math.cos(aim), speed, 0.6 + power * power * 4.2);
      this.stats.shots[o.side]++; this.shotLive = true;
    } else if (input.secondary && !this.pass(o, true, input.aim)) this.launch(o, Math.sin(input.aim), Math.cos(input.aim), 9, 0.3);
  }

  private move(dt: number, input: HumanInput): void {
    const b = this.ball, o = this.owner;
    const sp = Math.hypot(b.v.x, b.v.z), spot = b.p;
    for (const side of [0, 1] as const) {
      const mates = this.team(side), attacking = (o?.side ?? this.lastSide) === side, field = mates.filter((a) => !a.keeper);
      const chasers = field.filter((a) => !a.human && a !== o).sort((p, q) => Math.hypot(p.x - spot.x, p.z - spot.z) - Math.hypot(q.x - spot.x, q.z - spot.z));
      // Volný míč běží získat nejbližší z obou stran, vedený míč napadá jen jeden bránící.
      const chaser = o ? (attacking ? null : chasers[0]) : this.receiver?.side === side ? this.receiver : chasers[0];
      const s = attackSign(side), marks = this.team(other(side)).filter((a) => !a.keeper && a !== o);
      for (const a of mates) {
        if (a.human || a === o) continue;
        if (a.keeper) {
          const at = this.slotAt(side, a.slot, false, b.p.x, b.p.z), goal = -s * this.length / 2;
          const incoming = -s * b.v.z > 4 && !o, t = (goal + s * 0.7 - b.p.z) / (b.v.z || 1);
          const x = incoming && t > 0 ? clamp(b.p.x + b.v.x * t, -GOAL.half, GOAL.half) : at.x;
          const near = !o && sp < 5 && Math.hypot(b.p.x, b.p.z - goal) < 5 && b.p.y < 1;
          runTo(a, near ? b.p.x : x, near ? b.p.z : at.z, near ? RUN : 4.2, dt, b.p, true);
          continue;
        }
        if (a === chaser) {
          const goalSide = o ? { x: o.x + Math.sin(o.heading) * 0.75, z: o.z + Math.cos(o.heading) * 0.75 } : this.meet(a);
          runTo(a, goalSide.x, goalSide.z, RUN, dt, b.p);
          continue;
        }
        let at = this.slotAt(side, a.slot, attacking, b.p.x, b.p.z);
        if (!attacking && marks.length) {
          const m = marks.reduce((p, q) => Math.hypot(p.x - at.x, p.z - at.z) < Math.hypot(q.x - at.x, q.z - at.z) ? p : q);
          at = { x: at.x * 0.45 + m.x * 0.55, z: at.z * 0.45 + (m.z - s * 1.9) * 0.55 };
        } else if (attacking) {
          // Odstup od bránícího i od spoluhráče s míčem otevírá přihrávku.
          for (const e of marks) { const dx = at.x - e.x, dz = at.z - e.z, d = Math.hypot(dx, dz); if (d < 2.4 && d > 0.01) at = { x: at.x + dx / d * (2.4 - d), z: at.z + dz / d * (2.4 - d) }; }
          if (input.secondary && o && !o.human && this.human?.side === side) this.think = Math.min(this.think, 0.05);
        }
        const W = this.width / 2 - 0.5, L = this.length / 2 - 0.8;
        runTo(a, clamp(at.x, -W, W), clamp(at.z, -L, L), attacking ? RUN * 0.88 : JOG + 1, dt, b.p);
      }
    }
    if (o && !o.human && !o.keeper) {
      const s = attackSign(o.side), gz = s * this.length / 2;
      let ax = -o.x * 0.12, az = gz - o.z; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
      for (const e of this.athletes) if (e.side !== o.side) {
        const dx = o.x - e.x, dz = o.z - e.z, d = Math.hypot(dx, dz);
        if (d < 3.2 && d > 0.05) { const w = (3.2 - d) / 3.2 * 1.25; ax += (dx / d) * w; az += (dz / d) * w * 0.45; }
      }
      const W = this.width / 2 - 1, L = this.length / 2 - 1.2;
      runTo(o, clamp(o.x + ax * 3, -W, W), clamp(o.z + az * 3, -L, L), 4.7, dt);
    }
    if (o && input.secondary && !o.human && o.side === 0 && this.human) { if (this.passTo(o, this.human)) return; }
    if (o) this.tackle(o, dt, input);
  }

  /** Místo na dráze míče, kam hráč doběhne dřív než míč; běží míči naproti, ne za ním. */
  private meet(a: Athlete): { x: number; z: number } {
    const b = this.ball, sp = Math.hypot(b.v.x, b.v.z);
    if (sp < 0.5) return b.p;
    const ux = b.v.x / sp, uz = b.v.z / sp, stop = sp / ROLL_DECEL;
    for (let t = 0.05; t < 3; t += 0.1) {
      const q = Math.min(t, stop), d = sp * q - ROLL_DECEL * q * q / 2, x = b.p.x + ux * d, z = b.p.z + uz * d;
      if ((Math.hypot(x - a.x, z - a.z) - 0.35) / RUN <= t) return { x, z };
    }
    return { x: b.p.x + ux * sp * stop / 2, z: b.p.z + uz * sp * stop / 2 };
  }

  /** Volání o přihrávku: spoluhráč pošle míč člověku, pokud je mezi nimi aspoň trochu volno. */
  private passTo(o: Athlete, to: Athlete): boolean {
    if (this.openness(o, to.x, to.z) < 0.5) return false;
    return this.pass(o, true, Math.atan2(to.x - o.x, to.z - o.z));
  }

  private tackle(o: Athlete, dt: number, input: HumanInput): void {
    if (o.keeper) return;
    const b = this.ball;
    let thief: Athlete | null = null, bd = 0.95;
    for (const a of this.athletes) {
      if (a.side === o.side || (a === this.kicker && this.kickerFree > 0)) continue;
      const d = Math.hypot(a.x - b.p.x, a.z - b.p.z);
      if (d < bd) { bd = d; thief = a; }
    }
    if (!thief) { this.contest = Math.max(0, this.contest - dt); return; }
    this.contest += dt;
    // Člověk odebírá stiskem klávesy, spoluhráči a soupeři podle délky souboje.
    const wins = thief.human ? input.primary && this.rnd() < 0.72 : this.contest > 0.35 && this.rnd() < dt * (o.human ? 0.85 : 1.5);
    if (!wins) return;
    this.kicker = o; this.kickerFree = 0.8;
    this.take(thief);
  }

  /** Čáry a brána. Překročení se počítá úsečkou mezi kroky, rychlá střela tak bránu neproletí. */
  protected boundary(): boolean {
    const b = this.ball, W = this.width / 2, L = this.length / 2, r = FOOTBALL.radius;
    this.frame();
    for (const end of [-1, 1] as const) {
      const line = L + r;
      if (end * b.p.z < line) continue;
      const span = b.p.z - this.prev.z, f = Math.abs(span) < 1e-6 ? 1 : clamp((end * line - this.prev.z) / span, 0, 1);
      const x = this.prev.x + (b.p.x - this.prev.x) * f, y = this.prev.y + (b.p.y - this.prev.y) * f;
      const defending: Side = end === 1 ? 1 : 0;
      if (Math.abs(x) < GOAL.half - r * 0.5 && y < GOAL.height - r * 0.5) { this.goal(other(defending)); return true; }
      if (this.lastSide === defending) this.begin('corner', other(defending), Math.sign(x || 1) * (W - 0.3), end * (L - 0.3));
      else this.begin('goalkick', defending, 0, end * (L - 2.2));
      return true;
    }
    if (Math.abs(b.p.x) > W + r) {
      this.begin('kickin', other(this.lastSide), Math.sign(b.p.x) * (W - 0.1), clamp(b.p.z, -L + 0.6, L - 0.6));
      return true;
    }
    return false;
  }

  /** Odraz od tyčí a břevna (tlusté 10 cm). */
  private frame(): void {
    const b = this.ball, L = this.length / 2, reach = FOOTBALL.radius + 0.05, bar = 0.05;
    if (Math.abs(b.p.z) < L - 1.2 || Math.hypot(b.v.x, b.v.z) < 1) return;
    const end = Math.sign(b.p.z), z = end * L;
    if (end * b.v.z <= 0) return;
    const span = b.p.z - this.prev.z, f = Math.abs(span) < 1e-6 ? 1 : clamp((z - this.prev.z) / span, 0, 1);
    const x = this.prev.x + (b.p.x - this.prev.x) * f, y = this.prev.y + (b.p.y - this.prev.y) * f, dz = this.prev.z + span * f - z;
    if (Math.abs(dz) > reach) return;
    const post = Math.abs(Math.abs(x) - GOAL.half - bar) < reach && y < GOAL.height + 0.1;
    const cross = Math.abs(y - GOAL.height - bar) < reach && Math.abs(x) < GOAL.half + 0.1;
    if (!post && !cross) return;
    b.p.x = x; b.p.y = y; b.p.z = z - end * reach;
    b.v.z *= -0.55;
    if (post) b.v.x += Math.sign(x) * Math.sign(Math.abs(x) - GOAL.half - bar || 1) * 2; else b.v.y = Math.sign(y - GOAL.height - bar || 1) * 2;
    b.dirty = true; this.prev = { ...b.p };
  }

  protected goal(side: Side): void {
    this.score[side]++;
    this.owner = this.receiver = null; this.shotLive = false;
    // Síť míč zachytí: spadne do branky, neodrazí se zpátky do hry.
    const b = this.ball; b.v.x *= 0.2; b.v.z *= 0.18; b.v.y = Math.min(b.v.y, 0.4); b.dirty = true;
    for (const a of this.athletes) react(a, a.side === side ? 'cheer' : 'sad', 2.4);
    if (this.rules.goals !== null && this.score[side] >= this.rules.goals) { this.finish(); return; }
    this.phase = 'goal'; this.pause = 2.6;
    this.restart = { kind: 'kickoff', side: other(side), x: 0, z: 0, wait: 1.6 };
  }
}
