// Materiály postav Ultra: kůže s prosvítáním a póry, látka s vazbou a chloupky na hraně, vlasy, oči. Všechny vycházejí
// z MeshStandardMaterial (stejné světlo, stíny, mlha a pouliční lampy jako zbytek města) a barvy berou z palety postavy.
import { bibColor, BIB_PARS, bibUniforms, type BibCut } from './ultraBib';
import * as THREE from 'three';
import { HEM_BAND, HOODIE_ROWS } from './ultraLook';
import { CABIN_GLSL } from '../cabinGlsl';
import { applyLampLight } from '../../world/lampLight';
import { nightOnly } from '../../world/nightVariant';
import { PALETTE_SIZE, PART } from '../rig';
import { BONE } from '../../player/avatarPose';
import type { TankCut } from './ultraAssets';
import { bodyCaches } from './ultraBuild';
import { ultraBone } from './ultraRig';
import { EAR_SIDES, earPlanes, type EarOutline } from './ultraScalp';
import type { Fabric, Pattern, Shoes, SwimStyle, Wear } from '../wear';
import type { CastleUniform } from './ultraGearLook';

const PALETTE_VERTEX = `
attribute vec4 aMeta;
uniform vec3 uAvatarPal[${PALETTE_SIZE}];
varying vec3 vPal;
varying float vPart;`;

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
type Uniforms = Record<string, THREE.IUniform>;

function patch(m: THREE.MeshStandardMaterial, key: string, uniforms: Uniforms, edit: (sh: Shader) => void): void {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>' + PALETTE_VERTEX)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPal = uAvatarPal[int(aMeta.x + 0.5)]; vPart = aMeta.x;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPal;\nvarying float vPart;');
    edit(sh);
  };
  m.customProgramCacheKey = () => key;
  applyLampLight(m, 'object');
}

/**
 * Objevení přes tečkovanou masku a pohled z první osoby; `fade` a `first` sdílí všechny díly postavy. V první osobě zůstanou
 * paže a nohy, hlava a hrudník se nekreslí a pas se stáhne do bodu páteře (`first.xyz`), aby shora nebylo vidět dovnitř.
 * `first.arm` = rameno (x, y) a směr nadloktí v klidové póze.
 */
