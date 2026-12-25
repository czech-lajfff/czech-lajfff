import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { InteriorCollision, type BuiltInterior, type InteriorBuilder, type InteriorSpot, type Interiors } from '../interiors/Interiors';
import { t } from '../i18n';
import { keyLabel } from '../ui/keyLabels';
import { physical } from '../settings/bindings';
import { BOULDER_CLIMB_ROUTES, WALL_CLIMB_ROUTES, beginClimbFall, canReachClimbHold, recoverForearmReserve, startClimbAttempt, stepClimbAttempt, stepClimbFall, holdScale, holdYaw, wallFaceOffset,
  type ClimbAttempt, type ClimbContact, type ClimbHold, type ClimbLimb, type ClimbRoute, type ClimbingKind, type ClimbFall } from './climbingLogic';
import { climbFigure, movingHold, type ClimbHolds } from './climbingFigure';
import { ClimbHarness } from './climbHarness';
import { STRAHOV_CLIMBING_WALL, SMICHOV_BOULDER_SITE } from '../data/climbingSites';
import { ClimbingWall, ropeAnchors } from '../world/ClimbingWall';

const BOULDER_INTERIOR = 'climbing-boulder';
const BOULDER_WIDTH = 6.2, BOULDER_HEIGHT = 3.6, BOULDER_OVERHANG = 0.65, BOULDER_VERTICAL = 2.2, BOULDER_Z = -2.2;
const BOULDER_COLOURS = [0xc84c42, 0xd69a3b, 0x3f8d9a, 0x78924b, 0x80609a, 0x3f9b7c];
const WALL_RADIUS = 10.5, BOULDER_RADIUS = 3.8;
const LAND_SECONDS = 0.45;

const ROOM_WALL = new THREE.MeshStandardMaterial({ color: '#d4d0c5', roughness: 0.92 });
ROOM_WALL.userData.shared = true;
const ROOM_FLOOR = new THREE.MeshStandardMaterial({ color: '#67645b', roughness: 0.96 });
ROOM_FLOOR.userData.shared = true;
const BOULDER_PANEL = new THREE.MeshStandardMaterial({ color: '#b7bcb8', roughness: 0.86, flatShading: true });
BOULDER_PANEL.userData.shared = true;
const BOULDER_HOLD = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, flatShading: true });
BOULDER_HOLD.userData.shared = true;
const BOULDER_SEAM = new THREE.LineBasicMaterial({ color: '#687276', transparent: true, opacity: 0.7 });
BOULDER_SEAM.userData.shared = true;
const MAT_MATERIAL = new THREE.MeshStandardMaterial({ color: '#789ca1', roughness: 0.92, emissive: '#233f42', emissiveIntensity: 0.2 });
MAT_MATERIAL.userData.shared = true;
const BOX_MATERIAL = new THREE.MeshStandardMaterial({ color: '#8b8273', roughness: 0.85 });
BOX_MATERIAL.userData.shared = true;

interface WallContext {
  readonly x: number;
  readonly z: number;
  readonly floorY: number;
  readonly height: number;
  readonly overhang: number;
  readonly vertical: number;
  readonly landingX: number;
  readonly landingZ: number;
}

interface ClimbingSession {
  readonly kind: ClimbingKind;
  readonly route: ClimbRoute;
  readonly wall: WallContext;
  attempt: ClimbAttempt;
  contacts: ClimbHolds;
  /** odkud se přehmatává a kolikátý krok to je */
  from: { move: number; hold: ClimbHold } | null;
  phase: 'climbing' | 'falling' | 'landing';
  fall: ClimbFall | null;
  result: 'success' | 'failed' | 'aborted' | null;
  landingTime: number;
  moveWasDown: boolean;
  root: ClimbContact;
}

const onWall = (p: ClimbHold, wall: WallContext): ClimbHold => ({ x: wall.x + p.x, y: wall.floorY + p.y, z: wall.z + p.z, size: p.size });
const holdContacts = (route: ClimbRoute, wall: WallContext): ClimbHolds => {
  const add = (p: ClimbHold): ClimbHold => onWall(p, wall);
  return {
    leftHand: add(route.initial.leftHand), rightHand: add(route.initial.rightHand),
    leftFoot: add(route.initial.leftFoot), rightFoot: add(route.initial.rightFoot),
  };
};

