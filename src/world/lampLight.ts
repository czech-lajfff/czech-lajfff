// Světlo ulice v noci (#207): mapa osvětlení země shora, ze které berou světlo vozovky, chodníky, přízemí domů, lidé,
// auta, vozy MHD i stromy. Lampa do ní kreslí vějíř paprsků, které končí o nejbližší zeď (Collision.rayDistance), takže
// ulice svítí a dvory za domy ne; výlohy svítí pruhem před průčelím. Dvě úrovně: 512 m kolem kamery po 0,5 m a 4 km
// po 4 m. Překreslují se, jen když se kamera posune nebo přibudou lampy, jinak scéna stojí jen čtení textury.
import * as THREE from 'three';
import { BEACON_SPILL_HALF, BEACON_SPILL_RADIUS, incidentBeaconUniforms, MAX_TRAFFIC_BEACONS } from '../vehicles/beacons';
import { HEAD_GLSL, headlightsOnly, headUniforms, withHeadlights } from '../vehicles/headlights';
import { nightOnly } from './nightVariant';
import { arcadeCeilingGLSL, PASSAGE_DEPTH, PASSAGE_PLASTER, passageGLSL, PORTAL_STONE } from './passageShape';

export { incidentBeaconUniforms } from '../vehicles/beacons';

/** paprsků ve vějíři lampy */
export const RAYS = 32;
/** rozměr (m) a rozlišení úrovní */
const LEVELS = [{ size: 512, px: 1024, step: 32 }, { size: 4096, px: 1024, step: 256 }];
const MAX_LAMPS = [900, 9000], MAX_SHOPS = [700, 4000];
/**
 * Vzdálená úroveň (dotaz na světla do 3 km a buffery pro tisíce lamp) se po změně lamp nepřekresluje častěji (ms):
 * za jízdy ji špiní každá dlaždice a dávka vějířů. Po posunu kamery a po obnově kontextu se kreslí hned.
 */
export const FAR_REDRAW_MS = 1000;

export interface LightSource {
  /** Patro určené při rozmístění. Bez značky svítí na zem, u nájezdu na obě plochy. */
  layer?: 'bridge' | 'both';
  approach?: { x: number; z: number; fan: Float32Array };
  /** poloha hlavy lampy nad zemí */
  x: number; z: number;
  /** výška svítidla nad zemí (m) a jas */
  h: number; power: number;
  color: readonly [number, number, number];
  /** dosah paprsků (m); null = ještě nespočítané */
  fan: Float32Array | null;
}
/** výloha: průčelí od (ax, az) do (bx, bz), ven (nx, nz) */
export interface ShopFront { ax: number; az: number; bx: number; bz: number; nx: number; nz: number; /** začátek hrany v celém rovném průčelí a jeho délka (m); pole výloh jdou přes celé */ start?: number; run?: number; /** otevírací doby polí bez Ultra (packRooms) */ rooms?: number }

/** dosah světla lampy (m) podle výšky svítidla */
export const lampReach = (h: number): number => Math.min(34, 12 + h * 2.6);

/** osvětlení země ve vzdálenosti d od paty svítidla ve výšce h (1 pod lampou, 0 na konci dosahu); totéž počítá shader */
export function lampFalloff(d: number, h: number): number {
  const r = lampReach(h), e = (v: number) => Math.pow(1 + (v * v * 0.75) / (h * h), -1.2);
  return d >= r ? 0 : (e(d) - e(r)) / (1 - e(r));
}

/** Poloměry při polovičním jasu, relativně k velikosti billboardu. */
export const LAMP_GLOW_HALF_RADIUS = { halo: 0.315, core: 0.1075 } as const;

/** Exponent záře billboardu v jednotkách poloměru: exp2(k * r²) klesne v halfRadius na polovinu. */
export const lampHaloExponent = (halfRadius: number): number => -1 / (halfRadius * halfRadius);

/** vějíř dosahů: `ray(ex, ez)` vrací vzdálenost k první zdi na úsečce ze svítidla; kousek za zeď, ať ji nasvítí i filtr */
export function lampFan(x: number, z: number, h: number, ray: (ex: number, ez: number) => number): Float32Array {
  const r = lampReach(h), out = new Float32Array(RAYS);
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2;
    const d = ray(x + Math.sin(a) * r, z + Math.cos(a) * r) + 0.7;
    out[i] = d < r ? Math.max(0, d) : r;
  }
  return out;
}