export type FirstPersonCut = THREE.IUniform<THREE.Vector4> & { arm: THREE.IUniform<THREE.Vector4> };
export function fadeMaterial(m: THREE.MeshStandardMaterial, fade: THREE.IUniform<number>, first: FirstPersonCut, cabin: THREE.IUniform<THREE.Vector2>): void {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, renderer) => {
    before.call(m, sh, renderer);
    sh.uniforms.uFade = fade; sh.uniforms.uCabin = cabin; sh.uniforms.uFirst = first; sh.uniforms.uArm = first.arm;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uFirst, uArm;\nvarying float vOwn;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  vOwn = 1.0;
  #ifdef USE_SKINNING
  if (uFirst.w > 0.0) {
    float arm = 0.0, leg = 0.0;
    for (int i = 0; i < 4; i++) {
      float b = skinIndex[i];
      if ((b > ${BONE.HEAD}.5 && b < ${BONE.R_FOREARM}.5) || (b > ${ultraBone('R_EYE')}.5 && b < ${ultraBone('R_ELBOW_HALF')}.5) || (b > ${ultraBone('R_KNEE_HALF')}.5 && b < ${ultraBone('R_THUMB')}.5) || b > ${ultraBone('R_TOES')}.5) arm += skinWeight[i];
      else if (b < ${BONE.SPINE}.5 || (b > ${BONE.R_FOREARM}.5 && b < ${BONE.R_FOOT}.5) || b > ${ultraBone('R_ELBOW_HALF')}.5) leg += skinWeight[i];
    }
    // paže končí řezem kolmo na nadloktí kus pod ramenem; hranice podle vah kostí by byla roztřepená po trojúhelnících
    float down = dot(vec2(abs(position.x), position.y) - uArm.xy, uArm.zw);
    vOwn = max(leg, min(clamp((down - 0.05) * 50.0 + 0.5, 0.0, 1.0), arm * 2.0));
    // při předklonu k pultu je řez před očima: rameno ustoupí za pohled a dolů, loket a předloktí zůstanou na místě
    float back = clamp(1.0 - down / 0.24, 0.0, 1.0);
    mvPosition.yz += vec2(-0.24, 0.3) * back * back * clamp(arm * 2.0, 0.0, 1.0) * (1.0 - leg);
    gl_Position = projectionMatrix * mvPosition;
  }
  #endif`)
      .replace('#include <skinning_vertex>', `#ifdef USE_SKINNING
  if (uFirst.w > 0.0) {
    float waist = 0.0;
    for (int i = 0; i < 4; i++) if (abs(skinIndex[i] - ${BONE.SPINE}.0) < 0.5) waist += skinWeight[i];
    transformed = mix(transformed, uFirst.xyz, smoothstep(0.2, 0.7, waist));
  }
  #endif
  #include <skinning_vertex>`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFade;\nuniform vec2 uCabin;\nuniform vec4 uFirst;\nvarying float vOwn;' + nightOnly('uniform vec3 uLampK;'))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + CABIN_GLSL('uCabin.x', 'uCabin.y'))
      // řidič vidí v noci vlastní paže ve stínu kabiny jako palubní desku, zvenku se nemění
      .replace('#include <opaque_fragment>', nightOnly('if (uFirst.w > 0.0) outgoingLight *= 1.0 - 0.6 * uCabin.y * (1.0 - uCabin.x) * min(uLampK.x, 1.0);') + '#include <opaque_fragment>')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  if (vOwn < 0.5) discard;
  if (uFade < 1.0 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= uFade) discard;`);
  };
  m.customProgramCacheKey = () => key + '-fade';
}

/** dlaždice normál počítané za běhu z výškové funkce (vazba látky, póry): nic se nestahuje */
function heightTile(size: number, h: (x: number, y: number) => number, strength: number): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4), H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = h(x / size, y / size);
  const at = (x: number, y: number) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength, ny = (at(x, y - 1) - at(x, y + 1)) * strength, l = Math.hypot(nx, ny, 1), o = (y * size + x) * 4;
    d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = H[y * size + x] * 255;
  }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  t.userData.shared = true;
  t.needsUpdate = true;
  return t;
}

const TAU = Math.PI * 2;
let weave: THREE.DataTexture | null = null, pores: THREE.DataTexture | null = null;
/** keprová vazba: 16 × 16 nití */
function weaveTile(): THREE.DataTexture {
  return weave ??= heightTile(256, (x, y) => {
    const n = 16, a = Math.abs(Math.sin(x * n * Math.PI)), b = Math.abs(Math.sin(y * n * Math.PI));
    const over = (Math.floor(x * n) + Math.floor(y * n)) % 4 < 2;
    return over ? 0.35 + 0.65 * a * (0.6 + 0.4 * b) : 0.65 * b * (0.6 + 0.4 * a);
  }, 1.6);
}
/** póry a jemné rýhy: buněčný šum se zalomením na okrajích */
function poreTile(): THREE.DataTexture {
  if (pores) return pores;
  const n = 26, pt = Array.from({ length: n * n }, (_, i) => {
    const s = Math.sin(i * 127.1 + 3.7) * 43758.5453, t = Math.sin(i * 311.7 + 1.3) * 24634.6345;
    return [s - Math.floor(s), t - Math.floor(t)];
  });
  return pores = heightTile(256, (x, y) => {
    let d1 = 9, d2 = 9;
    const cx = Math.floor(x * n), cy = Math.floor(y * n);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const p = pt[((cy + j + n) % n) * n + ((cx + i + n) % n)];
      const d = Math.hypot(x * n - (cx + i + p[0]), y * n - (cy + j + p[1]));
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return Math.min(1, (d2 - d1) * 1.6) * 0.8 + 0.1 * Math.sin(x * TAU * 3) * Math.sin(y * TAU * 2);
  }, 1.2);
}

const NORMAL_DETAIL = (scale: string, k: string, tile: string) => `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
  mapN.xy *= normalScale;
  mapN.xy += (texture2D(${tile}, vNormalMapUv * ${scale}).xy * 2.0 - 1.0) * ${k};
  normal = normalize(tbn * mapN);
#endif`;

/** reflexní pruhy výstražného oděvu: výšky na trupu (nebo nohavicích) a na rukávech, svislé pásy přes ramena, `seam` = šev rukávu od osy (v klidové póze, metry) */
export interface Bands { body: readonly [number, number]; sleeve: readonly [number, number]; strap: number; shoulder: number; seam: number; /** žlutý lem pruhů */ trim?: boolean }

const REST_VARYING = '\nvarying vec3 vRest;\nvarying float vSleeve;';
const REST_VERTEX = `\n  vRest = position; vSleeve = abs(aMeta.x - ${PART.SLEEVE}.0) < 0.5 ? 1.0 : 0.0;`;

/** vzor košile a střih kalhot; u hráče a uniforem jednobarevná košile a džíny */
export interface ClothStyle { pattern: 'plain' | 'stripe' | 'check'; trousers: Wear['trousers'] }
/** záhyby rukávu od ramene k zápěstí (body v klidové póze) */
export interface SleeveFolds { shoulder: readonly number[]; hand: readonly number[] }
/** Košile zblízka: vzor, léga s knoflíky, náprsní kapsa a manžety. Výšky a body v klidové póze (m), `k` = výška postavy / 1,78 m. */
export interface ShirtCut { pattern: ClothStyle['pattern']; pocket: boolean; shoulder: readonly number[]; hand: readonly number[]; k: number }

/**
 * Pořadí pruhu košile v místě `p` klidové pózy; `n` = rozteč pruhů na trupu (m) a jejich počet kolem rukávu.
 * Na trupu běží svisle a rovnoběžně jako na střižených dílech, úhel kolem osy by je u krku sevřel do vějíře; pod paží se
 * rovina pruhů plynule stočí k boku, strany límce se počítají podél z. Rukáv je samostatný díl jako u skutečné košile:
 * pruhy jdou po jeho délce rovnoběžně s osou paže a na trup navazují švem (`shirtSeam`, m za švem kladně), který vede od ramene šikmo do podpaží.
 */
export const SHIRT_TURN = `
float shirtSeam(vec3 p) {
  float dy = (p.y - uArmTop.y) / uShirt.z, dx = (abs(p.x) - uArmTop.x) / uShirt.z;
  return uShirt.z * max(dx - 0.045 - 0.27 * max(dy, -0.13), -0.15 - dy);
}
float shirtTurn(vec3 p, float onArm, vec2 n) {
  float qx = abs(p.x) / uShirt.z, qz = abs(p.z - 0.01) / uShirt.z;
  float neck = step(uArmTop.y + 0.03 * uShirt.z, p.y) * step(sqrt(qx * qx + qz * qz), 0.08) * step(1.2 * qz, qx);
  float flank = smoothstep(0.07, 0.15, qx) * smoothstep(0.02, 0.12, (uArmTop.y - p.y) / uShirt.z);
  float body = mix(qx + flank * (0.11 - qz), qz, neck) / n.x;
  if (onArm < 0.5 || shirtSeam(p) < 0.0) return body;
  vec3 axis = normalize(uArmEnd - uArmTop), d = vec3(abs(p.x), p.yz) - uArmTop;
  d -= axis * dot(d, axis);
  return atan(d.z, dot(d, normalize(vec3(-axis.y, axis.x, 0.0)))) / 6.2831853 * n.y;
}`;
/** kreslí se v klidové póze, takže vzor drží na látce ve všech pózách; pruhy se vejdou kolem trupu i rukávu beze zbytku */
const SHIRT_COLOR = `{
    float onArm = step(0.5, vSleeve), px = max(fwidth(vRest.y) + fwidth(vRest.x), 1e-5);
    if (uShirt.x > 0.5) {
      float a = shirtTurn(vRest, onArm, uShirt.x > 1.5 ? vec2(0.027, 11.0) : vec2(0.0135, 22.0)), wa = min(fwidth(a), 1.0);
      // zdálky a na švu za zády vzor splyne do průměrné barvy
      float bar = mix(smoothstep(0.5 - wa, 0.5 + wa, abs(fract(a) - 0.5) * 2.0 + 0.2), 0.7, smoothstep(0.35, 0.8, wa));
      vec3 dark = base * 0.42 + vec3(0.004, 0.006, 0.012);
      if (uShirt.x > 1.5) {
        float b = vRest.y / 0.026, wb = min(fwidth(b), 1.0), row = mix(smoothstep(0.5 - wb, 0.5 + wb, abs(fract(b) - 0.5) * 2.0), 0.5, smoothstep(0.35, 0.8, wb));
        base = mix(dark, base, 0.5 * bar + 0.5 * row);
      } else base = mix(dark, base, bar);
      // šev rukávu, zblízka jako tenký stín
      base *= 1.0 - 0.4 * onArm * smoothstep(0.0016 + px, 0.0004, abs(shirtSeam(vRest))) * min(1.0, 0.002 / px);
    }
    // zdálky je nit tenčí než bod obrazu: úměrně zesvětlá
    float stitch = 0.0, thin = min(1.0, 0.0009 / px);
    if (onArm < 0.5 && vRest.z > 0.0) {
      // léga: prošití po stranách a knoflíky po 8,5 cm
      float ax = abs(vRest.x), thread = smoothstep(0.25, 0.4, abs(fract(vRest.y * 260.0) - 0.5) + px * 130.0);
      stitch = (1.0 - smoothstep(0.0004, 0.0009 + px, abs(ax - 0.0165))) * mix(0.6, 1.0, thread) * thin;
      vec2 bt = vec2(vRest.x, (fract((uArmTop.y - vRest.y) / 0.085) - 0.5) * 0.085) / 0.0056;
      float br = length(bt), bw = px / 0.0056;
      vec3 button = vec3(0.62, 0.6, 0.55) * (0.72 + 0.28 * smoothstep(0.55, 0.8, br)) * (1.0 - 0.75 * smoothstep(0.17, 0.1, length(abs(bt) - vec2(0.24))));
      dl = mix(dl, 1.0, smoothstep(0.017, 0.015, ax) * 0.6);
      base *= mix(1.0, 0.62, smoothstep(1.55, 1.0, length(bt + vec2(0.0, 0.25))));
      base = mix(base, button, smoothstep(1.0 + bw, 1.0 - bw, br));
      if (uShirt.y > 0.5) {
        // náprsní kapsa vlevo: okraj a širší záložka nahoře
        vec2 half2 = vec2(0.052, 0.062) * uShirt.z, q = vec2(vRest.x - 0.098 * uShirt.z, vRest.y - uArmTop.y + 0.165 * uShirt.z);
        float low = max(0.0, abs(q.x) - half2.x * 0.55) * step(q.y, 0.0) * 0.4;
        float box = max(abs(q.x) - half2.x, max(q.y - half2.y, -q.y - half2.y + low));
        float rim = 1.0 - smoothstep(0.0005, 0.0012 + px, abs(box)), hem = (1.0 - smoothstep(0.0004, 0.0009 + px, abs(q.y - half2.y + 0.02))) * step(box, 0.0);
        stitch = max(stitch, max(rim, hem * 0.7) * thin);
      }
    }
    // manžeta
    if (onArm > 0.5) stitch = max(stitch, (1.0 - smoothstep(0.0005, 0.0012 + px, abs(vRest.y - uArmEnd.y - 0.062 * uShirt.z))) * thin);
    base *= 1.0 - 0.4 * stitch;
  }`;

/** horní okraj manžety nad zápěstím v klidové póze (m) */
const CUFF = 0.062;
/** výška záhybů rukávu 0–1: šikmé vlny kolem paže, nejhustší u lokte a nad manžetou */
const FOLDS = `
#define CUFF ${CUFF}
uniform vec4 uSleeve;
uniform vec2 uSleeveZ;
float foldNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)), dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + vec2(1.0), vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
float sleeveFold(vec3 p) {
  float t = clamp((uSleeve.y - p.y) / (uSleeve.y - uSleeve.w), 0.0, 1.0), side = p.x < 0.0 ? 7.3 : 0.0;
  vec2 around = normalize(vec2(abs(p.x) - mix(uSleeve.x, uSleeve.z, t), p.z - mix(uSleeveZ.x, uSleeveZ.y, t)) + 1e-5);
  float s = t * 17.0 + 1.3 * around.y + side, n = foldNoise(vec2(s, 1.4 * around.x + side)) * 0.7 + foldNoise(vec2(s * 2.3 + around.x, 2.0 * around.y + side)) * 0.3;
  // úzké hřbety s mělkými údolími: měkké vlny vypadají jako nafouknutý rukáv; vršek je zaoblený, ve zlomu by normála skočila a u trupu dělala černé zuby
  n = mix(n, 1.0 - sqrt((2.0 * n - 1.0) * (2.0 * n - 1.0) + 0.03), 0.45);
  float amount = 0.5 + 0.7 * exp(-pow((t - 0.5) / 0.14, 2.0)) + 0.35 * smoothstep(0.68, 0.85, t);
  // k trupu přivrácená strana je hladší, záhyby se dělají venku
  amount *= mix(0.3, 1.0, smoothstep(-0.8, 0.3, around.x));
  // manžeta je pevná a hladká
  return mix(0.62, 0.5 + (n - 0.5) * min(1.15, amount) * smoothstep(0.0, 0.12, t), smoothstep(CUFF, CUFF + 0.006, p.y - uSleeve.w));
}`;

const FABRICS: readonly Fabric[] = ['cotton', 'knit', 'shell', 'puffer', 'denim', 'leather', 'wool', 'sweat'], PATTERNS: readonly Pattern[] = ['plain', 'stripe', 'check'], UNDER: readonly Wear['under']['kind'][] = ['tshirt', 'shirt', 'sweater', 'turtleneck'];
const ROUGH: Partial<Record<Fabric, number>> = { shell: 0.7, puffer: 0.74, leather: 0.52, wool: 0.95, knit: 0.94, sweat: 0.93 };
/** Svršek podle osobního stylu: látka a vzor, u rozepnuté bundy a kabátu i to, co je pod nimi. `k` = výška postavy / 1,78 m, `shoulder` = výška ramene. */
export interface WearCut { fabric: Fabric; pattern: Pattern; under?: Wear['under']; /** zapnuto: barva svršku i na vnitřním dílu, vpředu zip, u kabátu léga s knoflíky */ closed?: { color: THREE.Color; buttons: boolean; /** poloviční šířka rozevření zepředu, viz `frontGap` */ gap: number[]; /** kde končí klopy, viz `lapelTip` */ tip?: number }; /** bunda a kabát Ultra bez šály: klopy leží na předku a zapnuté se sejdou do V (`markLapels`) */ lapels?: boolean; /** mikina: zip místo kapuce přes hlavu a výška spodního lemu */ sweat?: { zip: boolean; hem: number }; k: number; shoulder: number }
/** řádky po 5 cm od ramen dolů */
const GAP_ROWS = 20, GAP_STEP = 0.05;
const gaps = new WeakMap<THREE.BufferGeometry, number[]>();
/** hrany trojúhelníků svršku vpředu, [x, výška, x, výška] */
function frontLines(g: THREE.BufferGeometry): number[] {
  const p = g.getAttribute('position'), meta = g.getAttribute('aMeta'), index = g.getIndex()!.array, out: number[] = [];
  for (let i = 0; i < index.length; i += 3) for (let c = 0; c < 3; c++) {
    const a = index[i + c], b = index[i + (c + 1) % 3];
    if (meta.getX(a) === PART.TOP && p.getZ(a) >= 0.03 && p.getZ(b) >= 0.03) out.push(p.getX(a), p.getY(a), p.getX(b), p.getY(b));
  }
  return out;
}
/** nejmenší |x| okraje svršku vlevo a vpravo vpředu, `down` metrů × `k` pod ramenem (řez hran vodorovnou rovinou; bez látky Infinity) */
export function frontEdge(g: THREE.BufferGeometry, shoulder: number, k: number, down: number, lines = frontLines(g)): [number, number] {
  const y = shoulder - down * k, edge: [number, number] = [Infinity, Infinity];
  for (let i = 0; i < lines.length; i += 4) {
    const ya = lines[i + 1] - y, yb = lines[i + 3] - y;
    if (ya * yb > 0 || ya === yb) continue;
    const x = lines[i] + (lines[i + 2] - lines[i]) * ya / (ya - yb), side = x < 0 ? 0 : 1;
    edge[side] = Math.min(edge[side], Math.abs(x));
  }
  return edge;
}
/** poloviční šířka rozevření bundy nebo kabátu vpředu po řádcích od výšky ramen; z ní shader oba okraje spojí */
export function frontGap(g: THREE.BufferGeometry, shoulder: number, k: number): number[] {
  let rows = gaps.get(g);
  if (rows) return rows;
  // širší strana rozhoduje, užší se jen víc překryje; pod lemem platí poslední řádek
  const lines = frontLines(g);
  // okolí řádku se počítá také: v pase dámského kabátu okraj uskočí mezi dvěma řádky
  rows = Array.from({ length: GAP_ROWS }, (_, r) => Math.max(0, ...[-0.025, -0.0125, 0, 0.0125, 0.025].flatMap((d) => frontEdge(g, shoulder, k, r * GAP_STEP + d, lines)).filter((x) => x < 0.11 * k)));
  for (let r = 0; r < GAP_ROWS; r++) if (!rows[r]) rows[r] = rows[r - 1] ?? 0.04 * k;
  gaps.set(g, rows);
  return rows;
}
const tips = new WeakMap<THREE.BufferGeometry, number>();
/** Kde klopy končí: vzdálenost špičky pod ramenem v násobku `k` (0 = svršek je nemá). Pod ní začíná řada knoflíků. */
export function lapelTip(g: THREE.BufferGeometry, shoulder: number, k: number): number {
  let tip = tips.get(g);
  if (tip !== undefined) return tip;
  const p = g.getAttribute('position'), meta = g.getAttribute('aMeta');
  tip = 0;
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0 && Math.abs(p.getX(i)) < 0.15 * k && Math.round(meta.getX(i)) === PART.DETAIL && meta.getW(i) > 0.5) tip = Math.max(tip, (shoulder - p.getY(i)) / k);
  tips.set(g, tip);
  return tip;
}
/** boční stěna klopy (normála ke středu a ne dopředu) ustoupí pod její líc, jinak by od světla odvrácená svítila jako šedomodrý proužek (m) */
const LAPEL_WALL = 0.006;
/**
 * Předek bundy a kabátu: zapnuté okraje se sejdou, ve výstřihu se vnitřní díl vysune do jejich roviny a klopy (`mark` > 0,5)
 * leží na předku. `at` = poloha, `turned` = normála stažené látky (nenormovaná). Totéž volá obraz (`clothMaterial`), stín
 * vsedě (`seatDepth`) i společný stín ve stoje (`ultraShade.ts`). Zápis po složkách, test ho překládá do JS.
 */
export const FRONT_SHIFT = `
uniform float uClosed;
uniform float uLapels;
uniform float uGap[${GAP_ROWS}];
uniform vec2 uWearAt;
void frontShift(vec3 p, vec3 n, float part, float mark, inout vec3 at, inout vec3 turned) {
  if ((uClosed < 0.5 && uLapels < 0.5) || p.z <= 0.0) return;
  float ax = abs(p.x), down = (uWearAt.y - p.y) / uWearAt.x, side = p.x < 0.0 ? -1.0 : 1.0, wide = ax / uWearAt.x;
  bool detail = abs(part - ${PART.DETAIL}.0) < 0.5, top = abs(part - ${PART.TOP}.0) < 0.5, lapel = uLapels > 0.5 && detail && mark > 0.5;
  if (uLapels > 0.5 && !lapel) {
    if (detail) {
      // vnitřní díl pod klopami ustoupí, aby předkem neprorážel; ve výstřihu se po zapnutí nahoře vysune do roviny okrajů
      float under = smoothstep(0.035, 0.055, wide) * smoothstep(0.02, 0.06, down), away = (n.z < 0.0 ? 0.012 : -0.012) * (1.0 - smoothstep(0.12, 0.16, wide));
      at += n * (uClosed > 0.5 ? mix(0.01 * (1.0 - smoothstep(0.02, 0.045, wide)) * (1.0 - smoothstep(0.02, 0.1, down)), away, max(under, smoothstep(0.12, 0.2, down))) : away * under * (1.0 - smoothstep(0.2, 0.26, down)));
    } else if (top) at.z -= 0.007 * uWearAt.x * smoothstep(0.09, 0.13, down) * (1.0 - smoothstep(0.16, 0.19, down)) * (1.0 - smoothstep(0.03, 0.055, wide)); // okraj předku by klopou prorazil
  }
  // vnitřní díl vyplní jen výstřih; níž ustoupí za předek, jinak by kolem zipu prosvítal (rub klopy má normálu dovnitř, i ten jde dozadu)
  if (uLapels < 0.5 && detail) at += n * mix(0.01 * smoothstep(0.045, 0.02, ax), (n.z < 0.0 ? 0.012 : -0.012) * smoothstep(0.16, 0.12, wide), smoothstep(0.12, 0.2, down));
  else if (uClosed > 0.5 && (lapel || top) && ax < 0.15 * uWearAt.x) {
    float row = clamp(down / ${GAP_STEP}, 0.0, ${GAP_ROWS - 1}.0 - 0.001), reach = 0.15 * uWearAt.x;
    int i = int(row);
    float gap = mix(uGap[i], uGap[i + 1], fract(row)) * smoothstep(0.1, 0.2, down);
    float pull = (reach + 0.006) / (reach - gap);
    at.x = side * (reach - (reach - ax) * pull);
    // klopy se drží předku a potkají se uprostřed; levý okraj předku jde přes pravý
    if (lapel) at.x = side * max(0.0, side * at.x);
    else at.z += side * 0.002 * smoothstep(gap + 0.04, gap, ax) * smoothstep(0.1, 0.2, down);
    if (uLapels > 0.5 && top) {
      // Látka předku natažená ke středu má plošší sklon a rozevření se po výšce mění: bez opravy je normála vedle typicky o 4–7°, s ní o 1–2°.
      // Klopy mají původní normálu, od skutečné se liší typicky o 2–5° a místy o 13°; přepočet jim nepomáhá, jsou přeložené a jejich konce se zastaví na středu.
      float slope = (uGap[i + 1] - uGap[i]) / (${GAP_STEP} * uWearAt.x) * smoothstep(0.1, 0.2, down);
      turned.x /= pull;
      turned.y -= turned.x * side * (reach - ax) * pull / (reach - gap) * slope;
    }
  }
  if (lapel) at.x += side * ${LAPEL_WALL} * uWearAt.x * smoothstep(0.3, 0.8, -side * n.x) * (1.0 - smoothstep(-0.1, 0.35, n.z)) * smoothstep(0.06, 0.1, down) * smoothstep(0.0, ${LAPEL_WALL} * uWearAt.x, side * at.x);
}`;
/** uniformy pro `FRONT_SHIFT`; `uLapels` = 0 bez klop, jinak 1 + `lapelTip`; bez střihu (stejnokroj, jiný svršek) nechá funkce látku být */
export const frontUniforms = (wear?: WearCut): Uniforms => ({
  uGap: { value: wear?.closed?.gap ?? new Array<number>(GAP_ROWS).fill(0) }, uLapels: { value: wear?.lapels ? 1 + (wear.closed?.tip ?? 0) : 0 },
  uClosed: { value: wear?.closed ? (wear.closed.buttons ? 2 : 1) : 0 }, uWearAt: { value: new THREE.Vector2(wear?.k ?? 1, wear?.shoulder ?? 0) },
});
/** posune předek ve vertex shaderu obrazu (`lit`: i normála a `vFrontX`) nebo stínu */
function frontVertex(sh: { vertexShader: string; uniforms: Uniforms }, wear: WearCut, lit: boolean): void {
  if (!lit) Object.assign(sh.uniforms, frontUniforms(wear));
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>${FRONT_SHIFT}${lit ? '\nvarying float vFrontX;\nvarying float vLapel;\nvarying vec3 vCoat;' : '\nattribute vec4 aMeta;'}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  { vec3 turned = normal; frontShift(position, normal, aMeta.x, aMeta.w, transformed, turned); }${lit ? `\n  vFrontX = transformed.x; vLapel = abs(aMeta.x - ${PART.DETAIL}.0) < 0.5 ? aMeta.w : 0.0; vCoat = uAvatarPal[${PART.TOP}];` : ''}`);
  if (lit) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  if (uLapels > 0.5) { vec3 moved = position; frontShift(position, normal, aMeta.x, aMeta.w, moved, objectNormal); objectNormal = normalize(objectNormal);
    // boční hrana předku a klop u rozevření hledí ke středu a od oblohy svítila šedomodře: normála se přikloní dopředu
    if (position.z > 0.0 && (abs(aMeta.x - ${PART.TOP}.0) < 0.5 || (abs(aMeta.x - ${PART.DETAIL}.0) < 0.5 && aMeta.w > 0.5)))
      objectNormal = normalize(mix(objectNormal, vec3(0.0, 0.0, 1.0), 0.85 * smoothstep(0.3, 0.8, (position.x < 0.0 ? 1.0 : -1.0) * objectNormal.x) * (1.0 - smoothstep(0.08, 0.11, abs(position.x) / uWearAt.x)))); }`);
  // Košile pod rozepnutým kabátem a bundou: okraj předku na ni kreslil tmavou linku stínu. Stín čte o kus blíž ke světlu;
  // větší `normalBias` světla by vzal i stín pod bradou na kůži.
  if (lit) sh.vertexShader = sh.vertexShader.replace('#include <shadowmap_vertex>', `#ifdef USE_SHADOWMAP
  if (uLapels > 0.5 && uClosed < 0.5 && position.z > 0.0 && abs(aMeta.x - ${PART.DETAIL}.0) < 0.5 && aMeta.w < 0.5)
    worldPosition.xyz += inverseTransformDirection(transformedNormal, viewMatrix) * 0.012;
#endif
#include <shadowmap_vertex>`);
}
/** Zapnutý svršek na procesoru (vodorovný posun předku a klop z `FRONT_SHIFT`), aby na něm ležel popruh tašky. Shodu s shaderem hlídá test. */
export function closedFront(g: THREE.BufferGeometry, shoulder: number, k: number): THREE.BufferGeometry {
  const gap = frontGap(g, shoulder, k), p = g.getAttribute('position'), n = g.getAttribute('normal'), meta = g.getAttribute('aMeta'), out = new Float32Array(p.count * 3), reach = 0.15 * k, smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(x), side = x < 0 ? -1 : 1, down = (shoulder - y) / k, part = Math.round(meta.getX(i)), lapel = part === PART.DETAIL && meta.getW(i) > 0.5;
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
    if (z <= 0 || ax >= reach || part !== PART.TOP && !lapel) continue;
    const row = THREE.MathUtils.clamp(down / GAP_STEP, 0, GAP_ROWS - 1.001), r = Math.floor(row), open = THREE.MathUtils.lerp(gap[r], gap[r + 1], row - r) * smooth(down, 0.1, 0.2);
    const near = reach - (reach - ax) * (reach + 0.006) / (reach - open);
    const x1 = lapel ? Math.max(0, near) : near, wall = LAPEL_WALL * k;
    out[i * 3] = side * (lapel ? x1 + wall * smooth(-side * n.getX(i), 0.3, 0.8) * (1 - smooth(n.getZ(i), -0.1, 0.35)) * smooth(down, 0.06, 0.1) * smooth(x1, 0, wall) : near);
  }
  const moved = new THREE.BufferGeometry().setIndex(g.getIndex());
  for (const [name, a] of Object.entries(g.attributes)) moved.setAttribute(name, a);
  return moved.setAttribute('position', new THREE.BufferAttribute(out, 3));
}
const WEAR_PARS = `
uniform vec4 uWear;
uniform vec3 uUnder;
uniform vec2 uWearAt;
uniform float uClosed;
uniform float uLapels;
varying float vFrontX;
varying float vLapel;
varying vec3 vCoat;
float relief = 0.0;
// pruhy 0/1 s podílem duty; tenčí než bod obrazu splynou do průměru
float wearBars(float a, float duty) {
  float w = min(fwidth(a), 1.0);
  return mix(smoothstep(duty - w, duty + w, abs(fract(a) - 0.5) * 2.0), 1.0 - duty, smoothstep(0.35, 0.8, w));
}
vec3 wearTone(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)) < 0.06 ? c + vec3(0.32, 0.31, 0.29) : c * 0.4; }`;
const WEAR_COLOR = `{
    float turn = atan(vRest.x, vRest.z) / 6.2831853, y = (uWearAt.y - vRest.y) / uWearAt.x;
    bool inner = uWear.y > -0.5 && abs(vPart - ${PART.DETAIL}.0) < 0.5;
    if (uClosed > 0.5) {
      if (abs(vPart - ${PART.DETAIL}.0) < 0.5) { base = uUnder; dl = mix(dl, 1.0, 0.85); }
      float px = max(fwidth(vFrontX), 1e-5), front = step(0.0, vRest.z) * (1.0 - step(0.5, vSleeve));
      // předek pod klopami nemá v předloze žádnou kresbu, jen černou plochu; po zapnutí je ve výstřihu vidět (límec a klopy jsou jiný díl a mají svou).
      // Klopy sevřené do V ho zakryjí až na škvíru u středu a stín předlohy pak lemuje jejich okraj.
      float bare = front * step(abs(vPart - ${PART.TOP}.0), 0.5) * (1.0 - smoothstep(0.3, 0.6, dt.r)) * (uLapels > 0.5 ? (1.0 - smoothstep(0.006, 0.011, abs(vFrontX) / uWearAt.x)) * (1.0 - smoothstep(0.17, 0.19, y)) : (1.0 - smoothstep(0.065, 0.08, abs(vRest.x) / uWearAt.x)) * (1.0 - smoothstep(0.225, 0.25, y))) * smoothstep(0.06, 0.08, y);
      dl = mix(dl, 1.0, bare); ultraAo = mix(ultraAo, 1.0, bare);
      if (uClosed > 1.5) {
        // překřížená léga a řada celých knoflíků od konce klop; u lemu se kabát rozevírá a zapnutý už není
        // s klopami leží první knoflík těsně pod jejich špičkou a jen na předku, na vnitřním dílu ve výstřihu by z něj zbyl černý klínek
        float row = uLapels > 0.5 ? y - (uLapels - 1.0) - 0.0125 + 0.0575 : y, sewn = uLapels > 0.5 ? step(0.0, row) * step(abs(vPart - ${PART.TOP}.0), 0.5) : step(0.115, y);
        // knoflíky jen na horní polovině (x > 0, viz frontShift), o kus od středu: na obou by se u lemu kreslily dva přes sebe
        float edge = abs(vFrontX - 0.034 * uWearAt.x), bt = length(vec2(vFrontX - 0.0045 * uWearAt.x, (fract(row / 0.115) - 0.5) * 0.115)) / 0.0105, bw = px / 0.0105;
        base *= 1.0 - 0.6 * front * min(1.0, 0.0022 / px) * (1.0 - smoothstep(0.001, 0.0022 + px, edge));
        base = mix(base, wearTone(base) * 0.6, front * sewn * step(0.0, vRest.x) * step(y, 0.575) * (1.0 - smoothstep(1.0 - bw, 1.0 + bw, bt)));
      } else {
        // zip s krycí lištou
        float ax = abs(vFrontX), teeth = 0.55 + 0.45 * wearBars(y / 0.004, 0.5);
        base *= 1.0 - 0.45 * front * min(1.0, 0.0016 / px) * (1.0 - smoothstep(0.0008, 0.0016 + px, abs(ax - 0.013)));
        base = mix(base, vec3(0.16, 0.16, 0.17) * teeth, front * min(1.0, 0.0032 / px) * (1.0 - smoothstep(0.0024, 0.0032 + px, ax)));
      }
    }
    // Obě vrstvy se spočítají všude a podmínka vybere: derivace v pruzích by pod ní nebyly na okraji klop definované.
    // límec s klopami (viz markLapels) patří bundě nebo kabátu, ne košili pod nimi
    if (inner && vLapel > 0.5) { inner = false; base = vCoat; dl = mix(dl, 1.0, 0.5); }
    vec3 outer = base;
    float worn = dl;
    if (uWear.y > -0.5) {
      // kresba předlohy (tenké proužky) se zahodí, zbude jen zastínění
      base = uUnder; dl = mix(dl, 1.0, 0.88);
      vec3 mark = wearTone(base);
      if (uWear.z > 1.5) {
        float rib = wearBars(vRest.x / (0.0062 * uWearAt.x), 0.45);
        base *= mix(0.9, 1.03, rib);
        if (uWear.y > 0.5) base = mix(base, mark, 1.0 - wearBars(y / 0.052, uWear.y > 1.5 ? 0.28 : 0.5));
      } else if (uWear.z > 0.5) {
        if (uWear.y > 0.5) base = mix(mark, base, 0.35 + 0.65 * wearBars(vRest.x / 0.0125, 0.3));
        if (uWear.y > 1.5) base = mix(mark, base, 0.4 + 0.6 * wearBars(y / 0.0125, 0.3));
        // léga a knoflíky
        float ax = abs(vRest.x), px = max(fwidth(vRest.x) + fwidth(vRest.y), 1e-5), thin = min(1.0, 0.0012 / px);
        base *= 1.0 - 0.35 * thin * (1.0 - smoothstep(0.0005, 0.0012 + px, abs(ax - 0.015)));
        float bt = length(vec2(vRest.x, (fract(y / 0.085) - 0.5) * 0.085)) / 0.0055, bw = px / 0.0055;
        base = mix(base, vec3(0.6, 0.58, 0.53), smoothstep(1.0 + bw, 1.0 - bw, bt));
      } else if (uWear.y > 0.5) base = mix(base, mark, uWear.y > 1.5 ? smoothstep(0.17, 0.165, y) : 1.0 - wearBars(y / 0.036, 0.42));
    }
    vec3 under = base;
    float underDl = dl;
    base = outer; dl = worn;
    if (uWear.x > 6.5) dl = mix(dl, 1.0, 0.6);
    else if (uWear.x > 5.5) {
      // vlněný kabát: jemný melír, bez sepraných míst bundy
      dl = mix(dl, 1.0, 0.45);
      base *= 0.93 + 0.14 * fract(sin(dot(floor(vNormalMapUv * 700.0), vec2(12.9898, 78.233))) * 43758.5453);
    } else if (uWear.x > 4.5) dl = mix(dl, 1.0, 0.25);
    else if (uWear.x > 3.5) base = mix(base, base * 1.35 + 0.012, 0.5 * wearBars((vRest.x + vRest.y) / 0.003, 0.5));
    else if (uWear.x > 2.5) {
      // péřovka: vodorovné komory, ve švech tmavší
      float baffle = y / 0.058, dome = sqrt(max(0.0, sin(fract(baffle) * 3.14159265)));
      float seen = 1.0 - smoothstep(0.25, 0.7, fwidth(baffle));
      dl = mix(dl, 1.0, 0.55);
      base *= mix(0.92, mix(0.5, 1.06, smoothstep(0.0, 0.62, dome)), seen);
      relief = 0.011 * dome * seen;
    } else if (uWear.x > 1.5) dl = mix(dl, 1.0, 0.35);
    else if (uWear.x > 0.5) {
      // svetr: žebra, u krku a na lemu hustší
      // na rukávu jdou žebra podél paže, proto se počítají úhlem kolem její osy
      float armT = clamp((uSleeve.y - vRest.y) / (uSleeve.y - uSleeve.w), 0.0, 1.0);
      float n = vSleeve > 0.5 ? atan(vRest.z - mix(uSleeveZ.x, uSleeveZ.y, armT), abs(vRest.x) - mix(uSleeve.x, uSleeve.z, armT)) / 6.2831853 * 34.0 : turn * 108.0;
      // zdálky žebra splynou dřív, než by z nich zbylo moaré v podobě kruhů, na rameni by se sbíhala do vějíře
      float clear = (1.0 - smoothstep(0.12, 0.34, fwidth(n))) * (vSleeve > 0.5 ? smoothstep(0.04, 0.2, armT) : smoothstep(0.03, 0.15, y)), rib = mix(0.58, wearBars(n, 0.42), clear);
      if (uWear.w > 0.5) base = mix(base, wearTone(base), (uWear.w > 1.5 ? smoothstep(0.1, 0.104, y) * smoothstep(0.2, 0.196, y) : 1.0 - wearBars(y / 0.055, 0.5)));
      base *= mix(0.76, 1.05, rib); dl = 1.0;
      // reliéf se počítá z rozdílů sousedních pixelů: pod osm pixelů na žebro by z něj zbyly nahodilé tmavé rýhy
      relief = 0.0012 * rib * clear * (1.0 - smoothstep(0.06, 0.12, fwidth(n)));
    } else if (uWear.w > 0.5) base = mix(base, wearTone(base), uWear.w > 1.5 ? smoothstep(0.105, 0.1, y) : 1.0 - wearBars(y / 0.034, 0.4));
    if (inner) { base = under; dl = underDl; relief = 0.0; }
  }`;