function limbText(limb: ClimbLimb): string {
  switch (limb) {
    case 'leftHand': return t('climbing.limb.leftHand');
    case 'rightHand': return t('climbing.limb.rightHand');
    case 'leftFoot': return t('climbing.limb.leftFoot');
    case 'rightFoot': return t('climbing.limb.rightFoot');
  }
}

function boulderPanel(): THREE.BufferGeometry {
  const positions: number[] = [];
  const quad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) =>
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  const width = BOULDER_WIDTH, yBreak = BOULDER_VERTICAL, height = BOULDER_HEIGHT, z = BOULDER_Z, overhang = BOULDER_OVERHANG;
  quad([-width / 2, 0, z], [width / 2, 0, z], [width / 2, yBreak, z], [-width / 2, yBreak, z]);
  quad([-width / 2, yBreak, z], [width / 2, yBreak, z], [width / 2, height, z + overhang], [-width / 2, height, z + overhang]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

function boulderPanelSeams(): THREE.BufferGeometry {
  const p: number[] = [], width = BOULDER_WIDTH, z = BOULDER_Z;
  const line = (a: [number, number, number], b: [number, number, number]) => p.push(...a, ...b);
  for (let y = 0.7; y < BOULDER_HEIGHT; y += 0.7) {
    const faceZ = z + wallFaceOffset(y, BOULDER_HEIGHT, BOULDER_OVERHANG, BOULDER_VERTICAL) + 0.01;
    line([-width / 2, y, faceZ], [width / 2, y, faceZ]);
  }
  for (let x = -width / 2 + 1.2; x < width / 2; x += 1.2)
    line([x, 0, z + 0.01], [x, BOULDER_HEIGHT, z + BOULDER_OVERHANG + 0.01]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}

function buildBoulderRoom(spots: InteriorSpot[]): BuiltInterior {
  const scene = new THREE.Scene();
  scene.name = BOULDER_INTERIOR;
  scene.background = new THREE.Color('#242a2c');
  scene.add(new THREE.HemisphereLight('#e6eff0', '#3f3e39', 1.55));
  const key = new THREE.DirectionalLight('#fff2d6', 1.2);
  key.position.set(-4, 8, 5);
  scene.add(key);

  const floor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.16, 10), ROOM_FLOOR);
  floor.name = 'climbing-boulder-floor';
  floor.position.set(0, -0.08, 0);
  scene.add(floor);
  const wallLeft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.4, 10), ROOM_WALL);
  wallLeft.position.set(-5, 2.62, 0);
  const wallRight = wallLeft.clone();
  wallRight.position.x = 5;
  const wallBack = new THREE.Mesh(new THREE.BoxGeometry(10, 5.4, 0.16), ROOM_WALL);
  wallBack.position.set(0, 2.62, 5);
  const wallFront = new THREE.Mesh(new THREE.BoxGeometry(10, 5.4, 0.16), ROOM_WALL);
  wallFront.position.set(0, 2.62, -5);
  scene.add(wallLeft, wallRight, wallBack, wallFront);

  const panel = new THREE.Mesh(boulderPanel(), BOULDER_PANEL);
  panel.name = 'climbing-boulder-wall';
  panel.castShadow = true;
  panel.receiveShadow = true;
  scene.add(panel, new THREE.LineSegments(boulderPanelSeams(), BOULDER_SEAM));

  const holdData = BOULDER_CLIMB_ROUTES.flatMap((route, routeIndex) => [
    ...Object.values(route.initial).map((point, index) => ({ point, routeIndex, index })),
    ...route.moves.map((move, index) => ({ point: move.hold, routeIndex, index })),
  ]);
  const holds = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), BOULDER_HOLD, holdData.length);
  holdData.forEach(({ point, routeIndex, index }, i) => {
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(point.x, point.y, BOULDER_Z + point.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), holdYaw(index, routeIndex)),
      new THREE.Vector3(...holdScale(point.size)));
    holds.setMatrixAt(i, matrix);
    holds.setColorAt(i, new THREE.Color(BOULDER_COLOURS[routeIndex]!));
  });
  holds.instanceMatrix.needsUpdate = true;
  if (holds.instanceColor) holds.instanceColor.needsUpdate = true;
  holds.name = 'climbing-boulder-holds';
  holds.castShadow = true;
  scene.add(holds);

  const pad = new THREE.InstancedMesh(new THREE.BoxGeometry(1.48, 0.2, 1.05), MAT_MATERIAL, 4);
  for (let i = 0; i < 4; i++) {
    pad.setMatrixAt(i, new THREE.Matrix4().makeTranslation((i - 1.5) * 1.5, 0.1, -1.13));
    pad.setColorAt(i, new THREE.Color(i % 2 ? '#d1e0df' : '#bacfd0'));
  }
  pad.instanceMatrix.needsUpdate = true;
  if (pad.instanceColor) pad.instanceColor.needsUpdate = true;
  pad.name = 'climbing-boulder-mat';
  pad.receiveShadow = true;
  scene.add(pad);

  // A low chalk block and benches break up the room without any copied brand or logo.
  const chalk = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.72, 0.42), BOX_MATERIAL);
  chalk.position.set(-4.1, 0.36, 3.8);
  scene.add(chalk);

  const wallBox = { x0: -BOULDER_WIDTH / 2, x1: BOULDER_WIDTH / 2, z0: BOULDER_Z - 0.2, z1: BOULDER_Z + 0.04 };
  return {
    scene,
    collision: new InteriorCollision({ x0: -5, z0: -5, x1: 5, z1: 5 }, [wallBox], [wallBox]),
    spots,
    spawn: { x: 0, z: 1.1 },
  };
}

