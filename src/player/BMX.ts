import * as T from 'three';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import { bmxClosure, bmxLapRoute, bmxSiteContains, pumpTrackHeight, type BmxClosure, type BmxSiteConditions } from '../world/bmxCourse';
import { anchor } from '../world/skatepark';
import { BMX_STEP, BMX_TRICK_POINTS, BmxMotion, type BmxTrick, type BmxWorld } from './bmxMotion';
import { createBmxModel, type BmxModel } from './bmxModel';
import { BMX_BASE, BMX_CRANK, bmxFootPitch } from './bmxRig';
import type { SportSession } from '../sports/SportSession';

/** nejdelší čekání nasednutí na dopad (s) */
const MOUNT_WAIT = 0.6;
/** zadní a přední osa před středovou osou, nad kterou je počátek jezdce (m) */
const REAR = -BMX_CRANK[1], FRONT = BMX_BASE - BMX_CRANK[1];
const tilt = new T.Euler(0, 0, 0, 'YXZ'), turn = new T.Quaternion(), offset = new T.Vector3();
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
/** 0 → 1 → 0 během triku: končetiny pustí kolo a včas ho zase chytí */
const letGo = (p: number) => Math.min(1, p / 0.22) * Math.min(1, (1 - p) / 0.22);

function closureText(reason: BmxClosure): string {
  switch (reason) {
    case 'hours': return t('bmx.closed.hours');
    case 'wet': return t('bmx.closed.wet');
    case 'snow': return t('bmx.closed.snow');
    case 'visibility': return t('bmx.closed.visibility');
  }
}

/** BMX je samostatný kinematický řadič. Pád nastaví `Player.bikeImpact` a předá postavu stávajícímu ragdollu. */
export class BMX {
  motion: BmxMotion | null = null;
  private model?: BmxModel;
  private accumulator = 0;
  /** sklon kola podle terénu (rad, kladný předkem nahoru), přitažení ve skoku a postavení v pedálech */
  private slope = 0;
  private tuck = 0;
  private stand = 0;
  private queuedJump = false;
  /** jak dlouho ještě platí stisk nasednutí postavy ve vzduchu (s) */
  private mountWait = 0;
  private queuedTrick: Exclude<BmxTrick, 'wheelie'> | null = null;
  private readonly world: BmxWorld;

  constructor(
    private readonly ctx: GameCtx,
    private readonly sport: SportSession,
    private readonly conditions: () => BmxSiteConditions,
  ) {
    this.world = {
      ground: (x, z, y) => ctx.collision.groundAt(x, z, y),
      blocked: (x, z, y) => ctx.collision.resolve(x, z, 0.27, y).hit,
      pumpTrack: (x, z) => !!anchor && pumpTrackHeight(x - anchor[0], z - anchor[1]) !== undefined,
    };
  }

  get riding(): boolean { return this.motion !== null; }

  /** Hráč je na sportovišti (dotykové tlačítko nasednutí se jinde nenabízí). */
  get atSite(): boolean { return this.ctx.canTravel && bmxSiteContains(this.ctx.player.pos.x, this.ctx.player.pos.z); }

  /** Called after a normal spawn as well as on a failed move; a teleport never preserves a sport attempt. */
  stop(teleported = false): void {
    if (this.motion && this.sport.active) this.sport.cancel(teleported);
    this.motion = null;
    this.accumulator = this.mountWait = 0;
    this.queuedJump = false;
    this.queuedTrick = null;
    if (this.model) this.model.root.visible = false;
  }

