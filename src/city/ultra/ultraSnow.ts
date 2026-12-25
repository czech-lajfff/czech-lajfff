// Sníh v Ultra: polštáře na všem, na co prší shora (střechy stánků, lavičky, lampy, značky), a chomáče na jehličí.
// Pokrývka se počítá z hotové geometrie předmětu výškovou mřížkou, modely se nemění. Tloušťku řídí `uSnowTop` počasí.
import * as THREE from 'three';
import { applyLampLight } from '../../world/lampLight';
import { surfaceUniforms } from '../../world/surfaceWeather';
import { mulberry } from './ultraBuilder';
import type { LocalLights } from './ultraMaterials';

const smooth = THREE.MathUtils.smoothstep;
/** hladký šum 0–1 */
export function snowNoise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = (t: number) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k);
  const h = (a: number, b: number, c: number) => { const s = Math.sin((i + a) * 127.1 + (j + b) * 311.7 + (k + c) * 74.7) * 43758.5453; return s - Math.floor(s); };
  const m = (a: number, b: number, t: number) => a + (b - a) * t;
  return m(m(m(h(0, 0, 0), h(1, 0, 0), u), m(h(0, 1, 0), h(1, 1, 0), u), v), m(m(h(0, 0, 1), h(1, 0, 1), u), m(h(0, 1, 1), h(1, 1, 1), u), v), w);
}

export interface SnowOptions { /** rozteč mřížky (m) */ cell?: number; /** největší tloušťka (m) */ depth?: number; /** zaoblení okraje (m) */ round?: number; /** níž sníh neleží (m) */ floor?: number }

/** pohled shora: výška a sklon nejvyšší plochy v uzlech mřížky */
class TopView {
  readonly nx: number;
  readonly nz: number;
  readonly top: Float32Array;
  readonly up: Float32Array;
  constructor(g: THREE.BufferGeometry, readonly cell: number, readonly x0: number, readonly z0: number, x1: number, z1: number) {
    this.nx = Math.ceil((x1 - x0) / cell) + 1; this.nz = Math.ceil((z1 - z0) / cell) + 1;
    this.top = new Float32Array(this.nx * this.nz).fill(-1e3); this.up = new Float32Array(this.nx * this.nz);
    const p = g.getAttribute('position').array, idx = g.index!.array;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ax = p[a], az = p[a + 2], bx = p[b] - ax, bz = p[b + 2] - az, cx = p[c] - ax, cz = p[c + 2] - az, det = bx * cz - bz * cx;
      if (Math.abs(det) < 1e-9) continue;
      const by = p[b + 1] - p[a + 1], cy = p[c + 1] - p[a + 1], ny = Math.abs(det) / Math.hypot(by * cz - bz * cy, det, bx * cy - by * cx);
      const i0 = Math.max(0, Math.ceil((ax + Math.min(0, bx, cx) - x0) / cell)), i1 = Math.min(this.nx - 1, Math.floor((ax + Math.max(0, bx, cx) - x0) / cell));
      const k0 = Math.max(0, Math.ceil((az + Math.min(0, bz, cz) - z0) / cell)), k1 = Math.min(this.nz - 1, Math.floor((az + Math.max(0, bz, cz) - z0) / cell));
      for (let k = k0; k <= k1; k++) for (let n = i0; n <= i1; n++) {
        const px = x0 + n * cell - ax, pz = z0 + k * cell - az, u = (px * cz - pz * cx) / det, v = (bx * pz - bz * px) / det;
        if (u < -1e-4 || v < -1e-4 || u + v > 1.0002) continue;
        const y = p[a + 1] + u * by + v * cy, q = k * this.nx + n;
        if (y > this.top[q]) { this.top[q] = y; this.up[q] = ny; }
      }
    }
  }
  at(x: number, z: number): number {
    const i = Math.round((x - this.x0) / this.cell), k = Math.round((z - this.z0) / this.cell);
    return i < 0 || k < 0 || i >= this.nx || k >= this.nz ? -1e3 : this.top[k * this.nx + i];
  }
}

