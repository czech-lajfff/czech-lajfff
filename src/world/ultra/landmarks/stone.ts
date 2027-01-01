// Povrch podrobných památek Ultra: jeden materiál pro kámen, štuk, krytiny, měď, dřevo, sklo, zlacení, bronz i žulu.
// Druh povrchu nesou vrcholy (mason.ts). Zdivo se skládá v shaderu: každý kvádr má vlastní odstín, výřez textury a spáru,
// takže se stěna nikde neopakuje. Přes to jde zčernání, stékance, déšť, sníh, lampy a noční reflektory zdola.
//
// Dvě pole textur (barva a normála s drsností) a mapa odstínů dlažby uSettTone.
// Se stíny, odlesky, dvěma mapami lamp a mapou stop je to 8 ze 16 texturových jednotek.
import { settToneGlsl, settToneTexture } from '../../settTone';
import * as THREE from 'three';
import { KIND, LAYER, STAINED_ROUGH, PASSAGE } from './mason';
import { applyLampLight, bridgeLampUniforms, lampFragmentGlsl } from '../../lampLight';
import { SCREEN_DOOR } from '../../lodDither';
import { nightOnly, withNightVariant } from '../../nightVariant';
import { FENCE_SHADE } from '../../maiselFence';
import { GLASS_GLSL } from '../../windowGlass';
import { CASTLE_OFF_GLSL, SKYLINE_VERTEX, FAR_FLOOD_GLSL, FLOOD_COLOR, GABLE_GLSL, LAMP_FALL_GLSL, NIGHT_PAINT_GLSL, STATUE_LAMP_GLSL, UPLIGHT_GLSL, WARM_PLASTER_GLSL, floodUniforms } from '../../floodlight';
import { duskUniform, lateUniform } from '../../../render/ultraLight';
import { uPaneRough } from '../../../render/displaySpace';
import { surfaceUniforms } from '../../surfaceWeather';
import { printUniforms } from '../../groundTread';
import { printGlsl } from '../printGlsl';
import { queueArrayUpload } from '../../../render/arrayUpload';
import { uploadOnce } from '../../../render/uploadOnce';
import { LIT_LOW } from './windowLight';
import { ULTRA_TEXTURE_PX } from '../textureSize';
import { fetchIdleBytes } from '../../../data/idleFetch';

const STONE_IDLE_MS = 15_000;

/** pořadí odpovídá LAYER v mason.ts; [barva, normály, velikost dlaždice v m, průměrná lineární barva] */
const SURFACES: readonly [string, string, number, [number, number, number]][] = [
  ['tesany-kamen-a', 'tesany-kamen-b', 2, [0.6421, 0.3606, 0.1788]],
  ['stuk-a', 'stuk-b', 2, [0.6805, 0.6515, 0.6288]],
  ['bridlice-a', 'bridlice-b', 3.4, [0.1621, 0.156, 0.1374]],
  ['tasky-a', 'tasky-b', 2.4, [0.279, 0.0956, 0.0406]],
  ['medenka-a', 'medenka-b', 2.6, [0.2838, 0.4781, 0.407]],
  ['prkna', 'prkna-n', 1.9, [0.12, 0.076, 0.05]],
];

const SIZE = ULTRA_TEXTURE_PX;

export interface StoneTextures { color: THREE.DataArrayTexture; detail: THREE.DataArrayTexture; means: THREE.Vector3[] }

/** dekódované vrstvy pole textur (ve workeru, aby hra neškubla) */
export async function decodeLayers(root: string, column: 0 | 1): Promise<Uint8Array> {
  const row = SIZE * 4, data = new Uint8Array(SIZE * row * SURFACES.length), ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!;
  // Každá vrstva vlastní svůj obrázek i při výpadku jiné vrstvy. Od kreslení po čtení není žádné await.
  await Promise.all(SURFACES.map(async (s, l) => {
    const res = await fetchIdleBytes(`${root}textures/ultra/${s[column]}.webp`, { idleMs: STONE_IDLE_MS, label: `${s[column]}.webp` });
    if (!res.ok || !res.bytes) throw new Error(`${s[column]}: HTTP ${res.status}`);
    const image = await createImageBitmap(new Blob([res.bytes], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: SIZE, resizeHeight: SIZE });
    try {
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.drawImage(image, 0, 0);
    } finally { image.close(); }
    const src = ctx.getImageData(0, 0, SIZE, SIZE).data;
    for (let y = 0; y < SIZE; y++) data.set(src.subarray(y * row, (y + 1) * row), (l * SIZE + SIZE - 1 - y) * row);
  }));
  // Dvě poloviny vlysu do volné alfy mapy štuku. Normály a drsnost v RGB zůstanou stejné.
  // Začátek podle Správy Pražského hradu, https://www.hrad.cz/file/edee/2017/05/8_tereziansky_ustav_slechticen_portikus.pdf
  // Závěr za FIERI FECIT v přepisu chybí, viz https://commons.wikimedia.org/wiki/File:20190203_MariaTheresa_3507_(46539401385).jpg
  if (column === 1) {
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Oba výřezy týchž řádků mají společný střed na ose vstupu.
    const k = SIZE / 1024;
    for (const half of [0, 1]) {
      const x = half ? 0 : SIZE, y = SIZE * (0.25 + 0.5 * half);
      ctx.font = `bold ${42 * k}px serif`;
      ctx.fillText('MARIA THERESIA PIA FELIX AVGVSTA.', x, y - 36 * k);
      ctx.font = `bold ${29 * k}px serif`;
      ctx.fillText('POST TRANQVILLITATEM DOMI FORISQVE ASSERTAM SACRAS HAS ÆDES AD MAIOREM DEI GLORIAM DIVINI CVLTVS INCREMENTVM ET NOBILITATIS SOLATIVM FIERI FECIT ET REGALI SVMPTV DOTAVIT.', x, y + 2 * k, SIZE * 2 - 48 * k);
      ctx.fillText('A. O. R. MDCCLV.', x, y + 36 * k);
    }
    const mask = ctx.getImageData(0, 0, SIZE, SIZE).data;
    for (let y = 0; y < SIZE; y++) {
      const dst = (LAYER.stucco * SIZE + SIZE - 1 - y) * row;
      for (let x = 3; x < row; x += 4) data[dst + x] = mask[y * row + x];
    }
  }
  return data;
}

export function stoneTextures(layers: readonly [Uint8Array, Uint8Array]): StoneTextures {
  const [color, detail] = layers.map((data, column) => {
    const t = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, SIZE, SIZE, SURFACES.length);
    t.name = `ultra-landmarks-${column ? 'detail' : 'color'}`;
    t.colorSpace = column ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return uploadOnce(t);
  });
  return { color, detail, means: SURFACES.map((s) => new THREE.Vector3(...s[3])) };
}

/** počká, až jsou obě pole kamene na kartě; landmarkField volá před instalací */
export const stoneTexturesReady = (tex: StoneTextures): Promise<unknown> => queueArrayUpload(tex.color, tex.detail);

/** společné pro všechny památky: mokrý povrch, led na nádržích 0–1 a čas proudu vody */
export const stoneUniforms = { uStoneWet: { value: 0 }, uStoneIce: { value: 0 }, uJetTime: surfaceUniforms.uWindTime };

const VERTEX = `
attribute vec4 aSurf; attribute vec4 aKind; attribute vec2 aTex;
${nightOnly('flat varying float vNoFlood;')}flat varying vec4 vKind; varying vec4 vSurf; varying vec2 vTex; varying vec3 vStoneP; varying vec3 vStoneN;`;