/**
 * Mikina: žebrovaný spodní lem a manžety, klokaní kapsa vpředu, zip, prošitý okraj kapuce a světlé šňůrky. Díly rozlišuje
 * `aMeta.w` (viz `HOODIE` v ultraHoodie.ts); kapuce a šňůrky nemají texturu košile.
 */
const SWEAT_PARS = '\nuniform vec2 uSweat;';
const SWEAT_COLOR = `float plain = 0.0;
  {
    // předloha je košile: její léga by uprostřed kreslila tmavý přerušovaný pruh
    plain = step(vPiece, 0.5) * step(0.0, vRest.z) * (1.0 - step(0.5, vSleeve)) * smoothstep(0.05, 0.036, abs(vRest.x) / uWearAt.x);
    dl = mix(dl, 1.0, plain); ultraAo = mix(ultraAo, 1.0, plain);
    float up = (vRest.y - uSweat.y) / uWearAt.x, px = max(fwidth(vRest.x) + fwidth(vRest.y), 1e-5) / uWearAt.x, ax = abs(vRest.x) / uWearAt.x;
    float body = step(vPiece, 0.5), trunk = body * (1.0 - step(0.5, vSleeve)), ahead = step(0.0, vRest.z), armT = clamp((uSleeve.y - vRest.y) / (uSleeve.y - uSleeve.w), 0.0, 1.0);
    float ribs = wearBars(mix(atan(vRest.x, vRest.z) * 27.0, atan(vRest.z - mix(uSleeveZ.x, uSleeveZ.y, armT), abs(vRest.x) - mix(uSleeve.x, uSleeve.z, armT)) * 7.0, step(0.5, vSleeve)), 0.45);
    float band = max(trunk * smoothstep(${HEM_BAND} + px, ${HEM_BAND} - px, up), body * step(0.5, vSleeve) * smoothstep(CUFF + px, CUFF - px, vRest.y - uSleeve.w));
    base *= mix(1.0, mix(0.7, 1.03, ribs), band);
    relief = max(relief, 0.0009 * ribs * band);
    // šev nad lemem
    base *= 1.0 - 0.45 * trunk * min(1.0, 0.002 / px) * (1.0 - smoothstep(0.001, 0.0022 + px, abs(up - ${HEM_BAND})));
    // klokaní kapsa: rovný vršek a šikmé průhmaty
    float pocket = max(up - 0.225, ax - mix(0.142, 0.082, clamp((up - 0.105) / 0.12, 0.0, 1.0))), on = trunk * ahead * step(${HEM_BAND}, up);
    base *= 1.0 - on * min(1.0, 0.0018 / px) * (0.5 * (1.0 - smoothstep(0.0008, 0.002 + px, abs(pocket))) + 0.22 * (1.0 - smoothstep(0.0004, 0.0012 + px, abs(pocket + 0.008))));
    base *= 1.0 - 0.22 * on * step(0.0, pocket) * smoothstep(0.014, 0.0, pocket) * smoothstep(0.075, 0.1, ax);
    float hood = step(0.5, vPiece) * step(vPiece, 1.5), rim = vNormalMapUv.y / 0.2 * ${HOODIE_ROWS}.0, rw = fwidth(rim);
    base *= 1.0 - 0.35 * hood * min(1.0, 0.12 / max(rw, 1e-4)) * (1.0 - smoothstep(0.05, 0.12 + rw, abs(rim - 4.1)));
    if (vPiece > 0.5) { dl = 1.0; ultraAo = mix(0.62, 1.0, smoothstep(0.6, 2.6, rim)); }
    float zipped = ahead * step(vPiece, 1.5) * (1.0 - step(0.5, vSleeve)) * uSweat.x, teeth = 0.55 + 0.45 * wearBars(up / 0.004, 0.5);
    base *= 1.0 - 0.4 * zipped * min(1.0, 0.0016 / px) * (1.0 - smoothstep(0.0008, 0.0016 + px, abs(ax - 0.012)));
    base = mix(base, vec3(0.2, 0.2, 0.21) * teeth, zipped * min(1.0, 0.0032 / px) * (1.0 - smoothstep(0.0024, 0.0032 + px, ax)));
    // přes hlavu: kapuce se vpředu překládá
    base *= 1.0 - 0.4 * hood * ahead * (1.0 - uSweat.x) * min(1.0, 0.002 / px) * (1.0 - smoothstep(0.001, 0.003 + px, abs(vRest.x / uWearAt.x - 0.012)));
    if (vPiece > 1.5) { base = mix(base, vec3(0.6, 0.59, 0.56), 0.8); ultraAo = 1.0; }
  }`;

/** boty: druh, výška ponožky v klidové póze (nad ní je holá noha) a výška postavy / 1,78 m */
export interface ShoeCut { kind: Exclude<Shoes, 'sandal'>; cut: number; k: number }
/** povrch bot: vazba, výška pórů a drsnost hladké kůže (u uniforem a hráče) */
export const BOOT = { weave: 14, bump: 0.1, rough: 0.48 } as const;
const SHOE_KINDS: readonly ShoeCut['kind'][] = ['leather', 'sneaker', 'boot', 'wellies'], SHOE_ROUGH = { leather: 0.48, sneaker: 0.82, boot: 0.66, wellies: 0.3 } as const;
/** derivace pro kresbu bot; ve spojené síti s nohavicemi je kresba pod podmínkou, derivace musí být před ní */
const SHOE_EDGE = `float shoePx = max(fwidth(vRest.y), 1e-5), laces = wearBarsS(vRest.z / uShoe.z / 0.0135, 0.45);`;
const SHOE_COLOR = `
  if (abs(vPart - ${PART.DETAIL}.0) < 0.5) {
    if (vRest.y > uShoe.y) discard;
    if (uShoe.x > 1.5) { base = vShoe; dl = 1.0; if (uShoe.x < 2.5) base *= 0.82; }
  }
  if (uShoe.x > 0.5) {
    float h = vRest.y / uShoe.z, px = shoePx;
    dl = mix(dl, 1.0, uShoe.x > 2.5 ? 0.9 : 0.6);
    if (uShoe.x < 1.5) {
      // tenisky: světlá gumová podrážka vytažená na svršek, tkaničky přes nárt
      float rubber = smoothstep(0.027 + px, 0.027 - px, h);
      base = mix(base, vec3(0.62, 0.61, 0.57), rubber);
      vec2 lace = vec2(abs(abs(vRest.x) - 0.103 * uShoe.z), vRest.z / uShoe.z);
      float bars = laces * smoothstep(0.021, 0.018, lace.x) * smoothstep(0.032, 0.037, lace.y) * smoothstep(0.112, 0.107, lace.y) * smoothstep(0.045, 0.052, h);
      base = mix(base, dot(vShoe, vec3(0.33)) > 0.4 ? vec3(0.42) : vec3(0.7, 0.69, 0.66), bars * 0.85);
    } else if (uShoe.x < 2.5) base *= mix(1.0, 0.35, smoothstep(0.02 + px, 0.02 - px, h));
    else base *= 1.0 - 0.4 * (1.0 - smoothstep(0.0015, 0.0025 + px, abs(h - 0.024)));
  }`;

/** sukně: rozšíření lemu, délka (1 = po kolena) a počet záhybů */
export const SKIRTS = { aline: [0.2, 1.0, 9], midi: [0.26, 1.42, 11] } as const;

/** výřez tílka (v JS `tankCover`); počítá se z tvaru před dosednutím průramků (`aCut`), stejný ve viditelném i stínovém průchodu */
const TANK_VARYING = '\nattribute vec4 aCut;\nvarying vec4 vTank;';
const TANK_CUT = `  float tx = abs(vTank.x), ty = (uTank.y - vTank.y) / uTank.w, armhole = 0.62 * uTank.x + 0.5 * uTank.z, reach = mix(armhole, 0.965 * uTank.x, pow(smoothstep(0.02, 0.19, ty), 1.4)) + 0.3 * uTank.x * smoothstep(0.15, 0.2, ty); // pod průramkem je bok celý
  float neck = armhole - uTank.z, scoop = vTank.z > 0.0 ? 0.1 : 0.02, bowl = (tx / neck) * (tx / neck);
  float cutArm = reach - tx, cutNeck = tx > neck ? 1.0 : ty - scoop * sqrt(max(0.0, 1.0 - bowl));
  // vnitřní strana rukávu leží blíž ose než okraj průramku, pozná se podle vah paže
  cutArm = min(cutArm, (0.5 - vTank.w) * 0.08);
  if (ty < 0.3 && cutArm < 0.0) discard;
  if (cutNeck < 0.0) discard;
`;
const tankUniform = (t: TankCut) => ({ value: new THREE.Vector4(t.shoulder[0], t.shoulder[1], t.strap * t.k, t.k) });
const tankDepths = new Map<string, THREE.MeshDepthMaterial>();
bodyCaches.push(tankDepths);
/** stín tílka: bez výřezu by na krk a ramena padal stín neviditelného trička; jeden materiál na tělo */
export function tankDepth(body: string, t: TankCut): THREE.MeshDepthMaterial {
  let m = tankDepths.get(body);
  if (m) return m;
  m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTank = tankUniform(t);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + TANK_VARYING).replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTank = aCut;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTank;\nuniform vec4 uTank;').replace('#include <map_fragment>', `#include <map_fragment>\n${TANK_CUT}`);
  };
  m.customProgramCacheKey = () => 'ultra-tank-depth';
  tankDepths.set(body, m);
  return m;
}

/**
 * Šos kabátu jde při chůzi za stehny jen zčásti. Vsedě by jím proto prošla: tehdy se jich drží celý a leží kousek nad nohavicí.
 * `coatLimb` = podíl stehna (i kosti v půli kyčle) na vrcholu, `coatWeight` = váhy kostí pro sed.
 */
const LAP = `
vec4 coatWeight; float coatLimb;
bool lapHalf(float i) { return abs(i - ${ultraBone('L_HIP_HALF')}.0) < 0.5 || abs(i - ${ultraBone('R_HIP_HALF')}.0) < 0.5; }
float lapLimb(float i) { return lapHalf(i) || abs(i - ${BONE.L_THIGH}.0) < 0.5 || abs(i - ${BONE.R_THIGH}.0) < 0.5 ? 1.0 : 0.0; }`;
const LAP_BONES = `
#ifdef USE_SKINNING
  vec4 limbs = vec4(lapLimb(skinIndex.x), lapLimb(skinIndex.y), lapLimb(skinIndex.z), lapLimb(skinIndex.w));
  coatLimb = clamp(dot(skinWeight, limbs), 0.0, 1.0);
  float lapped = mix(coatLimb, min(1.0, 3.0 * coatLimb), uLap);
  coatWeight = skinWeight * mix(vec4((1.0 - lapped) / max(1.0 - coatLimb, 1e-4)), vec4(lapped / max(coatLimb, 1e-4)), limbs);
  mat4 lapLeft = getBoneMatrix(${BONE.L_THIGH}.0), lapRight = getBoneMatrix(${BONE.R_THIGH}.0);
${['X', 'Y', 'Z', 'W'].map((c) => { const i = `skinIndex.${c.toLowerCase()}`; return `  mat4 boneMat${c} = getBoneMatrix(${i});
  if (lapHalf(${i})) boneMat${c} = boneMat${c} * (1.0 - uLap) + (abs(${i} - ${ultraBone('L_HIP_HALF')}.0) < 0.5 ? lapLeft : lapRight) * uLap;`; }).join('\n')}
#endif`;

const LAP_FOLD = `
  // v záhybu mezi trupem a stehnem se průměrem dvou otočení látka propadá dovnitř, proto se tam vyboulí
  float lapFold = min(1.0, 3.0 * coatLimb); lapFold *= 4.0 * (1.0 - lapFold);
  transformed += normal * uLap * (0.018 * coatLimb + 0.03 * lapFold * step(0.0, position.z));
  // šos visí v klidu 15 cm před osou stehna a po otočení by nad ním trčel jako deska: pod záhybem v klíně se zploští, mezi stehny se mírně propadne
  float lapDown = uLap * smoothstep(0.02, 0.2, (uLapHip.x + 0.02) / uLapHip.y - position.y / uLapHip.y), lapMid = 1.0 - smoothstep(0.02, 0.09, abs(position.x) / uLapHip.y);
  transformed.z = mix(transformed.z, transformed.z * 0.74 - 0.058 * uLapHip.y * lapMid * step(0.0, position.z), lapDown);`;
/** Látka zadního dílu v sedu kousek odstoupí dozadu, jinak by jí prosvítaly kalhoty. */
const LAP_BACK = `
#ifdef USE_SKINNING
  transformed.z -= uLap * smoothstep(0.02, -0.02, position.z) * 0.026 * uLapHip.y * smoothstep(0.14, 0.04, (uLapHip.x - position.y) / uLapHip.y) * smoothstep(0.0, 0.12, coatLimb);
#endif`;

/**
 * Šos kabátu vleže s nataženýma nohama: předek visí v klidu daleko před stehnem a po položení by nad ním trčel.
 * Klesne proto na stehno, z převisu zůstane desetina, aby se vrstvy neprolnuly. `aside` = vodorovně od osy stehna ven,
 * `side` a `top` = kam od osy sahá látka do strany a nahoru, `rests` 1 = leží. Skalární zápis, test ho překládá do JS.
 */
export const COAT_REST = `
void coatRest(inout vec3 p, vec3 hip, vec3 along, vec3 aside, float side, float top, float rests) {
  float s = (p.x - hip.x) * along.x + (p.y - hip.y) * along.y + (p.z - hip.z) * along.z;
  float lat = (p.x - hip.x) * aside.x + (p.z - hip.z) * aside.z;
  float f = clamp(abs(lat) / side, 0.0, 0.9);
  float roof = hip.y + s * along.y + top * sqrt(1.0 - f * f);
  float over = max(0.0, p.y - roof);
  p.y -= 0.9 * over * rests * smoothstep(-0.02, 0.12, s);
}`;

/** poloha kyčle v klidové póze, výška kyčlí nad sedákem a kam od osy stehna do strany sahá látka (m) */
export interface SeatCut { hip: readonly number[]; drop: number; side: number; /** kam od osy stehna sahá látka dopředu (m) */ top: number; /** sukně: lem se vsedě položí na tato stehna */ legs?: SkirtLegs }
/** délka stehna a jeho tvar u kyčle a u kolene: kam od osy sahá nahoru (vsedě), k druhé noze a ven (m) */
export interface SkirtLegs { len: number; near: [number, number, number]; far: [number, number, number] }
/**
 * Sukně vsedě: předek leží na stehnech, mezi nimi se prověsí až tam, kde se stehna dotýkají, a boky spadnou podél nich,
 * takže pod sukni není zepředu vidět. Delší sukně se přes kolena ohne dolů. `hip` = kyčel téže strany, `along` = směr
 * ke kolenu, `side` = 1 vlevo, −1 vpravo. Skalární zápis, test ho překládá do JS.
 */
export const SKIRT_DRAPE = `
void skirtDrape(inout vec3 p, float side, vec3 hip, vec3 along, float len, vec3 near, vec3 far, float sits) {
  float flat1 = max(0.001, sqrt(along.x * along.x + along.z * along.z));
  float s = (p.x - hip.x) * along.x + (p.y - hip.y) * along.y + (p.z - hip.z) * along.z;
  float hold = sits * smoothstep(0.12, 0.4, s / len);
  if (hold > 0.0) {
    float k = clamp((s / len - 0.25) / 0.55, 0.0, 1.0);
    float top = mix(near.x, far.x, k);
    float inner = mix(near.y, far.y, k);
    float outer = mix(near.z, far.z, k);
    float px = side * max(0.0, side * p.x);
    float lat = side * ((px - hip.x) * along.z - (p.z - hip.z) * along.x) / flat1;
    float up = p.y - hip.y - s * along.y;
    float wide = min(lat, outer + 0.008);
    float f = clamp(abs(wide) / (wide < 0.0 ? inner + 0.004 : outer + 0.008), 0.0, 1.0);
    // vnitřní strana stehna je plnější než elipsa
    float f4 = f * f * f * f;
    float round1 = wide < 0.0 ? sqrt(1.0 - f4 * f4) : sqrt(1.0 - f * f);
    float loose = 0.014 * (1.0 - smoothstep(0.45, 0.75, s / len));
    float lie = top - inner + inner * round1 + 0.008 * round1 + loose;
    // látka nad osou stehna nikdy neklesne do něj
    float over = mix(min(up, lie), lie, smoothstep(0.0, 0.4 * top, up));
    float reach = up > 0.0 ? len + 0.9 * inner : 0.9 * len;
    float far1 = min(s, reach);
    if (up > 0.0) over -= s - far1;
    float x = hip.x + along.x * far1 + side * along.z / flat1 * wide;
    p.x = mix(p.x, side * max(0.0, side * x), hold);
    p.y = mix(p.y, hip.y + along.y * far1 + over, hold);
    p.z = mix(p.z, hip.z + along.z * far1 - side * along.x / flat1 * wide, hold);
  }
}`;
/** díl pod středem lemu (`hangSkirtPanel`) visí vsedě mezi stehny až pod jejich osu */
export const SKIRT_PANEL = `
void skirtPanel(inout vec3 p, vec3 hip, vec3 along, float len, vec3 far, float hangs) {
  float s = (p.x - hip.x) * along.x + (p.y - hip.y) * along.y + (p.z - hip.z) * along.z;
  p.y = mix(p.y, min(p.y, hip.y + along.y * min(s, len) - 0.6 * far.x), hangs);
}`;
/**
 * Látka sukně vsedě leží na sedáku ve výšce `seat`. Na sedadle vyšším, než je sed postavy, klesají stehna ke kolenům
 * pod jeho rovinu: mez pak klesá s nimi, jinak by lem zůstal nahoře a stehna by jím prošla.
 */
export const SKIRT_SEAT = `
void skirtSeat(inout vec3 p, vec3 hip, vec3 along, float len, float seat, float sits) {
  float s = (p.x - hip.x) * along.x + (p.y - hip.y) * along.y + (p.z - hip.z) * along.z;
  float low = seat + min(0.0, along.y) * clamp(s, 0.0, len);
  p.y = mix(p.y, max(p.y, low - 0.05 * (low - p.y)), sits);
}`;
/**
 * Sukně při kroku je napnutá: vpředu i vzadu vede rovně od jednoho stehna k druhému. `x`, `z` = místo v klidové póze, `ahead` =
 * o kolik je v jeho výšce levé stehno před pravým, `leg` = osa nohy, `thick` = poloměr stehna (m). `share` = podíl levého a pravého stehna.
 * Čím delší krok, tím víc se látka opírá o vnitřní stranu přední nohy a od zadní odstává; vzadu naopak.
 */
export const SKIRT_TAUT = `
void skirtTaut(inout vec2 share, float x, float z, float ahead, float leg, float thick) {
  float lean = 0.5 * thick * ahead / sqrt(ahead * ahead + 4.0 * leg * leg);
  float middle = -lean * (2.0 * smoothstep(-0.05, 0.05, z) - 1.0);
  share.x = clamp(0.5 + (x - middle) / (2.0 * leg), 0.0, 1.0);
  share.x = mix(share.x, smoothstep(0.0, 1.0, share.x), 0.6);
  share.y = 1.0 - share.x;
}`;
/** první dvě kosti sukně jsou stehna (`tautSkirt`) */
const TAUT_BONES = `
#ifdef USE_SKINNING
  vec4 tautWeight = skinWeight;
  {
    mat4 tautL = bindMatrixInverse * getBoneMatrix(${BONE.L_THIGH}.0) * bindMatrix, tautR = bindMatrixInverse * getBoneMatrix(${BONE.R_THIGH}.0) * bindMatrix;
    vec2 share = vec2(0.5);
    skirtTaut(share, position.x, position.z, (tautR[1].z - tautL[1].z) * max(0.0, uSeat.x - position.y), uSeat.w, uSkirtNear.x);
    tautWeight.xy = share * (skinWeight.x + skinWeight.y);
  }
#endif
#include <skinbase_vertex>`;
/** šos kabátu: `sit` 1 = vsedě, kdy leží na stehnech; výška kyčle v klidové póze a výška postavy / 1,78 m */
export interface LapCut { sit: { value: number }; hip: number; k: number }
/**
 * Lem kabátu a bundy vsedě: zadek a boky se podle vah přetočí se stehny až pod sedák. Když jsou obě stehna
 * vodorovně, zůstane všechno pod úrovní sedáku ležet na něm; níž položené místo zůstává níž, aby se vrstvy neprolínaly.
 */
