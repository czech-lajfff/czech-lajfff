// Stromy, keře a živé ploty (#208). Jedna sdílená geometrie pro všechny druhy a období: kmen a čtverce otočené ke
// kameře. Vertex shader je podle druhu rozmístí do koruny a podle dne v roce z nich udělá chomáče listí, květ, nebo
// holé větve vedoucí z kmene; u smrku a modřínu patra větví nad sebou, u živých plotů stěny. Dlaždice = jeden draw call
// hrubého modelu; stromy kolem kamery v ní shader vynechá a jemnější model jim kreslí dva prstence (`TreeRings`).
import * as THREE from 'three';
import { isHedge, KIND, TREE_KINDS } from './treeKinds';
import { mulberry32 } from '../core/util';
import type { TreeArrays } from './workerProtocol';
import { treeCountAtDensity } from './treeDensity';
import { TREE_SHAPE } from './treeShapes';
import { VARIANTS, hex, seasonTable } from './seasons';
import { ATLAS_CELL, ATLAS_CUT, atlasMips, drawAtlas } from './treeAtlas';
import { surfaceUniforms } from './surfaceWeather';
import { WOOD_SHADE_MAX, WOOD_SNOW_FULL } from './treeSnow';
import { SCREEN_DOOR } from './lodDither';
import { applySeeThrough } from './seeThrough';
import type { Obstacle } from './wholeFade';
import { WOODS_CAP, FAR_STRIDE, THIN_WIDE, BLOCK_STRIDE, FAR_REACH, farBlocks, farCount, farFree, farMatrix, farNeed, type FarWoods } from './farWoods';
import { LOD_BAND, LOD_DIST } from './viewLod';
import { ultraMode } from '../render/ultraMode';
import { MID, REACH, TreeView } from './treeView';
import { lampUniforms, lampVertexGlsl } from './lampLight';

/**
 * Geometrie stromu: `sides` = stěn kmene (1 = plochý pás ke kameře, 0 = bez kmene), `clumps` čtverců koruny. Atributy:
 * position = roh čtverce (x, y = ±1) a násobek velikosti (z), u kmene (cos, výška 0–1, sin); aQuad = směr v koruně
 * a pořadí opadu (kmen −1); aBox = bod na kvádru živého plotu a druh prvku (0 stěna, 1 chomáč na hraně, 2 nekreslit, 3 plochý kmen).
 */
export function treeGeometry(sides: number, clumps: number, grow = 1): THREE.BufferGeometry {
  const pos: number[] = [], quad: number[] = [], box: number[] = [], idx: number[] = [];
  if (sides === 1) {
    for (const x of [-1, 1]) for (const y of [0, 1]) { pos.push(x, y, 0); quad.push(x, 0, 0, -1); box.push(0, 0, 0, 3); }
    idx.push(0, 2, 1, 1, 2, 3);
  } else if (sides) {
    for (let i = 0; i <= sides; i++) for (const y of [0, 1]) {
      const a = (i / sides) * Math.PI * 2;
      pos.push(Math.cos(a), y, Math.sin(a)); quad.push(Math.cos(a), 0, Math.sin(a), -1); box.push(0, 0, 0, 2);
    }
    for (let i = 0; i < sides; i++) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
  }
  const rnd = mulberry32(77);
  // stěny plotu: dvě podélné, horní a dvě čelní; ostatní čtverce jsou chomáče podél horních hran
  const FACES: ((x: number, y: number) => [number, number, number])[] = [
    (x, y) => [x, (y + 1) / 2, 1], (x, y) => [-x, (y + 1) / 2, -1], (x, y) => [x, 1, -y], (x, y) => [1, (y + 1) / 2, -x], (x, y) => [-1, (y + 1) / 2, x],
  ];
  // pořadí opadu zamíchané, koruna řídne rovnoměrně
  const order = Array.from({ length: clumps }, (_, i) => i);
  for (let i = clumps - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  for (let i = 0; i < clumps; i++) {
    const y = 1 - (2 * (i + 0.5)) / clumps, r = Math.sqrt(1 - y * y), a = i * 2.39996, b = pos.length / 3, size = grow * (0.88 + rnd() * 0.24);
    const edge = i - FACES.length, along = clumps > FACES.length ? -1 + (2 * (edge + 0.5)) / (clumps - FACES.length) : 0;
    for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      pos.push(cx, cy, size);
      quad.push(Math.cos(a) * r, y, Math.sin(a) * r, (order[i] + 0.5) / clumps);
      if (i < FACES.length) box.push(...FACES[i](cx, cy), 0); else box.push(along, 1, edge % 2 ? 0.5 : -0.5, 1);
    }
    idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aQuad', new THREE.Float32BufferAttribute(quad, 4));
  g.setAttribute('aBox', new THREE.Float32BufferAttribute(box, 4));
  g.setIndex(idx);
  // skutečný tvar dává až shader: obal nejvyššího druhu (topol) v měřítku 1
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 9, 0), 14);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-8, -1, -8), new THREE.Vector3(8, 24, 8));
  return g;
}

/** plný model: trojboký kmen a 13 chomáčů (32 trojúhelníků, strop v tests/unit/trees.test.ts) */
export const treeGeo = treeGeometry(3, 13);
/** druhý prstenec: plochý kmen a 8 větších chomáčů (18 trojúhelníků) */
export const midTreeGeo = treeGeometry(1, 8, 1.24);
/** dlaždice: 6 větších chomáčů bez kmene (12 trojúhelníků) */
export const lowTreeGeo = treeGeometry(0, 6, 1.42);
/** vzdálené dlaždice: 4 chomáče (8 trojúhelníků; strom má v 700 m na 720p ~10 px) */
export const farTreeGeo = treeGeometry(0, 4, 1.7);
/**
 * Nízký model po čtyřech chomáčích: který ze šesti to je, určí v shaderu díl stromu (TREE_PART v instanceColor.x).
 * Holý strom kreslí z dálky jen dvě třetiny větví a stačí mu jediný díl (8 trojúhelníků místo 12), ostatní jsou ze dvou.
 */
export const partTreeGeo = treeGeometry(0, 4);
/** díl stromu × TREE_PART se přičítá k číslu druhu: 1 = čtyři větve holého stromu, 2 a 3 = první čtyři a poslední dva chomáče */
export const TREE_PART = 32;
/** chomáče nízkého modelu seřazené podle opadu: [aQuad], [aBox po rozích] a velikost */
const lowRows = (() => {
  const { position, aQuad, aBox } = lowTreeGeo.attributes, count = position.count / 4;
  const rows = Array.from({ length: count }, (_, i) => i * 4).sort((a, b) => aQuad.getW(a) - aQuad.getW(b));
  const vec = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => new THREE.Vector4(a.getX(i), a.getY(i), a.getZ(i), a.getW(i));
  return { count, quad: rows.map((i) => vec(aQuad, i)), box: rows.flatMap((i) => [0, 1, 2, 3].map((c) => vec(aBox, i + c))), size: rows.map((i) => position.getZ(i)) };
})();

const N = TREE_KINDS.length;
const shapes = TREE_KINDS.map((k) => TREE_SHAPE[k]);
const seasonData = new Float32Array(N * VARIANTS * 2 * 4);
const seasonTex = new THREE.DataTexture(seasonData, N, VARIANTS * 2, THREE.RGBAFormat, THREE.FloatType);