const FRAGMENT = `
${settToneGlsl}
uniform mediump sampler2DArray uStoneColor; uniform mediump sampler2DArray uStoneDetail;
uniform vec3 uStoneMean[${SURFACES.length}]; uniform float uStoneTile[${SURFACES.length}]; uniform float uStoneWet; uniform float uStoneIce; uniform float uWindTime; uniform vec2 uWindVec; uniform float uSnowTop; uniform vec3 uTurf; uniform float uDoor;
${nightOnly('flat varying float vNoFlood;')}flat varying vec4 vKind; varying vec4 vSurf; varying vec2 vTex; varying vec3 vStoneP; varying vec3 vStoneN; uniform float uPaneRough;
float sh11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float sh21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sh31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float snoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sh31(i), sh31(i + vec3(1,0,0)), f.x), mix(sh31(i + vec3(0,1,0)), sh31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(sh31(i + vec3(0,0,1)), sh31(i + vec3(1,0,1)), f.x), mix(sh31(i + vec3(0,1,1)), sh31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float sfbm(vec3 p) { return snoise3(p) * 0.55 + snoise3(p * 2.13 + 7.1) * 0.29 + snoise3(p * 4.4 + 3.7) * 0.16; }
/** nepravidelné dělení osy: po čtveřicích se čtyřmi různě dlouhými kusy; vrací (začátek, délka, pořadí) */
vec3 strip(float x, float size, float seed, float vary) {
  float g = floor(x / (size * 4.0)), f = x / size - g * 4.0;
  float a = 1.0 + vary * (sh21(vec2(g, seed)) - 0.5), b = 2.0 + vary * (sh21(vec2(g, seed + 3.3)) - 0.5), c = 3.0 + vary * (sh21(vec2(g, seed + 7.7)) - 0.5);
  vec3 r = f < a ? vec3(0.0, a, 0.0) : f < b ? vec3(a, b - a, 1.0) : f < c ? vec3(b, c - b, 2.0) : vec3(c, 4.0 - c, 3.0);
  return vec3((g * 4.0 + r.x) * size, r.y * size, g * 4.0 + r.z);
}
/** kvádr zdiva: id, vzdálenost od hran (m) a jejich směr */
void masonry(vec2 p, float ch, float bl, float vary, out vec2 id, out vec2 edge, out vec2 side) {
  vec3 r = strip(p.y, ch, 17.0, vary);
  vec3 c = strip(p.x + sh11(r.z + 5.0) * 40.0, bl * (0.8 + 0.5 * sh11(r.z * 1.7 + 2.0)), r.z, 1.1);
  id = vec2(c.z, r.z);
  float x0 = p.x + sh11(r.z + 5.0) * 40.0 - c.x, y0 = p.y - r.x;
  edge = vec2(min(x0, c.y - x0), min(y0, r.y - y0));
  side = vec2(x0 < c.y - x0 ? -1.0 : 1.0, y0 < r.y - y0 ? -1.0 : 1.0);
}
vec3 stoneN; float stoneRough; float stoneMetal; float stoneAo; float stoneGlow; float stoneSnow; float stoneDeck; float stoneFloor; float stonePane = 0.0; float stoneStain = 0.0; vec2 stoneSlope; uniform float uJetTime;
// odraz zdí dvora v nádrži: podíl zdi v odrazu, její barva, směr líce, výška nad hladinou, odrazivost a (půl strany dvora, výška okapu)
float stoneMirror; vec3 mirrorWall; vec2 mirrorN; float mirrorY; float mirrorF; vec2 mirrorYard;
${GLASS_GLSL}
${printGlsl}`;