const LAP_HEM = `
#ifdef USE_SKINNING
  {
    float sleeve = 0.0;
    for (int i = 0; i < 4; i++) { int b = int(skinIndex[i] + 0.5); if (b == ${BONE.L_UPPER_ARM} || b == ${BONE.L_FOREARM} || b == ${BONE.R_UPPER_ARM} || b == ${BONE.R_FOREARM} || b == ${ultraBone('L_ELBOW_HALF')} || b == ${ultraBone('R_ELBOW_HALF')} || b >= ${ultraBone('L_HAND')}) sleeve += skinWeight[i]; }
    mat4 legL = bindMatrixInverse * getBoneMatrix(${BONE.L_THIGH}.0) * bindMatrix, legR = bindMatrixInverse * getBoneMatrix(${BONE.R_THIGH}.0) * bindMatrix;
    float sits = smoothstep(0.7, 0.45, max(abs(legL[1].y), abs(legR[1].y))) * (1.0 - smoothstep(0.1, 0.4, sleeve)), out1 = sign(position.x);
    // svislé stehno nemá stranu, normála by byla NaN; stojící navíc nic nepočítají
    if (sits > 0.0) {
      // co přesahuje stehno do strany, ohne se přes něj dolů
      mat4 leg = position.x > 0.0 ? legL : legR;
      vec3 hip = (leg * vec4(out1 * uSeat.w, uSeat.x, uSeat.y, 1.0)).xyz, along = -leg[1].xyz, from = transformed - hip;
      vec3 aside = normalize(vec3(along.z, 0.0, -along.x)) * out1;
      float past = max(0.0, dot(from, aside) - uSeatSide) * sits * smoothstep(uSeat.x + 0.05, uSeat.x, position.y) * smoothstep(-0.02, 0.05, dot(from, along));
      transformed -= aside * past;
      transformed.y -= past;
      #ifdef COAT_LAP
        coatRest(transformed, hip, along, aside, uSeatSide, uLapTop, sits * (1.0 - uLap));
      #endif
      #ifdef SKIRT_LEGS
        float own = position.x < 0.0 ? -1.0 : 1.0;
        // vleže na zádech leží nohy v ose trupu jako vestoje: sukně zůstane střižená, na stehna se nepokládá
        float upright = smoothstep(0.25, 0.55, (bindMatrixInverse * getBoneMatrix(${BONE.CHEST}.0) * bindMatrix)[1].y);
        mat4 legOwn = own > 0.0 ? legL : legR;
        vec3 hipOwn = (legOwn * vec4(own * uSeat.w, uSeat.x, uSeat.y, 1.0)).xyz, alongOwn = normalize(-legOwn[1].xyz);
        skirtDrape(transformed, own, hipOwn, alongOwn, uSkirtLen, uSkirtNear, uSkirtFar, sits * upright);
        skirtPanel(transformed, hipOwn, alongOwn, uSkirtLen, uSkirtFar, aHang * sits * upright);
      #endif
      float seat = (bindMatrixInverse * getBoneMatrix(${BONE.PELVIS}.0) * bindMatrix * vec4(0.0, uSeat.x, uSeat.y, 1.0)).y - uSeat.z + 0.014;
      #ifdef SKIRT_LEGS
        skirtSeat(transformed, hipOwn, alongOwn, uSkirtLen, seat, sits);
      #else
        transformed.y = mix(transformed.y, max(transformed.y, seat - 0.05 * (seat - transformed.y)), sits);
      #endif
    }
  }
#endif`;

const reweigh = (weight: string, chunk: string) => `#define skinWeight ${weight}\n#include <${chunk}>\n#undef skinWeight`;
/** úprava vertex shaderu svršku vsedě; stejná pro obraz i pro stín, jinak by na položený lem padal stín původního tvaru */
function seatVertex(sh: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, seat: SeatCut, lap?: LapCut): void {
  sh.uniforms.uSeat = { value: new THREE.Vector4(seat.hip[1], seat.hip[2], seat.drop, Math.abs(seat.hip[0])) };
  sh.uniforms.uSeatSide = { value: seat.side };
  if (lap) {
    sh.uniforms.uLap = lap.sit; sh.uniforms.uLapHip = { value: new THREE.Vector2(lap.hip, lap.k) }; sh.uniforms.uLapTop = { value: seat.top };
    // váhy se vymění makrem: samotný `#include` musí zůstat, hledá ho ještě `fadeMaterial`
    const coat = (chunk: string) => reweigh('coatWeight', chunk);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n#define COAT_LAP\nuniform float uLap;\nuniform float uLapTop;\nuniform vec2 uLapHip;' + LAP + COAT_REST)
      .replace('#include <skinbase_vertex>', LAP_BONES).replace('#include <skinnormal_vertex>', coat('skinnormal_vertex')).replace('#include <skinning_vertex>', coat('skinning_vertex') + LAP_BACK)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${LAP_FOLD}`);
  }
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uSeat;\nuniform float uSeatSide;');
  if (seat.legs) {
    sh.uniforms.uSkirtLen = { value: seat.legs.len }; sh.uniforms.uSkirtNear = { value: new THREE.Vector3(...seat.legs.near) }; sh.uniforms.uSkirtFar = { value: new THREE.Vector3(...seat.legs.far) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n#define SKIRT_LEGS\nuniform float uSkirtLen;\nuniform vec3 uSkirtNear;\nuniform vec3 uSkirtFar;\nattribute float aHang;' + SKIRT_DRAPE + SKIRT_PANEL + SKIRT_SEAT + SKIRT_TAUT)
      .replace('#include <skinbase_vertex>', TAUT_BONES).replace('#include <skinnormal_vertex>', reweigh('tautWeight', 'skinnormal_vertex')).replace('#include <skinning_vertex>', reweigh('tautWeight', 'skinning_vertex'));
  }
  const at = lap ? LAP_BACK : seat.legs ? reweigh('tautWeight', 'skinning_vertex') : '#include <skinning_vertex>';
  sh.vertexShader = sh.vertexShader.replace(at, at + LAP_HEM);
}
/** stín kabátu, bundy a sukně; `lap` má každá postava vlastní, materiál tedy také. `front` = střih svršku, předek se posune jako v obraze. */
export function seatDepth(seat: SeatCut, lap?: LapCut, front?: WearCut): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => { if (front) frontVertex(sh, front, false); seatVertex(sh, seat, lap); };
  m.customProgramCacheKey = () => `ultra-seat-depth${lap ? '-lap' : ''}${seat.legs ? '-legs' : ''}${front ? '-front' : ''}`;
  return m;
}

/** šála: výška ramene a výška postavy / 1,78 m */
export interface HangCut { y: number; k: number }
/** Cíp šály visí kousek před oděvem. Vleže na zádech se spustí na hruď o `aGap` (viz `layScarf`), jinak by z ní trčel do vzduchu. */
function hangVertex(sh: { vertexShader: string }): void {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uHang;\nattribute float aGap;').replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    float rests = 0.0;
    #ifdef USE_SKINNING
      rests = smoothstep(0.35, 0.8, (bindMatrixInverse * getBoneMatrix(${BONE.CHEST}.0) * bindMatrix)[2].y);
    #endif
    transformed.xz += normalize(vec2(position.x * 0.5, position.z + 1e-4)) * 0.02 * uHang.y * smoothstep(uHang.x + 0.05 * uHang.y, uHang.x - 0.05 * uHang.y, position.y) * (1.0 - rests);
    transformed.z -= aGap * rests;
  }`);
}
/** stín šály se stejným posunem, jinak by na ležící cíp padal stín z místa nad ním */
export function hangDepth(hang: HangCut): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => { sh.uniforms.uHang = { value: new THREE.Vector2(hang.y, hang.k) }; hangVertex(sh); };
  m.customProgramCacheKey = () => 'ultra-hang-depth';
  return m;
}

/** látka a kůže bot: barva palety × detail textury, zastínění v záhybech, vazba, světlejší chloupky na obrysu */
export function clothMaterial(palette: THREE.Color[], detail: THREE.Texture, normal: THREE.Texture, opts: { weave: number; bump: number; leather?: boolean; plain?: boolean; detail?: number; bands?: Bands; shirt?: ShirtCut; wear?: WearCut; folds?: SleeveFolds; shoe?: ShoeCut; skirt?: { top: number; style: Wear['skirt'] }; /** tílko: výřez ramen a krku */ tank?: TankCut; /** šála: pod výškou `y` visí před oděvem */ hang?: { y: number; k: number }; /** startovní číslo */ bib?: BibCut; /** drobný potisk */ print?: { color: number; k: number }; /** volné nohavice */ loose?: { from: number; leg: number; wide: number }; /** boty spojené s nohavicemi do jedné sítě (`mergeParts`, boty jsou díl 1) */ boots?: { detail: THREE.Texture; normal: THREE.Texture; shoe?: ShoeCut }; /** holínky přes nohavice: pod výškou `y` barva gumy */ welly?: { y: number; color: number }; /** hladká sportovní látka: kresba švů a kapes džínů z normál skoro zmizí */ smooth?: boolean; /** pod rozepnutou bundou jednobarevné tmavé tričko (služební oděv) */ tee?: boolean; /** triko přes sukni, jejíž horní okraj je v téhle výšce: dole odstoupí, aby jím sukně neprosvítala */ over?: number; /** kabát, bunda a sukně: vsedě se lem ohne přes stehno a leží na sedáku */ seat?: SeatCut; /** šos kabátu; jen spolu se `seat` */ lap?: LapCut; /** světlejší rub: volný límec trička by ve zjednodušené postavě vypadal jako černý klín u krku */ lightBack?: boolean }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: opts.shoe ? SHOE_ROUGH[opts.shoe.kind] : opts.leather ? 0.48 : (opts.wear && ROUGH[opts.wear.fabric]) ?? 0.88, normalMap: normal, side: THREE.DoubleSide });
  m.normalScale.set(1, -1).multiplyScalar(opts.smooth ? 0.3 : 1);
  const bands = opts.bands, shirt = opts.shirt, folds = opts.folds, wear = opts.wear, sweat = opts.wear?.sweat, boots = opts.boots, shoe = boots?.shoe ?? opts.shoe, welly = opts.welly, skirt = opts.skirt?.style === 'pencil' ? undefined : opts.skirt, tank = opts.tank, print = opts.print, bib = opts.bib, loose = opts.loose, hang = opts.hang, rest = bands || boots || hang || skirt || tank || print || bib || loose || shirt || wear || shoe || welly || folds || opts.over !== undefined;
  patch(m, `ultra-cloth-${opts.leather ? 'leather' : 'weave'}${bands ? `-bands${bands.trim ? '-trim' : ''}` : ''}${shirt ? '-shirt' : ''}${wear ? '-wear' : ''}${sweat ? '-sweat' : ''}${folds ? '-folds' : ''}${opts.tee ? '-tee' : ''}${shoe ? '-shoe' : ''}${boots ? '-boots' : ''}${welly ? '-welly' : ''}${skirt ? '-skirt' : ''}${tank ? '-tank' : ''}${print ? '-print' : ''}${bib ? '-bib' : ''}${loose ? '-loose' : ''}${hang ? '-hang' : ''}${opts.over === undefined ? '' : '-over'}${opts.seat ? '-seat' : ''}${opts.seat?.legs ? '-legs' : ''}${opts.lap ? '-lap' : ''}${opts.lightBack ? '-back' : ''}`, {
    uOver: { value: opts.over ?? 0 },
    ...(boots && { uBootD: { value: boots.detail }, uBootN: { value: boots.normal }, uBootTile: { value: poreTile() }, uBootR: { value: boots.shoe ? SHOE_ROUGH[boots.shoe.kind] : BOOT.rough } }),
    ...(shoe && { uShoe: { value: new THREE.Vector3(SHOE_KINDS.indexOf(shoe.kind), shoe.cut, shoe.k) } }),
    ...(skirt && { uSkirt: { value: new THREE.Vector4(skirt.top, ...SKIRTS[skirt.style as 'aline' | 'midi']) } }),
    ...(hang && { uHang: { value: new THREE.Vector2(hang.y, hang.k) } }),
    ...(tank && { uTank: tankUniform(tank) }),
    ...(print && { uPrint: { value: new THREE.Color(print.color) }, uPrintK: { value: print.k } }),
    ...(bib && bibUniforms(bib)),
    ...(loose && { uLoose: { value: new THREE.Vector3(loose.from, loose.leg, loose.wide) } }),
    ...(welly && { uWelly: { value: new THREE.Color(welly.color) }, uWellyY: { value: welly.y } }),
    uAvatarPal: { value: palette }, uDetail: { value: detail }, uTile: { value: opts.leather ? poreTile() : weaveTile() },
    uTileK: { value: new THREE.Vector3(opts.weave, opts.bump, opts.plain ? 0.2 : opts.detail ?? 1) },
    ...(bands && { uBands: { value: new THREE.Vector4(...bands.body, ...bands.sleeve) }, uStrap: { value: new THREE.Vector3(bands.strap, bands.shoulder, bands.seam) } }),
    ...(wear && { uWear: { value: new THREE.Vector4(FABRICS.indexOf(wear.fabric), wear.under && !wear.closed ? PATTERNS.indexOf(wear.under.pattern) : -1, wear.under ? UNDER.indexOf(wear.under.kind) : 0, wear.under ? 0 : PATTERNS.indexOf(wear.pattern)) }, uUnder: { value: wear.closed?.color ?? new THREE.Color(wear.under?.color ?? 0) }, ...frontUniforms(wear) }),
    ...(sweat && { uSweat: { value: new THREE.Vector2(sweat.zip ? 1 : 0, sweat.hem) } }),
    ...(folds && { uSleeve: { value: new THREE.Vector4(folds.shoulder[0], folds.shoulder[1], folds.hand[0], folds.hand[1]) }, uSleeveZ: { value: new THREE.Vector2(folds.shoulder[2], folds.hand[2]) } }),
    ...(shirt && { uShirt: { value: new THREE.Vector3(['plain', 'stripe', 'check'].indexOf(shirt.pattern), shirt.pocket ? 1 : 0, shirt.k) }, uArmTop: { value: new THREE.Vector3(...shirt.shoulder) }, uArmEnd: { value: new THREE.Vector3(...shirt.hand) } }),
  }, (sh) => {
    if (bands) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTop;\nvarying vec3 vArm;' + REST_VARYING)
        .replace('#include <begin_vertex>', `#include <begin_vertex>${REST_VERTEX}
  vTop = uAvatarPal[${PART.TOP}]; vArm = uAvatarPal[${PART.SLEEVE}];`);
    } else if (rest) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + REST_VARYING + '\nuniform float uOver;').replace('#include <begin_vertex>', '#include <begin_vertex>' + REST_VERTEX + (opts.over === undefined ? '' : '\n  transformed += vec3(normal.x, 0.0, normal.z) * 0.012 * smoothstep(uOver + 0.04, uOver, position.y);'));
      // áčková a delší sukně: od boků dolů se rozšiřuje do měkkých záhybů
      if (hang) hangVertex(sh);
      if (tank) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + TANK_VARYING).replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTank = aCut;');
      if (skirt) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uSkirt;\nvarying float vPleat;').replace('#include <begin_vertex>', `#include <begin_vertex>
  float down = max(0.0, uSkirt.x - position.y), wide = clamp((down - 0.06) / 0.36, 0.0, 1.0), azi = atan(position.x, position.z), pleat = sin(azi * uSkirt.w);
  // vsedě by rozšíření stálo nad stehny jako tunel: látka si na ně lehne, do stran zůstane jen trochu volná
  float lie = 0.0;
  #ifdef USE_SKINNING
    lie = smoothstep(0.7, 0.45, max(abs((bindMatrixInverse * getBoneMatrix(${BONE.L_THIGH}.0) * bindMatrix)[1].y), abs((bindMatrixInverse * getBoneMatrix(${BONE.R_THIGH}.0) * bindMatrix)[1].y)));
  #endif
  transformed.xz *= 1.0 + (uSkirt.y * wide + 0.035 * pleat * wide) * vec2(1.0 - 0.7 * lie, 1.0 - lie);
  transformed.y -= max(0.0, down - 0.12) * (uSkirt.z - 1.0);
  vPleat = pleat * wide;`).replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  { float az0 = atan(position.x, position.z), w0 = clamp((uSkirt.x - position.y - 0.06) / 0.36, 0.0, 1.0); objectNormal = normalize(objectNormal + vec3(-cos(az0), 0.0, sin(az0)) * 0.45 * w0 * cos(az0 * uSkirt.w)); }`);
      if (loose) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uLoose;').replace('#include <begin_vertex>', `#include <begin_vertex>
  { float open = smoothstep(uLoose.x, uLoose.x - 0.5, position.y)${boots ? ' * step(aMeta.w, 0.5)' : ''}, leg = sign(position.x) * uLoose.y; transformed.x = leg + (position.x - leg) * (1.0 + uLoose.z * open * step(uLoose.y * 0.2, abs(position.x))); transformed.z *= 1.0 + uLoose.z * open; }`);
      // zapnutý svršek: okraje se vpředu sejdou, ve výstřihu se vnitřní díl vysune do jejich roviny
      if (wear) frontVertex(sh, wear, true);
      // zimní boty a holínky: holeň boty je silnější než ponožka
      if (shoe) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uShoe;\nvarying vec3 vShoe;').replace('#include <begin_vertex>', `#include <begin_vertex>\n  vShoe = uAvatarPal[${PART.SHOES}];\n  if (uShoe.x > 1.5 && uShoe.y > 1.0 && abs(aMeta.x - ${PART.DETAIL}.0) < 0.5) transformed += normal * (uShoe.x > 2.5 ? 0.013 : 0.009) * smoothstep(0.06, 0.11, position.y);`);
    }
    if (opts.seat) seatVertex(sh, opts.seat, opts.lap);
    if (boots || sweat) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vPiece;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPiece = aMeta.w;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uDetail;\nuniform sampler2D uTile;\nuniform vec3 uTileK;\nfloat ultraAo = 1.0;' + (boots ? '\nuniform sampler2D uBootD, uBootN, uBootTile;\nuniform float uBootR;' : '') + (boots || sweat ? '\nvarying float vPiece;' : '') + (bands ? '\nuniform vec4 uBands;\nuniform vec3 uStrap;\nvarying vec3 vTop;\nvarying vec3 vArm;\nfloat reflex = 0.0;' : '') + (rest ? REST_VARYING : '') + (bib ? BIB_PARS : '') + (folds ? FOLDS : '') + (wear ? WEAR_PARS : '') + (sweat ? SWEAT_PARS : '') + (shoe ? `\nuniform vec3 uShoe;\nvarying vec3 vShoe;\nfloat wearBarsS(float a, float duty) { float w = min(fwidth(a), 1.0); return mix(smoothstep(duty - w, duty + w, abs(fract(a) - 0.5) * 2.0), 1.0 - duty, smoothstep(0.35, 0.8, w)); }` : '') + (skirt ? '\nvarying float vPleat;' : '') + (tank ? '\nuniform vec4 uTank;\nvarying vec4 vTank;' : '') + (print ? '\nuniform vec3 uPrint;\nuniform float uPrintK;' : '') + (welly ? '\nuniform vec3 uWelly;\nuniform float uWellyY;\nfloat rubber = 0.0;' : '') + (shirt ? '\nuniform vec3 uShirt;\nuniform vec3 uArmTop;\nuniform vec3 uArmEnd;' + SHIRT_TURN : ''))
      .replace('#include <color_fragment>', `
  ${boots ? 'bool boot = vPiece > 0.5;\n  vec4 dt = boot ? texture2D(uBootD, vNormalMapUv) : texture2D(uDetail, vNormalMapUv);' : 'vec4 dt = texture2D(uDetail, vNormalMapUv);'}
  float dl = mix(1.0, dt.r * dt.r * 2.0, ${boots ? 'boot ? 1.0 : uTileK.z' : 'uTileK.z'});
  ultraAo = dt.g;
  vec3 base = vPal;
  ${bands ? `float torso = uStrap.y > 0.0 ? 1.0 : 0.0, side = vSleeve - 0.5;
  // nad podpažím vede šev svisle po rameni, níž podle dílu střihu
  if (torso > 0.5) side = mix(side, (abs(vRest.x) - uStrap.z + 0.04 * smoothstep(uStrap.y + 0.01, uStrap.y - 0.12, vRest.y)) * 20.0, smoothstep(uStrap.y - 0.17, uStrap.y - 0.13, vRest.y));
  float arm = clamp(side / max(fwidth(side), 1e-4) + 0.5, 0.0, 1.0);
  // hranice vesty a rukávu je šev, ne přechod barev
  if (torso > 0.5) base = mix(vTop, vArm, arm);
  vec2 rows = mix(uBands.xy, uBands.zw, arm);
  float across = min(abs(vRest.y - rows.x), abs(vRest.y - rows.y)), px = max(fwidth(vRest.y), 1e-5);
  reflex = 1.0 - smoothstep(0.023 - px, 0.023 + px, across);
  if (uStrap.x > 0.0 && vRest.y > uBands.x) reflex = max(reflex, (1.0 - arm) * (1.0 - smoothstep(0.019 - px, 0.019 + px, abs(abs(vRest.x) - uStrap.x))));
  ${bands.trim ? `float edge = smoothstep(0.012 - px, 0.012 + px, across);
  base = mix(base, mix(vec3(0.62, 0.64, 0.66), vec3(0.72, 0.7, 0.06), edge), reflex);` : 'base = mix(base, vec3(0.62, 0.64, 0.66), reflex);'}
  dl = mix(dl, 1.0, reflex * 0.7);` : ''}
  ${shirt ? SHIRT_COLOR : ''}
  ${wear ? WEAR_COLOR : ''}
  ${sweat ? SWEAT_COLOR : ''}
  ${shoe ? `${SHOE_EDGE}${boots ? `
  if (boot) {${SHOE_COLOR}\n  }` : SHOE_COLOR}` : ''}
  ${skirt ? 'base *= 0.92 + 0.12 * vPleat;' : ''}
  ${tank ? `// průramky a hlubší výstřih; okraj lemuje tmavší švový pásek
${TANK_CUT}  float hemAt = min(ty < 0.2 ? cutArm : 1.0, min(cutNeck, ty < scoop ? tx - neck + (tx < neck ? 1.0 : 0.0) : 1.0));
  base *= 1.0 - 0.25 * smoothstep(0.009, 0.007, hemAt);` : ''}
  ${print ? `{
    // drobné kvítky v nepravidelném rastru
    vec2 pp = vec2(atan(vRest.x, vRest.z) * 0.15, vRest.y) / (0.042 * uPrintK), cell = floor(pp);
    float h1 = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453), h2 = fract(h1 * 57.31);
    vec2 q = fract(pp) - 0.5 - (vec2(h1, h2) - 0.5) * 0.45;
    float petals = length(q) / (0.13 + 0.06 * abs(cos(atan(q.y, q.x) * 2.5 + h1 * 6.0))), pw = fwidth(pp.y) * 7.0;
    float far = smoothstep(0.25, 0.7, fwidth(pp.y));
    base = mix(base, uPrint, mix(smoothstep(1.0 + pw, 1.0 - pw, petals) * step(0.2, h2), 0.09, far) * step(vSleeve, 0.5));
    base = mix(base, vec3(0.5, 0.4, 0.12), smoothstep(0.38 + pw, 0.38 - pw, petals) * step(0.2, h2) * (1.0 - far) * step(vSleeve, 0.5));
  }` : ''}
  ${bib ? bibColor(wear ? 'vFrontX' : 'vRest.x') : ''}
  ${welly ? `float wp = max(fwidth(vRest.y), 1e-5);
  rubber = ${boots ? 'boot ? 0.0 : ' : ''}smoothstep(uWellyY + wp, uWellyY - wp, vRest.y);
  base = mix(base, uWelly * (1.0 - 0.35 * (1.0 - smoothstep(0.001, 0.002 + wp, abs(vRest.y - uWellyY + 0.018)))), rubber); dl = mix(dl, mix(dl, 1.0, 0.8), rubber);` : ''}
  ${opts.tee ? `if (abs(vPart - ${PART.DETAIL}.0) < 0.5) { base = vec3(0.016, 0.019, 0.027); dl = 1.0;${bands ? ' reflex = 0.0;' : ''} }` : ''}
  ${folds ? `float fold = vSleeve > 0.5 ? sleeveFold(vRest) : 0.5;
  base *= mix(0.55, 1.12, smoothstep(0.18, 0.72, fold));
  // derivace musí být mimo podmínku závislou na bodu, jinak nejsou definované (viz test shaderů)
  float up = vRest.y - uSleeve.w, near = max(fwidth(up), 1e-5);
  if (vSleeve > 0.5) {
    // šev a prošití manžety; zdálky splynou
    base *= 1.0 - min(1.0, 0.0022 / near) * (0.5 * (1.0 - smoothstep(0.0012, 0.0024 + near, abs(up - CUFF))) + 0.22 * (1.0 - smoothstep(0.0004, 0.001 + near, abs(up - CUFF + 0.007))));
  }` : ''}
  // seprané a prošlapané plochy ztrácejí sytost, tmavé švy ji drží
  vec3 pc = mix(base, vec3(dot(base, vec3(0.3, 0.59, 0.11))) + 0.05, clamp(dl - 1.1, 0.0, 0.45));
  diffuseColor.rgb *= pc * dl * mix(0.9, 1.08, ${boots ? `boot ? texture2D(uBootTile, vNormalMapUv * ${BOOT.weave}.0).a : ` : ''}texture2D(uTile, vNormalMapUv * uTileK.x).a);
  if (!gl_FrontFacing) {
    // rub klop a předku u rozevření má skoro barvu líce, jinak by podél okraje svítil hnědý proužek
    ${wear ? `if (uLapels > 0.5 && vRest.z > 0.0 && abs(vFrontX) < 0.1 * uWearAt.x) { diffuseColor.rgb *= 0.85; ultraAo = 1.0; } else ` : ''}{ diffuseColor.rgb *= ${opts.seat && !opts.seat.legs ? '0.85; ultraAo = 1.0' : opts.lightBack ? '0.7; ultraAo = 1.0' : '0.45'}; }
  }`)
      .replace('#include <roughnessmap_fragment>', (welly ? 'float roughnessFactor = mix(roughness, 0.3, rubber);' : '#include <roughnessmap_fragment>') + (boots ? '\n  if (boot) roughnessFactor = uBootR;' : ''))
      .replace('#include <normal_fragment_maps>', (boots ? `
  if (boot) {${NORMAL_DETAIL(`${BOOT.weave}.0`, `${BOOT.bump}`, 'uBootTile').replace('texture2D(normalMap', 'texture2D(uBootN')}
  } else {${NORMAL_DETAIL('uTileK.x', 'uTileK.y', 'uTile')}
  }` : NORMAL_DETAIL('uTileK.x', 'uTileK.y', 'uTile')) + (sweat ? '\n  normal = normalize(mix(normal, nonPerturbedNormal, max(step(0.5, vPiece), plain)));' : '') + (folds || wear ? `
  {
    // Derivace se počítají všude a podmínka jen vybírá výsledek. Pod podmínkou nejsou na její hranici definované
    // a na kartách NVIDIA z nich na ramenou a na okraji žebrování byly tmavé čárky.
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1), high = ${folds ? '0.0085 * fold' : '0.0'}${wear ? ' + relief' : ''};
    vec3 bumped = normalize(abs(det) * normal - sign(det) * (dFdx(high) * r1 + dFdy(high) * r2));
    if (${wear ? 'relief > 0.0 || ' : ''}vSleeve > 0.5) normal = bumped;
  }` : '') + (opts.lightBack ? `
  // rub límce míří k zemi a dostal by jen její světlo: tenká látka ho má od líce
  if (!gl_FrontFacing) normal = -normal;` : ''))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.indirectDiffuse *= ultraAo;
  reflectedLight.directDiffuse *= mix(0.55, 1.0, ultraAo);
  reflectedLight.directSpecular *= ultraAo;
  ${bands ? 'reflectedLight.indirectDiffuse *= 1.0 + 0.35 * reflex;' : ''}
  ${opts.leather ? '' : `float fuzz = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);
  ${boots ? 'if (!boot) ' : ''}reflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * fuzz * 0.8;`}`);
  });
  return m;
}

/**
 * Vrstva nad oděvem z téže sítě: plovací vesta nebo opasek mezi výškami `from` a `to`, odsazená po normále. Drží se trupu
 * ve všech pózách, protože má jeho váhy kostí.
 */
export function shellMaterial(kind: 'vest' | 'belt', from: number, to: number, puff: number, neck: number, belt?: string): THREE.MeshStandardMaterial {
  const vest = kind === 'vest';
  const m = new THREE.MeshStandardMaterial({ color: vest ? '#e8902a' : belt ?? '#0e0f11', roughness: vest ? 0.72 : 0.45, side: THREE.DoubleSide });
  patch(m, `ultra-shell-${kind}`, { uAvatarPal: { value: Array.from({ length: PALETTE_SIZE }, () => new THREE.Color()) }, uShell: { value: new THREE.Vector4(from, to, puff, neck) } }, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uShell;' + REST_VARYING)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${REST_VERTEX}
  float inside = smoothstep(uShell.x - 0.01, uShell.x + 0.035, position.y) * smoothstep(uShell.y + 0.01, uShell.y - 0.035, position.y);
  transformed += normal * uShell.z * ${vest ? 'mix(0.3, 1.0, inside) * (1.0 - 0.75 * vSleeve)' : '1.0'};`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uShell;' + REST_VARYING)
      .replace('#include <color_fragment>', `
  if (vRest.y < uShell.x || vRest.y > uShell.y || vSleeve > 0.5) discard;
  ${vest ? `if (vRest.y > uShell.w && length(vRest.xz * vec2(1.0, 0.85)) < 0.085) discard;
  // zip, prošití komor a dva popruhy se sponou
  float seam = min(abs(vRest.y - mix(uShell.x, uShell.y, 0.4)), abs(vRest.y - mix(uShell.x, uShell.y, 0.68)));
  diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.002, 0.008, seam));
  if (vRest.z > 0.0) diffuseColor.rgb = mix(vec3(0.03), diffuseColor.rgb, smoothstep(0.003, 0.0045, abs(vRest.x)));
  float strap = min(abs(vRest.y - mix(uShell.x, uShell.y, 0.2)), abs(vRest.y - mix(uShell.x, uShell.y, 0.54)));
  diffuseColor.rgb = mix(vec3(0.035, 0.04, 0.045), diffuseColor.rgb, smoothstep(0.011, 0.0125, strap));` : ''}
  if (!gl_FrontFacing) diffuseColor.rgb *= 0.4;`);
  });
  return m;
}