/** barvy a olistění podle druhu a dne v roce (řádky: seasons.ts, seasonTable) */
export const treeSeasonTexture = seasonTex;

const uniforms = {
  uSeason: { value: seasonTex },
  uTreeTex: { value: null as THREE.DataTexture | null },
  /** [spodek koruny, výška, poloměr, poloměr kmene] */
  uShapeA: { value: shapes.map((s) => new THREE.Vector4(s.base, s.height, s.radius, s.trunk)) },
  /** [velikost chomáče, kuželovitost, převis, 1 = patra jehličnanu, −1 = jehličnan bez pater] */
  uShapeB: { value: shapes.map((s) => new THREE.Vector4(s.clump, s.cone, s.droop, s.needles ? (s.cone > 0.6 ? 1 : -1) : 0)) },
  /** kolem tohoto bodu (x, y, z) do vzdálenosti w kreslí stromy prstence, dlaždice je vynechá */
  uRing: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** od této vzdálenosti (m) kreslí plný model jen 8 větších chomáčů ze 13 jako střední (pár stromů v jednom prstenci) */
  uThin: { value: 1e9 },
  uLowQuad: { value: lowRows.quad },
  uLowBox: { value: lowRows.box },
  uLowSize: { value: lowRows.size },
  uBark: { value: shapes.map((s) => new THREE.Vector3(...hex(s.bark))) },
};