const SURFACE = `
{
  int layer = int(floor(vSurf.x * 255.0 + 0.5)), kind = int(floor(vKind.x * 255.0 + 0.5));
  // zdivo Karlova mostu a mosteckých věží: velké kvádry, mezi nimi zčernalé, načervenalé a světlé vyměněné
  bool calm = kind == ${KIND.calm}, river = kind == ${KIND.courses}, medley = kind == ${KIND.medley} || calm || river; if (medley) kind = 2; // klidnější zdivo zábradlí
  float soot = vKind.y, tile = uStoneTile[layer];
  // vyhlazené hrany (MSAA) čtou barvu i těsně mimo trojúhelník: záporný základ mocniny dá na některých kartách NaN
  vec3 tint = pow(max(vColor.rgb, vec3(0.0)), vec3(2.2));
  vec3 up = vStoneN / max(length(vStoneN), 1e-4);
  // rozměr obrazového bodu na povrchu (m)
  float px = max(length(dFdx(vTex)), length(dFdy(vTex)));
  vec2 uv = vTex, bump = vec2(0.0);
  vec2 id = vec2(0.0);
  float cavity = 0.0;
  stoneMetal = vSurf.y; stoneRough = vSurf.z; stoneAo = vSurf.w; stoneGlow = 0.0; stoneSnow = 0.0; stoneDeck = 0.0; stoneFloor = 0.0; stoneSlope = vec2(0.0); stoneMirror = 0.0;
  float ice = 0.0;
  float printLod = ugPrintLod(vStoneP.xz);
  if (kind == ${1} || kind == ${2}) {
    bool big = kind == ${2};
    float ch = river ? 0.4 : big ? 0.34 : 0.17, bl = river ? 0.84 : big ? 0.66 : 0.35;
    vec2 edge, side;
    masonry(vTex, ch, bl, big && !river ? 0.35 : 0.75, id, edge, side); // těleso mostu má i vyšší řady
    float see = 1.0 - smoothstep(ch * 0.25, ch * 0.9, px);
    float h = sh21(id + 3.1), k = sh21(id * 1.7 + 9.2);
    // opuka: světlé krémové, okrové i šedé kusy a občas zčernalý; velké kvádry jsou klidnější
    vec3 var = mix(vec3(0.8, 0.79, 0.79), vec3(1.14, 1.12, 1.07), h);
    var *= k > 0.9 ? vec3(0.76, 0.72, 0.67) : k < 0.16 ? vec3(1.05, 0.99, 0.88) : vec3(1.0);
    tint *= mix(vec3(0.95), var, see * (big ? 0.6 : 0.92));
    soot += (k > 0.95 ? 0.2 : 0.0) * see;
    if (medley) {
      // střed kvádru podél stěny, aby se podíl černých kusů měnil po shlucích, ale nikdy uvnitř jednoho kvádru
      float along = id.x * bl * (0.8 + 0.5 * sh11(id.y * 1.7 + 2.0)) - sh11(id.y + 5.0) * 40.0;
      float pick = sh21(id * 1.3 + 71.0), many = 0.08 + 0.42 * smoothstep(0.32, 0.68, sfbm(vec3(along * 0.23, id.y * 0.14, 19.0) * (calm ? 2.4 : 1.0)));
      vec3 one = pick > 0.95 ? vec3(0.6, 0.44, 0.38) : pick > 0.84 ? vec3(1.32, 1.25, 1.12) : pick < many ? mix(vec3(0.2, 0.185, 0.175), vec3(0.46, 0.43, 0.4), h) : vec3(0.95);
      if (calm) one = mix(one, vec3(0.95), 0.38);
      vec3 whole = vec3(1.03 - (calm ? 0.42 : 0.68) * many);
      // těleso mostu: o třetinu menší rozdíl mezi kvádry kolem jejich průměrné barvy, jas celé zdi se nemění
      if (river) { one = mix(one, vec3(0.793, 0.771, 0.748), 0.36); whole = mix(whole, vec3(0.83), 0.36); }
      tint *= mix(whole, one, see);
    }
    // vysprávky: shluky červenohnědého pískovce a cihel, jinde našedlý starší kámen
    float mend = sfbm(floor(vStoneP * vec3(1.6, 3.2, 1.6)) * vec3(0.11, 0.05, 0.11) + 41.0) + 0.16 * (sh21(id + 57.0) - 0.5);
    if (!big) tint = mix(tint, vec3(dot(tint, vec3(0.333))) * vec3(1.0, 0.8, 0.68), smoothstep(0.62, 0.7, mend) * 0.45);
    tint = mix(tint, vec3(dot(tint, vec3(0.3, 0.5, 0.2))) * (big ? vec3(0.98, 0.9, 0.8) : vec3(0.92, 0.9, 0.88)), (1.0 - smoothstep(0.38, 0.46, mend)) * (big ? 0.45 : 0.6));
    // spára: zapuštěná malta a oblá hrana kvádru
    float jw = big ? 0.004 : 0.009, e = min(edge.x, edge.y), bevel = big ? 0.022 : 0.034, seeJ = 1.0 - smoothstep(0.02, 0.09, px);
    float wob = (sh21(floor(vTex * 60.0)) - 0.5) * 0.006;
    cavity = (1.0 - smoothstep(jw, jw + max(px * 1.2, 0.007), e + wob)) * seeJ;
    vec2 b = vec2(1.0 - smoothstep(jw, bevel, edge.x), 1.0 - smoothstep(jw, bevel, edge.y));
    bump += side * b * (big ? 0.5 : 0.75) * seeJ;
    // nakloněný líc jednotlivých kusů
    bump += (vec2(sh21(id + 21.0), sh21(id + 31.0)) - 0.5) * (big ? 0.07 : 0.2) * see;
    uv += vec2(h, k) * 7.0;
  }
  vec4 surfaceDetail = texture(uStoneDetail, vec3(kind == ${KIND.inscription} ? vTex : uv / tile, float(layer)));
  vec3 texel = texture(uStoneColor, vec3(uv / tile, float(layer))).rgb, det = surfaceDetail.rgb;
  vec3 grain = clamp(texel / uStoneMean[layer], vec3(0.25), vec3(2.2));
  float fade = 1.0 - smoothstep(0.02, 0.25, px);
  // velké plochy nejsou jednobarevné
  float big = sfbm(vStoneP * 0.16), mid = sfbm(vStoneP * vec3(1.1, 0.8, 1.1) + 13.0), streak = sfbm(vec3(vStoneP.x * 2.6, vStoneP.y * 0.13, vStoneP.z * 2.6) + 31.0);
  vec3 col = tint;
  if (layer == 0) { float hewn = kind == 1 ? 0.9 : kind == 2 ? 0.5 : 0.2; col *= mix(vec3(1.0), grain, hewn); bump += (det.xy * 2.0 - 1.0) * hewn; stoneRough *= 0.75 + 0.35 * det.z; }
  else if (layer == 1) { col *= mix(vec3(1.0), grain, 0.9); bump += (det.xy * 2.0 - 1.0) * 0.8; }
  else if (layer == 2) { col *= mix(vec3(1.0), grain, 0.85); bump += (det.xy * 2.0 - 1.0) * 1.15; stoneRough = mix(0.45, 0.8, det.z); }
  else if (layer == 3) { col *= mix(vec3(1.0), grain, 0.85); bump += (det.xy * 2.0 - 1.0) * 1.15; }
  else if (layer == 4) {
    // měděnka: zelená se světlými výkvěty a hnědými místy, kde měď zelená teprve chytá
    float bare = smoothstep(0.5, 0.75, mid) * 0.55 + smoothstep(0.55, 0.8, streak) * 0.35;
    col = mix(col * mix(vec3(1.0), clamp(vec3(texel.g) / uStoneMean[4].g, 0.5, 1.6), 0.45), vec3(0.075, 0.06, 0.045), bare * 0.55);
    bump += (det.xy * 2.0 - 1.0) * 0.35;
    // stojaté drážky po 0,6 m
    float seam = abs(fract(vTex.x / 0.6) - 0.5) * 0.6;
    if (kind == 0) bump.x += (1.0 - smoothstep(0.012, 0.03, 0.3 - seam)) * sign(fract(vTex.x / 0.6) - 0.5) * 0.9 * (1.0 - smoothstep(0.02, 0.12, px));
    stoneRough = 0.62; stoneMetal = 0.15;
  } else { col *= mix(vec3(1.0), clamp(texel / uStoneMean[5], 0.2, 2.6), 0.9); bump += (det.xy * 2.0 - 1.0) * 1.1; }
  if (layer < 2 && (kind < 3 || kind > 9 && kind < 13 || kind == ${16})) {
    // zčernalá kůrka tam, kam neteče déšť, stékance pod římsami, světlejší umytá místa
    // na tělese Karlova mostu se černá táhne ve svislých pruzích, kulaté skvrny by působily jako maskování
    float crust = smoothstep(0.42, 0.95, soot + (mid - 0.5) * (river ? 0.5 : 0.9) + (streak - 0.5) * (river ? 0.95 : 0.7) - 0.12 * grain.g + 0.1);
    col *= 0.82 + 0.36 * big;
    col *= mix(1.0, 0.72 + 0.5 * streak, layer == 1 ? 0.45 : 0.6);
    col = mix(col, col * vec3(0.2, 0.185, 0.17) + 0.006, crust * (layer == 1 ? 0.55 : river ? 0.68 : 0.92));
    // lišejník a prach na vodorovných plochách
    float flatTop = smoothstep(0.55, 0.9, up.y);
    col = mix(col, vec3(0.13, 0.13, 0.085), flatTop * smoothstep(0.35, 0.7, mid) * 0.6);
    stoneRough = mix(stoneRough, 0.95, crust * 0.5);
  }
  if (cavity > 0.0) { col = mix(col, col * (kind == 2 ? vec3(0.62, 0.58, 0.53) : vec3(0.5, 0.46, 0.41)), cavity * 0.8); stoneAo *= 1.0 - 0.3 * cavity; }
  if (kind == ${3}) {
    // sklo v olovu: kosočtverečné tabulky, každá trochu jinak nakloněná
    vec2 g = vec2(vTex.x + vTex.y * 0.62, vTex.x - vTex.y * 0.62) / 0.17, c = floor(g), f = abs(fract(g) - 0.5);
    float lead = smoothstep(0.5 - 0.055 - px * 4.0, 0.5 - 0.03, max(f.x, f.y)) * (1.0 - smoothstep(0.05, 0.2, px) * 0.75), h = sh21(c);
    float bar = 1.0 - smoothstep(0.012, 0.02 + px, abs(fract(vTex.y / 0.95) - 0.5) * 0.95);
    // skleněná koule nebo tabulka lampy (soot 1) nemá olovo a svítí vždy, okno podle využití domu (windowLight.ts)
    float globe = step(0.9, vKind.y), plain = max(globe, 1.0 - step(0.07, vSurf.z)); lead *= 1.0 - plain; bar *= 1.0 - plain; h = mix(h, 0.5, globe);
    // čiré tabulky: velké, jen mírně zvlněné
    if (plain > globe) { c = floor(vTex / vec2(0.55, 0.7)); h = 0.35 + 0.3 * sh21(c); }
    col = mix(tint * (0.5 + 0.9 * h), vec3(0.035), max(lead, bar));
    bump = (vec2(h, sh21(c + 5.0)) - 0.5) * 0.12 * (1.0 - smoothstep(0.03, 0.15, px));
    stoneRough = mix(0.09 + 0.1 * h, 0.6, max(lead, bar)); stoneMetal = 0.0;
    stoneGlow = (1.0 - max(lead, bar)) * (0.35 + 0.65 * h) * vKind.y * (1.0 - 2.0 * globe);
    // vitráž zvenku: tmavé šedé sklo s náznakem barvy, odlesk je na každé tabulce jinak silný a olovo se neleskne
    if (abs(vSurf.z - ${STAINED_ROUGH.toFixed(2)}) < 0.02) {
      float seeC = 1.0 - smoothstep(0.03, 0.15, px), hue = sh21(floor(vTex / vec2(0.5, 0.8)) + 17.0);
      vec3 dye = hue < 0.3 ? vec3(1.35, 0.8, 0.7) : hue < 0.55 ? vec3(0.75, 0.9, 1.3) : hue < 0.75 ? vec3(0.85, 1.15, 0.8) : vec3(1.2, 1.08, 0.75);
      col *= mix(vec3(1.0), dye, 0.6 * (1.0 - smoothstep(0.1, 0.4, px)));
      stoneStain = (1.0 - 0.85 * max(lead, bar)) * (0.3 + 0.75 * smoothstep(0.35, 0.65, mid) + 0.9 * (step(0.86, h) - 0.1) * seeC);
    }
  } else if (kind == ${4}) {
    float worn = smoothstep(0.6, 0.85, mid);
    col = mix(vec3(0.95, 0.58, 0.17) * (tint.r + 0.18), vec3(0.32, 0.2, 0.07), worn * 0.45);
    bump *= 0.25; stoneMetal = 1.0; stoneRough = 0.24 + 0.22 * mid + 0.2 * worn;
  } else if (kind == ${5}) {
    // litý bronz: tmavý, na návětrných plochách a ve stékancích zelený
    float ridge = smoothstep(-0.2, 0.85, up.y);
    float green = clamp(ridge * 0.42 + (streak - 0.52) * 1.9 + (mid - 0.5) * 1.1 + (1.0 - stoneAo) * 0.3, 0.0, 1.0);
    vec3 dark = mix(vec3(0.028, 0.03, 0.024), vec3(0.075, 0.066, 0.045), mid);
    col = mix(dark, tint * (0.55 + 0.45 * grain.g), green * 0.8);
    bump = (det.xy * 2.0 - 1.0) * 0.55; stoneMetal = mix(0.75, 0.05, green); stoneRough = mix(0.36, 0.82, green);
  } else if (kind == ${6}) {
    float s1 = sh21(floor(vTex * 260.0)), s2 = sh21(floor(vTex * 140.0) + 7.0), seeS = 1.0 - smoothstep(0.002, 0.012, px);
    col = tint * mix(1.0, 0.55 + 0.9 * (s1 * 0.6 + s2 * 0.4), seeS) * (0.8 + 0.4 * mid);
    col = mix(col, col * 0.35, smoothstep(0.5, 0.85, soot + (streak - 0.5) * 1.1));
    bump = (det.xy * 2.0 - 1.0) * 0.45; stoneRough *= 0.9;
  } else if (kind == ${7}) { col = tint * (0.8 + 0.4 * mid) * mix(0.72, 1.0, stoneAo); bump *= 0.12; }
  else if (kind == ${8}) {
    float f = fract(vTex.y / 0.14); col *= 0.35 + 0.65 * smoothstep(0.0, 0.55, f); bump.y += 0.6;
  } else if (kind == ${9}) {
    // žulové kostky v řadách napříč mostem, spáry s pískem, vyhlazené a vyšlapané vršky
    float rowH = 0.112, row = floor(vTex.x / rowH), sx = vTex.y / 0.125 + sh11(row + 3.0) * 7.0 + 0.09 * sin(row * 1.7);
    vec2 c = vec2(floor(sx), row), f = vec2(fract(sx) * 0.125, fract(vTex.x / rowH) * rowH), e = min(f, vec2(0.125, rowH) - f);
    float seeS = 1.0 - smoothstep(0.012, 0.070, px), s = sh21(c + 11.0), t = sh21(c * 1.3 + 5.0), d = min(e.x, e.y) - 0.0035 * (sh21(floor(vTex * 90.0)) - 0.5);
    // Při rozšíření filtru zachováme plochu spáry, jinak před splynutím řad vznikne tmavý pruh.
    float w = min(0.05, 0.0125 + px * 0.7);
    float joint = (1.0 - smoothstep(0.004, w, d)) * (0.0165 / (0.004 + w)) * seeS, speck = sh21(floor(vTex * 420.0)), seeG = 1.0 - smoothstep(0.0015, 0.008, px);
    vec3 distant = vec3(0.735, 0.725, 0.71) + 0.64 * settTone(vTex / vec2(rowH, 0.125));
    col = tint * mix(distant, mix(vec3(0.62, 0.62, 0.65), vec3(1.22, 1.17, 1.1), s) * (t > 0.9 ? vec3(1.0, 0.9, 0.84) : vec3(1.0)), seeS) * (1.0 + 0.4 * (speck - 0.5) * seeG);
    col *= 0.8 + 0.4 * big + 0.24 * (mid - 0.5);
    col = mix(col, vec3(0.075, 0.066, 0.055), joint * 0.85);
    stoneAo *= 1.0 - 0.45 * joint;
    vec2 g = vec2(f.y - rowH * 0.5, f.x - 0.0625) / 0.06;
    bump = (g * g * g * 0.55 + (vec2(sh21(c + 2.0), sh21(c + 4.0)) - 0.5) * 0.16) * seeS + (det.xy * 2.0 - 1.0) * 0.25;
    stoneRough = mix(0.72 + 0.2 * (t - 0.5) * seeS, 0.95, joint);
  } else if (kind == ${17}) {
    // trávník na koruně hradby: trsy, vyšlapaná a suchá místa jako ugTurf na zemi (groundShader.ts); soot 1 = stéblo
    float clump = snoise3(vStoneP * 2.6), wide = snoise3(vStoneP * 0.7 + 9.0), dry = smoothstep(0.55, 0.85, snoise3(vStoneP * 0.16 + 21.0) * 0.65 + snoise3(vStoneP * 1.1 + 2.0) * 0.35);
    float blades = snoise3(vStoneP * vec3(34.0, 9.0, 34.0)) * 0.6 + snoise3(vStoneP * vec3(71.0, 20.0, 71.0) + 4.0) * 0.4, seeB = 1.0 - smoothstep(0.008, 0.06, px);
    col = tint * uTurf;
    col = mix(col, dot(col, vec3(0.3, 0.59, 0.11)) * vec3(1.55, 1.25, 0.55), dry * 0.45);
    col *= (0.72 + 0.28 * clump + 0.28 * wide) * (soot > 0.5 ? mix(0.55, 1.5, stoneAo) : 1.0 + (blades - 0.5) * 1.5 * seeB);
    if (soot > 0.5) stoneAo = 1.0;
    bump = vec2(0.0);
  } else if (kind == ${KIND.water}) {
    // stojatá voda: tmavé dno s řasami; v mrazu led s prasklinami, který zamrzá od okrajů po kusech
    ice = smoothstep(0.25, 0.75, uStoneIce + 0.4 * (mid - 0.5));
    float crack = 1.0 - smoothstep(0.004, 0.012 + px, abs(snoise3(vec3(vTex * 0.8, 5.0)) - 0.5) * 0.6);
    col = mix(tint * (0.7 + 0.6 * big), mix(vec3(0.17, 0.23, 0.26), vec3(0.42, 0.48, 0.52), mid) + 0.1 * crack, ice);
    stoneRough = mix(vSurf.z, 0.2 + 0.35 * mid, ice); stoneMetal = 0.0; stoneAo = 1.0; bump = vec2(0.0);
  }
  if (kind == ${10}) {
    // bosovaná omítka: vodorovné drážky po 0,48 m
    float y = (fract(vTex.y / 0.48) - 0.5) * 0.48, d = 0.24 - abs(y), cut = 1.0 - smoothstep(0.016, 0.03 + px, d), seeB = 1.0 - smoothstep(0.03, 0.15, px);
    col *= 1.0 - mix(0.03, 0.12 * cut * min(1.0, 0.03 / (0.02 + px)), seeB); bump.y -= sign(y) * cut * 0.55 * seeB; stoneAo *= 1.0 - 0.2 * cut * seeB;
  } else if (kind == ${11}) {
    // sgrafito: světlé kvádry vázané na polovinu, každý orámovaný škrábanou linkou; sousední linky dělají dvojici
    float row = floor(vTex.y / 0.56), sx = vTex.x / 1.3 + 0.5 * mod(row, 2.0);
    vec2 f = (fract(vec2(sx, vTex.y / 0.56)) - 0.5) * vec2(1.3, 0.56), e = vec2(0.65, 0.28) - abs(f);
    float d = min(e.x, e.y), w = 0.0125 + px * 0.5, seeS = 1.0 - smoothstep(0.05, 0.2, px);
    float line = 1.0 - smoothstep(w, w * 1.6, abs(d - 0.055));
    col *= (0.975 + 0.04 * sh21(vec2(floor(sx), row))) * mix(vec3(0.93), mix(vec3(1.0), vec3(0.56, 0.45, 0.32), line * min(1.0, 0.017 / w)), seeS);
  } else if (kind == ${12}) {
    // staré cihly s maltou a vysprávkami
    float row = floor(vTex.y / 0.083), sx = vTex.x / 0.3 + 0.5 * mod(row, 2.0) + 0.12 * sh11(row + 2.0);
    vec2 e = 0.5 - abs(fract(vec2(sx, vTex.y / 0.083)) - 0.5); e *= vec2(0.3, 0.083);
    float seeC = 1.0 - smoothstep(0.02, 0.08, px), joint = 1.0 - smoothstep(0.005, 0.011 + px, min(e.x, e.y)), h = sh21(vec2(floor(sx), row));
    vec3 clay = mix(vec3(0.72, 0.7, 0.72), vec3(1.22, 1.1, 1.02), h);
    col *= mix(vec3(1.0), mix(clay, vec3(1.25, 1.42, 1.5), joint * 0.75), seeC) * (0.78 + 0.45 * big);
    col = mix(col, vec3(dot(col, vec3(0.34))) * vec3(1.25, 1.12, 0.95), smoothstep(0.55, 0.68, mid) * 0.5);
    bump += (vec2(sh21(vec2(sx, row) + 9.0), h) - 0.5) * 0.1 * seeC;
  } else if (kind == ${13}) {
    // tabulové sklo: hladké, tmavé, v noci některá okna svítí
    col = tint * (0.8 + 0.4 * mid); bump = (vec2(big, mid) - 0.5) * 0.09; stoneRough = vSurf.z; stoneMetal = 0.0; stoneGlow = vKind.y;
  } else if (kind == ${14}) {
    // střecha katedrály: světlé kosočtverce 2 × 2,9 m s hvězdou uprostřed na tmavé krytině
    vec2 g = vec2(vTex.x / 2.0 + vTex.y / 2.9, vTex.x / 2.0 - vTex.y / 2.9), f = abs(fract(g) - 0.5);
    float w = px * 0.4, band = smoothstep(0.37 - w, 0.41 + w, max(f.x, f.y)), star = 1.0 - smoothstep(0.1 - w, 0.14 + w, max(f.x, f.y));
    float rows = 1.0 - 0.18 * (1.0 - smoothstep(0.02, 0.05 + px, abs(fract(vTex.y / 0.3) - 0.5) * 0.3)) * (1.0 - smoothstep(0.08, 0.3, px));
    col *= mix(vec3(0.62, 0.66, 0.64), vec3(1.5, 1.58, 1.42), max(band, star) * 0.8) * rows;
  }
  if (kind == ${19}) {
    // proud vody z chrliče: vTex.y = dráha od ústí (m), níž se trhá na kapky; pohyb asi 2,6 m/s
    float run = vTex.y - uJetTime * 2.6, drop = snoise3(vec3(vTex.x * 3.0, run * 9.0, 1.5)) * 0.65 + snoise3(vec3(vTex.x * 7.0, run * 23.0, 6.0)) * 0.35;
    if (drop < mix(0.12, 0.52, smoothstep(0.25, 3.2, vTex.y))) discard;
    col = tint * (0.75 + 0.5 * drop); bump = vec2(drop - 0.5) * 0.4; stoneRough = 0.12; stoneMetal = 0.0; stoneAo = 1.0;
  }
  if (kind == ${KIND.mosaic}) {
    // mozaika: kamínky po 2,5 cm v mírně zvlněných řadách, každý jinak světlý a nakloněný; ve zlatě tmavší zrna, která drží i z nádvoří
    float gold = step(0.1, vSurf.y), row = floor((vTex.y + 0.012 * sin(vTex.x * 3.1)) / 0.025), sx = vTex.x / 0.025 + sh11(row) * 4.0;
    vec2 c = vec2(floor(sx), row), e = 0.5 - abs(fract(vec2(sx, (vTex.y + 0.012 * sin(vTex.x * 3.1)) / 0.025)) - 0.5);
    float seeT = 1.0 - smoothstep(0.012, 0.05, px), t = sh21(c), joint = (1.0 - smoothstep(0.06, 0.12 + px * 16.0, min(e.x, e.y))) * seeT;
    float seeG = 1.0 - smoothstep(0.05, 0.2, px), grains = sh21(floor(vTex / 0.075) + 3.0);
    col = tint * (0.86 + 0.28 * mid) * mix(1.0, mix(0.7, 1.3, t), seeT);
    col = mix(col, col * vec3(0.46, 0.4, 0.34), gold * max(step(0.74, t) * seeT * 0.85, step(0.72, grains) * seeG * 0.5) + gold * 0.16 * (1.0 - seeG));
    col = mix(col, vec3(0.13, 0.115, 0.095), joint * 0.55);
    bump = (vec2(sh21(c + 2.0), sh21(c + 4.0)) - 0.5) * mix(0.16, 0.5, gold) * seeT;
    stoneRough = mix(vSurf.z + 0.18 * (t - 0.5), 0.9, joint);
  }
  if (kind == ${KIND.passage}) {
    // průjezd: klenutá chodba za otvorem se dopočítá podle pohledu (vTex od středu prahu, šířka ${PASSAGE.width} m, výška vrcholu soot × 8 m).
    // Zdi světlo od vjezdu ztrácejí po metrech, tma je teplá: opar před ní přidá modré světlo oblohy.
    vec3 n = normalize(vec3(up.x, 0.0, up.z)), v = normalize(vStoneP - cameraPosition), d = vec3(dot(v, cross(vec3(0.0, 1.0, 0.0), n)), v.y, max(-dot(v, n), 0.02));
    const float R = ${(PASSAGE.width / 2).toFixed(3)};
    float c = soot * 8.0 - R, far = ${PASSAGE.depth.toFixed(1)} / d.z, side = abs(d.x) > 1e-4 ? (sign(d.x) * R - vTex.x) / d.x : 1e4, low = d.y < -1e-4 ? -max(vTex.y, 0.0) / d.y : 1e4;
    float A = d.x * d.x + d.y * d.y, B = vTex.x * d.x + (vTex.y - c) * d.y, C = vTex.x * vTex.x + (vTex.y - c) * (vTex.y - c) - R * R;
    // nad patou klenby platí válec, pod ní svislá zeď
    float arch = A > 1e-6 ? (-B + sqrt(max(B * B - A * C, 0.0))) / A : 1e4, wall = vTex.y + d.y * side > c ? arch : side;
    float t = max(min(min(wall, low), far), 0.0), depth = t * d.z;
    float shine = 0.62 * exp(-depth / 1.8);
    vec3 inner = tint;
    if (low <= wall) {
      // podlaha navazuje na dlažbu nádvoří (za deště mokrou) a během dvou metrů ztmavne
      float sett = sh21(floor(vec2(vTex.x + d.x * t, depth) * 8.0)) - 0.5, enter = 1.0 - smoothstep(0.0, 2.0, depth);
      inner = vec3(0.30, 0.285, 0.26) * (1.0 + 0.35 * sett * (1.0 - smoothstep(8.0, 25.0, length(vViewPosition)))) * (1.0 - 0.38 * uStoneWet * enter);
      // stěna otvoru je svislá, takže ji slunce osvětlí méně než dlažbu: ve dne se rozdíl u prahu dorovná
      float lift = 1.1;
      ${nightOnly('lift *= 1.0 - uFloodNight;')}
      inner *= 1.0 + lift * enter;
      shine = mix(0.55 * shine, 1.0, enter * enter);
    }
    col = mix(vec3(0.085, 0.052, 0.018), inner, t >= far ? 0.0 : shine) * (0.9 + 0.2 * mid); bump = vec2(0.0);
    if (t >= far) {
      // na konci je vidět světlo z druhé strany: dole dlažba, nad obzorem protější zeď; v noci zůstane tma
      vec2 q = vec2(vTex.x + d.x * far, vTex.y + d.y * far); float r = R - 0.3, edge = q.y > c ? length(vec2(q.x, q.y - c)) : abs(q.x), open = 1.0 - smoothstep(r - 0.06, r + 0.06, edge);
      ${nightOnly('open *= 1.0 - uFloodNight;')}
      col = mix(col, mix(vec3(0.33, 0.31, 0.27), vec3(0.50, 0.46, 0.36), smoothstep(-0.03, 0.03, d.y)), 0.75 * open);
    }
  }
  if (kind == ${KIND.inscription}) col = mix(col, vec3(0.06, 0.035, 0.02), surfaceDetail.a);
  // husté pruty zábradlí by z dálky zrnily: rozplynou se dřív než ostatní výzdoba
  if (kind == ${15} && 1.0 - smoothstep(40.0, 75.0, length(vViewPosition)) <= sh21(gl_FragCoord.xy)) discard;
  // mokrý kámen tmavne a leskne se; pod římsami méně, uvnitř průjezdu neprší
  float wet = uStoneWet * mix(0.45, 1.0, smoothstep(-0.2, 0.5, up.y)) * (kind == ${3} || kind == ${4} || kind == ${13} || kind == ${19} || kind == ${KIND.passage} || kind == ${KIND.water} ? 0.0 : 1.0);
  col *= 1.0 - 0.38 * wet;
  stoneRough = mix(stoneRough, min(stoneRough, 0.34), wet * 0.75);
  // sníh leží na vodorovných plochách, na strmých střechách a hlavách soch řidší poprašek; pod římsami se neudrží
  float snow = 0.0;
  if (uSnowTop > 0.0) {
    float lie = up.y + (mid - 0.5) * 0.35 + (texture(uStoneDetail, vec3(vTex * 0.9, 1.0)).x - 0.5) * 0.25;
    snow = smoothstep(0.34, 0.62, lie);
    if (layer == 2 || layer == 3 || layer == 4) snow = max(snow, smoothstep(0.1, 0.42, lie) * 0.72);
    // sochy a tesané články: čepice na ramenou, hlavách a v záhybech, i když se povrch hned láme dolů
    if (kind == 0 && layer < 2) snow = max(snow, smoothstep(0.08, 0.4, up.y + (mid - 0.5) * 0.12) * 0.88);
    // navátý sníh ve spárách a na patkách zdiva
    if (kind == 1 || kind == 2) snow = max(snow, cavity * 0.4 * smoothstep(-0.1, 0.1, up.y));
    snow *= uSnowTop * (layer == 5 ? 0.2 : 1.0) * smoothstep(0.12, 0.55, vSurf.w) * (kind == ${3} || kind == ${13} ? 0.0 : kind == ${KIND.water} ? ice : 1.0);
    // sražené hrany bosáže jsou jen úzká spára pod dalším kvádrem, sníh se udrží až na vodorovném vršku
    if (kind == ${16}) snow *= smoothstep(0.85, 0.96, up.y);
    vec3 bare = col;
    col = mix(col, vec3(0.84, 0.865, 0.91) * (0.94 + 0.1 * mid), snow);
    // mostovka: uprostřed udusaný sníh, kterým prosvítají kostky, otisky bot ze stejné mapy jako na zemi (snowShader.ts)
    if ((kind == ${9} || kind == ${6}) && up.y > 0.9) {
      vec2 p = vStoneP.xz; const float w = 0.02;
      vec2 pr = ugPrint(p, printLod), px1 = ugPrint(p + vec2(w, 0.0), printLod), pz1 = ugPrint(p + vec2(0.0, w), printLod);
      float n = sfbm(vec3(p.x * 0.7, 3.0, p.y * 0.7)), m = sfbm(vec3(p.x * 2.6, 9.0, p.y * 2.6));
      float t = kind == ${9} ? 1.0 - smoothstep(0.6, 3.6, abs(vTex.y) + 3.0 * (n - 0.5)) : 0.0;
      t = clamp(t * (0.35 + 0.9 * m) + 0.55 * pr.x * (0.7 + 0.6 * n), 0.0, 1.0);
      vec3 lying = mix(vec3(0.66, 0.685, 0.73), vec3(0.42, 0.425, 0.435), 0.85 * t) * (0.84 + 0.32 * n);
      lying *= mix(vec3(1.0), vec3(0.50, 0.53, 0.60), pow(pr.x, 0.7)) * (1.0 + 0.06 * pr.y);
      snow *= 1.0 - 0.6 * smoothstep(0.55, 0.95, t * (0.6 + 0.8 * m));
      col = mix(bare, lying, snow);
      float deep = mix(0.045, 0.024, t);
      stoneDeck = snow; stoneFloor = smoothstep(0.0, 0.3, uSnowTop); // s první vločkou ani při tání se světlo nepřepne naráz
      stoneSlope = vec2(dot(px1 - pr, vec2(-1.0, 0.35)), dot(pz1 - pr, vec2(-1.0, 0.35))) * deep / w * 0.7;
    }
    stoneSnow = snow * smoothstep(0.6, 0.9, up.y);
    stoneRough = mix(stoneRough, 0.92, snow); stoneMetal *= 1.0 - snow; bump *= 1.0 - 0.85 * snow; stoneAo = mix(stoneAo, 1.0, stoneDeck > 0.0 ? snow : snow * 0.5); // spáry kostek pod sněhem nejsou
  }
  // jediný neplatný bod by záře a zmenšené kopie obrazu rozlily do černé skvrny
  diffuseColor.rgb = clamp(col, 0.0, 4.0);
  // normála z posunu v metrech povrchu
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec2 t0 = dFdx(vTex), t1 = dFdy(vTex);
  vec3 n = vNormal / max(length(vNormal), 1e-4), a1 = cross(q1, n), a0 = cross(n, q0);
  vec3 T = a1 * t0.x + a0 * t1.x, B = a1 * t0.y + a0 * t1.y;
  float det2 = max(dot(T, T), dot(B, B));
  stoneN = !(det2 > 1e-20) ? n : normalize(n + (T * bump.x + B * bump.y) * inversesqrt(det2) * mix(0.35, 1.0, fade));
  if (stoneDeck > 0.0) stoneN = normalize(mix(stoneN, (viewMatrix * vec4(normalize(vec3(-stoneSlope.x, 1.0, -stoneSlope.y)), 0.0)).xyz, stoneDeck));
  if (kind == ${KIND.water}) {
    // drobné vlnky v závětří dvora: šest délek od 1,7 m do 16 cm se skutečnou rychlostí šíření; vlny menší než bod obrazu jen zdrsní odraz
    float calm = (1.0 - ice) * (1.0 - snow), amp = (0.005 + 0.002 * min(length(uWindVec), 9.0)) * calm * (0.5 + snoise3(vec3(vTex * 0.3, uWindTime * 0.15))), len = 1.7, lost = 0.0;
    vec2 g = vec2(0.0);
    for (int i = 0; i < 6; i++) {
      float a = 2.4 * float(i) + 0.7, k = 6.2832 / len, seen = 1.0 - smoothstep(0.2, 0.5, px / len);
      vec2 way = vec2(cos(a), sin(a));
      g += way * cos(k * dot(way, vTex) - sqrt(9.81 * k + 7.4e-5 * k * k * k) * uWindTime + a * 5.0) * seen;
      lost += 1.0 - seen; len *= 0.62;
    }
    stoneRough += amp * lost * 1.5;
    // osy dvora ve světě
    vec2 ax = vec2(cos(vKind.w), sin(vKind.w)), az = vec2(-ax.y, ax.x);
    g = (ax * g.x + az * g.y) * amp;
    vec3 wn = normalize(vec3(-g.x, 1.0, -g.y)), eye = normalize(vStoneP - cameraPosition), r = reflect(eye, wn);
    stoneN = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
    // odražený paprsek narazí do zdi dvora, nebo přes okap vyletí k obloze (tu dodá mapa odlesků)
    mirrorYard = vec2(vKind.y * 64.0, vSurf.y * 32.0);
    vec2 to = vec2(dot(r.xz, ax), dot(r.xz, az)), reach = (mirrorYard.x - sign(to) * vTex) / max(abs(to), vec2(1e-4));
    bool side = reach.x < reach.y;
    float go = side ? reach.x : reach.y, along = side ? vTex.y + to.y * go : vTex.x + to.x * go;
    mirrorY = go * max(r.y, 0.0);
    mirrorN = side ? -sign(to.x) * ax : -sign(to.y) * az;
    // osm os oken: dole arkády ambitu, nahoře menší okna
    float bay = mirrorYard.x * 0.25, f = abs(fract((along + mirrorYard.x) / bay) - 0.5) * bay, soft = 0.05 + px;
    float low = (1.0 - smoothstep(1.05 - soft, 1.05 + soft, f)) * smoothstep(0.4 - soft, 0.4 + soft, mirrorY) * (1.0 - smoothstep(3.9 - soft, 3.9 + soft, mirrorY + f * f * 0.5));
    float high = (1.0 - smoothstep(0.6 - soft, 0.6 + soft, f)) * smoothstep(5.8 - soft, 5.8 + soft, mirrorY) * (1.0 - smoothstep(7.7 - soft, 7.7 + soft, mirrorY));
    mirrorWall = mix(vec3(0.74, 0.71, 0.65), vec3(0.05), 0.88 * max(low, high));
    stoneMirror = 1.0 - smoothstep(mirrorYard.y - 0.1 - soft, mirrorYard.y + 0.1 + soft, mirrorY);
    mirrorF = (0.02 + 0.98 * pow(1.0 - clamp(-dot(eye, wn), 0.0, 1.0), 5.0)) * (1.0 - 0.6 * ice) * (1.0 - snow);
  }
}`;

