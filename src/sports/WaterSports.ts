import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { modeRules } from '../core/gameMode';
import { formatKc } from '../core/util';
import { at, LazySite, mergeParts, part, vcMaterial } from '../attractions/common';
import { SwimRacers } from './SwimRacers';
import type { SportSession } from './SportSession';
import { assessDive, DIVE_BOARD, diveBoardHeight, diveSpinRate, lidoOpen, swimmerSpeed, SWIM_OPPONENTS, swimmerStamina, type DiveAssessment } from './waterSportsLogic';
import { riverFlow } from '../world/waterDetail';
import type { Phone } from '../ui/Phone';
import { t, fmtNum } from '../i18n';

const SITE = at(50.0968, 14.4430); // Eastern Štvanice, near the public lido.
const RACE_START_X = SITE.x - 55;
const BOARD = { x: RACE_START_X, z: SITE.z - 22 };
const RACE_Z = SITE.z - 42;
const RACE_LENGTH = 84;
const RACE_GATES = [16, 38, 60, 84] as const;
const COURSE_HALF_WIDTH = 5.2;
const ENTRY_FEE = 0; // Free admission in the sourced 2026 season.
const LEFT_WATER = 3;
const INTERACTION_RADIUS = 3.2;
const DIVE_ROUTE_ID = 'stvanice-dive';
const SWIM_ROUTE_ID = 'stvanice-swim';

interface OpponentState {
  readonly fitness: number;
  distance: number;
  stamina: number;
  finishAt: number | null;
}

interface DiveState {
  elapsed: number;
  rotation: number;
  assessment: DiveAssessment | null;
}

interface RaceState {
  elapsed: number;
  /** souvislá doba mimo vodu; po LEFT_WATER s je závod vzdaný */
  dry: number;
  readonly level: number;
  readonly opponents: OpponentState[];
}

interface SplashState {
  elapsed: number;
  active: boolean;
  radius: number;
  readonly origin: THREE.Vector3;
  readonly velocity: Float32Array;
  readonly positions: Float32Array;
}

interface SiteVisual {
  readonly group: THREE.Group;
  readonly buoys: THREE.InstancedMesh;
  readonly board: THREE.Mesh;
  readonly swimmers: SwimRacers;
  readonly splash: THREE.Group;
  readonly splashPoints: THREE.Points;
  readonly splashRing: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly splashState: SplashState;
}

const courseGate = (x: number, z: number, level: number) => ({
  // Reverse the segment so the gate only accepts downstream (+x) travel.
  a: { x, z: z + COURSE_HALF_WIDTH }, b: { x, z: z - COURSE_HALF_WIDTH },
  minY: level - 2.6, maxY: level + 0.25,
});

function buoyShape(): THREE.BufferGeometry {
  return mergeParts([
    part(new THREE.CylinderGeometry(0.21, 0.29, 0.48, 8), { color: '#ef684f', pos: [0, 0, 0] }),
    part(new THREE.CylinderGeometry(0.16, 0.2, 0.12, 8), { color: '#fff3d4', pos: [0, 0.08, 0] }),
    part(new THREE.CylinderGeometry(0.04, 0.06, 0.16, 6), { color: '#e9e5d8', pos: [0, 0.31, 0] }),
  ]);
}

function boardSlab(z0: number, z1: number, y0: number, y1: number, color: string): THREE.BufferGeometry {
  const length = z1 - z0;
  const geometry = new THREE.BoxGeometry(DIVE_BOARD.halfWidth * 2, 0.12, length);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i) + length / 2;
    position.setY(i, position.getY(i) - 0.06 + y0 + (y1 - y0) * z / length);
    position.setZ(i, z + z0);
  }
  geometry.computeVertexNormals();
  return part(geometry, { color });
}

/** Seasonal lido dives and an open-water race; the shared SportSession stores scores and times. */
export class WaterSports {
  readonly boardPoint = { ...BOARD };
  readonly raceStartPoint = { x: RACE_START_X - 2, z: RACE_Z };
  private readonly site: LazySite;
  private visual: SiteVisual | null = null;
  private dive: DiveState | null = null;
  private diveReady = false;
  private flexTime = 0;
  private race: RaceState | null = null;
  private lastSplash: DiveAssessment | null = null;
  private currentAlong = 0.35;
  private boardDeckY: number | null = null;
  private boardRampBaseY: number | null = null;
  private boardBend = 0;
  private readonly boardSurface = (x: number, z: number): number | undefined => {
    if (this.boardDeckY === null || this.boardRampBaseY === null || !this.openNow) return undefined;
    return diveBoardHeight(x - BOARD.x, z - BOARD.z, this.boardDeckY, this.boardRampBaseY, this.boardBend);
  };