/** textura listí a větví (při prvním použití, ~60 ms) */
function atlas(): THREE.DataTexture {
  const mips = atlasMips(drawAtlas()), t = new THREE.DataTexture(mips[0].data, ATLAS_CELL * 2, ATLAS_CELL * 2, THREE.RGFormat, THREE.UnsignedByteType);
  t.mipmaps = mips as unknown as THREE.DataTexture['mipmaps'];
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** sdílený atlas větví a listí (i pro vánoční strom na náměstí) */
export const treeTexture = (): THREE.DataTexture => uniforms.uTreeTex.value ??= atlas();

/** období podle dne v roce: přepočítá tabulku barev a olistění, jen když se den změní */
let seasonDay = -1;
export function setTreeSeason(day: number): void {
  if (day === seasonDay) return;
  seasonDay = day;
  seasonTable(day, seasonData);
  seasonTex.needsUpdate = true;
}

const PARS = `
uniform sampler2D uSeason;
uniform vec4 uShapeA[${N}]; uniform vec4 uShapeB[${N}]; uniform vec3 uBark[${N}];
uniform vec2 uWindVec; uniform float uWindTime; uniform vec4 uRing; uniform float uThin;
uniform vec4 uLowQuad[${lowRows.count}]; uniform vec4 uLowBox[${lowRows.count * 4}]; uniform float uLowSize[${lowRows.count}];
attribute vec4 aQuad; attribute vec4 aBox;
varying vec4 vLeaf; varying vec4 vBloom; varying vec2 vTreeUv;
`;
/** poloha vrcholu ve světě (twP), normála ve světě (twN), barva a výřez textury; stejné pro obraz i stíny */
const shape = (depth: boolean) => `
int part = int(instanceColor.x + 0.5) / ${TREE_PART}, tk = int(instanceColor.x + 0.5) - part * ${TREE_PART}, tv = int(instanceColor.y * ${VARIANTS}.0);
vec4 sA = uShapeA[tk], sB = uShapeB[tk];
vec4 sLeaf = texelFetch(uSeason, ivec2(tk, tv * 2), 0), sBloom = texelFetch(uSeason, ivec2(tk, tv * 2 + 1), 0);
mat3 iM = mat3(instanceMatrix);
vec3 iO = instanceMatrix[3].xyz;
float iS = length(iM[1]);
vec3 camX = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), camY = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), camZ = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
vec3 twP, twN;
float seed = fract(instanceColor.y * 57.0);
vec4 quad = aQuad, box = aBox;
float lump = position.z;
#if TREE_TILE
if (part > 0) {
  // pořadí větví, které holému stromu zbudou, začíná první za přetočením ord (níže)
  int slot = gl_VertexID / 4, row = part == 1 ? (int(ceil((1.0 - seed) * ${lowRows.count}.0 - 0.5)) + slot) % ${lowRows.count} : slot + (part - 2) * 4;
  if (row >= ${lowRows.count}) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  quad = uLowQuad[row]; box = uLowBox[row * 4 + gl_VertexID % 4]; lump = uLowSize[row];
}
#endif
vec2 cellO = vec2(0.5); vec2 cUv = position.xy * 0.5 + 0.5;
float thin = 0.0;
${depth ? '' : '// Kmen = 0, holá větev = záporná retence, olistění = kladná retence podle normály.\nfloat snowUp = 0.0;'}
// koruna v květu před olistěním je také plná
float full = max(sLeaf.a, sBloom.a);
bool hedge = tk == ${KIND.plot} || tk == ${KIND.plot_zeleny};
if (hedge) {
  vec3 hb = box.xyz;
  twP = iO + iM * hb;
  twN = normalize(vec3(0.0, 0.55, 0.0) + (box.w < 0.5 ? normalize(iM[2]) * hb.z + normalize(iM[0]) * hb.x * 0.2 : vec3(0.0, 0.6, 0.0)));
  ${depth ? '' : 'snowUp = max(0.0, twN.y);'}
  if (box.w > 1.5) twP = iO;
  else if (box.w > 0.5) { twP += (camX * position.x + camY * position.y) * (0.2 + 0.16 * iS) - vec3(0.0, 0.1, 0.0); cellO = vec2(0.0); }
  else cUv = fract(vec2(seed, seed * 3.0)) * 0.1 + (position.xy * 0.5 + 0.5) * vec2(0.9, clamp(iS * 0.5, 0.25, 0.9));
  vLeaf = vec4(mix(uBark[tk] * 1.15, sLeaf.rgb, sLeaf.a), 1.0);
  vBloom = vec4(0.0);
} else if (quad.w < 0.0) {
  // kmen: do tří čtvrtin koruny se zužuje
  float ty = position.y * mix(sA.x, sA.y, sB.w > 0.5 ? 0.96 : 0.72), tr = sA.w * mix(1.15, 0.25, position.y);
  if (box.w > 2.5) { twP = iO + iM * vec3(0.0, ty - 0.15, 0.0) + camX * position.x * tr * iS; twN = normalize(camX * position.x * 0.5 + camZ); }
  else { twP = iO + iM * vec3(position.x * tr, ty - 0.15, position.z * tr); twN = normalize(iM * vec3(position.x, 0.12, position.z)); }
  cUv = vec2(quad.x * 0.2 + 0.4, position.y * 0.8 + 0.1);
  vLeaf = vec4(uBark[tk], 1.0); vBloom = vec4(0.0);
} else {
  float grow = 1.0;
#if !TREE_TILE
  if (distance(cameraPosition, iO) > uThin) { if (quad.w > 0.62) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; } grow = 1.24; }
#endif
  float t = quad.y * 0.5 + 0.5, cone = sB.y;
  // poloměr koruny v této výšce: koule, kužel, nebo nahoře rozložitá
  float prof = mix(1.0, (1.0 - t) * 1.5 + 0.08, max(cone, 0.0)) * (1.0 + min(cone, 0.0) * (1.0 - 2.0 * t));
  vec3 dir = quad.xyz;
  if (cone > 0.6) dir.xz = normalize(dir.xz) * 0.95;
  float size = sB.x * lump * grow * mix(1.0, 0.62 + 0.75 * (1.0 - t), max(cone, 0.0));
  float inner = cone > 0.6 ? 0.55 : 0.74;
  float yLo = sA.x + sB.x * 0.55, yHi = sA.y - sB.x * 0.6;
  vec3 c = vec3(dir.x * sA.z * prof * inner, mix(yLo, yHi, t), dir.z * sA.z * prof * inner);
  // nepravidelná koruna: chomáče každého stromu trochu jinak daleko
  float wob = 0.82 + 0.36 * fract(seed * 13.7 + quad.w * 7.31);
  c.xz *= wob;
  c.y -= sB.z * length(dir.xz) * sB.x * 0.5;
  // listí řídne po jednotlivých listech v celé koruně, holé větve se ukážou až v druhé polovině opadu, u každého stromu jinde
  float ord = fract(quad.w + seed), left = (full - ord * 0.55) / 0.3;
  bool leafy = left > 0.0;
  // holý strom z dálky: dvě třetiny větví, průhledné čtverce přes celou korunu stojí nejvíc
  if (!leafy && TREE_TILE == 1 && ord > 0.67) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  if (leafy && sB.w > 0.5) {
    // patro jehličnanu: pás kolem kmene natočený ke kameře, nahoře užší; shora se překlopí, aby koruna nezmizela
    float ht = (quad.y * 0.5 + 0.5), wide = sA.z * mix(1.12, 0.16, ht) * (0.88 + 0.24 * fract(seed * 13.7 + quad.w * 7.31)), tall = mix(2.5, 1.5, ht) * lump * 0.75;
    vec3 tu = normalize(vec3(0.0, 1.0, 0.0) + camY * 0.5), tc = iO + iM * vec3(dir.x * 0.25, mix(sA.x + 1.0, sA.y - 1.3, ht), dir.z * 0.25);
    vec3 off = camX * position.x * wide * iS + tu * position.y * tall * iS;
    twP = tc + off;
    twN = normalize(camX * position.x * 0.9 + camZ * 0.45 + vec3(0.0, 0.55, 0.0));
    cellO = vec2(0.0, 0.5);
    ${depth ? '' : '// Na patře leží sníh nahoře, ne na svěšeném lemu jehličí.\nsnowUp = mix(0.28, 0.88, cUv.y);'}
    thin = 1.0 - sLeaf.a;
    vLeaf = vec4(sLeaf.rgb * mix(0.72, 1.12, ht), 1.0);
    vBloom = vec4(0.0);
  } else if (leafy) {
    // okraj buňky textury je prázdný: menší čtverec, méně překreslených pixelů
    vec2 pc = position.xy * 0.91;
    cUv = pc * 0.5 + 0.5;
    vec3 cw = iO + iM * c;
    float near = smoothstep(0.8, 2.6, distance(cameraPosition, cw));
    float ro = (seed + quad.w * 3.0) * 6.2832, cr = cos(ro), sr = sin(ro);
    // převislé druhy: chomáč vytažený dolů a bez otočení
    vec2 q = mix(vec2(cr * pc.x - sr * pc.y, sr * pc.x + cr * pc.y), vec2(pc.x * 0.8, pc.y * 1.35), step(0.4, sB.z));
    size *= iS * near * mix(0.62, 1.0, clamp(left, 0.0, 1.0)) * (tk == ${TREE_KINDS.indexOf('topol')} ? 0.95 : 1.0);
    vec3 off = (camX * q.x + camY * q.y) * size;
    twP = cw + off;
#ifdef TREE_DEPTH
    // stín vrhá zadní polovina chomáče, jinak by si koruna stínila sama na sebe
    twP -= camZ * size * 0.8;
#endif
    twN = normalize(normalize(iM * vec3(dir.x, dir.y * 0.9 + 0.35, dir.z)) + off / max(size, 0.01) * 0.45);
    cellO = vec2(0.0);
    ${depth ? '' : 'snowUp = max(0.0, twN.y) * (sB.w < -0.5 ? 0.79 : 1.0);'}
    thin = 1.0 - clamp(left, 0.0, 1.0) * mix(0.3, 1.0, full);
    float ao = mix(0.62, 1.06, t) * (0.9 + 0.2 * fract(quad.w * 5.7 + seed));
    vLeaf = vec4(sLeaf.rgb * ao, 1.0);
    // strom jen v květu nemá pod květy listy
    vBloom = vec4(sBloom.rgb * mix(0.78, 1.0, t), sBloom.a / max(full, 0.01) * step(0.001, sBloom.a));
    if (sLeaf.a < 0.5) vBloom.a = max(vBloom.a, step(0.001, sBloom.a) * (1.0 - sLeaf.a * 0.8));
  } else {
    // holá větev z kmene ke koruně, natočená ke kameře kolem své osy
    vec3 from = vec3(0.0, mix(sA.x * 0.92, c.y, 0.42), 0.0), to = c * vec3(1.32, 1.0, 1.32) + vec3(0.0, sB.x * (0.75 - sB.z), 0.0);
    vec3 fw = iO + iM * from, ax = iM * (to - from);
    float len = length(ax);
    vec3 side = cross(ax, camZ);
    side = side / max(length(side), 1e-3);
    twP = fw + ax * (position.y * 0.5 + 0.5) + side * position.x * len * 0.415;
    cUv.x = position.x * 0.45 + 0.5;
    twN = normalize(normalize(iM * vec3(dir.x, 0.0, dir.z)) * 0.7 + vec3(0.0, 0.65, 0.0) + side * position.x * 0.25);
    cellO = vec2(0.5, 0.0);
    ${depth ? '' : '// Téměř svislá holá větev nemá dost široký horní líc.\nsnowUp = -mix(0.08, 0.68, 1.0 - abs(ax.y) / max(len, 0.001));'}
    vLeaf = vec4(mix(uBark[tk], vec3(0.13, 0.105, 0.085), 0.5), 1.0);
    vBloom = vec4(0.0);
  }
}
vLeaf.a = ${ATLAS_CUT} + thin * 0.3;
vTreeUv = cellO + clamp(cUv, 0.01, 0.99) * 0.5;
#if !TREE_TILE
// vítr: pohyb o decimetry je vidět jen zblízka, dlaždice (a stromy z letadla) se nekývou
float swayD = distance(cameraPosition, iO);
if (swayD < 260.0 && !hedge) {
  float wv = length(uWindVec), ph = dot(iO.xz, vec2(0.37, 0.53)), up = clamp((twP.y - iO.y) / 9.0 - 0.12, 0.0, 1.3);
  up *= up * (1.0 - smoothstep(180.0, 260.0, swayD));
  vec2 ow = uWindVec * (0.004 * wv + 0.022 * sin(uWindTime * 1.9 + ph)) + vec2(-uWindVec.y, uWindVec.x) * 0.012 * sin(uWindTime * 2.7 + ph * 1.7 + quad.w * 9.0);
  // listí se chvěje navíc samo
  if (quad.w >= 0.0) ow += uWindVec * 0.006 * sin(uWindTime * 4.3 + quad.w * 40.0 + position.x * 1.5 + ph);
  twP.xz += ow * up;
}
#endif
`;

/** dlaždice: stromy, které kreslí prstence, skončí hned na začátku (celý trojúhelník mimo obraz) */
const SKIP = 'if (distance(instanceMatrix[3].xyz, uRing.xyz) < uRing.w) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }\n';
// Prstenec obsahuje jen instance před uRing.w. Na kraji se obě geometrie
// rozdělí o pixely; při vyčerpané kapacitě se pásmo posune s jeho dosahem.
const RING_STEP = 6;
const ringDoor = (tile: boolean) => `
float treeD = distance(instanceMatrix[3].xyz, uRing.xyz);
float treeN = 16.0;
if (treeD < uRing.w) {
  // Seznam instancí se obnovuje po STEP metrech, ale pokrytí se mění s každým
  // snímkem. Rezerva STEP zajistí plný hrubý model u první vynechané instance.
  float d = clamp(distance(cameraPosition, instanceMatrix[3].xyz), treeD - ${RING_STEP}.0, treeD + ${RING_STEP}.0);
  treeN = floor(0.5 + 16.0 * clamp(1.0 + (d - uRing.w + ${RING_STEP}.0) / ${LOD_BAND.trees}.0, 0.0, 1.0));
}
vLodDoor = ${tile ? '-treeN' : 'treeN'};
if (${tile ? 'treeN == 0.0' : 'treeN == 16.0'}) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
if (treeN == 16.0) vLodDoor = 0.0;
`;
/** dlaždice je viditelná celá, i když z ní kouká kus: stromy mimo záběr (koruna do 14 m od středu) také končí hned */
const OUTSIDE = `{ vec4 oc = viewMatrix * vec4(instanceMatrix[3].xyz + vec3(0.0, 9.0, 0.0), 1.0);
vec4 clip = projectionMatrix * oc;
float padX = 14.0 * (1.0 + abs(projectionMatrix[0][0]) + abs(projectionMatrix[2][0]));
float padY = 14.0 * (1.0 + abs(projectionMatrix[1][1]) + abs(projectionMatrix[2][1]));
if (oc.z > 14.0 || abs(clip.x) > clip.w + padX || abs(clip.y) > clip.w + padY) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; } }
`;
/** po domech (schované stromy zahodí test hloubky) a před terénem, jehož pixely jsou dražší */
const ORDER = 0.5;

function shapeVertex(sh: THREE.WebGLProgramParametersWithUniforms, depth: boolean, tile: boolean): void {
  Object.assign(sh.uniforms, uniforms, { uWindVec: surfaceUniforms.uWindVec, uWindTime: surfaceUniforms.uWindTime });
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${depth ? '#define TREE_DEPTH\n' : ''}#define TREE_TILE ${tile ? 1 : 0}\n${PARS}`)
    .replace('#include <color_vertex>', '')
    .replace('#include <begin_vertex>', 'vec3 transformed = twP;')
    .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(twP, 1.0);\ngl_Position = projectionMatrix * mvPosition;')
    .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(twP, 1.0);');
}
/**
 * Světlo koruny po vrcholech (jako MeshLambert: okolní, obloha a Slunce se stínem): listy se překrývají v mnoha vrstvách
 * a stín vyhlazený v každém pixelu stál na UHD 630 víc než všechno ostatní na stromech.
 */
// lights_pars_begin od r188 obsahuje derivace, které lze použít jen ve fragment shaderu.
const LIGHT_PARS = `
uniform vec3 ambientLightColor;
#if NUM_HEMI_LIGHTS > 0
struct HemisphereLight {
  vec3 direction;
  vec3 skyColor;
  vec3 groundColor;
};
uniform HemisphereLight hemisphereLights[NUM_HEMI_LIGHTS];
#endif
#if NUM_DIR_LIGHTS > 0
struct DirectionalLight {
  vec3 direction;
  vec3 color;
};
uniform DirectionalLight directionalLights[NUM_DIR_LIGHTS];
#endif
varying vec4 vTreeL;
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
uniform sampler2DShadow directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
#endif
`;
const lightVertex = (tile: boolean) => `
vec3 vN = normalize(transformedNormal);
vTreeL = vec4(ambientLightColor, snowUp * mix(0.82, 1.0, seed));
#if NUM_HEMI_LIGHTS > 0
HemisphereLight hemi = hemisphereLights[0];
vTreeL.rgb += mix(hemi.groundColor, hemi.skyColor, 0.5 * dot(vN, hemi.direction) + 0.5);
#endif
#if NUM_DIR_LIGHTS > 0
float sunL = clamp(dot(vN, directionalLights[0].direction), 0.0, 1.0);
${tile ? '' : `#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
vec3 shP = (directionalShadowMatrix[0] * vec4(twP, 1.0)).xyz;
if (sunL > 0.0 && shP.z < 1.0 && all(greaterThan(shP.xy, vec2(0.0))) && all(lessThan(shP.xy, vec2(1.0)))) {
  vec2 shT = 2.0 / directionalLightShadows[0].shadowMapSize;
  float shZ = shP.z + directionalLightShadows[0].shadowBias, shL = 0.0;
  for (int i = 0; i < 4; i++) shL += textureLod(directionalShadowMap[0], vec3(shP.xy + shT * vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0), shZ), 0.0);
  sunL *= mix(1.0, shL * 0.25, directionalLightShadows[0].shadowIntensity);
}
#if NUM_DIR_LIGHT_SHADOWS > 2
// Ultra: dál od hráče stíní vzdálená mapa (render/UltraShadows.ts)
else if (sunL > 0.0) {
  vec3 shF = (directionalShadowMatrix[2] * vec4(twP, 1.0)).xyz;
  if (shF.z < 1.0 && all(greaterThan(shF.xy, vec2(0.0))) && all(lessThan(shF.xy, vec2(1.0))))
    sunL *= mix(1.0, textureLod(directionalShadowMap[2], vec3(shF.xy, shF.z - 0.0012), 0.0), directionalLightShadows[2].shadowIntensity);
}
#endif
#endif`}
vTreeL.rgb += directionalLights[0].color * sunL;
#endif
// lampa pod korunou nasvítí kmen a spodní větve, svítí dolů a teplé světlo ubere listí zelenou; Ultra (uLampK.z) má vlastní sílu
if (uLampK.x > 0.001) { float lh = max(twP.y - iO.y - 4.0, 0.0) / 5.0, lt = max(twP.y - iO.y - 3.0, 0.0) / 3.2;
vec3 lampL = lampAt(twP.xz) * PI * mix(vec3(0.62, 0.5, 0.36) * (0.05 + 0.6 * exp(-lt * lt)), vec3(0.5, 0.36, 0.26) * (0.08 + 0.7 * exp(-lh * lh)), uLampK.z);
// v Ultra zůstanou koruny mimo světlo lamp tmavé
vTreeL.rgb = vTreeL.rgb * (1.0 - 0.45 * uLampK.z * min(uLampK.x, 1.0)) + lampL; }
`;
const FRAG_PARS = 'uniform sampler2D uTreeTex; varying vec4 vLeaf; varying vec4 vBloom; varying vec2 vTreeUv;';

/** materiál stromů a jeho hloubková dvojice do stínové mapy; `tile` = dlaždice (vynechá stromy prstenců) */
function treeMaterials(tile: boolean): { mat: THREE.MeshLambertMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  mat.alphaToCoverage = true;
  // do stínové mapy chomáče natočené ke Slunci
  mat.shadowSide = THREE.DoubleSide;
  mat.side = THREE.DoubleSide;
  mat.onBeforeCompile = (sh) => {
    shapeVertex(sh, false, tile);
    sh.vertexShader = 'flat varying float vLodDoor;\n' + sh.vertexShader;
    sh.fragmentShader = 'flat varying float vLodDoor;\n' + sh.fragmentShader;
    Object.assign(sh.uniforms, lampUniforms, { uSnowTop: surfaceUniforms.uSnowTop });
    sh.vertexShader = sh.vertexShader
      .replace('#include <shadowmap_pars_vertex>', `#include <shadowmap_pars_vertex>\n${LIGHT_PARS}`)
      .replace('#include <shadowmap_vertex>', lightVertex(tile))
      .replace('#include <common>', `#include <common>\n${lampVertexGlsl()}`)
      .replace('#include <beginnormal_vertex>', `${ringDoor(tile)}${tile ? OUTSIDE : ''}${shape(false)}\nvec3 objectNormal = twN;`)
      .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = (viewMatrix * vec4(twN, 0.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}\nuniform float uSnowTop; varying vec4 vTreeL;`)
      .replace('#include <map_fragment>', `${SCREEN_DOOR}
vec2 tt = texture2D(uTreeTex, vTreeUv).rg;
${tile ? `// dlaždice jsou od 200 m dál (nebo z letadla): pevný přechod krytí, jednotlivé listy nejsou vidět
float ta = (tt.g - vLeaf.a) * 4.0 + 0.5;
if (ta <= 0.0) discard;` : `float ta = (tt.g - vLeaf.a) / max(fwidth(tt.g), 0.02) + 0.5;
// řídké listí: zblízka chybějí celé listy textury, zdálky zvednutá mez krytí
float tLeft = 1.0 - (vLeaf.a - ${ATLAS_CUT}) / 0.3;
if (ta <= 0.0 || (tLeft < 0.99 && fract(floor(tt.r * 28.0) * 0.618) > tLeft && fwidth(vTreeUv.x) < ${(1.5 / (ATLAS_CELL * 2)).toFixed(5)})) discard;`}
diffuseColor.a = min(ta, 1.0);
// Horní líc holé větve kóduje masku v R nad běžnými odstíny kůry.
bool wood = vTreeL.w < 0.0;
vec3 lc = vLeaf.rgb * (0.5 + (wood ? min(tt.r, ${WOOD_SHADE_MAX}) : tt.r));
// květy: listy textury podle svého odstínu, podíl podle období
if (vBloom.a > 0.0) lc = mix(lc, vBloom.rgb * (0.72 + 0.45 * tt.r), smoothstep(-0.06, 0.06, vBloom.a * 1.12 - 0.06 - fract(tt.r * 7.3)));
diffuseColor.rgb = lc;`)
      .replace('#include <color_fragment>', '')
      .replace('#include <normal_fragment_begin>', '')
      .replace('#include <normal_fragment_maps>', `if (uSnowTop > 0.0 && vTreeL.w != 0.0) {
  float snow = wood ? -vTreeL.w * smoothstep(${WOOD_SHADE_MAX}, ${WOOD_SNOW_FULL}, tt.r)
                   : 0.72 * smoothstep(0.54, 0.98, vTreeL.w + (tt.r - 0.5) * 0.55);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.865, 0.91), uSnowTop * snow);
}`)
      .replace('#include <lights_lambert_fragment>', 'reflectedLight.directDiffuse = diffuseColor.rgb * vTreeL.rgb * RECIPROCAL_PI;')
      // bez normály v fragmentu; mapa odlesků Ultra listí nic nepřidává
      .replace(/#include <(lights_fragment_(begin|maps|end)|shadowmap_pars_fragment|aomap_fragment|envmap_fragment)>/g, '')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = diffuseColor.a;');
  };
  mat.customProgramCacheKey = () => `trees-${tile}`;

  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    shapeVertex(sh, true, tile);
    sh.vertexShader = sh.vertexShader.replace('vec3 transformed = twP;', `${tile ? SKIP : ''}${shape(true)}\nvec3 transformed = twP;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <map_fragment>', 'if (texture2D(uTreeTex, vTreeUv).g < vLeaf.a) discard;');
  };
  depth.customProgramCacheKey = () => `trees-depth-${tile}`;
  return { mat, depth };
}
const TILE = treeMaterials(true), RING = treeMaterials(false);
// blízké stromy nezakryjí postavu
applySeeThrough(RING.mat, 'instanceMatrix[3].xyz', 'hedge');

