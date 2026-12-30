// Tráva Ultra (docs/ULTRA-POVRCHY.md): trsy stébel kolem kamery nad malovaným trávníkem. Pozice drží v mřížce světa,
// která se s kamerou posouvá po celých buňkách, takže se trsy při chůzi nehýbou. Kde je trávník, jakou má barvu a výšku
// terénu, čte vertex shader ze stejných textur jako terén; na dlažbě a v domech se trs smrští do bodu.
import * as THREE from 'three';
import { CANAL_GLSL, CANAL_GRASS_CUT } from '../canal';
import { applyLampLight } from '../lampLight';
import { MATERIAL_ID } from '../groundMaterialMask';
import { nightLawn } from '../nightLawn';
import { withNightVariant } from '../nightVariant';
import { surfaceUniforms } from '../surfaceWeather';
import { mulberry32 } from '../../core/util';
import { anyGreenNear, greenCells, type GreenGrid } from '../greenCells';
import { prepareUltra } from './prepare';
import { TURF } from './groundShader';
import { printUniforms } from '../groundTread';

/** pásma: dosah od–do (m), rozteč trsů, stébel v trsu, dílků stébla */
export const GRASS_RINGS = [
  { from: 0, to: 7, step: 0.13, blades: 9, parts: 2, width: 0.006 },
  { from: 7, to: 27, step: 0.22, blades: 7, parts: 1, width: 0.013 },
] as const;
/** nad touto výškou kamery nad zemí stébla nejsou vidět */
export const GRASS_MAX_HEIGHT = 14;
type Ring = (typeof GRASS_RINGS)[number];

/** výsečí v kruhu; v záběru je jejich souvislý úsek */
const WEDGES = 64;
/** do této vzdálenosti (m) se kreslí celý kruh, dál jen výseče v záběru */
const CORE = 3;
/** o kolik metrů může stéblo ležet mimo svou buňku: posun mřížky, rozptyl v trsu, náklon a vítr */
const SPREAD = 1;
const CELLS_W = 256;

export interface GrassCells { cells: [number, number][]; core: number; start: number[]; margin: number }
/** buňky mřížky: nejdřív kruh kolem kamery, pak výseče podle směru (atan2(z, x)), uvnitř od kamery ven */
export function grassCells(r: Ring): GrassCells {
  const core: [number, number, number][] = [], wedges: [number, number, number][][] = Array.from({ length: WEDGES }, () => []);
  const n = Math.ceil(r.to / r.step) + 1;
  let near = Infinity;
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const d = Math.hypot(i, j) * r.step;
    if (d > r.to + r.step || d < r.from - 1 - r.step) continue;
    if (d < CORE) { core.push([i, j, d]); continue; }
    near = Math.min(near, d);
    wedges[Math.floor((Math.atan2(j, i) / (2 * Math.PI) + 1) * WEDGES) % WEDGES].push([i, j, d]);
  }
  const start = [0];
  for (const w of wedges) start.push(start[start.length - 1] + w.length);
  const cells = [core, ...wedges].flatMap((l) => l.sort((a, b) => a[2] - b[2]).map((c): [number, number] => [c[0], c[1]]));
  return { cells, core: core.length, start, margin: Math.asin(SPREAD / near) };
}

const axis = new THREE.Vector3(), turn = new THREE.Matrix3();
/** vodorovný směr a polovina úhlu, který kamera vidí; null = vidí všechny směry (pohled prudce dolů nebo nahoru) */
export function viewArc(camera: THREE.Camera): { mid: number; half: number } | null {
  const p = camera.projectionMatrix.elements;
  if (p[11] !== -1) return null; // jen perspektiva
  turn.setFromMatrix4(camera.matrixWorldInverse);
  for (const y of [1, -1]) {
    axis.set(0, y, 0).applyMatrix3(turn);
    if (axis.z < 0 && Math.abs(axis.x * p[0] / -axis.z - p[8]) <= 1 && Math.abs(axis.y * p[5] / -axis.z - p[9]) <= 1) return null;
  }
  turn.setFromMatrix4(camera.matrixWorld);
  const dirs: [number, number][] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    axis.set((x + p[8]) / p[0], (y + p[9]) / p[5], -1).applyMatrix3(turn);
    const l = Math.hypot(axis.x, axis.z);
    if (l < 1e-6) return null;
    dirs.push([axis.x / l, axis.z / l]);
  }
  const mx = dirs.reduce((a, d) => a + d[0], 0), mz = dirs.reduce((a, d) => a + d[1], 0);
  if (Math.hypot(mx, mz) < 1e-3) return null;
  const mid = Math.atan2(mz, mx);
  return { mid, half: Math.max(...dirs.map((d) => Math.abs(Math.atan2(d[1] * Math.cos(mid) - d[0] * Math.sin(mid), d[0] * Math.cos(mid) + d[1] * Math.sin(mid))))) };
}