/** Světlo s neplatným číslem by při sčítání zkazilo celý svůj kruh v mapě, proto se do ní nekreslí. */
export const validLight = (s: LightSource): boolean => s.h > 0 && Number.isFinite(s.x + s.z + s.h + s.power + s.color[0] + s.color[1] + s.color[2]);

/** sdílené uniformy všech venkovních materiálů (interiéry a metro mají uLampK nulové) */
export const lampUniforms = {
  uLampNear: { value: null as THREE.Texture | null },
  uLampFar: { value: null as THREE.Texture | null },
  /** levý horní roh (x, z) a 1 / rozměr úrovní */
  uLampRect: { value: [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0)] },
  /** jas lamp, jas výloh, zvýraznění kuželů lamp (jen při kreslení Ultra, jinak 0) */
  uLampK: { value: new THREE.Vector3(0, 0, 0) },
};

/** Mostovka má stejné souřadnice i shader, pouze jiné dvě textury. */
export const bridgeLampUniforms = {
  ...lampUniforms,
  uLampNear: { value: null as THREE.Texture | null },
  uLampFar: { value: null as THREE.Texture | null },
};

/** čtení mapy ve vertex shaderu (stromy, postavy, auta) */
export const lampVertexGlsl = (): string => `#define LAMP_FETCH(s, u) textureLod(s, u, 0.0)\n${GLSL}\nvarying vec3 vLampL;`;
/** čtení mapy v kreslení bodů, pro materiál s režimem `object`, který si velkou plochu osvětlí sám */
export const lampFragmentGlsl = (): string => `#define LAMP_FETCH(s, u) texture2D(s, u)\n${GLSL}`;
const GLSL = `
uniform sampler2D uLampNear; uniform sampler2D uLampFar; uniform vec3 uLampRect[2]; uniform vec3 uLampK;
vec3 lampAt(vec2 p) {
  vec2 a = (p - uLampRect[0].xy) * uLampRect[0].z, ea = min(a, 1.0 - a);
  float w = smoothstep(0.0, 0.08, min(ea.x, ea.y));
  vec4 t = vec4(0.0);
  if (w > 0.0) t = LAMP_FETCH(uLampNear, a) * w;
  if (w < 1.0) { vec2 b = (p - uLampRect[1].xy) * uLampRect[1].z, eb = min(b, 1.0 - b); t += LAMP_FETCH(uLampFar, b) * ((1.0 - w) * smoothstep(0.0, 0.08, min(eb.x, eb.y))); }
  // Neplatná hodnota v mapě (NaN, nekonečno) by začernila celou plochu; platné hodnoty se nemění.
  t = min(max(t, 0.0), 64.0);
  // Ultra: teplejší světlo, výraznější střed pod lampou a tma mezi lampami; kde se světla sčítají, nepřepálí se. Při nule se nic nemění.
  float e = max(t.r, max(t.g, t.b));
  vec3 cone = mix(vec3(1.0), vec3(1.1, 0.96, 0.76) * (2.1 * e / (e * e + 0.6)), uLampK.z);
  return t.rgb * cone * uLampK.x + vec3(1.0, 0.84, 0.62) * (t.a * uLampK.y);
}`;

export type LampMode =
  /** zem, vozovka, mostovka: po pixelech */
  | 'ground'
  /** mosty: jako zem, svislé plochy slabě a podhledy vůbec */
  | 'deck'
  /** stěny domů LOD0 (výška nad terénem z vLampHeight): po pixelech, střechy a vyšší patra bez světla */
  | 'wall'
  /** postavy, auta, vozy MHD, drobné předměty: po vrcholech, světlejší strana k lampě */
  | 'object';

