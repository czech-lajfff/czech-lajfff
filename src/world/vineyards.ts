// Pražské vinice (#1123): řádky révy po spádnici na plochách OSM `landuse=vineyard` (Grébovka, sv. Kláry, Salabka,
// Svatováclavská a další). Každá dlaždice s vinicí má jednu síť, jeden draw call. Řádek je nízký hřbet z plátů listí;
// shader v něm podle ročního období nechá mezery, v zimě zůstanou jen kůly a holé réví.
import { applyLampLight } from './lampLight';
import { withNightVariant } from './nightVariant';
import { applySnow } from './surfaceWeather';
import * as THREE from 'three';
import { lerp, mulberry32, smoothstep } from '../core/util';
import { castlePath } from './castleStairs';
import type { GameCtx } from '../core/ctx';
import type { WarmupMaterial } from '../core/shaderWarmup';
import type { Coords } from '../data/types';
import type { LoadedTile } from './WorldStream';
import { doy, hex, dayOfYear } from './seasons';
import { KIND, type RoadGeo } from '../roads/roadGeometry';

/** rozteč řádků a krok jejich lomení po terénu (m) */
export const ROW_GAP = 2.2;
const STEP = 4;
const HEIGHT = 1.75;
/** kůl u každého druhého keře: rozteč (m) a polovina tloušťky (m) */
const STAKE_GAP = 2.2;
const STAKE_HALF = 0.022;
const ROW_HALF = 0.3;
const FORWARD = [0, 1, 2, 0, 2, 3], REVERSE = [0, 2, 1, 0, 3, 2];
/** dohled na vinici (m) */
const RANGE = 650;
const BUILD_BUDGET = 0.4;
/** Zprávy o sousedních pěších pásech často přijdou v několika po sobě jdoucích snímcích. */
const ROAD_SETTLE = 240;

export type Row = [ax: number, az: number, bx: number, bz: number];
type Bounds = [minX: number, minZ: number, maxX: number, maxZ: number];
type PathFace = [number, number, number, number, number, number, number, number, number];
type Interval = [from: number, to: number];
type Plot = { tile: LoadedTile; bounds: Bounds };
const PATH_KINDS: ReadonlySet<number> = new Set([KIND.sidewalk, KIND.footway, KIND.pedestrian, KIND.mosaic]);

/** Půdorysy skutečných pochozích pásů, včetně dlažby a stupňů mimo osu OSM. */
export function vineyardPathFaces(parts: readonly (RoadGeo | null)[], bounds: Bounds): PathFace[] {
  return finish(vineyardPathSteps(parts, bounds));
}

function finish<T>(job: Generator<void, T>): T {
  for (;;) {
    const next = job.next();
    if (next.done) return next.value;
  }
}

function* vineyardPathSteps(parts: readonly (RoadGeo | null)[], [minX, minZ, maxX, maxZ]: Bounds): Generator<void, PathFace[]> {
  const faces: PathFace[] = [];
  for (const part of parts) {
    if (!part) continue;
    const { position: p, index, road } = part;
    for (let i = 0; i < index.length; i += 3) {
      if (i % 96 === 0) yield;
      if (!PATH_KINDS.has(Math.floor(road[4 * index[i] + 3] / 256))) continue;
      const a = 3 * index[i], b = 3 * index[i + 1], c = 3 * index[i + 2];
      const ax = p[a], az = p[a + 2], bx = p[b], bz = p[b + 2], cx = p[c], cz = p[c + 2];
      if (Math.max(ax, bx, cx) < minX || Math.min(ax, bx, cx) > maxX || Math.max(az, bz, cz) < minZ || Math.min(az, bz, cz) > maxZ) continue;
      if (Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < 1e-5) continue;
      faces.push([ax, p[a + 1], az, bx, p[b + 1], bz, cx, p[c + 1], cz]);
    }
  }
  return faces;
}