/** sklo památek zrcadlí oblohu a ulici stejně jako domy (facadeShader.ts); odraz z mapy v materiálu je kvůli tomu vypnutý */
const PANE_MIRROR = /* glsl */ `#ifdef USE_ENVMAP
if (stonePane > 0.5) {
  vec3 rd = reflect(-geometryViewDir, normal), up = viewMatrix[1].xyz;
  float ry = dot(rd, up), az = dot(rd, cross(up, normalize(vNormal))) * 5.0 + dot(vStoneP.xz, vec2(0.05)), night = 0.0;
  ${nightOnly('night = uFloodNight;')}
  vec3 sky = getIBLRadiance(geometryViewDir, normalize(normal + up * 0.14), max(0.05, uPaneRough));
  vec3 street = getIBLRadiance(geometryViewDir, normalize(normal - up * 0.10), 0.45) * (0.75 + 0.25 * sin(az * 7.0));
  float roofs = 0.27 + 0.13 * sin(az * 2.1) * sin(az * 0.9 + 1.3);
  outgoingLight = mix(outgoingLight, mix(street, sky, smoothstep(roofs - 0.04, roofs + 0.04, ry)), glassMirror(night, 1.0 - saturate(abs(dot(normal, geometryViewDir)))) * stoneAo * (stoneStain > 0.0 ? stoneStain : 1.0));
  // zašlé sklo vitráží vrací oblohu našedlou; v noci zůstává barva světla zevnitř
  if (stoneStain > 0.0) outgoingLight = mix(outgoingLight, mix(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.08, 1.0, 0.9), outgoingLight, 0.12), 1.0 - night);
}
#endif
`;