/** Oboustranný materiál (zářez tunelu) může mít trojúhelníky otočené lícem dolů: platí strana, na kterou se díváme. */
const DECK_UP = `
varying float vLampUp;
#ifdef DOUBLE_SIDED
#define LAMP_UP (gl_FrontFacing ? vLampUp : -vLampUp)
#else
#define LAMP_UP vLampUp
#endif`;
/** podíl světla dlažby, který se odrazí na strop podloubí, proti přímému světlu na stěně */
const CEILING_BOUNCE = 0.55;
/** Doplní materiál o světlo lamp a výloh (řetězí onBeforeCompile; volat před první kompilací). */
export function applyLampLight(mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial, surface: LampMode | 'bridge' | 'statue', wallHeight?: number): void {
  const upper = surface === 'bridge' || surface === 'statue';
  const mode = surface === 'bridge' ? 'deck' : surface === 'statue' ? 'object' : surface;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey();
  // Nízké fasádní cedule nemají atribut vFac; stačí konstantní výška nad chodníkem.
  const y = wallHeight === undefined ? 'vLampHeight' : wallHeight.toFixed(2);
  const vertex = mode === 'object';
  const incidentSurface = mode !== 'object';
  withHeadlights(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, upper ? bridgeLampUniforms : lampUniforms, headUniforms);
    if (incidentSurface) Object.assign(sh.uniforms, incidentBeaconUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>' + nightOnly(`${incidentSurface ? 'varying float vBeaconY;' : ''}${vertex ? lampVertexGlsl() + headlightsOnly(HEAD_GLSL + '\nvarying vec3 vHeadL;') : 'varying vec2 vLampP;'}${mode === 'wall' ? '\nvarying vec2 vLampN;' : mode === 'deck' ? '\nvarying float vLampUp;' : ''}`))
      .replace('#include <project_vertex>', '#include <project_vertex>' + nightOnly(`{
  vec4 lw = vec4(transformed, 1.0);
  vec3 ln = objectNormal;
  #ifdef USE_BATCHING
  lw = batchingMatrix * lw; ln = mat3(batchingMatrix) * ln;
  #endif
  #ifdef USE_INSTANCING
  lw = instanceMatrix * lw; ln = mat3(instanceMatrix) * ln;
  #endif
  lw = modelMatrix * lw; ln = normalize(mat3(modelMatrix) * ln);
${incidentSurface ? 'vBeaconY = lw.y;' : headlightsOnly('vHeadL = uHeadPos.w > 0.0 ? headAt(lw.xyz, vec3(ln.x, min(ln.y, 0.89), ln.z)) : vec3(0.0);')}
${vertex ? `  vLampL = vec3(0.0);
  if (uLampK.x + uLampK.y > 0.001) {
    vec3 c = lampAt(lw.xz);
    // strana k lampě je světlejší: směr podle růstu osvětlení v okolí
    float l = dot(c, vec3(0.4)), gx = dot(lampAt(lw.xz + vec2(1.5, 0.0)), vec3(0.4)) - l, gz = dot(lampAt(lw.xz + vec2(0.0, 1.5)), vec3(0.4)) - l;
    vec2 g = vec2(gx, gz) / max(l, 0.02) * 2.0;
    vLampL = c * clamp(0.62 + 0.3 * ln.y + dot(ln.xz, g / max(1.0, length(g))) * 0.5, 0.12, 1.25);
  }` : '  vLampP = lw.xz;'}${mode === 'wall' ? '\n  vLampN = ln.xz;' : mode === 'deck' ? '\n  vLampUp = ln.y;' : ''}
}`));
    const light = vertex ? 'totalEmissiveRadiance += diffuseColor.rgb * vLampL;'
      : mode !== 'wall' ? `if (uLampK.x + uLampK.y > 0.001) totalEmissiveRadiance += diffuseColor.rgb * lampAt(vLampP) * (1.0 + 0.7 * uLampK.z)${mode === 'deck' ? ' * (0.25 + 0.75 * LAMP_UP) * step(-0.3, LAMP_UP)' : ''};`
        : `if (uLampK.x + uLampK.y > 0.001 && ${wallHeight === undefined ? `(${y} > 0.0 || ${passageGLSL(PASSAGE_PLASTER)})` : y + " > 0.0"}) {
  // svítidla jsou ve 4–8 m: nad nimi světlo rychle slábne
  float up = max(${y} - 4.0, 0.0) / 5.5, k = exp(-up * up);
  // v průchodu má klenba hladké normály: bod čtení se k vrcholu plynule vrací pod svítidlo; zrno ± 1,5 % rozbije stupně osmibitového obrazu na hladké omítce
  bool inside = ${wallHeight === undefined ? passageGLSL(PASSAGE_PLASTER) : 'false'};
  float grain = inside ? 0.985 + 0.03 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) : 1.0;
  float relief = 1.0;
${wallHeight === undefined ? `  // portály na průčelí (kámen podle PORTAL_STONE, kov a sochy nula): světlo přichází z ulice, boky sloupů a pilířů jsou tmavší než čela
  if (inside && (vWal.z < 0.5 || (vWal.z > ${(PORTAL_STONE.plain - 1).toFixed(1)} && vWal.z < ${(PASSAGE_DEPTH - 1).toFixed(1)}))) {
    vec3 grey = vec3(0.4);
    float l = dot(lampAt(vLampP), grey);
    vec2 g = vec2(dot(lampAt(vLampP + vec2(1.5, 0.0)), grey), dot(lampAt(vLampP + vec2(0.0, 1.5)), grey)) - l;
    g *= 2.0 / max(l, 0.02);
    relief = clamp(1.05 + 0.6 * dot(vLampN, g / max(1.0, length(g))), 0.5, 1.6);
  }
` : ''}  if (k > 0.01) {
    vec3 wallLight = diffuseColor.rgb * lampAt(vLampP + (inside ? vLampN : normalize(vLampN + 1e-4)) * 0.9) * ((0.55 + 0.15 * uLampK.z) * k * grain * relief);
    // Světlá omítka těsně u svítidla: nad 0,12 plynule stlačit jas k 0,42.
    // Poměr barev zůstane stejný, slabé světlo i vlastní záře oken beze změny.
    float lum = dot(wallLight, vec3(0.2126, 0.7152, 0.0722));
    float excess = max(lum - 0.12, 0.0);
    totalEmissiveRadiance += wallLight * (1.0 - excess * excess / ((0.30 + excess) * max(lum, 0.12)));
  }
}${wallHeight === undefined ? ` else if (uLampK.x + uLampK.y > 0.001 && ${arcadeCeilingGLSL}) {
  // strop podloubí: světlo odražené od dlažby pod ním, asi 45 % jasu stěny (barva stropu je 0,82 omítky)
  totalEmissiveRadiance += diffuseColor.rgb * lampAt(vLampP) * (${CEILING_BOUNCE.toFixed(2)} * (0.55 + 0.15 * uLampK.z));
}` : ''}`;
    // světlomety vozidla hráče (jen Ultra)
    const head = headlightsOnly(vertex ? 'totalEmissiveRadiance += diffuseColor.rgb * vHeadL;'
      : `if (uHeadPos.w > 0.0) {
  vec3 hl = diffuseColor.rgb * headAt(vec3(vLampP.x, vBeaconY, vLampP.y), ${mode === 'wall' ? 'vec3(vLampN.x, 0.0, vLampN.y)' : 'vec3(0.0, 1.0, 0.0)'})${mode === 'deck' ? ' * step(-0.3, LAMP_UP)' : ''};
  ${mode === 'wall' ? '' : '// světlá dlažba pod lampou by se se světlomety přepálila, asfaltu se strop skoro nedotkne\n  hl /= 1.0 + 0.9 * dot(totalEmissiveRadiance + hl, vec3(0.2126, 0.7152, 0.0722));'}
  totalEmissiveRadiance += hl;
}`);
    const beaconSpill = incidentSurface ? `
for (int i = 0; i < ${MAX_TRAFFIC_BEACONS + 1}; i++) {
  vec4 b = uIncidentBeacons[i];
  if (b.w > 0.0 && abs(vBeaconY - b.y) < 4.0) {
    vec3 d = vec3(b.x - vLampP.x, b.y - vBeaconY, b.z - vLampP.y);
    float k = max(0.0, 1.0 - dot(d, d) / ${(BEACON_SPILL_RADIUS * BEACON_SPILL_RADIUS).toFixed(1)});
    k = k * k * b.w / (1.0 + dot(d, d) / ${(BEACON_SPILL_HALF * BEACON_SPILL_HALF).toFixed(1)});
${mode === 'wall' ? `  vec2 toward = vec2(b.x - vLampP.x, b.z - vLampP.y);
    k *= max(0.0, dot(normalize(vLampN + 1e-4), normalize(toward + 1e-4)));` : ''}
${mode === 'deck' ? '    k *= step(-0.3, LAMP_UP);' : ''}
    totalEmissiveRadiance += vec3(0.05, 0.13, 0.42) * (diffuseColor.rgb + 0.04) * k;
  }
}` : '';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>' + nightOnly(`${incidentSurface ? `varying float vBeaconY; uniform vec4 uIncidentBeacons[${MAX_TRAFFIC_BEACONS + 1}];\n` : ''}${vertex ? 'varying vec3 vLampL;' + headlightsOnly('varying vec3 vHeadL;') : `#define LAMP_FETCH(s, u) texture2D(s, u)\n${GLSL}\n${headlightsOnly(HEAD_GLSL)}varying vec2 vLampP;`}${mode === 'wall' ? '\nvarying vec2 vLampN;' : mode === 'deck' ? DECK_UP : ''}`))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + nightOnly(light + head + beaconSpill));
  };
  mat.customProgramCacheKey = () => `${prevKey}|lamp:${mode}|${wallHeight ?? ''}`;
}

