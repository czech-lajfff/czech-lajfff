import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { RoadRec } from '../data/types';
import { at } from '../attractions/common';
import type { Avatar } from '../player/Avatar';
import { BONE } from '../player/avatarPose';
import { inlineSkatesMaterial, inlineSkatesModel } from '../player/inlineSkatesModel';
import { inlineWeatherSafe, onTrojaInlineTrail, TROJA_INLINE_WAYS, type InlineWeather } from './inlineMotion';
import { t } from '../i18n';

const SITE = at(50.112634646349, 14.427333115591);
/** A point on OSM way 28486667, Vodácká, where the path meets the public access to the site. */
const ENTRANCE = { x: 528.3, z: -2795.1 };
const ROAD_RADIUS = 250;
const INTERACT_RADIUS = 3.2;
const OFF_PATH_GRACE = 0.45;

class InlineSkatesVisual {
  private readonly geometry = inlineSkatesModel();
  private readonly material = inlineSkatesMaterial();
  private readonly meshes = [
    new THREE.Mesh(this.geometry, this.material),
    new THREE.Mesh(this.geometry, this.material),
  ];
  private bones: readonly THREE.Bone[] = [];

  constructor() {
    this.meshes[0].name = 'inline-skate-left';
    this.meshes[1].name = 'inline-skate-right';
    for (const mesh of this.meshes) mesh.castShadow = false;
  }

  update(avatar: Pick<Avatar, 'bones'>, visible: boolean): void {
    const feet = [avatar.bones[BONE.L_FOOT], avatar.bones[BONE.R_FOOT]];
    if (this.bones[0] !== feet[0] || this.bones[1] !== feet[1]) {
      for (const mesh of this.meshes) mesh.removeFromParent();
      feet[0].add(this.meshes[0]);
      feet[1].add(this.meshes[1]);
      this.bones = feet;
    }
    for (const mesh of this.meshes) mesh.visible = visible;
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Inline skating on the mapped, publicly described shared path beside the Troja canoe course. */
export class InlineSkating {
  readonly start = ENTRANCE;
  private readonly visual = new InlineSkatesVisual();
  private roads: RoadRec[] = [];
  private roadsVersion = -1;
  private equipped = false;
  private offPath = 0;
  private active = false;

  constructor(private readonly ctx: GameCtx, private readonly weather: () => InlineWeather) {}

  get isActive(): boolean { return this.active; }
  get isEquipped(): boolean { return this.equipped; }

  /** Called once per game frame before the player controller. Returns whether the inline physics should run. */
  update(dt: number): boolean {
    const p = this.ctx.player;
    this.refreshRoads();
    const onTrail = this.onTrail(p.pos.x, p.pos.z);
    const ground = this.ctx.collision.groundAt(p.pos.x, p.pos.z, p.pos.y);
    const onGround = !ground.water && Math.abs(p.pos.y - ground.y) < 0.55;
    const safeWeather = inlineWeatherSafe(this.weather());
    const canTravel = this.ctx.outdoors && this.ctx.canTravel && !p.godMode;

    if (this.equipped && !canTravel) this.remove(t('inline.leftTrail'), false);
    else if (this.equipped && !safeWeather) this.remove(t('inline.weatherStop'), true);
    else if (this.equipped && (!onTrail || !onGround)) {
      this.offPath += Math.max(0, dt);
      if (this.offPath >= OFF_PATH_GRACE) this.remove(t('inline.leftTrail'), true);
    } else this.offPath = 0;

    this.active = this.equipped && canTravel && onTrail && onGround && safeWeather;
    this.visual.update(p.avatar, this.equipped);
    this.offer(canTravel, onTrail, safeWeather);
    return this.active;
  }

  /** Used by development tests and the local course prompt; paths unload with their world tiles. */
  onTrail(x: number, z: number): boolean {
    if (Math.hypot(x - SITE.x, z - SITE.z) > ROAD_RADIUS) return false;
    return onTrojaInlineTrail(x, z, this.roads);
  }

  dispose(): void { this.visual.dispose(); }

  private refreshRoads(): void {
    const world = this.ctx.world;
    if (this.roadsVersion === world.version) return;
    this.roadsVersion = world.version;
    this.roads = world.tilesNear(SITE.x, SITE.z, ROAD_RADIUS).flatMap((tile) =>
      tile.data.roads.filter((road) => TROJA_INLINE_WAYS.has(road.id)));
  }

  private offer(canTravel: boolean, onTrail: boolean, safeWeather: boolean): void {
    if (!canTravel || this.ctx.player.mode !== 'foot') return;
    const p = this.ctx.player.pos;
    const dist = Math.hypot(p.x - ENTRANCE.x, p.z - ENTRANCE.z);
    if ((!this.equipped && dist > INTERACT_RADIUS) || (this.equipped && !onTrail)) return;
    const label = this.equipped ? t('inline.remove') : safeWeather ? t('inline.mount') : t('inline.weatherClosed');
    this.ctx.offerInteraction({ key: 'KeyE', label, dist: this.equipped ? 0 : dist,
      action: () => this.toggle(safeWeather, onTrail, dist) });
  }

  private toggle(safeWeather: boolean, onTrail: boolean, dist: number): void {
    const p = this.ctx.player;
    if (this.equipped) {
      this.remove(t('inline.removed'), false);
      return;
    }
    if (!this.ctx.canTravel || p.godMode || dist > INTERACT_RADIUS || !onTrail) return;
    if (!safeWeather) { this.ctx.hud.notify(t('inline.weatherStop'), 'info'); return; }
    this.equipped = true;
    this.ctx.hud.notify(t(this.ctx.input.touchMode ? 'inline.help.touch' : 'inline.help'), 'info', 6500);
  }

  private remove(message: string, notify: boolean): void {
    const p = this.ctx.player;
    const wasEquipped = this.equipped;
    this.equipped = false;
    this.active = false;
    this.offPath = 0;
    if (wasEquipped) {
      p.inlineSkating = false;
      p.skating = false;
      p.vel.x = p.vel.z = 0;
      p.speed = 0;
      if (notify) this.ctx.hud.notify(message, 'info');
    }
  }
}
