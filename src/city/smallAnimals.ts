import { applyLampLight } from '../world/lampLight';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameCtx } from '../core/ctx';
import { hash01, pointInRing } from '../core/util';
import { toLocal } from '../geo/proj';
import { ColorBatch } from '../world/colorBatch';
import { lodScale, lodLevel } from '../world/viewLod';
import { isCityWall, wallTop } from '../world/cityWalls';
import type { AreaRec, BuildingRec } from '../data/types';
import type { faunaCalendar } from './faunaCalendar';
import { DEFAULT_FAUNA_THREAT_RADII, nearestFaunaThreat, type FaunaPosition } from './faunaEscape';
import { isHiddenBuilding } from '../world/landmarkRules';
import { catLanding, catWindow } from './catWindow';
import { bboxOf, GridIndex } from './spatial';
import { hedgehogPoint, squirrelPerch, type TreePerch } from './faunaSiteLogic';
import type { TreeArrays } from '../world/workerProtocol';
import { findNutriaBankSites } from './nutriaSites';

type Kind = 'squirrel' | 'cat' | 'nutria' | 'hedgehog';
type Site = {
  kind: Kind;
  x: number;
  z: number;
  wall?: { height: number; dx: number; dz: number; reach: number };
  courtyard?: ArrayLike<number>;
  habitat?: { p: ArrayLike<number>; holes?: ArrayLike<number>[] };
  sill?: { y: number; nx: number; nz: number };
  trunk?: TreePerch;
};
const detail = [22, 55];
const SQUIRREL_RANGE = 40;
const SMALL_ANIMAL_THREAT_RADII = { ...DEFAULT_FAUNA_THREAT_RADII, vertical: 4, player: 4, dog: 4 };
const SQUIRREL_PARKS = [
  [50.0821, 14.3972], // Petřín
  [50.1057, 14.4174], // Stromovka
  [50.0805, 14.4407], // Riegrovy sady
].map(([lat, lon]) => toLocal(lat, lon));