/** Průnik trojúhelníků se šířkou řádku, promítnutý na jeho podélnou osu. */
function* rowIntervals([ax, az, bx, bz]: Row, len: number, height: (x: number, z: number) => number, faces: readonly PathFace[]): Generator<void, Interval[]> {
  const dx = (bx - ax) / len, dz = (bz - az) / len, half = ROW_HALF + 0.025;
  const cuts: Interval[] = [];
  const minX = Math.min(ax, bx) - half, maxX = Math.max(ax, bx) + half;
  const minZ = Math.min(az, bz) - half, maxZ = Math.max(az, bz) + half;
  let scanned = 0;
  for (const [px, py, pz, qx, qy, qz, rx, ry, rz] of faces) {
    if (++scanned % 32 === 0) yield;
    if (Math.max(px, qx, rx) < minX || Math.min(px, qx, rx) > maxX || Math.max(pz, qz, rz) < minZ || Math.min(pz, qz, rz) > maxZ) continue;
    const project = (x: number, z: number) => [(x - ax) * dx + (z - az) * dz, (z - az) * dx - (x - ax) * dz];
    const corners = [project(px, pz), project(qx, qz), project(rx, rz)];
    let lo = Infinity, hi = -Infinity;
    const extend = (u: number) => { lo = Math.min(lo, u); hi = Math.max(hi, u); };
    for (let i = 0; i < 3; i++) {
      const [u, v] = corners[i], [s, t] = corners[(i + 1) % 3];
      if (Math.abs(v) <= half) extend(u);
      for (const edge of [-half, half]) if ((v < edge) !== (t < edge)) extend(lerp(u, s, (edge - v) / (t - v)));
    }
    lo = Math.max(0, lo - 0.025);
    hi = Math.min(len, hi + 0.025);
    if (lo >= hi) continue;
    const y0 = height(ax + dx * lo, az + dz * lo), y1 = height(ax + dx * hi, az + dz * hi);
    // Odlišná úroveň (například lávka nad vinicí nebo cesta pod opěrnou zdí).
    if (Math.min(py, qy, ry) > Math.max(y0, y1) + HEIGHT + 0.15 || Math.max(py, qy, ry) < Math.min(y0, y1) - 0.25) continue;
    cuts.push([lo, hi]);
  }
  const kept: Interval[] = [];
  let end = 0;
  for (const [lo, hi] of cuts.sort((a, b) => a[0] - b[0])) {
    if (lo > end) kept.push([end, lo]);
    end = Math.max(end, hi);
  }
  if (end < len) kept.push([end, len]);
  return kept;
}

/**
 * Řádky uvnitř obrysu ve směru `angle` (0 = podél x). Osy leží na společné mřížce města, takže navazují i přes hranu
 * dlaždice. Kratší úseky než 1,5 m se vynechají a konce ustoupí od okraje.
 */
export function vineyardRows(ring: ArrayLike<number>, angle: number, gap = ROW_GAP): Row[] {
  return finish(vineyardRowSteps(ring, angle, gap));
}

function* vineyardRowSteps(ring: ArrayLike<number>, angle: number, gap = ROW_GAP): Generator<void, Row[]> {
  const c = Math.cos(angle), s = Math.sin(angle), n = ring.length / 2;
  const u: number[] = [], v: number[] = [];
  for (let i = 0; i < n; i++) { const x = ring[i * 2], z = ring[i * 2 + 1]; u.push(x * c + z * s); v.push(-x * s + z * c); }
  const out: Row[] = [];
  const last = Math.max(...v);
  for (let row = Math.ceil(Math.min(...v) / gap) * gap; row < last; row += gap) {
    yield;
    const cuts: number[] = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      if ((v[i] > row) !== (v[j] > row)) cuts.push(u[i] + (row - v[i]) / (v[j] - v[i]) * (u[j] - u[i]));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      let a = cuts[i] + 0.4, b = cuts[i + 1] - 0.4;
      // Svatováclavská vinice sahá až do schodů. Konce řádků ustoupí
      // za zeď včetně římsy (40 cm) a poloviční šířky listí (30 cm).
      const onStairs = (d: number) => castlePath.locate(d * c - row * s, d * s + row * c, .7);
      while (b - a >= 1.5 && onStairs(a)) a += .1;
      while (b - a >= 1.5 && onStairs(b)) b -= .1;
      if (b - a >= 1.5) out.push([a * c - row * s, a * s + row * c, b * c - row * s, b * s + row * c]);
    }
  }
  return out;
}

/** směr řádků: po spádnici, zaokrouhlený na 15°, aby se části vinice v sousedních dlaždicích shodly */
export function rowAngle(ring: ArrayLike<number>, height: (x: number, z: number) => number): number {
  let x = 0, z = 0;
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) { x += ring[i * 2] / n; z += ring[i * 2 + 1] / n; }
  const d = 12, gx = height(x + d, z) - height(x - d, z), gz = height(x, z + d) - height(x, z - d);
  const q = Math.PI / 12;
  return Math.round(Math.atan2(gz, gx) / q) * q;
}

