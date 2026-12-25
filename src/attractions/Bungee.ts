// Occasional fictional mobile-crane event on an open part of the Exhibition Grounds. The real Prague
// operation is outside the map; see docs/BUNGEE.md. Sports mode only, with no operator brands or copied models.
import * as THREE from 'three';
import type { Attractions } from './Attractions';
import { RING_Y, wearHarness, type Harness } from './harness';
import { bungeeDamping, bungeeLoad, bungeeRig, stepBungee, type BungeeState } from '../physics/bungeeRope';
import { fmtNum, t } from '../i18n';
import { bungeeEventOpen } from './bungeeSchedule';
import { mergeParts, part, vcMaterial, disposeObject, makeCrowd, type Crowd } from './common';
import { helpKeys } from '../ui/keyLabels';
import { footSegs } from '../city/StreetFurniture';
import { mulberry32, smoothstep } from '../core/util';
import { viewMove } from '../core/viewMove';
import { bungeeBody, cordSag, hangFrom, stepBody, TAKEOFF_SECONDS, type BungeeBody } from './bungeeMotion';

const BUNGEE_HEIGHT = 50;
const BUNGEE_MASS_KG = 75;
const BUNGEE_REST_LENGTH = 13;
const CORD_EXTENSION_RATIO = 2.6;
const CORD_DAMPING_RATIO = 0.08;
const CONTROL_OFFSET = { x: -5, z: 3 };
/** uvnitř ohrady, mezi podvozkem a zábradlím */
const LANDING_OFFSET = { x: 7, z: 1 };
/** koš je vyosený z osy výložníku, aby hlava ani výložník neležely v pohledu hráče */
const BASKET_OFFSET_Z = 3;
const BASKET_DROP = 3.4;
const BASKET_FLOOR_Y = 0.18;
const BOOM_PIVOT = 2.3;
const BOOM_START = 22;
const BOOM_END_X = 15;
const BOOM_END_Y = BUNGEE_HEIGHT + BASKET_DROP - BOOM_PIVOT;
const BOOM_MAX_LENGTH = Math.hypot(BOOM_END_X, BOOM_END_Y);
const BOOM_MAX_ANGLE = Math.atan2(BOOM_END_Y, BOOM_END_X);
const BOOM_START_ANGLE = Math.asin((BASKET_DROP + BASKET_FLOOR_Y - BOOM_PIVOT) / BOOM_START);
const BOOM_SECTIONS = [22, 18, 18] as const;
const BOOM_OVERLAP = (BOOM_SECTIONS[0] + BOOM_SECTIONS[1] + BOOM_SECTIONS[2] - BOOM_MAX_LENGTH) / 2;
const LIFT_SECONDS = 27.5;
/** otevření branky koše a krok na hranu */
const EDGE_SECONDS = 2.5;
/** místo skokana na podlaze koše: při jízdě za zavřenou brankou a na hraně před skokem */
const STAND_X = 0.36, EDGE_X = 0.92;
const GATE_X = 0.98, GATE_HALF = 0.82;
const GATE_OPEN = 1.95;
/** závěs lana pod přední hranou koše */
const CORD_X = 1.12, CORD_Y = -0.06;
const JUMP_MIN_SECONDS = 26;
const JUMP_MAX_SECONDS = 42;
const LOWER_SPEED = 2.2;
const BUILD_RADIUS = 700;
const RELEASE_RADIUS = 850;
const ROPE_SEGMENTS = 44;
/** poslední dílky lana vedou při letu hlavou napřed od úchytu pod paží nahoru */
const ROPE_LEAD = 6;
const ROPE_WIDTH = 0.045;
const UP = new THREE.Vector3(0, 1, 0);
const COLLISION_KEY = 'bungee-crane';

/** Open lawn northwest of the Industrial Palace; reuses the OSM-derived location used by the fair. */
const BUNGEE_SITE = { x: 400, z: -2235 } as const;

type Phase = 'ascent' | 'ready' | 'jump' | 'lower' | 'return';

interface RigSnapshot {
  yaw: number;
  pitch: number;
  distance: number;
  targetDistance: number;
  height: number;
  follow: boolean;
  followYaw: number;
  firstPerson: boolean;
}

interface Session {
  phase: Phase;
  elapsed: number;
  total: number;
  rig: ReturnType<typeof bungeeRig>;
  rope: BungeeState | null;
  anchor: THREE.Vector3;
  launchHeading: number;
  body: BungeeBody;
  /** 0 = skokan za zavřenou brankou, 1 = na hraně koše */
  edge: number;
  launched: boolean;
  /** s od pokynu ke skoku, běží i při spouštění */
  jumpTime: number;
  /** směr, kterým míří tělo nahoru (vyhlazený směr lana) */
  up: THREE.Vector3;
  returnHeading: number;
  returnFrom: number;
  lowerFrom: THREE.Vector3 | null;
  lowerTarget: THREE.Vector3 | null;
  previousVy: number;
  bounces: number;
  maxStretch: number;
  peakG: number;
}

interface CraneParts {
  root: THREE.Group;
  boom: THREE.Group;
  boomSections: THREE.Group[];
  head: THREE.Group;
  basket: THREE.Group;
  gate: THREE.Object3D;
  suspension: THREE.Group;
  crowd: Crowd;
  rope: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  ropePositions: Float32Array;
  anchor: THREE.Vector3;
  groundY: number;
  boomLength: number;
  boomAngle: number;
}

/** One playable platform lift, jump, damped swing, and controlled lowering. */
export class Bungee {
  private crane: CraneParts | null = null;
  private session: Session | null = null;
  private harness: Harness | null = null;
  private rigSnapshot: RigSnapshot | null = null;
  private readonly _control = { x: BUNGEE_SITE.x + CONTROL_OFFSET.x, z: BUNGEE_SITE.z + CONTROL_OFFSET.z };
  private readonly ropeStart = new THREE.Vector3();
  private readonly ropeEnd = new THREE.Vector3();
  private readonly ropeDelta = new THREE.Vector3();
  private readonly ropeDirection = new THREE.Vector3();
  private readonly ropeMiddle = new THREE.Vector3();
  private readonly ropeView = new THREE.Vector3();
  private readonly ropeSide = new THREE.Vector3();
  private readonly ropePoint = new THREE.Vector3();
  private readonly ropeLead = new THREE.Vector3();
  private readonly swingUp = new THREE.Vector3();
  private readonly swingTilt = new THREE.Quaternion();
  private readonly swingTurn = new THREE.Quaternion();
  private readonly ringAt = new THREE.Vector3();