/** vějíř lampy: střed a RAYS bodů po obvodu (position.x = pořadí paprsku, −1 střed), dosahy v osmi vec4 */
function fanGeometry(max: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), pos = [-1, 0, 0], idx: number[] = [];
  for (let i = 0; i < RAYS; i++) { pos.push(i, 0, 0); idx.push(0, 1 + i, 1 + ((i + 1) % RAYS)); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.setAttribute('iShift', new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2));
  g.setAttribute('iLamp', new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4));
  g.setAttribute('iCol', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3));
  const rays = new THREE.InstancedInterleavedBuffer(new Float32Array(max * RAYS), RAYS, 1);
  for (let k = 0; k < RAYS / 4; k++) g.setAttribute(`iR${k}`, new THREE.InterleavedBufferAttribute(rays, 4, k * 4));
  g.userData.rays = rays;
  g.instanceCount = 0;
  return g;
}
function shopGeometry(max: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('iSeg', new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4));
  g.setAttribute('iN', new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2));
  g.instanceCount = 0;
  return g;
}
const add = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, toneMapped: false } as const;
const TO_MAP = 'uniform vec3 uRect; vec4 toMap(vec2 p) { return vec4((p - uRect.xy) * uRect.z * 2.0 - 1.0, 0.0, 1.0); }';

