// Zápas malé kopané nebo nohejbalu v ulici: simulaci spojuje s Rapierem, sdílenou dávkou postav, vstupem a panelem.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameCtx } from '../../core/ctx';
import { formatClock } from './clock';
import { fmtNum, t } from '../../i18n';
import type { TKey } from '../../i18n';
import type { PeopleRenderer } from '../../people/PeopleRenderer';
import { generateWorker, type DressWeather } from '../../people/generator';
import { advancePhase, gaitStride, PART, STATE, strideLength, type PersonState } from '../../people/rig';
import { crowdMove, isStrike, matchMove, type Move } from './matchPose';
import type { BasketballBallHandle, PhysicsProps } from '../../physics/PhysicsProps';
import type { BasketballHudPanel } from '../../ui/HUD';
import { helpKeys } from '../../ui/keyLabels';
import { applyLampLight } from '../../world/lampLight';
import { FOOTBALL, FootballSim, type FootballRules } from './footballSim';
import { FUTNET, FutnetSim } from './futnetSim';
import { JUGGLE, JugglingSim } from './jugglingSim';
import { PENALTY, PenaltySim } from './penaltySim';
import { toLocal, toWorld, type Athlete, type HumanInput, type MatchBall } from './matchTypes';
import type { BallPitch } from './pitchOffer';

export type BallMatchSpec = { sport: 'football'; perSide: 3 | 6; rules: FootballRules } | { sport: 'football'; perSide: 1; rules: 'penalties' | 'juggling' } | { sport: 'futnet'; perSide: 2 | 3 };
interface MatchSource extends GameCtx { readonly people: PeopleRenderer; readonly physics: PhysicsProps }
export type BallSound = 'kick' | 'header' | 'whistle' | 'post' | 'net' | 'cheer';