  constructor(private readonly a: Attractions) {}

  get active(): boolean { return this.session !== null; }
  get built(): boolean { return this.crane !== null; }
  get phase(): Phase | 'idle' { return this.session?.phase ?? 'idle'; }
  get eventOpen(): boolean { return bungeeEventOpen(this.a.ctx.gameMode, this.a.day, this.a.hour); }
  get controlPoint(): { x: number; z: number } { return { ...this._control }; }
  get bounceCount(): number { return this.session?.bounces ?? 0; }
  get maxStretch(): number { return this.session?.maxStretch ?? 0; }
  get peakG(): number { return this.session?.peakG ?? 0; }
  /** mezera mezi koncem nakresleného lana a kroužkem postroje (m), pro test */
  get cordGap(): number {
    if (!this.crane || !this.harness) return Infinity;
    const p = this.crane.ropePositions, o = ROPE_SEGMENTS * 6, r = this.crane.root.position, ring = this.harness.ring.getWorldPosition(this.ringAt);
    return Math.hypot((p[o] + p[o + 3]) / 2 + r.x - ring.x, (p[o + 1] + p[o + 4]) / 2 + r.y - ring.y, (p[o + 2] + p[o + 5]) / 2 + r.z - ring.z);
  }
  get stiffness(): number { return this.session?.rig.stiffness ?? bungeeRig(BUNGEE_MASS_KG, BUNGEE_REST_LENGTH, CORD_EXTENSION_RATIO, CORD_DAMPING_RATIO).stiffness; }
  get damping(): number { return this.session?.rig.damping ?? bungeeDamping(BUNGEE_MASS_KG, this.stiffness, CORD_DAMPING_RATIO); }

  update(dt: number): void {
    const { ctx } = this.a;
    if (this.session && (ctx.player.mode !== 'cutscene' || !ctx.outdoors)) {
      this.finish(true);
      return;
    }

    const camera = ctx.camera.position;
    const distance = Math.hypot(camera.x - BUNGEE_SITE.x, camera.z - BUNGEE_SITE.z);
    const shouldBuild = this.session !== null || (ctx.outdoors && this.eventOpen && distance < BUILD_RADIUS);
    if (!this.crane && shouldBuild && this.a.ready(BUNGEE_SITE.x, BUNGEE_SITE.z, 80)) this.build();
    if (this.crane && !this.session && (!this.eventOpen || distance > RELEASE_RADIUS)) this.disposeCrane();
    if (!this.crane) return;

    if (this.session) this.updateSession(dt);
    this.a.tickCrowd(this.crane.crowd, dt);
    if (this.session) {
      this.offerSessionAction();
      return;
    }

    if (!this.eventOpen || !ctx.canTravel) return;
    const p = ctx.player.pos;
    const d = Math.hypot(p.x - this._control.x, p.z - this._control.z);
    if (d < 4.5) ctx.offerInteraction({ key: 'KeyE', label: t('bungee.offer'), dist: d, action: () => this.openBriefing() });
  }

  /** Keep the mission line visible during the lift and swing. */
  status(): string {
    const session = this.session;
    if (!session) return '';
    if (session.phase === 'ascent' || session.phase === 'return') {
      const height = this.crane ? Math.max(0, this.crane.basket.position.y) : 0;
      return session.phase === 'return'
        ? t('bungee.statusReturn', { height: fmtNum(height, 1, 0) })
        : t('bungee.statusAscent', { height: fmtNum(height, 1, 0), total: fmtNum(BUNGEE_HEIGHT) });
    }
    if (session.phase === 'ready') return t('bungee.statusReady', { total: fmtNum(BUNGEE_HEIGHT) });
    if (session.phase === 'lower') {
      const height = this.a.ctx.player.pos.y - (this.crane?.groundY ?? 0);
      return t('bungee.statusLower', { height: fmtNum(Math.max(0, height), 1, 0) });
    }
    const height = session.rope ? session.rope.position.y - (this.crane?.groundY ?? 0) : BUNGEE_HEIGHT;
    const speed = session.rope ? Math.hypot(session.rope.velocity.x, session.rope.velocity.y, session.rope.velocity.z) : 0;
    return t('bungee.statusJump', { height: fmtNum(Math.max(0, height), 1, 0), speed: fmtNum(speed, 1) });
  }

  /** Safe cleanup when entering an interior, teleporting, or leaving the activity. */
  cancel(): void {
    if (this.session) this.finish(true);
  }

  private openBriefing(): void {
    if (!this.eventOpen || !this.a.ctx.canTravel || !this.crane) return;
    const controls = this.a.ctx.input.touchMode ? t('bungee.controls.touch') : t('bungee.controls', helpKeys(this.a.ctx.input.bindings));
    this.a.ctx.hud.dialog(t('bungee.title'), `<p>${t('bungee.briefing', { height: fmtNum(BUNGEE_HEIGHT), mass: fmtNum(BUNGEE_MASS_KG) })}</p><p>${t('bungee.notice')}</p><p>${controls}</p>`, [
      { label: t('bungee.begin'), action: () => this.begin() },
    ]);
  }