/** Réva v roce: podíl listí, barva a zralost hroznů (nížiny kolem Prahy; dny kolísají o jeden až dva týdny). */
export function vineSeason(day: number): { leaf: number; color: [number, number, number]; grapes: number } {
  const leaf = smoothstep(doy(4, 20), doy(6, 5), day) * (1 - smoothstep(doy(10, 18), doy(11, 14), day));
  const green = smoothstep(doy(5, 20), doy(7, 1), day), turn = smoothstep(doy(9, 28), doy(10, 24), day);
  const mix = (a: string, b: string, t: number) => { const p = hex(a), q = hex(b); return [0, 1, 2].map(i => lerp(p[i], q[i], t)) as [number, number, number]; };
  const color = turn > 0 ? mix('#587a34', '#b98a2f', turn) : mix('#93ad4a', '#587a34', green);
  return { leaf, color, grapes: smoothstep(doy(8, 10), doy(9, 5), day) * (1 - smoothstep(doy(9, 25), doy(10, 12), day)) };
}

/**
 * Hřbety řádků: dva šikmé pláty listí, mezi nimi svislý plát s révím a u každého druhého keře kůl natočený ke kameře.
 * `vine` = [vzdálenost podél řádku, výška 0–1 (u svislého plátu 2–3), semínko řádku], u kůlu [strana ±1, 4–5, semínko kůlu].
 */
export function vineGeometry(rows: readonly Row[], height: (x: number, z: number) => number, paths: readonly PathFace[] = []): THREE.BufferGeometry {
  return finish(vineGeometrySteps(rows, height, paths));
}

function* vineGeometrySteps(rows: readonly Row[], height: (x: number, z: number) => number, paths: readonly PathFace[], shaded = true): Generator<void, THREE.BufferGeometry> {
  const capacity = rows.reduce((sum, [ax, az, bx, bz]) => {
    const length = Math.hypot(bx - ax, bz - az);
    return sum + 54 * Math.max(1, Math.round(length / STEP)) + 18 * Math.ceil(length / STAKE_GAP);
  }, 0);
  const pos = new Float32Array(capacity);
  const nor = shaded ? new Float32Array(capacity) : null, vine = shaded ? new Float32Array(capacity) : null;
  let offset = 0;
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, seed: number) => {
    pos[offset] = x; pos[offset + 1] = y; pos[offset + 2] = z;
    if (nor && vine) {
      nor[offset] = nx; nor[offset + 1] = ny; nor[offset + 2] = nz;
      vine[offset] = u; vine[offset + 1] = v; vine[offset + 2] = seed;
    }
    offset += 3;
  };
  const rnd = mulberry32(1893);
  for (const row of rows) {
    yield;
    const [ax, az, bx, bz] = row;
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / STEP)), seed = rnd();
    const dx = (bx - ax) / len, dz = (bz - az) / len, sx = -dz * ROW_HALF, sz = dx * ROW_HALF;
    const intervals = yield* rowIntervals(row, len, height, paths);
    // Každý zachovaný díl potřebuje alespoň jeden segment. Drobné zbytky se
    // vynechají jen tehdy, když by počet dílů překročil rozpočet původního řádku.
    const kept = intervals.length > n
      ? intervals.slice().sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, n)
      : intervals;
    let remaining = kept.reduce((sum, [a, b]) => sum + b - a, 0);
    let segments = Math.min(n, Math.max(kept.length, Math.round(remaining / STEP)));
    for (let k = 0; k < kept.length; k++) {
      const [a, b] = kept[k], length = b - a;
      const count = Math.max(1, Math.min(segments - (kept.length - k - 1), Math.round(segments * length / remaining)));
      segments -= count;
      remaining -= length;
      for (let i = 0; i < count; i++) {
        if (i % 4 === 0) yield;
        const u0 = a + length * i / count, u1 = a + length * (i + 1) / count;
        const x0 = ax + dx * u0, z0 = az + dz * u0, x1 = ax + dx * u1, z1 = az + dz * u1, y0 = height(x0, z0), y1 = height(x1, z1);
        for (const s of [-1, 0, 1]) {
          const base = s ? 0 : 2;
          const nx = s ? -dz * s * 0.8 : -dz * 0.95, ny = s ? 0.6 : 0.3, nz = s ? dx * s * 0.8 : dx * 0.95;
          for (const j of s > 0 ? FORWARD : REVERSE) {
            const end = j === 1 || j === 2, upper = j >= 2;
            const x = end ? x1 : x0, y = end ? y1 : y0, z = end ? z1 : z0;
            vertex(upper ? x : x + sx * s, upper ? y + HEIGHT : y - 0.05,
              upper ? z : z + sz * s, nx, ny, nz, end ? u1 : u0, base + Number(upper), seed);
          }
        }
      }
    }
    // Čtyři vrcholy v ose kůlu, do šířky je roztáhne vertex shader.
    for (let u = STAKE_GAP / 2; u < len; u += STAKE_GAP) {
      const id = rnd(), x = ax + dx * u, z = az + dz * u, y = height(x, z), top = HEIGHT * (0.7 + 0.06 * id);
      if (!kept.some(([a, b]) => u >= a && u <= b)) continue;
      for (const j of FORWARD) {
        const side = j === 1 || j === 2 ? 1 : -1;
        const upper = j >= 2;
        vertex(x, upper ? y + top : y - 0.05, z, 0, 1, 0, side, upper ? 5 : 4, id);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, offset), 3));
  if (nor && vine) {
    g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, offset), 3));
    g.setAttribute('vine', new THREE.BufferAttribute(vine.subarray(0, offset), 3));
  }
  g.boundingSphere = yield* vineSphere(pos.subarray(0, offset));
  return g;
}

