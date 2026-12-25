// Záhony Ultra: květiny vysazené v pruzích od okraje do středu záhonu z OSM (nízký lem, střední pás, vyšší střed).
// Dvě instancované rostliny (podrobná zblízka, jednoduchá dál) = dva draw cally; mimo sezónu (seasons.ts, `beds`) zůstává holá země jako jinde.
import * as THREE from 'three';
import type { AreaRec } from '../../../data/types';
import { mulberry32 } from '../../../core/util';
import { applyLampLight } from '../../lampLight';
import { withNightVariant } from '../../nightVariant';
import { surfaceUniforms } from '../../surfaceWeather';
import { BED_REACH, bedScheme, plantBed, type Scheme } from './bedPlan';

/** dosah podrobné rostliny (m) */
const NEAR = 16;
/** nejvíc rostlin zblízka a dál; nejhustší místo má do 60 m asi 8 600 rostlin */
const CAP = [2500, 9000] as const;
/** širší stínová mapa (m) má bod velký jako celá rostlina, tam se záhony nekreslí (UltraShadows.FAR_HALF) */
const SHADOW_WIDTH = 300;

/** trs vysoký 1 a široký asi 0,9: listy od země a květy na stopkách; aBloom = 1 na okvětí, 0,5 ve středu květu */
export function plantGeometry(far = false): THREE.BufferGeometry {
  // z dálky míň, ale větších listů a květů, aby záhon zůstal stejně plný
  const LEAVES = far ? 5 : 13, BLOOMS = far ? 4 : 7, wide = far ? 1.75 : 1, big = far ? 1.25 : 1;
  const rnd = mulberry32(91), pos: number[] = [], nor: number[] = [], bloom: number[] = [], idx: number[] = [];
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, b: number): number => { const l = Math.hypot(nx, ny, nz) || 1; pos.push(x, y, z); nor.push(nx / l, ny / l, nz / l); bloom.push(b); return bloom.length - 1; };
  for (let i = 0; i < LEAVES; i++) {
    const a = i * 2.39996, c = Math.cos(a), s = Math.sin(a), far = 0.24 + rnd() * 0.24, y = 0.3 + rnd() * 0.42, w = (0.1 + rnd() * 0.05) * wide;
    const foot = put(c * 0.05, 0.02 + y * 0.2, s * 0.05, c * 0.3, 1, s * 0.3, 0), m = [-1, 1].map((k) => put(c * far * 0.6 - s * w * k, y, s * far * 0.6 + c * w * k, c * 0.4 - s * k * 0.5, 1, s * 0.4 + c * k * 0.5, 0)), tip = put(c * far, y * 0.86, s * far, c, 0.8, s, 0);
    idx.push(foot, m[0], m[1], m[0], tip, m[1]);
  }
  for (let i = 0; i < BLOOMS; i++) {
    const a = i * 2.39996 + 0.7, d = i ? 0.13 + rnd() * 0.27 : 0, x = Math.cos(a) * d, z = Math.sin(a) * d, y = 0.98 - d * 0.7 + rnd() * 0.08, r = (0.13 + rnd() * 0.035) * big, tx = x * 0.9 + (rnd() - 0.5) * 0.3, tz = z * 0.9 + (rnd() - 0.5) * 0.3;
    if (far) {
      // čtyřúhelník místo okvětních lístků
      const q = [0, 1, 2, 3].map((k) => { const cx = Math.cos(k * 1.5708 + a) * r, cz = Math.sin(k * 1.5708 + a) * r; return put(x + cx, y + 0.02 - (cx * tx + cz * tz), z + cz, tx, 1, tz, 1); });
      idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
      continue;
    }
    const mid = put(x, y - 0.015, z, tx, 1, tz, 0.5), n = 7;
    // okvětní lístky střídavě delší a kratší, okraj zvednutý
    for (let k = 0; k < n * 2; k++) { const q = (k / (n * 2)) * 6.2832, R = r * (k % 2 ? 0.66 : 1), cx = Math.cos(q), cz = Math.sin(q); put(x + cx * R, y + 0.03 - (cx * tx + cz * tz) * R, z + cz * R, tx + cx * 0.5, 1, tz + cz * 0.5, 1); }
    for (let k = 0; k < n * 2; k++) idx.push(mid, mid + 1 + ((k + 1) % (n * 2)), mid + 1 + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aBloom', new THREE.Float32BufferAttribute(bloom, 1));
  g.setIndex(idx);
  return g;
}

const SHRINK = `(0.35 + 0.65 * uBedBloom) * (1.0 - smoothstep(${(BED_REACH - 14).toFixed(1)}, ${(BED_REACH - 4).toFixed(1)}, distance(uBedEye.xz, instanceMatrix[3].xz)))`;

/** stín mizí a dorůstá s rostlinou */
function depthMaterial(bloom: THREE.IUniform<number>, eye: THREE.IUniform<THREE.Vector3>): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uBedBloom: bloom, uBedEye: eye });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBedBloom; uniform vec3 uBedEye;')
      .replace('#include <begin_vertex>', `vec3 transformed = position * ${SHRINK};`);
  };
  mat.customProgramCacheKey = () => 'ultra-zahony-stin';
  return mat;
}