/** Stromy jedné dlaždice: jeden InstancedMesh; instanceColor nese [druh, varianta, výška] místo barvy. */
export function createTreeTile(t: TreeArrays): THREE.Group {
  treeTexture();
  const mesh = new THREE.InstancedMesh(lowTreeGeo, TILE.mat, t.count);
  mesh.instanceMatrix = new THREE.InstancedBufferAttribute(t.matrices, 16);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(t.infos, 3);
  mesh.computeBoundingSphere();
  // stíny vrhají prstence; dlaždici je zapne TreeRings, když nestačí
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = TILE.depth;
  mesh.renderOrder = ORDER;
  mesh.userData.total = t.count;
  mesh.userData.fixed = t.fixed;
  if (t.clearings) mesh.userData.clearings = t.clearings;
  const g = new THREE.Group();
  g.add(mesh);
  return g;
}

/** nejdelší ověřování výhledu na bloky lesa v jednom volání (ms): na slabém stroji dělalo dlouhé snímky */
const FAR_LOOK_MS = 1;

/** míst po 6 m, než se zakrytý blok lesa přestane kreslit */
const FAR_LINGER = 8;

/** Les v dálce: hrubé koruny tam, kde dlaždice stromy nekreslí (nenačtená nebo za dohledem). */
export class FarTrees {
  readonly mesh: THREE.InstancedMesh;
  private woods: FarWoods | null = null;
  private key = '';
  /** volné směry výhledu na bloky (`farFree`) pro místo `spot`; dokud se nepřepočítají, platí ty předchozí */
  private readonly free = new Map<number, number>();
  private readonly spots = new Map<number, string>();
  /** z kolika míst po sobě už blok není vidět */
  private readonly gone = new Map<number, number>();
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private readonly thin = new Set<number>();
  private need = 3;
  private next = 0;
  private yaw = 0;
  private real: ((key: string) => boolean) | null = null;
  constructor(private size: number, private clock: () => number = () => performance.now()) {
    const m = this.mesh = new THREE.InstancedMesh(farTreeGeo, TILE.mat, WOODS_CAP);
    m.name = 'far-woods';
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(WOODS_CAP * 3), 3);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.renderOrder = ORDER;
    m.frustumCulled = m.visible = false;
    m.count = 0;
  }
  set(woods: FarWoods): void { this.woods = woods; this.key = ''; this.reset(); }
  private reset(): void { this.free.clear(); this.spots.clear(); this.gone.clear(); }
  /** přibyly nebo ubyly domy: výhled se postupně ověří znovu */
  stale(): void { this.spots.clear(); for (const k of this.gone.keys()) this.gone.set(k, FAR_LINGER); }
  /**
   * `real` = dlaždice, jejichž stromy se právě kreslí; `on` = vypnout z letadla a na nízké kvalitě;
   * `blocked` = zakrývá něco výhled z oka na bod? Z náměstí les kryjí domy a jeho trojúhelníky by se kreslily zbytečně.
   */
  update(cam: THREE.PerspectiveCamera, real: (key: string) => boolean, on: boolean, blocked: (x: number, y: number, z: number) => boolean): void {
    const f = this.woods;
    this.real = on ? real : null;
    if (!f || !on) { this.mesh.visible = false; return; }
    const { x, y, z } = cam.position, spot = `${Math.round(x / 6)},${Math.round(y / 3)},${Math.round(z / 6)}`;
    if (this.eye.distanceTo(cam.position) > 60) this.reset();
    this.eye.copy(cam.position);
    // jen pár bloků na jedno volání, nejdřív ty v záběru, potom dokola ostatní v dosahu
    let work = 8;
    const until = this.clock() + FAR_LOOK_MS;
    const look = (k: number, must = false) => {
      // blok nově v dosahu se ověří hned, jinak by do té doby problikl
      if (this.spots.get(k) === spot || work <= (this.free.has(k) ? 0 : -8)) return;
      // neověřený blok se zatím kreslí (je-li zakrytý, není ho vidět)
      if (!must && work < 8 && this.clock() > until) return;
      work--;
      this.spots.set(k, spot);
      const now = farFree(f, k, cam.position, blocked), gone = now ? 0 : (this.gone.get(k) ?? 0) + 1;
      this.gone.set(k, gone);
      // na hraně zakrytí by blok při chůzi blikal: zmizí, až když není vidět z několika míst po sobě
      if (now || gone >= FAR_LINGER || !this.free.get(k)) this.free.set(k, now);
    };
    this.list(cam, look);
    // kruh má na každé volání jeden blok jistý, i když čas vyčerpaly bloky v záběru
    for (let n = f.blocks.length / BLOCK_STRIDE, first = work; n > 0 && work > 0 && (work === first || this.clock() <= until); n--) {
      const k = this.next = (this.next + BLOCK_STRIDE) % f.blocks.length, edge = this.size / 2;
      if (Math.hypot((f.blocks[k] + 0.5) * edge - x, (f.blocks[k + 1] + 0.5) * edge - z) < FAR_REACH) look(k, work === first);
      else { this.free.delete(k); this.spots.delete(k); this.gone.delete(k); }
    }
    this.need = farNeed(this.free.values(), this.need);
    this.list(cam);
  }
  /** Mezi přepočty: po otočení se hned doplní bloky, které přišly do záběru. */
  turn(cam: THREE.PerspectiveCamera): void {
    const e = cam.matrixWorld.elements, d = Math.atan2(e[8], e[10]) - this.yaw;
    if (this.real && Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > 0.08) this.list(cam);
  }
  /** Bloky v záběru; s `look` jen ověří výhled na ně, jinak je zapíše do instancí. */
  private list(cam: THREE.PerspectiveCamera, look?: (k: number) => void): void {
    const m = this.mesh, f = this.woods, real = this.real;
    if (!f || !real) return;
    const e = cam.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1;
    // šikmo dolů a nahoru vidí záběr do větší šířky
    const half = Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect / Math.max(0.35, l)) + 0.17;
    const hidden = (k: number) => { if (look) look(k); return !!look || (this.free.get(k) ?? 9) < this.need; };
    const list = farBlocks(f, this.size, cam.position, { x: -e[8] / l, z: -e[10] / l }, real, half, hidden, this.thin);
    if (look) return;
    this.yaw = Math.atan2(e[8], e[10]);
    const key = list.map((k) => k * 2 + +this.thin.has(k)).join();
    m.visible = list.length > 0;
    if (key === this.key) return;
    this.key = key;
    uniforms.uTreeTex.value ??= atlas();
    const to = m.instanceMatrix.array as Float32Array, info = m.instanceColor!.array as Float32Array;
    let n = 0;
    for (const k of list) for (let i = f.blocks[k + 2], end = i + farCount(f, k, this.thin); i < end; i++, n++) {
      farMatrix(f.trees, i, to, n * 16, this.thin.has(k) ? THIN_WIDE : 1);
      for (let c = 0; c < 3; c++) info[n * 3 + c] = f.trees[i * FAR_STRIDE + 3 + c];
    }
    m.count = n;
    for (const a of [m.instanceMatrix, m.instanceColor!]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
}