/** Stejný obal jako BufferGeometry.computeBoundingSphere, po menších úsecích. */
function* vineSphere(position: Float32Array): Generator<void, THREE.Sphere> {
  const box = new THREE.Box3(), point = new THREE.Vector3();
  for (let i = 0; i < position.length; i += 3) {
    if (i % 768 === 0) yield;
    box.expandByPoint(point.fromArray(position, i));
  }
  const center = box.getCenter(new THREE.Vector3());
  let radiusSquared = 0;
  for (let i = 0; i < position.length; i += 3) {
    if (i % 768 === 0) yield;
    radiusSquared = Math.max(radiusSquared, center.distanceToSquared(point.fromArray(position, i)));
  }
  return new THREE.Sphere(center, Math.sqrt(radiusSquared));
}

export class Vineyards {
  readonly meshes = new Map<string, THREE.Mesh>();
  private readonly plots = new Map<string, Plot>();
  private readonly roadTiles = new Map<string, readonly (RoadGeo | null)[]>();
  private readonly dirty = new Map<string, number>();
  private building: { tile: LoadedTile; job: Generator<void, THREE.BufferGeometry | undefined> } | null = null;
  private readonly uniforms = { uVineLeaf: { value: 0 }, uVineColor: { value: new THREE.Color() }, uVineGrapes: { value: 0 } };
  private readonly material: THREE.MeshStandardMaterial;

  constructor(private readonly ctx: GameCtx) {
    this.material = vineMaterial(this.uniforms);
    // jen poprašek: na výhonech a drátěnce sníh nedrží jako na střeše
    applySnow(this.material, 0.45);
    applyLampLight(this.material, 'object');
    withNightVariant(this.material);
    ctx.world.onTileLoaded.push(t => this.addTile(t));
    ctx.world.onTileRoads.push((t, roads) => this.setRoads(t, roads));
    ctx.world.onTileUnloaded.push(t => {
      this.plots.delete(t.key);
      this.dirty.delete(t.key);
      if (this.building?.tile === t) this.building = null;
      this.removeTile(t.key);
      this.setRoads(t, null);
    });
    ctx.world.forEachTile(t => this.addTile(t));
    ctx.time.onDay.push(() => this.refresh());
    this.refresh();
  }

  /** Síť vzniká po startu, ale její program patří do přípravy scény. */
  warmupMaterial(): WarmupMaterial {
    return { material: this.material, kind: 'mesh', receiveShadow: true };
  }

  private refresh(): void {
    const s = vineSeason(dayOfYear(this.ctx.time.date));
    this.uniforms.uVineLeaf.value = s.leaf;
    this.uniforms.uVineColor.value.setRGB(...s.color);
    this.uniforms.uVineGrapes.value = s.grapes;
  }

