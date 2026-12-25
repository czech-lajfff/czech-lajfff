// Spadlá lípa v Ultra: kůra, větvičky a listy ze stejných textur jako živé stromy (world/ultra/green), na řezech letokruhy,
// u paty roztržené dřevo. Dvě sítě = dva draw cally místo jednoho; mimo Ultra se modul nestahuje.
import * as THREE from 'three';
import { mulberry32 } from '../../core/util';
import { applyLampLight } from '../../world/lampLight';
import { leafState } from '../../world/seasons';
import { applySnow } from '../../world/surfaceWeather';
import { LEAF_KINDS, type Branch, type Twig } from '../../world/ultra/green/treeGrow';
import { twigMesh, woodMesh, type TreeMeshData } from '../../world/ultra/green/treeMesh';
import { FRAME, LEAF_LIGHT, treeUniforms } from '../../world/ultra/green/treeShaders';
import { LIMBS, limbRoot, treeChips, trunkAt, trunkHalf, trunkPieces, trunkRadius } from './treeModel';
import type { JobDetail } from './types';

const KIND = 'lipa', INDEX = LEAF_KINDS.indexOf(KIND), GROUND = 0.04;
/** povrch dřeva: kůra, řez pilou, roztržená vlákna */
const BARK = 0, CUT = 1, TORN = 2;
const v3 = (a: ArrayLike<number>, i: number): THREE.Vector3 => new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);

/** trojúhelníky dřeva; `wood` = poloměr větve a povrch */
class Wood {
  position: number[] = []; normal: number[] = []; uv: number[] = []; wood: number[] = [];

  add(m: TreeMeshData): void {
    for (let k = 0; k < m.index.length; k++) {
      const i = m.index[k];
      this.position.push(...m.position.subarray(i * 3, i * 3 + 3)); this.normal.push(...m.normal.subarray(i * 3, i * 3 + 3));
      this.uv.push(m.uv[i * 2], m.uv[i * 2 + 1]); this.wood.push(m.tree[i * 4 + 2], BARK);
    }
  }

  /** trojúhelník lícem ke směru `out` */
  face(p: THREE.Vector3[], uv: [number, number][], out: THREE.Vector3, radius: number, surface: number): void {
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    if (n.lengthSq() < 1e-14) return;
    n.normalize();
    const flip = n.dot(out) < 0;
    if (flip) n.negate();
    for (const k of flip ? [0, 2, 1] : [0, 1, 2]) { this.position.push(...p[k].toArray()); this.normal.push(...n.toArray()); this.uv.push(...uv[k]); this.wood.push(radius, surface); }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aWood', new THREE.Float32BufferAttribute(this.wood, 2));
    return g;
  }
}

/** Kmen jako trubka s kůrou; konce uzavře podle `ends` (null = nechat otevřený). */
function trunk(w: Wood, points: { at: THREE.Vector3; r: number }[], ends: [number | null, number | null], rand: () => number): void {
  const m = woodMesh(KIND, { branches: [{ p: points.flatMap(({ at, r }) => [at.x, at.y, at.z, r]), from: 0, phase: rand() }], twigs: [] }, 0, false);
  w.add(m);
  const sides = m.position.length / 3 / points.length;
  ends.forEach((surface, end) => {
    if (surface === null) return;
    const i = end ? points.length - 1 : 0, { at, r } = points[i], out = at.clone().sub(points[end ? i - 1 : 1].at).normalize();
    const ring = Array.from({ length: sides }, (_, k) => v3(m.position, i * sides + k));
    if (surface === CUT) for (let k = 0; k < sides - 1; k++) {
      const uv = (q: number): [number, number] => [Math.cos(q / (sides - 1) * Math.PI * 2) * r, Math.sin(q / (sides - 1) * Math.PI * 2) * r];
      w.face([at, ring[k], ring[k + 1]], [[0, 0], uv(k), uv(k + 1)], out, r, CUT);
    } else torn(w, at, ring, out, r, rand);
  });
}

