import * as THREE from 'three';
import type { GameCtx, Interaction } from '../core/ctx';
import type { Weather } from '../city/Weather';
import type { LoadedTile } from '../world/WorldStream';
import type { RoadRec } from '../data/types';
import { formatKc, pointInRing } from '../core/util';
import { applyLampLight } from '../world/lampLight';
import { printUniforms } from '../world/groundTread';
import type { SkiLane, Skier } from '../world/groundPrints';
import { t, type TKey } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { SKI_LIFT, SkiFigure } from './skiFigure';
import { SKI_STEP, SkiMotion, publicSkiPark, skiSnowReady, type SkiWorld } from './skiMotion';
import { SkiGround } from './skiSurface';
import { isTrodden, LANE_SIDE, LaneGuide, offsetLine, onTrodden, SHOULDER } from './skiLane';

// Sidewalk on OSM way 1497059523 beside the documented rental address (Čechova 122/6).
const RENTAL = { x: 17.68, z: -1433.5 };
const RENTAL_RADIUS = 2.8;
const RENTAL_PRICE = 270;
const RENTAL_SECONDS = 24 * 60 * 60;
const TRACE_POINTS = 240;
const TRACE_GAP = 0.32;
/** Upravená stopa kopíruje terén po těchto dílech a dál než GROOMED_DIST se nekreslí. */
const GROOMED_STEP = 2, GROOMED_DIST = 260;
const SKI_PATHS = new Set(['cycleway', 'footway', 'path', 'pedestrian', 'track']);
/** výška stopy nad povrchem */
const TRACK_GAP = 0.012;

/** jak rychle se boty zvednou na cestu a spustí z ní (m/s) */
const STEP_RATE = 0.4;

/** `cut` = předchozí kus vedl po holé cestě a stopa začíná znovu */
interface TrackPoint { x: number; y: number; z: number; yaw: number; cut?: boolean }

/** Two narrow compacted grooves offset from the center of the mapped path. */
function appendGrooves(out: number[], a: TrackPoint, b: TrackPoint): void {
  const halfWidth = 0.032, spacing = 0.11;
  // Každý konec má vlastní kolmici, aby na sebe díly v zatáčce navazovaly.
  const ax = Math.cos(a.yaw), az = -Math.sin(a.yaw), bx = Math.cos(b.yaw), bz = -Math.sin(b.yaw);
  for (const side of [-1, 1]) {
    const near = side * spacing - halfWidth, far = side * spacing + halfWidth;
    const a0 = [a.x + ax * near, a.y, a.z + az * near], a1 = [a.x + ax * far, a.y, a.z + az * far];
    const b0 = [b.x + bx * near, b.y, b.z + bz * near], b1 = [b.x + bx * far, b.y, b.z + bz * far];
    out.push(...a0, ...a1, ...b1, ...a0, ...b1, ...b0);
  }
}

/** Stopa je stín vtlačeného sněhu: osvětlený materiál, aby v noci nesvítila. */
function trackMaterial(color: string, opacity: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  applyLampLight(m, 'ground');
  // V Ultra je kolem kamery rýha vtlačená do sněhu (`groundPrints.ts`), pruh pokračuje až za jejím oknem; okraj jako `ugPrint`.
  const lamps = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    lamps.call(m, sh, r);
    sh.uniforms.uPrintAt = printUniforms.uPrintAt;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTrackP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTrackP = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTrackP; uniform vec4 uPrintAt;')
      .replace('#include <color_fragment>', `#include <color_fragment>
if (uPrintAt.w > 0.5) { vec2 q = (vTrackP - uPrintAt.xy) * uPrintAt.z + 0.5, e = min(q, 1.0 - q); diffuseColor.a *= 1.0 - smoothstep(0.0, 0.06, min(e.x, e.y)); }`);
  };
  m.customProgramCacheKey = () => `${key}|ski-track`;
  return m;
}

/** Normály vzhůru; stopa leží na sněhu a sklon terénu na osvětlení nestojí za výpočet. */
function upNormals(vertices: number): THREE.BufferAttribute {
  const n = new Float32Array(vertices * 3);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  return new THREE.BufferAttribute(n, 3);
}