  private begin(): void {
    const { ctx } = this.a;
    if (!this.eventOpen || !ctx.canTravel || !this.crane || ctx.input.uiOpen) return;
    const player = ctx.player, rig = ctx.rig;
    this.rigSnapshot = {
      yaw: rig.yaw, pitch: rig.pitch, distance: rig.distance, targetDistance: rig.targetDistance,
      height: rig.height, follow: rig.follow, followYaw: rig.followYaw, firstPerson: rig.firstPerson,
    };
    this.session = {
      phase: 'ascent', elapsed: 0, total: 0,
      rig: bungeeRig(BUNGEE_MASS_KG, BUNGEE_REST_LENGTH, CORD_EXTENSION_RATIO, CORD_DAMPING_RATIO),
      rope: null, anchor: new THREE.Vector3(), launchHeading: Math.PI / 2,
      body: bungeeBody(), edge: 0, launched: false, jumpTime: 0, up: new THREE.Vector3(0, 1, 0),
      returnHeading: player.heading, returnFrom: 0, lowerFrom: null, lowerTarget: null,
      previousVy: 0, bounces: 0, maxStretch: 0, peakG: 0,
    };
    this.setCrane(0);
    player.mode = 'cutscene';
    player.setVisible(true);
    player.skating = false;
    player.swimming = false;
    player.onGround = false;
    player.vel.set(0, 0, 0);
    player.heading = 0;
    this.attachHarness();
    rig.firstPerson = false;
    // View from outside the boom tip, facing the city: the boom remains behind the player.
    rig.yaw = rig.followYaw = -Math.PI / 2;
    rig.pitch = 0.42;
    rig.setMode(9, 2.0, false);
    this.placeOnBasket(0);
    rig.target.copy(player.pos);
    rig.snap();
    ctx.hud.notify(t('bungee.liftStarted'), 'info', 5000);
  }

  private offerSessionAction(): void {
    const session = this.session;
    if (!session) return;
    if (session.phase === 'ready') {
      this.a.ctx.offerInteraction({ key: 'KeyE', label: t('bungee.jump'), dist: -1000, action: () => this.jump() });
      this.a.ctx.offerInteraction({ key: 'KeyF', label: t('bungee.cancel'), dist: -999, action: () => this.returnToGround() });
    } else if (session.phase === 'ascent') {
      this.a.ctx.offerInteraction({ key: 'KeyF', label: t('bungee.cancel'), dist: -1000, action: () => this.returnToGround() });
    } else if (session.phase === 'jump' && session.launched) {
      this.a.ctx.offerInteraction({ key: 'KeyF', label: t('bungee.lowerNow'), dist: -1000, action: () => this.lower(true) });
    }
  }

  private updateSession(dt: number): void {
    const session = this.session, crane = this.crane;
    if (!session || !crane) return;
    // převlečení postaví novou kostru a postroj by zůstal na staré: skok bezpečně skončí
    if (this.harness && !this.worn(this.harness)) { this.finish(true); return; }
    session.total += dt;
    session.elapsed += dt;
    if (session.phase === 'ascent') {
      const progress = smoothstep(0, 1, session.elapsed / LIFT_SECONDS);
      this.setCrane(progress);
      session.edge = smoothstep(0, 1, (session.elapsed - LIFT_SECONDS) / EDGE_SECONDS);
      this.placeOnBasket(dt);
      if (session.edge >= 1) {
        session.phase = 'ready'; session.elapsed = 0;
        this.a.ctx.hud.notify(t('bungee.ready'), 'good', 5500);
      }
      return;
    }
    if (session.phase === 'return') {
      // nejdřív krok zpátky a zavřít branku, pak dolů
      const back = session.edge > 0 ? Math.max(0, session.edge - dt / EDGE_SECONDS) : 0;
      if (back !== session.edge) { session.edge = back; session.elapsed = 0; }
      const progress = session.returnFrom * (1 - smoothstep(0, 1, session.elapsed / 5));
      this.setCrane(progress);
      this.placeOnBasket(dt);
      if (progress <= 0.001) this.finish(true);
      return;
    }
    if (session.phase === 'ready') {
      this.setCrane(1);
      this.placeOnBasket(dt);
      return;
    }
    if (session.phase === 'jump') {
      this.stepJump(dt, session);
      return;
    }
    this.stepLower(dt, session);
  }

  private jump(): void {
    const session = this.session, crane = this.crane;
    if (!session || session.phase !== 'ready' || !crane || !this.a.ctx.outdoors) return;
    session.phase = 'jump'; session.elapsed = 0;
    this.a.ctx.rig.setMode(11, 1.8, false);
    this.a.ctx.rig.pitch = -0.06;
    crane.rope.visible = true;
    crane.rope.material.color.set('#f3a52f');
    this.a.ctx.hud.notify(t('bungee.jumping'), 'info', 4500);
  }

  /** Odlepí skokana od hrany: od té chvíle se počítá pohyb úchytu postroje a tělo visí za ním. */
  private launch(session: Session): void {
    const crane = this.crane, harness = this.harness;
    if (!crane || !harness) return;
    const { x, y, z } = harness.ring.getWorldPosition(this.ringAt);
    session.anchor.copy(crane.anchor).add(crane.root.position);
    session.rope = { position: { x, y, z }, velocity: { x: Math.sin(session.launchHeading) * 1.6, y: 1, z: Math.cos(session.launchHeading) * 1.6 } };
    session.previousVy = session.rope.velocity.y;
    session.launched = true;
  }

  private stepJump(dt: number, session: Session): void {
    if (!session.launched) {
      stepBody(session.body, { time: session.elapsed, load: 0, landing: Infinity }, dt);
      this.placeOnBasket(dt);
      if (session.elapsed >= TAKEOFF_SECONDS) this.launch(session);
      return;
    }
    const s = session.rope, crane = this.crane;
    if (!s || !crane) return;
    const { input, player, rig } = this.a.ctx;
    const sway = input.axis('KeyA', 'KeyD'), track = input.axis('KeyS', 'KeyW');
    const [driveX, driveZ] = viewMove(rig.yaw, track * 1.25, sway * 1.25), drive = { x: driveX, y: 0, z: driveZ };
    const load = bungeeLoad(s, session.anchor, session.rig);
    session.maxStretch = Math.max(session.maxStretch, load.extension);
    session.peakG = Math.max(session.peakG, load.tension / (session.rig.massKg * session.rig.gravity));
    const next = stepBungee(s, session.anchor, session.rig, Math.min(dt, 0.05), drive);
    if (session.previousVy < 0 && next.velocity.y >= 0 && session.elapsed > 0.5) session.bounces++;
    session.previousVy = next.velocity.y;
    session.rope = next;
    stepBody(session.body, { time: session.elapsed, load: load.tension / (session.rig.massKg * session.rig.gravity), landing: Infinity }, Math.min(dt, 0.05));
    player.vel.set(next.velocity.x, next.velocity.y, next.velocity.z);
    this.hang(session, next.position, load.tension / (session.rig.massKg * session.rig.gravity), dt);
    const ground = this.a.ctx.collision.groundAt(next.position.x, next.position.z, next.position.y);
    const rootY = next.position.y - this.ringHeight();
    if ((!ground.water && rootY <= ground.y + 2.4) || (session.bounces >= 4 && session.elapsed >= JUMP_MIN_SECONDS) || session.elapsed >= JUMP_MAX_SECONDS) {
      this.lower(false);
    }
  }