/** Lom: hrbolatá plocha s vytaženými vlákny a delší třísky po obvodu i uvnitř. */
function torn(w: Wood, at: THREE.Vector3, ring: THREE.Vector3[], out: THREE.Vector3, r: number, rand: () => number): void {
  const n = (ring.length - 1) * 2, rings = 6, grid: THREE.Vector3[][] = [], pull: number[][] = [];
  const edge = (k: number) => k % 2 ? ring[(k - 1) / 2].clone().lerp(ring[(k + 1) / 2], 0.5) : ring[(k / 2) % (ring.length - 1)].clone();
  for (let j = 0; j <= rings; j++) {
    const d = Array.from({ length: n }, () => j === rings ? 0 : 0.02 + 0.2 * rand() ** 2.2);
    if (!j) d.fill(0.05);
    pull.push(d);
    grid.push(d.map((h, k) => at.clone().lerp(edge(k), j / rings).addScaledVector(out, h)));
  }
  const uv = (j: number, k: number): [number, number] => [k * 0.37 + j * 1.7, pull[j][k % n]];
  for (let j = 0; j < rings; j++) for (let k = 0; k < n; k++) {
    const q = (k + 1) % n;
    if (j) w.face([grid[j][k], grid[j + 1][k], grid[j][q]], [uv(j, k), uv(j + 1, k), uv(j, k + 1)], out, r, TORN);
    w.face([grid[j][q], grid[j + 1][k], grid[j + 1][q]], [uv(j, k + 1), uv(j + 1, k), uv(j + 1, k + 1)], out, r, TORN);
  }
  for (let i = 0; i < 34; i++) {
    const rim = edge(Math.floor(rand() * n)), base = at.clone().lerp(rim, 0.35 + 0.6 * Math.sqrt(rand())), away = rim.clone().sub(at).normalize();
    const tip = base.clone().addScaledVector(out, 0.1 + 0.38 * rand() ** 1.8).addScaledVector(away, (rand() - 0.35) * 0.07), side = away.clone().cross(out);
    const thick = 0.006 + rand() * 0.012, wide = 0.012 + rand() * 0.024, u = rand() * 9, long = tip.distanceTo(base);
    const foot = [base.clone().addScaledVector(side, wide), base.clone().addScaledVector(side, -wide), base.clone().addScaledVector(away, thick * 2)];
    const middle = foot[0].clone().add(foot[1]).add(foot[2]).divideScalar(3);
    for (let k = 0; k < 3; k++) {
      const a = foot[k], b = foot[(k + 1) % 3];
      w.face([a, b, tip], [[u + k, 0], [u + k + 0.4, 0], [u + k + 0.2, long]], a.clone().add(b).multiplyScalar(0.5).sub(middle), r, TORN);
    }
  }
}