/** Playable lead wall and bouldering system, connected to the real OSM sites and existing avatar IK. */
export class Climbing {
  private readonly wallVisual: ClimbingWall;
  private session: ClimbingSession | null = null;
  private readonly harness = new ClimbHarness();
  private readonly ropeEnd = new THREE.Vector3();
  private boulderReserve = 100;
  readonly boulderBuilder: InteriorBuilder;

  constructor(private readonly ctx: GameCtx, private readonly interiors: Interiors) {
    this.wallVisual = new ClimbingWall(ctx.scene, ctx.world, ctx.collision);
    this.boulderBuilder = (_name, exit) => this.buildBoulderRoom(exit);
    interiors.custom.set(BOULDER_INTERIOR, this.boulderBuilder);
  }

  get current(): Readonly<ClimbingSession> | null { return this.session; }
  get active(): boolean { return this.session !== null; }

  update(dt: number): void {
    const session = this.session;
    if (!session) {
      this.boulderReserve = recoverForearmReserve(this.boulderReserve, dt);
      this.offerSite();
      return;
    }
    const player = this.ctx.player;
    if (player.mode !== 'climbing' || Math.hypot(player.pos.x - session.root.x, player.pos.z - session.root.z) > 0.8) {
      this.clearSession();
      return;
    }
    if (this.ctx.input.uiOpen) {
      session.moveWasDown = this.ctx.input.isDown('KeyW');
      this.syncCamera();
      return;
    }

    this.ctx.offerInteraction({ key: 'KeyF', dist: -1000, label: t('climbing.descend'), action: () => this.requestDescent() });
    if (session.phase === 'climbing') this.updateAttempt(session, dt);
    else if (session.phase === 'falling') this.updateFall(session, dt);
    else this.updateLanding(session, dt);
  }

  status(): string {
    const session = this.session;
    if (!session) return '';
    if (session.phase === 'falling') return t(session.kind === 'wall' ? 'climbing.ropeCatch' : 'climbing.fall');
    if (session.phase === 'landing') return t('climbing.landing');
    const next = session.route.moves[session.attempt.currentMove >= 0 ? session.attempt.currentMove : session.attempt.moveIndex];
    const resting = this.ctx.input.isDown('KeyS') && session.route.restAfter.includes(session.attempt.moveIndex);
    return resting
      ? t('climbing.resting', { reserve: Math.round(session.attempt.reserve) })
      : t('climbing.status', {
        grade: session.route.grade, system: session.route.gradeSystem, reserve: Math.round(session.attempt.reserve),
        move: Math.min(session.attempt.moveIndex, session.route.moves.length), total: session.route.moves.length,
        limb: next ? limbText(next.limb) : t('climbing.top'),
      });
  }