  constructor(private readonly ctx: GameCtx, private readonly session: SportSession, phone: Phone) {
    this.site = new LazySite(SITE.x, SITE.z, ctx.scene, () => this.buildSite(), 640, 800, () => this.releaseBoardSurface());
    ctx.player.onBoardTakeoff = () => this.takeoff();
    ctx.player.onWaterEntry = (velocity, position, level) => this.onWaterEntry(velocity, position, level);
    phone.extraApps.push({
      id: 'water-sports-records', icon: '🏊',
      get label() { return t('waterSports.recordsApp'); },
      open: () => [t('waterSports.recordsTitle'), this.recordsHtml()],
      refresh: () => [t('waterSports.recordsTitle'), this.recordsHtml()],
    });
  }

  get isDiving(): boolean { return !!this.dive; }
  get isRacing(): boolean { return !!this.race; }
  get lastDiveAssessment(): DiveAssessment | null { return this.lastSplash; }

  /** Called after player movement, before E interactions are resolved and before SportSession samples. */
  update(dt: number): void {
    const p = this.ctx.player;
    const open = this.openNow;
    this.site.update(p.pos.x, p.pos.z, (x, z, r) => this.ctx.world.isAreaLoaded(x, z, r), open);
    if (this.diveReady && (!open || !this.ctx.canTravel || p.mode !== 'foot' || p.swimming ||
        Math.abs(p.pos.x - BOARD.x) > DIVE_BOARD.halfWidth || p.pos.z > BOARD.z + DIVE_BOARD.rampTop ||
        p.pos.z < BOARD.z + DIVE_BOARD.tip)) this.diveReady = false;
    this.updateDive(dt);
    this.updateRace(dt);
    p.avatar.setSwimKit(this.diveReady || !!this.dive || !!this.race);
    this.updateVisual(dt);
    this.offer(open);
  }

  status(): string | null {
    if (this.dive) {
      const assessment = this.dive.assessment;
      return assessment
        ? t('waterSports.diveHudScored', { score: assessment.score, rotations: fmtNum(assessment.rotations, 1, 1) })
        : t('waterSports.diveHudAir', { rotations: fmtNum(Math.abs(this.dive.rotation) / (Math.PI * 2), 1, 1) });
    }
    if (this.diveReady) return t('waterSports.diveRunup');
    if (this.race) {
      const run = this.session.current;
      const gate = run?.state === 'active' ? run.nextGate + 1 : RACE_GATES.length;
      return t('waterSports.raceHud', { time: fmtNum(this.race.elapsed, 1, 1), gate, total: RACE_GATES.length });
    }
    return null;
  }

  dispose(): void {
    this.site.dispose();
    this.releaseBoardSurface();
    this.ctx.player.avatar.setSwimKit(false);
    this.ctx.player.onBoardTakeoff = undefined;
    this.ctx.player.onWaterEntry = undefined;
  }

  private releaseBoardSurface(): void {
    // Bojky, lávku i další meshe místa uvolní disposeObject; plavci mají vlastní shared zdroje a kostru.
    this.visual?.swimmers.dispose();
    this.visual = null;
    this.boardBend = this.flexTime = 0;
    this.boardDeckY = this.boardRampBaseY = null;
    const i = this.ctx.collision.sportSurfaces.indexOf(this.boardSurface);
    if (i >= 0) this.ctx.collision.sportSurfaces.splice(i, 1);
  }

  private get openNow(): boolean {
    const { date, seconds } = this.ctx.time;
    return modeRules[this.ctx.gameMode].lido && this.ctx.outdoors && !this.ctx.player.godMode &&
      lidoOpen(date.getMonth() + 1, date.getDay(), seconds);
  }

