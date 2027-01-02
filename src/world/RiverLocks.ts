import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameTime } from '../core/GameTime';
import { skipShadowOutside } from '../render/shadowOutside';
import type { Collision, Seg } from './Collision';
import { scheduledLock, type LockState } from './lockCycle';
import { midpoint, type LockSite } from './lockSites';
import type { LockWater } from './lockWater';
import { QUAY_FAR } from './quayCut';
import { weirWallGeometry } from './weirWallMesh';
import type { WeirWall } from './weirWalls';
import { applyLampLight } from './lampLight';
import { applySnow } from './surfaceWeather';
import { LOD_DIST, lodLevelHyst } from './viewLod';

type Gate = LockSite['upper'];
const WALL = new THREE.Color('#938d7e'), COPING = new THREE.Color('#b6ac98');
const STEEL = new THREE.Color('#445955'), RIB = new THREE.Color('#61706a');
// Nízké stěny a vrata nerozeznáme z druhého břehu přes několik bloků centra.
const LOCK_LOD = [LOD_DIST.bridges[0], 800] as const;
/** zdi propustí jsou z dálky jen tenká čára ve vodě */
const WEIR_VIEW = 600;
/** Kde se terén u zdí vynechává (wallCut), musí stát i zeď: v obrysu zdi není ani hladina. Rezerva pokryje dosah řezu od zdi (m). */
const WEIR_LEAST = QUAY_FAR + 30;
const HARDWARE = new THREE.Color('#595954');

function box(w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.Color, yaw = 0) {
  const geo = new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z);
  const rgb = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
  geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  geo.deleteAttribute('uv');
  return geo;
}

interface Leaf {
  x: number; z: number;
  angle: number; travel: number;
  geo: THREE.BufferGeometry;
  offset: number;
}
interface GatePart {
  site: number;
  type: 'upper' | 'middle' | 'lower';
  leaves: Leaf[];
  barrier: Seg;
  openness: number;
}
const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
applyLampLight(material, 'deck');
applySnow(material);

export class RiverLocks {
  readonly mesh: THREE.Mesh;
  /** zdi propustí v jezech; kámen nábřeží jim dá Embankments.adopt */
  readonly weirs: THREE.Mesh;
  private readonly weirBoxes: THREE.Box3[];
  /** počet vrcholů sítě po každé zdi */
  private readonly weirEnds: number[] = [];
  /** kreslené zdi [od, do) */
  private weirShown: [number, number] = [0, 0];
  cruise: LockState | null = null;
  private lod = 0;
  private lastDate?: Date;
  private lastSeconds = NaN;
  private readonly gates: GatePart[] = [];
  private readonly centers: THREE.Vector3[];
  private readonly coarse: number;