  private offerSite(): void {
    const { player, canTravel, input } = this.ctx;
    if (!canTravel || player.godMode || input.uiOpen || !this.ctx.outdoors) return;
    const wallDist = Math.hypot(player.pos.x - STRAHOV_CLIMBING_WALL.entryX, player.pos.z - STRAHOV_CLIMBING_WALL.entryZ);
    if (wallDist < WALL_RADIUS) {
      this.ctx.offerInteraction({ key: 'KeyE', dist: wallDist, label: t('climbing.wall.enter'), action: () => this.showRoutes('wall') });
    }
    const boulderDist = Math.hypot(player.pos.x - SMICHOV_BOULDER_SITE.entryX, player.pos.z - SMICHOV_BOULDER_SITE.entryZ);
    if (boulderDist < BOULDER_RADIUS) {
      this.ctx.offerInteraction({ key: 'KeyE', dist: boulderDist, label: t('climbing.boulder.enter'), action: () => this.enterBoulder() });
    }
  }

  private enterBoulder(): void {
    if (!this.ctx.canTravel || this.session || this.ctx.player.godMode) return;
    this.interiors.enter(BOULDER_INTERIOR, t('climbing.boulderPlace'), SMICHOV_BOULDER_SITE.entryX, SMICHOV_BOULDER_SITE.entryZ, 240);
  }

  private showRoutes(kind: ClimbingKind): void {
    if (this.session || this.ctx.player.godMode || this.ctx.player.mode !== 'foot') return;
    const routes = kind === 'wall' ? WALL_CLIMB_ROUTES : BOULDER_CLIMB_ROUTES;
    const title = kind === 'wall' ? t('climbing.wall.title') : t('climbing.boulder.title');
    const body = kind === 'wall' ? t('climbing.wall.note') : t('climbing.boulder.note', { reserve: Math.round(this.boulderReserve) });
    this.ctx.hud.dialog(title, body, routes.map((route, index) => ({
      label: t('climbing.route', { index: index + 1, grade: route.grade, system: route.gradeSystem }),
      action: () => this.startRoute(kind, route),
    })));
  }

  private clearSession(): void {
    if (this.session?.kind === 'boulder') this.boulderReserve = this.session.attempt.reserve;
    this.harness.remove();
    this.wallVisual.setRope(null);
    if (this.ctx.player.mode === 'climbing') this.ctx.player.mode = 'foot';
    this.session = null;
    this.ctx.hud.setMission('');
  }

  private startRoute(kind: ClimbingKind, route: ClimbRoute): void {
    const player = this.ctx.player;
    if (this.session || player.godMode || player.mode !== 'foot') return;
    if (kind === 'wall' && !this.ctx.outdoors) return;
    if (kind === 'boulder' && this.interiors.current?.type !== BOULDER_INTERIOR) return;
    const wall: WallContext = kind === 'wall'
      ? { x: STRAHOV_CLIMBING_WALL.x, z: STRAHOV_CLIMBING_WALL.z,
        floorY: this.ctx.collision.terrain.heightAt(STRAHOV_CLIMBING_WALL.x, STRAHOV_CLIMBING_WALL.z),
        height: STRAHOV_CLIMBING_WALL.height, overhang: STRAHOV_CLIMBING_WALL.overhang, vertical: 3.6,
        landingX: STRAHOV_CLIMBING_WALL.entryX, landingZ: STRAHOV_CLIMBING_WALL.entryZ }
      : { x: 0, z: BOULDER_Z, floorY: 0, height: BOULDER_HEIGHT, overhang: BOULDER_OVERHANG, vertical: BOULDER_VERTICAL,
        landingX: 0, landingZ: -0.7 };
    const session: ClimbingSession = {
      kind, route, wall, attempt: startClimbAttempt(kind === 'boulder' ? this.boulderReserve : 100), contacts: holdContacts(route, wall), from: null, phase: 'climbing', fall: null,
      result: null, landingTime: 0, moveWasDown: false, root: { x: 0, y: wall.floorY, z: 0 },
    };
    this.session = session;
    player.ragdollActive = false;
    player.swimming = false;
    player.onGround = false;
    player.vel.set(0, 0, 0);
    player.speed = 0;
    player.mode = 'climbing';
    player.heading = Math.PI;
    this.updatePose(session, 0);
    if (kind === 'wall') this.updateRope(session);
    this.ctx.rig.firstPerson = false;
    this.ctx.rig.setMode(3.6, 1.45, true);
    this.ctx.rig.yaw = player.heading;
    this.ctx.rig.followYaw = player.heading;
    this.syncCamera();
    this.ctx.rig.snap();
    const nextKey = keyLabel(physical(this.ctx.input.bindings, 'KeyW'));
    const restKey = keyLabel(physical(this.ctx.input.bindings, 'KeyS'));
    const descendKey = keyLabel(physical(this.ctx.input.bindings, 'KeyF'));
    this.ctx.hud.notify(this.ctx.input.touchMode ? t('climbing.help.touch') : t('climbing.help', {
      next: nextKey, rest: restKey, descend: descendKey,
    }), 'info', 6500);
  }