function includesLadronka(name: string | undefined): boolean {
  return !!name && name.toLocaleLowerCase('cs-CZ').includes('ladronka');
}

function segmentDistanceSquared(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
  const u = length2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length2)) : 0;
  return (x - ax - dx * u) ** 2 + (z - az - dz * u) ** 2;
}

/** Snow-dependent classic skiing, seasonal rental and OSM-based park tracks. */
export class Skiing {
  private readonly figure: SkiFigure;
  private readonly ground: SkiGround;
  private readonly tracePoints: TrackPoint[] = [];
  private readonly traceGeometry = new THREE.BufferGeometry();
  private readonly tracePosition = new THREE.BufferAttribute(new Float32Array((TRACE_POINTS - 1) * 36), 3);
  private readonly traceMaterial = trackMaterial('#8fa3ae', 0.58);
  private readonly traceMesh = new THREE.Mesh(this.traceGeometry, this.traceMaterial);
  private readonly groomedMaterial = trackMaterial('#9aafb9', 0.47);
  private readonly groomed = new Map<string, THREE.Mesh>();
  private readonly laneTiles = new Map<string, SkiLane[]>();
  private laneList: readonly SkiLane[] | null = null;
  private readonly pathCache = new Map<string, RoadRec[]>();
  private readonly scene: THREE.Scene;
  private motionValue: SkiMotion | null = null;
  private motionWorld: SkiWorld | null = null;
  private parkName = '';
  private rentalUntil = 0;
  private rentalOverdue = false;
  private expiredNoted = false;
  private accumulator = 0;
  /** Výška, do které jízda naposledy postavila hráče; podle ní se pozná cizí přemístění. `motion.y` je plynulá výška terénu a od kreslené se liší i o 0,4 m. */
  private placedY = 0;
  /** o kolik boty stojí nad kresleným terénem: na cestu a z ní se zvedají plynule */
  private lift = 0;
  private readonly guide = new LaneGuide();
  private lastTrace: TrackPoint | null = null;
  private lastSnow = false;

  constructor(private readonly ctx: GameCtx, private readonly weather: Weather, private readonly skateboarding: () => boolean = () => false) {
    this.scene = ctx.scene;
    this.traceGeometry.setAttribute('position', this.tracePosition);
    this.traceGeometry.setAttribute('normal', upNormals(this.tracePosition.count));
    this.traceGeometry.setDrawRange(0, 0);
    this.traceMesh.name = 'ski-trail-player';
    this.traceMesh.frustumCulled = false;
    this.traceMesh.renderOrder = 2;
    this.traceMesh.visible = false;
    this.scene.add(this.traceMesh);
    this.ground = new SkiGround(ctx.scene, ctx.terrain, ctx.world);
    this.figure = new SkiFigure(ctx.scene, ctx.player.avatar);
    for (const tile of ctx.world.tiles.values()) this.addGroomedTile(tile);
    ctx.world.onTileLoaded.push(tile => this.addGroomedTile(tile));
    ctx.world.onTileUnloaded.push(tile => { this.removeGroomedTile(tile.key); this.pathCache.delete(tile.key); });
    // Pásy silnic mohou přijít až po dlaždici; stopa se pak položí znovu na jejich povrch.
    ctx.world.onTileRoads.push(tile => { this.removeGroomedTile(tile.key); this.addGroomedTile(tile); });
  }

  get motion(): SkiMotion | null { return this.motionValue; }
  /** lyžař pro otisky ve sněhu, bez lyží null */
  get skier(): Skier | null {
    const m = this.motionValue;
    return m && { x: m.x, z: m.z, yaw: m.yaw, poles: this.figure.tips };
  }
  /** díly upravené stopy; po každé změně dlaždic nové pole */
  get lanes(): readonly SkiLane[] | null { return this.laneList; }
  get rentalExpiry(): number | null { return this.rentalUntil || null; }
  get trailLength(): number { return this.tracePoints.length; }

