import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { BasketballCourtSource, PitchFurniture } from '../city/PitchFurniture';
import { Avatar } from '../player/Avatar';
import type { BasketballBallHandle, PhysicsProps } from '../physics/PhysicsProps';
import type { SportSession } from './SportSession';
import { basketballModel } from './basketballModel';
import {
  BASKETBALL_BALL_MASS, BASKETBALL_BALL_RADIUS, BASKETBALL_BALL_RESTITUTION,
  BASKETBALL_GRAVITY, BASKETBALL_TARGET_SCORE,
  ballisticVelocity, netVelocity, basketCrossing, courtContains, courtEdgeDistance, heldBall,
  BASKETBALL_STEP_LIFT, fromCourt, playerShotVelocity, shootingSpot, shotElevation, shotPoints, toCourt,
} from './basketballRules';
import { sportLook } from './sportWear';
import { fmtNum, t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import type { BasketballHudPanel } from '../ui/HUD';

type Side = 'player' | 'opponent';
type Possession = Side | 'loose';

type Court = BasketballCourtSource;
type Hoop = BasketballCourtSource['hoops'][number];

interface Match {
  readonly court: Court;
  readonly target: Hoop;
  playerScore: number;
  opponentScore: number;
  possession: Possession;
  shotBy: Side | null;
  lastShotBy: Side | null;
  shotOrigin: { x: number; z: number } | null;
  flightSeconds: number;
  looseSeconds: number;
  possessionSeconds: number;
  pauseAfterScore: number;
  stealSeconds: number;
  opponentShots: number;
  /** koš padl: míč propadá síťkou k zemi, pak rozehrává `side`; `won` = rozhodnutý zápas */
  scored: { side: Side; won: boolean | null; seconds: number } | null;
}

export interface BasketballSnapshot {
  readonly courtId: number;
  readonly playerScore: number;
  readonly opponentScore: number;
  readonly possession: Possession;
  readonly shotBy: Side | null;
  readonly charging: boolean;
  readonly charge: number;
  readonly ball: { readonly x: number; readonly y: number; readonly z: number; readonly vx: number; readonly vy: number; readonly vz: number };
  readonly opponent: { readonly x: number; readonly y: number; readonly z: number };
  readonly target: Hoop;
  readonly hoops: readonly Hoop[];
}

const START_MARGIN = 1.7;
const EXIT_MARGIN = 3.2;
const SHOOT_CHARGE_SECONDS = 0.9;
const DRIBBLE_FREQUENCY = 1.55;
/** semínko soupeře v generátoru postav */
const OPPONENT = 34;
const DEFENDER_SPEED = 3.25;
const STEAL_DISTANCE = 1.03;
/** Obránce stojí na dosah skoro pořád; hráč musí stihnout rozhlédnout se a zamířit. */
const STEAL_SECONDS = 2.4;
/** odkud soupeř střílí (m od obroučky); zpod koše by míč narazil zespodu do obroučky */
const AI_SHOOT_RANGE = 5.2, AI_SHOOT_NEAR = 1.3;
const AI_SHOT_DELAY = 0.85;
/** zvednutí míče nad hlavu před střelou (s) */
const LIFT_SECONDS = 0.24;
const AI_SHOT_ERROR = [0.04, -0.13, 0.07, 0.18, -0.06] as const;
const TRAJECTORY_POINTS = 22;
const TRAJECTORY_DT = 0.075;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Basketbal 1 na 1 na skutečné, výslovně veřejné OSM hřiště se dvěma zakreslenými koši. */
export class Basketball {
  private match: Match | null = null;
  private ball: BasketballBallHandle | null = null;
  private removeHoopColliders: (() => void) | null = null;
  private readonly ballMesh = basketballModel();
  private readonly opponent = new Avatar(sportLook(OPPONENT, { temp: 20 }));
  private readonly trajectory: THREE.Line;
  private readonly trajectoryPositions = new Float32Array(TRAJECTORY_POINTS * 3);
  private readonly ballPosition = vec();
  private readonly ballPrevious = vec();
  private readonly ballVelocity = vec();
  private readonly ballRotation = new THREE.Quaternion();
  private readonly carryPosition = vec();
  private readonly carryPrevious = vec();
  private readonly carryVelocity = vec();
  private readonly shotVelocity = vec();
  private readonly spin = vec();
  private readonly aiPosition = vec();
  private readonly aiVelocity = vec();
  private aiHeading = 0;
  private charging = false;
  private charge = 0;
  private dribblePhase = 0.15;
  private aiLift = 0;
  private aiReleaseSeconds = 0;
  private releasePoseSeconds = 0;
  private hasCarryPrevious = false;

  constructor(private readonly ctx: GameCtx, private readonly physics: PhysicsProps, private readonly sport: SportSession,
    private readonly pitchFurniture: PitchFurniture) {
    this.ballMesh.name = 'basketball-match-ball';
    this.ballMesh.visible = false;
    ctx.scene.add(this.ballMesh);
    this.opponent.root.name = 'basketball-opponent';
    this.opponent.root.visible = false;
    ctx.scene.add(this.opponent.root);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.trajectoryPositions, 3).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.LineBasicMaterial({ color: '#ffd38a', transparent: true, opacity: 0.88, depthTest: false });
    this.trajectory = new THREE.Line(geometry, material);
    this.trajectory.name = 'basketball-aim-trajectory';
    this.trajectory.frustumCulled = false;
    this.trajectory.visible = false;
    ctx.scene.add(this.trajectory);
  }

  get active(): boolean { return this.match !== null; }
  get canShoot(): boolean { return this.match?.possession === 'player' && !this.match.shotBy && !!this.ball; }

  /** Ověřovatelný stav pro prohlížečový test a ladění, nikoli stav ukládaný do savu. */
  snapshot(): BasketballSnapshot | null {
    const m = this.match;
    if (!m) return null;
    this.ball?.read(this.ballPosition, this.ballVelocity, this.ballRotation);
    return {
      courtId: m.court.id, playerScore: m.playerScore, opponentScore: m.opponentScore,
      possession: m.possession, shotBy: m.shotBy, charging: this.charging, charge: this.charge,
      ball: { x: this.ballPosition.x, y: this.ballPosition.y, z: this.ballPosition.z,
        vx: this.ballVelocity.x, vy: this.ballVelocity.y, vz: this.ballVelocity.z },
      opponent: { x: this.aiPosition.x, y: this.aiPosition.y, z: this.aiPosition.z },
      target: m.target, hoops: m.court.hoops,
    };
  }

  panel(): BasketballHudPanel {
    const m = this.match!;
    const possession = m.possession === 'player'
      ? t('basketball.playerPossession', helpKeys(this.ctx.input.bindings))
      : m.possession === 'opponent' ? t('basketball.opponentPossession') : t('basketball.looseBall');
    return {
      title: t('basketball.title'),
      score: t('basketball.score', { player: fmtNum(m.playerScore), opponent: fmtNum(m.opponentScore), target: fmtNum(BASKETBALL_TARGET_SCORE) }),
      possession,
      controls: t('basketball.controls', helpKeys(this.ctx.input.bindings)),
      powerLabel: t('basketball.power'),
      charge: this.charge,
      charging: this.charging,
      canShoot: this.canShoot,
      aiming: this.charging && this.canShoot,
    };
  }

  /** Přesune zaměřovací střed nad hráče do prostoru hřiště pro přirozenější pohled přes rameno. */
  aimCameraTarget(target: THREE.Vector3): void {
    if (!this.match || this.ctx.rig.firstPerson) return;
    target.x += Math.sin(this.ctx.rig.yaw) * 2.3;
    target.z += Math.cos(this.ctx.rig.yaw) * 2.3;
  }

  /** Volá se před pěším krokem: nabídky, nabíjení, driblink a založení fyzikálního kroku. */
  updateBeforePlayer(dt: number, busy = false): void {
    const p = this.ctx.player;
    if (!this.match) {
      p.basketballAction = null;
      if (busy || !this.canStartHere()) return;
      const nearby = this.nearestCourt(p.pos.x, p.pos.z, START_MARGIN);
      if (!nearby) return;
      this.ctx.offerInteraction({ key: 'KeyE', label: t('basketball.start'), dist: nearby.distance,
        action: () => this.begin(nearby.court) });
      return;
    }

    if (busy || !this.ctx.canTravel || p.mode !== 'foot' || p.swimming || p.skating || p.godMode ||
        !courtContains(this.match.court.pitch, p.pos.x, p.pos.z, EXIT_MARGIN) || !this.courtLoaded(this.match.court) ||
        (this.sport.current?.state === 'failed')) {
      this.stop(true);
      return;
    }
    this.ctx.offerInteraction({ key: 'KeyE', label: t('basketball.end'), dist: -1000, action: () => this.stop(true) });
    // Klávesu střely drží zápas: volný předmět nebo auto u hřiště ji nesmí převzít.
    this.ctx.offerInteraction({ key: 'KeyF', label: t('basketball.shoot'), dist: -1000, action: () => {} });
    this.dribblePhase = (this.dribblePhase + Math.max(0, dt) * DRIBBLE_FREQUENCY) % 1;
    this.releasePoseSeconds = Math.max(0, this.releasePoseSeconds - dt);
    const wantsShot = this.ctx.input.isDown('KeyF') && !this.ctx.input.uiOpen;
    if (this.match.possession === 'player' && !this.match.shotBy) {
      if (wantsShot) {
        this.charging = true;
        this.charge = Math.min(1, this.charge + Math.max(0, dt) / SHOOT_CHARGE_SECONDS);
      } else if (this.charging) {
        if (!this.ctx.input.uiOpen) this.releasePlayerShot();
        else { this.charging = false; this.charge = 0; }
      }
    } else if (this.charging) {
      this.charging = false;
      this.charge = 0;
    }
    if (this.match.possession === 'player' || this.match.possession === 'opponent') {
      this.updateCarriedBall(dt);
    }
    this.setPlayerPose();
    if (this.charging && this.canShoot) this.drawTrajectory();
    else this.trajectory.visible = false;
  }

  /** Volá se až po PhysicsProps.update; body už pošly pevný krok světa a mohou projít košem. */
  updateAfterPhysics(dt: number): void {
    const m = this.match, ball = this.ball;
    if (!m || !ball) return;
    ball.read(this.ballPosition, this.ballVelocity, this.ballRotation);
    this.ballMesh.position.copy(this.ballPosition);
    this.ballMesh.quaternion.copy(this.ballRotation);
    if (m.shotBy) {
      m.flightSeconds += Math.max(0, dt);
      if (basketCrossing(this.ballPrevious, this.ballPosition,
        { x: m.target.rimX, y: m.target.rimY, z: m.target.rimZ }, BASKETBALL_BALL_RADIUS) !== null) {
        const shooter = m.shotBy;
        const origin = m.shotOrigin ?? this.ballPosition;
        this.scoreBasket(shooter, shotPoints(m.court.pitch, origin.x, origin.z, m.target.side));
        if (!this.match) return;
      } else this.resolveFlightEnd(m);
    } else if (m.scored) this.settleBasket(m, m.scored, dt);
    else if (m.possession === 'loose') this.collectLooseBall(m, dt);
    if (!this.match) return;
    this.moveOpponent(dt);
    // Fyzika držený míč po položení posunula o krok dál; ruce ho mají tam, kde je teď postava, ne o snímek napřed.
    if (m.possession === 'player' || m.possession === 'opponent') {
      this.carryAt(m.possession === 'player', this.ballPosition);
      this.ballMesh.position.copy(this.ballPosition);
    }
    this.ballPrevious.copy(this.ballPosition);
  }

  private canStartHere(): boolean {
    const p = this.ctx.player;
    return this.ctx.canTravel && p.mode === 'foot' && p.onGround && !p.swimming && !p.skating && !p.godMode && !p.ragdollActive;
  }

  private nearestCourt(x: number, z: number, margin: number): { court: Court; distance: number } | null {
    let best: { court: Court; distance: number } | null = null;
    for (const courts of this.pitchFurniture.basketballCourts.values()) for (const court of courts) {
        const distance = courtEdgeDistance(court.pitch, x, z);
        if (distance > margin || (best && distance >= best.distance)) continue;
        best = { court, distance };
      }
    return best;
  }

  private courtLoaded(court: Court): boolean {
    return this.pitchFurniture.basketballCourts.get(court.tile)?.some(c => c.key === court.key) === true;
  }

  private begin(court: Court): void {
    if (this.match || !this.canStartHere() || !this.courtLoaded(court)) return;
    if (!this.physics.ready) {
      this.ctx.hud.notify(t('basketball.physicsLoading'), 'info');
      void this.physics.loadAfterFrame();
      return;
    }
    const p = this.ctx.player;
    const target = court.hoops.reduce((best, hoop) =>
      Math.hypot(hoop.rimX - p.pos.x, hoop.rimZ - p.pos.z) < Math.hypot(best.rimX - p.pos.x, best.rimZ - p.pos.z) ? hoop : best);
    const removeHoops = this.physics.addBasketballHoops(court.hoops);
    if (!removeHoops) { this.ctx.hud.notify(t('basketball.physicsLoading'), 'info'); return; }
    const heading = Math.atan2(target.rimX - p.pos.x, target.rimZ - p.pos.z);
    const forwardX = Math.sin(heading), forwardZ = Math.cos(heading);
    const initialGround = this.ctx.collision.groundAt(p.pos.x, p.pos.z, p.pos.y).y;
    const start = vec(p.pos.x + forwardX * 0.38 - Math.cos(heading) * 0.34,
      initialGround + BASKETBALL_BALL_RADIUS + 0.025, p.pos.z + forwardZ * 0.38 + Math.sin(heading) * 0.34);
    const ball = this.physics.createBasketballBall(start, BASKETBALL_BALL_RADIUS, BASKETBALL_BALL_MASS, BASKETBALL_BALL_RESTITUTION);
    if (!ball) { removeHoops(); this.ctx.hud.notify(t('basketball.physicsLoading'), 'info'); return; }
    const id = `basketball-${court.id}-${Math.round(court.pitch.x)}-${Math.round(court.pitch.z)}`;
    if (!this.sport.startScore(id, 'basketball_1v1')) {
      ball.dispose(); removeHoops(); return;
    }
    this.match = { court, target, playerScore: 0, opponentScore: 0, possession: 'player', shotBy: null,
      lastShotBy: null, shotOrigin: null, flightSeconds: 0, looseSeconds: 0, possessionSeconds: 0,
      pauseAfterScore: 0, stealSeconds: 0, opponentShots: 0, scored: null };
    this.ball = ball;
    this.removeHoopColliders = removeHoops;
    const sideX = -forwardZ, sideZ = forwardX;
    this.aiPosition.set(p.pos.x + forwardX * 2.7 + sideX * 0.34, p.pos.y, p.pos.z + forwardZ * 2.7 + sideZ * 0.34);
    this.aiPosition.y = this.ctx.collision.groundAt(this.aiPosition.x, this.aiPosition.z, p.pos.y).y;
    this.aiHeading = Math.atan2(p.pos.x - this.aiPosition.x, p.pos.z - this.aiPosition.z);
    const w = this.ctx.weather;
    this.opponent.setLook(sportLook(OPPONENT, { temp: w.temp, rain: w.p.rain, snow: w.p.snow, month: this.ctx.time.date.getMonth() + 1 }));
    this.opponent.root.visible = true;
    this.ballMesh.visible = true;
    this.charging = false; this.charge = 0; this.dribblePhase = 0.15; this.aiLift = this.aiReleaseSeconds = 0;
    this.hasCarryPrevious = false;
    p.heading = heading; p.sync();
    this.ctx.rig.yaw = this.ctx.rig.followYaw = heading;
    this.ctx.rig.pitch = 0.08;
    this.ctx.rig.target.copy(p.pos); this.ctx.rig.snap();
    this.updateCarriedBall(1 / 60);
    ball.read(this.ballPosition, this.ballVelocity, this.ballRotation);
    this.ballPrevious.copy(this.ballPosition);
    this.setPlayerPose();
    this.opponent.animate(0, 0, 'basketball', undefined, 0, undefined, 'guard');
  }

  private stop(cancel: boolean): void {
    if (!this.match) return;
    const scored = this.match.scored;
    // rozhodnutý zápas platí, i když hráč odejde dřív, než míč dopadne
    if (scored && scored.won !== null) {
      if (this.sport.finishScore()) this.ctx.hud.notify(t(scored.won ? 'basketball.won' : 'basketball.lost', { score: fmtNum(this.match.playerScore) }), scored.won ? 'good' : 'bad', 6500);
    } else if (cancel) this.sport.cancel();
    this.ball?.dispose();
    this.ball = null;
    this.removeHoopColliders?.();
    this.removeHoopColliders = null;
    this.match = null;
    this.charging = false; this.charge = 0; this.hasCarryPrevious = false;
    this.ballMesh.visible = false;
    this.opponent.root.visible = false;
    this.trajectory.visible = false;
    this.ctx.player.basketballAction = null;
    this.ctx.player.basketballPhase = 0;
  }

  private lift(player: boolean): number { return player ? this.charging ? Math.min(1, this.charge * SHOOT_CHARGE_SECONDS / LIFT_SECONDS) : 0 : this.aiLift; }
  private held(player: boolean): ReturnType<typeof heldBall> { return heldBall(this.dribblePhase, DRIBBLE_FREQUENCY, this.lift(player)); }

  /** střed drženého míče u současné polohy postavy, stejný dostává její póza */
  private carryAt(player: boolean, out: THREE.Vector3): ReturnType<typeof heldBall> {
    const actor = player ? this.ctx.player.pos : this.aiPosition, heading = player ? this.ctx.player.heading : this.aiHeading;
    const c = Math.cos(heading), s = Math.sin(heading), held = this.held(player);
    const x = actor.x + c * held.x + s * held.z, z = actor.z - s * held.x + c * held.z;
    out.set(x, this.ctx.collision.groundAt(x, z, actor.y + 1).y + held.y, z);
    return held;
  }

  private updateCarriedBall(dt: number): void {
    const m = this.match, ball = this.ball;
    if (!m || !ball || (m.possession !== 'player' && m.possession !== 'opponent')) return;
    const player = m.possession === 'player', held = this.carryAt(player, this.carryPosition);
    if (this.hasCarryPrevious && dt > 1e-4) this.carryVelocity.copy(this.carryPosition).sub(this.carryPrevious).multiplyScalar(1 / dt);
    else this.carryVelocity.set(0, 0, 0);
    if (this.lift(player) === 0) this.carryVelocity.y = held.vy;
    this.carryPrevious.copy(this.carryPosition);
    this.hasCarryPrevious = true;
    this.spin.set(4.8, 0, 0);
    ball.place(this.carryPosition, this.carryVelocity, this.spin);
    this.ballPosition.copy(this.carryPosition);
    this.ballVelocity.copy(this.carryVelocity);
    this.ballMesh.position.copy(this.ballPosition);
  }

  private releasePlayerShot(): void {
    const m = this.match, ball = this.ball;
    if (!m || !ball || m.possession !== 'player') return;
    ball.read(this.ballPosition, this.ballVelocity, this.ballRotation);
    const p = this.ctx.player;
    const yaw = this.ctx.rig.yaw;
    p.heading = yaw; p.sync();
    const velocity = playerShotVelocity(yaw, this.ctx.rig.pitch, this.charge);
    this.shotVelocity.set(velocity.x, velocity.y + BASKETBALL_STEP_LIFT, velocity.z);
    this.spin.set(-velocity.z * 1.6, 0, velocity.x * 1.6);
    ball.place(this.ballPosition, this.shotVelocity, this.spin);
    m.possession = 'loose'; m.shotBy = m.lastShotBy = 'player';
    m.shotOrigin = { x: p.pos.x, z: p.pos.z };
    m.flightSeconds = 0; m.looseSeconds = 0;
    this.ballPrevious.copy(this.ballPosition);
    this.charging = false; this.releasePoseSeconds = 0.32;
    this.trajectory.visible = false;
  }

  private drawTrajectory(): void {
    const attribute = this.trajectory.geometry.getAttribute('position') as THREE.BufferAttribute;
    const velocity = playerShotVelocity(this.ctx.rig.yaw, this.ctx.rig.pitch, this.charge);
    for (let i = 0; i < TRAJECTORY_POINTS; i++) {
      const time = i * TRAJECTORY_DT;
      this.trajectoryPositions[i * 3] = this.ballPosition.x + velocity.x * time;
      this.trajectoryPositions[i * 3 + 1] = this.ballPosition.y + velocity.y * time - 0.5 * BASKETBALL_GRAVITY * time * time;
      this.trajectoryPositions[i * 3 + 2] = this.ballPosition.z + velocity.z * time;
    }
    attribute.clearUpdateRanges(); attribute.addUpdateRange(0, this.trajectoryPositions.length); attribute.needsUpdate = true;
    this.trajectory.geometry.setDrawRange(0, TRAJECTORY_POINTS);
    this.trajectory.visible = true;
  }

  private resolveFlightEnd(m: Match): void {
    const ground = this.ctx.collision.groundAt(this.ballPosition.x, this.ballPosition.z, this.ballPosition.y).y;
    const onCourt = courtContains(m.court.pitch, this.ballPosition.x, this.ballPosition.z, 2.2);
    if (!onCourt && this.ballPosition.y < ground + 1.1) {
      this.givePossession(m.shotBy === 'player' ? 'opponent' : 'player');
    } else if (this.ballPosition.y <= ground + BASKETBALL_BALL_RADIUS + 0.22 || m.flightSeconds > 5.2) {
      m.lastShotBy = m.shotBy;
      m.shotBy = null;
      m.possession = 'loose';
      m.flightSeconds = 0;
      m.looseSeconds = 0;
    }
  }

  private collectLooseBall(m: Match, dt: number): void {
    m.looseSeconds += Math.max(0, dt);
    const ground = this.ctx.collision.groundAt(this.ballPosition.x, this.ballPosition.z, this.ballPosition.y).y;
    if (this.ballPosition.y > ground + 0.86) return;
    const playerDist = Math.hypot(this.ctx.player.pos.x - this.ballPosition.x, this.ctx.player.pos.z - this.ballPosition.z);
    const aiDist = Math.hypot(this.aiPosition.x - this.ballPosition.x, this.aiPosition.z - this.ballPosition.z);
    if (playerDist < 0.95) this.givePossession('player');
    else if (aiDist < 1.05) this.givePossession('opponent');
    else if (m.looseSeconds > 8) this.givePossession(m.lastShotBy === 'player' ? 'opponent' : 'player');
  }

  private givePossession(side: Side): void {
    const m = this.match;
    if (!m) return;
    m.possession = side; m.scored = null;
    m.shotBy = null; m.shotOrigin = null; m.flightSeconds = 0; m.looseSeconds = 0; m.possessionSeconds = 0;
    this.aiLift = 0; this.charging = false; this.charge = 0; this.hasCarryPrevious = false;
    this.updateCarriedBall(1 / 60);
    this.ballPrevious.copy(this.ballPosition);
  }

  private moveOpponent(dt: number): void {
    const m = this.match;
    if (!m) return;
    const p = this.ctx.player.pos, rim = m.target;
    let x: number, z: number;
    if (m.possession === 'player') {
      const dx = rim.rimX - p.x, dz = rim.rimZ - p.z, length = Math.max(0.01, Math.hypot(dx, dz));
      x = p.x + dx / length * 0.92 - dz / length * 0.22;
      z = p.z + dz / length * 0.92 + dx / length * 0.22;
    } else if (m.scored?.side === 'player') {
      x = this.aiPosition.x; z = this.aiPosition.z; // rozehrává hráč, soupeř počká
    } else if (m.possession === 'loose') {
      x = this.ballPosition.x; z = this.ballPosition.z;
    } else {
      ({ x, z } = shootingSpot(this.aiPosition, { x: rim.rimX, z: rim.rimZ }, m.court.pitch, AI_SHOOT_NEAR, AI_SHOOT_RANGE));
    }
    const local = toCourt(m.court.pitch, x, z);
    const lx = clamp(local.localX, -m.court.pitch.width / 2 + 0.48, m.court.pitch.width / 2 - 0.48);
    const lz = clamp(local.localZ, -m.court.pitch.length / 2 + 0.48, m.court.pitch.length / 2 - 0.48);
    const goal = fromCourt(m.court.pitch, lx, lz);
    const dx = goal.x - this.aiPosition.x, dz = goal.z - this.aiPosition.z;
    const distance = Math.hypot(dx, dz), step = Math.min(distance, DEFENDER_SPEED * Math.max(0, dt));
    if (distance > 1e-4) {
      this.aiVelocity.set(dx / distance * step, 0, dz / distance * step);
      this.aiPosition.x += this.aiVelocity.x; this.aiPosition.z += this.aiVelocity.z;
      this.aiHeading = Math.atan2(dx, dz);
    } else this.aiVelocity.set(0, 0, 0);
    // Na místě se střelec dívá na koš a obránce na hráče, ne posledním směrem běhu.
    if (distance < 0.05) {
      const face = m.possession === 'opponent' ? { x: rim.rimX, z: rim.rimZ } : m.possession === 'player' ? p : this.ballPosition;
      this.aiHeading = Math.atan2(face.x - this.aiPosition.x, face.z - this.aiPosition.z);
    }
    const ground = this.ctx.collision.groundAt(this.aiPosition.x, this.aiPosition.z, this.aiPosition.y + 1).y;
    this.aiPosition.y = ground;
    this.opponent.root.position.copy(this.aiPosition);
    this.opponent.root.rotation.set(0, this.aiHeading, 0);
    const speed = dt > 1e-4 ? step / dt : 0;
    // míč nad hlavu zvedne až tam, odkud vystřelí; do té doby dribluje
    const range = Math.hypot(rim.rimX - this.aiPosition.x, rim.rimZ - this.aiPosition.z), ready = range <= AI_SHOOT_RANGE + 0.25 && range >= AI_SHOOT_NEAR - 0.05;
    this.aiLift = m.possession === 'opponent' && ready && m.pauseAfterScore <= 0 && m.possessionSeconds >= AI_SHOT_DELAY - LIFT_SECONDS
      ? Math.min(1, this.aiLift + Math.max(0, dt) / LIFT_SECONDS) : 0;
    this.aiReleaseSeconds = Math.max(0, this.aiReleaseSeconds - dt);
    const held = this.held(false);
    this.opponent.setBall({ at: [held.x, held.y, held.z], r: BASKETBALL_BALL_RADIUS });
    this.opponent.animate(dt, speed, 'basketball', undefined, this.aiLift || this.dribblePhase, undefined,
      this.aiReleaseSeconds > 0 ? 'release' : m.possession !== 'opponent' ? 'guard' : this.aiLift > 0 ? 'gather' : 'dribble');

    if (m.possession === 'player' && !this.charging && Math.hypot(this.aiPosition.x - p.x, this.aiPosition.z - p.z) < STEAL_DISTANCE) {
      m.stealSeconds += Math.max(0, dt);
      if (m.stealSeconds >= STEAL_SECONDS) {
        this.givePossession('opponent');
        this.ctx.hud.notify(t('basketball.stolen'), 'bad');
      }
    } else m.stealSeconds = 0;

    if (m.possession === 'opponent') {
      m.possessionSeconds += Math.max(0, dt);
      if (m.pauseAfterScore > 0) m.pauseAfterScore = Math.max(0, m.pauseAfterScore - dt);
      else if (ready && this.aiLift >= 1 && m.possessionSeconds >= AI_SHOT_DELAY) this.releaseOpponentShot();
    } else if (m.pauseAfterScore > 0) m.pauseAfterScore = Math.max(0, m.pauseAfterScore - dt);
  }

  private releaseOpponentShot(): void {
    const m = this.match, ball = this.ball;
    if (!m || !ball || m.possession !== 'opponent') return;
    const ground = this.ctx.collision.groundAt(this.aiPosition.x, this.aiPosition.z, this.aiPosition.y + 1).y;
    const heading = this.aiHeading, c = Math.cos(heading), s = Math.sin(heading);
    const held = this.held(false);
    this.ballPosition.set(this.aiPosition.x + c * held.x + s * held.z, ground + held.y,
      this.aiPosition.z - s * held.x + c * held.z);
    const range = Math.hypot(m.target.rimX - this.ballPosition.x, m.target.rimZ - this.ballPosition.z);
    const sideX = -(m.target.rimZ - this.ballPosition.z) / Math.max(range, 0.01);
    const sideZ = (m.target.rimX - this.ballPosition.x) / Math.max(range, 0.01);
    const error = AI_SHOT_ERROR[m.opponentShots % AI_SHOT_ERROR.length];
    const aim = { x: m.target.rimX + sideX * error, y: m.target.rimY, z: m.target.rimZ + sideZ * error };
    const velocity = ballisticVelocity(this.ballPosition, aim, shotElevation(this.ballPosition, aim));
    if (!velocity) return;
    this.shotVelocity.set(velocity.x, velocity.y + BASKETBALL_STEP_LIFT, velocity.z);
    this.spin.set(-velocity.z * 1.45, 0, velocity.x * 1.45);
    ball.place(this.ballPosition, this.shotVelocity, this.spin);
    m.possession = 'loose'; m.shotBy = m.lastShotBy = 'opponent';
    m.shotOrigin = { x: this.aiPosition.x, z: this.aiPosition.z };
    m.flightSeconds = 0; m.looseSeconds = 0; m.opponentShots++;
    this.aiLift = 0; this.aiReleaseSeconds = 0.32;
    this.ballPrevious.copy(this.ballPosition);
    this.ballMesh.position.copy(this.ballPosition);
  }

  private scoreBasket(side: Side, points: 1 | 2): void {
    const m = this.match;
    if (!m) return;
    if (side === 'player') {
      m.playerScore += points;
      this.sport.trick('basketball-shot', points);
      this.sport.land(true);
      this.ctx.hud.notify(t('basketball.made', { points: fmtNum(points), player: fmtNum(m.playerScore), opponent: fmtNum(m.opponentScore) }), 'good');
    } else {
      m.opponentScore += points;
      this.ctx.hud.notify(t('basketball.aiMade', { points: fmtNum(points), player: fmtNum(m.playerScore), opponent: fmtNum(m.opponentScore) }), 'bad');
    }
    if ((m.playerScore >= BASKETBALL_TARGET_SCORE && m.playerScore - m.opponentScore >= 2) ||
        (m.opponentScore >= BASKETBALL_TARGET_SCORE && m.opponentScore - m.playerScore >= 2)) {
      m.scored = { side, won: m.playerScore > m.opponentScore, seconds: 0 };
    } else m.scored = { side: side === 'player' ? 'opponent' : 'player', won: null, seconds: 0 };
    m.possession = 'loose'; m.shotBy = null; m.flightSeconds = 0; m.looseSeconds = 0;
    // síťka míč srovná do středu obroučky a přibrzdí, dál padá sám
    const v = netVelocity(this.ballPosition, this.ballVelocity, { x: m.target.rimX, y: m.target.rimY, z: m.target.rimZ });
    this.ball?.place(this.ballPosition, this.shotVelocity.set(v.x, v.y, v.z), this.spin.multiplyScalar(0.3));
  }

  /** Po koši míč dopadne na zem a teprve pak si ho vezme soupeř střelce; po rozhodujícím koši zápas skončí. */
  private settleBasket(m: Match, scored: NonNullable<Match['scored']>, dt: number): void {
    scored.seconds += Math.max(0, dt);
    const ground = this.ctx.collision.groundAt(this.ballPosition.x, this.ballPosition.z, this.ballPosition.y).y;
    if (!m.looseSeconds) {
      if (this.ballPosition.y > ground + BASKETBALL_BALL_RADIUS + 0.06 && scored.seconds < 2) return;
      m.looseSeconds = scored.seconds; // první dopad
    }
    const since = scored.seconds - m.looseSeconds;
    if (scored.won !== null) {
      if (since >= 0.6) this.stop(false);
      return;
    }
    const at = scored.side === 'player' ? this.ctx.player.pos : this.aiPosition;
    if (since < 3 && Math.hypot(at.x - this.ballPosition.x, at.z - this.ballPosition.z) > 1) return;
    this.givePossession(scored.side);
    m.pauseAfterScore = 0.55;
  }

  private setPlayerPose(): void {
    const m = this.match, p = this.ctx.player;
    if (!m) { p.basketballAction = null; p.basketballPhase = 0; return; }
    p.basketballAction = this.releasePoseSeconds > 0 ? 'release'
      : m.possession === 'player' ? (this.charging ? 'gather' : 'dribble') : 'guard';
    p.basketballPhase = this.lift(true) || this.dribblePhase;
    const held = this.held(true);
    p.avatar.setBall({ at: [held.x, held.y, held.z], r: BASKETBALL_BALL_RADIUS });
  }

}