  private updateAttempt(session: ClimbingSession, dt: number): void {
    const input = this.ctx.input;
    const down = input.isDown('KeyW');
    const advance = input.pressed('KeyW') || (down && !session.moveWasDown);
    session.moveWasDown = down;
    const moveIndex = session.attempt.currentMove >= 0 ? session.attempt.currentMove : session.attempt.moveIndex;
    const move = session.route.moves[moveIndex];
    if (advance && move) {
      // dosáhne na chyt tělem v poloze po přehmatu?
      const { dims, scale } = this.ctx.player.avatar, after = climbFigure({ ...session.contacts, [move.limb]: onWall(move.hold, session.wall) }, session.wall, dims, scale);
      if (!canReachClimbHold(dims, scale, move.limb, after.joints[move.limb], after.ends[move.limb])) {
        this.ctx.hud.notify(t('climbing.outOfReach'), 'bad', 1400);
        session.moveWasDown = true;
        return;
      }
    }
    session.attempt = stepClimbAttempt(session.attempt, session.route, dt, { advance, rest: input.isDown('KeyS') });
    this.updatePose(session, dt);
    if (session.kind === 'wall') this.updateRope(session);
    this.syncCamera();
    if (session.attempt.phase === 'fall') this.beginFall(session, 'failed');
    else if (session.attempt.phase === 'done') this.beginFall(session, 'success');
  }

  private updatePose(session: ClimbingSession, dt: number): void {
    const { attempt, wall } = session, player = this.ctx.player, avatar = player.avatar, move = session.route.moves[attempt.moveIndex - 1];
    let moving: { limb: ClimbLimb; progress: number } | null = null;
    if (move) {
      if (session.from?.move !== attempt.moveIndex) session.from = { move: attempt.moveIndex, hold: session.contacts[move.limb] };
      const progress = attempt.currentMove >= 0 ? attempt.moveProgress : 1;
      session.contacts[move.limb] = movingHold(session.from.hold, onWall(move.hold, wall), progress, move.limb);
      if (progress < 1) moving = { limb: move.limb, progress };
    }
    const { root, targets } = climbFigure(session.contacts, wall, avatar.dims, avatar.scale, moving);
    session.root = root;
    player.pos.set(root.x, root.y, root.z);
    player.heading = Math.PI;
    player.onGround = false;
    player.vel.set(0, 0, 0);
    player.speed = 0;
    player.sync();
    avatar.animate(dt, 0, 'climb', undefined, 0, undefined, undefined, targets);
  }

  private requestDescent(): void {
    const session = this.session;
    if (!session || session.phase !== 'climbing') return;
    this.beginFall(session, 'aborted');
  }

  private beginFall(session: ClimbingSession, result: 'success' | 'failed' | 'aborted'): void {
    if (session.phase !== 'climbing') return;
    session.result = result;
    session.phase = 'falling';
    session.fall = beginClimbFall(Math.max(0.22, session.root.y - session.wall.floorY), session.kind);
    if (session.kind === 'wall') this.updateRope(session);
  }