  private lower(cancelled: boolean): void {
    const session = this.session, crane = this.crane;
    if (!session || !crane || !session.rope || session.phase !== 'jump') return;
    session.jumpTime = session.elapsed;
    session.phase = 'lower'; session.elapsed = 0;
    session.lowerFrom = new THREE.Vector3(session.rope.position.x, session.rope.position.y, session.rope.position.z);
    const target = this.a.ctx.collision.groundAt(BUNGEE_SITE.x + LANDING_OFFSET.x, BUNGEE_SITE.z + LANDING_OFFSET.z, Infinity);
    session.lowerTarget = new THREE.Vector3(BUNGEE_SITE.x + LANDING_OFFSET.x, target.y + 0.02 + this.ringHeight(), BUNGEE_SITE.z + LANDING_OFFSET.z);
    crane.rope.material.color.set(cancelled ? '#f4d35e' : '#e0a847');
    this.a.ctx.hud.notify(t(cancelled ? 'bungee.recovery' : 'bungee.lowering'), 'info', 4500);
  }

  private stepLower(dt: number, session: Session): void {
    const crane = this.crane, from = session.lowerFrom, target = session.lowerTarget;
    if (!crane || !from || !target) { this.finish(true); return; }
    const player = this.a.ctx.player;
    const d = from.distanceTo(target), duration = Math.max(0.25, d / LOWER_SPEED);
    const progress = smoothstep(0, 1, session.elapsed / duration);
    const at = this.ringAt.lerpVectors(from, target, progress);
    player.vel.set(0, 0, 0);
    stepBody(session.body, { time: session.jumpTime += dt, load: 1, landing: at.y - target.y }, dt);
    this.hang(session, at.clone(), smoothstep(0, 4, at.y - target.y), dt);
    if (progress >= 1) this.finish(false);
  }

  private returnToGround(): void {
    const session = this.session;
    if (!session || (session.phase !== 'ascent' && session.phase !== 'ready')) return;
    session.returnFrom = session.phase === 'ready' ? 1 : smoothstep(0, 1, session.elapsed / LIFT_SECONDS);
    if (session.returnFrom < 0.001) { this.finish(true); return; }
    session.phase = 'return'; session.elapsed = 0;
  }

  private placeOnBasket(dt: number): void {
    const crane = this.crane, player = this.a.ctx.player;
    if (!crane) return;
    const p = crane.basket.position;
    const session = this.session, edge = session?.edge ?? 0, walking = edge > 0 && edge < 1;
    crane.gate.rotation.y = GATE_OPEN * smoothstep(0, 0.4, edge);
    const step = STAND_X + (EDGE_X - STAND_X) * smoothstep(0.35, 1, edge);
    player.pos.set(crane.root.position.x + p.x + step, crane.root.position.y + p.y + BASKET_FLOOR_Y + 0.01, crane.root.position.z + p.z);
    player.vel.set(0, 0, 0); player.speed = 0; player.onGround = true;
    player.heading = session?.launchHeading ?? Math.PI / 2;
    if (session && edge >= 1) {
      player.avatar.setBungee(session.body.pose);
      player.avatar.animate(dt, 0, 'bungee');
    } else player.avatar.animate(dt, walking && edge > 0.35 ? 0.4 : 0, walking ? 'ground' : 'bungeePlatform');
    player.sync();
    if (session && edge >= 1) player.avatar.root.rotateX(session.body.pitch);
    player.avatar.root.updateMatrixWorld(true);
    this.followPlayer();
    crane.rope.visible = edge > 0;
    this.updateRope();
  }

  /** výška kroužku postroje nad chodidly ve stoje */
  private ringHeight(): number {
    const { dims, scale } = this.a.ctx.player.avatar;
    return (dims.chestY + RING_Y) * scale;
  }

  /** Pověsí postavu kroužkem postroje přesně do bodu `end`; tělo míří za lanem podle jeho tahu. */
  private hang(session: Session, end: { x: number; y: number; z: number }, load: number, dt: number): void {
    const player = this.a.ctx.player, { body, up } = session, root = player.avatar.root;
    if (!this.harness) return;
    const goal = this.swingUp.subVectors(session.anchor, this.ropeEnd.set(end.x, end.y, end.z)).normalize();
    if (goal.y < 0.3) goal.copy(UP); else goal.lerp(UP, 1 - smoothstep(0, 1, load)).normalize();
    up.lerp(goal, 1 - Math.exp(-dt * 4)).normalize();
    player.speed = 0;
    player.heading = session.launchHeading + body.twist;
    player.onGround = false; player.swimming = false;
    player.avatar.setBungee(body.pose);
    player.avatar.animate(dt, 0, 'bungee');
    player.sync();
    root.quaternion.copy(this.swingTilt.setFromUnitVectors(UP, up)).multiply(this.swingTurn.setFromAxisAngle(UP, player.heading));
    root.rotateX(body.pitch);
    hangFrom(root, this.harness.ring, end);
    player.pos.copy(root.position);
    this.a.ctx.rig.target.set(end.x, end.y - this.ringHeight(), end.z);
    this.updateRope();
  }

  private followPlayer(): void {
    const { player, rig } = this.a.ctx;
    rig.target.copy(player.pos);
  }

  private attachHarness(): void {
    const player = this.a.ctx.player;
    if (this.harness) this.removeHarness();
    // měří se ve stoji: dokončit přechod z chůze
    for (let i = 0; i < 2; i++) player.avatar.animate(1, 0, 'ground');
    this.harness = wearHarness(player.avatar);
  }

  private worn({ ring }: Harness): boolean {
    let o: THREE.Object3D | null = ring;
    while (o && o !== this.a.ctx.player.avatar.root) o = o.parent;
    return o !== null;
  }