/** hustota z nastavení ubírá jen náhodné stromy, ty z OSM zůstávají */
export function setTreeDensity(tile: THREE.Object3D, density: number): void {
  for (const ch of tile.children) {
    const m = ch as THREE.InstancedMesh, { total, fixed, clearings } = m.userData as { total: number; fixed: number; clearings?: Uint32Array };
    m.count = treeCountAtDensity(total, fixed, density, clearings);
  }
}

/** uvolní GPU buffery dlaždice stromů (geometrie a materiál jsou sdílené) */
export function disposeTreeTile(g: THREE.Group): void {
  for (const ch of g.children) (ch as THREE.InstancedMesh).dispose();
}

/** nejvíc stromů v prstenci (sad má na hektar ~200 stromů); když nestačí, prstence sahají blíž */
const RING_CAP = [420, 1500];
/** do tolika stromů v dosahu je všechny kreslí plný model, od trees[0] s méně chomáči (nejvýš ~2 tis. trojúhelníků navíc) */
const ONE_RING = 130;
/** dosah stínové mapy od kamery (m): polovina strany 90 m po úhlopříčce a odstup kamery */
const SHADOW_REACH = 145;
/** v Ultra sahá vzdálená stínová mapa 320 m od hráče: stromy v ní kreslí dlaždice */
const ULTRA_SHADOW_REACH = 340;