  private addTile(t: LoadedTile): void {
    const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { k, p } of t.data.areas) {
      if (k !== 'vineyard') continue;
      for (let i = 0; i < p.length; i += 2) {
        bounds[0] = Math.min(bounds[0], p[i]);
        bounds[1] = Math.min(bounds[1], p[i + 1]);
        bounds[2] = Math.max(bounds[2], p[i]);
        bounds[3] = Math.max(bounds[3], p[i + 1]);
      }
    }
    if (bounds[0] < Infinity) {
      this.plots.set(t.key, { tile: t, bounds });
      this.dirty.set(t.key, performance.now() + ROAD_SETTLE);
    }
    if (t.render?.roads) this.setRoads(t, t.render.roads);
  }

  private setRoads(t: LoadedTile, roads: readonly (RoadGeo | null)[] | null): void {
    if (roads) {
      if (this.roadTiles.get(t.key) === roads) return;
      this.roadTiles.set(t.key, roads);
    } else if (!this.roadTiles.delete(t.key)) return;
    for (const [key, { tile }] of this.plots) {
      if (Math.abs(tile.tx - t.tx) <= 1 && Math.abs(tile.tz - t.tz) <= 1) this.dirty.set(key, performance.now() + ROAD_SETTLE);
    }
  }

  private *build(t: LoadedTile): Generator<void, THREE.BufferGeometry | undefined> {
    const height = (x: number, z: number) => this.ctx.terrain.heightAt(x, z);
    const rings: Coords[] = t.data.areas.filter(a => a.k === 'vineyard').map(a => a.p);
    const rows: Row[] = [];
    for (const ring of rings) {
      rows.push(...(yield* vineyardRowSteps(ring, rowAngle(ring, height))));
    }
    if (!rows.length) return;
    const bounds: Bounds = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [ax, az, bx, bz] of rows) {
      bounds[0] = Math.min(bounds[0], ax, bx);
      bounds[1] = Math.min(bounds[1], az, bz);
      bounds[2] = Math.max(bounds[2], ax, bx);
      bounds[3] = Math.max(bounds[3], az, bz);
    }
    bounds[0] -= ROW_HALF + 0.05; bounds[1] -= ROW_HALF + 0.05;
    bounds[2] += ROW_HALF + 0.05; bounds[3] += ROW_HALF + 0.05;
    const paths: PathFace[] = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const roads = this.roadTiles.get(`${t.tx + dx},${t.tz + dz}`);
      if (roads) paths.push(...(yield* vineyardPathSteps(roads, bounds)));
    }
    const geometry = yield* vineGeometrySteps(rows, height, paths);
    if (!geometry.getAttribute('position').count) { geometry.dispose(); return; }
    if (paths.length) {
      // Ořez nesmí změnit dosah ani podmínku zobrazení původní dávky.
      const original = yield* vineGeometrySteps(rows, height, [], false);
      geometry.boundingSphere = original.boundingSphere;
      original.dispose();
    }
    return geometry;
  }

  /** Malé kroky stavby nechávají v každém snímku čas i ostatním vrstvám. */
  private rebuild(t: LoadedTile): void {
    const build = this.building!;
    const start = performance.now();
    do {
      const result = build.job.next();
      if (result.done) {
        this.building = null;
        this.replace(t, result.value);
        return;
      }
    } while (performance.now() - start < BUILD_BUDGET);
  }

  private replace(t: LoadedTile, geometry?: THREE.BufferGeometry): void {
    this.removeTile(t.key);
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = `vineyard:${t.key}`;
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.meshes.set(t.key, mesh);
    this.ctx.scene.add(mesh);
  }

  private removeTile(key: string): void {
    const mesh = this.meshes.get(key);
    if (!mesh) return;
    this.ctx.scene.remove(mesh);
    mesh.geometry.dispose();
    this.meshes.delete(key);
  }

  /** `scale` = měřítko dohledu (viewLod.lodScale) */
  update(camera: THREE.Vector3, scale: number): void {
    // Pásy přicházejí i opožděně. Více zpráv o stejném záhonu sloučí jeden rebuild.
    const range = RANGE * Math.min(1, scale), now = performance.now();
    const distance = (key: string) => {
      const [x0, z0, x1, z1] = this.plots.get(key)!.bounds;
      const dx = Math.max(x0 - camera.x, 0, camera.x - x1), dz = Math.max(z0 - camera.z, 0, camera.z - z1);
      return dx * dx + dz * dz;
    };
    const current = this.building?.tile.key;
    let best = range * range, selected: string | undefined;
    if (current !== undefined && !this.dirty.has(current)) {
      const d = distance(current);
      if (d < best) {
        selected = current;
        // Pohyb přes hranici pořadí nesmí zahazovat tutéž práci každým snímkem.
        const switchWithin = Math.max(0, Math.sqrt(d) - 12);
        best = switchWithin * switchWithin;
      }
    }
    for (const [key, ready] of this.dirty) {
      if (ready > now) continue;
      const d = distance(key);
      if (d < best) { best = d; selected = key; }
    }
    if (current !== selected || (current !== undefined && this.dirty.has(current))) {
      if (current !== undefined && !this.dirty.has(current)) this.dirty.set(current, now);
      this.building = null;
      if (selected !== undefined) {
        this.dirty.delete(selected);
        const { tile } = this.plots.get(selected)!;
        this.building = { tile, job: this.build(tile) };
      }
    }
    if (this.building) this.rebuild(this.building.tile);
    for (const mesh of this.meshes.values()) {
      const s = mesh.geometry.boundingSphere!;
      mesh.visible = camera.distanceTo(s.center) - s.radius < range;
    }
  }
}

