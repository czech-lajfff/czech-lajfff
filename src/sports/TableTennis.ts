import * as THREE from 'three';
import { Avatar } from '../player/Avatar';
import { paddleAim } from '../player/tableTennisPose';
import { PaddleArm, strokeSide, strokeSpot } from './paddleArm';
import { makePaddle } from './paddleModel';
import { generatePerson } from '../people/generator';
import { FURN } from '../city/furnitureModels';
import { t } from '../i18n';
import type { GameCtx, Interaction } from '../core/ctx';
import type { LoadedTile } from '../world/WorldStream';
import {
  AI_SKILL, TABLE_TENNIS, advanceBall, awardPoint, deadBallWinner, newMatchScore, readyBall, strikeBall, tableTennisPlayable,
  hittable, meetingPoint, rallyBounce, serveBounce, serveSpeed, TOSS_TIME, tossHeight, type Difficulty, type MatchScore, type PlayerSide, type TTBall,
} from './tableTennisLogic';

interface TableRec { key: string; x: number; y: number; z: number; heading: number }
interface TTSource extends GameCtx {
  readonly simTime: number;
  readonly sky: { readonly night: number };
  readonly city: {
    readonly weather: { readonly p: { rain: number; snow: number }; readonly temp: number; readonly wet: number };
    readonly lamps: { isLitNear(x: number, z: number, radius?: number): boolean };
  };
  readonly rig: GameCtx['rig'] & { distance: number; targetDistance: number };
}

/** úder na cestě k míčku: za `in` s se list dotkne místa `at` (souřadnice stolu) */
interface Pending { in: number; at: { x: number; y: number; z: number }; hit: () => void }
interface CameraSnapshot { yaw: number; pitch: number; distance: number; targetDistance: number; follow: boolean; firstPerson: boolean }

/** úkrok k míčku během úderu (m/s) a nejvyšší vzdálenost míčku od středu dosahu (m) */
const LUNGE = 4.5, HIT_RANGE = 0.93;
const TABLE_KIND = FURN.indexOf('table_tennis');
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const moveTowards = (current: number, target: number, max: number) => current + clamp(target - current, -max, max);

/** Hratelný zápas na stole z OSM. Vybavení v ulici zůstává jediným zdrojem vizuálního stolu. */
export class TableTennis {
  readonly tables = new Map<string, TableRec>();
  private match: MatchScore | null = null;
  private table: TableRec | null = null;
  private playerSide: PlayerSide = 0;
  private level: Difficulty = 'medium';
  private ball: TTBall | null = null;
  private ballMesh: THREE.Group;
  private ai: Avatar | null = null;
  private paddles: THREE.Mesh[] = [];
  /** pálka hráče a soupeře */
  private readonly arms = [new PaddleArm(), new PaddleArm()] as const;
  private pending: [Pending | null, Pending | null] = [null, null];
  private aiSpeed = 0;
  /** čas od výhozu při podání, −1 = míček drží podávající */
  private toss = -1;
  private readonly axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  private readonly basis = new THREE.Matrix4();
  private aiLocal = { x: 0, z: -1.78 };
  private playerLocal = { x: 0, z: 1.78 };
  private oldPlayer: { x: number; z: number; heading: number } | null = null;
  private cameraSnapshot: CameraSnapshot | null = null;
  private servingBounces = 0;
  private pointPause = 0;
  private aiDelay = 0;
  private aiReaction = 0;
  private aimSpin = 0;
  private rngState = 1;
  private swingRequested = false;
  private ballRotation = new THREE.Euler();
  private readonly tableIndex = TABLE_KIND;