  /** Starts or steps BMX movement; true means the walking controller must not also move the player. */
  update(dt: number): boolean {
    const { player: p, input, hud } = this.ctx;
    if (!this.ctx.canTravel || p.swimming || p.skating || p.godMode || p.mode !== 'foot' || p.ragdollActive) {
      this.mountWait = 0;
      if (this.motion) this.stop();
      return false;
    }
    if (!this.motion) {
      // stisk těsně před dopadem počká na zem, jinak by se bez vysvětlení ztratil
      if (input.uiOpen) this.mountWait = 0;
      else if (input.pressed('KeyN')) this.mountWait = MOUNT_WAIT;
      if (this.mountWait <= 0) return false;
      this.mountWait -= Math.max(dt, 1e-3);
      if (!p.onGround) return false;
      this.mountWait = 0;
      if (!bmxSiteContains(p.pos.x, p.pos.z)) {
        hud.notify(t('bmx.siteOnly'), 'info');
        return false;
      }
      const closed = bmxClosure(this.conditions());
      if (closed) {
        hud.notify(closureText(closed), 'bad');
        return false;
      }
      if (this.sport.active) {
        hud.notify(t('bmx.activityBusy'), 'bad');
        return false;
      }
      const floor = this.world.ground(p.pos.x, p.pos.z, p.pos.y + 0.2);
      if (floor.water) return false;
      const m = this.motion = new BmxMotion(p.pos.x, floor.y, p.pos.z, p.heading);
      this.ensureModel();
      this.model!.root.visible = true;
      this.slope = this.tuck = this.stand = 0;
      if (!anchor || !this.sport.start(bmxLapRoute(anchor[0], anchor[1], (x, z) => this.world.ground(x, z, floor.y).y))) {
        this.stop();
        return false;
      }
      p.vel.set(0, 0, 0);
      this.pose(m, dt);
      hud.notify(t(input.touchMode ? 'bmx.help.touch' : 'bmx.help'), 'info', 9000);
      return true;
    }

    const m = this.motion;
    if (Math.hypot(p.pos.x - m.x, p.pos.y - m.y, p.pos.z - m.z) > 0.35) {
      this.stop(true);
      return false;
    }
    const closed = bmxSiteContains(p.pos.x, p.pos.z) ? bmxClosure(this.conditions()) : null;
    if (closed) {
      hud.notify(closureText(closed), 'bad');
      this.stop();
      return false;
    }

    if (input.pressed('KeyN') && !input.uiOpen) {
      if (m.phase === 'roll' && m.speed < 0.65) {
        this.stop();
        p.speed = 0;
        p.vel.set(0, 0, 0);
        p.onGround = true;
        return false;
      }
      hud.notify(t('bmx.tooFastDismount'), 'bad');
    }

    this.queuedJump ||= !input.uiOpen && input.pressed('Space');
    if (!input.uiOpen && input.pressed('KeyX')) this.queuedTrick = 'barspin';
    if (!input.uiOpen && input.pressed('KeyQ')) this.queuedTrick = 'tailwhip';
    if (!input.uiOpen && input.pressed('KeyZ')) this.queuedTrick = 'tabletop';
    const stepDt = Math.min(Math.max(0, dt), 3 * BMX_STEP);
    this.accumulator = Math.min(this.accumulator + stepDt, 3 * BMX_STEP);
    while (this.accumulator + 1e-10 >= BMX_STEP) {
      this.accumulator -= BMX_STEP;
      const trick = this.queuedTrick;
      m.step({
        pedal: !input.uiOpen && input.isDown('KeyW'),
        brake: !input.uiOpen && input.isDown('KeyS'),
        steer: input.uiOpen ? 0 : input.axis('KeyD', 'KeyA'), // kladné řízení zatáčí doleva
        jump: this.queuedJump,
        wheelie: !input.uiOpen && input.isDown('KeyR'),
        pump: !input.uiOpen && input.isDown('ShiftLeft'),
        trick,
      }, this.world);
      this.queuedJump = false;
      this.queuedTrick = null;
      if (m.lastTrick) this.awardTrick(m.lastTrick);
      if (m.lastLanding) this.awardLanding(m.lastLanding);
      if (m.crashed) {
        this.bail(m, dt);
        return true;
      }
    }

    this.pose(m, dt);
    return true;
  }

  /** Called once after SportSession finishes a lap, so another lap can be scored without dismounting. */
  nextLap(): boolean {
    const m = this.motion;
    if (!m || !anchor || !bmxSiteContains(m.x, m.z) || bmxClosure(this.conditions())) return false;
    const floor = this.world.ground(m.x, m.z, m.y + 0.2);
    return !floor.water && this.sport.start(bmxLapRoute(anchor[0], anchor[1], (x, z) => this.world.ground(x, z, floor.y).y));
  }

  private ensureModel(): void {
    if (!this.model) {
      this.model = createBmxModel();
      this.ctx.scene.add(this.model.root);
    }
  }

  private pose(m: BmxMotion, dt: number): void {
    const p = this.ctx.player;
    p.pos.set(m.x, m.y, m.z);
    p.heading = m.h;
    p.speed = m.speed;
    p.onGround = m.phase === 'roll';
    p.vel.set(Math.sin(m.h) * m.speed, m.phase === 'air' ? m.vy : 0, Math.cos(m.h) * m.speed);
    this.place(m, dt, m.wheelieAngle);
    this.model!.root.visible = true;
  }