function vineMaterial(uniforms: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => 'vineyard';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 vine;\nvarying vec3 vVine;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vVine = vine;
if (vine.y > 3.5) {
  // Kůl je široký aspoň pixel a půl (při 720 řádcích) a úměrně tomu kůlů s dálkou ubývá: neblikají a vinice jen řídne.
  vec2 toEye = cameraPosition.xz - position.xz;
  float half1 = max(${STAKE_HALF}, length(cameraPosition - position) * 0.0021 / projectionMatrix[1][1]);
  if (vine.z > ${STAKE_HALF * 1.4} / half1) half1 = 0.0;
  transformed.xz += vec2(toEye.y, -toEye.x) / max(length(toEye), 0.01) * half1 * vine.x;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vVine;
uniform float uVineLeaf, uVineGrapes;
uniform vec3 uVineColor;
float vineHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vineNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vineHash(i), vineHash(i + vec2(1.0, 0.0)), f.x), mix(vineHash(i + vec2(0.0, 1.0)), vineHash(i + 1.0), f.x), f.y);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  bool stake = vVine.y > 3.5, upright = vVine.y > 1.5;
  float row = vVine.z * 91.0, u = vVine.x + row, h = upright ? vVine.y - 2.0 : vVine.y;
  float px = max(fwidth(vVine.x), 1e-4);
  // Kmínek a krátké výhony po řezu. Kůl má vlastní geometrii.
  float plant = floor((vVine.x - 0.12) / 1.1 + 0.5);
  float q = vVine.x - (plant * 1.1 + 0.12);
  float turn = vineHash(vec2(plant, row)) - 0.5;
  float trunk = abs(q - turn * h * 0.18);
  float arm = min(abs(q - (h - 0.29) * (0.8 + turn)), abs(q + (h - 0.29) * (1.0 - turn)));
  bool wood = stake || upright && px < 0.04 && (
    (h >= 0.015 && h < 0.43 && trunk < mix(0.024, 0.012, h / 0.43)) ||
    (h >= 0.28 && h < 0.53 + turn * 0.08 && arm < 0.012));
  // listí: nad pasem hustší, okraj roztřepený; v dálce splyne do plného hřbetu
  float leafy = mix(vineNoise(vec2(u * 7.0, h * 9.0 + row)) * 0.65 + vineNoise(vec2(u * 1.7, h * 2.5)) * 0.35, 0.42, smoothstep(0.05, 0.3, px));
  float band = smoothstep(0.12, 0.42, h) * (1.0 - smoothstep(0.8, 1.02, h) * 0.75);
  bool leaf = !upright && leafy < uVineLeaf * band * 0.92;
  if (!leaf && !wood) discard;
  if (leaf) {
    float tone = vineNoise(vec2(u * 11.0, h * 13.0));
    diffuseColor.rgb = uVineColor * (0.62 + 0.6 * tone) * (0.75 + 0.35 * h);
    vec2 cell = vec2(u / 0.34, h * 5.0);
    if (uVineGrapes > 0.02 && h > 0.26 && h < 0.52 && vineHash(floor(cell)) < uVineGrapes * 0.5 && length(fract(cell) - 0.5) < 0.3)
      diffuseColor.rgb = vineHash(vec2(row, 3.0)) < 0.5 ? vec3(0.055, 0.03, 0.09) : vec3(0.36, 0.36, 0.1);
  } else diffuseColor.rgb = stake ? vec3(0.135, 0.076, 0.039) * (0.78 + 0.44 * vVine.z) : vec3(0.082, 0.043, 0.022);
}`)
      // Dřevo dostane světlo jako zem kolem: proti slunci by tenké kůly byly černé.
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
if (vVine.y > 1.5) normal = normalize(viewMatrix[1].xyz);`);
  };
  return mat;
}