  private removeHarness(): void {
    if (!this.harness) return;
    const { parts, ring, side } = this.harness;
    for (const mesh of parts) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    parts[0].material.dispose();
    ring.removeFromParent(); side.removeFromParent();
    this.harness = null;
    this.a.ctx.player.avatar.setBungee(null);
  }

  private finish(cancelled: boolean): void {
    const session = this.session, crane = this.crane;
    if (!session) return;
    this.session = null;
    this.removeHarness();
    if (crane) {
      crane.rope.visible = false;
      this.setCrane(0);
    }
    const player = this.a.ctx.player;
    player.mode = 'foot';
    player.setVisible(true);
    player.swimming = false;
    player.skating = false;
    player.onGround = true;
    player.vel.set(0, 0, 0);
    player.spawn(BUNGEE_SITE.x + LANDING_OFFSET.x, BUNGEE_SITE.z + LANDING_OFFSET.z, session.launched ? player.heading : session.returnHeading);
    player.mode = 'foot';
    player.avatar.animate(0, 0, 'ground');
    player.sync();
    const snapshot = this.rigSnapshot;
    if (snapshot) {
      const rig = this.a.ctx.rig;
      rig.setMode(snapshot.targetDistance, snapshot.height, snapshot.follow);
      rig.distance = snapshot.distance;
      rig.yaw = snapshot.yaw;
      rig.pitch = snapshot.pitch;
      rig.followYaw = snapshot.followYaw;
      rig.firstPerson = snapshot.firstPerson;
      rig.target.copy(player.pos);
      rig.snap();
    }
    this.rigSnapshot = null;
    this.a.ctx.hud.notify(t(cancelled ? 'bungee.cancelled' : 'bungee.complete'), cancelled ? 'info' : 'good', 6000);
  }

  private build(): void {
    const { ctx } = this.a;
    const ground = ctx.collision.groundAt(BUNGEE_SITE.x, BUNGEE_SITE.z, Infinity);
    if (ground.water) return;
    const root = new THREE.Group();
    root.name = 'bungee-crane';
    root.position.set(BUNGEE_SITE.x, ground.y, BUNGEE_SITE.z);
    const footPoints = [
      [-3.35, -3.0], [-3.35, 3.0], [3.35, -3.0], [3.35, 3.0],
    ] as const;
    const footOffsets = footPoints.map(([x, z]) => ctx.collision.groundAt(BUNGEE_SITE.x + x, BUNGEE_SITE.z + z, Infinity).y - ground.y);
    const base = baseGeometry();
    const baseMesh = new THREE.Mesh(base, vcMaterial(0.65));
    baseMesh.name = 'bungee-crane-base';
    baseMesh.castShadow = true; baseMesh.receiveShadow = true;
    root.add(baseMesh);

    // Patky se osazují podle výšky terénu pod každým stabilizátorem, ne podle středu podvozku.
    const outriggerMat = vcMaterial(0.65);
    for (let i = 0; i < footPoints.length; i++) {
      const [x, z] = footPoints[i], dy = footOffsets[i];
      const pad = new THREE.Mesh(part(new THREE.BoxGeometry(1.05, 0.1, 0.86), { color: '#b8c0c3' }), outriggerMat);
      pad.name = `bungee-outrigger-pad-${i}`;
      pad.position.set(x, dy + 0.05, z);
      pad.castShadow = true; pad.receiveShadow = true;
      pad.userData.terrainY = ground.y + dy;
      root.add(pad);
      const jack = new THREE.Mesh(part(new THREE.BoxGeometry(0.3, 0.65, 0.3), { color: '#d3a82e' }), outriggerMat);
      jack.name = `bungee-outrigger-jack-${i}`;
      jack.position.set(x, dy + 0.475, z);
      jack.castShadow = true; jack.receiveShadow = true;
      root.add(jack);
    }

    const boom = new THREE.Group();
    boom.name = 'bungee-boom';
    boom.position.y = BOOM_PIVOT;
    const boomSections = BOOM_SECTIONS.map((length, i) => {
      const group = new THREE.Group();
      group.name = `bungee-boom-section-${i + 1}`;
      const radii = [0.39, 0.32, 0.25];
      const colors = ['#d7dcde', '#c4a34a', '#e3b32e'];
      const mesh = new THREE.Mesh(boomSectionGeometry(length, radii[i], colors[i]), vcMaterial(0.57));
      mesh.name = `bungee-boom-section-mesh-${i + 1}`;
      mesh.frustumCulled = false;
      mesh.castShadow = true; mesh.receiveShadow = true;
      group.add(mesh);
      boom.add(group);
      return group;
    });
    const head = new THREE.Group();
    head.name = 'bungee-crane-head';
    const headMesh = new THREE.Mesh(craneHeadGeometry(), vcMaterial(0.57));
    headMesh.name = 'bungee-crane-head-body';
    headMesh.castShadow = true; headMesh.receiveShadow = true;
    head.add(headMesh);
    const pulley = new THREE.Mesh(pulleyGeometry(), vcMaterial(0.48));
    pulley.name = 'bungee-crane-pulley';
    pulley.castShadow = true; pulley.receiveShadow = true;
    head.add(pulley);
    boom.add(head);
    root.add(boom);

    const basket = new THREE.Group();
    basket.name = 'bungee-platform';
    const basketMesh = new THREE.Mesh(basketGeometry(), vcMaterial(0.58));
    basketMesh.name = 'bungee-platform-frame';
    basketMesh.castShadow = true; basketMesh.receiveShadow = true;
    basket.add(basketMesh);
    const gate = new THREE.Mesh(gateGeometry(), vcMaterial(0.58));
    gate.name = 'bungee-platform-gate';
    gate.position.set(GATE_X, 0, -GATE_HALF);
    gate.castShadow = true;
    basket.add(gate);
    root.add(basket);

    const suspension = new THREE.Group();
    suspension.name = 'bungee-platform-suspension';
    const wires: THREE.BufferGeometry[] = [];
    // Cables are anchored to the rear edge so the camera-facing side of the basket stays open.
    for (const x of [-0.9, -0.5]) for (const z of [-0.72, 0.72]) {
      const start = new THREE.Vector3(0, -0.12, Math.sign(z) * 0.42);
      const end = new THREE.Vector3(x, -(BASKET_DROP - 1.22), BASKET_OFFSET_Z + z);
      wires.push(beam(start, end, 0.055, 0.055, '#6d777c'));
    }
    const suspensionMesh = new THREE.Mesh(mergeParts(wires), vcMaterial(0.5));
    suspensionMesh.name = 'bungee-platform-suspension-cables';
    suspensionMesh.castShadow = true; suspensionMesh.receiveShadow = true;
    suspension.add(suspensionMesh);
    root.add(suspension);

    const obstacles = groundObstacles(ctx.scene);
    const barriers = barrierGeometry(ctx, ground.y, obstacles);
    if (barriers) {
      const barrierMesh = new THREE.Mesh(barriers, vcMaterial(0.72));
      barrierMesh.name = 'bungee-site-barriers';
      barrierMesh.castShadow = true; barrierMesh.receiveShadow = true;
      root.add(barrierMesh);
    }
    const crowd = makeCrowd(crowdSpots(ctx, obstacles), mulberry32(240), this.a.crowdOpts({ looks: 8 }));
    crowd.name = 'bungee-spectators';

    const ropePositions = new Float32Array((ROPE_SEGMENTS + 1) * 2 * 3);
    const ropeGeometry = new THREE.BufferGeometry();
    ropeGeometry.setAttribute('position', new THREE.BufferAttribute(ropePositions, 3).setUsage(THREE.DynamicDrawUsage));
    const indices: number[] = [];
    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const a = i * 2, b = a + 2;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
    ropeGeometry.setIndex(indices);
    const ropeMaterial = new THREE.MeshBasicMaterial({ color: '#f3a52f', side: THREE.DoubleSide, toneMapped: false });
    const rope = new THREE.Mesh(ropeGeometry, ropeMaterial);
    rope.name = 'bungee-rope'; rope.visible = false; rope.frustumCulled = false;
    root.add(rope);
    ctx.scene.add(root);
    ctx.scene.add(crowd);
    // The chassis and the control box are solid; the basket and the boom head stay free for boarding.
    ctx.collision.addSegs(COLLISION_KEY, [
      ...footSegs(BUNGEE_SITE.x, BUNGEE_SITE.z, 0, 4.55, 1.28, ground.y - 0.3, ground.y + 3),
      ...footPoints.flatMap(([x, z], i) => {
        const gy = ground.y + footOffsets[i];
        return footSegs(BUNGEE_SITE.x + x, BUNGEE_SITE.z + z, 0, 0.46, 0.42, gy - 0.05, gy + 0.95);
      }),
      ...footSegs(this._control.x, this._control.z, 0, 0.4, 0.36, ground.y - 0.3, ground.y + 1.06),
    ]);
    this.crane = { root, boom, boomSections, head, basket, gate, suspension, crowd, rope, ropePositions, anchor: new THREE.Vector3(), groundY: ground.y, boomLength: BOOM_START, boomAngle: 0 };
    this.setCrane(0);
  }