/** Tříska na zemi: trojboký klínek z vláken. */
function chip(w: Wood, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
  const side = b.clone().sub(a).cross(new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(r * 1.6), top = a.clone().add(new THREE.Vector3(0, r * 1.4, 0));
  const foot = [a.clone().add(side), a.clone().sub(side), top], middle = foot[0].clone().add(foot[1]).add(top).divideScalar(3), u = a.z * 7, long = a.distanceTo(b);
  for (let k = 0; k < 3; k++) {
    const p = foot[k], q = foot[(k + 1) % 3];
    w.face([p, q, b], [[u + k, 0.1], [u + k + 0.4, 0.1], [u + k + 0.2, 0.1 + long]], p.clone().add(q).multiplyScalar(0.5).sub(middle), r, TORN);
  }
}

/** Větev se zakřivením a vidlicemi; tenké konce nesou větvičky z atlasu. */
function grow(branches: Branch[], twigs: Twig[], from: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, depth: number, rand: () => number): void {
  const steps = depth > 1 ? 5 : 3, points = [from.clone()], p: number[] = [from.x, from.y, from.z, radius], d = dir.clone();
  for (let i = 1; i <= steps; i++) {
    d.add(new THREE.Vector3((rand() - 0.5) * 0.36, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.36)).normalize();
    const r = radius * (1 - 0.6 * i / steps), at = points[i - 1].clone().addScaledVector(d, length / steps);
    at.y = Math.max(GROUND + r, at.y);
    points.push(at);
    p.push(at.x, at.y, at.z, r);
  }
  branches.push({ p, from: 0, phase: rand() });
  if (depth < 2) for (const i of depth ? [steps] : [1, 2, steps]) {
    const t = d.clone().add(new THREE.Vector3((rand() - 0.5) * 1.3, (rand() - 0.4) * 0.7, (rand() - 0.5) * 1.3)).normalize(), at = points[i];
    twigs.push({ x: at.x, y: Math.max(0.1, at.y), z: at.z, dx: t.x, dy: t.y, dz: t.z, len: 0.5 + rand() * 0.35, droop: 0.28, out: Math.min(1, 0.35 + at.y * 0.55 + rand() * 0.2) });
  }
  if (!depth) return;
  for (let i = 0; i < 3; i++) {
    const at = points[Math.min(steps, Math.round(steps * (0.5 + 0.24 * i)))];
    const turn = new THREE.Vector3(dir.x + (rand() - 0.5) * 1.1, dir.y * 0.6 + (rand() - 0.42) * 0.9, dir.z + (rand() - 0.5) * 1.4).normalize();
    grow(branches, twigs, at, turn, length * (0.48 + rand() * 0.2), radius * 0.48, depth - 1, rand);
  }
}

/** Geometrie dřeva a větviček; souřadnice stejné jako u běžného modelu (treeModel.ts). */
export function ultraTreeGeometry(width: number, sawn: boolean): { wood: THREE.BufferGeometry; twigs: THREE.BufferGeometry } {
  const rand = mulberry32(719), half = trunkHalf(width), w = new Wood();
  if (sawn) trunkPieces(half, true).forEach(({ a, b, ra, rb }, i) => trunk(w, [0, 1, 2, 3].map(k => ({ at: a.clone().lerp(b, k / 3), r: THREE.MathUtils.lerp(ra, rb, k / 3) })), [i ? CUT : TORN, CUT], rand));
  else {
    const points = Array.from({ length: 10 }, (_, k) => { const x = half * (1 - 2 * k / 9); return { at: trunkAt(x, half), r: trunkRadius(x, half) }; });
    // Kmen pokračuje do koruny a tenčí se.
    for (const [dx, r] of [[0.45, 0.14], [0.95, 0.085], [1.5, 0.03]]) points.push({ at: trunkAt(-half, half).add(new THREE.Vector3(-dx, dx * 0.1, dx * dx * 0.12)), r });
    trunk(w, points, [TORN, null], rand);
  }
  for (const { a, b, r } of treeChips(half)) chip(w, a, b, r);
  const branches: Branch[] = [], twigs: Twig[] = [];
  for (let i = 0; i < LIMBS; i++) {
    const { from, dir, length } = limbRoot(i, half, sawn, rand), main = branches.length;
    grow(branches, twigs, from, dir, length, 0.075, 3, rand);
    if (!sawn) continue;
    // Odříznutá větev má na konci řez.
    const [{ p }] = branches.splice(main, 1);
    trunk(w, Array.from({ length: p.length / 4 }, (_, k) => ({ at: v3(p.slice(k * 4), 0), r: p[k * 4 + 3] })), [CUT, null], rand);
  }
  w.add(woodMesh(KIND, { branches, twigs: [] }, 0, false));
  const m = twigMesh(KIND, { branches: [], twigs }, 0), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute('aUv', new THREE.BufferAttribute(m.uv, 2));
  g.setAttribute('aTree', new THREE.BufferAttribute(m.tree, 4));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return { wood: w.geometry(), twigs: g };
}

/** Přidá úpravu před sníh a světlo lamp (ty řetězí onBeforeCompile). */
function finish(m: THREE.MeshStandardMaterial, key: string, patch: (sh: THREE.WebGLProgramParametersWithUniforms) => void): THREE.MeshStandardMaterial {
  m.onBeforeCompile = patch;
  m.customProgramCacheKey = () => key;
  applyLampLight(m, 'object');
  applySnow(m);
  return m;
}

function woodMaterial(): THREE.MeshStandardMaterial {
  const [layer, repeat] = treeUniforms.uBarkA.value[INDEX].toArray();
  return finish(new THREE.MeshStandardMaterial({ roughness: 0.94 }), 'fallen-tree-wood', (sh) => {
    Object.assign(sh.uniforms, { uBark: treeUniforms.uBark, uBarkN: treeUniforms.uBarkN, uTint: { value: treeUniforms.uBarkTint.value[INDEX] }, uTwig: { value: treeUniforms.uYoung.value[INDEX] } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aUv; attribute vec2 aWood; varying vec2 vUvW; varying float vRadius; flat varying float vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUvW = aUv; vRadius = aWood.x; vSurface = aWood.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray uBark; uniform highp sampler2DArray uBarkN; uniform vec3 uTint; uniform vec3 uTwig;
varying vec2 vUvW; varying float vRadius; flat varying float vSurface;`)
      .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\n${FRAME}`)
      .replace('#include <map_fragment>', `
vec2 bUv = vec2(vUvW.x, vUvW.y * ${repeat.toFixed(3)});
vec3 bCol = texture(uBark, vec3(bUv, ${layer.toFixed(1)})).rgb * uTint, bN = texture(uBarkN, vec3(bUv, ${layer.toFixed(1)})).rgb;
float bThin = 1.0 - smoothstep(0.018, 0.075, vRadius);
// stejné podání jako u živých stromů (treeShaders.ts, woodMaterial)
bCol = mix(bCol, uTwig * (0.72 + 1.1 * min(dot(bCol, vec3(0.33)), 0.5)), bThin * 0.9) * mix(0.62 + 0.5 * bN.b, 1.0, bThin);
if (vSurface > 1.5) {
  // roztržená vlákna podél kmene
  float f = sin(vUvW.x * 31.0) * 0.5 + sin(vUvW.x * 83.0 + vUvW.y * 9.0) * 0.5;
  bCol = vec3(0.56, 0.38, 0.2) * (0.82 + 0.2 * f) * (0.55 + 0.45 * smoothstep(0.0, 0.09, vUvW.y));
} else if (vSurface > 0.5) {
  float a = atan(vUvW.y, vUvW.x), q = length(vUvW) / vRadius, wob = q * (1.0 + 0.035 * sin(a * 3.0 + 1.0) + 0.018 * sin(a * 7.0)), n = wob * 24.0, blur = smoothstep(0.35, 1.1, fwidth(length(vUvW) / vRadius) * 24.0);
  // letokruh: světlé jarní dřevo přechází v tmavší letní; zdálky splynou
  float ring = mix(smoothstep(0.35, 0.92, fract(n)) * (1.0 - smoothstep(0.94, 1.0, fract(n))), 0.38, blur);
  bCol = mix(vec3(0.60, 0.41, 0.22), vec3(0.70, 0.52, 0.31), smoothstep(0.3, 0.75, wob)) * (1.0 - 0.36 * ring);
  // dřeň, výsušné trhliny a stopy pily
  bCol *= 1.0 - 0.5 * smoothstep(0.045, 0.015, wob);
  bCol *= 1.0 - 0.45 * smoothstep(0.05, 0.0, abs(sin(a * 2.5 + 0.6)) * q) * smoothstep(0.62, 0.2, q) * (1.0 - blur);
  bCol *= 1.0 + 0.05 * sin(dot(vUvW, vec2(0.8, 0.6)) * 420.0) * (1.0 - blur);
  // lýko a kůra po obvodu
  bCol = mix(bCol, vec3(0.2, 0.11, 0.055), smoothstep(0.905, 0.925, q));
}
diffuseColor.rgb = bCol;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (vSurface < 0.5) normal = treeBump(normal, bUv, (bN.rg * 2.0 - 1.0) * vec2(1.25) * (1.0 - bThin * 0.75));`);
  });
}

const TWIG = `
uniform sampler2D uTwigWood; uniform sampler2D uTwigLeaf; uniform float uLeft;
varying vec2 vTwigUv; flat varying float vOrder;
float twigCover(out vec4 wood, out vec4 leaf, out float leafA) {
  wood = texture2D(uTwigWood, vTwigUv); leaf = texture2D(uTwigLeaf, vTwigUv);
  // opadává po větvičkách, na každé po listech
  float left = clamp(uLeft * 1.55 - vOrder * 0.55, 0.0, 1.0);
  leafA = left > 0.001 ? leaf.a * (left > 0.99 ? 1.0 : smoothstep(-0.03, 0.03, left - fract(leaf.b * 5.0))) : 0.0;
  return max(wood.a, leafA);
}`;
const TWIG_VERTEX = ['#include <common>\nattribute vec2 aUv; attribute vec4 aTree; varying vec2 vTwigUv; flat varying float vOrder;', '#include <begin_vertex>\nvTwigUv = aUv; vOrder = aTree.z;'];

function twigMaterials(day: number, half: number): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const { leaf, color } = leafState(KIND, day);
  const uniforms = { uTwigWood: treeUniforms.uTwigWood, uTwigLeaf: treeUniforms.uTwigLeaf, uLeft: { value: leaf }, uLeaf: { value: new THREE.Vector3(...color) }, uTwig: { value: treeUniforms.uYoung.value[INDEX] }, uCrown: { value: new THREE.Vector3(-half * 0.8, -0.4, 0) } };
  const mat = finish(new THREE.MeshStandardMaterial({ roughness: 0.72, side: THREE.DoubleSide, alphaToCoverage: true }), 'fallen-tree-twig', (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `${TWIG_VERTEX[0]}\nuniform vec3 uCrown; varying vec3 vCrownN; varying float vOut;`)
      .replace('#include <begin_vertex>', `${TWIG_VERTEX[1]}\nvOut = aTree.w; vCrownN = normalize(normalMatrix * (position - uCrown));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${TWIG}\nuniform vec3 uLeaf; uniform vec3 uTwig; varying vec3 vCrownN; varying float vOut;`)
      .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\n${FRAME}`)
      .replace('#include <lights_physical_pars_fragment>', LEAF_LIGHT)
      .replace('#include <map_fragment>', `
vec4 tWood, tLeaf; float leafA, tCover = twigCover(tWood, tLeaf, leafA);
float tA = clamp((tCover - 0.4) / max(fwidth(tCover), 0.03) + 0.5, 0.0, 1.0);
// pás viděný téměř z hrany by listy roztáhl do čar
tA *= smoothstep(0.06, 0.2, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))));
if (tA <= 0.02) discard;
diffuseColor.a = tA;
float tIsLeaf = smoothstep(0.25, 0.5, leafA), tTone = tLeaf.b;
// Hrana, kde list překrývá jiný, vrhá stín: jinak trojice srdčitých listů splyne v jeden laločnatý.
vec2 tStep = 1.6 / vec2(textureSize(uTwigLeaf, 0));
float tEdge = abs(texture2D(uTwigLeaf, vTwigUv + vec2(tStep.x, 0.0)).b - texture2D(uTwigLeaf, vTwigUv - vec2(tStep.x, 0.0)).b)
  + abs(texture2D(uTwigLeaf, vTwigUv + vec2(0.0, tStep.y)).b - texture2D(uTwigLeaf, vTwigUv - vec2(0.0, tStep.y)).b);