const CHARGE = 0.9, LEAVE = 5, MAX_STEP = 1 / 30;
const KIT = [[0xc23b32, 0x24344f], [0x2f6ea5, 0xe8e6dc]] as const, KEEPER = [0xd9a62e, 0x3f8a55] as const;
const idle = (): MatchBall => ({ p: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 }, dirty: false });
const footballSlot = (p: BallPitch['rec'], n: number) => new FootballSim(p.width, p.length, n, { goals: null, seconds: null }, idle(), 1).human!;
const futnetSlot = (p: BallPitch['rec'], n: 2 | 3) => new FutnetSim(p.width, p.length, n, idle(), 1).human!;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Bílý míč s dvanácti tmavými pětiúhelníky: vrcholové barvy, jeden draw call. */
export function matchBallModel(radius: number): THREE.Mesh {
  const paint = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute('uv');
    const n = f.getAttribute('position').count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    f.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return f;
  };
  const parts = [paint(new THREE.IcosahedronGeometry(radius, 4), new THREE.Color('#f1efe6'))];
  const ico = new THREE.IcosahedronGeometry(1, 0).getAttribute('position'), seen = new Set<string>();
  for (let i = 0; i < ico.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(ico, i).normalize(), key = v.toArray().map((n) => n.toFixed(2)).join();
    if (seen.has(key)) continue;
    seen.add(key);
    const cap = new THREE.SphereGeometry(radius * 1.004, 5, 2, 0, Math.PI * 2, 0, 0.36);
    cap.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v));
    parts.push(paint(cap, new THREE.Color('#23282c')));
  }
  const geometry = mergeGeometries(parts)!;
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58 });
  applyLampLight(material, 'object');
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'match-ball'; mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export class BallMatch {
  readonly sim: FootballSim | FutnetSim;
  private readonly state: MatchBall = { p: { x: 0, y: 0.11, z: 0 }, v: { x: 0, y: 0, z: 0 }, dirty: true };
  private readonly body: BasketballBallHandle;
  private readonly mesh: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private readonly people: { id: number; a: Athlete; height: number; phase: number; state: PersonState; held: number }[] = [];
  private readonly at = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly spin = new THREE.Vector3();
  private charge = 0;
  private charging = false;
  private seenScore = '0:0';
  private reported = false;
  private overFor = 0;
  private wasPrimary = false;
  private lastGesture = new Map<Athlete, string>();
  private readonly discipline: string;
  /** napojení zvuků; polohu dává míč */
  onSound: ((kind: BallSound, at: THREE.Vector3, power: number) => void) | null = null;

  static start(ctx: MatchSource, pitch: BallPitch, spec: BallMatchSpec, dress: DressWeather): BallMatch | null {
    const spot = pitch.rec, y = ctx.collision.groundAt(spot.x, spot.z, Infinity).y, r = spec.sport === 'football' ? FOOTBALL : FUTNET;
    const body = ctx.physics.createBasketballBall(new THREE.Vector3(spot.x, y + r.radius + 0.02, spot.z), r.radius, r.mass, r.restitution);
    if (!body) return null;
    // Přesun na výchozí místo ruší běžící sportovní časomíru, proto předchází jejímu spuštění.
    const place = spec.perSide === 1 && spec.rules === 'juggling' ? { x: 0, z: -JUGGLE.ahead } : spec.perSide === 1 ? { x: 0.5, z: spot.length / 2 - PENALTY.spot - 1.3 } : spec.sport === 'football' ? footballSlot(spot, spec.perSide) : futnetSlot(spot, spec.perSide), w = toWorld(spot, place.x, place.z);
    ctx.player.spawn(w.x, w.z, spot.h);
    const discipline = spec.perSide === 1 ? `football_${spec.rules}` : `${spec.sport}_${spec.perSide === 6 ? '5plus1' : `${spec.perSide}v${spec.perSide}`}`;
    if (!ctx.sport.startTimer(`${spec.sport}-${pitch.id}`, discipline)) { body.dispose(); return null; }
    return new BallMatch(ctx, pitch, spec, body, dress, discipline);
  }

  private constructor(private readonly ctx: MatchSource, readonly pitch: BallPitch, readonly spec: BallMatchSpec,
    body: BasketballBallHandle, dress: DressWeather, discipline: string) {
    const { rec } = pitch, seed = (pitch.id ^ Math.round(ctx.simTime * 60)) >>> 0;
    this.body = body; this.discipline = discipline;
    this.sim = spec.perSide === 1 && spec.rules === 'juggling' ? new JugglingSim(rec.width, rec.length, this.state, seed) : spec.perSide === 1 ? new PenaltySim(rec.width, rec.length, this.state, seed) : spec.sport === 'football' ? new FootballSim(rec.width, rec.length, spec.perSide, spec.rules, this.state, seed)
      : new FutnetSim(rec.width, rec.length, spec.perSide, this.state, seed);
    this.mesh = matchBallModel(spec.sport === 'football' ? FOOTBALL.radius : FUTNET.radius);
    ctx.scene.add(this.mesh);
    const ring = new THREE.RingGeometry(0.42, 0.52, 28).rotateX(-Math.PI / 2);
    this.marker = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: '#ffd38a', transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.marker.name = 'match-marker'; this.marker.visible = false;
    ctx.scene.add(this.marker);
    this.sim.athletes.forEach((a, i) => {
      if (a.human) return;
      const look = generateWorker(seed + i * 7919, dress), palette = [...look.palette];
      const shirt = a.keeper ? KEEPER[a.side] : KIT[a.side][0];
      palette[PART.TOP] = palette[PART.SLEEVE] = shirt; palette[PART.BOTTOM] = KIT[a.side][1];
      const w = toWorld(rec, a.x, a.z);
      this.people.push({ a, height: look.height, phase: 0, state: STATE.STAND, held: 0,
        id: ctx.people.add({ arch: look.arch, scale: look.scale, palette }, w.x, this.ground(w.x, w.z), w.z, a.heading + rec.h, STATE.STAND) });
    });
    const me = this.sim.human!;
    // Při žonglování by míč zakrývala záda postavy, kamera proto stojí šikmo před ní.
    ctx.rig.yaw = ctx.rig.followYaw = rec.h + me.heading + (this.sim instanceof JugglingSim ? 2.3 : 0); ctx.rig.pitch = 0.22;
    ctx.rig.target.copy(ctx.player.pos); ctx.rig.snap();
    this.push(0);
  }

  get over(): boolean { return this.sim.phase === 'over' && this.overFor > 6; }
  get finished(): boolean { return this.sim.phase === 'over'; }
  private ground(x: number, z: number): number { return this.ctx.collision.groundAt(x, z, this.ctx.player.pos.y + 1).y; }

  /** false = hráč odešel ze hřiště nebo přestal chodit po svých; zápas má skončit */
  valid(): boolean {
    const p = this.ctx.player, q = toLocal(this.pitch.rec, p.pos.x, p.pos.z);
    return this.ctx.canTravel && p.mode === 'foot' && !p.swimming && !p.godMode && !p.ragdollActive &&
      Math.abs(q.x) < this.pitch.rec.width / 2 + LEAVE && Math.abs(q.z) < this.pitch.rec.length / 2 + LEAVE;
  }

  /** Před pohybem postavy: klávesy E a F patří zápasu, ostatní nabídky u hřiště je nepřevezmou. */
  offers(): void {
    if (this.sim.phase === 'over') return;
    if (this.sim instanceof JugglingSim) {
      this.ctx.offerInteraction({ key: 'KeyF', label: t('ball.juggle.foot'), dist: -1000, priority: true, action: () => {} });
      this.ctx.offerInteraction({ key: 'KeyE', label: t('ball.juggle.head'), dist: -1000, priority: true, action: () => {} });
      return;
    }
    if (this.spec.perSide === 1) {
      if ((this.sim as PenaltySim).canShoot) this.ctx.offerInteraction({ key: 'KeyF', label: t('ball.shoot'), dist: -1000, priority: true, action: () => {} });
      return;
    }
    const pass = this.spec.sport === 'futnet' ? 'ball.pass.futnet' : 'ball.pass';
    this.ctx.offerInteraction({ key: 'KeyE', label: t(pass), dist: -1000, priority: true, action: () => {} });
    this.ctx.offerInteraction({ key: 'KeyF', label: t(this.spec.sport === 'futnet' ? 'ball.over' : 'ball.shoot'), dist: -1000, priority: true, action: () => {} });
  }

  private input(dt: number): HumanInput {
    const { input, rig } = this.ctx, football = this.spec.sport === 'football', busy = input.uiOpen;
    const held = !busy && input.isDown('KeyF'), pressed = held && !this.wasPrimary;
    this.wasPrimary = held;
    const out: HumanInput = { primary: false, secondary: !busy && input.pressed('KeyE'), power: 0.55, aim: wrap(rig.yaw - this.pitch.rec.h) };
    if (!football) { out.primary = pressed; out.power = input.isDown('ShiftLeft') ? 1 : input.isDown('KeyS') ? 0.15 : 0.6; return out; }
    if (this.sim instanceof JugglingSim) { out.primary = pressed; return out; }
    const sim = this.sim as FootballSim;
    if (sim.canShoot || (sim.phase === 'restart' && this.charging) || (sim.phase === 'restart' && held)) {
      if (held) { this.charging = true; this.charge = Math.min(1, this.charge + dt / CHARGE); }
      else if (this.charging && !busy) { out.primary = true; out.power = this.charge; this.charging = false; this.charge = 0; }
    } else { this.charging = false; this.charge = 0; out.primary = pressed; }
    return out;
  }

  /** Po kroku fyziky: míč už odpovídá pevným krokům světa. */
  update(dt: number): void {
    const { rec } = this.pitch, s = this.state, sim = this.sim, p = this.ctx.player;
    this.body.read(this.at, this.vel, this.rot);
    const q = toLocal(rec, this.at.x, this.at.z), v = toLocal({ ...rec, x: 0, z: 0 }, this.vel.x, this.vel.z);
    s.p.x = q.x; s.p.z = q.z; s.p.y = this.at.y - this.ground(this.at.x, this.at.z);
    s.v.x = v.x; s.v.y = this.vel.y; s.v.z = v.z; s.dirty = false;
    const me = sim.human!, mine = toLocal(rec, p.pos.x, p.pos.z);
    me.x = mine.x; me.z = mine.z; me.heading = wrap(p.heading - rec.h); me.speed = p.speed;
    const input = this.input(dt), n = Math.max(1, Math.ceil(dt / MAX_STEP));
    const human = me.gesture;
    // Dlouhý snímek se dělí jen pro rozhodování; poloha míče je už hotová z fyziky.
    for (let i = 0; i < n; i++) sim.step(dt / n, i ? { ...input, primary: false, secondary: false } : input);
    if (me.gesture === 'kick' && human !== 'kick' && !(sim instanceof JugglingSim)) p.heading = rec.h + input.aim;
    if (s.dirty) this.push(dt);
    this.mesh.position.set(this.at.x, Math.max(this.at.y, this.ground(this.at.x, this.at.z) + FOOTBALL.radius * 0.96), this.at.z);
    this.mesh.quaternion.copy(this.rot);
    this.draw(dt); this.sounds(); this.report();
    if (sim.phase === 'over') this.overFor += dt;
  }

  private push(_dt: number): void {
    const { rec } = this.pitch, s = this.state, w = toWorld(rec, s.p.x, s.p.z), v = toWorld({ ...rec, x: 0, z: 0 }, s.v.x, s.v.z);
    this.at.set(w.x, this.ground(w.x, w.z) + s.p.y, w.z); this.vel.set(v.x, s.v.y, v.z);
    // Valivá rotace odpovídá rychlosti, takže se vzor míče otáčí podle skutečné dráhy.
    this.spin.set(v.z / FOOTBALL.radius, 0, -v.x / FOOTBALL.radius);
    this.body.place(this.at, this.vel, this.spin);
    this.mesh.position.copy(this.at);
  }

  private draw(dt: number): void {
    const { people } = this.ctx, { rec } = this.pitch;
    for (const p of this.people) {
      const a = p.a, w = toWorld(rec, a.x, a.z);
      people.setTransform(p.id, w.x, this.ground(w.x, w.z), w.z, a.heading + rec.h);
      p.phase = advancePhase(p.phase, a.speed * dt, p.height, strideLength(p.height) * gaitStride(p.state));
      p.held += dt;
      let look = crowdMove(a, this.move(a));
      // Postoje se nestřídají rychleji, než je stihne oko; rána a zákrok naskočí hned a nikdo je nepřeruší.
      if (look.state !== p.state && !isStrike(look.state) && !isStrike(p.state) && p.held < 0.25) look = { ...look, state: p.state };
      people.setGait(p.id, look.gait ?? p.phase, look.amp);
      if (look.state !== p.state) { people.setState(p.id, look.state, isStrike(look.state) ? 0.06 : 0.16); p.state = look.state; p.held = 0; }
    }
    this.ctx.player.sportMove = this.move(this.sim.human!);
    const plan = this.sim instanceof FutnetSim ? this.sim.humanPlan : this.sim instanceof JugglingSim ? this.sim.landing : null;
    this.marker.visible = !!plan;
    if (plan) { const w = toWorld(rec, plan.x, plan.z); this.marker.position.set(w.x, this.ground(w.x, w.z) + 0.03, w.z); }
  }

  private move(a: Athlete): Move | null {
    const owner = this.sim instanceof FootballSim ? this.sim.owner : null;
    return matchMove(a, { owner: owner === a, pressing: !!owner && owner.side !== a.side && Math.hypot(owner.x - a.x, owner.z - a.z) < 2.4,
      windup: a.human && this.charging ? this.charge : null });
  }

  private sounds(): void {
    if (!this.onSound) return;
    for (const a of this.sim.athletes) {
      const g = a.gesture;
      if (this.lastGesture.get(a) !== g && (g === 'kick' || g === 'header')) this.onSound(g, this.mesh.position, Math.min(1, this.vel.length() / 20));
      this.lastGesture.set(a, g);
    }
  }

  private get score(): [number, number] { return this.sim instanceof FootballSim ? this.sim.score : this.sim.points; }

  private report(): void {
    const { hud, sport } = this.ctx, sim = this.sim, key = sim instanceof FootballSim ? sim.score.join(':') : `${sim.sets.join(':')} ${sim.points.join(':')}`;
    const [a, b] = this.score, over = sim.phase === 'over';
    // Zápas může skončit i časem beze změny skóre.
    if (this.reported || (key === this.seenScore && !over)) return;
    if (over) {
      this.reported = true;
      this.onSound?.('whistle', this.mesh.position, 1);
      const [x, y] = sim instanceof FootballSim ? sim.score : sim.sets;
      sport.finishTimer(x);
      if (sim instanceof JugglingSim) {
        hud.notify(t('ball.juggle.result', { n: fmtNum(x) }), x >= 10 ? 'good' : 'info', 6500);
        this.seenScore = key;
        return;
      }
      if (sim instanceof PenaltySim) {
        hud.notify(t('ball.penalty.result', { n: fmtNum(x), of: fmtNum(sim.taken) }), x > y ? 'good' : 'info', 6500);
        this.seenScore = key;
        return;
      }
      const word: TKey = x === y ? 'ball.draw' : x > y ? 'ball.won' : 'ball.lost';
      hud.notify(t(word, { score: `${fmtNum(x)} : ${fmtNum(y)}` }), x >= y ? 'good' : 'bad', 6500);
    } else if (sim instanceof JugglingSim) { /* počet ukazuje panel */
    } else if (sim instanceof PenaltySim) {
      const scored = Number(this.seenScore.split(':')[0]) < a;
      hud.notify(t(scored ? 'ball.penalty.goal' : 'ball.penalty.miss'), scored ? 'good' : 'bad');
    } else if (sim instanceof FootballSim && a + b > 0) {
      const mine = Number(this.seenScore.split(':')[0]) < a;
      hud.notify(t(mine ? 'ball.goal' : 'ball.conceded', { score: `${fmtNum(a)} : ${fmtNum(b)}` }), mine ? 'good' : 'bad');
    }
    this.seenScore = key;
  }

  panel(): BasketballHudPanel {
    const sim = this.sim, keys = helpKeys(this.ctx.input.bindings), n = `${this.spec.perSide === 6 ? '5 + 1' : fmtNum(this.spec.perSide)}`;
    const [a, b] = this.score, line = `${fmtNum(a)} : ${fmtNum(b)}`;
    let title: string, score: string, now: string;
    if (sim instanceof JugglingSim) {
      title = t('ball.juggle.title');
      score = t('ball.juggle.score', { n: fmtNum(a) });
      now = t(sim.phase === 'over' ? 'ball.juggle.end' : sim.phase === 'restart' ? 'ball.juggle.start' : sim.ready ? `ball.juggle.now.${sim.ready}` : 'ball.juggle.wait');
    } else if (sim instanceof PenaltySim) {
      title = t('ball.penalty.title');
      score = t('ball.penalty.score', { n: fmtNum(a), of: fmtNum(sim.taken), all: fmtNum(PENALTY.kicks) });
      now = t(sim.phase === 'over' ? 'ball.penalty.end' : sim.phase === 'restart' ? 'ball.penalty.ready' : 'ball.penalty.wait');
    } else if (sim instanceof FootballSim) {
      title = t(this.spec.perSide === 6 ? 'ball.football.big' : 'ball.football.title', { n });
      const limit = sim.rules.goals !== null ? t('ball.toGoals', { n: fmtNum(sim.rules.goals) }) : formatClock((sim.rules.seconds ?? 0) - sim.elapsed);
      score = `${line} · ${limit}`;
      now = sim.phase === 'over' ? t('ball.over.state') : sim.phase === 'restart' ? t(`ball.restart.${sim.restart.kind}`, { team: t(sim.restart.side ? 'ball.team.away' : 'ball.team.home') })
        : sim.owner?.human ? t('ball.you') : t(sim.lastSide ? 'ball.theirs' : 'ball.ours');
    } else {
      title = t('ball.futnet.title', { n });
      score = `${line} · ${t('ball.sets', { sets: `${fmtNum(sim.sets[0])} : ${fmtNum(sim.sets[1])}` })}`;
      now = sim.phase === 'over' ? t('ball.over.state') : sim.humanServes ? t('ball.serve.you') : sim.phase === 'point' && sim.lastFault
        ? t('ball.point', { team: t(sim.lastWinner ? 'ball.team.away' : 'ball.team.home'), why: t(`ball.fault.${sim.lastFault}`) })
        : sim.humanPlan ? t('ball.yourBall') : t('ball.touches', { team: t(sim.turn ? 'ball.team.away' : 'ball.team.home'), n: fmtNum(Math.min(3, sim.touches)) });
    }
    return { title, score, possession: now, controls: t(this.spec.sport === 'futnet' ? 'ball.controls.futnet' : sim instanceof JugglingSim ? 'ball.controls.juggle' : this.spec.perSide === 1 ? 'ball.controls.penalty' : 'ball.controls', keys),
      powerLabel: t('ball.power'), charge: this.charge, charging: this.charging, canShoot: sim instanceof FootballSim && sim.canShoot, aiming: this.charging };
  }

  dispose(): void {
    if (this.sim.phase !== 'over') this.ctx.sport.cancel();
    for (const p of this.people) this.ctx.people.remove(p.id);
    this.people.length = 0;
    this.ctx.player.sportMove = null;
    this.body.dispose();
    for (const m of [this.mesh, this.marker]) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  }

  /** pro testy a ladění */
  snapshot() {
    return { discipline: this.discipline, phase: this.sim.phase, score: [...this.score], people: this.people.length, ball: { ...this.state.p, speed: Math.hypot(this.state.v.x, this.state.v.y, this.state.v.z) },
      athletes: this.sim.athletes.map((a) => ({ side: a.side, x: a.x, z: a.z, human: a.human, keeper: a.keeper })), charge: this.charge };
  }
}