  /** Restore only the rental obligation; active skiing is intentionally not saved. */
  load(until: number | undefined): void {
    this.rentalUntil = typeof until === 'number' && Number.isFinite(until) && until > 0 ? until : 0;
    this.rentalOverdue = this.rentalUntil > 0 && this.rentalUntil <= this.ctx.time.abs;
    this.expiredNoted = false;
  }

  serialize(): { until: number } | undefined {
    return this.rentalUntil > 0 ? { until: this.rentalUntil } : undefined;
  }

  private enoughSnow(): boolean {
    return this.weather.enabled && skiSnowReady(this.weather.snowDepthCm, this.weather.snowCover, this.ctx.settings.weather === 'real');
  }

  private canTravel(): boolean {
    const p = this.ctx.player;
    return this.ctx.canTravel && !p.godMode && !p.swimming && !p.skating && p.mode === 'foot' && !this.skateboarding();
  }

  private areaAt(x: number, z: number, expected?: string) {
    for (const tile of this.ctx.world.tilesNear(x, z, 2)) {
      for (const area of tile.data.areas) {
        const name = area.name ?? '';
        if (!publicSkiPark(name) || (expected && name !== expected) || !pointInRing(x, z, area.p)) continue;
        if (area.holes?.some(h => pointInRing(x, z, h))) continue;
        return { name, area };
      }
    }
    return null;
  }

  /** Real ski movement stays on mapped public paths inside the named park. */
  private pathAt(x: number, z: number, expected: string): boolean {
    if (!this.areaAt(x, z, expected)) return false;
    for (const tile of this.ctx.world.tilesNear(x, z, 4)) {
      for (const road of this.pathsOf(tile)) {
        const reach = road.w * 0.5 + SHOULDER, reach2 = reach * reach;
        for (let i = 2; i < road.p.length; i += 2) {
          if (segmentDistanceSquared(x, z, road.p[i - 2], road.p[i - 1], road.p[i], road.p[i + 1]) <= reach2) return true;
        }
      }
    }
    return false;
  }

  private *pathsNear(x: number, z: number): Generator<RoadRec> {
    for (const tile of this.ctx.world.tilesNear(x, z, 4)) yield* this.pathsOf(tile);
  }

  /** Vyšlapaná cesta je i v zimě místy holá: stopa ani drážky na ni nepatří. */
  private bareAt(x: number, z: number): boolean { return onTrodden(this.pathsNear(x, z), x, z); }

  private pathsOf(tile: LoadedTile): RoadRec[] {
    let roads = this.pathCache.get(tile.key);
    if (!roads) {
      roads = tile.data.roads.filter(road => SKI_PATHS.has(road.t) && !road.bridge && !road.tunnel);
      this.pathCache.set(tile.key, roads);
    }
    return roads;
  }

  /** Výška kresleného povrchu: cesta, jinak terén. */
  private readonly surfaceAt = (x: number, z: number): number => this.ground.surfaceAt(x, z);

  /** Stable probe used by the browser test and the mount action. */
  canStartAt(x: number, z: number): boolean {
    const found = this.areaAt(x, z);
    if (!found || !this.pathAt(x, z, found.name)) return false;
    const ground = this.ctx.collision.groundAt(x, z);
    return !ground.water && !ground.bridge && Math.abs(ground.y - this.ctx.terrain.heightAt(x, z)) < 0.4
      && !this.ctx.collision.resolve(x, z, 0.18, ground.y, 0.8).hit;
  }