/** strom v dosahu: vzdálenost², dlaždice a pořadí v ní */
export interface TreeRef { d2: number; m: THREE.InstancedMesh; i: number }
/** podrobnější stromy (Ultra): z nalezených si vezmou svoje a vrátí ty, které mají dál kreslit prstence */
export interface TreeDetail { take(found: TreeRef[]): TreeRef[] }

/** stromy do téhle vzdálenosti (m) mohou zakrýt postavu: kamera, poloměr koruny a krok, po kterém se seznam obnovuje */
const COVER_REACH = 24;

/** kmen a koruna stromu pro průhled na postavu; holá koruna je užší o chomáče listí, živý plot nic (rozpouští se po bodech) */
export function treeObstacle(f: TreeRef): Obstacle | null {
  const info = f.m.instanceColor!.array as Float32Array, kind = Math.round(info[f.i * 3]);
  if (isHedge(kind)) return null;
  const e = f.m.instanceMatrix.array as Float32Array, o = f.i * 16, wide = Math.hypot(e[o], e[o + 1], e[o + 2]), tall = Math.hypot(e[o + 4], e[o + 5], e[o + 6]);
  const s = shapes[kind], row = Math.floor(info[f.i * 3 + 1] * VARIANTS) * 2, full = Math.max(seasonData[(row * N + kind) * 4 + 3], seasonData[((row + 1) * N + kind) * 4 + 3]);
  return {
    x: e[o + 12], y: e[o + 13], z: e[o + 14], trunk: s.trunk * wide, height: s.height * tall,
    crown: { base: s.base * tall, radius: Math.min(s.radius, s.radius * 0.74 + (full > 0.05 ? s.clump * 0.8 : 0.3)) * wide, cone: s.cone },
  };
}

