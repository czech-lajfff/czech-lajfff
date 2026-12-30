// Nábřežní zdi Ultra (docs/ULTRA-POVRCHY.md): kvádry s vlastní velikostí, odstínem a zkosenou hranou místo opakované textury.
// Vzor kamenů i zrno jsou společné se zemí (groundShader.ts), síť nábřeží se nemění.
import * as THREE from 'three';
import { prepareUltraStatus } from './prepare';
import { GROUND_SURFACES, groundGlsl } from './groundShader';
import { snowTame } from './snowTame';
import { acquireGroundStack, groundUniform } from './ultraGround';

const STONE = `${GROUND_SURFACES.indexOf('stone')}.0`;

const surface = /* glsl */ `
#include <map_fragment>
vec2 quaySlope = vec2(0.0), quayX = dFdx(vQuay.zy), quayY = dFdy(vQuay.zy);
bool quayStone = vQuay.w > 0.5 && abs(quayX.x * quayY.y - quayX.y * quayY.x) > 1e-14; // zábradlí a dveře mají druh 0
if (quayStone) {
  bool setts = vQuay.w > 2.5, wall = vQuay.w > 1.5 && !setts;
  vec2 p = vQuay.xy;
  ugSetup(p, quayX, quayY);
  vec2 size = setts ? vec2(0.155) : wall ? vec2(0.92, 0.40) : vec2(1.15, 0.60);
  ivec2 id; vec4 s = ugRows(p, size, wall ? 0.34 : 0.12, 0.007, 0.02, wall ? 0.035 : 0.014, true, id);
  float near = 1.0 - smoothstep(0.10, 0.45, gMajor / size.y), a = ugH(id), b = ugH(id + ivec2(131, 57));
  // spára užší než pixel přejde do průměru zdi, jinak se z 30 m skládá do moaré
  float joint = 1.0 - smoothstep(0.012, 0.045, gMajor);
  vec3 hue = b < 0.2 ? vec3(1.07, 0.98, 0.90) : b < 0.5 ? vec3(0.96, 0.99, 1.02) : vec3(1.02, 1.0, 0.96);
  vec3 stone = hue * (0.74 + 0.46 * a) * mix(vec3(1.0), ugTint(${STONE}, p + vec2(a, b) * 7.0, 1.3), 0.85);
  stone *= mix(0.95, mix(0.52, 1.0, s.x), joint);
  // stékance pod korunou a skvrny
  float run = ugNoise(vec2(p.x * 2.7, p.y * 0.16)) * 0.6 + ugNoise(p * vec2(0.55, 0.4) + 31.0) * 0.4;
  diffuseColor.rgb = diffuse * mix(vec3(0.93), stone, near) * (wall ? 1.12 - 0.42 * smoothstep(0.42, 0.78, run) : 0.92 + 0.16 * run);
  vec3 grain = ugB(${STONE}, p + vec2(a, b) * 7.0, 1.3);
  quaySlope = (s.yz * (wall ? 0.026 : 0.008) - (grain.xy * 2.0 - 1.0) * 0.6) * near * joint;
}`;

const normal = /* glsl */ `
#include <normal_fragment_maps>
if (quayStone) {
  vec3 ex = dFdx(-vViewPosition), ey = dFdy(-vViewPosition), cy = cross(ey, normal), cx = cross(normal, ex);
  vec3 T = cy * quayX.x + cx * quayY.x, B = cy * quayX.y + cx * quayY.y;
  float k = max(dot(T, T), dot(B, B));
  if (k > 0.0) normal = normalize(normal - (T * quaySlope.x + B * quaySlope.y) * faceDirection * inversesqrt(k));
}`;

/** měřítka souřadnice u podél břehu (embankment.ts, promenades.ts); u × měřítko = staničení v metrech, spojité přes úseky */
export const SCALES = [0.62, 0.95, 1.3, 2.4, 3.15, 4, 5];
/** Staničení má až desítky kilometrů a Float32 by ho zaokrouhlil na milimetry. Násobek obou délek kamene drží spáry na místě. */
const WRAP = 1150;
/** od tohoto sklonu boční hrany (tangens, asi 4°) je zkosení kamenů vidět */
const MITRE = 0.07;

/** Jsou souřadnice (třetí a čtvrtá) jen natočený a posunutý půdorys (první a druhá)? Sklon koruny k ulici délky skoro nemění. */
const planar = (v: number[][]): boolean => v.every((a, i) => v.slice(0, i).every((b) => {
  const real = Math.hypot(a[0] - b[0], a[1] - b[1]);
  return Math.abs(Math.hypot(a[2] - b[2], a[3] - b[3]) - real) < 0.02 + 0.02 * real;
}));