/** Polosy v metrech, čenich k +Z. Siluetu odlišuje zejména ocas a posazení uší. */
function model(k: Kind, coarse: boolean) {
  const squirrel = k === 'squirrel',
    cat = k === 'cat';
  const fur = squirrel ? '#a9532d' : cat ? '#dea46d' : '#705541';
  const parts: THREE.BufferGeometry[] = [];
  function part(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    color = fur,
    tilt = 0,
    ear = false,
  ) {
    const g = ear
      ? new THREE.ConeGeometry(1, 2, 4)
      : new THREE.SphereGeometry(1, coarse ? 5 : 6, coarse || rx < 0.04 ? 3 : 4);
    g.deleteAttribute('uv');
    g.scale(rx, ry, rz);
    g.rotateX(tilt);
    g.translate(x, y, z);
    const c = new THREE.Color(color),
      attr = new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let i = 0; i < attr.count; i++) attr.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', attr);
    parts.push(g);
  }
  if (k === 'hedgehog') {
    part(0, 0.115, -0.015, 0.14, 0.105, 0.20, '#55463a');
    part(0, 0.128, 0.142, 0.082, 0.073, 0.105, '#b7a18a', -0.22);
    part(0, 0.112, 0.222, 0.026, 0.022, 0.035, '#332a25');
    for (const side of [-1, 1]) {
      part(side * 0.055, 0.177, 0.108, 0.018, 0.022, 0.014, '#2b211e');
      if (!coarse) {
        part(side * 0.112, 0.038, -0.105, 0.025, 0.034, 0.035, '#59473a');
        part(side * 0.09, 0.154, 0.116, 0.024, 0.027, 0.018, '#7b5641');
      }
    }
    // Krátké jehlice sledují hřbet; jejich zjednodušené kužely jsou vlastní geometrií, ne cizím assetem.
    for (let row = 0; row < 3; row++) for (let col = -2; col <= 2; col++) {
      if (row === 0 && Math.abs(col) === 2) continue;
      const x = col * 0.044, z = -0.105 + row * 0.066;
      const g = new THREE.ConeGeometry(1, 2, coarse ? 3 : 4);
      g.deleteAttribute('uv');
      g.scale(0.018, 0.055, 0.018);
      const dir = new THREE.Vector3(x * 0.8, 0.8, -0.28 + row * 0.12).normalize();
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
      g.translate(x, 0.205 + (1 - Math.abs(col) * 0.13) * 0.008, z);
      const c = new THREE.Color((row + col) % 2 ? '#7a6451' : '#c1a477');
      const attr = new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
      for (let i = 0; i < attr.count; i++) attr.setXYZ(i, c.r, c.g, c.b);
      g.setAttribute('color', attr);
      parts.push(g);
    }
    return mergeGeometries(parts)!;
  }
  if (squirrel) {
    // Pětiprstá silueta ve svislé poloze: břicho a uši od kůry, ocas nad hřbetem.
    part(0, 0.34, 0, 0.073, 0.15, 0.072, '#a9532d');
    part(0, 0.535, 0.042, 0.066, 0.066, 0.064, '#b76235');
    part(0, 0.34, 0.066, 0.045, 0.105, 0.016, '#c19874');
    part(0, 0.508, 0.101, 0.022, 0.017, 0.019, '#c19874');
    for (const side of [-1, 1]) {
      part(side * 0.042, 0.604, 0.035, 0.023, 0.038, 0.02, '#a9532d', 0, true);
      part(side * 0.027, 0.54, 0.099, 0.008, 0.009, 0.008, '#211917');
      part(side * 0.061, 0.39, 0.04, 0.023, 0.04, 0.032, '#a9532d');
      part(side * 0.062, 0.25, 0.076, 0.021, 0.035, 0.029, '#a9532d');
    }
    part(0, 0.22, 0.105, 0.068, 0.091, 0.063, '#9b4628', -0.22);
    part(0, 0.326, 0.167, 0.072, 0.11, 0.061, '#b76235', 0.18);
    part(0, 0.435, 0.139, 0.062, 0.082, 0.052, '#9b4628', 0.22);
    return mergeGeometries(parts)!;
  }
  if (cat) {
    // Protáhlý hřbet, světlá náprsenka a dvě spojené části ocasu; čitelné i z boku v šeru.
    part(0, 0.185, -0.02, 0.09, 0.09, 0.23);
    part(0, 0.21, 0.135, 0.077, 0.105, 0.083, '#f1dab9', -0.34);
    part(0, 0.31, 0.196, 0.078, 0.079, 0.077);
    part(0, 0.289, 0.252, 0.053, 0.036, 0.045, '#f1dab9');
    for (const side of [-1, 1]) {
      part(side * 0.045, 0.383, 0.175, 0.038, 0.056, 0.031, fur, -0.12, true);
      if (!coarse) {
        part(side * 0.061, 0.331, 0.233, 0.012, 0.012, 0.013, '#382c27');
        part(side * 0.049, 0.08, -0.146, 0.033, 0.082, 0.048, fur, 0.12);
        part(side * 0.044, 0.079, 0.13, 0.025, 0.08, 0.031, '#ead3ad');
      }
    }
    const tail = (y0: number, z0: number, y1: number, z1: number, r: number, col: string) => {
      part(
        0,
        (y0 + y1) / 2,
        (z0 + z1) / 2,
        r,
        r,
        Math.hypot(y1 - y0, z1 - z0) / 2 + r * 0.7,
        col,
        Math.atan2(y0 - y1, z1 - z0),
      );
    };
    tail(0.205, -0.18, 0.275, -0.346, 0.028, fur);
    tail(0.275, -0.346, 0.397, -0.418, 0.023, '#b87d51');
    return mergeGeometries(parts)!;
  }
  const h = squirrel ? 0.13 : 0.18,
    l = squirrel ? 0.14 : 0.34,
    w = squirrel ? 0.075 : 0.165;
  part(0, h, 0, w, h * 0.78, l);
  part(0, h * 1.52, l * 0.83, w * 0.83, w * 0.83, w);
  part(0, h * 1.39, l * 1.16, w * 0.6, w * 0.44, w * 0.68, squirrel ? '#c19874' : '#a48b72');
  for (const s of [-1, 1]) {
    part(s * w * 0.52, h * 1.55 + w * 0.76, l * 0.78, w * 0.32, w * 0.36, w * 0.28, fur, 0, k !== 'nutria');
    if (!coarse) {
      part(s * w * 0.64, h * 1.7, l * 1.07, 0.012, 0.014, 0.013, '#251e19');
      for (const end of [-1, 1]) part(s * w * 0.61, h * 0.4, end * l * 0.57, w * 0.28, h * 0.4, w * 0.42);
    }
  }
  if (squirrel) {
    part(0, 0.15, -0.15, 0.048, 0.12, 0.064, '#9b4628', -0.38);
    part(0, 0.27, -0.18, 0.065, 0.13, 0.082, '#b76235', 0.28);
  } else part(0, h * 0.46, -l * 1.52, 0.026, 0.025, l * 0.85, '#896e60', -0.12);
  return mergeGeometries(parts)!;
}

