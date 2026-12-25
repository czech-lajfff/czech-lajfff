// Penalty (#240): pět kopů ze značky proti brankáři. Míč, tyče a zákrok sdílí s malou kopanou.
import { FootballSim, GOAL, type RestartKind } from './footballSim';
import { clamp, gesture, lingers, react, runTo, type HumanInput, type MatchBall, type Side } from './matchTypes';

/** Značka 6 m od brány 3 × 2 m jako ve futsalu. */
export const PENALTY = { spot: 6, kicks: 5 } as const;
const REACH = 1.7;

/** `score` = [proměněné, neproměněné]. */
export class PenaltySim extends FootballSim {
  private flight = 0;
  private wait = 1.2;
  private react = 0;
  private guess: number | null = null;

  constructor(width: number, length: number, ball: MatchBall, seed: number) {
    super(width, length, 2, { goals: null, seconds: null }, ball, seed);
    const keep = this.athletes.filter((a) => a.human || (a.side === 1 && a.keeper));
    this.athletes.splice(0, this.athletes.length, ...keep);
    const me = this.human!;
    me.x = 0.5; me.z = length / 2 - PENALTY.spot - 1.3;
    this.reset();
  }

  get taken(): number { return this.score[0] + this.score[1]; }
  override get canShoot(): boolean {
    const me = this.human!, b = this.ball.p;
    return this.phase === 'restart' && this.wait <= 0 && Math.hypot(me.x - b.x, me.z - b.z) < REACH;
  }

  private reset(): void {
    this.phase = 'restart'; this.wait = 1; this.owner = null;
    this.placeBall(0, this.length / 2 - PENALTY.spot);
  }

  override step(dt: number, input: HumanInput): void {
    if (dt <= 0) return;
    for (const a of this.athletes) if (a.gestureLeft > 0 && (a.gestureLeft -= dt) <= 0) a.gesture = 'none';
    this.elapsed += dt;
    this.kickerFree = Math.max(0, this.kickerFree - dt);
    const keeper = this.athletes.find((a) => a.keeper)!, line = this.length / 2 - 0.35;
    if (this.phase === 'restart') {
      this.wait -= dt;
      // Míč na značce drží, ani když do něj postava při rozběhu strčí.
      this.placeBall(0, this.length / 2 - PENALTY.spot);
      runTo(keeper, Math.sin(this.elapsed * 1.7) * 0.35, line, 1.4, dt, this.ball.p, true);
      if (this.canShoot && input.primary) {
        this.owner = this.human;
        this.humanAction(this.human!, input);
        // Čím větší síla, tím menší přesnost: plný kop uhýbá do stran i nad břevno.
        const b = this.ball, wild = clamp(input.power, 0, 1) ** 2, turn = (this.rnd() - 0.5) * 0.22 * wild, vx = b.v.x;
        b.v.x = vx * Math.cos(turn) + b.v.z * Math.sin(turn); b.v.z = b.v.z * Math.cos(turn) - vx * Math.sin(turn); b.v.y += this.rnd() * 6 * wild;
        this.phase = 'play'; this.flight = 0;
        // Brankář buď počká na kop, nebo si dopředu tipne stranu.
        this.react = 0.16 + this.rnd() * 0.14;
        this.guess = this.rnd() < 0.4 ? (this.rnd() < 0.5 ? -1 : 1) * 1.05 : null;
      }
    } else if (this.phase === 'play') {
      this.flight += dt;
      const b = this.ball, t = clamp((line - b.p.z) / Math.max(1, b.v.z), 0, 1);
      if (this.guess !== null) runTo(keeper, this.guess, line, 4.6, dt, b.p, true);
      else if (this.flight > this.react) runTo(keeper, clamp(b.p.x + b.v.x * t, -GOAL.half, GOAL.half), line, 4.6, dt, b.p, true);
      if (!this.boundary()) {
        this.trySave();
        this.roll(dt);
        if (this.owner || this.flight > 2.6) this.settle(false);
      }
    } else if (this.phase === 'goal') {
      this.roll(dt);
      { const at = lingers(keeper) || keeper.gesture === 'save' ? keeper : { x: 0, z: line }; runTo(keeper, at.x, at.z, 2, dt, this.ball.p, true); }
      if ((this.pause -= dt) <= 0) { if (this.taken >= PENALTY.kicks) this.finish(); else this.reset(); }
    } else this.roll(dt);
    this.prev = { ...this.ball.p };
  }

  private settle(scored: boolean): void {
    this.score[scored ? 0 : 1]++;
    this.owner = null; this.phase = 'goal'; this.pause = 1.8;
    for (const a of this.athletes) react(a, (a.side === 0) === scored ? 'cheer' : 'sad', 1.6);
  }

  protected override goal(_side: Side): void {
    const b = this.ball; b.v.x *= 0.2; b.v.z *= 0.18; b.v.y = Math.min(b.v.y, 0.4); b.dirty = true;
    this.settle(true);
  }
  /** Míč mimo bránu; rozehrání se tu nehraje. */
  protected override begin(_kind: RestartKind, _side: Side, _x: number, _z: number): void { this.settle(false); }
}