/** Zdi propustí v jezech (weirWallMesh.ts) nemají čtyřúhelníky, ale jejich souřadnice jsou v každém trojúhelníku přesné. */
function triangleMetres(geo: THREE.BufferGeometry): THREE.BufferAttribute {
  const P = geo.getAttribute('position').array, U = geo.getAttribute('uv').array, n = P.length / 3, out = new Float32Array(n * 4);
  const d = (a: number, b: number): number[] => [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2], U[b * 2] - U[a * 2], U[b * 2 + 1] - U[a * 2 + 1]];
  for (let i = 0; i + 2 < n; i += 3) {
    const e = d(i, i + 1), q = d(i, i + 2), D = q[3] * e[4] - q[4] * e[3];
    if (Math.abs(D) < 1e-6) continue; // klády
    const across = Math.hypot(...[0, 1, 2].map((k) => (e[k] * q[3] - q[k] * e[3]) / D));
    const ny = q[2] * e[0] - q[0] * e[2], wall = Math.abs(ny) < 0.5 * Math.hypot(q[1] * e[2] - q[2] * e[1], ny, q[0] * e[1] - q[1] * e[0]);
    const x = [0, 1, 2].map((k) => U[(i + k) * 2] * (wall ? 5 : 4)), x0 = Math.min(...x);
    for (let k = 0; k < 3; k++) out.set([x[k], U[(i + k) * 2 + 1] * (wall ? 1 : across), x[k] - x0, wall ? 2 : 1], (i + k) * 4);
  }
  return new THREE.BufferAttribute(out, 4);
}

/**
 * Souřadnice kamenů v metrech: x = staničení (zkrácené o násobek WRAP), y = výška nebo vzdálenost od vody, z = x od začátku
 * čtyřúhelníku, w = 0 kov a dveře, 1 vodorovný povrch, 2 zeď. Dopočítat je ve shaderu z derivací nejde: rozdíl sousedních
 * bodů obrazu je menší než zaokrouhlení staničení a vzor se rozpadne na proužky a tečky.
 */