  /** Runs before the ordinary player controller; true means skis own this frame. */
  update(dt: number): boolean {
    this.updateTrackVisibility();
    if (!this.enoughSnow()) {
      if (this.lastSnow) this.clearTrace();
      this.lastSnow = false;
    } else this.lastSnow = true;

    if (this.rentalUntil && !this.expiredNoted && this.ctx.time.abs >= this.rentalUntil) {
      this.rentalOverdue = true;
      this.expiredNoted = true;
      this.ctx.hud.notify(t('ski.expired'), 'info');
      if (this.motionValue) this.dismount();
    }

    const m = this.motionValue, p = this.ctx.player, input = this.ctx.input;
    if (!m) return false;
    if (!this.enoughSnow() || !this.canTravel() || this.rentalOverdue || Math.hypot(p.pos.x - m.x, p.pos.y - this.placedY, p.pos.z - m.z) > 0.3) {
      const noSnow = !this.enoughSnow();
      this.dismount();
      if (noSnow) this.ctx.hud.notify(t('ski.noSnow'), 'info');
      return false;
    }

    const turn = input.uiOpen ? 0 : input.axis('KeyD', 'KeyA'); // kladné řízení zatáčí doleva
    const axis = input.uiOpen ? 0 : input.axis('KeyS', 'KeyW');
    if (turn) this.guide.reset();
    const drive = { push: Math.max(0, axis), turn, plow: !input.uiOpen && (axis < -0.08 || input.isDown('KeyS')),
      doublePole: !input.uiOpen && input.isDown('ShiftLeft') };
    this.accumulator = Math.min(this.accumulator + Math.max(0, dt), SKI_STEP * 3);
    const before = m.distance;
    while (this.accumulator + 1e-10 >= SKI_STEP) {
      this.accumulator -= SKI_STEP;
      m.step(drive, this.motionWorld!, SKI_STEP);
    }
    // bota stojí na lyži a ta na povrchu cesty
    const ground = this.ctx.terrain.drawnHeightAt(m.x, m.z), step = Math.max(0, dt) * STEP_RATE;
    this.lift += Math.max(-step, Math.min(step, this.surfaceAt(m.x, m.z) - ground - this.lift));
    this.placedY = ground + this.lift + SKI_LIFT;
    p.pos.set(m.x, this.placedY, m.z);
    p.vel.set(Math.sin(m.yaw) * m.speed, 0, Math.cos(m.yaw) * m.speed);
    p.heading = m.yaw;
    p.speed = m.speed;
    p.onGround = true;
    this.figure.update(Math.max(0, dt), { x: m.x, y: this.placedY, z: m.z, yaw: m.yaw, speed: m.speed, distance: m.distance, technique: m.technique }, this.surfaceAt);
    if (m.distance - before > 0) this.recordTrail(m);
    return true;
  }

  /** Interaction candidate: rental/return/mount compete normally; dismount owns E while riding. */
  offer(): Interaction | undefined {
    if (this.motionValue) return { key: 'KeyE', dist: -1, label: t('ski.dismount'), action: () => this.dismount() };
    if (!this.canTravel()) return;
    const p = this.ctx.player;
    const d = Math.hypot(p.pos.x - RENTAL.x, p.pos.z - RENTAL.z);
    if (this.rentalUntil > 0 && d <= RENTAL_RADIUS) {
      this.ctx.offerInteraction({ key: 'KeyE', dist: d, label: t('ski.returnRental'), action: () => this.returnRental() });
      return;
    }
    if (this.rentalUntil > 0) {
      if (this.rentalOverdue || !this.enoughSnow() || !this.canStartAt(p.pos.x, p.pos.z)) return;
      const area = this.areaAt(p.pos.x, p.pos.z);
      if (!area || !this.safeAt(p.pos.x, p.pos.z, p.pos.y, area.name)) return;
      this.ctx.offerInteraction({ key: 'KeyE', dist: 0,
        label: t('ski.mount', { place: t(this.placeKey(area.name)) }), action: () => this.mount(area.name) });
      return;
    }
    if (d > RENTAL_RADIUS || !this.enoughSnow()) return;
    this.ctx.offerInteraction({ key: 'KeyE', dist: d, label: t('ski.rent', { price: formatKc(RENTAL_PRICE) }), action: () => this.rent() });
  }

  private placeKey(name: string): TKey {
    const s = name.toLocaleLowerCase('cs-CZ');
    return s.includes('ladronka') ? 'ski.place.ladronka' : s.includes('královská obora') ? 'ski.place.stromovka'
      : s.includes('letenské sady') ? 'ski.place.letna' : 'ski.place.park';
  }