  private setCrane(progress: number): void {
    const crane = this.crane;
    if (!crane) return;
    const u = Math.max(0, Math.min(1, progress));
    const length = BOOM_START + (BOOM_MAX_LENGTH - BOOM_START) * u;
    const angle = BOOM_START_ANGLE + (BOOM_MAX_ANGLE - BOOM_START_ANGLE) * u;
    crane.boomLength = length; crane.boomAngle = angle;
    crane.boom.rotation.z = angle;
    const x = length * Math.cos(angle), top = BOOM_PIVOT + length * Math.sin(angle);
    const sec1Start = BOOM_START - BOOM_SECTIONS[1];
    const sec1End = BOOM_SECTIONS[0] - BOOM_OVERLAP;
    const sec2Start = BOOM_START - BOOM_SECTIONS[2];
    const sec2End = BOOM_MAX_LENGTH - BOOM_SECTIONS[2];
    crane.boomSections[0].position.x = 0;
    crane.boomSections[1].position.x = sec1Start + (sec1End - sec1Start) * u;
    crane.boomSections[2].position.x = sec2Start + (sec2End - sec2Start) * u;
    crane.head.position.set(length, 0, 0);
    // Cord support sits under the front edge of the basket floor; the pulley remains a separate, unscaled head assembly.
    crane.anchor.set(x + CORD_X, top - BASKET_DROP + CORD_Y, BASKET_OFFSET_Z);
    crane.basket.position.set(x, top - BASKET_DROP, BASKET_OFFSET_Z);
    crane.basket.rotation.set(0, 0, 0);
    crane.suspension.position.set(x, top, 0);
    crane.root.updateMatrixWorld(true);
  }

  /** Nakreslí lano od závěsu pod košem ke kroužku postroje. */
  private updateRope(): void {
    const crane = this.crane, harness = this.harness, body = this.session?.body;
    if (!crane || !harness || !body) return;
    const start = this.ropeStart.copy(crane.anchor).add(crane.root.position);
    const ring = harness.ring.getWorldPosition(this.ringAt);
    // hlavou napřed by přímé lano prošlo hrudníkem, vede proto od kroužku pod paží
    const lead = harness.side.getWorldPosition(this.ropeLead).lerp(ring, 1 - smoothstep(0.3, 0.75, body.pitch));
    const end = this.ropeEnd.copy(lead);
    const delta = this.ropeDelta.subVectors(end, start), distance = delta.length();
    const direction = distance > 1e-6 ? this.ropeDirection.copy(delta).multiplyScalar(1 / distance) : this.ropeDirection.set(0, -1, 0);
    const mid = this.ropeMiddle.copy(start).add(end).multiplyScalar(0.5);
    const towardCamera = this.ropeView.subVectors(this.a.ctx.camera.position, mid);
    const side = this.ropeSide.crossVectors(direction, towardCamera);
    if (side.lengthSq() < 1e-6) side.crossVectors(direction, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0); else side.normalize();
    const sag = cordSag(distance, BUNGEE_REST_LENGTH), main = ROPE_SEGMENTS - ROPE_LEAD;
    const pos = crane.rope.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i <= ROPE_SEGMENTS; i++) {
      const u = Math.min(1, i / main), c = this.ropePoint.copy(start).lerp(end, u);
      c.y -= sag * 4 * u * (1 - u);
      if (i > main) c.lerp(ring, (i - main) / ROPE_LEAD);
      c.sub(crane.root.position);
      const o = i * 6;
      crane.ropePositions[o] = c.x + side.x * ROPE_WIDTH * 0.5;
      crane.ropePositions[o + 1] = c.y + side.y * ROPE_WIDTH * 0.5;
      crane.ropePositions[o + 2] = c.z + side.z * ROPE_WIDTH * 0.5;
      crane.ropePositions[o + 3] = c.x - side.x * ROPE_WIDTH * 0.5;
      crane.ropePositions[o + 4] = c.y - side.y * ROPE_WIDTH * 0.5;
      crane.ropePositions[o + 5] = c.z - side.z * ROPE_WIDTH * 0.5;
    }
    pos.needsUpdate = true;
  }

  private disposeCrane(): void {
    if (!this.crane) return;
    this.a.ctx.collision.removeTile(COLLISION_KEY);
    this.crane.root.removeFromParent();
    this.crane.crowd.removeFromParent();
    disposeObject(this.crane.crowd);
    disposeObject(this.crane.root);
    this.crane = null;
  }
}