/** souvislý úsek buněk za kruhem kolem kamery: první a počet; úsek smí přejít přes konec seznamu */
export function cellRange(c: GrassCells, arc: { mid: number; half: number } | null): { first: number; count: number } {
  const all = c.start[WEDGES], w = 2 * Math.PI / WEDGES;
  if (!arc || 2 * (arc.half + c.margin) + 2 * w >= 2 * Math.PI) return { first: 0, count: all };
  const a = Math.floor((arc.mid - arc.half - c.margin) / w), b = Math.floor((arc.mid + arc.half + c.margin) / w) + 1;
  const at = (i: number) => c.start[((i % WEDGES) + WEDGES) % WEDGES];
  return { first: at(a), count: (at(b) - at(a) + all) % all || all };
}

/** jeden trs; kolik buněk se kreslí, určuje `Grass` podle záběru */
export function grassGeometry(r: Ring, seed = 77): THREE.InstancedBufferGeometry {
  const rnd = mulberry32(seed), g = new THREE.InstancedBufferGeometry();
  const pos: number[] = [], blade: number[] = [], idx: number[] = [];
  for (let b = 0; b < r.blades; b++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r.step * 0.62, yaw = rnd() * Math.PI * 2, tall = 0.55 + 0.6 * rnd(), lean = 0.15 + 0.65 * rnd();
    const first = pos.length / 3;
    for (let i = 0; i <= r.parts; i++) {
      const t = i / r.parts;
      // position: strana stébla, poloha po délce, číslo stébla; aBlade: pata x, z, natočení, výška + náklon
      for (const s of i === r.parts ? [0] : [-1, 1]) { pos.push(s, t, b); blade.push(Math.cos(a) * d, Math.sin(a) * d, yaw, Math.floor(tall * 100) + Math.min(0.99, lean)); }
    }
    for (let i = 0; i < r.parts - 1; i++) { const o = first + i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    const o = first + (r.parts - 1) * 2;
    idx.push(o, o + 1, o + 2);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // bez normál by three.js zapnul ploché stínování a vNormal by v shaderu chybělo
  g.setAttribute('normal', new THREE.Int8BufferAttribute(new Int8Array(pos.length), 3, true));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(blade, 4));
  g.setIndex(idx);
  g.instanceCount = grassCells(r).cells.length;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}

const vertex = (r: Ring): string => /* glsl */ `
// výsek v záběru: kruh kolem kamery (uCut.x buněk) a souvislý úsek od uCut.y v kruhovém seznamu délky uCut.z
int gId = gl_InstanceID, gCore = int(uCut.x);
if (gId >= gCore) gId = gCore + (gId - gCore + int(uCut.y)) % int(uCut.z);
vec2 gCell = texelFetch(uCells, ivec2(gId % ${CELLS_W}, gId / ${CELLS_W}), 0).xy + uGrassAt;
uvec2 gu = uvec2(ivec2(gCell) + 100000); uint gn = gu.x * 1597334673u ^ gu.y * 3812015801u;
gn = (gn ^ (gn >> 15)) * 2246822519u; gn = (gn ^ (gn >> 13)) * 3266489917u; gn ^= gn >> 16;
vec4 gRnd = vec4(uvec4(gn, gn >> 8, gn >> 16, gn >> 24) & 255u) / 255.0;
vec2 gP = (gCell + 0.2 + 0.6 * gRnd.xy) * ${r.step.toFixed(3)};
float gD = distance(gP, cameraPosition.xz) + (gRnd.z - 0.5) * 1.6;
vec2 gUv = (gP - uDtRect.xy) / uDtRect.zw;
vec4 gCol = textureLod(uDetail, gUv, 0.0);
float gGreen = clamp(min((gCol.g - gCol.r) * 20.0 - 0.4, (gCol.g - gCol.b) * 20.0 - 0.8), 0.0, 1.0);
float gWood = clamp(5.7 - gCol.g * 20.0, 0.0, 1.0);
ivec2 gS = textureSize(uMaterialMask, 0);
int gMat = int(texelFetch(uMaterialMask, clamp(ivec2(gUv * vec2(gS)), ivec2(0), gS - 1), 0).r * 255.0 + 0.5) & ${MATERIAL_ID};
// porost: hustší a řidší místa, v lese jen ostrůvky
float gPatch = 0.5 + 0.25 * sin(gP.x * 0.83 + 1.7 * sin(gP.y * 0.31)) + 0.25 * sin(gP.y * 1.07 + 1.3 * sin(gP.x * 0.47));
float gK = step(0.45, gGreen) * float(gMat == 0) * uDetailOn * step(gRnd.w, mix(0.55 + 0.6 * gPatch, gPatch * gPatch * 0.7, gWood));
gK *= step(${(r.from || -9).toFixed(1)}, gD) * (1.0 - ${r.from > 0 ? `smoothstep(${(r.to - 7).toFixed(1)}, ${r.to.toFixed(1)}, gD)` : `step(${r.to.toFixed(1)}, gD)`});
float gCosT = cos(gRnd.x * 6.283), gSinT = sin(gRnd.x * 6.283); mat2 gTurn = mat2(gCosT, gSinT, -gSinT, gCosT);
vec2 gFoot = gP + gTurn * aBlade.xy;
// koryto Čertovky: terén je tam vyříznutý a stébla by rostla před lícem zdi
if (gK > 0.0 && inCanalOver(gFoot, ${CANAL_GRASS_CUT})) gK = 0.0;
// výška na trojúhelníku sítě terénu (úhlopříčka jako v buildClipmapGeometry)
vec2 gF = (gFoot - uGrid.xy) / uGrid.z; vec2 gI = clamp(floor(gF), vec2(0.0), uGridN - 2.0), gT = clamp(gF - gI, 0.0, 1.0); ivec2 gi = ivec2(gI);
float gA = texelFetch(uHeight, gi, 0).r, gB = texelFetch(uHeight, gi + ivec2(1, 0), 0).r, gC = texelFetch(uHeight, gi + 1, 0).r, gE = texelFetch(uHeight, gi + ivec2(0, 1), 0).r;
vec2 gSlope = gT.y > gT.x ? vec2(gC - gE, gE - gA) : vec2(gB - gA, gC - gB);
float gY = gA + dot(gSlope, gT);
float gTall = floor(aBlade.w) / 100.0, gLean = fract(aBlade.w), gt = position.y;
float gH = gK * gTall * mix(0.065 + 0.065 * gPatch + 0.06 * gRnd.y * gRnd.y, 0.14 + 0.08 * gRnd.y, gWood) * (1.0 - smoothstep(0.05, 0.85, uSnowTop));
// kde se šlápne nebo projede kolo, stébla lehnou (mapa stop, rozmazaná na šířku trsu)
if (uPrintAt.w > 0.5) { vec2 q = (gFoot - uPrintAt.xy) * uPrintAt.z + 0.5; if (q == clamp(q, 0.02, 0.98)) gH *= 1.0 - 0.92 * min(1.0, 1.7 * textureLod(uPrints, q, 2.5).x); }
vec2 gDir = gTurn * vec2(cos(aBlade.z), sin(aBlade.z)), gSide = vec2(-gDir.y, gDir.x);
// vítr: vlny přes trávník a drobné chvění
float gWv = length(uWindVec), gPh = dot(gP, vec2(0.45, 0.31));
vec2 gWind = uWindVec * (0.018 + 0.030 * sin(uWindTime * 2.1 - gPh)) + gDir * 0.012 * gWv * sin(uWindTime * 5.3 + gRnd.z * 20.0 + position.z);
vec2 gBend = (gDir * gLean + clamp(gWind, -0.9, 0.9)) * gH * gt * gt;
float gW = ${r.width.toFixed(4)} * (1.0 + 0.6 * gRnd.w) * (1.0 - 0.75 * gt) * step(0.004, gH) * (1.0 + 0.05 * gD);
vec3 transformed = vec3(gFoot.x, gY - 0.012, gFoot.y) + vec3(gBend.x, gH * gt * (1.0 - 0.22 * gLean * gt), gBend.y) + vec3(gSide.x, 0.0, gSide.y) * position.x * gW;
if (gH < 0.004) transformed = vec3(gP.x, -500.0, gP.y);
vec3 gUp = normalize(vec3(-gSlope.x / uGrid.z, 1.0, -gSlope.y / uGrid.z));
vec3 objectNormal = normalize(gUp + vec3(gDir.x, 0.0, gDir.y) * 0.45 * (gt - 0.3) + vec3(gSide.x, 0.0, gSide.y) * position.x * 0.25);
// barva navazuje na trávník pod trsem: u země tmavší, špičky světlejší, místy suchá stébla
vec3 gTone = mix(gCol.rgb * uGrass * ${TURF}, mix(uWoodA, uWoodB, gRnd.y) * gCol.g * 6.0, gWood);
gTone = mix(gTone, vec3(0.33, 0.27, 0.12) * (0.6 + 0.6 * gCol.g * 4.0), step(0.945, fract(gRnd.z * 7.0 + position.z * 0.371)) * 0.45);
gTone *= (0.82 + 0.36 * gRnd.y) * (0.9 + 0.2 * gPatch);
${nightLawn('gTone')}
vGrass = vec4(gTone * mix(0.55, 1.65, smoothstep(0.0, 0.9, gt)), gt);
`;

function material(r: Ring, ground: GrassGround, cut: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, ground.uniforms, printUniforms, cut, { uGrassAt: { value: ground.at[GRASS_RINGS.indexOf(r)] }, uSnowTop: surfaceUniforms.uSnowTop, uWindVec: surfaceUniforms.uWindVec, uWindTime: surfaceUniforms.uWindTime });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aBlade; uniform sampler2D uCells; uniform vec3 uCut; varying vec4 vGrass;
uniform sampler2D uPrints; uniform vec4 uPrintAt; uniform vec2 uGrassAt; uniform sampler2D uHeight; uniform vec4 uGrid; uniform vec2 uGridN; uniform sampler2D uMaterialMask;
uniform vec3 uGrass; uniform vec3 uWoodA; uniform vec3 uWoodB; uniform float uSnowTop; uniform vec2 uWindVec; uniform float uWindTime; uniform sampler2D uNoise;
${CANAL_GLSL}`)
      .replace('#include <beginnormal_vertex>', () => vertex(r))
      .replace('#include <begin_vertex>', '');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vGrass; uniform float uSnowTop;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vGrass.rgb, vec3(0.80, 0.83, 0.88), uSnowTop * 0.75);')
      // stéblo je svítící z obou stran stejně: rubová strana nesmí být černá
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{ // slunce prosvítá stéblem
  float back = pow(saturate(dot(-geometryViewDir, directionalLights[0].direction)), 3.0);
  reflectedLight.directDiffuse += reflectedLight.directDiffuse * back * vGrass.w * vec3(1.1, 1.2, 0.5);
}
#endif`);
  };
  mat.customProgramCacheKey = () => `ultra-trava-${r.from}`;
  ground.shade(mat); // zastínění zástavbou jako terén; přidá i uDetail, uDtRect a uDetailOn
  applyLampLight(mat, 'object');
  withNightVariant(mat);
  return mat;
}