  /** Obě kola na povrchu, jezdec na pedálech a gripech; `lift` = zvednutí předku kolem zadního kola. */
  private place(m: BmxMotion, dt: number, lift: number): void {
    const p = this.ctx.player, model = this.model!, air = m.phase === 'air', trick = m.trickAnimation;
    const sin = Math.sin(m.h), cos = Math.cos(m.h), at = (z: number) => this.world.ground(m.x + sin * z, m.z + cos * z, m.y + 0.3).y - m.y;
    let rear = 0, slope = 0;
    if (!air) {
      const a = at(REAR), b = at(FRONT);
      // za hranou desky nebo zdi se kolo neláme
      if (Math.abs(a) < 0.7 && Math.abs(b) < 0.7) { slope = Math.atan2(b - a, BMX_BASE); rear = a; }
    } else slope = Math.max(-0.35, Math.min(0.5, m.vy * 0.09)); // předek stoupá s kolem, před dopadem klesá
    this.slope = ease(this.slope, slope, air ? 7 : 22, dt);
    this.tuck = ease(this.tuck, air ? 1 : 0, air ? 9 : 14, dt);
    this.stand = ease(this.stand, air || lift > 0.04 ? 1 : T.MathUtils.smoothstep(m.speed, 0.7, 1.8), 6, dt);

    tilt.set(-(this.slope + lift), m.h, trick?.type === 'tabletop' ? Math.sin(trick.progress * Math.PI) * 0.42 : 0, 'YXZ');
    turn.setFromEuler(tilt);
    const root = p.avatar.root;
    root.quaternion.copy(turn);
    root.position.set(m.x, m.y, m.z);
    if (!air) root.position.addScaledVector(offset.set(sin, 0, cos), REAR).setY(m.y + rear).sub(offset.set(0, 0, REAR).applyQuaternion(turn));

    const spin = trick?.type === 'barspin' ? trick.progress : 0, whip = trick?.type === 'tailwhip' ? trick.progress : 0;
    p.avatar.setBmx({ crank: m.crank, steer: m.frontSteer, stand: this.stand, effort: m.effort, tuck: this.tuck, handsOff: letGo(spin), feetOff: letGo(whip) });
    p.avatar.animate(dt, m.speed, 'bmx');

    model.root.quaternion.copy(turn);
    model.root.position.copy(root.position).add(offset.set(0, 0, REAR).applyQuaternion(turn));
    model.frame.rotation.y = whip * Math.PI * 2;
    model.steer.rotation.y = m.frontSteer + spin * Math.PI * 2;
    model.crank.rotation.x = m.crank;
    model.pedals.forEach((pedal, side) => { pedal.rotation.x = bmxFootPitch(m.crank, side) - m.crank; });
    for (const wheel of model.wheels) wheel.rotation.x = m.wheelAngle;
  }

  private awardTrick(trick: BmxTrick): void {
    const points = BMX_TRICK_POINTS[trick];
    const key = trick === 'wheelie' ? 'bmx.trick.wheelie'
      : trick === 'barspin' ? 'bmx.trick.barspin'
        : trick === 'tailwhip' ? 'bmx.trick.tailwhip' : 'bmx.trick.tabletop';
    if (this.sport.active) this.sport.trick(`bmx_${trick}`, points);
    this.ctx.hud.notify(t('bmx.trick', { trick: t(key), points }), 'good', 2200);
  }

  private awardLanding(kind: 'clean' | 'dirty'): void {
    const before = this.sport.current?.state === 'active' ? this.sport.current.score : 0;
    const combo = this.sport.current?.state === 'active' ? this.sport.current.combo : null;
    this.sport.land(kind === 'clean');
    if (!combo) return;
    const after = this.sport.current?.state === 'active' ? this.sport.current.score : before;
    if (kind === 'clean') this.ctx.hud.notify(t('bmx.landing.clean', { points: Math.max(0, after - before) }), 'good');
    else this.ctx.hud.notify(t('bmx.landing.dirty'), 'bad');
  }

  private bail(m: BmxMotion, dt: number): void {
    const p = this.ctx.player;
    this.sport.cancel();
    this.model!.root.visible = false;
    p.pos.set(m.x, m.y, m.z);
    p.heading = m.h;
    p.vel.set(Math.sin(m.h) * m.speed, Math.min(0, m.vy), Math.cos(m.h) * m.speed);
    p.speed = m.speed;
    p.onGround = false;
    this.place(m, Math.max(BMX_STEP, dt), 0.18);
    p.bikeImpact(Math.max(0.8, m.speed));
    this.motion = null;
    this.accumulator = 0;
    this.queuedJump = false;
    this.queuedTrick = null;
    this.ctx.hud.notify(t('bmx.fall'), 'bad', 3500);
  }
}