function box(size: [number, number, number], color: string, pos: [number, number, number], rot?: [number, number, number]): THREE.BufferGeometry {
  return part(new THREE.BoxGeometry(...size), { color, pos, rot });
}

function beam(start: THREE.Vector3, end: THREE.Vector3, width: number, depth: number, color: string): THREE.BufferGeometry {
  const direction = end.clone().sub(start), length = direction.length();
  const geometry = new THREE.BoxGeometry(width, length, depth);
  const rotation = new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize());
  geometry.applyMatrix4(new THREE.Matrix4().compose(start.clone().add(end).multiplyScalar(0.5), rotation, new THREE.Vector3(1, 1, 1)));
  return part(geometry, { color });
}

function baseGeometry(): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [
    box([9.1, 0.78, 2.55], '#414a50', [0, 0.75, 0]),
    box([2.4, 1.9, 2.0], '#b8bec1', [-2.8, 2.05, 0]),
    box([2.15, 0.62, 2.08], '#283e4c', [-2.86, 2.25, 0]),
    box([2.2, 0.22, 2.1], '#d9a92e', [-0.8, 1.25, 0]),
    part(new THREE.CylinderGeometry(1.25, 1.45, 1.05, 12), { color: '#5d6468', pos: [0.5, 1.65, 0] }),
    box([0.7, 1.25, 0.6], '#41484d', [2.0, 1.7, 0]),
    box([0.8, 0.72, 0.72], '#f1bb3c', [CONTROL_OFFSET.x, 0.62, CONTROL_OFFSET.z]),
    box([0.62, 0.08, 0.62], '#3d555f', [CONTROL_OFFSET.x, 1.02, CONTROL_OFFSET.z]),
  ];
  // Wide transverse outriggers transfer the chassis weight to the four separately levelled pads.
  for (const x of [-3.35, 3.35]) pieces.push(box([0.42, 0.32, 6.35], '#737d82', [x, 0.54, 0]));
  for (const x of [-3.25, 3.05]) for (const z of [-1.22, 1.22]) {
    pieces.push(part(new THREE.CylinderGeometry(0.62, 0.62, 0.28, 12), { color: '#202629', pos: [x, 0.65, z], rot: [Math.PI / 2, 0, 0] }));
    pieces.push(part(new THREE.CylinderGeometry(0.26, 0.26, 0.3, 10), { color: '#8d969b', pos: [x, 0.65, z], rot: [Math.PI / 2, 0, 0] }));
  }
  return mergeParts(pieces);
}

/** Full-size box-lattice segment. Sliding never changes this mesh's scale or dimensions. */
function boomSectionGeometry(length: number, radius: number, color: string): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [];
  const rail = 0.09;
  for (const y of [-radius, radius]) for (const z of [-radius, radius]) {
    pieces.push(box([length, rail, rail], color, [length / 2, y, z]));
  }
  const ribs = Math.max(3, Math.ceil(length / 2.7));
  for (let i = 0; i <= ribs; i++) {
    const x = length * i / ribs;
    for (const z of [-radius, radius]) pieces.push(box([0.11, radius * 2, rail], '#8f999d', [x, 0, z]));
    for (const y of [-radius, radius]) pieces.push(box([0.11, rail, radius * 2], '#8f999d', [x, y, 0]));
    if (i === ribs) continue;
    const x1 = length * (i + 1) / ribs;
    for (const z of [-radius, radius]) {
      pieces.push(beam(new THREE.Vector3(x, -radius, z), new THREE.Vector3(x1, radius, z), 0.065, 0.065, '#d7aa32'));
      pieces.push(beam(new THREE.Vector3(x, radius, z), new THREE.Vector3(x1, -radius, z), 0.065, 0.065, '#d7aa32'));
    }
    for (const y of [-radius, radius]) {
      pieces.push(beam(new THREE.Vector3(x, y, -radius), new THREE.Vector3(x1, y, radius), 0.065, 0.065, '#d7aa32'));
      pieces.push(beam(new THREE.Vector3(x, y, radius), new THREE.Vector3(x1, y, -radius), 0.065, 0.065, '#d7aa32'));
    }
  }
  return mergeParts(pieces);
}

/** A distinct, fixed-size boom head with side cheeks; the pulley is its own unscaled wheel. */
function craneHeadGeometry(): THREE.BufferGeometry {
  return mergeParts([
    box([1.05, 0.38, 0.92], '#566168', [-0.28, 0.04, 0]),
    box([0.18, 0.68, 0.14], '#c1c8ca', [-0.02, -0.38, -0.37]),
    box([0.18, 0.68, 0.14], '#c1c8ca', [-0.02, -0.38, 0.37]),
    box([0.22, 0.18, 0.9], '#dcb037', [-0.05, -0.77, 0]),
  ]);
}

function pulleyGeometry(): THREE.BufferGeometry {
  const parts = [
    part(new THREE.CylinderGeometry(0.39, 0.39, 0.16, 16), { color: '#303a3f', pos: [0, -0.48, 0], rot: [Math.PI / 2, 0, 0] }),
    part(new THREE.CylinderGeometry(0.12, 0.12, 0.19, 12), { color: '#b7c0c3', pos: [0, -0.48, 0], rot: [Math.PI / 2, 0, 0] }),
  ];
  return mergeParts(parts);
}