/** `door` = maska prolnutí jako u LOD památek (0 = plné krytí, N = vynechá prvních N ze 16 bodů), `lit` = světlo za okny */
export interface StoneMaterial { material: THREE.MeshStandardMaterial; door: { value: number }; lit: { value: number } }

/**
 * `flood` = podíl nočního nasvícení reflektory (sochy na mostě jsou siluety, svítí na ně jen lucerny)
 * `farFlood` = reflektory z dálky (Hrad): jas s výškou ubývá pomalu (1,1 u paty, nahoře polovina hodnoty) a svislé stěny mají z lamp stálý malý díl;
 * 'street' = památka bez reflektorů, lampy ji osvětlí jen u země jako ostatní domy; 'gable' = navíc slabší reflektor na východní štít
 * `statueLamp` = sochy Karlova mostu: totéž světlo luceren jako u běžné dávky (floodlight.ts), ne obecné světlo předmětů
 * `lampMap` = pro těleso mostu zachová shader kamene a vymění jen dva zdroje světla
 */
export function stoneMaterial(tex: StoneTextures, base = 0, floodShare = 1, farFlood: boolean | number | 'street' | 'gable' = 0, statueLamp = false, lampMap?: 'bridge'): StoneMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  const door = { value: 0 }, flood = { value: base }, share = { value: floodShare }, far = { value: farFlood === 'street' ? -1 : farFlood === 'gable' ? -2 : Number(farFlood) }, lit = { value: LIT_LOW };
  withNightVariant(m);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floodUniforms, stoneUniforms, printUniforms, {
      uSettTone: { value: settToneTexture() },
      uStoneColor: { value: tex.color }, uStoneDetail: { value: tex.detail }, uStoneMean: { value: tex.means }, uStoneTile: { value: SURFACES.map((s) => s[2]) },
      uDoor: door, uFloodBase: flood, uFloodShare: share, uFloodFar: far, uLit: lit, uSnowTop: surfaceUniforms.uSnowTop, uLate: lateUniform, uDusk: duskUniform, uTurf: surfaceUniforms.uTurf, uPaneRough,
      uWindTime: surfaceUniforms.uWindTime, uWindVec: surfaceUniforms.uWindVec,
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>${VERTEX}${nightOnly(SKYLINE_VERTEX)}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  vSurf = aSurf; vKind = vec4(aKind.xyz, atan(modelMatrix[0].z, modelMatrix[0].x)); vTex = aTex; vStoneP = (modelMatrix * vec4(transformed, 1.0)).xyz; vStoneN = mat3(modelMatrix) * objectNormal;${nightOnly('vLampL *= 1.0 - aKind.z; vNoFlood = aKind.w; vSkyline = skylineGain(vStoneP.xz, length(mvPosition.xyz)); vSkyline *= cathedralNaveShade(vStoneP, normalize(vStoneN).y, length(mvPosition.xyz));')}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>${FRAGMENT}${nightOnly(`varying float vSkyline; varying vec3 vFloodTint; uniform float uFloodNight; uniform vec2 uFloodUltra; uniform float uFloodBase; uniform float uFloodShare; uniform float uFloodFar; uniform vec3 uFloodHackColor; uniform vec4 uFloodHackA; uniform vec2 uFloodHackB; uniform float uFloodHackOn; uniform float uLate; uniform float uDusk; uniform float uLit;${UPLIGHT_GLSL}${GABLE_GLSL}${LAMP_FALL_GLSL}${FAR_FLOOD_GLSL}${CASTLE_OFF_GLSL}${WARM_PLASTER_GLSL}${NIGHT_PAINT_GLSL}
${lampFragmentGlsl()}${statueLamp ? '\n' + STATUE_LAMP_GLSL : ''}`)}`)
      .replace('void main() {', `void main() {\nfloat vLodDoor = uDoor;\n${SCREEN_DOOR}`)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(stoneRough, 0.05, 1.0);
{ int k = int(floor(vKind.x * 255.0 + 0.5)); if ((k == ${3} || k == ${13}) && abs(vStoneN.y) < 0.5 && stoneGlow >= 0.0) { stonePane = 1.0; roughnessFactor = max(roughnessFactor, uPaneRough); } }
${nightOnly(`diffuseColor.rgb = glassNight(diffuseColor.rgb, stonePane * uFloodNight * (1.0 - clamp(stoneGlow * max(uLit - ${LIT_LOW.toFixed(2)}, 0.0) * 8.0, 0.0, 1.0)));`)}`)
      .replace('#include <opaque_fragment>', `${PANE_MIRROR}#include <opaque_fragment>`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = stoneMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = stoneN * faceDirection;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${nightOnly(`{
  // reflektory stojí na zemi kolem památky a svítí šikmo vzhůru: spodky říms a výstupky jsou jasné, vršky tmavé
  vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  float rise = vStoneP.y - uFloodBase;
  // kouty, ostění a výklenky zůstávají ve stínu
  // 0.7: noční expozice Ultra jas zvedá, průčelí má zůstat pod prahem záře
  float e = 0.7 * uplight(wn, rise) * stoneAo * mix(0.55, 1.0, stoneAo) * smoothstep(-0.6, 0.8, rise) * uplightCap(diffuseColor.rgb);
  // Hrad svítí reflektory z dálky, stejně jako jeho hmoty za pláštěm (floodlight.ts); uplight() ve výšce 1e4 dá 0,86 × směry
  if (uFloodFar > 0.5) e = uplight(wn, 1e4) / 0.86 * (0.5 * uFloodFar + (1.1 - 0.5 * uFloodFar) * exp(-max(0.0, rise) / 26.0)) * stoneAo * smoothstep(-0.5, 3.0, max(0.0, rise));
  if (uFloodFar < -1.5) e = 0.7 * gableLight(wn, rise) * stoneAo * uplightCap(diffuseColor.rgb);
  e *= vSkyline * floodFar(length(vViewPosition), uFloodUltra.x);
  // natřený kov se příznakem shade (plot před průčelím) nechytá ani reflektory
  if (int(floor(vKind.x * 255.0 + 0.5)) == ${KIND.paint} && vKind.z > 0.0) {
    e *= 1.0 - vKind.z;
    // sytá modř mříže Maiselovy synagogy v šeru zešedne, bronz hyder na Čechově mostě si barvu drží
    if (abs(vKind.z - ${FENCE_SHADE.toFixed(2)}) < 0.004) diffuseColor.rgb = nightPaint(diffuseColor.rgb, uFloodNight);
  }
  // po půlnoci zhasne jen areál Hradu (ultraFlood), farFlood mají i jiné památky
  e *= (1.0 - vNoFlood) * castleOn(vStoneP.xz, uFloodUltra.y);
  vec2 hd = vStoneP.xz - uFloodHackA.xy;
  vec2 ho = max(abs(vec2(hd.x * uFloodHackA.z + hd.y * uFloodHackA.w, -hd.x * uFloodHackA.w + hd.y * uFloodHackA.z)) - uFloodHackB, 0.0);
  float hack = uFloodHackB.x > 0.0 ? uFloodHackOn * (1.0 - min(1.0, length(ho) / 3.0)) : 0.0;
  vec3 lamp = mix(vFloodTint, uFloodHackColor, hack);
  totalEmissiveRadiance += diffuseColor.rgb * lamp * warmPlaster(diffuseColor.rgb) * (e * uFloodShare * uFloodNight * mix(1.0, 0.55, metalnessFactor));
  // Široké svítící podhledy mohou ztlumit vlastní záři pomocí shade.
  totalEmissiveRadiance += (stoneGlow < 0.0 ? vec3(1.0, 0.8, 0.5) * (-1.6 * stoneGlow * (1.0 - vKind.z)) : vec3(1.0, 0.62, 0.28) * (stoneGlow * uLit)) * uFloodNight;
  // Vodorovný sníh: světlo lamp po bodech místo po vrcholech. Teplý je jen kruh pod svítidlem, dál slábne a chladne.
  // Obnažené kostky mezi sněhem dostanou totéž světlo, jinak by svítily víc než sníh vedle nich.
  float even = max(stoneSnow, stoneFloor) * uLate;
  if (even > 0.0 && uLampK.x + uLampK.y > 0.001) {
    vec3 lit = lampAt(vStoneP.xz);
    float l = dot(lit, vec3(0.2126, 0.7152, 0.0722)), pool = smoothstep(0.4, 0.85, l);
    lit = mix(l * vec3(0.9 - 0.18 * uDusk, 0.97 - 0.02 * uDusk, 1.12), lit, (0.12 + 0.73 * pool) * (1.0 - 0.92 * uDusk * (1.0 - smoothstep(0.9, 1.7, l)))) * mix(0.42, 1.0, pool);
    if (stoneDeck > 0.0) { // stěny otisků přivrácené k lampě jsou světlejší, odvrácené tmavší (jako na zemi, groundShader.ts)
      const vec3 Y = vec3(0.3, 0.59, 0.11); float l0 = dot(lampAt(vStoneP.xz), Y);
      vec2 g = vec2(dot(lampAt(vStoneP.xz + vec2(1.6, 0.0)), Y) - l0, dot(lampAt(vStoneP.xz + vec2(0.0, 1.6)), Y) - l0) / max(l0, 0.004);
      g *= min(1.0, 1.1 / max(length(g), 1e-4)) * 1.6;
      lit *= ugSnowTame(l0) * clamp(1.0 - dot(stoneSlope, g) * 0.8 * stoneDeck, 0.35, 1.9);
    }
    totalEmissiveRadiance += diffuseColor.rgb * (lit * (1.0 - vKind.z) - vLampL) * (even * stoneLamp);
  }
}`)}`)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= stoneAo;
 reflectedLight.indirectSpecular *= stoneAo * (1.0 - stonePane);
 if (stoneMirror > 0.0) {
   // zeď vidí asi půl oblohy; Slunce na ni svítí jen nad stínem protějšího křídla
   vec3 e = irradiance * 0.5;
   #if NUM_DIR_LIGHTS > 0
     vec3 l = (vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz;
     float face = dot(l.xz, mirrorN);
     if (face > 0.0) e += directionalLights[0].color * face * smoothstep(-0.3, 0.3, mirrorY + 2.0 * mirrorYard.x / max(face, 0.02) * l.y - mirrorYard.y);
   #endif
   ${nightOnly(`e += PI * 0.35 * vec3(${FLOOD_COLOR.r.toFixed(3)}, ${FLOOD_COLOR.g.toFixed(3)}, ${FLOOD_COLOR.b.toFixed(3)}) * uFloodNight * uFloodShare;`)}
   reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, mirrorWall * e * RECIPROCAL_PI * mirrorF, stoneMirror);
 }`);
  };
  m.customProgramCacheKey = () => statueLamp ? 'ultra-landmark-statue' : 'ultra-landmark';
  applyLampLight(m, statueLamp ? 'statue' : 'object');
  // lampy osvětlí patu stavby, ne štít v patnácti metrech; sochy na mostě stojí mezi lucernami a útlum nemají
  // Hrad stojí na svahu a výšku nad dlažbou nezná: jeho svislé stěny mají z lamp stálý díl, jinak nad každou svítí pruh až k římse
  const lamps = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    lamps.call(m, sh, r);
    if (lampMap === 'bridge') {
      sh.uniforms.uLampNear = bridgeLampUniforms.uLampNear;
      sh.uniforms.uLampFar = bridgeLampUniforms.uLampFar;
    }
    sh.fragmentShader = sh.fragmentShader.replace('totalEmissiveRadiance += diffuseColor.rgb * vLampL;', statueLamp
      ? `float stoneLamp = 1.0;
  if (uLampK.x + uLampK.y > 0.001) totalEmissiveRadiance += statueLampGlow(diffuseColor.rgb, vStoneN, vStoneP.xz) * uFloodNight;`
      : `float stoneLamp = vNoFlood > 0.5 ? 1.0 : uFloodFar > 0.5 ? mix(0.3, 1.0, smoothstep(0.3, 0.8, vStoneN.y)) : uFloodShare < 0.99 && uFloodFar > -0.5 ? 1.0 : lampFall(vStoneP.y - uFloodBase, diffuseColor.rgb, vStoneN.y) * mix(0.5, 1.0, stoneAo);
  totalEmissiveRadiance += diffuseColor.rgb * vLampL * warmPlaster(diffuseColor.rgb) * stoneLamp;`);
  };
  return { material: m, door, lit };
}