  private offer(open: boolean): void {
    const p = this.ctx.player;
    if (!open || !this.ctx.canTravel || p.mode !== 'foot' || this.session.active || this.dive || this.race) return;
    if (!p.swimming && p.onGround && this.boardDeckY !== null &&
        Math.abs(p.pos.y - this.boardDeckY) < 0.2 && Math.abs(p.pos.x - BOARD.x) <= DIVE_BOARD.halfWidth) {
      const z = p.pos.z - BOARD.z;
      const start = DIVE_BOARD.start;
      if (!this.diveReady && Math.abs(z - start) < 0.52) {
        this.ctx.offerInteraction({
          key: 'KeyE', dist: Math.abs(z - start), label: t('waterSports.divePrompt', { price: formatKc(ENTRY_FEE) }),
          action: () => this.prepareDive(),
        });
      }
      if (this.diveReady && z <= DIVE_BOARD.launch + 0.65 && z >= DIVE_BOARD.tip) {
        this.ctx.offerInteraction({ key: 'KeyE', dist: Math.abs(z - DIVE_BOARD.launch), label: t('waterSports.takeoff'),
          action: () => this.takeoff() });
      }
    }
    if (p.swimming) {
      const dist = Math.hypot(p.pos.x - this.raceStartPoint.x, p.pos.z - this.raceStartPoint.z);
      if (dist <= INTERACTION_RADIUS) {
        this.ctx.offerInteraction({ key: 'KeyE', dist, label: t('waterSports.racePrompt', { price: formatKc(ENTRY_FEE) }), action: () => this.startRace() });
      }
    }
  }

  private prepareDive(): void {
    const p = this.ctx.player;
    const b = DIVE_BOARD;
    if (this.boardDeckY === null || !this.openNow || !this.ctx.canTravel || this.session.active) return;
    const entry = this.ctx.collision.groundAt(BOARD.x, BOARD.z + b.entry, -Infinity);
    if (!entry.water || entry.level - entry.y < b.minDepth) return;
    p.heading = Math.PI;
    p.pos.set(BOARD.x, this.boardDeckY, BOARD.z + b.start);
    p.vel.set(0, 0, 0);
    p.sync();
    this.diveReady = true;
    this.ctx.hud.notify(t('waterSports.diveRunup'), 'info', 3000);
  }

  private takeoff(): boolean {
    const b = DIVE_BOARD, p = this.ctx.player;
    if (!this.diveReady || this.boardDeckY === null || !this.openNow || !this.ctx.canTravel ||
        p.mode !== 'foot' || !p.onGround || Math.abs(p.pos.x - BOARD.x) > b.halfWidth ||
        p.pos.z < BOARD.z + b.tip || p.pos.z > BOARD.z + b.launch + 0.65) return false;
    const entry = this.ctx.collision.groundAt(BOARD.x, BOARD.z + b.entry, -Infinity);
    if (!entry.water || entry.level - entry.y < b.minDepth) return false;
    const gateZ = BOARD.z - 3.5;
    const route = {
      id: DIVE_ROUTE_ID,
      discipline: 'dive',
      maxStep: 8,
      gates: [{
        a: { x: BOARD.x + COURSE_HALF_WIDTH, z: gateZ },
        b: { x: BOARD.x - COURSE_HALF_WIDTH, z: gateZ },
        minY: entry.level - 2.6, maxY: this.boardDeckY + 3,
      }],
    };
    if (!this.session.start(route)) return false;
    p.heading = Math.PI;
    p.airGravity = 9.81;
    p.vel.set(0, 3.2, -Math.max(3.2, Math.min(4.6, -p.vel.z)));
    p.onGround = false;
    this.diveReady = false;
    this.dive = { elapsed: 0, rotation: 0, assessment: null };
    this.flexTime = 0.48;
    this.lastSplash = null;
    this.ctx.hud.notify(t(this.ctx.input.touchMode ? 'waterSports.diveHelpTouch' : 'waterSports.diveHelp'), 'info', 2500);
    return true;
  }