const fanMaterial = (rect: { value: THREE.Vector3 }) => new THREE.ShaderMaterial({
  ...add, uniforms: { uRect: rect },
  vertexShader: `${TO_MAP}
attribute vec2 iShift; attribute vec4 iLamp; attribute vec3 iCol;
attribute vec4 iR0; attribute vec4 iR1; attribute vec4 iR2; attribute vec4 iR3; attribute vec4 iR4; attribute vec4 iR5; attribute vec4 iR6; attribute vec4 iR7;
varying vec2 vOff; varying vec3 vCol; varying float vH;
void main() {
  vOff = vec2(0.0); vCol = iCol * iLamp.w; vH = iLamp.z;
  if (position.x > -0.5) {
    int k = int(position.x + 0.5), q = k / 4;
    vec4 r = q == 0 ? iR0 : q == 1 ? iR1 : q == 2 ? iR2 : q == 3 ? iR3 : q == 4 ? iR4 : q == 5 ? iR5 : q == 6 ? iR6 : iR7;
    float a = position.x * ${((Math.PI * 2) / RAYS).toFixed(8)};
    vOff = vec2(sin(a), cos(a)) * r[k - q * 4];
  }
  vOff += iShift;
  gl_Position = toMap(iLamp.xy + vOff);
}`,
  fragmentShader: `varying vec2 vOff; varying vec3 vCol; varying float vH;
float e(float d2) { return pow(1.0 + d2 * 0.75 / (vH * vH), -1.2); }
void main() {
  float r = min(34.0, 12.0 + vH * 2.6), er = e(r * r);
  gl_FragColor = vec4(vCol * max(0.0, (e(dot(vOff, vOff)) - er) / (1.0 - er)), 0.0);
}`,
});
const shopMaterial = (rect: { value: THREE.Vector3 }) => new THREE.ShaderMaterial({
  ...add, uniforms: { uRect: rect },
  vertexShader: `${TO_MAP}
attribute vec4 iSeg; attribute vec2 iN; varying vec2 vUv; varying float vLen;
void main() {
  vec2 d = iSeg.zw - iSeg.xy; vLen = length(d); d /= max(vLen, 0.01);
  vUv = vec2(mix(-2.0, vLen + 2.0, position.x), mix(-0.8, 6.0, position.y));
  gl_Position = toMap(iSeg.xy + d * vUv.x + iN * vUv.y);
}`,
  // pruh před průčelím slábne od zdi a u krajů
  fragmentShader: `varying vec2 vUv; varying float vLen;
void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, exp(-max(vUv.y, 0.0) * 0.42) * (1.0 - smoothstep(4.0, 6.0, vUv.y)) * smoothstep(-2.0, 1.0, vUv.x) * smoothstep(-2.0, 1.0, vLen - vUv.x)); }`,
});