tEdge = smoothstep(0.04, 0.3, tEdge) * step(0.9, leafA);
vec3 tLeafC = uLeaf * (0.58 + 0.9 * tTone) * mix(vec3(1.08, 1.0, 0.85), vec3(0.92, 1.0, 1.06), fract(tTone * 13.0));
diffuseColor.rgb = mix(uTwig * vec3(1.05, 0.88, 0.7) * (0.28 + 0.6 * tWood.b), tLeafC, tIsLeaf) * mix(0.5, 1.0, vOut) * (1.0 - 0.6 * tEdge * tIsLeaf);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = treeBump(normal, vTwigUv * vec2(4.0, 5.0), (mix(tWood.rg, tLeaf.rg, tIsLeaf) * 2.0 - 1.0) * 1.5 * faceDirection);
normal = normalize(mix(normal, normalize(vCrownN), 0.5 * tIsLeaf));
leafThrough = diffuseColor.rgb * vec3(1.0, 1.12, 0.55) * 0.85 * tIsLeaf;`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = diffuseColor.a;');
  });
  mat.shadowSide = THREE.DoubleSide;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', TWIG_VERTEX[0]).replace('#include <begin_vertex>', TWIG_VERTEX[1]);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${TWIG}`)
      .replace('#include <map_fragment>', 'vec4 tWood, tLeaf; float leafA;\nif (twigCover(tWood, tLeaf, leafA) < 0.33) discard;');
  };
  depth.customProgramCacheKey = () => 'fallen-tree-twig-depth';
  return { mat, depth };
}

/** Textury stromů Ultra už dorazily? Bez nich zůstane běžný model a TechnicalHelp to zkusí znovu. */
export const ready = (): boolean => !!(treeUniforms.uBark.value && treeUniforms.uBarkN.value && treeUniforms.uTwigWood.value && treeUniforms.uTwigLeaf.value);

export function ultraTree(step: number, width: number, day: number): JobDetail {
  const g = ultraTreeGeometry(width, step > 0), group = new THREE.Group(), leaf = twigMaterials(day, trunkHalf(width));
  const wood = new THREE.Mesh(g.wood, woodMaterial()), twigs = new THREE.Mesh(g.twigs, leaf.mat);
  twigs.customDepthMaterial = leaf.depth;
  wood.name = 'fallen-tree-wood'; twigs.name = 'fallen-tree-twigs';
  for (const m of [wood, twigs]) m.castShadow = m.receiveShadow = true;
  group.add(wood, twigs);
  return { object: group, dispose() { group.removeFromParent(); g.wood.dispose(); g.twigs.dispose(); wood.material.dispose(); leaf.mat.dispose(); leaf.depth.dispose(); } };
}