/** barvy obecného historizujícího stejnokroje: vlastní volba, ne podle skutečné Hradní stráže (docs/POSTAVY-ULTRA.md) */
export const CASTLE_COLORS: Record<CastleUniform, { top: string; facing: string; trousers: string; cap: string; belt: string }> = {
  light: { top: '#a3a5a1', facing: '#26392e', trousers: '#54554f', cap: '#a3a5a1', belt: '#4a2d1b' },
  dark: { top: '#26392e', facing: '#5a2026', trousers: '#54554f', cap: '#26392e', belt: '#4a2d1b' },
  coat: { top: '#4a4d48', facing: '#5a2026', trousers: '#3b3d3a', cap: '#26392e', belt: '#4a2d1b' },
};
/** vzdálenost obou řad knoflíků od osy nahoře a v pase (m) */
export const GUARD_BUTTONS = { top: 0.088, waist: 0.052 };

/**
 * Vlněný stejnokroj stráže. `torso` = síť trička po opasek, `sleeve` = rukávy košile s výložkou, `skirt` = vlastní šos,
 * `trousers` = kalhoty s úzkou paspulí. Kresba záhybů z cizí textury se nepoužívá, jen její normály.
 */
export function guardMaterial(kind: 'torso' | 'sleeve' | 'skirt' | 'trousers', uniform: CastleUniform, normal: THREE.Texture, o: { puff: number; belt: number; hem: number; seam: number; shoulder: number; leg: number; cuff: number; k: number }): THREE.MeshStandardMaterial {
  const c = CASTLE_COLORS[uniform], m = new THREE.MeshStandardMaterial({ roughness: 0.92, normalMap: normal, side: THREE.DoubleSide });
  const fold = { torso: 0.35, sleeve: 0.6, skirt: 0, trousers: 0.35 }[kind];
  m.normalScale.set(fold, -fold);
  patch(m, `ultra-guard-${kind}${uniform === 'coat' ? '-coat' : ''}`, {
    uAvatarPal: { value: Array.from({ length: PALETTE_SIZE }, () => new THREE.Color()) }, uTile: { value: weaveTile() },
    uCloth: { value: new THREE.Color(kind === 'trousers' ? c.trousers : c.top) }, uTrim: { value: new THREE.Color(c.facing) },
    uGuard: { value: new THREE.Vector4(o.puff, o.belt, o.hem, o.seam) }, uGuard2: { value: new THREE.Vector4(o.shoulder, o.leg, o.cuff, o.k) },
  }, (sh) => {
    // švy rukávů: nad podpažím svisle po rameni, níž podle dílu střihu
    const SIDE = `float side = mix((vSleeve - 0.5) * 0.1, abs(vRest.x) - uGuard.w + 0.04 * smoothstep(uGuard2.x + 0.01, uGuard2.x - 0.12, vRest.y), smoothstep(uGuard2.x - 0.17, uGuard2.x - 0.13, vRest.y));`;
    const VARS = '\nuniform vec3 uCloth;\nuniform vec3 uTrim;\nuniform vec4 uGuard;\nuniform vec4 uGuard2;' + REST_VARYING;
    // knoflíky kreslené na látku, která se při kroku vlní
    const STUD = (x: string, y: string) => `{
    vec2 b = vec2(abs(vRest.x) - ${x}, vRest.y - (${y})) / 0.0078;
    float r = length(b);
    wool = mix(wool * mix(0.5, 1.0, smoothstep(1.0, 1.5, r)), vec3(0.46, 0.47, 0.46) * (0.7 + 0.5 * b.y * 0.7 + 0.5 * smoothstep(0.5, 0.0, length(b - vec2(0.25, 0.35)))), smoothstep(1.06, 0.94, r));
  }`;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + VARS)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${REST_VERTEX}${kind === 'torso' || kind === 'sleeve' ? `
  transformed += normal * (uGuard.x + ${kind === 'sleeve' ? '0.002' : '0.0'});` : ''}${kind === 'trousers' ? `
  transformed += normal * 0.004 * smoothstep(0.22, 0.1, position.y); // nohavice přes patu boty` : ''}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uTile;' + VARS)
      .replace('#include <color_fragment>', `
  vec3 wool = uCloth;
  ${kind === 'torso' ? `${SIDE}
  if (vRest.y < uGuard.y || side > 0.004) discard;
  // překřížené zapínání: hrana přední půlky běží podél levé řady knoflíků
  if (vRest.z > 0.0) wool *= mix(0.55, 1.0, smoothstep(0.0006, 0.0026, abs(vRest.x - uGuard2.w * mix(${GUARD_BUTTONS.waist.toFixed(3)}, ${GUARD_BUTTONS.top.toFixed(3)}, (vRest.y - uGuard.y) / (uGuard2.x - uGuard.y)) - 0.016)));
  wool *= mix(0.8, 1.0, smoothstep(0.0, 0.012, -side));` : ''}
  ${kind === 'sleeve' ? `${SIDE}
  if (side < -0.012) discard;
  // rovná manžeta ve výložkové barvě
  wool = mix(uTrim, wool, smoothstep(-0.0008, 0.0008, vRest.y - uGuard2.z));
  wool *= mix(0.6, 1.0, smoothstep(0.0004, 0.0024, abs(vRest.y - uGuard2.z)));` : ''}
  ${kind === 'skirt' ? `if (vRest.z > 0.0) wool *= mix(0.5, 1.0, smoothstep(0.0006, 0.0028, abs(vRest.x - ${GUARD_BUTTONS.waist.toFixed(3)} * uGuard2.w - 0.016)));
  else wool *= mix(0.6, 1.0, smoothstep(0.0, 0.006, abs(vRest.x)));
  ${uniform === 'coat' ? `if (vRest.z > 0.0) ${STUD(`${GUARD_BUTTONS.waist.toFixed(3)} * uGuard2.w`, 'uGuard.y - 0.1')}` : ''}
  wool *= mix(0.7, 1.0, smoothstep(0.0, 0.0015, abs(vRest.y - uGuard.z - 0.011)));` : ''}
  ${kind === 'trousers' ? `if (vRest.y > uGuard.z + ${uniform === 'coat' ? '0.1' : '0.045'}) discard; // pod šosem nejsou vidět a při kroku by prorůstaly
  float lamp = abs(vRest.z - 0.004);
  if (abs(vRest.x) > uGuard2.y + 0.02) wool = mix(uTrim, wool, smoothstep(0.002, 0.0034, lamp));` : ''}
  float knit = texture2D(uTile, vNormalMapUv * ${kind === 'skirt' ? '26.0' : '60.0'}).a;
  diffuseColor.rgb *= wool * mix(0.9, 1.08, knit);
  if (!gl_FrontFacing) diffuseColor.rgb *= 0.4;`)
      .replace('#include <normal_fragment_maps>', NORMAL_DETAIL(kind === 'skirt' ? '26.0' : '60.0', kind === 'skirt' ? '0.06' : '0.12', 'uTile'))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  float fuzz = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);
  reflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * fuzz * 0.8;`);
  });
  return m;
}

/** pevné kusy stejnokroje: barva vrcholů a kov (`aMetal`); lesk v Ultra odráží mapu okolí */
export function trimMaterial(roughness: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 1, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMetal;\nvarying float vMetal;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMetal = aMetal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vMetal;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.28, step(0.1, vMetal));')
      // bez mapy okolí by čistý kov zčernal
      .replace('#include <metalnessmap_fragment>', '#ifdef USE_ENVMAP\n  float metalnessFactor = vMetal;\n#else\n  float metalnessFactor = vMetal * 0.45;\n#endif');
  };
  m.customProgramCacheKey = () => 'ultra-trim';
  applyLampLight(m, 'object');
  return m;
}

/** pletenina límce roláku a čelenky: svislé žebrování podle `uv.x` (podíl obvodu); zdálky splyne v jednu barvu. `fine` = hladký sportovní úplet */
export function collarMaterial(color: THREE.ColorRepresentation, fine = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    // počet žeber po obvodu, hustota řad oček, hloubka žebra (m) a síla kresby
    sh.uniforms.uKnit = { value: fine ? new THREE.Vector4(230, 1500, 0.0002, 0.35) : new THREE.Vector4(62, 420, 0.0012, 1) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRib;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRib = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRib;\nuniform vec4 uKnit;\nfloat rib = 0.5;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  float turn = vRib.x * uKnit.x, clear = 1.0 - smoothstep(0.2, 0.5, fwidth(turn));
  // žebro je široké, rýha mezi nimi úzká; řady oček jdou napříč
  rib = mix(0.6, sqrt(abs(sin(turn * 3.14159265))), clear);
  float rows = vRib.y * uKnit.y, stitch = mix(0.5, abs(sin(rows + abs(sin(turn * 3.14159265)) * 1.2)), 1.0 - smoothstep(0.35, 0.9, fwidth(rows)));
  diffuseColor.rgb *= mix(1.0, mix(0.45, 1.06, rib) * mix(0.9, 1.05, stitch), uKnit.w);
  if (!gl_FrontFacing) diffuseColor.rgb *= 0.4;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1), high = uKnit.z * rib;
    normal = normalize(abs(det) * normal - sign(det) * (dFdx(high) * r1 + dFdy(high) * r2));
  }`);
  };
  m.customProgramCacheKey = () => 'ultra-collar';
  applyLampLight(m, 'object');
  return m;
}