function material(bloom: THREE.IUniform<number>, eye: THREE.IUniform<THREE.Vector3>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uBedBloom: bloom, uBedEye: eye, uWindVec: surfaceUniforms.uWindVec, uWindTime: surfaceUniforms.uWindTime });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBloom; varying vec3 vPlant; uniform float uBedBloom; uniform vec3 uBedEye; uniform vec2 uWindVec; uniform float uWindTime;')
      .replace('#include <begin_vertex>', `vec3 transformed = position;
{
  vec3 o = instanceMatrix[3].xyz; float seed = fract(o.x * 3.7 + o.z * 5.3);
  // na jaře rostlina dorůstá, na konci dosahu se ztrácí v malovaném záhonu
  transformed *= ${SHRINK};
  transformed.xz += (uWindVec * (0.012 + 0.016 * sin(uWindTime * 3.3 + o.x * 0.9 + o.z * 0.7)) + vec2(0.006) * sin(uWindTime * 7.1 + seed * 40.0)) * position.y * position.y;
  vPlant = vec3(aBloom * step(seed * 0.9, uBedBloom), position.y, seed);
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlant;')
      .replace('#include <color_fragment>', `
vec3 pLeaf = mix(vec3(0.045, 0.105, 0.028), vec3(0.085, 0.17, 0.04), vPlant.z) * mix(0.35, 1.25, smoothstep(0.0, 0.7, vPlant.y));
// střed květu je tmavší a žlutý, okvětí v barvě pásu
vec3 pPetal = mix(vec3(0.42, 0.27, 0.05), vColor.rgb * (0.85 + 0.3 * vPlant.z), smoothstep(0.55, 0.72, vPlant.x));
diffuseColor.rgb = mix(pLeaf, pPetal, step(0.4, vPlant.x));`)
      // list i květ svítí z obou stran stejně
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  mat.customProgramCacheKey = () => 'ultra-zahony';
  applyLampLight(mat, 'object');
  withNightVariant(mat);
  return mat;
}

interface Rect { minX: number; minZ: number; maxX: number; maxZ: number }
export interface BedSource {
  /** plochy načtených dlaždic s jejich obdélníky */
  tiles: () => Iterable<{ rect: Rect; data: { areas: AreaRec[] } }>;
  heightAt: (x: number, z: number) => number;
  /** den v roce (osázení) a květ záhonů 0–1 */
  day: () => number;
  bloom: () => number;
}

export class FlowerBeds {
  private bloom = { value: 1 };
  private eye = { value: new THREE.Vector3() };
  private mat = material(this.bloom, this.eye);
  private depth = depthMaterial(this.bloom, this.eye);
  /** podrobné rostliny zblízka, jednoduché dál */
  private meshes = CAP.map((cap, i) => this.build(cap, i === 1));
  readonly group = new THREE.Group();
  private planted = new WeakMap<AreaRec, { at: Float32Array; box: THREE.Box2 }>();
  private matrix = new THREE.Matrix4();
  private colors = new Map<string, THREE.Color>();

  constructor(private from: BedSource) { this.group.add(...this.meshes); }

  private build(cap: number, far: boolean): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(plantGeometry(far), this.mat, cap);
    m.name = `ultra:záhony ${far ? 'dál' : 'zblízka'}`;
    m.customDepthMaterial = this.depth;
    m.setColorAt(0, new THREE.Color());
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    m.count = 1;
    m.visible = false;
    let count = 0;
    m.onBeforeShadow = (_r, _o, _c, light) => {
      count = m.count;
      const { left, right } = light as THREE.OrthographicCamera;
      if (right - left > SHADOW_WIDTH) m.count = 0;
    };
    m.onAfterShadow = () => { m.count = count; };
    return m;
  }

  private color(hex: string): THREE.Color {
    let c = this.colors.get(hex);
    if (!c) this.colors.set(hex, c = new THREE.Color(hex));
    return c;
  }

  /** po posunu kamery nebo výměně dlaždic (UltraTrees.take) */
  update(cam: THREE.Vector3): void {
    const { meshes, matrix } = this, day = this.from.day(), near: { d: number; at: Float32Array; plan: Scheme; rect: Rect }[] = [];
    this.bloom.value = this.from.bloom();
    this.eye.value.copy(cam);
    if (this.bloom.value > 0.03) for (const { rect, data } of this.from.tiles()) {
      if (cam.x < rect.minX - BED_REACH || cam.x > rect.maxX + BED_REACH || cam.z < rect.minZ - BED_REACH || cam.z > rect.maxZ + BED_REACH) continue;
      for (const a of data.areas) {
        if (a.k !== 'flowerbed') continue;
        let bed = this.planted.get(a);
        if (!bed) {
          const box = new THREE.Box2(), p = new THREE.Vector2();
          for (let i = 0; i < a.p.length; i += 2) box.expandByPoint(p.set(a.p[i], a.p[i + 1]));
          this.planted.set(a, bed = { at: plantBed(a), box });
        }
        const d = bed.box.distanceToPoint(new THREE.Vector2(cam.x, cam.z));
        if (d < BED_REACH) near.push({ d, at: bed.at, plan: bedScheme(a, bed.box.min.x, bed.box.min.y, day), rect });
      }
    }
    near.sort((a, b) => a.d - b.d);
    const n = [0, 0];
    for (const { at, plan, rect } of near) for (let i = 0; i < at.length; i += 4) {
      const x = at[i], z = at[i + 1];
      // přesah dlaždic: rostlinu za hranicí sází sousední dlaždice
      if (x < rect.minX || x >= rect.maxX || z < rect.minZ || z >= rect.maxZ) continue;
      const y = this.from.heightAt(x, z), d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      if (d > BED_REACH) continue;
      const l = d < NEAR && n[0] < CAP[0] ? 0 : 1;
      if (n[l] >= CAP[l]) continue;
      const { tall: t, colors } = plan[at[i + 2]], r = at[i + 3], tall = t * (0.82 + r * 0.36), wide = (0.3 + 0.16 * tall) * (0.9 + r * 0.25), q = r * 60, c = Math.cos(q) * wide, s = Math.sin(q) * wide;
      matrix.set(c, 0, s, x, 0, tall, 0, y - 0.02, -s, 0, c, z, 0, 0, 0, 1);
      meshes[l].setMatrixAt(n[l], matrix);
      meshes[l].setColorAt(n[l]++, this.color(colors[Math.floor(r * 97) % colors.length]));
    }
    meshes.forEach((m, l) => {
      m.count = n[l];
      m.visible = n[l] > 0;
      for (const a of [m.instanceMatrix, m.instanceColor!]) { a.clearUpdateRanges(); a.addUpdateRange(0, n[l] * a.itemSize); a.needsUpdate = true; }
    });
  }
}