  private updateFall(session: ClimbingSession, dt: number): void {
    session.fall = stepClimbFall(session.fall!, dt);
    const player = this.ctx.player;
    player.pos.set(session.root.x, session.wall.floorY + session.fall.height, session.root.z);
    player.vel.set(0, 0, 0);
    player.speed = 0;
    player.sync();
    player.avatar.animate(dt, 0, session.fall.phase === 'landed' ? 'hardLand' : 'air', undefined,
      session.fall.phase === 'landed' ? 1 : 0);
    if (session.kind === 'wall') this.updateRope(session);
    this.syncCamera();
    if (session.fall.phase === 'landed') {
      session.phase = 'landing';
      session.landingTime = 0;
    }
  }

  private updateLanding(session: ClimbingSession, dt: number): void {
    session.landingTime += Math.max(0, dt);
    const player = this.ctx.player;
    player.pos.set(session.root.x, session.wall.floorY + 0.05, session.root.z);
    player.vel.set(0, 0, 0);
    player.onGround = false;
    player.sync();
    player.avatar.animate(dt, 0, 'hardLand', undefined, 1 - Math.min(1, session.landingTime / LAND_SECONDS));
    if (session.kind === 'wall') this.updateRope(session);
    this.syncCamera();
    if (session.landingTime >= LAND_SECONDS) this.finishSession(session);
  }

  private finishSession(session: ClimbingSession): void {
    const player = this.ctx.player;
    if (session.kind === 'boulder') this.boulderReserve = session.attempt.reserve;
    this.harness.remove();
    this.wallVisual.setRope(null);
    player.mode = 'foot';
    player.onGround = true;
    player.swimming = false;
    player.speed = 0;
    player.vel.set(0, 0, 0);
    if (session.kind === 'wall') {
      player.spawn(session.wall.landingX, session.wall.landingZ, Math.PI);
    } else {
      player.pos.set(session.wall.landingX, session.wall.floorY + 0.05, session.wall.landingZ);
      player.heading = Math.PI;
      player.sync();
    }
    this.ctx.rig.setMode(6, 1.7, false);
    this.ctx.rig.target.copy(player.pos);
    this.ctx.rig.snap();
    this.ctx.hud.setMission('');
    if (session.result === 'success') this.ctx.hud.notify(t('climbing.complete', {
      grade: session.route.grade, system: session.route.gradeSystem,
    }), 'good', 4500);
    else if (session.result === 'failed') this.ctx.hud.notify(t('climbing.failed'), 'bad', 4500);
    else this.ctx.hud.notify(t('climbing.aborted'), 'info', 3500);
    this.session = null;
  }

  private updateRope(session: ClimbingSession): void {
    const { wall, route } = session, avatar = this.ctx.player.avatar;
    this.harness.wear(avatar);
    avatar.root.updateMatrixWorld(true);
    const tie = this.harness.tie(this.ropeEnd);
    if (!tie) return;
    // od uzlu vpředu na sedáku k nejbližší presce nad hlavou, podél stěny ke slaňáku a zpět na zem
    const line = ropeAnchors(route).map((p) => p.add(new THREE.Vector3(wall.x, wall.floorY, wall.z))), top = line.at(-1)!;
    this.wallVisual.setRope([
      tie, ...line.filter((p) => p === top || p.y > tie.y + 0.75),
      new THREE.Vector3(top.x + 0.3, wall.floorY + 0.9, top.z + 1.3), new THREE.Vector3(top.x + 0.7, wall.floorY + 0.06, top.z + 1.7),
    ]);
  }

  private syncCamera(): void {
    const player = this.ctx.player;
    this.ctx.rig.target.copy(player.pos);
    this.ctx.rig.followYaw = player.heading;
  }

  private buildBoulderRoom(exit: (to?: { x: number; z: number; heading: number }) => Promise<void>): BuiltInterior {
    const start: InteriorSpot = {
      x: 0, z: 0.3, radius: 1.4, label: () => t('climbing.boulder.start'),
      available: () => !this.session,
      action: () => this.showRoutes('boulder'),
    };
    const leave: InteriorSpot = {
      x: 0, z: 4.1, radius: 1.3, label: () => t('climbing.leave'),
      available: () => !this.session,
      action: () => { void exit(); },
    };
    return buildBoulderRoom([start, leave]);
  }

}
