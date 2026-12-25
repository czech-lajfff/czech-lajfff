// Límec roláku: přeložený úplet kolem krku. Tvar i váhy kostí se berou z kůže téhož těla, takže se límec při otočení
// a sklonění hlavy pohybuje s krkem a kůže jím neprojde. Vejde se dovnitř límce bundy i pod šálu.
import * as THREE from 'three';
import type { AvatarDims } from '../../player/avatarPose';
import { nearShadowOnly } from '../../render/nearShadow';
import { shadowDepth } from '../../world/colorBatch';
import { bodyCaches } from './ultraBuild';
import type { UltraBodyData } from './ultraAssets';
import { Surface } from './ultraGuard';
import { collarMaterial } from './ultraMaterials';
import { Nearest } from './ultraNearest';
import { atOnce } from './ultraPace';

const TAU = Math.PI * 2, AROUND = 72, RAYS = 48;
/** nejvyšší místo límce vpředu a vzadu nad ohybem krku, výška přeložené části a spodní konec na bocích a vpředu pod výstřihem košile (m postavy vysoké 1,78 m) */
const FRONT = 0.056, BACK = 0.086, FOLD = 0.04, BASE = -0.028, CHEST = -0.09;
/** o kolik se krk pod bradou rozšíří, než je to už čelist */
const JAW = 0.011;
/** průřez od vnitřního okraje přes horní hranu dolů: [podíl výšky přeložené části pod horním okrajem, odstup od kůže (m)] */
const PROFILE: readonly (readonly [number, number])[] = [[0.34, 0.0015], [0.06, 0.0025], [-0.03, 0.0045], [0.0, 0.0082], [0.1, 0.0104], [0.45, 0.0118], [0.86, 0.0116], [0.99, 0.0105], [0.95, 0.009], [1.3, 0.0085]];
/** pokračování pod přehnutou částí až pod oděv */
const UNDER = 6;

/** poloměr krku podle azimutu a výšky: paprsky z osy krku na kůži */
function* neck(skin: Surface, y0: number, k: number): Generator<void, { z: number; r: (az: number, y: number) => number; top: (az: number) => number }> {
  const cast = (az: number, y: number, z: number) => skin.far(0, y, z, Math.sin(az), 0, Math.cos(az), 0.25);
  const ref = y0 + 0.035 * k, z0 = 0.02 * k, z = z0 + (cast(0, ref, z0) - cast(Math.PI, ref, z0)) / 2;
  const LEVELS = 46, low = y0 - 0.1 * k, step = 0.205 * k / (LEVELS - 1);
  const raw: number[][] = [];
  for (let l = 0; l < LEVELS; l++) { raw.push(Array.from({ length: RAYS }, (_, i) => cast(i / RAYS * TAU, low + l * step, z))); yield; }
  const at = (table: number[][], az: number, y: number) => {
    const f = ((az / TAU) % 1 + 1) % 1 * RAYS, l = THREE.MathUtils.clamp((y - low) / step, 0, LEVELS - 1.001), i = Math.floor(f), j = Math.floor(l), u = f - i, v = l - j, n = (i + 1) % RAYS;
    return (table[j][i % RAYS] * (1 - u) + table[j][n] * u) * (1 - v) + (table[j + 1][i % RAYS] * (1 - u) + table[j + 1][n] * u) * v;
  };
  // úplet je napnutý přes prohlubně: v okolí se bere nejširší místo a pak se vyhladí; na ramena už nejde
  const wide = raw.map((row) => row.map((_, i) => Math.min(0.088 * k, Math.max(row[(i + RAYS - 1) % RAYS], row[i], row[(i + 1) % RAYS]))));
  const soft = wide.map((row) => row.map((_, i) => { let s = 0; for (let j = -2; j <= 2; j++) s += row[(i + j + RAYS) % RAYS]; return s / 5; }));
  const smooth = soft.map((row, l) => row.map((v, i) => Math.max(raw[l][i] < 0.088 * k ? raw[l][i] : 0, v)));
  // horní okraj: pod čelistí
  const jaw = Array.from({ length: RAYS }, (_, i) => {
    let least = Infinity;
    for (let l = Math.round((y0 + 0.005 * k - low) / step); l < LEVELS; l++) { if (raw[l][i] > least + JAW * k) return low + (l - 1) * step - 0.008 * k; least = Math.min(least, raw[l][i]); }
    return Infinity;
  });
  const edge = jaw.map((v, i) => Math.min(v, y0 + k * THREE.MathUtils.lerp(BACK, FRONT, (1 + Math.cos(i / RAYS * TAU)) / 2)));
  // nejnižší místo v okolí a pak průměr: hladká křivka, která nikde čelist nepřekročí
  const around = (list: number[], f: (near: number[]) => number) => list.map((_, i) => f(Array.from({ length: 13 }, (_, j) => list[(i + j - 6 + RAYS) % RAYS])));
  const rim = around(around(around(edge, (v) => Math.min(...v)), (v) => v.reduce((s, x) => s + x, 0) / v.length), (v) => v.reduce((s, x) => s + x, 0) / v.length);
  return { z, r: (az, y) => at(smooth, az, y), top: (az) => at([rim, rim], az, low) };
}