export type BeardCut = 'full' | 'goatee' | 'moustache';
const BEARD: Record<BeardCut, number> = { full: 0, goatee: 1, moustache: 2 };
/** přitisknutí vlasů pod čepicí k ose hlavy; `up` = výška nad okem (m), `w` = jak moc místo vlasy kryjí */
const UNDER_CAP = `
vec2 underCap(vec2 at, float up, float w) { return mix(at, vec2(0.0, 0.012) + (at - vec2(0.0, 0.012)) * 0.92, w * smoothstep(-0.09, 0.03, up)); }`;
/** rysy obličeje pro shader kůže (rozsahy viz FaceShape v UltraFigure.ts) */
export interface SkinFace { jaw: number; chin: number; nose: number; noseWidth: number; noseLength: number; cheeks: number; lips: number; age: number; beard: number; beardCut: BeardCut; eye: readonly number[]; female: boolean; cap: boolean; /** ustupující vlasy a pleš na temeni 0–1 */ recede?: number; crown?: number; /** pihy 0–1 */ freckles?: number; /** horní okraj legín kreslených na kůži (m); 0 = bez nich */ legs?: number; /** saze čerta 0–1 */ soot?: number; /** bity svršků (`garmentMask`), které kůži zakrývají */ under?: number }

/** kde vlasy ustoupily (0–1): `h` = místo na hlavě v násobcích poloviční rozteče očí od oka, `loss.x` = ústup na spáncích a čele, `loss.y` = pleš na temeni */
export const HAIR_LOSS = `
float hairLoss(vec3 h, vec2 loss) {
  // h se měří od levého oka, střed hlavy je o jednu rozteč vedle
  float across = abs(h.x + 1.0);
  // kouty ustupují víc než střed čela; u ucha méně, aby kotleta navazovala na vlasy po stranách
  float temple = smoothstep(0.35, 1.5, across) * mix(0.5, 1.0, smoothstep(0.6, 2.0, h.y));
  // hluboký ústup vezme i vlasy před uchem, osamocené chomáčky by tam vypadaly jako nalepené
  // uprostřed čela pramen zůstává (vlasy tam mají kořínky až před očima), hluboký ústup vezme i jeho
  float side = max(smoothstep(0.5, 1.5, across), smoothstep(0.4, 0.75, loss.x));
  float line = mix(0.6 - 0.6 * loss.x, -0.7 - loss.x * (0.6 + 1.8 * temple), side) - 0.9 * smoothstep(0.45, 0.85, loss.x) * smoothstep(1.2, 0.3, h.y), front = smoothstep(line - 0.25, line + 0.25, h.z) * smoothstep(-1.4, -0.9, h.y) * step(0.01, loss.x);
  // věnec vlasů: vzadu nejvyšší, ke spánku se šikmo snižuje a na horním okraji zvolna řídne
  float top = 4.6 - 2.8 * loss.y - 0.62 * loss.y * max(0.0, h.z + 4.6);
  float crown = smoothstep(top - 0.75, top + 0.35, h.y) * step(0.01, loss.y);
  return max(front, crown);
}`;
/** kde rostou vousy; `fp` = místo na obličeji v násobcích poloviční rozteče očí od jejich středu, `back` = hloubka za očima ve stejných násobcích, `cut` = střih */
const BEARD_ZONE = `
float beardZone(vec2 fp, float back, float cut) {
  // horní okraj jde obloukem od koutku úst přes tvář a před uchem stoupá do kotlety
  float edge = -1.85 + 0.75 * smoothstep(0.8, 2.3, fp.x) + 1.35 * smoothstep(1.1, 1.95, back), lips = length(vec2(fp.x / 0.88, (fp.y + 2.46) / 0.36));
  // dolní okraj stoupá podél čelisti k uchu a za ním už vousy nejsou
  float under = -4.9 + 1.2 * smoothstep(1.2, 3.2, back);
  float zone = smoothstep(edge + 0.45, edge - 0.85, fp.y) * smoothstep(under, under + 1.2, fp.y) * smoothstep(3.6, 2.8, back);
  // kotleta končí před uchem, ucho i s lalůčkem zůstává holé
  zone *= 1.0 - smoothstep(2.0, 2.25, back) * smoothstep(-2.15, -1.85, fp.y);
  // bradka řídne zvolna do ztracena, ostrý okraj by vypadal jako nalepený
  if (cut > 0.5) zone *= smoothstep(1.5, 0.25, length(vec2(fp.x / 0.95, (fp.y + 2.65) / 1.3)));
  if (cut > 1.5) zone = 0.0;
  // knír má každý střih: od nosu ke rtu, do stran se svažuje ke koutkům; špička nosu a chřípí vystupují víc dopředu a zůstávají holé
  float top = -1.7 - 0.25 * fp.x * fp.x;
  float lip = smoothstep(top, top - 0.25, fp.y) * smoothstep(-2.75, -2.4, fp.y) * smoothstep(1.25, 0.7, fp.x) * smoothstep(-1.28, -1.14, back) * smoothstep(0.6, 0.2, back);
  return max(zone, lip) * smoothstep(0.92, 1.3, lips);
}`;
/** krátké chloupky: jemný šum protažený dolů, v násobcích poloviční rozteče očí */
const BEARD_HAIR = `
float hairNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)), dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + vec2(1.0), vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}`;

/** rukavice na ruce pod výškou `below` v klidové póze; `cropped` = nakrátko střižené spánky stráže pod čepicí */
export interface GloveSkin { below: number; color: THREE.Color; cropped?: boolean }

const SWIM: readonly SwimStyle[] = ['trunks', 'fitted', 'onepiece', 'bikini'];
/** plavky na kůži: výška těla, střih a hloubka hrudníku (m), nad kterou látka vyrovnává tvar těla do hladké plochy */
export interface SwimCut { height: number; style: SwimStyle; front: number }