  private rent(): void {
    const p = this.ctx.player;
    if (!this.canTravel() || !this.enoughSnow() || this.rentalUntil > 0 || Math.hypot(p.pos.x - RENTAL.x, p.pos.z - RENTAL.z) > RENTAL_RADIUS) return;
    if (!this.ctx.economy.spend(RENTAL_PRICE, t('ski.rentalLog'))) {
      this.ctx.hud.notify(t('attr.noMoney'), 'bad');
      return;
    }
    this.ctx.audio.coin();
    this.rentalUntil = this.ctx.time.abs + RENTAL_SECONDS;
    this.rentalOverdue = false;
    this.expiredNoted = false;
    this.ctx.hud.notify(t('ski.rented'), 'good');
  }

  private returnRental(): void {
    const p = this.ctx.player;
    if (!this.rentalUntil || Math.hypot(p.pos.x - RENTAL.x, p.pos.z - RENTAL.z) > RENTAL_RADIUS) return;
    this.rentalUntil = 0;
    this.rentalOverdue = false;
    this.expiredNoted = false;
    this.ctx.hud.notify(t('ski.returned'), 'good');
  }

  private mount(name: string): void {
    const p = this.ctx.player;
    if (!this.canTravel() || p.godMode || !this.enoughSnow() || !this.rentalUntil || this.rentalOverdue || !p.onGround) return;
    const found = this.areaAt(p.pos.x, p.pos.z, name);
    const ground = this.ctx.collision.groundAt(p.pos.x, p.pos.z, p.pos.y);
    if (!found || ground.water || ground.bridge || Math.abs(ground.y - p.pos.y) > 0.4 || !this.safeAt(p.pos.x, p.pos.z, ground.y, name)) {
      this.ctx.hud.notify(t('ski.clearStart'), 'info');
      return;
    }
    this.parkName = found.name;
    this.motionValue = new SkiMotion(p.pos.x, ground.y, p.pos.z, p.heading);
    const world: SkiWorld = {
      height: (x, z) => this.ctx.terrain.heightAt(x, z),
      inside: (x, z) => this.pathAt(x, z, this.parkName),
      blocked: (x, z, y) => {
        const g = this.ctx.collision.groundAt(x, z, y);
        return g.water || g.bridge || this.ctx.collision.resolve(x, z, 0.18, y, 0.8).hit;
      },
      lane: (x, z, yaw) => this.guide.steer(this.pathsNear(x, z), x, z, yaw, (px, pz) => world.inside(px, pz) && !world.blocked(px, pz, world.height(px, pz))),
    };
    this.motionWorld = world;
    p.setSkiing(true);
    this.guide.reset();
    this.lift = this.surfaceAt(p.pos.x, p.pos.z) - this.ctx.terrain.drawnHeightAt(p.pos.x, p.pos.z);
    this.accumulator = 0;
    this.tracePoints.length = 0;
    this.lastTrace = null;
    this.recordTrail(this.motionValue, true);
    p.pos.y = this.placedY = ground.y;
    p.vel.set(0, 0, 0);
    p.speed = 0;
    this.ctx.hud.notify(t('ski.help', helpKeys(this.ctx.input.bindings)), 'info', 7500);
  }

  private safeAt(x: number, z: number, y: number, expected: string): boolean {
    if (!this.pathAt(x, z, expected)) return false;
    const ground = this.ctx.collision.groundAt(x, z, y);
    return !ground.water && !ground.bridge && Math.abs(ground.y - this.ctx.terrain.heightAt(x, z)) < 0.45
      && !this.ctx.collision.resolve(x, z, 0.18, y, 0.8).hit;
  }

  private dismount(): void {
    this.motionValue = null;
    this.motionWorld = null;
    this.accumulator = 0;
    const p = this.ctx.player;
    p.setSkiing(false);
    p.vel.set(0, 0, 0);
    p.speed = 0;
    p.onGround = true;
    this.figure.hide();
    this.ctx.hud.notify(t('ski.stopped'), 'info');
  }