  constructor(readonly sites: readonly LockSite[], private readonly collision: Collision, private readonly water: LockWater, weirs: readonly WeirWall[] = []) {
    this.centers = sites.map((s) => {
      const [x0, z0, x1, z1] = s.box;
      return new THREE.Vector3((x0 + x1) / 2, s.high, (z0 + z1) / 2);
    });
    const main: THREE.BufferGeometry[] = [], detail: THREE.BufferGeometry[] = [];
    let vertex = 0;
    const add = (g: THREE.BufferGeometry) => { main.push(g); vertex += g.attributes.position.count; };
    sites.forEach((s, i) => {
      const base = s.low - 2.8;
      const [ux, uz] = midpoint(s.upper), [lx, lz] = midpoint(s.lower), tx = lx - ux, tz = lz - uz;
      const walls: Seg[] = [];
      // Vysoká lícní stěna, korunní římsa a jednoduché vázací prvky. Banku sledujeme po kratších úsecích.
      for (const k of [0, 1] as const) {
        const [ax, az] = s.upper[k], [bx, bz] = s.lower[k], dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        const nx = dz / len * (k ? -1 : 1), nz = -dx / len * (k ? -1 : 1);
        const yaw = Math.atan2(dx, dz), n = Math.ceil(len / 18), step = len / n;
        // Ke koruně zdi použijeme bod vně vodní buňky ze statického terénu.
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n, px = ax + dx * t, pz = az + dz * t;
          const ground = collision.terrain.heightAt(px + nx * 4, pz + nz * 4);
          const top = THREE.MathUtils.clamp(ground + 0.1, s.high + 1.05, s.high + 2.7);
          const x = px + nx * 0.48, z = pz + nz * 0.48;
          add(box(1.12, top - base, step + 0.02, x, (top + base) / 2, z, WALL, yaw));
          detail.push(box(1.26, 0.16, step + 0.015, x, top + 0.065, z, COPING, yaw));
          if (j % 2 === 0) {
            detail.push(box(0.26, 0.42, 0.26, x, top + 0.33, z, HARDWARE, yaw),
              box(0.44, 0.14, 0.27, x, top + 0.51, z, HARDWARE, yaw));
          }
          walls.push({ ax: px - dx / (2 * n), az: pz - dz / (2 * n),
            bx: px + dx / (2 * n), bz: pz + dz / (2 * n), base, top, id: -1 });
        }
      }
      collision.addSegs('lock-walls:' + s.kind, walls);

      const addGate = (g: Gate, type: GatePart['type']) => {
        const [a, b] = g, [cx, cz] = midpoint(g), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const gateTop = s.high + (type === 'lower' ? 0.97 : 0.72), bottom = base - 0.1, height = gateTop - bottom;
        const chevron = len * 0.15;
        const midX = cx - tx / Math.hypot(tx, tz) * chevron, midZ = cz - tz / Math.hypot(tx, tz) * chevron;
        const leaves = g.map(([x, z]) => {
          const angle = Math.atan2(midX - x, midZ - z);
          const open = Math.atan2(-tx, -tz);
          const travel = Math.atan2(Math.sin(open - angle), Math.cos(open - angle));
          const width = Math.hypot(midX - x, midZ - z);
          const parts = [box(0.38, height, width + 0.04, 0, (bottom + gateTop) / 2, width / 2, STEEL),
            box(0.61, 0.18, width + 0.08, 0, gateTop, width / 2, RIB)];
          for (const t of [0.2, 0.5, 0.8]) parts.push(box(0.49, height, 0.11, 0, (bottom + gateTop) / 2, t * width, RIB));
          const geo = mergeGeometries(parts), leaf = { x, z, angle, travel, geo, offset: vertex };
          for (const p of parts) p.dispose();
          add(geo);
          return leaf;
        });
        this.gates.push({ site: i, type, leaves, openness: -1,
          barrier: { ax: a[0], az: a[1], bx: b[0], bz: b[1], base, top: gateTop + 0.1, id: -1 } });
      };
      addGate(s.upper, 'upper');
      if (s.middle) addGate(s.middle, 'middle');
      addGate(s.lower, 'lower');
    });

    // Zdi jednoho jezu leží v síti za sebou, kreslí se jen úsek od první po poslední blízkou.
    weirs = [...weirs].sort((a, b) => a.p[1] - b.p[1]);
    this.weirs = new THREE.Mesh(weirWallGeometry(weirs, this.weirEnds), material);
    this.weirs.name = 'zdi-propusti';
    this.weirs.receiveShadow = this.weirs.castShadow = true;
    this.weirs.frustumCulled = this.weirs.visible = false; // jezy jsou po celém městě, rozhoduje vzdálenost
    this.weirBoxes = weirs.map((w) => new THREE.Box3().setFromPoints(w.top.map((y, i) => new THREE.Vector3(w.p[i * 2], y, w.p[i * 2 + 1]))));
    // Bez cullingu celé sítě by se do stínové mapy kreslila i kilometry od ní. Obálky ze skutečných vrcholů (i paty zdí).
    const wall = this.weirs.geometry.attributes.position as THREE.BufferAttribute, corner = new THREE.Vector3();
    skipShadowOutside(this.weirs, this.weirEnds.map((to, i) => {
      const box = new THREE.Box3();
      for (let v = i ? this.weirEnds[i - 1] : 0; v < to; v++) box.expandByPoint(corner.fromBufferAttribute(wall, v));
      return box.expandByScalar(0.1);
    }), () => this.weirShown);
    weirs.forEach((w, i) => {
      const n = w.top.length;
      collision.addSegs('weir-wall:' + i, w.top.map((top, k) => { const j = (k + 1) % n; return { ax: w.p[k * 2], az: w.p[k * 2 + 1], bx: w.p[j * 2], bz: w.p[j * 2 + 1], base: w.base, top, topB: w.top[j], id: -1 }; }));
    });