  private startRace(): void {
    const p = this.ctx.player;
    const dist = Math.hypot(p.pos.x - this.raceStartPoint.x, p.pos.z - this.raceStartPoint.z);
    if (!this.openNow || !this.ctx.canTravel || p.godMode || !p.swimming || dist > INTERACTION_RADIUS || this.session.active) return;
    const water = this.ctx.collision.groundAt(RACE_START_X, RACE_Z, p.pos.y);
    if (!water.water) return;
    const route = {
      id: SWIM_ROUTE_ID,
      discipline: 'swim',
      maxStep: 8,
      gates: RACE_GATES.map((offset) => courseGate(RACE_START_X + offset, RACE_Z, water.level)),
    };
    if (!this.session.start(route)) return;
    const [, flowX] = riverFlow(RACE_START_X, RACE_Z);
    this.currentAlong = Math.max(-0.4, Math.min(0.4, flowX * 0.4));
    this.race = { elapsed: 0, dry: 0, level: water.level, opponents: SWIM_OPPONENTS.map((o) => ({ fitness: o.fitness, distance: 0, stamina: 1, finishAt: null })) };
    this.lastSplash = null;
    this.ctx.hud.notify(t('waterSports.raceStart'), 'good');
  }

  private updateDive(dt: number): void {
    const dive = this.dive;
    if (!dive) return;
    const current = this.session.current;
    if (!current || current.state === 'failed') {
      this.ctx.player.airGravity = 19.6;
      this.dive = null;
      this.ctx.hud.setMission('');
      return;
    }
    if (current?.state === 'done' && dive.assessment) {
      dive.elapsed += Math.max(0, dt);
      if (dive.elapsed < 3) return;
      this.ctx.player.airGravity = 19.6;
      this.ctx.hud.notify(t('waterSports.diveFinish', {
          score: dive.assessment.score,
          angle: fmtNum(dive.assessment.impactAngleDeg, 0, 0),
          rotations: fmtNum(dive.assessment.rotations, 1, 1),
          splash: fmtNum(dive.assessment.splashEnergy, 1, 1),
      }), dive.assessment.clean ? 'good' : 'info', 7000);
      this.dive = null;
      this.ctx.hud.setMission('');
      return;
    }
    if (!this.ctx.canTravel || this.ctx.player.mode !== 'foot') {
      this.session.cancel();
      this.ctx.player.airGravity = 19.6;
      return;
    }
    dive.elapsed += Math.max(0, dt);
    if (!dive.assessment) {
      const input = this.ctx.input;
      if (!input.uiOpen) dive.rotation += diveSpinRate(input.isDown('KeyW'), input.isDown('KeyS'), input.isDown('Space'), input.isDown('ShiftLeft')) * dt;
      const form = input.isDown('Space') ? 'tuck' : input.isDown('ShiftLeft') ? 'pike' : 'straight';
      // Lead with the hands during the final descent and keep the original score based on the chosen rotation.
      const entry = this.ctx.player.vel.y < -1.2 && form === 'straight' ? Math.min(1, (-this.ctx.player.vel.y - 1.2) / 2.8) : 0;
      const turn = Math.round((dive.rotation - Math.PI) / (Math.PI * 2)) * (Math.PI * 2) + Math.PI;
      this.ctx.player.avatar.poseSpringboard(dive.rotation + (turn - dive.rotation) * entry, form);
    }
    if (dive.elapsed > 5 && !dive.assessment) {
      this.session.cancel();
      this.ctx.player.airGravity = 19.6;
      this.ctx.hud.notify(t('waterSports.diveMissed'), 'info');
      this.dive = null;
      this.ctx.hud.setMission('');
    }
  }

  private onWaterEntry(velocity: Readonly<THREE.Vector3>, position: Readonly<THREE.Vector3>, level: number): void {
    if (!this.dive || this.dive.assessment) return; // A bridge fall has no active dive and is never scored.
    const assessment = assessDive(velocity.x, velocity.y, velocity.z, this.dive.rotation);
    this.ctx.player.airGravity = 19.6;
    this.dive.assessment = assessment;
    this.lastSplash = assessment;
    this.session.grade(assessment.score);
    if (this.visual) this.startSplash(this.visual, position, level, assessment.splashRadius);
  }