/** z kůže nejbližších míst krku převezme váhy kostí */
export function* borrowWeights(g: THREE.BufferGeometry, skin: THREE.BufferGeometry, from: number, to: number): Generator<void> {
  const p = g.getAttribute('position'), sp = skin.getAttribute('position'), si = skin.getAttribute('skinIndex'), sw = skin.getAttribute('skinWeight'), near: number[] = [];
  for (let i = 0; i < sp.count; i++) if (sp.getY(i) > from && sp.getY(i) < to && Math.abs(sp.getX(i)) < 0.16) near.push(i);
  const index = new Uint16Array(p.count * 4), weight = new Float32Array(p.count * 4);
  const grid = new Nearest(sp, near);
  for (let i = 0; i < p.count; i++) {
    if (i % 64 === 0) yield;
    grid.find(p.getX(i), p.getY(i), p.getZ(i), 6);
    const best = Array.from({ length: grid.count }, (_, j): [number, number] => [grid.square[j], grid.index[j]]);
    const sum = new Map<number, number>();
    for (const [d, j] of best) for (let c = 0; c < 4; c++) { const w = sw.getComponent(j, c) / (d + 1e-5); if (w > 0) sum.set(si.getComponent(j, c), (sum.get(si.getComponent(j, c)) ?? 0) + w); }
    const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4), all = top.reduce((s, [, w]) => s + w, 0);
    top.forEach(([bone, w], c) => { index[i * 4 + c] = bone; weight[i * 4 + c] = w / all; });
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
}

/** síť límce v klidové póze těla (metry), obvod v `uv.x` 0–1 a výška v `uv.y` v metrech */
export const collarGeometry = (body: UltraBodyData, dims: AvatarDims): THREE.BufferGeometry => atOnce(geometrySteps(body, dims));
function* geometrySteps(body: UltraBodyData, dims: AvatarDims): Generator<void, THREE.BufferGeometry> {
  const skin = body.parts.get('skin')!, k = dims.height / 1.78, y0 = dims.neckY, surface = new Surface().add(skin, 0);
  yield;
  const { z, r, top } = yield* neck(surface, y0, k);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], rows = PROFILE.length + UNDER;
  for (let q = 0; q <= AROUND; q++) {
    const az = q / AROUND * TAU, rim = top(az), base = y0 + k * THREE.MathUtils.lerp(BASE, CHEST, THREE.MathUtils.smoothstep(Math.cos(az), 0.35, 0.85));
    for (let i = 0; i < rows; i++) {
      const last = PROFILE[PROFILE.length - 1], u = Math.max(0, i - PROFILE.length + 1) / UNDER, [down, out] = PROFILE[Math.min(i, PROFILE.length - 1)];
      const start = rim - down * FOLD * k, y = i < PROFILE.length ? start : THREE.MathUtils.lerp(rim - last[0] * FOLD * k, base, u);
      // přeložená část je rovná trubka: nesleduje rozšíření krku k ramenům, jen se k němu přiblíží
      const wide = r(az, y) + out * (0.75 + 0.25 * k);
      pos.push(Math.sin(az) * wide, y, z + Math.cos(az) * wide);
      uv.push(q / AROUND, y);
      if (q && i) { const a = (q - 1) * rows + i - 1; idx.push(a, a + 1, a + rows, a + rows, a + 1, a + rows + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // spoj vpředu uprostřed: krajní sloupce mají společnou normálu
  const n = g.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < rows; i++) { a.fromBufferAttribute(n, i).add(b.fromBufferAttribute(n, AROUND * rows + i)).normalize(); n.setXYZ(i, a.x, a.y, a.z); n.setXYZ(AROUND * rows + i, a.x, a.y, a.z); }
  yield* borrowWeights(g, skin.geometry, y0 - 0.14 * k, y0 + 0.13 * k);
  return g;
}

const cache = new Map<string, THREE.BufferGeometry>();
bodyCaches.push(cache);
/** sdílená síť límce pro tělo `id` */
export const collarOf = (id: string, body: UltraBodyData, dims: AvatarDims): THREE.BufferGeometry => atOnce(collarSteps(id, body, dims));
export function* collarSteps(id: string, body: UltraBodyData, dims: AvatarDims): Generator<void, THREE.BufferGeometry> {
  let g = cache.get(id);
  if (g) return g;
  g = yield* geometrySteps(body, dims);
  const other = cache.get(id); // mezitím ho mohl dopočítat někdo jiný
  if (other) return other;
  g.userData.shared = true; cache.set(id, g);
  return g;
}
/**
 * Límec roláku pro tělo `id` v barvě svetru. Síť je na kostře postavy: volající na materiál použije `fadeMaterial`,
 * zavolá `mesh.bind(skeleton, new Matrix4())` a vloží ji vedle ostatních dílů oděvu. Geometrie je sdílená, uvolní se jen materiál.
 */
export function collarMesh(id: string, body: UltraBodyData, dims: AvatarDims, color: THREE.ColorRepresentation): THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const mesh = new THREE.SkinnedMesh(collarOf(id, body, dims), collarMaterial(color));
  mesh.name = 'ultra-wear-rollneck';
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, dims.height * 0.35, 0), dims.height * 0.95);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.customDepthMaterial = shadowDepth.skinned;
  nearShadowOnly(mesh);
  return mesh;
}