  constructor(private readonly ctx: TTSource) {
    this.ballMesh = this.makeBall();
    this.ctx.scene.add(this.ballMesh);
    this.ctx.world.onTileLoaded.push((tile) => this.addTile(tile));
    this.ctx.world.onTileUnloaded.push((tile) => this.removeTile(tile));
    this.ctx.world.forEachTile((tile) => this.addTile(tile));
    this.ctx.renderer.domElement.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || !this.active || this.ctx.input.uiOpen) return;
      this.swingRequested = true;
    });
  }

  get active(): boolean { return this.match !== null; }
  get score(): MatchScore | null { return this.match; }
  get ballState(): Readonly<TTBall> | null { return this.ball; }
  get difficulty(): Difficulty { return this.level; }

  private addTile(tile: LoadedTile): void {
    const furn = tile.data.furn;
    if (!furn?.length) return;
    for (let i = 0; i < furn.length; i += 4) {
      if (furn[i + 2] !== this.tableIndex) continue;
      const x = furn[i], z = furn[i + 1], key = `${tile.key}:${i}`;
      this.tables.set(key, { key, x, z, y: this.ctx.terrain.heightAt(x, z), heading: furn[i + 3] });
    }
  }

  private removeTile(tile: LoadedTile): void {
    const prefix = `${tile.key}:`;
    for (const [key] of this.tables) if (key.startsWith(prefix)) {
      if (this.table?.key === key) this.finish('cancelled', false, false);
      this.tables.delete(key);
    }
  }

  /** Volá se v hlavní smyčce; registruje interakci a během zápasu vlastní pohyb i fyziku míčku. */
  update(dt: number): void {
    if (!this.active) {
      this.offerNearby();
      return;
    }
    if (this.ctx.input.uiOpen) return;
    const table = this.table;
    const displaced = !!table && Math.hypot(this.ctx.player.pos.x - table.x, this.ctx.player.pos.z - table.z) > 4.2;
    if (!table || !this.tables.has(table.key) || !this.ctx.canTravel || displaced) {
      this.finish('cancelled', false, false);
      return;
    }
    if (!this.playable(table)) {
      this.finish(this.blockReason(table), true);
      return;
    }
    this.movePlayer(dt);
    this.animateActors(dt);
    if (!this.match!.over) this.advanceMatch(dt);
    this.placeBall(dt);
    this.offerActive();
  }

  private offerNearby(): void {
    if (!this.ctx.canTravel) return;
    const pos = this.ctx.player.pos;
    let nearest: TableRec | null = null, dist = Infinity;
    for (const table of this.tables.values()) {
      const d = Math.hypot(pos.x - table.x, pos.z - table.z);
      if (d < dist) { nearest = table; dist = d; }
    }
    if (!nearest || dist > 3.8) return;
    const condition = this.conditions(nearest);
    const blocked = !tableTennisPlayable(condition);
    const offer: Interaction = {
      key: 'KeyE', dist,
      label: blocked ? t(this.blockReason(nearest) === 'rain' ? 'sports.tt.rainBlocked' : 'sports.tt.darkBlocked') : t('sports.tt.start'),
      action: () => blocked ? this.showBlocked(nearest!, this.blockReason(nearest!)) : this.chooseLevel(nearest!),
    };
    this.ctx.offerInteraction(offer);
  }

  private offerActive(): void {
    if (!this.table || !this.match) return;
    const dist = Math.hypot(this.ctx.player.pos.x - this.table.x, this.ctx.player.pos.z - this.table.z);
    if (this.match.over) {
      this.ctx.offerInteraction({ key: 'KeyE', dist, label: t('sports.tt.again'), action: () => this.chooseLevel(this.table!) });
    } else if (this.match.server === this.playerSide && this.pointPause <= 0 && !this.ballMoving() && this.toss < 0) {
      this.ctx.offerInteraction({ key: 'KeyE', dist, label: t('sports.tt.serve'), action: () => this.servePlayer() });
    }
    this.ctx.offerInteraction({ key: 'KeyF', dist, label: t('sports.tt.leave'), action: () => this.finish('cancelled', false) });
  }

  private chooseLevel(table: TableRec): void {
    if (this.active) this.finish('cancelled', false);
    const levels: Difficulty[] = ['easy', 'medium', 'hard'];
    this.ctx.hud.dialog(t('sports.tt.title'), `<p>${t('sports.tt.chooseLevel')}</p><p>${t('sports.tt.controls')}</p>`, levels.map((difficulty) => ({
      label: t(`sports.tt.level.${difficulty}`),
      action: () => this.start(table, difficulty),
    })));
  }

  private showBlocked(table: TableRec, reason: 'rain' | 'dark' | 'cancelled'): void {
    const key = reason === 'rain' ? 'sports.tt.rainInfo' : 'sports.tt.darkInfo';
    this.ctx.hud.dialog(t('sports.tt.title'), `<p>${t(key)}</p>`, []);
  }

  private start(table: TableRec, difficulty: Difficulty): void {
    if (!this.ctx.canTravel || !this.playable(table)) return;
    this.table = table;
    this.level = difficulty;
    this.oldPlayer = { x: this.ctx.player.pos.x, z: this.ctx.player.pos.z, heading: this.ctx.player.heading };
    const dx = this.oldPlayer.x - table.x, dz = this.oldPlayer.z - table.z;
    const localZ = Math.sin(table.heading) * dx + Math.cos(table.heading) * dz;
    this.playerSide = localZ < 0 ? 1 : 0;
    this.playerLocal = { x: 0, z: this.sign(this.playerSide) * 1.78 };
    this.aiLocal = { x: 0, z: this.sign((1 - this.playerSide) as PlayerSide) * 1.78 };
    this.cameraSnapshot = {
      yaw: this.ctx.rig.yaw, pitch: this.ctx.rig.pitch, distance: this.ctx.rig.distance,
      targetDistance: this.ctx.rig.targetDistance, follow: this.ctx.rig.follow, firstPerson: this.ctx.rig.firstPerson,
    };
    this.ctx.rig.follow = false;
    this.ctx.rig.firstPerson = false;
    this.ctx.rig.yaw = this.headingFor(this.playerSide);
    this.ctx.rig.pitch = 0.36;
    this.ctx.rig.distance = this.ctx.rig.targetDistance = 4.6;
    this.ctx.rig.snap();
    const [wx, wz] = this.toWorld(this.playerLocal.x, this.playerLocal.z);
    this.ctx.player.spawn(wx, wz, this.headingFor(this.playerSide));
    this.ctx.player.mode = 'foot';
    this.ctx.player.avatar.firstPerson = false;
    this.match = newMatchScore(this.playerSide);
    this.ball = readyBall(this.match.server);
    this.servingBounces = 0;
    this.pointPause = 0;
    this.aiDelay = 0;
    this.aiReaction = 0;
    this.pending = [null, null];
    this.toss = -1;
    for (const arm of this.arms) arm.reset();
    this.rngState = this.hash(table.key) || 1;
    this.ai = this.makeOpponent();
    this.ctx.scene.add(this.ai.root);
    // pořadí odpovídá `arms`: nejdřív hráč, potom soupeř
    this.attachPaddle(this.ctx.player.avatar);
    this.attachPaddle(this.ai);
    this.ballMesh.visible = true;
    this.ballRotation.set(0, 0, 0);
  }

  private makeOpponent(): Avatar {
    const weather = this.ctx.city.weather;
    const look = generatePerson(this.rngState, {
      temp: weather.temp, rain: weather.p.rain, snow: weather.p.snow,
      month: this.ctx.time.date.getMonth() + 1,
    });
    const avatar = new Avatar({ arch: look.arch, palette: look.palette, scale: look.scale });
    return avatar;
  }

  private attachPaddle(avatar: Avatar): void {
    const paddle = makePaddle();
    paddle.scale.setScalar(1 / avatar.scale);
    avatar.root.add(paddle);
    this.paddles.push(paddle);
  }

  private makeBall(): THREE.Group {
    const group = new THREE.Group();
    const radius = TABLE_TENNIS.ballDiameter / 2;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 10), new THREE.MeshStandardMaterial({ color: '#f5f4e9', roughness: 0.46 }));
    const seam = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.77, 0.0007, 4, 24), new THREE.MeshStandardMaterial({ color: '#b3b0a7', roughness: 0.7 }));
    seam.rotation.x = Math.PI / 2;
    group.add(ball, seam);
    group.visible = false;
    return group;
  }

  private servePlayer(): void {
    if (!this.match || this.match.over || this.match.server !== this.playerSide || this.pointPause > 0 || this.ballMoving()) return;
    this.tossServe(this.playerSide);
  }

  /** Míček vyletí z levé dlaně a pálka ho potká, až spadne zpět do její výšky. */
  private tossServe(server: PlayerSide): void {
    if (!this.ball || this.toss >= 0) return;
    this.toss = 0;
    this.strike(server, TOSS_TIME, this.ball, () => this.launchServe(server), -1);
  }

  private strike(side: PlayerSide, seconds: number, at: { x: number; y: number; z: number }, hit: () => void, turn?: number): void {
    const who = this.actor(side), local = this.toLocal(who, at);
    this.pending[who] = { in: seconds, at: { x: at.x, y: at.y, z: at.z }, hit };
    this.arms[who].swing(seconds, turn ?? strokeSide(local[0]));
  }

  private launchServe(server: PlayerSide): void {
    if (!this.ball) return;
    const sign = this.sign(server);
    this.ball = {
      ...this.ball,
      vx: (this.random() - 0.5) * 0.35,
      vy: 2.4,
      vz: -sign * serveSpeed(this.ball.z),
      spinX: -sign * 22,
      spinY: 0,
      spinZ: 0,
      lastBounceSide: null,
      bouncesSinceHit: 0,
      lastHitter: server,
    };
    this.servingBounces = 0;
    this.aiDelay = 0;
    this.toss = -1;
  }

  private advanceMatch(dt: number): void {
    if (this.pointPause > 0) {
      this.pointPause = Math.max(0, this.pointPause - dt);
      if (this.pointPause === 0 && this.match!.server !== this.playerSide) this.aiDelay = 0.75;
      return;
    }
    this.runPending(dt);
    if (!this.ballMoving()) {
      if (this.toss >= 0) { this.toss += dt; this.ball!.y = tossHeight(Math.min(this.toss, TOSS_TIME)); return; }
      if (this.match!.server !== this.playerSide && (this.aiDelay -= dt) <= 0) this.tossServe(this.match!.server);
      return;
    }
    const step = advanceBall(this.ball!, dt);
    this.ball = step.ball;
    for (const event of step.events) {
      if (event.type === 'bounce') {
        if (this.match!.server === this.ball!.lastHitter && this.servingBounces < 2) {
          const outcome = serveBounce(this.match!.server, this.servingBounces, event.side);
          if (outcome === 'fault') { this.point(this.other(this.match!.server)); return; }
          this.servingBounces++;
          if (this.servingBounces === 2) this.ball!.bouncesSinceHit = 1;
        } else {
          const outcome = rallyBounce(this.ball!.lastHitter, this.ball!.bouncesSinceHit, event.side);
          if (outcome === 'short') { this.point(this.other(this.ball!.lastHitter)); return; }
          if (outcome === 'second-bounce') { this.point(this.ball!.lastHitter); return; }
        }
        if (event.side === this.other(this.playerSide)) this.aiReaction = AI_SKILL[this.level].reaction;
      } else {
        this.point(deadBallWinner(this.ball!, event.type));
        return;
      }
    }
    this.updatePlayerHit();
    this.updateAiHit(dt);
  }

  /** podávající drží míček v levé dlani před sebou */
  private holdBall(dt: number): void {
    this.moveAi(0, this.sign(this.other(this.playerSide)) * 1.78, 1.4, dt);
    const server = this.match!.server, body = this.actor(server) ? this.aiLocal : this.playerLocal, sign = this.sign(server);
    this.ball!.x = clamp(body.x - sign * 0.04, -0.6, 0.6);
    this.ball!.z = body.z - sign * 0.38;
  }

  private runPending(dt: number): void {
    this.pending.forEach((p, who) => {
      if (!p || (p.in -= dt) > 0) return;
      this.pending[who] = null;
      p.hit();
    });
  }

  /** Najde okamžik, kdy se list může s míčkem potkat; přednost má rozmach dlouhý asi `best` s. */
  private contact(side: PlayerSide, from: number, best: number): { seconds: number; ball: TTBall } | null {
    let found: { seconds: number; ball: TTBall } | null = null;
    for (let t = Math.max(0.06, from); t <= Math.max(0.2, from + 0.04); t += 0.02) {
      const ball = hittable(this.ball!, side, t);
      if (ball && (!found || Math.abs(t - best) < Math.abs(found.seconds - best))) found = { seconds: t, ball };
    }
    return found;
  }

  private updatePlayerHit(): void {
    const pressed = this.ctx.input.pressed('Space') || this.swingRequested;
    this.swingRequested = false;
    if (!pressed || !this.ball || this.arms[0].swinging || this.match!.server === this.playerSide && this.servingBounces < 2) return;
    const side = this.playerSide, sign = this.sign(side), found = this.contact(side, 0, 0.13), at = found?.ball;
    if (!found || !at || Math.hypot(at.x - this.playerLocal.x, at.y - 1.04, at.z - (this.playerLocal.z - sign * 0.42)) > HIT_RANGE) {
      this.arms[0].swing(0.14, this.arms[0].turn > 0 ? 1 : -1);
      return;
    }
    const spin = this.ctx.input.isDown('ShiftLeft') ? 0.82 : 0.18;
    this.strike(side, found.seconds, at, () => {
      const ball = this.ball;
      if (!ball || ball.lastBounceSide !== side || ball.lastHitter === side) return;
      const aim = clamp(-ball.x * 0.4 + this.playerLocal.x * 0.24, -0.64, 0.64);
      this.ball = strikeBall(ball, side, aim, 0.6, spin);
      this.aiReaction = AI_SKILL[this.level].reaction;
    });
  }

  private updateAiHit(dt: number): void {
    if (!this.ai || !this.ball || this.match!.over || this.pending[1] || this.match!.server === this.playerSide && this.servingBounces < 2) return;
    const side = this.other(this.playerSide), sign = this.sign(side), skill = AI_SKILL[this.level];
    this.aiReaction = Math.max(0, this.aiReaction - dt);
    const ball = this.ball, coming = ball.lastHitter !== side, meet = coming ? meetingPoint(ball, side) ?? ball : null;
    // míček si nastaví vedle těla na forhend, z levého rohu stolu ho hraje bekhendem před tělem
    const turn = meet && meet.x * sign < -0.25 ? -1 : 1, spot = strokeSpot(turn);
    const targetX = meet ? clamp(meet.x + spot.x * sign, -0.86, 0.86) : 0;
    const targetZ = sign * (meet ? clamp(Math.abs(meet.z) + spot.z, 1.5, 2.12) : 1.78);
    this.moveAi(targetX, targetZ, skill.moveSpeed, dt);
    if (ball.lastBounceSide !== side || !coming || ball.bouncesSinceHit !== 1 || this.aiReaction > 0.16) return;
    const paddleZ = this.aiLocal.z - sign * 0.42;
    const distance = Math.hypot(ball.x + spot.x * sign - this.aiLocal.x, ball.y - 1.04, ball.z - paddleZ);
    if (distance > skill.reach + 0.35 || this.random() < skill.error) return;
    const found = this.contact(side, this.aiReaction, Math.max(0.1, this.aiReaction));
    if (!found) return;
    const miss = (this.random() - 0.5) * skill.error;
    this.strike(side, found.seconds, found.ball, () => {
      const now = this.ball;
      if (!now || now.lastBounceSide !== side || now.lastHitter === side) return;
      this.ball = strikeBall(now, side, clamp(-now.x * 0.35 + miss, -0.64, 0.64), skill.shotPower, this.level === 'hard' ? 0.72 : 0.4);
    });
    this.aiReaction = 0;
  }

  private moveAi(x: number, z: number, speed: number, dt: number): void {
    const from = { ...this.aiLocal };
    this.aiLocal.x = moveTowards(from.x, x, speed * dt);
    this.aiLocal.z = moveTowards(from.z, z, speed * dt);
    this.aiSpeed = dt > 0 ? Math.hypot(this.aiLocal.x - from.x, this.aiLocal.z - from.z) / dt : 0;
  }

  private point(winner: PlayerSide): void {
    if (!this.match || this.match.over) return;
    this.match = awardPoint(this.match, winner);
    this.ballMesh.visible = !this.match.over;
    this.pointPause = this.match.over ? 0 : 0.85;
    this.pending = [null, null];
    this.toss = -1;
    this.servingBounces = 0;
    this.aiDelay = 0;
    if (!this.match.over) this.ball = readyBall(this.match.server);
  }

  private movePlayer(dt: number): void {
    const x = this.ctx.input.axis('KeyA', 'KeyD');
    const z = this.ctx.input.axis('KeyW', 'KeyS');
    const sign = this.sign(this.playerSide);
    this.playerLocal.x = clamp(this.playerLocal.x + x * sign * 2.1 * dt, -0.88, 0.88);
    this.playerLocal.z = clamp(this.playerLocal.z + z * sign * 1.7 * dt, sign > 0 ? 1.48 : -2.22, sign > 0 ? 2.22 : -1.48);
    const stepped = this.lunge(0, this.playerLocal, dt);
    const [wx, wz] = this.toWorld(this.playerLocal.x, this.playerLocal.z);
    this.ctx.player.pos.set(wx, this.ctx.terrain.heightAt(wx, wz), wz);
    this.ctx.player.heading = this.headingFor(this.playerSide) + this.arms[0].yaw;
    this.ctx.player.speed = Math.max(Math.min(1, Math.hypot(x, z)) * 2.1, Math.min(2.6, stepped));
    this.ctx.player.sync();
  }

  /** Během úderu hráč ukročí tak, aby na míček dosáhl. Vrací rychlost úkroku. */
  private lunge(who: 0 | 1, body: { x: number; z: number }, dt: number): number {
    const p = this.pending[who];
    if (!p || this.toss >= 0 || dt <= 0) return 0;
    const sign = this.sign(this.sideOf(who)), spot = strokeSpot(this.arms[who].side), [lx, , lz] = this.toLocal(who, p.at, 0);
    const over = (v: number, free: number) => v - clamp(v, -free, free), from = { ...body };
    body.x = clamp(moveTowards(body.x, body.x - sign * over(lx - spot.x, 0.14), LUNGE * dt), -0.95, 0.95);
    body.z = sign * clamp(Math.abs(moveTowards(body.z, body.z - sign * over(lz - spot.z, 0.1), LUNGE * dt)), 1.48, 2.22);
    return Math.hypot(body.x - from.x, body.z - from.z) / dt;
  }

  private animateActors(dt: number): void {
    if (this.waiting && this.toss < 0) this.holdBall(dt);
    this.animateActor(0, this.ctx.player.avatar, dt, this.ctx.player.speed);
    if (!this.ai || !this.table) return;
    const stepped = this.lunge(1, this.aiLocal, dt);
    const [x, z] = this.toWorld(this.aiLocal.x, this.aiLocal.z);
    this.ai.root.position.set(x, this.ctx.terrain.heightAt(x, z), z);
    this.ai.root.rotation.set(0, this.headingFor(this.other(this.playerSide)) + this.arms[1].yaw, 0);
    this.animateActor(1, this.ai, dt, Math.max(this.aiSpeed, Math.min(2.6, stepped)));
    this.aiSpeed = 0;
  }

  private animateActor(who: 0 | 1, avatar: Avatar, dt: number, speed: number): void {
    const arm = this.arms[who], side = this.sideOf(who), ball = this.ball, pending = this.pending[who];
    const waiting = this.waiting, serving = waiting && this.match!.server === side;
    const coming = !ball || this.match!.over ? null : serving ? ball : waiting ? null : meetingPoint(ball, side);
    const hit = pending && this.toLocal(who, pending.at);
    if (hit) hit[2] -= 0.026; // potah se dotýká míčku, střed listu je za ním
    arm.update(dt, hit, coming && this.toLocal(who, coming));
    avatar.setBat(arm.hands(serving && this.toss < 0 ? this.toLocal(who, ball!) : null));
    avatar.animate(dt, speed, 'tableTennis');
    const paddle = this.paddles[who];
    if (!paddle) return;
    const { palm, axis } = paddleAim(arm.turn), [x, y, z] = this.axes;
    y.set(...axis); z.set(...palm); x.crossVectors(y, z);
    paddle.quaternion.setFromRotationMatrix(this.basis.makeBasis(x, y, z));
    paddle.position.copy(avatar.batAt[1]);
  }

  private actor(side: PlayerSide): 0 | 1 { return side === this.playerSide ? 0 : 1; }
  private sideOf(who: 0 | 1): PlayerSide { return who ? this.other(this.playerSide) : this.playerSide; }

  /** Bod v souřadnicích stolu z pohledu hráče: vlevo +x, dopředu +z, výška nad jeho chodidly. */
  private toLocal(who: 0 | 1, at: { x: number; y: number; z: number }, yaw = this.arms[who].yaw): [number, number, number] {
    const body = who ? this.aiLocal : this.playerLocal, sign = this.sign(this.sideOf(who)), x = -sign * (at.x - body.x), z = -sign * (at.z - body.z);
    const [wx, wz] = this.toWorld(body.x, body.z), ground = this.ctx.terrain.heightAt(wx, wz) - this.table!.y, c = Math.cos(yaw), s = Math.sin(yaw);
    return [x * c - z * s, at.y - ground, x * s + z * c];
  }

  private placeBall(dt: number): void {
    if (!this.ball || !this.table) return;
    const [x, z] = this.toWorld(this.ball.x, this.ball.z);
    this.ballMesh.position.set(x, this.table.y + this.ball.y, z);
    if (this.ballMoving()) {
      this.ballRotation.x += this.ball.spinX * dt;
      this.ballRotation.y += this.ball.spinY * dt;
      this.ballRotation.z += this.ball.spinZ * dt;
      this.ballMesh.rotation.copy(this.ballRotation);
    }
  }

  private finish(reason: 'rain' | 'dark' | 'cancelled', notify: boolean, restorePlayer = true): void {
    if (!this.match) return;
    const old = this.oldPlayer, camera = this.cameraSnapshot;
    this.ctx.player.speed = 0;
    this.ballMesh.visible = false;
    for (const paddle of this.paddles) paddle.removeFromParent();
    this.paddles = [];
    if (this.ai) {
      this.ctx.scene.remove(this.ai.root);
      this.ai.dispose();
      this.ai = null;
    }
    if (restorePlayer && old) this.ctx.player.spawn(old.x, old.z, old.heading);
    if (camera && this.ctx.canTravel) {
      this.ctx.rig.yaw = camera.yaw; this.ctx.rig.pitch = camera.pitch;
      this.ctx.rig.distance = camera.distance; this.ctx.rig.targetDistance = camera.targetDistance;
      this.ctx.rig.follow = camera.follow; this.ctx.rig.firstPerson = camera.firstPerson;
      this.ctx.rig.target.copy(this.ctx.player.pos); this.ctx.rig.snap();
    }
    this.match = null; this.table = null; this.ball = null; this.oldPlayer = null; this.cameraSnapshot = null;
    this.swingRequested = false;
    if (notify && reason !== 'cancelled') this.ctx.hud.notify(t(reason === 'rain' ? 'sports.tt.rainInfo' : 'sports.tt.darkInfo'), 'bad');
  }

  /** Překladovaný řádek skóre pro HUD. */
  panel(): string {
    if (!this.match) return '';
    const p = this.match.points[this.playerSide], a = this.match.points[this.other(this.playerSide)];
    const pg = this.match.games[this.playerSide], ag = this.match.games[this.other(this.playerSide)];
    const playerServing = this.match.server === this.playerSide;
    if (this.match.over) return t(this.match.winner === this.playerSide ? 'sports.tt.won' : 'sports.tt.lost', { games: `${pg} : ${ag}` });
    const serve = playerServing ? t('sports.tt.youServe') : t('sports.tt.aiServe');
    return t('sports.tt.score', {
      games: `${pg} : ${ag}`, points: `${p} : ${a}`, level: t(`sports.tt.level.${this.level}`),
      serve: this.pointPause > 0 ? t('sports.tt.nextPoint') : serve,
    });
  }

  private conditions(table: TableRec) {
    return { rain: this.ctx.city.weather.p.rain, snow: this.ctx.city.weather.p.snow, wet: this.ctx.city.weather.wet, night: this.ctx.sky.night,
      lit: this.ctx.city.lamps.isLitNear(table.x, table.z, 24) };
  }
  private playable(table: TableRec): boolean { return tableTennisPlayable(this.conditions(table)); }
  private blockReason(table: TableRec): 'rain' | 'dark' | 'cancelled' {
    const c = this.conditions(table);
    if (c.rain > 0.04 || c.snow > 0.04 || (c.wet ?? 0) > 0.08) return 'rain';
    if (c.night >= 0.45 && !c.lit) return 'dark';
    return 'cancelled';
  }
  /** před podáním: míček ještě neletí */
  private get waiting(): boolean { return !!this.ball && !this.ballMoving() && !this.match!.over; }
  private ballMoving(): boolean { return !!this.ball && (Math.abs(this.ball.vx) + Math.abs(this.ball.vy) + Math.abs(this.ball.vz) > 0.001); }
  private other(side: PlayerSide): PlayerSide { return (1 - side) as PlayerSide; }
  private sign(side: PlayerSide): number { return side === 0 ? 1 : -1; }
  private headingFor(side: PlayerSide): number { return this.table!.heading + (side === 0 ? Math.PI : 0); }
  private toWorld(x: number, z: number): [number, number] {
    const t = this.table!, c = Math.cos(t.heading), s = Math.sin(t.heading);
    return [t.x + x * c + z * s, t.z - x * s + z * c];
  }
  private hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
  private random(): number { this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0; return this.rngState / 0x100000000; }
}