  private updateRace(dt: number): void {
    const race = this.race;
    if (!race) return;
    const current = this.session.current;
    if (current?.state === 'failed' || !this.openNow || !this.ctx.canTravel) {
      this.race = null;
      if (this.visual) this.visual.swimmers.group.visible = false;
      this.ctx.hud.setMission('');
      if (current?.state !== 'failed') this.session.cancel();
      return;
    }
    // Bez tohoto by po vylezení z vody závod neskončil a blokoval další činnosti.
    race.dry = this.ctx.player.swimming ? 0 : race.dry + Math.max(0, dt);
    if (current?.state === 'active' && race.dry > LEFT_WATER) {
      this.race = null;
      if (this.visual) this.visual.swimmers.group.visible = false;
      this.ctx.hud.setMission('');
      this.session.cancel();
      this.ctx.hud.notify(t('waterSports.raceLeft'), 'info');
      return;
    }
    if (current?.state === 'done') {
      const playerTime = current.result.seconds;
      const place = 1 + race.opponents.filter((o) => o.finishAt !== null && o.finishAt < playerTime).length;
      const score = place === 1 ? 100 : place === 2 ? 80 : place === 3 ? 60 : 40;
      this.session.grade(score);
      this.ctx.hud.notify(t('waterSports.raceFinish', {
        time: fmtNum(playerTime, 1, 1), place: t(`waterSports.place.${Math.min(4, place) as 1 | 2 | 3 | 4}`), score,
      }), place === 1 ? 'good' : 'info', 7000);
      this.race = null;
      if (this.visual) this.visual.swimmers.group.visible = false;
      this.ctx.hud.setMission('');
      return;
    }
    race.elapsed += Math.max(0, dt);
    for (const opponent of race.opponents) {
      if (opponent.finishAt !== null) continue;
      const before = opponent.distance;
      opponent.stamina = swimmerStamina(opponent.fitness, this.ctx.time.date.getMonth() + 1, race.elapsed);
      opponent.distance += swimmerSpeed(opponent.fitness, opponent.stamina, this.currentAlong) * dt;
      if (opponent.distance >= RACE_LENGTH) {
        const remaining = RACE_LENGTH - before;
        const speed = Math.max(0.2, (opponent.distance - before) / Math.max(dt, 1e-4));
        opponent.finishAt = race.elapsed - dt + remaining / speed;
      }
    }
  }