/** posune největší (`sign` 1) nebo nejmenší (−1) hodnotu z okolí 3 × 3 */
function spread(src: Float32Array, nx: number, nz: number, sign: 1 | -1): Float32Array {
  const out = src.slice();
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) for (let dk = -1; dk <= 1; dk++) for (let di = -1; di <= 1; di++) {
    const a = i + di, b = k + dk;
    if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
    const v = src[b * nx + a], q = k * nx + i;
    if (v * sign > out[q] * sign) out[q] = v;
  }
  return out;
}

/**
 * Sněhová pokrývka předmětu (`aDeep` = výška nad plochou) a do jeho geometrie atribut `aCover`: 1 = díl je pod střechou,
 * sníh na něj nepadá.
 */
export function snowCap(g: THREE.BufferGeometry, opts: SnowOptions = {}): THREE.BufferGeometry {
  const { cell = 0.04, depth = 0.1, round = 0.1, floor = 0.12 } = opts;
  if (!g.boundingBox) g.computeBoundingBox();
  const b = g.boundingBox!, view = new TopView(g, cell, b.min.x - cell * 1.5, b.min.z - cell * 1.5, b.max.x + cell * 1.5, b.max.z + cell * 1.5), { nx, nz, top } = view, n = nx * nz;
  // úzké spáry mezi prkny sníh překlene, stupně šindelů vyhladí
  const closed = spread(spread(top, nx, nz, 1), nx, nz, -1), base = closed.slice(), jump = cell * 1.5 + 0.035;
  const near = (q: number, r: number) => Math.abs(closed[q] - closed[r]) < jump;
  for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) {
    const q = k * nx + i; if (closed[q] < floor) continue;
    let s = closed[q] * 2, w = 2; for (const r of [q - 1, q + 1, q - nx, q + nx]) if (near(q, r)) { s += closed[r]; w++; }
    base[q] = s / w;
  }
  const dist = new Float32Array(n), steep = new Float32Array(n);
  for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) {
    const q = k * nx + i;
    if (base[q] < floor) continue;
    const gx = near(q, q + 1) && near(q, q - 1) ? (base[q + 1] - base[q - 1]) / (2 * cell) : 0, gz = near(q, q + nx) && near(q, q - nx) ? (base[q + nx] - base[q - nx]) / (2 * cell) : 0;
    steep[q] = smooth(1 / Math.hypot(gx, 1, gz), 0.5, 0.78);
    dist[q] = [q - 1, q + 1, q - nx, q + nx].every((r) => closed[r] > closed[q] - jump) && steep[q] > 0.05 ? 1e3 : 0;
  }
  // vzdálenost k okraji plochy
  const relax = (q: number, r: number, d: number) => { if (dist[r] + d < dist[q]) dist[q] = dist[r] + d; }, diag = cell * Math.SQRT2;
  for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) { const q = k * nx + i; relax(q, q - 1, cell); relax(q, q - nx, cell); relax(q, q - nx - 1, diag); relax(q, q - nx + 1, diag); }
  for (let k = nz - 2; k > 0; k--) for (let i = nx - 2; i > 0; i--) { const q = k * nx + i; relax(q, q + 1, cell); relax(q, q + nx, cell); relax(q, q + nx + 1, diag); relax(q, q + nx - 1, diag); }
  const id = new Int32Array(n).fill(-1), pos: number[] = [], deep: number[] = [], idx: number[] = [];
  const vertex = (q: number) => {
    if (id[q] >= 0) return id[q];
    const i = q % nx, k = (q - i) / nx, x = view.x0 + i * cell, z = view.z0 + k * cell, t = Math.min(1, dist[q] / round);
    const wave = 0.62 + 0.55 * snowNoise(x * 2.3 + 7, base[q], z * 2.3) + 0.2 * snowNoise(x * 9, 3, z * 9), h = t > 0 ? depth * steep[q] * wave * Math.sqrt(1 - (1 - t) ** 2) * Math.min(1, 0.45 + dist[q] / (round * 1.6)) : 0;
    // okraj se zanoří těsně pod hranu
    pos.push(x, base[q] + (t > 0 ? h + 0.004 : -0.012), z); deep.push(h);
    return id[q] = pos.length / 3 - 1;
  };
  for (let k = 0; k < nz - 1; k++) for (let i = 0; i < nx - 1; i++) {
    const q = k * nx + i, c = [q, q + 1, q + nx, q + nx + 1], ok = c.map((r) => base[r] > floor && steep[r] > 0.02);
    if (!c.some((r) => dist[r] > 0)) continue;
    const tri = (r: number, s: number, t: number) => { if (ok[r] && ok[s] && ok[t] && near(c[r], c[s]) && near(c[s], c[t]) && near(c[r], c[t]) && dist[c[r]] + dist[c[s]] + dist[c[t]] > 0) idx.push(vertex(c[r]), vertex(c[s]), vertex(c[t])); };
    tri(0, 2, 1); tri(1, 2, 3);
  }
  const p = g.getAttribute('position'), cover = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) cover[i] = smooth(view.at(p.getX(i), p.getZ(i)) - p.getY(i), 0.12, 0.3);
  g.setAttribute('aCover', new THREE.BufferAttribute(cover, 1));
  return snowGeometry(pos, deep, idx);
}