/** kůže: odstín palety × kresba textury, póry, měkký přechod do stínu s červeným okrajem, mastnější nos a čelo */
export function skinMaterial(palette: THREE.Color[], map: THREE.Texture, mean: THREE.Color, blankNormal: THREE.Texture, suit: SwimCut | null, face: SkinFace, glove?: GloveSkin, /** slupky vousů nad kůží (`beardGeometry`): kreslí se jen chloupky */ bristles = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.5, normalMap: blankNormal });
  patch(m, bristles ? 'ultra-skin-beard' : glove ? `ultra-skin-glove${glove.cropped ? '-cropped' : ''}` : 'ultra-skin', { uGlove: { value: glove?.below ?? 0 }, uGloveColor: { value: new THREE.Color(glove?.color ?? 0) }, uAvatarPal: { value: palette }, uSkin: { value: map }, uMean: { value: mean }, uSuit: { value: new THREE.Vector3(suit?.height ?? 0, suit ? SWIM.indexOf(suit.style) : 0, suit?.front ?? 0) }, uTile: { value: poreTile() },
    uFace: { value: new THREE.Vector4(face.jaw, face.chin, face.nose, face.beard) }, uLoss: { value: new THREE.Vector2(face.recede ?? 0, face.crown ?? 0) }, uEyeAt: { value: new THREE.Vector3(face.eye[0], face.eye[1], face.eye[2]) }, uLook: { value: new THREE.Vector4(face.female ? 1 : 0, face.cap ? 1 : 0, face.age, BEARD[face.beardCut]) },
    uSoot: { value: face.soot ?? 0 }, uCovered: { value: suit ? 0 : face.under ?? 0 }, uTrait: { value: new THREE.Vector4(face.noseWidth, face.noseLength, face.cheeks, face.lips) }, uFreckles: { value: face.freckles ?? 0 }, uLegs: { value: face.legs ?? 0 },
  }, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  // látka plavek je napnutá přes hrudník v jedné mírné křivce
  vec3 rp = position / max(uSuit.x, 0.01);
  float smoothed = uSuit.x > 0.0 && uSuit.z > 0.0 ? smoothstep(0.655, 0.685, rp.y) * smoothstep(0.778, 0.745, rp.y) * smoothstep(0.0, 0.02, rp.z) * smoothstep(0.086, 0.07, abs(rp.x)) : 0.0;
  if (smoothed > 0.0) objectNormal = normalize(mix(objectNormal, normalize(vec3(43.0 * uSuit.z * rp.x, 0.05, 1.0)), smoothed));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  if (smoothed > 0.0) transformed.z = mix(position.z, uSuit.x * uSuit.z * 0.97 * (1.0 - 22.0 * rp.x * rp.x), smoothed);
  // kůže pod svrškem ustoupí, jinak by u límce a na ramenou prosvítala látkou; ruce visí vedle boků, těch se to netýká
  if (uCovered != 0) {
    // vršek ramen pod límcem a švem data za zakrytý nepovažují; krk a výstřih zůstanou na místě
    vec2 sp = vec2(abs(position.x), position.y - uEyeAt.y) / uEyeAt.x;
    float hidden = position.y > uEyeAt.y - 0.42 && ((int(aMeta.y + 0.5) | (int(aMeta.z + 0.5) << 8)) & uCovered) != 0 ? 1.0 : 0.0;
    transformed -= normal * max(0.009 * hidden, 0.014 * smoothstep(2.05, 2.7, sp.x) * smoothstep(-3.9, -4.4, sp.y) * smoothstep(-8.5, -7.5, sp.y));
  }
  // vlasy se pod čepicí přitisknou k hlavě; kůže pod nimi ustoupí stejně, jinak by je vzadu překryla
  if (uLook.y > 0.5) {
    vec3 cp = (position - uEyeAt) / uEyeAt.x;
    // od spánku dozadu ustoupí celá, i kde ji síť účesu kryje jen zčásti; přechod je pozvolný, ucho se s ní posune o pár milimetrů
    transformed.xz = underCap(transformed.xz, position.y - uEyeAt.y, max(aHair, smoothstep(0.0, 0.9, cp.y) * smoothstep(-0.8, -1.6, cp.z)));
    // nad uchem ještě o kousek hloub: velké trojúhelníky lebky by se jinak vyklenuly nad přiléhající vlasy
    transformed -= normal * 0.005 * smoothstep(0.5, 1.0, cp.y) * smoothstep(-0.8, -1.6, cp.z);
    // zátylek kryjí řidší prameny a krytí je tu jen částečné: ustoupí celý, uši a čelo zůstanou
    transformed -= normal * 0.02 * smoothstep(0.02, 0.2, aHair) * smoothstep(-2.0, -3.0, cp.z) * smoothstep(3.1, 2.6, abs(position.x) / uEyeAt.x) * smoothstep(-3.0, -2.0, cp.y);
  }
  vArm = 0.0;
  if (uSuit.x > 0.0 || uLegs > 0.0${glove ? ' || uGlove > 0.0' : ''}) for (int i = 0; i < 4; i++) { int b = int(skinIndex[i] + 0.5); if ((b > 3 && b < 8) || b == 18 || b == 19 || (b > 23 && b < 32) || b > 33) vArm += skinWeight[i]; }
  vCover = aHair; vPal = uAvatarPal[${PART.SKIN}]; vHair = uAvatarPal[${PART.HAIR}];
  vLeg = uAvatarPal[${PART.SHIN}]; vTop = uAvatarPal[${PART.TOP}]; vZone = vec2(aMeta.x, aMeta.w / 255.0); vRest = position;${glove ? '\n  if (vArm > 0.5 && position.y < uGlove) transformed += normal * 0.0025;' : ''}
  if (uFace != vec4(0.0) || uTrait != vec4(0.0)) {
    // muži mají rysy výraznější, ženám by stejný rozsah udělal hrubou tvář
    float strong = mix(1.35, 1.12, uLook.x);
    // rysy pod očima v násobcích poloviční rozteče očí; oči, obočí a vlasy zůstávají na místě
    float fu = uEyeAt.x, fy = (position.y - uEyeAt.y) / fu, neck = smoothstep(-6.5, -4.2, fy);
    float low = smoothstep(-0.6, -2.8, fy) * neck, tip = smoothstep(0.75, 0.15, abs(position.x) / fu) * smoothstep(-0.2, -1.1, fy) * smoothstep(-1.95, -1.5, fy) * smoothstep(0.2, 0.8, (position.z - uEyeAt.z) / fu);
    float fx = abs(position.x) / fu, ahead = smoothstep(-1.6, -0.6, (position.z - uEyeAt.z) / fu);
    vec2 hollow = (vec2(fx, fy) - vec2(1.75, -1.9)) / vec2(0.75, 0.8), mouth = (vec2(fx, fy) - vec2(0.0, -2.12)) / vec2(0.95, 0.42);
    float cheek = exp(-dot(hollow, hollow)) * smoothstep(-3.0, -1.6, (position.z - uEyeAt.z) / fu), mouthAt = exp(-dot(mouth, mouth) * 1.4) * ahead;
    // malé dítě ani hubený člověk nemá propadlou tvář tak výrazně, jako má jiný plnou
    transformed += normal * fu * cheek * (uTrait.z > 0.0 ? 0.15 : 0.12) * strong * uTrait.z;
    transformed.x *= 1.0 + 0.115 * strong * uFace.x * low;
    transformed.y -= 0.42 * strong * fu * uFace.y * smoothstep(-1.9, -3.4, fy) * neck;
    transformed.x *= 1.0 + 0.24 * strong * uTrait.x * tip * smoothstep(-0.7, -1.2, fy);
    transformed.y -= (uTrait.y > 0.0 ? 0.2 : 0.13) * strong * fu * uTrait.y * tip * smoothstep(-0.5, -1.3, fy);
    transformed.z += 0.07 * fu * uTrait.w * mouthAt;
    // klidný výraz: koutky úst nepatrně výš, úsměv přidávají cíle tvaru
    vec2 corner = (vec2(fx, fy) - vec2(0.92, -2.12)) / vec2(0.42, 0.34);
    transformed.y += fu * 0.1 * exp(-dot(corner, corner)) * ahead;
    transformed.y += (fy + 2.12) * fu * 0.28 * uTrait.w * mouthAt;
    // delší vousy mají objem
    if (uFace.w > 0.5) transformed += normal * fu * 0.1 * beardZone(vec2(fx, fy), (uEyeAt.z - position.z) / fu, uLook.w) * ahead;
    transformed.z += 0.27 * fu * uFace.z * tip + 0.1 * fu * uFace.y * smoothstep(-2.4, -3.2, fy) * neck * step(uEyeAt.z - fu, position.z);
  }${bristles ? `
  {
    // chloupky odstávají od kůže a na koncích se sklánějí dolů
    float fu = uEyeAt.x, grown = beardZone(vec2(abs(position.x), position.y - uEyeAt.y) / fu, (uEyeAt.z - position.z) / fu, uLook.w) * aShell;
    transformed += (normal * 0.17 - vec3(0.0, 0.11 * aShell, 0.0)) * fu * grown;
    vShell = aShell;
  }` : ''}`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
#ifdef USE_SKINNING
  vChest = uSuit.x > 0.0 ? (inverse(bindMatrixInverse * getBoneMatrix(${BONE.CHEST}.0) * bindMatrix) * vec4(transformed, 1.0)).xyz : vec3(0.0);
#endif`)
      .replace('#include <common>', '#include <common>\nattribute float aHair;\nuniform float uLegs;\nuniform int uCovered;\nuniform vec3 uSuit;\nvarying float vArm;\nvarying vec3 vChest;\nuniform float uGlove;\nvarying float vCover;\nuniform vec4 uFace;\nuniform vec4 uTrait;\nuniform vec4 uLook;\nuniform vec3 uEyeAt;\nvarying vec3 vHair;\nvarying vec3 vLeg;\nvarying vec3 vTop;\nvarying vec2 vZone;\nvarying vec3 vRest;' + (bristles ? '\nattribute float aShell;\nvarying float vShell;' : '') + BEARD_ZONE + UNDER_CAP);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCover;\nuniform float uLegs;\nuniform vec2 uLoss;\nuniform float uSoot;\nuniform float uGlove;\nuniform vec3 uGloveColor;\nuniform sampler2D uSkin;\nuniform sampler2D uTile;\nuniform vec3 uMean;\nuniform vec3 uSuit;\nvarying float vArm;\nvarying vec3 vChest;\nuniform float uFreckles;\nuniform vec4 uFace;\nuniform vec4 uLook;\nuniform vec3 uEyeAt;\nvarying vec3 vHair;\nvarying vec3 vLeg;\nvarying vec3 vTop;\nvarying vec2 vZone;\nvarying vec3 vRest;\nfloat bristle = 0.0, bristled = 0.0;' + (bristles ? '\nvarying float vShell;' : '') + BEARD_ZONE + BEARD_HAIR + HAIR_LOSS)
      .replace('#include <color_fragment>', `
  vec3 st = texture2D(uSkin, vNormalMapUv).rgb;
  vec3 sr = st / uMean;
  vec2 fp = vec2(abs(vRest.x), vRest.y - uEyeAt.y) / uEyeAt.x;
  float front = smoothstep(-2.6, -1.4, (vRest.z - uEyeAt.z) / uEyeAt.x) * smoothstep(-5.0, -4.0, fp.y);
  // pod lemem čepice je čelo holé, jinak by tam vykukoval zubatý okraj vlasů z textury i ze sítě
  float brow = uLook.y * front * smoothstep(2.35, 1.75, fp.x);
  sr = mix(sr, vec3(1.0), brow * smoothstep(0.75, 1.15, fp.y));
  // strniště na lebce dostane barvu vlasů, aby pod účesem neprosvítala holá kůže
  float crownUv = smoothstep(0.63, 0.65, vNormalMapUv.x) * smoothstep(0.85, 0.82, vNormalMapUv.x);
  // kde vlasy ustoupily, je kůže holá: strniště nakreslené v textuře tam nepatří
  // vlasy nakreslené v textuře kůže k pleši zvolna řídnou: ústup se zprůměruje přes tři centimetry a rozptýlí zrnem
  float bald = 0.0, thinned = smoothstep(0.1, 0.6, uLoss.y); // plešatí mají i věnec kolem hlavy řídký: prosvítá jím kůže
  if (uLoss.x + uLoss.y > 0.0) {
    float grain = texture2D(uTile, vNormalMapUv * 90.0).a - 0.5;
    for (int i = 0; i < 5; i++) bald += 0.2 * smoothstep(0.1, 1.0, hairLoss((vRest - uEyeAt) / uEyeAt.x + vec3(0.0, 1.0, 0.8) * (0.3 * float(i) - 0.6 + 0.5 * grain), uLoss));
  }
  sr = mix(sr, vec3(1.0), 0.9 * bald * crownUv * smoothstep(0.95, 0.75, dot(sr, vec3(0.33))));
  float scalp = smoothstep(0.8, 0.45, dot(sr, vec3(0.33))) * crownUv;
  // na obličeji strniště není: tmavé vrásky a víčka z kresby by se u světlých vlasů a tmavé pleti vybarvily šedě
  scalp *= 1.0 - smoothstep(-2.0, -1.2, (vRest.z - uEyeAt.z) / uEyeAt.x) * smoothstep(2.5, 2.0, fp.y);
  // světlá pleť odráží ve skutečnosti asi polovinu světla: bez útlumu by v lampách zbělela jako maska
  float pale = smoothstep(0.25, 0.65, dot(vPal, vec3(0.3, 0.6, 0.1)));
  vec3 plainSkin = vPal * mix(vec3(1.0), vec3(0.72, 0.68, 0.64), pale), tone = plainSkin * sr;
  if (uFreckles > 0.0) {
    // pihy: dvě vrstvy různě velkých skvrnek na nose a tvářích; poloha se bere po povrchu, aby se na boku tváře neprotáhly
    float ex = vRest.x / uEyeAt.x;
    vec2 sp = vec2(ex + clamp(ex / 0.6, -1.0, 1.0) * 0.7 * max(0.0, uEyeAt.z - vRest.z) / uEyeAt.x, fp.y), fc = (fp - vec2(0.95, -0.95)) / vec2(1.25, 0.72);
    float where = exp(-dot(fc, fc)) * front * smoothstep(-0.25, -0.5, fp.y) * smoothstep(-1.95, -1.6, fp.y) * uFreckles, spots = 0.0;
    vec2 wide = fwidth(sp);
    if (where > 0.004) for (int k = 0; k < 2; k++) {
      // každá vrstva je jinak natočená a skvrnka leží kdekoli ve svém poli, proto se hledá i v sousedních; jinak by byla vidět mřížka
      float size = k == 0 ? 4.6 : 7.5, blur = max(wide.x, wide.y) * size, spot = 0.0;
      vec2 g = (k == 0 ? mat2(0.88, 0.47, -0.47, 0.88) : mat2(0.45, -0.89, 0.89, 0.45)) * sp * size + float(k) * 17.3, cell = floor(g);
      for (int n = 0; n < 9; n++) {
        vec2 c = cell + vec2(float(n % 3), float(n / 3)) - 1.0;
        vec4 rnd = fract(sin(vec4(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9)), dot(c, vec2(91.7, 233.1)))) * 43758.5453);
        // většina je drobná, větších je málo
        float r = mix(0.09, 0.3, rnd.z * rnd.z);
        spot = max(spot, smoothstep(r + 0.07 + blur, r - 0.07, length(g - c - rnd.xy)) * step(rnd.w, 0.8 * where) * (0.45 + 0.55 * fract(rnd.w * 57.0 + rnd.x)));
      }
      // zdálky splynou v jemně tmavší tón
      spots = max(spots, mix(spot, 0.1 * where, smoothstep(0.4, 1.0, blur)));
    }
    tone *= mix(vec3(1.0), mix(vec3(0.55, 0.5, 0.48), vec3(0.68, 0.48, 0.38), pale), spots);
  }
  if (front > 0.0) {
    // prokrvení tváří, nosu a uší, rty a stín očních důlků; střed očí a rozteč = jednotka
    vec2 ck = (fp - vec2(1.55, -1.3)) / vec2(0.95, 0.75), ns = (fp - vec2(0.0, -1.3)) / vec2(0.42, 0.4);
    float flush = 0.6 * exp(-dot(ck, ck)) + 0.4 * exp(-dot(ns, ns)) + 0.35 * smoothstep(2.15, 2.5, fp.x) * smoothstep(-2.6, -2.0, fp.y);
    tone *= mix(vec3(1.0), vec3(1.02, 0.85, 0.84), flush * front * mix(0.75, 1.0, uLook.x));
    float lip = smoothstep(1.05, 0.7, length((fp - vec2(0.0, -2.12)) / vec2(0.88, 0.3)));
    tone *= mix(vec3(1.0), vec3(0.88, 0.56, 0.56), lip * front * mix(0.45, 0.85, uLook.x));
    vec2 so = (fp - vec2(1.0, 0.22)) / vec2(0.72, 0.42);
    tone *= mix(vec3(1.0), vec3(0.82, 0.78, 0.77), exp(-dot(so, so)) * front * mix(0.55, 0.8, uLook.x));
    if (uLook.z > 0.0) {
      // vrásky: od nosu ke koutkům, vějířky u očí, váčky a čelo
      float fold = abs(fp.x - 0.62 - 0.36 * (-1.25 - fp.y)) + 4.0 * max(0.0, abs(fp.y + 1.65) - 0.45);
      vec2 cr = fp - vec2(1.62, 0.02);
      float ray = abs(fract(atan(cr.y, cr.x) * 2.1 + 0.25) - 0.5) * 2.0, crow = smoothstep(0.72, 0.95, ray) * smoothstep(0.12, 0.25, cr.x) * smoothstep(0.62, 0.35, length(cr));
      float bag = abs(length((fp - vec2(1.0, 0.02)) / vec2(0.72, 0.62)) - 1.0) * 0.6 + 4.0 * max(0.0, fp.y + 0.3);
      float fore = smoothstep(0.86, 0.98, abs(fract(fp.y * 2.6 + 0.12 * sin(fp.x * 2.3)) - 0.5) * 2.0) * smoothstep(1.05, 1.25, fp.y) * smoothstep(2.3, 2.0, fp.y) * smoothstep(1.5, 0.9, fp.x);
      float lines = max(max(smoothstep(0.16, 0.0, fold), 0.6 * crow), max(0.7 * smoothstep(0.14, 0.0, bag), 0.22 * fore * smoothstep(0.2, 0.7, texture2D(uTile, vNormalMapUv * vec2(3.0, 5.0)).a)));
      tone *= mix(vec3(1.0), vec3(0.66, 0.56, 0.53), lines * uLook.z * front * smoothstep(-0.9, -0.3, (vRest.z - uEyeAt.z) / uEyeAt.x + 0.4));
    }
  }
  // hrana dolního víčka je ve stínu řas, vnitřek úst ve stínu rtů
  tone *= mix(1.0, 0.22, smoothstep(0.35, 0.9, vZone.y));
  // stín pod lemem čepice; platí i v lampách, které stín nevrhají
  tone *= mix(1.0, mix(0.5, 1.0, smoothstep(1.55, 0.1, fp.y)), uLook.y * smoothstep(-0.5, 0.1, fp.y));
  // mimo účes (zátylek, za uchem) strniště kůži jen ztmaví: šedivé a světlé vlasy by tam udělaly světlou skvrnu nebo šedý stín
  // krátkými šedivými a světlými vlasy prosvítá kůže; plná barva by na spánku a zátylku vypadala jako nátěr
  vec3 roots = mix(vHair, min(vHair, plainSkin * 0.8), 0.7 * smoothstep(0.08, 0.25, dot(vHair, vec3(0.3, 0.6, 0.1))));
  vec3 stubble = mix(min(vHair, max(tone, plainSkin * 0.82)), roots, smoothstep(0.1, 0.6, vCover));
  diffuseColor.rgb *= clamp(mix(tone, stubble, scalp * mix(0.85, 0.4, thinned)), 0.0, 0.95);
  // otevřená ústa jsou uvnitř stejně tmavá, ať je světlo odkudkoli a síť jakkoli řídká
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.009, 0.011), smoothstep(0.35, 0.9, vZone.y) * step(fp.y, -1.2));
  if (vCover > 0.0 || uLook.y > 0.5) {
    // pod účesem a čepicí krátké vlasy u kořínků: okraj je zrnitý, uvnitř souvislé
    float grain = texture2D(uTile, vNormalMapUv * 90.0).a, rooted = vCover;
    // ústup vlasů po bodech, ne po vrcholech: jinak by okraj kopíroval trojúhelníky sítě
    if (uLoss.x + uLoss.y > 0.0) rooted *= 1.0 - 0.96 * smoothstep(0.35, 1.0, hairLoss((vRest - uEyeAt) / uEyeAt.x, uLoss) + 0.25 * (grain - 0.5));
    float cover = smoothstep(0.1, 1.0, rooted + 0.6 * (grain - 0.5));
    cover *= 1.0 - brow;
    // na spánku a nad uchem je účes pod čepicí stažený ke kůži, vlasy tam proto nese kůže sama
    // (linie od lemu šikmo dolů před ucho; samotné ucho zůstává holé)
    float gr = 0.5 * (grain - 0.5), back = (uEyeAt.z - vRest.z) / uEyeAt.x + gr, line = 1.22 - 0.8 * fp.y;
    float side = smoothstep(line - 0.1, line + 0.6, back) * smoothstep(-1.1, -0.4, fp.y + gr); // do kůže přechází asi centimetr a půl
    cover = max(cover, uLook.y * side * mix(1.0, smoothstep(0.02, 0.2, fp.y), smoothstep(1.9, 2.05, back)));
    diffuseColor.rgb = mix(diffuseColor.rgb, min(roots * mix(0.7, 1.15, grain) + 0.004, vec3(0.95)), cover * mix(0.92, 0.45, thinned));
  }
  if (uFace.w > 0.0) {
    // strniště a krátké vousy: tváře pod lícními kostmi, brada a knír, rty zůstávají volné; nikdy nejsou světlejší než kůže
    float zone = beardZone(fp, (uEyeAt.z - vRest.z) / uEyeAt.x, uLook.w);
    // kolem čelisti se měří po obvodu, jinak by se chloupky na bocích tváře slily do pruhů
    vec2 bp = vec2(2.5 * atan(vRest.x, vRest.z - uEyeAt.z + 2.6 * uEyeAt.x), (vRest.y + 0.35 * vRest.z) / uEyeAt.x);
    float far = smoothstep(0.02, 0.12, fwidth(bp.y)), tuft = hairNoise(bp * vec2(7.0, 4.0));
    // chloupky se po chomáčích stáčejí do stran
    vec2 lean = bp + vec2(0.35 * (tuft - 0.5) * fract(bp.y * 0.5), 0.0);
    float hairs = mix(0.65 * hairNoise(lean * vec2(34.0, 9.0)) + 0.35 * hairNoise(lean * vec2(71.0, 15.0) + 7.0), 0.5, far);
    // odstín vousů je tlumenější odstín vlasů (rezavá by na kůži svítila), jen nikdy světlejší než dvě třetiny kůže; k okraji řídnou po chomáčích
    vec3 beard = mix(vHair, vec3(dot(vHair, vec3(0.3, 0.6, 0.1))), 0.4) * mix(0.3, 1.45, hairs) * mix(vec3(0.88, 0.9, 0.95), vec3(1.2, 1.04, 0.86), tuft) + 0.004;
    // samotný knír je hustý a proti holé tváři musí být zřetelný
    if (uLook.w > 1.5) beard *= 0.7;
    // na tmavé pleti ale šediny a světlé vousy zůstanou světlé, jinak by k bílým vlasům zčernaly
    float deep = 1.0 - smoothstep(0.05, 0.14, dot(vPal, vec3(0.3, 0.6, 0.1)));
    beard *= min(1.0, max(dot(diffuseColor.rgb, vec3(0.66)), 0.45 * deep * dot(vHair, vec3(1.0))) / max(dot(beard, vec3(1.0)), 1e-3));
    float thick = smoothstep(0.5, 0.85, uFace.w), dense = clamp(zone * 1.25 + 0.55 * (hairs - 0.5) + (uLook.w > 1.5 ? 0.08 : 0.35) * (tuft - 0.5), 0.0, 1.0) * smoothstep(0.0, uLook.w > 0.5 && uLook.w < 1.5 ? 0.75 : 0.6, zone);
${bristles ? `    // čím výš nad kůží a blíž k okraji, tím méně chloupků tam dosáhne
    if (hairs < 0.2 + 0.42 * vShell + 0.75 * (1.0 - dense) || (uLook.w > 1.5 && vShell > 0.01)) discard;
    diffuseColor.rgb = beard * mix(0.75, 1.3, vShell);` : `    diffuseColor.rgb = mix(diffuseColor.rgb, beard, mix(zone * min(1.0, 1.75 * uFace.w) * (0.55 + 0.45 * hairs) * 0.8, dense * (uLook.w > 1.5 ? 0.96 : uLook.w > 0.5 ? 0.76 : 0.84), thick));`}
    bristled = thick * dense; bristle = hairs * bristled * (1.0 - far);
  }
  if (uSoot > 0.0 && front > 0.0) {
    // saze rozetřené prsty po čele, tvářích, nosu a bradě; oči a rty zůstávají čisté
    vec2 er = (vec2(abs(fp.x), fp.y) - vec2(1.0, 0.05)) / vec2(0.75, 0.45), mo = (fp - vec2(0.0, -2.12)) / vec2(0.95, 0.38);
    // natočený a zkroucený šum ve třech velikostech, jinak by byla vidět jeho čtvercová mřížka; zrno rozptýlí okraj do kůže
    vec2 sp = mat2(0.8, 0.6, -0.6, 0.8) * fp, warp = vec2(hairNoise(sp * 0.9 + 7.3), hairNoise(sp.yx * 1.1 + 19.1)) - 0.5;
    float smear = 0.5 * hairNoise(sp * 0.8 + 1.8 * warp + 3.1) + 0.3 * hairNoise(mat2(0.6, 0.8, -0.8, 0.6) * fp * 2.1 + 1.4 * warp) + 0.2 * hairNoise(sp * 5.3 + 2.0 * warp) + 0.12 * (hairNoise(fp * 21.0) - 0.5);
    float black = smoothstep(0.28, 0.66, smear) * smoothstep(0.7, 1.15, length(er)) * smoothstep(0.8, 1.3, length(mo)) * smoothstep(-4.2, -3.2, fp.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.016, 0.015), black * uSoot * front);
  }
  // punčocháče: noha v jiné barvě než kůže, na bocích hustší; neprůhledné plavky z barvy TOP
  float tights = smoothstep(0.4, 0.6, vZone.x) * step(0.0004, dot(vLeg - vPal, vLeg - vPal));
  diffuseColor.rgb = mix(diffuseColor.rgb, vLeg * mix(1.0, dot(sr, vec3(0.33)), 0.4), tights * 0.92);
  float suit = 0.0;
  if (uSuit.x > 0.0) {
    vec3 sp = vRest / uSuit.x;
    // 0 šortkové (látka pod nimi), 1 přiléhavé pánské, 2 jednodílné, 3 dvoudílné
    float ax = abs(sp.x), lo = 0.458 + max(0.0, ax - 0.03) * 0.72, hi = sp.z < 0.0 ? 0.73 : 0.738 + 0.016 * smoothstep(0.012, 0.05, ax), soft = max(0.0015, fwidth(sp.y));
    if (uSuit.y < 1.5) { lo = 0.425; hi = uSuit.y < 0.5 ? 0.566 : 0.558; }
    suit = smoothstep(0.0, soft, sp.y - lo) * smoothstep(0.0, soft, hi - sp.y);
    // paže v klidové póze visí vedle boků
    suit *= smoothstep(0.55, 0.45, vArm);
    // ramínko leží vedle krku, kde váhy paže přecházejí po vrcholech: ořezané podle nich by mělo zubatý okraj
    // a kreslí se v soustavě hrudníku: kůže ramene se při zvednuté paži pod ním posouvá a ramínko zůstane rovné
    vec3 worn = vChest / uSuit.x;
    float side = abs(worn.x), strap = max(0.0015, fwidth(side));
    if (uSuit.y > 1.5) { suit = max(suit, smoothstep(-0.5, 0.5, (side - 0.0412) / strap) * smoothstep(0.5, -0.5, (side - 0.0548) / strap) * step(hi - 0.01, sp.y) * step(max(sp.y, worn.y), 0.88)); }
    // dvoudílné: pruh kůže v pase
    if (uSuit.y > 2.5) suit *= max(smoothstep(0.0, soft, 0.556 - sp.y), smoothstep(0.0, soft, sp.y - 0.652));
    diffuseColor.rgb = mix(diffuseColor.rgb, vTop, suit);
  }
  // běžecké legíny: neprůhledná hladká látka od pasu dolů, pas a šev po straně
  float legPx = max(fwidth(vRest.y), 1e-5);
  if (uLegs > 0.0) {
    float knit = smoothstep(uLegs + 0.001, uLegs - 0.001, vRest.y) * smoothstep(0.55, 0.45, vArm);
    diffuseColor.rgb = mix(diffuseColor.rgb, vLeg * (1.0 - 0.3 * (1.0 - smoothstep(0.001, 0.002 + legPx, abs(vRest.y - uLegs + 0.045)))), knit);
    suit = max(suit, knit);
  }${glove ? `\n  if (vArm > 0.5 && vRest.y < uGlove) diffuseColor.rgb = uGloveColor * mix(0.75, 1.0, dot(sr, vec3(0.33)));` : ''}${glove?.cropped ? `
  // nakrátko střižené spánky pod čepicí, uši zůstávají volné
  vec2 hd = vec2(vRest.y - uEyeAt.y, vRest.z - uEyeAt.z);
  float ear = smoothstep(0.03, 0.036, length((hd - vec2(-0.018, -0.108)) * vec2(0.85, 1.2)));
  float cut = smoothstep(-0.058, -0.066, hd.y) * smoothstep(mix(-0.055, -0.022, smoothstep(-0.13, -0.09, hd.y)) - 0.008, mix(-0.055, -0.022, smoothstep(-0.13, -0.09, hd.y)) + 0.012, hd.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, min(vHair * 0.8 + 0.008, diffuseColor.rgb), cut * ear * (0.6 + 0.35 * texture2D(uTile, vNormalMapUv * 70.0).a));` : ''}`)
      .replace('#include <normal_fragment_maps>', NORMAL_DETAIL('46.0', '0.09', 'uTile') + `
  {
    // chloupky lámou světlo, vousy se neleskou jako kůže; derivace mimo podmínku, na jejím okraji by nebyly definované
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1), high = 0.0009 * bristle;
    vec3 bumped = normalize(abs(det) * normal - sign(det) * (dFdx(high) * r1 + dFdy(high) * r2));
    if (bristled > 0.0) normal = bumped;
  }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(roughness + 0.1 * (texture2D(uTile, vNormalMapUv * 46.0).a - 0.5), 0.88, suit), 0.8, bristled);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  #if NUM_DIR_LIGHTS > 0
  {
    // podpovrchový rozptyl: na přechodu do stínu světlo prosvítá, nejdál červené
    float nl = dot(normal, directionalLights[0].direction);
    vec3 wrap = max(vec3(0.0), (vec3(nl) + vec3(0.24, 0.13, 0.1)) / vec3(1.24, 1.13, 1.1)) - max(0.0, nl);
    reflectedLight.directDiffuse += max(wrap, vec3(-0.06)) * directionalLights[0].color * BRDF_Lambert(diffuseColor.rgb) * 0.55;
  }
  #endif`);
  });
  return m;
}

/**
 * Vlasy: odstín palety × kresba pramenů. `fur` = krátký střih v několika slupkách (`aShell`), které dávají objem a měkký
 * obrys; `strands` = dlouhé vlasy z pramenů. `shape` = u rozpuštěných vlasů síla pramenů svisle podél textury
 * (culík je má napříč, proto 0). `fall` = splývající vlasy na ramena a níž, 1 = zkrácené k lopatkám, u delších úměrně méně: jak vysoko od konců řídnou.
 */