  private recordTrail(motion: SkiMotion, force = false): void {
    if (!force && this.lastTrace && Math.hypot(motion.x - this.lastTrace.x, motion.z - this.lastTrace.z) < TRACE_GAP) return;
    if (this.bareAt(motion.x, motion.z)) { this.lastTrace = null; return; }
    const point: TrackPoint = { x: motion.x, y: this.surfaceAt(motion.x, motion.z) + TRACK_GAP, z: motion.z, yaw: motion.yaw, cut: !this.lastTrace };
    this.tracePoints.push(point);
    if (this.tracePoints.length > TRACE_POINTS) this.tracePoints.shift();
    this.lastTrace = point;
    this.rebuildTrace();
  }

  private rebuildTrace(): void {
    const positions = this.tracePosition.array as Float32Array;
    let n = 0;
    for (let i = 1; i < this.tracePoints.length; i++) {
      const a = this.tracePoints[i - 1], b = this.tracePoints[i];
      if (b.cut) continue;
      const vertices: number[] = [];
      appendGrooves(vertices, a, b);
      positions.set(vertices, n);
      n += vertices.length;
    }
    this.tracePosition.needsUpdate = true;
    this.traceGeometry.setDrawRange(0, n / 3);
    this.traceGeometry.computeBoundingSphere();
    this.traceMesh.visible = this.enoughSnow() && n > 0;
  }

  private clearTrace(): void {
    this.tracePoints.length = 0;
    this.lastTrace = null;
    this.traceGeometry.setDrawRange(0, 0);
    this.traceMesh.visible = false;
  }

  private updateTrackVisibility(): void {
    const visible = this.enoughSnow();
    const eye = this.ctx.player.pos;
    for (const mesh of this.groomed.values()) {
      const s = mesh.geometry.boundingSphere!;
      mesh.visible = visible && this.ctx.outdoors && Math.hypot(s.center.x - eye.x, s.center.z - eye.z) < s.radius + GROOMED_DIST;
    }
    if (!visible) this.traceMesh.visible = false;
  }

  private addGroomedTile(tile: LoadedTile): void {
    if (this.groomed.has(tile.key)) return;
    const parks = tile.data.areas.filter(area => includesLadronka(area.name));
    if (!parks.length) return;
    const points: number[] = [], lanes: SkiLane[] = [];
    for (const road of tile.data.roads) {
      if (!SKI_PATHS.has(road.t) || road.bridge || road.tunnel || road.p.length < 4) continue;
      // upravená stopa vede po sněhu vedle cesty, kterou chodci prošlapou
      const line = isTrodden(road.t) ? offsetLine(road.p, -(road.w / 2 + LANE_SIDE)) : road.p;
      for (let i = 2; i < line.length; i += 2) {
        const ax = line[i - 2], az = line[i - 1], bx = line[i], bz = line[i + 1];
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        if (!parks.some(area => pointInRing(mx, mz, area.p) && !area.holes?.some(h => pointInRing(mx, mz, h)))) continue;
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 0.5) continue;
        const yaw = Math.atan2(dx, dz), n = Math.ceil(len / GROOMED_STEP), at = (k: number): TrackPoint => {
          const x = ax + dx * k / n, z = az + dz * k / n;
          return { x, y: this.surfaceAt(x, z) + TRACK_GAP, z, yaw };
        };
        for (let k = 0; k < n; k++) {
          const a = at(k), b = at(k + 1), x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
          if (!this.bareAt(x, z) && !this.ctx.collision.resolve(x, z, 0.2, this.ctx.terrain.heightAt(x, z), 0.8).hit) {
            appendGrooves(points, a, b);
            lanes.push({ x, z, yaw, len: len / n });
          }
        }
      }
    }
    if (!points.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute('normal', upNormals(points.length / 3));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.groomedMaterial);
    mesh.name = `ski-groomed-ladronka:${tile.key}`;
    mesh.renderOrder = 1;
    mesh.visible = false;
    this.scene.add(mesh);
    this.groomed.set(tile.key, mesh);
    this.laneTiles.set(tile.key, lanes);
    this.laneList = [...this.laneTiles.values()].flat();
  }

  private removeGroomedTile(key: string): void {
    const mesh = this.groomed.get(key);
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    this.groomed.delete(key);
    this.laneTiles.delete(key);
    this.laneList = this.laneTiles.size ? [...this.laneTiles.values()].flat() : null;
  }
}