export function quayMetres(geo: THREE.BufferGeometry, corners: 3 | 4 = 4): void {
  if (geo.hasAttribute('aQuay')) return;
  if (corners === 3) { geo.setAttribute('aQuay', triangleMetres(geo)); return; }
  const P = geo.getAttribute('position').array, U = geo.getAttribute('uv').array, n = P.length / 3, out = new Float32Array(n * 4);
  const setts: number[] | undefined = geo.userData.quaySetts;
  const d = (a: number, b: number): number[] => [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2], U[b * 2] - U[a * 2], U[b * 2 + 1] - U[a * 2 + 1]];
  for (let i = 0; i + 3 < n; i += 4) {
    // Nájezd je v obou kvalitách dlážděný stejnými řadami 4 × 2 kostek.
    if (setts?.includes(i)) {
      for (let k = i; k < i + 4; k++)
        out.set([U[k * 2] * 0.62, U[k * 2 + 1] * 0.31, (U[k * 2] - U[i * 2]) * 0.62, 3], k * 4);
      continue;
    }
    // každý čtyřúhelník má vlastní čtyři vrcholy; počítá větší z obou trojúhelníků
    const e = d(i, i + 2), [f, g] = [d(i, i + 1), d(i, i + 3)], det = (q: number[]): number => q[3] * e[4] - q[4] * e[3];
    const q = Math.abs(det(f)) > Math.abs(det(g)) ? f : g, D = det(q);
    if (Math.abs(D) < 1e-6) continue;
    const along = Math.hypot(...[0, 1, 2].map((k) => (q[k] * e[4] - e[k] * q[4]) / D)), across = Math.hypot(...[0, 1, 2].map((k) => (e[k] * q[3] - q[k] * e[3]) / D));
    const nx = q[1] * e[2] - q[2] * e[1], ny = q[2] * e[0] - q[0] * e[2], nz = q[0] * e[1] - q[1] * e[0], wall = Math.abs(ny) < 0.5 * Math.hypot(nx, ny, nz);
    const nearest = (m: number): number => SCALES.reduce((a, b) => (Math.abs(Math.log(b / m)) < Math.abs(Math.log(a / m)) ? b : a));
    const front = d(i, i + 1), back = d(i + 3, i + 2), straight = Math.abs(d(i, i + 3)[3]) < 1e-3 && Math.abs(d(i + 1, i + 2)[3]) < 1e-3;
    let scale = nearest(along);
    // koruna má vzor už v síti rovinný (pavingFrame): platí přímo, i na zlomu a v ohybu
    const flat = !wall && planar([0, 1, 2, 3].map((k) => [P[(i + k) * 3], P[(i + k) * 3 + 2], U[(i + k) * 2] * scale, U[(i + k) * 2 + 1] * across]));
    if (!wall && straight && !flat) {
      // zlom hrany: díl je zkosený, bez natočení by se zkosily i kameny. Řady vedou podél přední hrany, příčné spáry kolmo k ní
      // a deska na zlomu je říznutá klínem. Posun podle vzdálenosti od vody drží spáry spojité i mezi pásy téhož úseku.
      const l = Math.hypot(front[0], front[1], front[2]), t = [front[0] / l, front[1] / l, front[2] / l].map((c) => c * Math.sign(front[3] || 1)), h = Math.hypot(nx, ny, nz);
      const c = [(ny * t[2] - nz * t[1]) / h, (nz * t[0] - nx * t[2]) / h, (nx * t[1] - ny * t[0]) / h];
      const on = (v: number[], w: number[]): number => v[0] * w[0] + v[1] * w[1] + v[2] * w[2];
      const sides = [d(i, i + 3), d(i + 1, i + 2)], deep = on(sides[0], c) + on(sides[1], c), sign = deep * sides[0][4] < 0 ? -1 : 1;
      if (l > 0.05 && Math.abs(sides[0][4]) > 1e-4 && sides.some((v) => Math.abs(on(v, t)) > MITRE * Math.abs(on(v, c)))) {
        const own = nearest(l / Math.abs(front[3] || 1)), unit = Math.abs(deep) / 2 / Math.abs(sides[0][4]), y0 = U[i * 2 + 1] * unit, lean = y0 * on(sides[0], t) / (on(sides[0], c) * sign || 1);
        const at = [0, 1, 2, 3].map((k) => { const v = d(i, i + k); return [on(v, t), on(v, c) * sign]; });
        const x0 = Math.min(...at.map((v) => v[0])), start = U[i * 2] * own + lean, from = start - Math.floor((start + x0) / WRAP) * WRAP;
        at.forEach(([x, y], k) => out.set([from + x, y0 + y, x - x0, 1], (i + k) * 4));
        continue;
      }
      // náplavka na ohybu: zadní hrana dílu je mnohem delší nebo kratší než přední a kameny by se roztáhly do prken.
      // Platí skutečné metry v rovině delší hrany, stejně jako u koruny
      const [a, b] = [front, back].map((s) => Math.hypot(s[0], s[1], s[2])), du = Math.abs(front[3]) || 1, fit = (m: number): number => Math.abs(Math.log(m / du / nearest(m / du)));
      const own = nearest((fit(a) <= fit(b) ? a : b) / du), want = own * du;
      if (!flat && (Math.max(a, b) > want * 1.1 || Math.min(a, b) < want * 0.9)) {
        const s = b > a ? back : front, l = Math.max(a, b), t = [s[0] / l, s[1] / l, s[2] / l].map((c) => c * Math.sign(front[3] || 1)), h = Math.hypot(nx, ny, nz);
        const c = [(ny * t[2] - nz * t[1]) / h, (nz * t[0] - nx * t[2]) / h, (nx * t[1] - ny * t[0]) / h], side = [0, 1, 2].reduce((m, k) => m + (d(i, i + 3)[k] + d(i + 1, i + 2)[k]) * c[k], 0) * d(i, i + 3)[4] < 0 ? -1 : 1;
        const at = [0, 1, 2, 3].map((k) => { const v = d(i, i + k); return [v[0] * t[0] + v[1] * t[1] + v[2] * t[2], (v[0] * c[0] + v[1] * c[1] + v[2] * c[2]) * side]; });
        const x0 = Math.min(...at.map((v) => v[0])), start = U[i * 2] * own, from = start - Math.floor((start + x0) / WRAP) * WRAP;
        at.forEach(([x, y], k) => out.set([from + x, U[i * 2 + 1] * own + y, x - x0, 1], (i + k) * 4));
        continue;
      }
      if (!flat) scale = own;
    }
    const x = [0, 1, 2, 3].map((k) => U[(i + k) * 2] * scale), x0 = Math.min(...x), base = Math.floor(x0 / WRAP) * WRAP;
    // totéž u zdi v ostrém ohybu: díl je delší než jeho staničení
    if (wall && Math.abs(along / scale - 1) > 0.1) for (let k = 0; k < 4; k++) x[k] = x0 + (x[k] - x0) * along / scale;
    for (let k = 0; k < 4; k++) {
      const v = U[(i + k) * 2 + 1];
      let unit = wall ? 1 : flat ? across : scale;
      if (!wall && !flat && Math.abs(across / scale - 1) > 0.2) {
        // koruna zdi má napříč jiné měřítko než podél; délka hrany na tomto konci drží spáry spojité i do dalšího úseku.
        // Vějíř na ohybu má souřadnice natočené a boční hranu šikmou, tam platí jediné měřítko celého dílu.
        const s = k === 0 || k === 3 ? d(i, i + 3) : d(i + 1, i + 2);
        unit = straight && Math.abs(s[4]) > 1e-4 ? Math.hypot(s[0], s[1], s[2]) / Math.abs(s[4]) : across;
      }
      out.set([x[k] - base, v * unit, x[k] - x0, wall ? 2 : 1], (i + k) * 4);
    }
  }
  geo.setAttribute('aQuay', new THREE.BufferAttribute(out, 4));
}