export function hairMaterial(palette: THREE.Color[], map: THREE.Texture, kind: 'fur' | 'strands', capEye?: readonly number[], shape = 0, edged = false, crop?: { eye: readonly number[]; volume: number; recede: number; crown: number; ear?: EarOutline | null; /** poloviční šířka lebky nad uchem (m) */ side?: number; /** rovina čelenky (`bandPlane`) */ band?: THREE.Vector4; /** méně slupek (postava mimo Ultra) */ sparse?: boolean; /** mokré vlasy plavce */ wet?: boolean }, fall = 0): THREE.MeshStandardMaterial {
  const fur = kind === 'fur';
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.68, side: fur && !crop?.recede && !crop?.crown ? THREE.FrontSide : THREE.DoubleSide, alphaTest: 0.3, alphaToCoverage: true, forceSinglePass: true });
  // částečné pokrytí se bere z alfy, v obraze ale musí zůstat plná, jinak jím prosvítá stránka pod plátnem
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.ZeroFactor;
  m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneFactor;
  patch(m, `ultra-hair-${kind}${edged ? '-edge' : ''}`, { uAvatarPal: { value: palette }, uCapEye: { value: new THREE.Vector3(...(capEye ?? [0, 0, 0])) }, uFall: { value: fall }, uShape: { value: shape }, uPlain: { value: crop?.sparse ? 1 : 0 }, ...(edged && !fur && { uWet: { value: crop?.wet ? 1 : 0 }, uHeadEye: { value: new THREE.Vector3(...(crop?.eye ?? [0.03, 0, 0])) } }), ...((fur || edged) && { uBand: { value: crop?.band ?? new THREE.Vector4() } }), ...(fur && { uSparse: { value: crop?.sparse ? 1 : 0 }, uCrop: { value: new THREE.Vector3(crop?.volume ?? 1, crop?.recede ?? 0, crop?.crown ?? 0) }, uHeadEye: { value: new THREE.Vector3(...(crop?.eye ?? [0.03, 0, 0])) }, uEar: { value: earPlanes(crop?.ear ?? null) }, uEarSide: { value: (crop?.side ?? 0) + 0.3 * (crop?.eye[0] ?? 0) } }) }, (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uCapEye;\nvarying vec3 vHairAt;' + UNDER_CAP)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vHairAt = position;
  if (uCapEye.y > 0.0) {
    transformed.xz = underCap(transformed.xz, position.y - uCapEye.y, 1.0);
    // culík vychází zpod lemu: jeho horní konec za hlavou se vysune pod čepici
    float eyeW = abs(uCapEye.x), tail = smoothstep(4.3, 4.9, (uCapEye.z - position.z) / eyeW) * smoothstep(-2.6, -0.2, (position.y - uCapEye.y) / eyeW);
    transformed.y += 0.55 * eyeW * tail; transformed.z += 0.45 * eyeW * tail;
  }`);
    if (edged) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aEdge;\nattribute float aCap;\nvarying float vEdge;\nvarying float vCap;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vEdge = aEdge; vCap = aCap;');
    if (fur) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aShell;\nattribute vec3 aSkull;\nvarying vec3 vRoot;\nvarying float vShell;\nuniform vec3 uCrop;\nuniform vec4 uBand;\nuniform vec3 uHeadEye;' + HAIR_LOSS)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  // ústup se řídí místem, odkud vlasy rostou, stejně jako u kůže pod nimi; síť sama stojí i dva centimetry nad ním
  vRoot = (position + aSkull - uHeadEye) / uHeadEye.x;
  vec3 rim = vRoot;
  float thin = 0.5 * smoothstep(0.0, 0.6, hairLoss(rim, uCrop.yz)) + 0.3 * hairLoss(rim + vec3(0.0, 0.3, 0.6), uCrop.yz) + 0.2 * hairLoss(rim + vec3(0.0, 0.6, 1.2), uCrop.yz);
  // síť účesu stojí i přes centimetr nad lebkou: prořídlé vlasy a vlasy pod čepicí k ní přilehnou, k okraji pleše úplně
  float bare = smoothstep(0.02, 0.2, max(uCrop.y, uCrop.z)) * mix(0.5, 1.0, smoothstep(0.0, 0.4, max(thin, hairLoss(rim + vec3(0.0, 1.2, 2.4), uCrop.yz))));
  // pod čepicí leží dva milimetry nad stejně staženou kůží (underCap): níž by jimi prosvítala, výš by prošly krempou
  float under = step(1e-3, uCapEye.y) * smoothstep(-0.6, 0.9, (position.y - uHeadEye.y) / uHeadEye.x);
  transformed += aSkull * max(bare, under) + normal * max(0.0012 * bare, 0.002 * under);
  // čelenka pramínky přimáčkne k hlavě
  float bound = step(1e-4, uBand.w) * (1.0 - smoothstep(uBand.w, uBand.w + 0.012, abs(position.y - uBand.x + uBand.y * (uBand.z - position.z))));
  transformed += normal * aShell * 0.0055 * uCrop.x * (1.0 - 0.8 * thin) * (1.0 - 0.5 * under) * (1.0 - 0.9 * bound); vShell = aShell;`);
    }
    sh.fragmentShader = sh.fragmentShader
      // vnitřní pramen má v síti trojúhelníky obrácené proti normálám: kde vykoukne, byla by z něj tmavá ploška
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  if (uFall > 0.0) { vec3 own = normalize(vNormal); normal = dot(own, normalize(vViewPosition)) < -0.25 ? -own : own; nonPerturbedNormal = normal; }`)
      .replace('#include <common>', `#include <common>\nuniform vec3 uCapEye;\nuniform float uShape;\nuniform float uFall;\nuniform float uPlain;\nvarying vec3 vHairAt;${fur ? `\nvarying vec3 vRoot;\nuniform vec3 uEar[${EAR_SIDES}];\nuniform float uEarSide;\nvarying float vShell;\nuniform float uSparse;\nuniform vec3 uCrop;\nuniform vec3 uHeadEye;${HAIR_LOSS}\nfloat crisp(float a) { return smoothstep(0.3, 0.3 + max(fwidth(a), 1e-4), a); }` : ''}${edged ? `\nuniform vec4 uBand;\nvarying float vEdge;\nvarying float vCap;${fur ? '' : '\nuniform float uWet;\nuniform vec3 uHeadEye;'}` : ''}`)
      .replace('#include <map_fragment>', `
  // pod lemem čepice nesmí na čelo vykukovat zubatý okraj účesu
  if (uCapEye.y > 0.0) {
    vec3 hp = (vHairAt - uCapEye) / abs(uCapEye.x);
    if (abs(vHairAt.x) < 2.2 * abs(uCapEye.x) && hp.y > 0.0 && hp.z > -2.2) discard;
  }
  vec4 ht = texture2D(map, vMapUv);
  float hl = ht.g * ht.g;
  diffuseColor.a = ht.a;${edged ? `
  // volné vlásky a prameny (ultraHairStrands.ts) nemají kresbu z textury
  bool wisp = vEdge > 0.95;
  float d = abs(vMapUv.x - 0.5) * 2.0, dw = max(fwidth(d), 1e-4);
  // vlásek přes čelenku by na ní vypadal jako škrábanec, leží pod ní
  if (wisp && abs(vHairAt.y - uBand.x + uBand.y * (uBand.z - vHairAt.z)) < uBand.w) discard;
  if (wisp) {
    // uv.x = místo napříč stužkou, uv.y = jak široký je vlásek uvnitř; tenčí než bod obrazu úměrně zeslábne
    hl = 0.42;
    diffuseColor.a = clamp((vMapUv.y - d) / dw + 0.5, 0.0, 1.0) * min(1.0, 2.0 * vMapUv.y / dw);
  }` : ''}
  float tip = 1.0;${fur ? `
  // pramínek dosáhne tím výš, čím je proti okolí světlejší (rozdíl dvou úrovní mipmap)
  float around = texture2D(map, vMapUv, 4.0).g; around *= around;
  float lift = 0.5 + 1.6 * (hl - around) / max(around, 0.05);
  // okraj účesu řídne měkce: základ podle krytí textury, vyšší slupky až dál od okraje; pramínky uvnitř zůstanou ostré
  diffuseColor.a = smoothstep(0.08 + 0.5 * vShell, 0.72 + 0.25 * vShell, ht.a);
  // rub smí být vidět jen u spodní slupky (okraj pleše); u vyšších by kolem hlavy kreslil tmavé čárky
  float reach = crisp(smoothstep(-0.25, 0.25, lift - vShell));
  if (vShell > 0.01 && !gl_FrontFacing) discard;
  if (vShell > 0.01) diffuseColor.a *= reach;
  // prořídlé vlasy leží těsně u hlavy a zjednodušené postavě chybí slupky mezi nimi: na obrysu by z vyšších slupek zbyly jen odtržené čárky ve vzduchu
  if (vShell > 0.01 && (uSparse > 0.5 || max(uCrop.y, uCrop.z) > 0.0)) diffuseColor.a *= smoothstep(0.38, 0.55, dot(normalize(vNormal), normalize(vViewPosition)));
  // přes ucho sahají jen konečky na jeho okraji; vlasy schované za boltcem zůstanou, jinak by tudy zepředu prosvítalo pozadí
  float ear = 1.0;
  for (int i = 0; i < ${EAR_SIDES}; i++) ear = min(ear, dot(uEar[i], vec3(vHairAt.zy, 1.0)));
  diffuseColor.a *= 1.0 - smoothstep(0.001, 0.003, ear + 0.001 * (clamp(lift, 0.0, 1.0) - 0.5)) * max(smoothstep(0.004, 0.007, ear), smoothstep(-0.0015, 0.0015, abs(vHairAt.x) - uEarSide));
  // ustupující vlasy řídnou po pramíncích
  float gone = hairLoss(vRoot, uCrop.yz);
  vec3 hp = vHairAt - uHeadEye;
  float hair = atan(hp.x, hp.z + 3.0 * uHeadEye.x) * 70.0 + hp.y / uHeadEye.x * 9.0, hairWide = fwidth(hair);
  if (gone > 0.02) {
    // jednotlivé chloupky podle úhlu kolem hlavy: okraj zvolna řídne místo zubů po chomáčích
    float h0 = floor(hair), h1 = fract(hair);
    float each = mix(fract(sin(h0 * 12.9898) * 43758.5453), fract(sin((h0 + 1.0) * 12.9898) * 43758.5453), h1 * h1 * (3.0 - 2.0 * h1));
    each = mix(0.5, each, 1.0 - smoothstep(0.4, 1.0, hairWide));
    float brow = smoothstep(0.85, 0.3, gone + 0.4 * (each - 0.5) + 0.75 * vShell - 0.12 * (clamp(lift, 0.0, 1.0) - 0.5));
    // na spánku leží vlasy napříč, okraj tam kreslí pramínky sítě; chloupky nad čelem by z něj udělaly hřeben
    float temple = smoothstep(0.85, 0.55, gone) * mix(1.0, smoothstep(-0.14, 0.14, 0.25 + lift * 0.45 - gone - vShell * 0.5), smoothstep(0.0, 0.1, gone));
    diffuseColor.a *= mix(brow, temple, smoothstep(1.5, 2.2, abs(vRoot.x + 1.0)));
    if (gone > 0.9) discard;
  }${edged ? `
  // volné vlásky nad prořídlou hlavou by visely ve vzduchu
  if (wisp && (uCrop.y > 0.0 || uCrop.z > 0.0) && vHairAt.y - uHeadEye.y > 1.4 * uHeadEye.x) discard;` : ''}
  tip = mix(0.85, 1.05, vShell);
  hl = mix(hl, around, 0.35) * 0.75 + 0.2;` : `
  // jemné vlásky podél pramene, zdálky splynou
  float thin = 0.0, soft = 0.0, fine = vMapUv.x * 1100.0, lockAt = vMapUv.x * 130.0, shape = uShape;${edged ? `
  // vlasy stažené po hlavě se sbíhají k culíku: pramínky jdou po polednících kolem osy od něj k obličeji
  bool cap = vCap > 0.3 && !wisp;
  float around = 0.0;
  if (cap) {
    vec3 q = (vHairAt - uHeadEye) / uHeadEye.x - vec3(0.0, 2.0, -5.9);
    around = atan(q.x, 0.983 * q.y + 0.183 * q.z);
    fine = around * 190.0; lockAt = around * 26.0; shape = 0.75;
  } else if (vCap > 0.1 && !wisp) {
    // drdol: pramínky běží podél závitů a jsou stejně tmavé jako vlasy na hlavě
    fine = vMapUv.x * 620.0; lockAt = vMapUv.x * 190.0; shape = 0.9; hl *= 0.62;
  }` : ''}
  float seen = 1.0 - smoothstep(0.3, 0.9, fwidth(fine));
  float f0 = floor(fine), f1 = fract(fine);
  float strand = mix(fract(sin(f0 * 12.9898) * 43758.5453), fract(sin((f0 + 1.0) * 12.9898) * 43758.5453), f1 * f1 * (3.0 - 2.0 * f1));
  hl *= 1.0 + (strand - 0.5) * 0.7 * seen;
  float l0 = floor(lockAt), l1 = fract(lockAt);
  float lock = mix(fract(sin(l0 * 78.233) * 43758.5453), fract(sin((l0 + 1.0) * 78.233) * 43758.5453), l1 * l1 * (3.0 - 2.0 * l1));
  hl *= 1.0 + (lock - 0.5) * 0.35 * shape;
  float wispAt = vMapUv.x * 370.0, split = 1.0 - smoothstep(0.5, 1.1, fwidth(wispAt));
  if (uFall > 0.0 ${edged ? '&& !wisp' : ''}) {
    // kresba rozpuštěných vlasů dolů tmavne až k černé (vnitřní vrstva vpravo má totéž v menším): srovnat, ke koncům o něco světlejší
    float fallen = vMapUv.x > 0.62 ? (vMapUv.y - 0.117) / 0.6 : vMapUv.y, level = mix(1.0, 0.31, smoothstep(0.42, 0.82, fallen));
    hl = min(1.0, hl / (level * level));
    hl = mix(hl, 0.5 + 0.4 * (strand - 0.5) * seen, smoothstep(0.84, 0.91, fallen)) * (1.0 + 0.2 * smoothstep(0.5, 0.95, fallen));
    // konce nejsou uříznuté podle pravítka: tenké pramínky (asi 3 mm) i vlásky končí každý jinde, teprve zdálky splynou v řídnoucí okraj
    float w0 = floor(wispAt), w1 = fract(wispAt);
    float thinWisp = mix(fract(sin(w0 * 39.425) * 43758.5453), fract(sin((w0 + 1.0) * 39.425) * 43758.5453), w1 * w1 * (3.0 - 2.0 * w1));
    float reach = 0.08 + 0.06 * uFall;
    thin = clamp((fallen - 0.955) / reach + 1.0 + 0.12 * (lock - 0.5), 0.0, 1.0);
    // ve zjednodušené postavě (uPlain) končí jen celé pramínky: vlásky by v koncích nechaly světlé tečky
    float at = mix(mix(0.5, thinWisp, split) * 0.6 + mix(0.5, strand, seen) * 0.4, mix(0.5, thinWisp, split), uPlain), soft = mix(0.5, 0.17, split);
    diffuseColor.a *= smoothstep(-soft, soft, (1.0 - thin) * (1.0 + 2.0 * soft) - soft - at);
  }${edged ? `
  // okraj u obličeje řídne po vláscích: každý začíná jinde a zdálky splynou v měkký přechod, nikdy v zuby po bodech
  if (cap) {
    vec2 near = (vHairAt.yz - uHeadEye.yz) / uHeadEye.x;
    // v milimetrech od okraje; na spánku před uchem vlasy řídnou déle než nad čelem, na zátylku rychleji
    float inside = vEdge * 38.25, low = mix(1.0 + 0.6 * smoothstep(1.8, 0.4, near.x), 0.5, smoothstep(-2.4, -2.8, near.y)), start = 8.0 * low * (0.55 * mix(0.5, strand, seen) + 0.45 * lock);
    if (vCap > 0.95) diffuseColor.a = 1.0;
    hl *= 1.0 - 0.4 * smoothstep(-4.9, -5.6, near.y); // u kořene culíku jsou vlasy stažené a ve stínu
    soft = 1.0 - smoothstep(15.0, 17.0, inside / low);
    diffuseColor.a *= smoothstep(0.0, 7.0 * low, inside - 0.5 - start);
  } else if (!wisp && uShape < 0.5) {
    // konec culíku vybíhá do pramenů (v centimetrech od špičky); mokrý je slepený a kratší, takže při záklonu nezajede do zad
    if (vCap < 0.1) diffuseColor.a *= smoothstep(0.0, 1.2, vEdge * 26.8 - 9.0 * uWet - 5.5 * (0.35 * mix(0.5, strand, seen) + 0.65 * lock));
  } else if (!wisp) diffuseColor.a *= smoothstep(0.0, 0.28, vEdge * 1.28 - 0.7 * mix(0.5, strand, seen));` : ''}`}
  // u kořínků tma, na povrchu světlejší konce; velmi tmavé vlasy si nechají čitelnou kresbu
  diffuseColor.rgb = (vPal * 1.15 + 0.004) * (0.35 + 1.55 * hl) * tip;${edged && !fur ? `
  // mokré vlasy jsou tmavší a lesklejší, nejvíc na koncích ve vodě
  float wet = uWet * mix(0.3, 1.0, smoothstep(2.4, -2.0, (vHairAt.y - uHeadEye.y) / uHeadEye.x));
  diffuseColor.rgb *= 1.0 - 0.5 * wet;` : ''}`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(roughness + 0.5 * (0.35 - hl), ${kind === 'strands' ? '0.5' : '0.3'}, 0.9)${edged && !fur ? ' * (1.0 - 0.35 * wet)' : ''};`);
    // krytí okraje se bere přímo z alfy (vyhlazení ho rozdělí mezi vzorky); práh by ho vrátil na zubaté ano/ne
    if (fur) sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', '  if (diffuseColor.a < 0.2) discard;');
    // řídnoucí konce totéž, jinde drží pramínky ostrou hranu
    else sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `
  float cut = smoothstep(alphaTest, alphaTest + max(fwidth(diffuseColor.a), 1e-4), diffuseColor.a);
  diffuseColor.a = mix(cut, diffuseColor.a, max(soft, smoothstep(0.0, 0.2, thin)));
  if (diffuseColor.a < 0.12) discard;`);
    // odlesk na vlasech je slabý a má i jejich barvu; plný odraz pod malým úhlem by je v protisvětle zbělil do průsvitna
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  material.specularF90 = 0.3;
  material.specularColor = material.specularColorBlended = 0.03 + 0.12 * diffuseColor.rgb;`);
    // vlásky leží vedle sebe jako válečky: lesk se roztříští do pramenů místo hladké skvrny jako na přilbě
    if (!fur) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `
  vec3 hx = dFdx(vViewPosition), hy = dFdy(vViewPosition);
  vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv);
  vec3 acrossHair = hx * uy.y - hy * ux.y;
  float acrossLen = length(acrossHair);
${edged ? `float ax = dFdx(around), ay = dFdy(around);
  if (cap) {
    acrossHair = ax * cross(hy, normal) + ay * cross(normal, hx); acrossLen = abs(ax) + abs(ay) < 0.5 ? length(acrossHair) : 0.0;
  }
  ` : ''}if (acrossLen > 1e-9) normal = normalize(normal + acrossHair / acrossLen * ((strand - 0.5) * 0.8 * seen + (lock - 0.5) * 0.55) * shape);`);
  });
  return m;
}

/**
 * Oči, obočí a řasy jedním voláním (`mergeParts` v tomhle pořadí). Oči jsou neprůhledné až na rohovku, která jen přičte
 * odlesk; obočí a řasy se prolínají podle alfy, proto se jí na konci vynásobí. `eye` = levé oko, `shape` = zvednutí vnitřních
 * konců obočí v násobcích poloviční rozteče očí, `dense` = hustota obočí −1 až 1, `lashes` = 0 řasy nekreslí (zdálky).
 */
export function featureMaterial(palette: THREE.Color[], maps: { eye: THREE.Texture; brows: THREE.Texture; lashes: THREE.Texture }, iris: THREE.Color, eye: readonly number[], shape = 0, dense = 0, lashes: THREE.IUniform<number> = { value: 1 }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: maps.eye, roughness: 0.68, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  patch(m, 'ultra-features', { uAvatarPal: { value: palette }, uIris: { value: iris }, uBrowMap: { value: maps.brows }, uLashMap: { value: maps.lashes }, uCapEye: { value: new THREE.Vector3(...(eye as [number, number, number])) }, uShape: { value: shape }, uDense: { value: dense }, uLashes: lashes }, (sh) => {
    // klidný výraz: vnitřní konce obočí výš, vnější níž, jinak se postavy mračí
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uCapEye;\nuniform float uShape;\nvarying float vPiece;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vPiece = aMeta.w;
  if (abs(aMeta.w - 1.0) < 0.5) {
    float browAt = abs(position.x) / max(abs(uCapEye.x), 1e-4);
    transformed.y += abs(uCapEye.x) * uShape * (1.25 * smoothstep(1.7, 0.4, browAt) - 0.35 * smoothstep(1.3, 2.0, browAt));
    transformed.z += abs(uCapEye.x) * 0.04 * step(1e-5, uShape);
  }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uIris;\nuniform float uDense, uLashes;\nuniform sampler2D uBrowMap, uLashMap;\nvarying float vPiece;')
      .replace('#include <map_fragment>', `
  float cornea = 0.0;
  if (vPiece < 0.5) {
    if (!gl_FrontFacing) discard;
    // rohovka je v textuře průhledná: přidá jen odlesk (násobeno alfou), bulva je neprůhledná
    vec4 et = texture2D(map, vMapUv);
    cornea = step(0.88, vMapUv.x) * step(0.88, vMapUv.y);
    float irisK = smoothstep(0.35, 0.7, (et.r - et.g) / max(et.r, 0.004)) * smoothstep(0.004, 0.02, et.r);
    et.rgb = mix(et.rgb * vec3(0.86, 0.84, 0.84), uIris * et.r * 5.0, irisK);
    diffuseColor = vec4(et.rgb * (1.0 - cornea), 1.0 - cornea);
  } else if (vPiece < 1.5) {
    // řidší obočí ztratí nejdřív jemné chloupky na okrajích, hustší je má plné; bývá tmavší než světlé vlasy
    diffuseColor.a = clamp(texture2D(uBrowMap, vMapUv).a * (1.15 + (uDense > 0.0 ? 0.95 : 0.35) * uDense) + 0.2 * min(uDense, 0.0), 0.0, 1.0);
    if (diffuseColor.a < 0.12) discard;
    diffuseColor.rgb = vPal * mix(0.85, 0.36, smoothstep(0.03, 0.4, dot(vPal, vec3(0.3, 0.6, 0.1))));
  } else {
    diffuseColor = vec4(vec3(0.012, 0.009, 0.008), texture2D(uLashMap, vMapUv).a);
    if (uLashes < 0.5 || diffuseColor.a < 0.05) discard;
  }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPiece < 0.5 ? mix(0.32, 0.06, cornea) : vPiece < 1.5 ? 0.68 : 0.8;')
      // odraz oblohy v rohovce i bez mapy prostředí
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  vec3 er = reflect(-normalize(vViewPosition), normal);
  float sky = smoothstep(0.1, 0.7, (vec4(er, 0.0) * viewMatrix).y);
  reflectedLight.indirectSpecular += irradiance * RECIPROCAL_PI * sky * cornea * (0.03 + 0.5 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 5.0));`)
      .replace('#include <premultiplied_alpha_fragment>', '  if (vPiece > 0.5) gl_FragColor.rgb *= gl_FragColor.a;');
  });
  return m;
}

let blank: THREE.DataTexture | null = null;
/** rovná normála: zapne tečnou soustavu materiálu, detail přidá dlaždice */
export function blankNormal(): THREE.DataTexture {
  if (!blank) {
    blank = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    blank.userData.shared = true;
    blank.needsUpdate = true;
  }
  return blank;
}