export interface GrassGround {
  uniforms: Record<string, THREE.IUniform>;
  shade: (mat: THREE.MeshStandardMaterial) => void;
  /** celočíselný posun mřížky pásem */
  at: THREE.Vector2[];
}
/** malovaná zem kolem kamery (Terrain.detail) */
interface Painted { bitmap: ImageBitmap; rect: { minX: number; minZ: number; maxX: number; maxZ: number }; green?: GreenGrid }

const MAP = 128;

export class Grass {
  readonly group = new THREE.Group();
  private green: Uint8Array | null = null;
  private grid: GreenGrid | null = null;
  private painted: Painted | null = null;
  private ready = false;
  private cells: THREE.DataTexture[] = [];

  constructor(private ground: GrassGround, private heightAt: (x: number, z: number) => number, scene: THREE.Object3D | null) {
    this.group.name = 'ultra-trava';
    this.group.visible = false;
    for (const r of GRASS_RINGS) {
      const c = grassCells(r), rows = Math.ceil(c.cells.length / CELLS_W), data = new Float32Array(CELLS_W * rows * 2);
      data.set(c.cells.flat());
      const cells = new THREE.DataTexture(data, CELLS_W, rows, THREE.RGFormat, THREE.FloatType), cut = new THREE.Vector3(c.core, 0, c.start[WEDGES]);
      cells.needsUpdate = true;
      this.cells.push(cells);
      const geo = grassGeometry(r), m = new THREE.Mesh(geo, material(r, ground, { uCells: { value: cells }, uCut: { value: cut } }));
      // zvlášť pro každou kameru (zrcadlo řeky má vlastní)
      m.onBeforeRender = (_r, _s, camera) => { const v = cellRange(c, viewArc(camera)); cut.y = v.first; geo.instanceCount = c.core + v.count; };
      m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = 2;
      this.group.add(m);
    }
    const meshes = this.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
    void prepareUltra(meshes[0].geometry, meshes.map((m) => m.material), scene).then(() => { this.ready = true; });
  }

