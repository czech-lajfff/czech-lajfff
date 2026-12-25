// Žonglování s míčem (#240): udržet míč ve vzduchu nohou nebo hlavou. Skóre je počet doteků v řadě.
import { FOOTBALL, FootballSim, type RestartKind } from './footballSim';
import { sideOf } from './matchPose';
import { clamp, gesture, type HumanInput, type MatchBall, type Side } from './matchTypes';

/** Výška míče nad zemí, ve které ho jde zahrát; uprostřed pásma je dotek nejpřesnější. */
export const JUGGLE = { foot: [0.2, 1.05], head: [1.45, 2.15], reach: 1.15, ahead: 0.58 } as const;
const GRAVITY = 9.81;

/** `score` = [doteky, 0]. */
export class JugglingSim extends FootballSim {
  private cooldown = 0;
  private started = false;

  constructor(width: number, length: number, ball: MatchBall, seed: number) {
    super(width, length, 2, { goals: null, seconds: null }, ball, seed);
    const me = this.human!;
    this.athletes.splice(0, this.athletes.length, me);
    me.x = 0; me.z = -JUGGLE.ahead; me.heading = 0;
    this.phase = 'restart';
    this.placeBall(0, 0);
  }

  override get canShoot(): boolean { return false; }
  /** Čím jde míč právě zahrát. */
  get ready(): 'foot' | 'head' | null {
    const me = this.human!, b = this.ball;
    if (this.phase === 'over' || this.cooldown > 0 || Math.hypot(me.x - b.p.x, me.z - b.p.z) > JUGGLE.reach) return null;
    if (this.phase === 'restart') return 'foot';
    if (b.v.y > 0.4) return null;
    return b.p.y >= JUGGLE.foot[0] && b.p.y <= JUGGLE.foot[1] ? 'foot' : b.p.y >= JUGGLE.head[0] && b.p.y <= JUGGLE.head[1] ? 'head' : null;
  }
  /** Kam míč dopadne do výšky kolen: značka na zemi, kam doběhnout. */
  get landing(): { x: number; z: number } | null {
    if (this.phase !== 'play') return null;
    const { p, v } = this.ball, h = Math.max(0, p.y - 0.6), t = (v.y + Math.sqrt(v.y * v.y + 2 * GRAVITY * h)) / GRAVITY;
    return { x: p.x + v.x * t, z: p.z + v.z * t };
  }

  override step(dt: number, input: HumanInput): void {
    if (dt <= 0) return;
    const me = this.human!, b = this.ball;
    if (me.gestureLeft > 0 && (me.gestureLeft -= dt) <= 0) me.gesture = 'none';
    if (this.phase === 'over') { this.roll(dt); return; }
    this.elapsed += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.phase === 'restart') this.placeBall(0, 0);
    // Míč po posledním doteku spadl na zem: konec řady.
    if (this.phase === 'play' && this.started && b.v.y <= 0.5 && b.p.y < FOOTBALL.radius + 0.04) { this.finish(); return; }
    if (this.phase === 'play' && b.p.y > FOOTBALL.radius + 0.12) this.started = true;
    if (input.primary || input.secondary) this.touch(input);
  }

  private touch(input: HumanInput): void {
    const me = this.human!, b = this.ball, how = this.ready;
    if (this.cooldown > 0) return;
    this.cooldown = 0.28;
    gesture(me, input.secondary ? 'header' : 'kick', 0.3, { y: Math.max(0.4, b.p.y), side: sideOf(me, b.p.x, b.p.z), power: 0.3 });
    if (how !== (input.secondary ? 'head' : 'foot')) return;
    const [low, high] = JUGGLE[how], first = this.phase === 'restart';
    // Dotek mimo střed pásma a delší řada zvětšují odchylku, takže je potřeba víc dobíhat.
    const off = first ? 0 : Math.abs(b.p.y - (low + high) / 2) / ((high - low) / 2);
    const wild = 0.12 + off * 0.75 + Math.min(0.35, this.score[0] * 0.012);
    const up = first ? 4.3 : how === 'head' ? 3.4 : 4.1 + (this.rnd() - 0.5) * 0.9 * wild;
    const drop = Math.max(0, b.p.y - 0.6), time = (up + Math.sqrt(up * up + 2 * GRAVITY * drop)) / GRAVITY, turn = this.rnd() * Math.PI * 2;
    const x = me.x + Math.sin(me.heading) * JUGGLE.ahead + Math.cos(turn) * wild, z = me.z + Math.cos(me.heading) * JUGGLE.ahead + Math.sin(turn) * wild;
    if (first) { b.p.y = 0.3; this.phase = 'play'; }
    b.v.x = clamp((x - b.p.x) / time, -3, 3); b.v.z = clamp((z - b.p.z) / time, -3, 3); b.v.y = up; b.dirty = true;
    this.started = true;
    this.score[0]++;
  }

  protected override goal(_side: Side): void { /* branky se tu nepočítají */ }
  protected override begin(_kind: RestartKind, _side: Side, _x: number, _z: number): void { /* bez rozehrání */ }
}