/** násobek dosahu prstenců za letu podle výšky nad zemí: od 60 m nic, po čtvrtinách */
export const ringScale = (flight: number): number => Math.ceil(THREE.MathUtils.clamp((60 - flight) / 30, 0, 1) * 4) / 4;

/** nejvíc stromů dlaždic v jednom záběru (běžně 2–5 tisíc); když se nevejdou, kreslí se celé dlaždice */
const FAR_CAP = 8000;

/** strom bez listí i květů (stejná tabulka, jakou čte shader); živý plot kreslí i holý všechny díly */
export function isBare(kind: number, variant: number): boolean {
  if (isHedge(Math.round(kind))) return false;
  const v = Math.floor(variant * VARIANTS), k = Math.round(kind), at = (row: number) => seasonData[(row * N + k) * 4 + 3];
  return at(v * 2) <= 0 && at(v * 2 + 1) <= 0;
}
function copyTree(src: Float32Array, info: Float32Array, i: number, to: Float32Array, ti: Float32Array, j: number): void {
  for (let c = 0; c < 16; c++) to[j * 16 + c] = src[i * 16 + c];
  for (let c = 0; c < 3; c++) ti[j * 3 + c] = info[i * 3 + c];
}
function upload(m: THREE.InstancedMesh, n: number): void {
  for (const a of [m.instanceMatrix, m.instanceColor!]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
}

/**
 * Stromy kolem kamery: do LOD_DIST.trees[0] plný model, do trees[1] střední (vzdálenost včetně výšky). Instance
 * se kopírují z viditelných dlaždic, když se kamera pohne o STEP nebo se dlaždice změní. Za letu jsou prstence prázdné
 * a stromy bez stínu: přepisovaly by se desetkrát za sekundu a z letadla detail není vidět. Dlaždice mezitím tytéž stromy vynechávají (`uRing`), takže nic nechybí ani se nekreslí dvakrát.
 *
 * Hlavní průchod dostane jen stromy v záběru (`cull`): prstence je mají na začátku seznamu a stromy dlaždic se
 * skládají do dvou společných instancí (`far`), dlaždice samy pak nekreslí nic. Stíny a jiné kamery (odraz) kreslí
 * stromy dál celé: o počtu instancí rozhoduje každé vykreslení zvlášť podle své kamery. Za letu výběr neplatí.
 */
export class TreeRings {
  static readonly STEP = RING_STEP;
  readonly group = new THREE.Group();
  readonly rings = RING_CAP.map((cap, i) => {
    const m = new THREE.InstancedMesh(i ? midTreeGeo : treeGeo, RING.mat, cap);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = m.receiveShadow = true;
    m.customDepthMaterial = RING.depth;
    m.renderOrder = ORDER;
    m.frustumCulled = false;
    m.count = 0;
    m.visible = false;
    return m;
  });
  /** stromy v dosahu od nejbližšího */
  private found: TreeRef[] = [];
  detail: TreeDetail | null = null;
  /** stromy kolem kamery, které mohou zakrýt postavu */
  readonly obstacles: Obstacle[] = [];
  /** poloha a dosah, za kterým stromy kreslí dlaždice (uRing) */
  readonly reach = uniforms.uRing.value;
  private at = new THREE.Vector3(Infinity, 0, 0);
  private tiles = '';
  /** stromy dlaždic v záběru: nízký a nejhrubší model */
  readonly far = [lowTreeGeo, farTreeGeo].map((geo) => {
    const m = new THREE.InstancedMesh(geo, TILE.mat, FAR_CAP);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(FAR_CAP * 3), 3);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.receiveShadow = true;
    m.renderOrder = ORDER;
    m.frustumCulled = false;
    m.count = 0;
    m.visible = false;
    return m;
  });
  /** stromy v prstencích za sebou a kolik jich v každém prstenci může být v záběru */
  private listed: TreeRef[] = [];
  private inView = [0, 0];
  /** pohled, pro který platí výběr; null = kreslí se všechno */
  private view: TreeView | null = null;
  private readonly lens = new TreeView();
  private flying = false;
  private dirty = true;
  /** stav dlaždic, ze kterých je výběr: dlaždice, počet stromů a model */
  private seen: number[] = [];

  constructor() {
    this.group.name = 'tree-rings';
    this.group.add(...this.rings, ...this.far);
    this.rings.forEach((m, i) => this.limit(m, () => this.inView[i]));
    // jiná kamera kreslí celé dlaždice
    for (const m of this.far) this.limit(m, () => m.count, () => 0);
  }

  /** před vykreslením nastaví počet instancí: kamera výběru `chosen`, jiná `other`; stínů se to netýká */
  private limit(m: THREE.InstancedMesh, chosen: () => number, other = () => m.count): void {
    let count = 0;
    m.onBeforeRender = (_r, _s, camera) => { count = m.count; m.count = this.view && this.group.visible && this.view.covers(camera) ? chosen() : other(); };
    m.onAfterRender = () => { m.count = count; };
  }

  /** Před každým vykreslením: vybere stromy, které může kamera vidět. Dokud se málo otočí a posune, platí předchozí výběr. */
  cull(trees: THREE.Object3D, camera: THREE.PerspectiveCamera): void {
    if (this.flying) { this.drop(); return; }
    let k = 0;
    const note = (v: number) => { if (this.seen[k] !== v) { this.seen[k] = v; this.dirty = true; } k++; };
    note(ultraMode.active ? -seasonDay - 1 : seasonDay);
    for (const tile of trees.children) {
      const m = tile.children[0] as THREE.InstancedMesh;
      if (tile.visible && m.visible) { note(m.id); note(m.count); note(m.geometry.id); }
    }
    if (this.seen.length !== k) { this.seen.length = k; this.dirty = true; }
    camera.updateMatrixWorld();
    // platí i pro pohled, do kterého se stromy nevešly: znovu se zkusí až po otočení, posunu nebo změně dlaždic
    if (!this.dirty && this.lens.covers(camera)) return;
    this.dirty = false;
    this.lens.set(camera);
    if (!this.collect(trees)) { this.drop(); this.dirty = false; return; }
    this.view = this.lens;
    let from = 0;
    this.rings.forEach((m, ring) => {
      const n = m.count;
      this.inView[ring] = this.place(m, from, n, this.lens);
      from += n;
    });
  }

  /** bez výběru: prstence i dlaždice celé */
  private drop(): void {
    this.view = null;
    this.dirty = true;
    for (const m of this.far) { m.count = 0; m.visible = false; }
  }

  /** stromy dlaždic v záběru do `far`; false = nevejdou se */
  private collect(trees: THREE.Object3D): boolean {
    const n = [0, 0], { x, y, z, w } = this.reach;
    // blíž je už má prstenec, i když se kamera o STEP posune a prolnutí se rozšíří (ringDoor)
    const near = Math.max(0, w - LOD_BAND.trees - 2 * RING_STEP);
    for (const tile of trees.children) {
      const m = tile.children[0] as THREE.InstancedMesh, s = m.boundingSphere!;
      if (!tile.visible || !m.visible) continue;
      if (m.userData.cullBy !== this) { m.userData.cullBy = this; this.limit(m, () => 0); }
      if (!this.lens.sees(s.center.x, s.center.y, s.center.z, s.radius + REACH)) continue;
      const l = m.geometry === farTreeGeo ? 1 : 0, src = m.instanceMatrix.array as Float32Array, info = m.instanceColor!.array as Float32Array;
      const to = this.far[l].instanceMatrix.array as Float32Array, ti = this.far[l].instanceColor!.array as Float32Array;
      for (let i = 0; i < m.count; i++) {
        const o = i * 16, tx = src[o + 12], ty = src[o + 13], tz = src[o + 14];
        if ((tx - x) ** 2 + (ty - y) ** 2 + (tz - z) ** 2 < near * near || !this.lens.sees(tx, ty + MID, tz, REACH)) continue;
        if (n[l] === FAR_CAP) return false;
        copyTree(src, info, i, to, ti, n[l]++);
      }
    }
    n[0] = this.split(n[0]);
    this.far.forEach((m, l) => { m.count = n[l]; m.visible = n[l] > 0; if (n[l]) upload(m, n[l]); });
    return true;
  }

  /** Rozdělí nízké stromy na díly, když tím ubude trojúhelníků (většina je holá); vrací počet instancí. */
  private split(n: number): number {
    const m = this.far[0], to = m.instanceMatrix.array as Float32Array, ti = m.instanceColor!.array as Float32Array;
    let bare = 0;
    if (!ultraMode.active) for (let i = 0; i < n; i++) if (isBare(ti[i * 3], ti[i * 3 + 1])) bare++;
    const parts = 2 * n - bare, on = bare * 2 > n && parts <= FAR_CAP;
    m.geometry = on ? partTreeGeo : lowTreeGeo;
    if (!on) return n;
    // odzadu, díly navíc by jinak přepsaly nezpracované stromy
    for (let i = n - 1, j = parts; i >= 0; i--) {
      const kind = ti[i * 3], one = isBare(kind, ti[i * 3 + 1]);
      for (const part of one ? [1] : [3, 2]) { copyTree(to, ti, i, to, ti, --j); ti[j * 3] = kind + part * TREE_PART; }
    }
    return parts;
  }

  /** zapíše do prstence `n` stromů seznamu, s `view` nejdřív ty v záběru; vrací jejich počet */
  private place(m: THREE.InstancedMesh, from: number, n: number, view: TreeView | null): number {
    const to = m.instanceMatrix.array as Float32Array, ti = m.instanceColor!.array as Float32Array;
    let front = 0, back = n;
    for (let j = 0; j < n; j++) {
      const { m: t, i } = this.listed[from + j], src = t.instanceMatrix.array as Float32Array, info = t.instanceColor!.array as Float32Array, o = i * 16;
      // živý plot má polovinu délky v prvním sloupci, vysoký strom přesahuje kouli běžné koruny
      const r = view ? Math.max(REACH, info[i * 3 + 2] + 4, Math.hypot(src[o], src[o + 1], src[o + 2]) + 4) : 0;
      copyTree(src, info, i, to, ti, !view || view.sees(src[o + 12], src[o + 13] + MID, src[o + 14], r) ? front++ : --back);
    }
    if (n) upload(m, n);
    return front;
  }

  /** seznam stromů se při dalším snímku sestaví znovu */
  refresh(): void { this.tiles = ''; }

  /** `trees` = skupina dlaždic; `scale` = násobek prahů podle dohledu, `flight` = výška letadla nad zemí, jinak 0 */
  update(trees: THREE.Object3D, cam: THREE.Vector3, scale = 1, flight = 0): void {
    const high = ringScale(flight), near: THREE.InstancedMesh[] = [], reach = LOD_DIST.trees[1] * scale * high;
    let key = `${reach}`;
    this.flying = high < 1;
    for (const tile of trees.children) {
      if (!tile.visible) continue;
      const m = tile.children[0] as THREE.InstancedMesh, s = m.boundingSphere!, d = s.center.distanceTo(cam) - s.radius;
      // za letu nejhrubší model už od ~300 m: v záběru je na 7 tisíc stromů
      const geo = d > LOD_DIST.trees[2] * scale * (high ? 1 : 0.45) ? farTreeGeo : lowTreeGeo;
      if (m.geometry !== geo) m.geometry = geo;
      if (high && d < reach + TreeRings.STEP) { near.push(m); key += `,${m.id}:${m.count}`; }
    }
    if (key === this.tiles && (!high || this.at.distanceTo(cam) < TreeRings.STEP)) return;
    this.tiles = key;
    this.at.copy(cam);
    const r1 = this.fill(near, LOD_DIST.trees[0] * scale * high, reach);
    // stíny sahají 90 m od hráče: dlaždice je vrhá, jen když prstence nestačí (hustý sad)
    for (const tile of trees.children) {
      const m = tile.children[0] as THREE.InstancedMesh, s = m.boundingSphere!;
      m.castShadow = high === 1 && r1 < (ultraMode.active ? ULTRA_SHADOW_REACH : SHADOW_REACH);
      // všechny stromy dlaždice kreslí prstence: draw call navíc by nic nenakreslil
      m.visible = s.center.distanceTo(cam) + s.radius >= r1 - LOD_BAND.trees - 2 * RING_STEP;
    }
  }

  /** naplní prstence od nejbližšího stromu (bližší koruny zakryjí vzdálené dřív, než se počítá jejich světlo); vrací dosah */
  private fill(near: THREE.InstancedMesh[], r0: number, r1: number): number {
    const { x, y, z } = this.at;
    let found = this.found;
    found.length = 0;
    for (const m of near) {
      const src = m.instanceMatrix.array as Float32Array;
      for (let i = 0; i < m.count; i++) {
        const o = i * 16, dx = src[o + 12] - x, dy = src[o + 13] - y, dz = src[o + 14] - z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r1 * r1) found.push({ d2, m, i });
      }
    }
    found.sort((a, b) => a.d2 - b.d2);
    this.obstacles.length = 0;
    for (const f of found) {
      if (f.d2 > COVER_REACH * COVER_REACH) break;
      const o = treeObstacle(f);
      if (o) this.obstacles.push(o);
    }
    if (this.detail) found = this.detail.take(found);
    // co se nevejde, zůstane na dlaždici: dosah končí u prvního vynechaného stromu
    let n0 = found.findIndex((f) => f.d2 >= r0 * r0);
    if (n0 < 0) n0 = found.length;
    // pár stromů (náměstí) stačí jeden prstenec: střední by stál další draw call
    const one = found.length <= ONE_RING;
    uniforms.uThin.value = one ? r0 : 1e9;
    if (one) n0 = found.length;
    n0 = Math.min(n0, RING_CAP[0]);
    const n1 = Math.min(found.length - n0, RING_CAP[1]);
    if (n0 + n1 < found.length) r1 = Math.sqrt(found[n0 + n1].d2);
    this.listed = found;
    this.rings.forEach((m, ring) => {
      const n = ring ? n1 : n0;
      m.count = n;
      m.visible = n > 0;
      this.inView[ring] = this.place(m, ring ? n0 : 0, n, null);
    });
    this.dirty = true;
    uniforms.uRing.value.set(x, y, z, r1);
    return r1;
  }
}
