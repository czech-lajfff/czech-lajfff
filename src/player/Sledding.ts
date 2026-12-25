import { Euler, Vector3, type Mesh } from 'three';
import type { GameCtx, Interaction } from '../core/ctx';
import type { Weather } from '../city/Weather';
import type { StreetLamps } from '../city/StreetLamps';
import { t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { KIND, TREE_KINDS } from '../world/treeKinds';
import { TREE_SHAPE } from '../world/treeShapes';
import { pointInRing } from '../core/util';
import { SLED_SITES, sledRoom, type SledSite } from './sledSites';
import { SLED_MIN_SNOW, SLED_RADIUS, SLED_STEP, SledMotion, sledGrip, type SledWorld } from './sledMotion';
import { makeSled, SLED_SEAT_Y, SLED_SEAT_Z } from './sledModel';

const START_RADIUS = 2.4;
const AREA_RADIUS = 120;
const RECOVER = 0.72;
type Trunk = { x: number; z: number; r2: number };

/** Podobně jako prkno dočasně nahrazuje pěší pohyb, ale nástup je běžná kontextová interakce E. */
export class Sledding {
  motion: SledMotion | null = null;
  private site: SledSite | null = null;
  private world: SledWorld | null = null;
  private mesh?: Mesh;
  private acc = 0;
  private recovery = 0;
  private readonly seat = new Vector3();
  private readonly tilt = new Euler(0, 0, 0, 'YXZ');

  constructor(private ctx: GameCtx, private weather: Weather, private lamps: StreetLamps, private isDark: () => boolean) {}

  private allowed(): boolean {
    const { player: p } = this.ctx;
    return this.ctx.outdoors && this.ctx.canTravel && !p.godMode && !p.swimming && !p.skating && this.weather.snowCover >= SLED_MIN_SNOW;
  }

  reset(): void {
    if (this.motion && this.ctx.player.mode === 'foot') this.ctx.player.vel.set(0, 0, 0);
    this.motion = this.site = this.world = null;
    this.acc = this.recovery = 0;
    if (this.mesh) this.mesh.visible = false;
  }

  private slopeWorld(site: SledSite): SledWorld {
    const { world, terrain, collision, settings } = this.ctx;
    const trees: Trunk[] = [];
    // Znovu jen při nástupu. Kolize odpovídají viditelným instancím, ne jen OSM stromům.
    for (const tile of world.tilesNear(site.x, site.z, AREA_RADIUS)) {
      const a = tile.render?.trees;
      if (!a) continue;
      const n = Math.min(a.count, a.fixed + Math.round((a.count - a.fixed) * settings.treeDensity));
      for (let i = 0; i < n; i++) {
        const k = a.infos[i * 3];
        if (k >= KIND.ker) continue; // kmeny, nikoli nízké keře a ploty s jinou geometrií
        const m = i * 16, x = a.matrices[m + 12], z = a.matrices[m + 14];
        if (Math.hypot(x - site.x, z - site.z) > AREA_RADIUS) continue;
        const r = Math.max(0.06, TREE_SHAPE[TREE_KINDS[k]].trunk * Math.hypot(a.matrices[m], a.matrices[m + 2]));
        trees.push({ x, z, r2: (r + SLED_RADIUS) ** 2 });
      }
    }
    return {
      height: (x, z) => terrain.heightAt(x, z),
      roomAhead: (x, z, dx, dz) => sledRoom(site.ring, x, z, dx, dz),
      inside: (x, z) => pointInRing(x, z, site.ring) && !terrain.isWater(x, z),
      obstacle: (x, y, z) => trees.some(b => (x - b.x) ** 2 + (z - b.z) ** 2 < b.r2)
        || this.lamps.poleAt(x, z, y, SLED_RADIUS)
        || collision.resolve(x, z, SLED_RADIUS, y, 1.25).hit,
    };
  }

  private mount(site: SledSite): void {
    const { player: p, hud } = this.ctx;
    if (!this.allowed() || !p.onGround) return;
    const w = this.slopeWorld(site);
    if (!w.inside(p.pos.x, p.pos.z) || Math.abs(p.pos.y - w.height(p.pos.x, p.pos.z)) > 0.3
      || w.obstacle(p.pos.x, p.pos.y, p.pos.z)) {
      hud.notify(t('sled.clearStart'));
      return;
    }
    this.site = site;
    this.world = w;
    this.motion = new SledMotion(p.pos.x, p.pos.z, site.yaw, w);
    p.pos.y = this.motion.y;
    p.vel.set(0, 0, 0);
    this.acc = this.recovery = 0;
    if (!this.mesh) { this.mesh = makeSled(); this.ctx.scene.add(this.mesh); }
    hud.notify(t(this.isDark() ? 'sled.dark' : 'sled.help', helpKeys(this.ctx.input.bindings)), 'info', 6500);
  }

  /** true = pohyb postavy tento snímek obstarávají sáně. */
  update(dt: number): boolean {
    const { player: p, input, hud } = this.ctx, m = this.motion;
    if (!this.site) return false;
    if (!this.allowed() || Math.hypot(p.pos.x - this.site.x, p.pos.z - this.site.z) > AREA_RADIUS
      || (m && Math.hypot(p.pos.x - m.x, p.pos.y - m.y, p.pos.z - m.z) > 0.15)) {
      if (m && this.weather.snowCover < SLED_MIN_SNOW) hud.notify(t('sled.noSnow'));
      this.reset();
      return false;
    }
    if (!m) return false;

    const before = m.phase;
    if (before === 'sliding') {
      const grip = sledGrip(this.weather);
      const steer = input.axis('KeyD', 'KeyA'); // kladné řízení zatáčí doleva
      const brake = input.value('KeyS');
      this.acc = Math.min(this.acc + dt, 3 * SLED_STEP);
      while (this.acc + 1e-10 >= SLED_STEP && m.phase === 'sliding') {
        this.acc -= SLED_STEP;
        m.step(steer, brake, grip, this.world!);
      }
    }
    if (before !== m.phase) {
      if (m.phase === 'fallen') {
        this.recovery = RECOVER;
        hud.notify(t('sled.fall'), 'bad');
      } else if (m.reason === 'edge') hud.notify(t('sled.edge'));
    }
    const fall = m.phase === 'fallen';
    if (fall) {
      this.recovery -= dt;
      if (this.recovery <= 0) { this.dismount(); return false; }
    }

    p.pos.set(m.x, m.y, m.z);
    p.vel.set(Math.sin(m.yaw) * m.speed, 0, Math.cos(m.yaw) * m.speed);
    p.heading = m.yaw;
    p.speed = m.speed;
    p.onGround = !fall;
    p.ride(dt);
    p.avatar.animate(dt, 0, fall ? 'air' : 'sled');
    p.sync();

    const mesh = this.mesh!;
    this.tilt.set(m.pitch, m.yaw, 0);
    mesh.position.copy(p.viewPos);
    mesh.rotation.copy(this.tilt);
    mesh.visible = true;
    if (fall) {
      const u = 1 - this.recovery / RECOVER;
      p.avatar.root.rotation.z = 1.33 * Math.sin(Math.PI * u);
      p.avatar.root.position.y += 0.12;
    } else {
      this.seat.set(0, SLED_SEAT_Y, SLED_SEAT_Z).applyEuler(this.tilt);
      p.avatar.root.position.add(this.seat);
      p.avatar.root.rotation.copy(this.tilt);
    }
    return true;
  }

  private dismount(): void {
    this.motion = this.world = null;
    const p = this.ctx.player;
    p.vel.set(0, 0, 0);
    p.onGround = true;
    this.ctx.hud.notify(t('sled.pull'));
  }

  /** Po pěším kroku: vizuální tažení za hráčem a kontext E i pro dotyk. */
  offer(skateboarding: boolean): Interaction | undefined {
    const { player: p } = this.ctx;
    if (skateboarding) { if (this.site) this.reset(); return; }
    if (this.motion) {
      if (this.motion.phase === 'stopped') return {
        key: 'KeyE', dist: -1, label: t('sled.stand'), action: () => this.dismount(),
      };
      return;
    }
    if (this.site && this.mesh) {
      const sin = Math.sin(p.heading), cos = Math.cos(p.heading);
      const x = p.pos.x + cos * 0.38 - sin * 1.22, z = p.pos.z - sin * 0.38 - cos * 1.22;
      const y = this.ctx.terrain.heightAt(x, z), ahead = this.ctx.terrain.heightAt(x + sin, z + cos);
      this.mesh.position.set(x, y, z);
      this.mesh.rotation.set(Math.atan(y - ahead), p.heading, 0, 'YXZ');
    }
    if (!this.allowed() || !p.onGround) return;
    for (const site of SLED_SITES) {
      const d = Math.hypot(p.pos.x - site.x, p.pos.z - site.z);
      if (d > START_RADIUS || !pointInRing(p.pos.x, p.pos.z, site.ring)
        || !this.ctx.world.isAreaLoaded(site.x, site.z, AREA_RADIUS)) continue;
      return {
        key: 'KeyE', dist: d,
        label: t(this.isDark() ? 'sled.mountDark' : 'sled.mount', { place: t(`sled.place.${site.id}`) }),
        action: () => this.mount(site),
      };
    }
  }
}