function snowGeometry(pos: number[], deep: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aDeep', new THREE.Float32BufferAttribute(deep, 1)); g.setIndex(idx);
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

/** chomáč sněhu na větvi nebo girlandě: střed na větvi, směr, poloviční délka, šířka a výška (m) */
export interface Clump { p: THREE.Vector3; d: THREE.Vector3; len: number; w: number; h: number }
export function snowClumps(clumps: readonly Clump[], seed = 3): THREE.BufferGeometry {
  const rnd = mulberry(seed), pos: number[] = [], deep: number[] = [], idx: number[] = [], U = 9, R = 3, side = new THREE.Vector3(), up = new THREE.Vector3(), along = new THREE.Vector3(), v = new THREE.Vector3();
  for (const c of clumps) {
    along.copy(c.d).normalize(); side.crossVectors(along, up.set(0, 1, 0)); if (side.lengthSq() < 0.01) side.set(1, 0, 0); side.normalize();
    const s = rnd() * 100, from = pos.length / 3, rim = (a: number) => 0.62 + 0.62 * snowNoise(Math.cos(a) * 1.5 + s, Math.sin(a) * 1.5, s);
    const put = (a: number, r: number) => {
      const k = rim(a) * r, h = c.h * Math.sqrt(Math.max(0, 1 - r * r)) * (0.65 + 0.7 * snowNoise(Math.cos(a) * r * 2 + s, 5, Math.sin(a) * r * 2 + s));
      v.copy(c.p).addScaledVector(along, Math.cos(a) * k * c.len).addScaledVector(side, Math.sin(a) * k * c.w);
      // okraje visí přes větev
      pos.push(v.x, v.y + h - 0.3 * c.w * r * r, v.z); deep.push(h);
    };
    put(0, 0);
    for (let q = 1; q <= R; q++) for (let j = 0; j < U; j++) put((j + (q % 2) * 0.5) / U * Math.PI * 2, Math.sin(q / R * Math.PI / 2));
    for (let j = 0; j < U; j++) {
      const j1 = (j + 1) % U; idx.push(from, from + 1 + j1, from + 1 + j);
      for (let q = 0; q < R - 1; q++) { const a = from + 1 + q * U, e = a + U; idx.push(a + j, a + j1, e + j, a + j1, e + j1, e + j); }
    }
  }
  return snowGeometry(pos, deep, idx);
}

/** podíl plné výšky podle pokrývky: už po první vánici je sníh znát */
export const SNOW_FULL = 'smoothstep(0.02, 0.62, uSnowTop)';
export const snowShown = (): boolean => surfaceUniforms.uSnowTop.value > 0.03;

export const SNOW_GRAIN = `
float snowGrain(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h = vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(h) * 43758.5453), b = fract(sin(h + 113.0) * 43758.5453);
  vec4 z = mix(a, b, f.z); vec2 y = mix(z.xy, z.zw, f.y); return mix(y.x, y.y, f.x);
}`;

/** lampy visí níž než sníh na střechách a větvích: jejich světlo z mapy, počítané bez směru, by ho přepálilo */
export function dimLamps(m: THREE.MeshStandardMaterial, factor: string): void {
  const compile = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => { compile.call(m, sh, renderer); sh.fragmentShader = sh.fragmentShader.replace('diffuseColor.rgb * vLampL;', `diffuseColor.rgb * vLampL * (${factor});`); };
}

/** sněhová hmota; `lights` = teplé světlo lampy a řetězu předmětu na sněhu u okraje */
export function snowMaterial(lights?: LocalLights): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#e9eef6', roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
    if (lights) Object.assign(sh.uniforms, { uEaveA: { value: new THREE.Vector4(...lights.eaveA, lights.eavePower) }, uEaveB: { value: lights.eaveB } });
    const head = `\nuniform float uSnowTop;\nvarying vec3 vFlake;${lights ? '\nvarying float vEave;' : ''}`;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>${head}\nattribute float aDeep;${lights ? '\nuniform vec4 uEaveA;\nuniform vec3 uEaveB;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed.y -= aDeep * (1.0 - ${SNOW_FULL});
  vFlake = position;${lights ? `
  { vec3 ab = uEaveB - uEaveA.xyz, near = uEaveA.xyz + ab * clamp(dot(position - uEaveA.xyz, ab) / dot(ab, ab), 0.0, 1.0); vEave = uEaveA.w / (dot(near - position, near - position) + 0.1); }` : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${head}${SNOW_GRAIN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float fineSnow = smoothstep(14.0, 2.5, length(vViewPosition));
  diffuseColor.rgb *= 0.93 + 0.07 * snowGrain(vFlake * 7.0) + 0.1 * (snowGrain(vFlake * 160.0) - 0.5) * fineSnow;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 q = vFlake * 38.0; float g0 = snowGrain(q);
    vec3 bump = vec3(snowGrain(q + vec3(0.5, 0.0, 0.0)) - g0, 0.0, snowGrain(q + vec3(0.0, 0.0, 0.5)) - g0);
    normal = normalize(normal - (viewMatrix * vec4(bump, 0.0)).xyz * 0.32 * fineSnow);
  }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  // sníh světlo rozptýlí i do stínu a jednotlivá zrna se zablesknou
  reflectedLight.indirectDiffuse *= 1.12;
  float flake = step(0.988, fract(sin(dot(floor(vFlake * 260.0), vec3(12.99, 78.23, 37.72))) * 43758.5453)) * smoothstep(5.0, 1.2, length(vViewPosition));
  reflectedLight.directDiffuse *= 1.0 + flake * 2.2;${lights ? `
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.6, 0.27) * vEave * 0.55;` : ''}`);
  };
  m.customProgramCacheKey = () => `ultra-snow${lights ? '-lit' : ''}`;
  applyLampLight(m, 'object');
  dimLamps(m, '0.4');
  return m;
}

/**
 * Poprašek na předmětu samém: nerovnoměrně na vodorovných a mírně skloněných plochách, pod střechou (`aCover`) a na
 * svítících dílech nic. Volat jako applySnow, před první kompilací; `normal` je jméno normály bez mapy.
 */
export function applyDusting(mat: THREE.MeshStandardMaterial, normal: string, glow: string): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uSnowTop = surfaceUniforms.uSnowTop;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aCover;\nvarying vec4 vDust;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vDust = vec4(position, 1.0 - aCover);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uSnowTop;\nvarying vec4 vDust;${SNOW_GRAIN}`)
      .replace('#include <lights_physical_fragment>', `if (uSnowTop > 0.0) {
    float patchy = snowGrain(vDust.xyz * 6.0) * 0.55 + snowGrain(vDust.xyz * 26.0) * 0.45, upward = dot(${normal}, viewMatrix[1].xyz);
    float dust = smoothstep(0.0, 0.3, ${SNOW_FULL} * 1.25 - patchy) * smoothstep(0.42, 0.8, upward + 0.25 * (patchy - 0.5)) * vDust.w * (1.0 - step(0.01, ${glow}));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.835, 0.89), dust);
    roughnessFactor = mix(roughnessFactor, 0.95, dust); metalnessFactor *= 1.0 - dust;
  }
  #include <lights_physical_fragment>`);
  };
  mat.customProgramCacheKey = () => `${key}|dust`;
}

/** skupina sněhu, která se bez sněhové pokrývky vůbec nekreslí */
export class SnowGroup extends THREE.LOD {
  readonly inner = new THREE.Group();
  constructor() { super(); this.name = 'ultra-snow'; this.add(this.inner); }
  override update(): void { this.inner.visible = snowShown(); }
}