export class LampMap {
  private levels = LEVELS.map((l, i) => {
    const rt = new THREE.WebGLRenderTarget(l.px, l.px, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    rt.texture.name = `lamp-map-${i}`;
    const rect = { value: lampUniforms.uLampRect.value[i] }, scene = new THREE.Scene();
    const fans = new THREE.Mesh(fanGeometry(MAX_LAMPS[i]), fanMaterial(rect)), shops = new THREE.Mesh(shopGeometry(MAX_SHOPS[i]), shopMaterial(rect));
    fans.frustumCulled = shops.frustumCulled = false;
    scene.add(fans, shops);
    // Pouze při obnově mapy. Menší cíl bez výloh, vějíře mají původní shader.
    const bridge = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, depthBuffer: false,
      generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    bridge.texture.name = `bridge-lamp-map-${i}`;
    const upper = new THREE.Mesh(fanGeometry(MAX_LAMPS[i]), fans.material);
    upper.frustumCulled = false;
    const sampler = i ? bridgeLampUniforms.uLampFar : bridgeLampUniforms.uLampNear;
    sampler.value = null;
    return { ...l, rt, rect, scene, fans, shops, bridge, upper, sampler, cx: Infinity, cz: Infinity, dirty: true, at: -Infinity };
  });
  private camera = new THREE.Camera();
  /** pro testy v prohlížeči (window.game) */
  readonly uniforms = lampUniforms;
  /** diagnostic counter for real map invalidations (not a per-frame shader input) */
  revision = 0;
  private clear = new THREE.Color();

  constructor() {
    lampUniforms.uLampNear.value = this.levels[0].rt.texture;
    lampUniforms.uLampFar.value = this.levels[1].rt.texture;
  }

  /** lampy nebo výlohy se změnily; `level` jen jedna úroveň */
  invalidate(level?: number): void {
    this.revision++;
    this.levels.forEach((l, i) => { if (level === undefined || level === i) l.dirty = true; });
  }

  /**
   * Ve dne mapy nikdo nečte (uLampK je nula): uvolní je i s buffery vějířů a výloh na kartě,
   * po setmění je `update` založí a nakreslí znovu.
   */
  release(renderer: THREE.WebGLRenderer): void {
    for (const { rt, fans, shops, bridge, upper, sampler } of this.levels) if (renderer.properties.has(rt)) {
      if (renderer.properties.has(bridge)) {
        bridge.dispose();
        upper.geometry.dispose();
      }
      sampler.value = null;
      rt.dispose();
      fans.geometry.dispose();
      shops.geometry.dispose();
    }
  }

  /** překreslí nejvýš jednu úroveň, jejíž střed se posunul nebo jejíž světla se změnila; vrací true, když kreslila */
  update(renderer: THREE.WebGLRenderer, cam: { x: number; z: number }, lights: (x: number, z: number, r: number) => LightSource[], shops: (x: number, z: number, r: number) => ShopFront[], now = performance.now()): boolean {
    for (const [i, l] of this.levels.entries()) {
      const cx = Math.round(cam.x / l.step) * l.step, cz = Math.round(cam.z / l.step) * l.step;
      // Po obnově kontextu three zahodí GPU cíle, i když se světla ani kamera nepohnuly.
      if (!renderer.properties.has(l.rt)) {
        l.dirty = true;
        l.at = -Infinity;
        // three r180 alokuje cíl přes texImage2D(null). Teprve render vyčistí a naplní základ;
        // generateMipmap po něm vytvoří celý řetězec. Při alokaci by četl neinicializovaná data.
        l.rt.texture.generateMipmaps = false;
        try {
          renderer.initRenderTarget(l.rt);
        } finally {
          l.rt.texture.generateMipmaps = true;
        }
      }
      const moved = Math.abs(cam.x - l.cx) > l.step * 0.75 || Math.abs(cam.z - l.cz) > l.step * 0.75;
      if (!moved && (!l.dirty || (i > 0 && now - l.at < FAR_REDRAW_MS))) continue;
      l.rect.value.set(cx - l.size / 2, cz - l.size / 2, 1 / l.size);
      const sources = lights(cx, cz, l.size * 0.71 + 34);
      this.fillFans(l.fans.geometry, i, sources, false);
      this.fillFans(l.upper.geometry, i, sources, true);
      this.fillShops(l, i, shops(cx, cz, l.size * 0.71 + 6));
      const target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
      renderer.getClearColor(this.clear);
      try {
        renderer.setRenderTarget(l.rt);
        renderer.setClearColor(0, 0);
        renderer.autoClear = true;
        renderer.render(l.scene, this.camera);
        if (l.upper.geometry.instanceCount) {
          if (!renderer.properties.has(l.bridge)) {
            l.bridge.texture.generateMipmaps = false;
            try { renderer.initRenderTarget(l.bridge); } finally { l.bridge.texture.generateMipmaps = true; }
          }
          renderer.setRenderTarget(l.bridge);
          renderer.render(l.upper, this.camera);
          l.sampler.value = l.bridge.texture;
        } else l.sampler.value = null;
        Object.assign(l, { cx, cz, dirty: false, at: now });
      } finally {
        renderer.autoClear = auto;
        renderer.setRenderTarget(target);
        renderer.setClearColor(this.clear, alpha);
      }
      return true;
    }
    return false;
  }

  private fillFans(g: THREE.InstancedBufferGeometry, level: number, lights: LightSource[], upper: boolean): void {
    const lamp = g.attributes.iLamp as THREE.InstancedBufferAttribute, col = g.attributes.iCol as THREE.InstancedBufferAttribute, rays = g.userData.rays as THREE.InstancedInterleavedBuffer;
    const shift = g.attributes.iShift as THREE.InstancedBufferAttribute;
    let n = 0;
    for (const s of lights) {
      if (n >= MAX_LAMPS[level]) break;
      if (upper ? !s.layer : s.layer === 'bridge' && !s.approach) continue;
      // blízká úroveň jen s hotovým vějířem; vzdálená bez něj kratší kruh, který zůstane v ulici
      if (!s.fan && level === 0 || !validLight(s)) continue;
      lamp.setXYZW(n, s.x, s.z, s.h, s.power);
      col.setXYZ(n, ...s.color);
      const edge = upper ? undefined : s.approach, fan = edge?.fan ?? s.fan;
      shift.setXY(n, edge ? edge.x - s.x : 0, edge ? edge.z - s.z : 0);
      if (fan) (rays.array as Float32Array).set(fan, n * RAYS); else (rays.array as Float32Array).fill(9, n * RAYS, (n + 1) * RAYS);
      n++;
    }
    g.instanceCount = n;
    for (const a of [lamp, col, shift]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    rays.clearUpdateRanges(); rays.addUpdateRange(0, n * RAYS); rays.needsUpdate = true;
  }

  private fillShops(l: LampMap['levels'][number], level: number, shops: ShopFront[]): void {
    const sg = l.shops.geometry, seg = sg.attributes.iSeg as THREE.InstancedBufferAttribute, nor = sg.attributes.iN as THREE.InstancedBufferAttribute;
    const m = Math.min(shops.length, MAX_SHOPS[level]);
    for (let i = 0; i < m; i++) { const s = shops[i]; seg.setXYZW(i, s.ax, s.az, s.bx, s.bz); nor.setXY(i, s.nx, s.nz); }
    sg.instanceCount = m;
    for (const a of [seg, nor]) { a.clearUpdateRanges(); a.addUpdateRange(0, m * a.itemSize); a.needsUpdate = true; }
  }

  /** počty světel v mapě (testy) */
  get stats(): { lamps: number; shops: number }[] { return this.levels.map((l) => ({ lamps: l.fans.geometry.instanceCount, shops: l.shops.geometry.instanceCount })); }
}