    this.coarse = main.reduce((v, g) => v + g.index!.count, 0);
    const geo = main.length ? mergeGeometries([...main, ...detail]) : new THREE.BufferGeometry();
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'river-locks';
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // společná dávka; 3D vzdálenost se vyhodnotí jednou pro všechny komory
    this.mesh.visible = false;
    for (const g of [...main, ...detail]) g.dispose(); // CPU atributy listů dál uchová Leaf.geo
    if (main.length) {
      (geo.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      (geo.attributes.normal as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    }
  }

  update(time: GameTime): void {
    if (!this.sites.length || (this.lastDate === time.date && this.lastSeconds === time.seconds)) return;
    this.lastDate = time.date;
    this.lastSeconds = time.seconds;
    const today = time.today;
    const states = this.sites.map((s) => scheduledLock(s.kind, today, time.seconds));
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const normal = this.mesh.geometry.attributes.normal as THREE.BufferAttribute;
    let dirty = false;
    this.sites.forEach((s, i) => {
      const state = states[i];
      if (s.kind === 'smichov') this.cruise = state.progress === null ? null : state;
      const height = s.low + (s.high - s.low) * state.level;
      this.water.setLevel(i, height);
    });
    this.water.flush();
    for (const [i, g] of this.gates.entries()) {
      const open = g.type === 'middle' ? 1 : states[g.site][g.type];
      if (g.openness === open) continue;
      if ((g.openness > 0.98) !== (open > 0.98) || g.openness < 0) {
        // Za pohybu je komora pro hráče uzavřena až do úplného otevření.
        this.collision.addSegs('lock-gate:' + i, open > 0.98 ? [] : [g.barrier]);
      }
      g.openness = open;
      dirty = true;
      for (const leaf of g.leaves) {
        const p = leaf.geo.attributes.position, n = leaf.geo.attributes.normal;
        const a = leaf.angle + leaf.travel * open, c = Math.cos(a), s = Math.sin(a);
        for (let j = 0; j < p.count; j++) {
          const x = p.getX(j), z = p.getZ(j), nx = n.getX(j), nz = n.getZ(j);
          pos.setXYZ(leaf.offset + j, leaf.x + x * c + z * s, p.getY(j), leaf.z - x * s + z * c);
          normal.setXYZ(leaf.offset + j, nx * c + nz * s, n.getY(j), -nx * s + nz * c);
        }
      }
    }
    if (dirty) { pos.needsUpdate = true; normal.needsUpdate = true; }
  }

  updateView(camera: THREE.Vector3, scale: number): void {
    let d = Infinity;
    for (const c of this.centers) d = Math.min(d, c.distanceTo(camera));
    this.lod = lodLevelHyst(d, LOCK_LOD, scale, this.lod);
    this.mesh.visible = this.lod < 2;
    this.mesh.geometry.setDrawRange(0, this.lod === 0 ? Infinity : this.coarse);
    let first = -1, last = -1;
    const reach = Math.max(WEIR_LEAST, WEIR_VIEW * scale);
    this.weirBoxes.forEach((b, i) => { if (b.distanceToPoint(camera) < reach) { if (first < 0) first = i; last = i; } });
    this.weirs.visible = first >= 0;
    if (first >= 0) {
      const from = first ? this.weirEnds[first - 1] : 0;
      this.weirs.geometry.setDrawRange(from, this.weirEnds[last] - from);
      this.weirShown = [first, last + 1];
    }
  }
}