export class SmallAnimals {
  readonly batch: ColorBatch;
  private sites = new GridIndex<Site>(80);
  private active?: Site;
  private x = 0;
  private z = 0;
  private yaw = 0.8;
  private timer = { value: 0 };
  private gait = { value: 0 };
  private climb = 1.55;
  private tr = new THREE.Object3D();
  private models: Record<Kind, number[]>;
  private id: number;
  private sillId: number;
  private age = Infinity;
  private landing?: { x: number; z: number };

  constructor(private ctx: GameCtx) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.faunaTime = this.timer;
      sh.uniforms.gait = this.gait;
      sh.vertexShader =
        'uniform float faunaTime,gait;\n' +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        // Parapet má všechny místní vrcholy pod úrovní tlapek (y < 0).
        if (position.y >= 0.) {
        transformed.y+=.004*sin(faunaTime*3.)+gait*.03*abs(sin(faunaTime*12.));
        transformed.z+=gait*.04*sin(faunaTime*12.+sign(position.x)*1.57)*max(0.,1.-position.y*12.); }`,
        );
    };
    applyLampLight(mat, 'object');
    this.batch = new ColorBatch(mat, {
      name: 'Drobní savci',
      instances: 2,
      vertices: 4096,
      indices: 16384,
      castShadow: false,
      receiveShadow: false,
    });
    const pair = (k: Kind) => [false, true].map((coarse) => this.batch.addGeometry(model(k, coarse)));
    this.models = { squirrel: pair('squirrel'), cat: pair('cat'), nutria: pair('nutria'), hedgehog: pair('hedgehog') };
    this.id = this.batch.addInstance(this.models.cat[0]);
    const sill = new THREE.BoxGeometry(1.22, 0.09, 0.36).translate(0, -0.046, 0);
    this.sillId = this.batch.add(sill, undefined, new THREE.Color(0xb8a897));
    this.batch.setVisible(this.sillId, false);
    this.batch.mesh.visible = false;
    ctx.scene.add(this.batch.mesh);
    // Locate the water-to-land edge across each shoreline, not the embankment road elevation.
    for (const { x, z } of findNutriaBankSites((x, z) => ctx.terrain.isWater(x, z)))
      this.site('breh', 'nutria', x, z);
  }
  private site(
    key: string,
    kind: Kind,
    x: number,
    z: number,
    wall?: Site['wall'],
    courtyard?: Site['courtyard'],
    trunk?: TreePerch,
  ): Site {
    const site = { kind, x, z, wall, courtyard, trunk };
    this.sites.add(key, site, x, z);
    return site;
  }
  addChunk(key: string, buildings: BuildingRec[], areas: AreaRec[] = [], trees?: TreeArrays | null) {
    this.removeChunk(key);
    const [tx, tz] = key.split(',').map(Number);
    const tileSeed = Math.imul(tx | 0, 73856093) ^ Math.imul(tz | 0, 19349663) ^ 0x739c;
    for (const [x, z] of SQUIRREL_PARKS) {
      // Jedno pozorovací místo v každém z doložených parků, vždy u skutečného kmene dlaždice.
      if (Math.floor(x / 500) !== tx || Math.floor(z / 500) !== tz) continue;
      const perch = squirrelPerch(trees, areas, x, z);
      if (perch) this.site(key, 'squirrel', perch.x, perch.z, undefined, undefined, perch);
    }
    if (hash01(tileSeed) < 0.18) for (const area of areas) {
      const point = hedgehogPoint(area);
      if (!point || this.ctx.terrain.isWater(point.x, point.z)) continue;
      const y = this.ctx.terrain.heightAt(point.x, point.z);
      if (this.ctx.collision.inside(point.x, point.z, y + 0.12) || this.ctx.collision.resolve(point.x, point.z, 0.12, y).hit) continue;
      const site = this.site(key, 'hedgehog', point.x, point.z);
      site.habitat = { p: area.p, holes: area.holes };
      break;
    }
    let windowFound = false,
      courtyard = false,
      wall = false;
    for (const b of buildings) {
      if (courtyard && wall && windowFound) break;
      if (!windowFound) {
        const w = catWindow(b);
        if (w && !isHiddenBuilding(b)) {
          let base = Infinity;
          for (let i = 0; i < b.p.length; i += 2) base = Math.min(base, this.ctx.terrain.heightAt(b.p[i], b.p[i + 1]));
          const y = base + 1.2;
          if (y - this.ctx.terrain.heightAt(w.x, w.z) > 0.5) {
            this.sites.add(
              key,
              { kind: 'cat', x: w.x, z: w.z, courtyard: w.ring, sill: { y, nx: w.nx, nz: w.nz } },
              w.x,
              w.z,
            );
            windowFound = true;
          }
        }
      }
      if (!wall && isCityWall(b) && b.h <= 5 && b.p.length >= 4) {
        // Běh po nejdelší hraně koruny, nikoli do volného prostoru vedle zdi.
        let longest = 0,
          edge = 0;
        for (let i = 0; i < b.p.length; i += 2) {
          const j = (i + 2) % b.p.length,
            len = Math.hypot(b.p[j] - b.p[i], b.p[j + 1] - b.p[i + 1]);
          if (len > longest) {
            longest = len;
            edge = i;
          }
        }
        if (longest > 8) {
          const i = edge,
            j = (i + 2) % b.p.length,
            dx = (b.p[j] - b.p[i]) / longest,
            dz = (b.p[j + 1] - b.p[i + 1]) / longest;
          let x = (b.p[j] + b.p[i]) / 2,
            z = (b.p[j + 1] + b.p[i + 1]) / 2;
          const inward = pointInRing(x - dz * 0.18, z + dx * 0.18, b.p) ? 1 : -1;
          x -= dz * 0.18 * inward;
          z += dx * 0.18 * inward;
          this.site(key, 'cat', x, z, { height: b.h, dx, dz, reach: longest * 0.5 - 0.3 });
          wall = true;
        }
      }
      const hole = b.holes?.[0];
      if (courtyard || !hole || Math.abs(b.id) % 5 !== 0) continue;
      const [x0, z0, x1, z1] = bboxOf(hole),
        x = (x0 + x1) / 2,
        z = (z0 + z1) / 2;
      if (x1 - x0 > 6 && z1 - z0 > 6 && pointInRing(x, z, hole)) {
        this.site(key, 'cat', x, z, undefined, hole);
        courtyard = true;
      }
    }
  }
  removeChunk(key: string) {
    this.sites.removeChunk(key);
  }

  update(
    dt: number,
    a: ReturnType<typeof faunaCalendar>,
    inside: boolean,
    dogs: readonly FaunaPosition[] = [],
    cars: readonly FaunaPosition[] = [],
  ) {
    const { terrain, camera, player, settings } = this.ctx,
      c = camera.position;
    this.timer.value += dt;
    this.age += dt;
    if (inside) {
      this.batch.mesh.visible = false;
      this.age = Infinity;
      return;
    }
    const scale = lodScale(settings.drawDistance);
    if (this.age >= 0.2) {
      this.age = 0;
      let nearest: Site | undefined,
        best = detail[1] * scale;
      for (const s of this.sites.query(c.x, c.z, best)) {
        if (a[s.kind] < (s.sill ? 0.7 : s.kind === 'cat' ? 0.45 : 0.2)) continue;
        const range = s.kind === 'squirrel' ? SQUIRREL_RANGE : detail[1];
        const y = s.sill?.y ?? (s.trunk ? s.trunk.y + (s === this.active ? this.climb : 1.55) : terrain.heightAt(s.x, s.z) + (s.wall?.height ?? 0));
        const d = Math.hypot(s.x - c.x, y - c.y, s.z - c.z);
        if (d > range * Math.min(scale, 1)) continue;
        if (s.kind === 'cat' && d > 26 * Math.min(scale, 1)) continue;
        if (d <= best) {
          best = d;
          nearest = s;
        }
      }
      if (nearest !== this.active && nearest) {
        this.yaw = nearest.trunk?.yaw ?? (nearest.sill ? Math.atan2(nearest.sill.nz, -nearest.sill.nx) : 0.8);
        this.x = nearest.x + (nearest.trunk ? Math.sin(this.yaw) * 0.2 : 0);
        this.z = nearest.z + (nearest.trunk ? Math.cos(this.yaw) * 0.2 : 0);
        this.climb = 1.55;
      }
      if (nearest !== this.active) {
        this.landing = undefined;
        this.batch.setVisible(this.sillId, !!nearest?.sill);
        if (nearest?.sill) {
          this.tr.position.set(nearest.x, nearest.sill.y, nearest.z);
          this.tr.rotation.y = Math.atan2(nearest.sill.nx, nearest.sill.nz);
          this.tr.updateMatrix();
          this.batch.setMatrix(this.sillId, this.tr.matrix);
        }
      }
      this.active = nearest;
      this.batch.mesh.visible = !!nearest;
      if (nearest)
        this.batch.setGeometry(this.id, this.models[nearest.kind][Math.min(1, lodLevel(best, detail, scale))]);
    }
    const s = this.active;
    if (!s || !this.batch.mesh.visible) return;
    let animalY = s.trunk ? s.trunk.y + this.climb : terrain.heightAt(this.x, this.z) + (s.wall?.height ?? 0);
    if (s.sill) animalY = s.sill.y;
    const threat = nearestFaunaThreat(
        { x: this.x, y: animalY, z: this.z },
        player.pos,
        dogs,
        cars,
        SMALL_ANIMAL_THREAT_RADII,
      ),
      dx = this.x - (threat?.x ?? player.pos.x),
      dz = this.z - (threat?.z ?? player.pos.z);
    if (s.trunk) {
      const resting = 1.55,
        maximum = Math.max(resting, Math.min(3.5, s.trunk.height - 0.9)),
        target = threat ? maximum : resting,
        delta = target - this.climb;
      if (Math.abs(delta) > 0.015) this.climb += Math.sign(delta) * Math.min(Math.abs(delta), dt * (threat ? 1.8 : 0.65));
      animalY = s.trunk.y + this.climb;
      this.gait.value = Math.abs(delta) > 0.015 ? 1 : 0;
    }
    // Po útěku vyčkej, dokud hráč neopustí okolí stanoviště.
    const homeSafe = !threat && Math.hypot(s.x - player.pos.x, s.z - player.pos.z) > 6;
    let vx = threat ? dx : homeSafe ? s.x - this.x : 0,
      vz = threat ? dz : homeSafe ? s.z - this.z : 0;
    if (threat && !s.trunk && Math.abs(vx) + Math.abs(vz) < 0.001) vx = 1;
    if (s.sill && s.courtyard && threat && !this.landing && Math.hypot(this.x - s.x, this.z - s.z) < 0.1) {
      this.landing = catLanding(this.x, this.z, s.sill.nx, s.sill.nz, s.courtyard, threat.x, threat.z);
    }
    if (this.landing) {
      // Skok dokončí, i když se hráč během něj vzdálí.
      vx = this.landing.x - this.x;
      vz = this.landing.z - this.z;
      if (Math.hypot(vx, vz) < 0.02) this.landing = undefined;
    }
    if (s.wall && threat) {
      const along = vx * s.wall.dx + vz * s.wall.dz,
        sign = along < 0 ? -1 : 1;
      vx = s.wall.dx * sign;
      vz = s.wall.dz * sign;
    }
    const len = s.trunk ? 0 : Math.hypot(vx, vz),
      step = Math.min(threat || this.landing ? dt * 3 : dt * 0.65, threat && !this.landing ? Infinity : len);
    if (!s.trunk) this.gait.value = 0;
    if (len > 0.02 && step > 0) {
      const x = this.x + (step * vx) / len,
        z = this.z + (step * vz) / len;
      if (
        (!s.wall || Math.hypot(x - s.x, z - s.z) < s.wall.reach) &&
        (!s.courtyard || pointInRing(x, z, s.courtyard)) &&
        (!s.habitat || (pointInRing(x, z, s.habitat.p) && !s.habitat.holes?.some((hole) => pointInRing(x, z, hole)))) &&
        (!terrain.isWater(x, z) || s.kind === 'nutria') &&
        (s.kind !== 'hedgehog' || (!this.ctx.collision.inside(x, z, terrain.heightAt(x, z) + 0.12) && !this.ctx.collision.resolve(x, z, 0.12, terrain.heightAt(x, z)).hit))
      ) {
        this.x = x;
        this.z = z;
        this.yaw = Math.atan2(vx, vz);
        this.gait.value = 1;
      }
    }
    let y = s.trunk ? animalY : terrain.heightAt(this.x, this.z);
    if (s.sill) {
      const u = Math.min(1, Math.hypot(this.x - s.x, this.z - s.z));
      y += (s.sill.y - y) * (1 - u * u) + 0.18 * Math.sin(Math.PI * u);
    }
    if (s.wall) y = wallTop((x, z) => terrain.heightAt(x, z), this.x, this.z, s.wall.height);
    if (s.kind === 'nutria')
      y = terrain.isWater(this.x, this.z)
        ? terrain.waterLevelAt(this.x, this.z) - 0.13
        : Math.max(y, terrain.waterLevelNear(this.x, this.z) - 0.13);
    this.tr.position.set(this.x, y, this.z);
    this.tr.rotation.y = this.yaw;
    this.tr.updateMatrix();
    this.batch.setMatrix(this.id, this.tr.matrix);
  }
}