  private updateVisual(dt: number): void {
    const visual = this.visual;
    if (!visual) return;
    this.flexTime = Math.max(0, this.flexTime - dt);
    const flex = this.flexTime / 0.48;
    this.boardBend = flex * Math.sin((1 - flex) * 4 * Math.PI) * 0.065;
    visual.board.rotation.x = -Math.atan(this.boardBend);
    const race = this.race;
    visual.swimmers.group.visible = !!race;
    if (race) visual.swimmers.update(RACE_START_X, race.level, RACE_Z, race.elapsed, race.opponents);
    const splash = visual.splashState;
    if (!splash.active) return;
    splash.elapsed += dt;
    const time = Math.min(1, splash.elapsed / 1.25);
    const n = splash.positions.length / 3;
    for (let i = 0; i < n; i++) {
      const k = i * 3, v = i * 3;
      splash.positions[k] = splash.velocity[v] * splash.elapsed;
      splash.positions[k + 1] = splash.velocity[v + 1] * splash.elapsed - 3.8 * splash.elapsed * splash.elapsed;
      splash.positions[k + 2] = splash.velocity[v + 2] * splash.elapsed;
    }
    (visual.splashPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (visual.splashPoints.material as THREE.PointsMaterial).opacity = (1 - time) * 0.88;
    visual.splashRing.material.opacity = (1 - time) * 0.56;
    const size = splash.radius * (0.25 + 2.0 * time);
    visual.splashRing.scale.setScalar(size);
    if (splash.elapsed >= 1.25) {
      splash.active = false;
      visual.splash.visible = false;
    }
  }

  private startSplash(visual: SiteVisual, position: Readonly<THREE.Vector3>, level: number, radius: number): void {
    const splash = visual.splashState;
    splash.active = true; splash.elapsed = 0; splash.radius = radius;
    splash.origin.set(position.x, level + 0.08, position.z);
    visual.splash.position.copy(splash.origin);
    visual.splashPoints.position.set(0, 0, 0);
    visual.splash.visible = true;
    const points = splash.positions, velocity = splash.velocity;
    const n = points.length / 3;
    for (let i = 0; i < n; i++) {
      const angle = i * 2.399963, mist = i >= n * 0.7;
      const speed = mist ? radius * (0.05 + (i % 7) * 0.017) : radius * (0.54 + (i % 7) * 0.075);
      const k = i * 3;
      velocity[k] = Math.cos(angle) * speed;
      velocity[k + 1] = mist ? 1.6 + radius * (0.7 + (i % 5) * 0.28) : 1 + radius * (0.42 + (i % 6) * 0.16);
      velocity[k + 2] = Math.sin(angle) * speed;
      points[k] = points[k + 1] = points[k + 2] = 0;
    }
    (visual.splashPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    visual.splashRing.scale.set(0.25, 0.25, 0.25);
  }

  private buildSite(): THREE.Object3D {
    const group = new THREE.Group();
    group.name = 'stvanice-water-sports';
    const b = DIVE_BOARD;
    const boardWater = this.ctx.collision.groundAt(BOARD.x, BOARD.z + b.entry);
    const foot = this.ctx.collision.groundAt(BOARD.x, BOARD.z + b.rampFoot).y + 0.035;
    const inland = this.ctx.terrain.heightAt(BOARD.x, BOARD.z + b.rampTop);
    const deck = Math.max(inland + 0.16, boardWater.level + 1.12);
    this.boardDeckY = deck;
    this.boardRampBaseY = foot;
    const boardMaterial = vcMaterial(0.86);
    const pierParts = [
      boardSlab(b.hinge, b.rampTop, 0, 0, '#a48158'),
      boardSlab(b.rampTop, b.rampFoot, 0, foot - deck, '#a48158'),
    ];
    // Each pile reaches the local bank or river bed. Rails stop at the springboard.
    for (const x of [-0.62, 0.62]) {
      for (const z of [0.72, 1.9, 3.25, 4.65]) {
        const y = diveBoardHeight(x, z, deck, foot) ?? deck;
        const bottom = this.ctx.collision.groundAt(BOARD.x + x, BOARD.z + z, -Infinity).y - 0.1;
        const h = Math.max(0.12, y - bottom);
        pierParts.push(part(new THREE.BoxGeometry(0.15, h, 0.15), { color: '#655442', pos: [x, y - deck - h / 2, z] }));
        pierParts.push(part(new THREE.BoxGeometry(0.065, 0.68, 0.065), { color: '#655442', pos: [x, y - deck + 0.34, z] }));
      }
      const y0 = (diveBoardHeight(x, 0.72, deck, foot) ?? deck) - deck + 0.68;
      const y1 = (diveBoardHeight(x, 4.65, deck, foot) ?? deck) - deck + 0.68;
      const dz = 4.65 - 0.72;
      pierParts.push(part(new THREE.BoxGeometry(0.075, 0.075, Math.hypot(dz, y1 - y0)), {
        color: '#806849', pos: [x, (y0 + y1) / 2, (0.72 + 4.65) / 2], rot: [Math.atan2(y0 - y1, dz), 0, 0],
      }));
    }
    const pier = new THREE.Mesh(mergeParts(pierParts), boardMaterial);
    pier.name = 'public-lido-pier';
    pier.position.set(BOARD.x, deck, BOARD.z);
    const board = new THREE.Mesh(boardSlab(b.tip - b.hinge, 0, 0, 0, '#d4bb91'), boardMaterial);
    board.name = 'public-lido-diving-board';
    board.position.set(BOARD.x, deck, BOARD.z + b.hinge);
    pier.castShadow = board.castShadow = true;
    pier.receiveShadow = board.receiveShadow = true;
    group.add(pier, board);
    this.ctx.collision.sportSurfaces.push(this.boardSurface);

    const water = this.ctx.collision.groundAt(RACE_START_X, RACE_Z);
    const buoy = new THREE.InstancedMesh(buoyShape(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), 10);
    buoy.name = 'stvanice-swim-course-buoys';
    buoy.castShadow = false; buoy.receiveShadow = false;
    const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < 5; i++) for (let lane = 0; lane < 2; lane++) {
      position.set(RACE_START_X + (i === 0 ? 0 : RACE_GATES[i - 1]), water.level + 0.26, RACE_Z + (lane ? 1 : -1) * COURSE_HALF_WIDTH);
      buoy.setMatrixAt(i * 2 + lane, matrix.compose(position, rotation, scale));
    }
    buoy.instanceMatrix.needsUpdate = true;
    group.add(buoy);

    const ropePositions = new Float32Array([
      RACE_START_X, water.level + 0.07, RACE_Z - COURSE_HALF_WIDTH, RACE_START_X + RACE_LENGTH, water.level + 0.07, RACE_Z - COURSE_HALF_WIDTH,
      RACE_START_X, water.level + 0.07, RACE_Z + COURSE_HALF_WIDTH, RACE_START_X + RACE_LENGTH, water.level + 0.07, RACE_Z + COURSE_HALF_WIDTH,
    ]);
    const ropeGeometry = new THREE.BufferGeometry();
    ropeGeometry.setAttribute('position', new THREE.BufferAttribute(ropePositions, 3));
    const ropes = new THREE.LineSegments(ropeGeometry, new THREE.LineBasicMaterial({ color: '#e9e5d8', transparent: true, opacity: 0.72 }));
    ropes.name = 'stvanice-course-ropes';
    group.add(ropes);

    const swimmers = new SwimRacers();
    group.add(swimmers.group);

    const splash = new THREE.Group();
    splash.name = 'dive-splash'; splash.visible = false;
    const particleCount = 104, positions = new Float32Array(particleCount * 3), velocity = new Float32Array(particleCount * 3);
    const splashGeometry = new THREE.BufferGeometry();
    const meta = new Float32Array(particleCount);
    for (let i = 0; i < meta.length; i++) meta[i] = i >= meta.length * 0.7 ? 1 : 0;
    splashGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    splashGeometry.setAttribute('aMist', new THREE.BufferAttribute(meta, 1));
    const dropMaterial = new THREE.PointsMaterial({
      color: '#eafcff', size: 0.12, transparent: true, depthWrite: false, sizeAttenuation: true,
    });
    dropMaterial.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aMist; varying float vMist;')
        .replace('gl_PointSize = size;', 'vMist = aMist; gl_PointSize = size * mix(0.65, 3.8, aMist);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vMist;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float r = length(gl_PointCoord - 0.5);
          float drop = 1.0 - smoothstep(0.25, 0.5, r);
          float mist = (1.0 - smoothstep(0.0, 0.5, r)) * 0.16;
          diffuseColor.a *= mix(drop, mist, vMist);`);
    };
    const splashPoints = new THREE.Points(splashGeometry, dropMaterial);
    splashPoints.name = 'dive-water-crown-and-mist';
    splashPoints.frustumCulled = false;
    splash.add(splashPoints);
    const rippleMaterial = new THREE.MeshBasicMaterial({ color: '#b6d9d4', transparent: true, depthWrite: false });
    rippleMaterial.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vRippleUv;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRippleUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vRippleUv;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 offset = 2.0 * (vRippleUv - 0.5);
          float r = length(offset);
          float a = atan(offset.y, offset.x);
          float wave = r + 0.016 * sin(13.0 * a) + 0.011 * cos(23.0 * a);
          float crest = exp(-40.0 * abs(wave - 0.81)) + 0.38 * exp(-34.0 * abs(wave - 0.62));
          diffuseColor.a *= crest * (0.7 + 0.3 * cos(a * 9.0));`);
    };
    const splashRing = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), rippleMaterial);
    splashRing.name = 'dive-water-ripple';
    splashRing.position.y = -0.035;
    splash.add(splashRing);
    group.add(splash);

    this.visual = {
      group, board, buoys: buoy, swimmers, splash, splashPoints, splashRing,
      splashState: { elapsed: 0, active: false, radius: 0, origin: new THREE.Vector3(), velocity, positions },
    };
    return group;
  }

  private recordsHtml(): string {
    const records = this.session.serialize();
    const diveScore = records.disciplineScores.dive;
    const raceScore = records.disciplineScores.swim;
    const raceTime = records.routeTimes[SWIM_ROUTE_ID];
    const dive = typeof diveScore === 'number' ? t('waterSports.recordDive', { score: diveScore }) : '';
    const race = typeof raceTime === 'number' ? t('waterSports.recordRace', { time: fmtNum(raceTime, 1, 1), score: raceScore ?? 0 }) : '';
    const results = dive || race
      ? `<div class="row"><span>${dive || t('waterSports.recordEmpty')}</span></div>${race ? `<div class="row"><span>${race}</span></div>` : ''}`
      : `<p>${t('waterSports.recordEmpty')}</p>`;
    return `<p>${t('waterSports.recordsIntro')}</p>${results}`;
  }
}