  /** každý snímek: posun mřížky; mimo zeleň a z výšky se nekreslí nic */
  update(cam: THREE.Vector3, painted: Painted | null): void {
    for (let i = 0; i < GRASS_RINGS.length; i++) {
      const s = GRASS_RINGS[i].step;
      this.ground.at[i].set(Math.floor(cam.x / s), Math.floor(cam.z / s));
    }
    if (painted !== this.painted) {
      this.painted = painted;
      if (painted?.green) { this.grid = painted.green; this.green = null; }
      else { this.grid = null; this.green = painted && this.scan(painted); }
    }
    this.group.visible = this.ready && !!(this.grid || this.green) && cam.y - this.heightAt(cam.x, cam.z) < GRASS_MAX_HEIGHT && this.near(cam.x, cam.z);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const t of this.cells) t.dispose();
    for (const m of this.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) { m.geometry.dispose(); m.material.dispose(); }
  }

  private scan(p: Painted): Uint8Array | null {
    const c = new OffscreenCanvas(MAP, MAP).getContext('2d', { willReadFrequently: true });
    if (!c) return null;
    c.drawImage(p.bitmap, 0, 0, MAP, MAP);
    return greenCells(c.getImageData(0, 0, MAP, MAP).data);
  }

  private near(x: number, z: number): boolean {
    if (!this.painted) return false;
    const { rect } = this.painted;
    if (this.grid) {
      const r = GRASS_RINGS[GRASS_RINGS.length - 1].to + (rect.maxX - rect.minX) / this.grid.px;
      return anyGreenNear(this.grid, rect, x, z, r);
    }
    if (!this.green) return false;
    const k = MAP / (rect.maxX - rect.minX), r = GRASS_RINGS[GRASS_RINGS.length - 1].to + 1 / k;
    const at = (v: number, o: number) => Math.max(0, Math.min(MAP - 1, Math.floor((v - o) * k)));
    for (let j = at(z - r, rect.minZ); j <= at(z + r, rect.minZ); j++) for (let i = at(x - r, rect.minX); i <= at(x + r, rect.minX); i++) if (this.green[j * MAP + i]) return true;
    return false;
  }
}
