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
import type { Coords } from '../data/types';
import type { LoadedTile } from './WorldStream';
import { doy, hex, dayOfYear } from './seasons';

/** rozteč řádků a krok jejich lomení po terénu (m) */
export const ROW_GAP = 2.2;
const STEP = 4;
const HEIGHT = 1.75;
/** kůl u každého druhého keře: rozteč (m) a polovina tloušťky (m) */
const STAKE_GAP = 2.2;
const STAKE_HALF = 0.022;
/** dohled na vinici (m) */
const RANGE = 650;

export type Row = [ax: number, az: number, bx: number, bz: number];

/**
 * Řádky uvnitř obrysu ve směru `angle` (0 = podél x). Osy leží na společné mřížce města, takže navazují i přes hranu
 * dlaždice. Kratší úseky než 1,5 m se vynechají a konce ustoupí od okraje.
 */
export function vineyardRows(ring: ArrayLike<number>, angle: number, gap = ROW_GAP): Row[] {
  const c = Math.cos(angle), s = Math.sin(angle), n = ring.length / 2;
  const u: number[] = [], v: number[] = [];
  for (let i = 0; i < n; i++) { const x = ring[i * 2], z = ring[i * 2 + 1]; u.push(x * c + z * s); v.push(-x * s + z * c); }
  const out: Row[] = [];
  const last = Math.max(...v);
  for (let row = Math.ceil(Math.min(...v) / gap) * gap; row < last; row += gap) {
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
export function vineGeometry(rows: readonly Row[], height: (x: number, z: number) => number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], vine: number[] = [];
  const rnd = mulberry32(1893);
  for (const [ax, az, bx, bz] of rows) {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / STEP)), seed = rnd();
    const dx = (bx - ax) / len, dz = (bz - az) / len, sx = -dz * 0.3, sz = dx * 0.3;
    for (let i = 0; i < n; i++) {
      const u0 = len * i / n, u1 = len * (i + 1) / n;
      const x0 = ax + dx * u0, z0 = az + dz * u0, x1 = ax + dx * u1, z1 = az + dz * u1, y0 = height(x0, z0), y1 = height(x1, z1);
      for (const s of [-1, 0, 1]) {
        const base = s ? 0 : 2;
        const quad = [[x0 + sx * s, y0 - 0.05, z0 + sz * s, u0, base], [x1 + sx * s, y1 - 0.05, z1 + sz * s, u1, base], [x1, y1 + HEIGHT, z1, u1, base + 1], [x0, y0 + HEIGHT, z0, u0, base + 1]];
        for (const j of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
          const q = quad[j];
          pos.push(q[0], q[1], q[2]);
          if (s) nor.push(-dz * s * 0.8, 0.6, dx * s * 0.8);
          else nor.push(-dz * 0.95, 0.3, dx * 0.95);
          vine.push(q[3], q[4], seed);
        }
      }
    }
    // Čtyři vrcholy v ose kůlu, do šířky je roztáhne vertex shader.
    for (let u = STAKE_GAP / 2; u < len; u += STAKE_GAP) {
      const id = rnd(), x = ax + dx * u, z = az + dz * u, y = height(x, z), top = HEIGHT * (0.7 + 0.06 * id);
      const quad = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
      for (const j of [0, 1, 2, 0, 2, 3]) {
        const [side, up] = quad[j];
        pos.push(x, up ? y + top : y - 0.05, z);
        nor.push(0, 1, 0);
        vine.push(side, 4 + up, id);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('vine', new THREE.Float32BufferAttribute(vine, 3));
  g.computeBoundingSphere();
  return g;
}

export class Vineyards {
  readonly meshes = new Map<string, THREE.Mesh>();
  private readonly uniforms = { uVineLeaf: { value: 0 }, uVineColor: { value: new THREE.Color() }, uVineGrapes: { value: 0 } };
  private readonly material: THREE.MeshStandardMaterial;

  constructor(private readonly ctx: GameCtx) {
    this.material = vineMaterial(this.uniforms);
    // jen poprašek: na výhonech a drátěnce sníh nedrží jako na střeše
    applySnow(this.material, 0.45);
    applyLampLight(this.material, 'object');
    withNightVariant(this.material);
    ctx.world.onTileLoaded.push(t => this.addTile(t));
    ctx.world.onTileUnloaded.push(t => this.removeTile(t.key));
    ctx.world.forEachTile(t => this.addTile(t));
    ctx.time.onDay.push(() => this.refresh());
    this.refresh();
  }

  private refresh(): void {
    const s = vineSeason(dayOfYear(this.ctx.time.date));
    this.uniforms.uVineLeaf.value = s.leaf;
    this.uniforms.uVineColor.value.setRGB(...s.color);
    this.uniforms.uVineGrapes.value = s.grapes;
  }

  private addTile(t: LoadedTile): void {
    if (this.meshes.has(t.key)) return;
    const height = (x: number, z: number) => this.ctx.terrain.heightAt(x, z);
    const rings: Coords[] = t.data.areas.filter(a => a.k === 'vineyard').map(a => a.p);
    const rows = rings.flatMap(ring => vineyardRows(ring, rowAngle(ring, height)));
    if (!rows.length) return;
    const mesh = new THREE.Mesh(vineGeometry(rows, height), this.material);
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
    for (const mesh of this.meshes.values()) {
      const s = mesh.geometry.boundingSphere!;
      mesh.visible = camera.distanceTo(s.center) - s.radius < RANGE * Math.min(1, scale);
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
  // Výhony révy jen zblízka, kůly mají vlastní geometrii.
  float shoot = abs(fract(u / 0.37 + vineHash(vec2(floor(u / 0.37), row)) * 0.4 + h * 0.3) - 0.5) * 0.37;
  float wood = step(shoot, 0.007) * step(0.3, h) * step(h, 0.62) * step(px, 0.012);
  if (!upright) wood = 0.0;
  if (stake) wood = 1.0;
  // listí: nad pasem hustší, okraj roztřepený; v dálce splyne do plného hřbetu
  float leafy = mix(vineNoise(vec2(u * 7.0, h * 9.0 + row)) * 0.65 + vineNoise(vec2(u * 1.7, h * 2.5)) * 0.35, 0.42, smoothstep(0.05, 0.3, px));
  float band = smoothstep(0.12, 0.42, h) * (1.0 - smoothstep(0.8, 1.02, h) * 0.75);
  bool leaf = !upright && leafy < uVineLeaf * band * 0.92;
  if (!leaf && wood < 0.5) discard;
  if (leaf) {
    float tone = vineNoise(vec2(u * 11.0, h * 13.0));
    diffuseColor.rgb = uVineColor * (0.62 + 0.6 * tone) * (0.75 + 0.35 * h);
    vec2 cell = vec2(u / 0.34, h * 5.0);
    if (uVineGrapes > 0.02 && h > 0.26 && h < 0.52 && vineHash(floor(cell)) < uVineGrapes * 0.5 && length(fract(cell) - 0.5) < 0.3)
      diffuseColor.rgb = vineHash(vec2(row, 3.0)) < 0.5 ? vec3(0.055, 0.03, 0.09) : vec3(0.36, 0.36, 0.1);
  } else diffuseColor.rgb = stake ? vec3(0.4, 0.35, 0.285) * (0.8 + 0.4 * vVine.z) : vec3(0.24, 0.19, 0.14);
}`)
      // Dřevo dostane světlo jako zem kolem: proti slunci by tenké kůly byly černé.
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
if (vVine.y > 1.5) normal = normalize(viewMatrix[1].xyz);`);
  };
  return mat;
}