interface GroundObstacle { x: number; z: number; radius: number }

/** Stromy a sloupy lamp z již načtených instancí; prstenec diváků ani páska nesmějí vést skrz ně. */
function groundObstacles(scene: THREE.Scene): GroundObstacle[] {
  scene.updateMatrixWorld(true);
  const found: GroundObstacle[] = [];
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  for (const [name, radius] of [['trees', 2.4], ['streetLamps', 1.15]] as const) {
    const root = scene.getObjectByName(name);
    if (!root) continue;
    root.traverse((object) => {
      const mesh = object as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh) return;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        point.setFromMatrixPosition(matrix).applyMatrix4(mesh.matrixWorld);
        if (Math.hypot(point.x - BUNGEE_SITE.x, point.z - BUNGEE_SITE.z) < 38) found.push({ x: point.x, z: point.z, radius });
      }
    });
  }
  return found;
}

function clearGroundPoint(x: number, z: number, obstacles: GroundObstacle[], extra = 0): boolean {
  return obstacles.every((o) => Math.hypot(x - o.x, z - o.z) >= o.radius + extra);
}

function barrierGeometry(ctx: Attractions['ctx'], groundY: number, obstacles: GroundObstacle[]): THREE.BufferGeometry | null {
  const pieces: THREE.BufferGeometry[] = [];
  const path: readonly [number, number][] = [[-9, -7.5], [9, -7.5], [9, 7.5], [-9, 7.5], [-9, -7.5]];
  for (let side = 0; side < path.length - 1; side++) {
    const [ax, az] = path[side], [bx, bz] = path[side + 1];
    const length = Math.hypot(bx - ax, bz - az), piecesN = Math.ceil(length / 2.5);
    for (let i = 0; i < piecesN; i++) {
      const u0 = i / piecesN, u1 = (i + 1) / piecesN;
      const x0 = ax + (bx - ax) * u0, z0 = az + (bz - az) * u0;
      const x1 = ax + (bx - ax) * u1, z1 = az + (bz - az) * u1;
      let blocked = false;
      for (let s = 0; s <= 4; s++) {
        const u = u0 + (u1 - u0) * s / 4;
        const x = BUNGEE_SITE.x + ax + (bx - ax) * u, z = BUNGEE_SITE.z + az + (bz - az) * u;
        if (!clearGroundPoint(x, z, obstacles, 0.1)) { blocked = true; break; }
      }
      if (blocked) continue;
      const y0 = ctx.collision.groundAt(BUNGEE_SITE.x + x0, BUNGEE_SITE.z + z0, Infinity).y - groundY;
      const y1 = ctx.collision.groundAt(BUNGEE_SITE.x + x1, BUNGEE_SITE.z + z1, Infinity).y - groundY;
      for (const [u, x, z, y] of [[u0, x0, z0, y0], [u1, x1, z1, y1]] as const) {
        pieces.push(box([0.16, 0.68, 0.16], ((side + i + Math.round(u)) % 2) ? '#d9ac32' : '#40494e', [x, y + 0.35, z]));
      }
      for (const h of [0.27, 0.64]) {
        const a = new THREE.Vector3(x0, y0 + h, z0), b = new THREE.Vector3(x1, y1 + h, z1);
        pieces.push(beam(a, b, 0.07, 0.06, '#e1ae2f'));
      }
    }
  }
  return pieces.length ? mergeParts(pieces) : null;
}

function crowdSpots(ctx: Attractions['ctx'], obstacles: GroundObstacle[]): number[][] {
  const candidates: readonly [number, number][] = [
    [-14, -12], [-14, -7], [-14, 0], [-14, 7], [-14, 12],
    [14, -12], [14, -7], [14, 0], [14, 7], [14, 12],
    [-7, -13], [0, -13], [7, -13], [-7, 13], [0, 13], [7, 13],
  ];
  const spots: number[][] = [];
  for (const [x, z] of candidates) {
    const wx = BUNGEE_SITE.x + x, wz = BUNGEE_SITE.z + z;
    if (!clearGroundPoint(wx, wz, obstacles, 1.6)) continue;
    const floor = ctx.collision.groundAt(wx, wz, Infinity);
    if (floor.water || ctx.collision.resolve(wx, wz, 0.35, floor.y).hit) continue;
    spots.push([wx, floor.y, wz, Math.atan2(-x, -z)]);
    if (spots.length >= 9) break;
  }
  return spots;
}

function basketGeometry(): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [
    box([2.05, 0.12, 1.85], '#626c71', [0, 0.04, 0]),
    box([2.12, 0.1, 1.92], '#d2a537', [0, 0.13, 0]),
  ];
  for (const x of [-0.98, 0.98]) for (const z of [-0.86, 0.86]) {
    pieces.push(box([0.075, 1.1, 0.075], '#b7bec0', [x, 0.72, z]));
    pieces.push(box([0.075, 1.1, 0.075], '#b7bec0', [x * 0.64, 0.72, z]));
  }
  for (const y of [0.58, 1.22]) {
    pieces.push(box([2.05, 0.075, 0.075], '#d9a92e', [0, y, -0.86]));
    pieces.push(box([2.05, 0.075, 0.075], '#d9a92e', [0, y, 0.86]));
    pieces.push(box([0.075, 0.075, 1.72], '#d9a92e', [-0.98, y, 0]));
  }
  for (const z of [-0.85, 0.85]) pieces.push(box([1.85, 0.18, 0.08], '#717b80', [0, 0.22, z]));
  return mergeParts(pieces);
}

/** Branka v přední stěně koše se závěsem v počátku. */
function gateGeometry(): THREE.BufferGeometry {
  const width = GATE_HALF * 2;
  return mergeParts([
    ...[0.58, 1.22].map((y) => box([0.075, 0.075, width], '#d9a92e', [0, y, width / 2])),
    ...[0.1, 0.5, 0.9].map((u) => box([0.05, 0.64, 0.05], '#b7bec0', [0, 0.9, width * u])),
  ]);
}