/** upraví hotový materiál nábřeží (sníh a lampy už má) */
export function quayMaterial(mat: THREE.MeshStandardMaterial, stones: THREE.Texture | THREE.IUniform<THREE.Texture | null>): THREE.MeshStandardMaterial {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uGnd = 'value' in stones ? stones : { value: stones };
    const put = (from: string, to: string): void => {
      if (!sh.fragmentShader.includes(from)) throw new Error(`Nábřeží Ultra: v shaderu chybí ${from}`);
      sh.fragmentShader = sh.fragmentShader.replace(from, () => to);
    };
    const at = '#include <begin_vertex>';
    if (!sh.vertexShader.includes(at)) throw new Error(`Nábřeží Ultra: v shaderu chybí ${at}`);
    sh.vertexShader = sh.vertexShader.replace(at, `${at}\nvQuay = aQuay;`).replace('void main() {', 'attribute vec4 aQuay; varying vec4 vQuay;\nvoid main() {');
    put('void main() {', `varying vec4 vQuay;\n${groundGlsl.common}\nvoid main() {`);
    put('#include <map_fragment>', surface);
    put('#include <normal_fragment_maps>', normal);
    put('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (quayStone) roughnessFactor = 0.86;');
    // na náplavce a korunách zdí leží stejně udusaný sníh jako na zemi a lampy ho nepřepálí
    put('vec3(0.84, 0.865, 0.91)', 'vec3(0.552, 0.568, 0.597) * (0.84 + 0.32 * (quayStone ? ugNoise(vMapUv * 1.7) : 0.5))');
    put('#include <emissivemap_fragment>', `${snowTame('uSnowTop * smoothstep(0.3, 0.62, dot(normal, viewMatrix[1].xyz))')}\n#include <emissivemap_fragment>`);
  };
  mat.customProgramCacheKey = () => `${key}|ultra-nabrezi`;
  return mat;
}

export interface QuayKit { mat: THREE.MeshStandardMaterial; metres: typeof quayMetres; release: () => void }

let quayTooMuch = false;

/**
 * Stáhne kámen, přeloží program předem a vrátí materiál s výpočtem souřadnic.
 * Při `failed` se nábřeží pro tuto relaci vzdá natrvalo a vrátí `null` bez dalších pokusů.
 * Při `pending` (překlad jen nestihl čekání) nebo chybě stahování uvolní materiál i držení
 * a vyhodí chybu, aby `UltraMode` pokus zopakoval po backoffu.
 */
export async function loadQuay(make: () => THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry | undefined, scene: THREE.Object3D): Promise<QuayKit | null> {
  if (quayTooMuch) return null;
  const { release } = await acquireGroundStack();
  let mat: THREE.MeshStandardMaterial | undefined;
  try {
    mat = quayMaterial(make(), groundUniform);
    const status = await prepareUltraStatus(geometry, [mat], scene);
    if (status === 'failed') {
      quayTooMuch = true;
      console.warn('Ultra: podrobné nábřeží grafická karta neunese, zůstává běžné.');
      mat.dispose();
      release();
      return null;
    }
    if (status === 'pending') throw new Error('Nábřeží Ultra: překlad shaderu zatím není hotový.');
    return { mat, metres: quayMetres, release };
  } catch (e) {
    mat?.dispose();
    release();
    throw e;
  }
}
