// Obraz úrovně Ultra: HDR cíl s MSAA → zastínění koutů (GTAO) → zrcadlení v kalužích → záře (bloom) → tone mapping na plátno.
// Popis průchodů a pravidla pro nové shadery: docs/ULTRA.md. Modul se stahuje jen v Ultra (SceneView.ts).
//
// three.js r188 má GTAO jen pro WebGPU (examples/jsm/tsl/display/GTAONode.js), proto je tady vlastní. Normály i
// polohy počítá z hloubky, takže scénu nekreslí podruhé a nezávisí na materiálech, BatchedMesh ani na náhradě
// WEBGL_multi_draw.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { UltraPart } from '../settings/graphicsParts';
import { WET_FRESNEL } from './wetFresnel';
import { EYE_POWER, EYE_RANGE, EYE_SPEED, type AirLook } from './ultraAir';
import { colorToScene, uHdrScene, uParticleCover } from './displaySpace';

const SAMPLES = 4;
const BLOOM_MIPS = 5;

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** poloha v prostoru kamery z hloubky; počítá i s posunutým výřezem (dlaždice fotostudia) */
const VIEW_POSITION = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uProjection;
float viewZ(float depth) { return -uProjection[3][2] / (depth * 2.0 - 1.0 + uProjection[2][2]); }
vec3 viewAt(vec2 uv, float z) {
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(-z * (ndc + vec2(uProjection[2][0], uProjection[2][1])) / vec2(uProjection[0][0], uProjection[1][1]), z);
}
vec3 viewPos(vec2 uv) { return viewAt(uv, viewZ(texture2D(tDepth, uv).r)); }`;

/** GTAO (Jimenez a kol. 2016, tvar integrálu podle XeGTAO): výstup r = viditelnost, g = vzdálenost pro rozostření, b = krátký kontaktní stín */
const AO_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec2 uTexel;
${VIEW_POSITION}
#define SLICES 2
#define STEPS 6
#define FAR_FADE 450.0
/** dosah kontaktního stínu (m) */
#define CONTACT 0.7

// Hloubka platí pro střed pixelu. Poloha spočtená jinde by na šikmé ploše vyšla nad ní nebo pod ní a plocha by
// zastiňovala sama sebe (pruhy na zemi a na fasádách v průhledu ulicí).
vec2 snap(vec2 uv) { return (floor(uv / uTexel) + 0.5) * uTexel; }

vec3 normalAt(vec2 uv, vec3 p) {
  vec3 l = p - viewPos(uv - vec2(uTexel.x, 0.0)), r = viewPos(uv + vec2(uTexel.x, 0.0)) - p;
  vec3 d = p - viewPos(uv - vec2(0.0, uTexel.y)), u = viewPos(uv + vec2(0.0, uTexel.y)) - p;
  vec3 dx = abs(l.z) < abs(r.z) ? l : r, dy = abs(d.z) < abs(u.z) ? d : u;
  return normalize(cross(dx, dy));
}

/**
 * Zakrytí oblohy v jednom řezu jako 32 stejně vážených dílků (bitová maska). Tyč nebo zábradlí zakryje jen svou šířku
 * a předpokládanou tloušťku, obloha za ní zůstane vidět; souvislá plocha (zeď, skříň) zakryje vše až k povrchu.
 */
uint span(float a, float b, float dither) {
  uint i = uint(clamp(a * 32.0 + dither, 0.0, 32.0)), j = uint(clamp(b * 32.0 + dither, 0.0, 32.0));
  return (j > 31u ? 0xffffffffu : (1u << j) - 1u) & ~(i > 31u ? 0xffffffffu : (1u << i) - 1u);
}
float covered(uint m) {
  m -= (m >> 1) & 0x55555555u;
  m = (m & 0x33333333u) + ((m >> 2) & 0x33333333u);
  return float((((m + (m >> 4)) & 0x0f0f0f0fu) * 0x01010101u) >> 24) / 32.0;
}
// Body okolí jsou v souřadnicích řezu: x = podél povrchu od pixelu, y = výška nad povrchem.
/** směr k bodu: 1 = u povrchu, 0 = kolmo vzhůru, −1 = u povrchu na opačné straně */
float aside(vec2 a, float inv) { return a.y > 0.0 ? a.x * inv : sign(a.x); }
float ramp(float a, float slope, float x) { return clamp((x - a) * slope, 0.0, 1.0); }
/** 1 = vzorek navazuje na předchozí (stejný předmět), 0 = mezi nimi je skok do hloubky */
float joined(vec2 move, float gap) { return clamp(1.33 - 0.33 * dot(move, move) * gap, 0.0, 1.0); }
/** díl oblohy zakrytý vzorkem: x = bližší kolmici, y = bližší povrchu; thick = předpokládaná tloušťka směrem od kamery (posun směru spočítaný derivací) */
vec2 cover(vec2 a, vec2 thick, float inv, float near, float join, float rise) {
  // obrubník, spára nebo římsa o pár centimetrech zastíní jen málo oblohy, i když na ně pixel přímo navazuje
  float k = near * ramp(0.1, 4.4, rise), front = aside(a, inv);
  float back = max(front, max(min(front + (thick.y * a.x - thick.x * a.y) * max(a.y, 0.0) * inv * inv * inv, 1.0), mix(front, 1.0, join)));
  return vec2(mix(back, front, k), back);
}

float contact(float rise, float l) { return ramp(0.19, 9.0, rise) * clamp(2.0 - 1.6 / CONTACT * l, 0.0, 1.0); }

void main() {
  vec2 uv = snap(vUv);
  float depth = texture2D(tDepth, uv).r;
  vec3 p = viewAt(uv, viewZ(depth));
  if (depth >= 1.0 || -p.z > FAR_FADE) { gl_FragColor = vec4(1.0, min(-p.z, 60000.0), 0.0, 1.0); return; }
  vec3 n = normalAt(uv, p), v = normalize(-p);
  // zblízka kontaktní stín v desítkách centimetrů, v ulici kouty domů a prostor pod římsami
  float radius = clamp(1.0 + -p.z * 0.08, 1.0, 9.0);
  float reach = radius * uProjection[1][1] * 0.5 / -p.z;
  reach = min(reach, 0.25);
  vec2 aspect = vec2(uProjection[0][0] / uProjection[1][1], 1.0);
  // prokládaný šum 4 × 4, který následné rozostření přesně zprůměruje
  vec2 cell = mod(gl_FragCoord.xy, 4.0);
  float noise = fract((cell.x * 4.0 + cell.y * 9.0 + floor(cell.x * 0.5) * 3.0) / 16.0);
  float jitter = fract((cell.x * 7.0 + cell.y * 3.0) / 16.0 + 0.03125);
  float pixel = -p.z * 3.2 / uProjection[1][1], fall = 1.6 / radius;
  float visibility = 0.0, weight = 0.0, touch = 0.0, near = 1e-4;
  for (int s = 0; s < SLICES; s++) {
    float phi = (float(s) + noise) * 3.14159265 / float(SLICES);
    vec3 dir = vec3(cos(phi), sin(phi), 0.0);
    vec3 ortho = dir - v * dot(dir, v);
    vec3 axis = normalize(cross(ortho, v));
    vec3 pn = n - axis * dot(n, axis);
    float len = max(length(pn), 1e-4);
    pn /= len;
    vec3 along = cross(pn, axis);
    vec2 thick = vec2(dot(v, along), dot(v, pn)) * (0.06 * radius), other = vec2(-thick.x, thick.y), lastA = vec2(0.0), lastB = vec2(0.0);
    float lastOff = 0.0;
    uint shut = 0u;
    for (int j = 0; j < STEPS; j++) {
      float t = (float(j) + jitter) / float(STEPS);
      float far = max(t * t * reach, uTexel.y * 1.5);
      vec2 off = dir.xy * aspect * far;
      vec3 pa = viewPos(snap(uv + off)) - p, pb = viewPos(snap(uv - off)) - p;
      vec2 a = vec2(dot(pa, along), dot(pa, pn)), b = vec2(-dot(pb, along), dot(pb, pn));
      float gap = 0.06 * radius + max(far - lastOff, uTexel.y) * pixel, da = dot(a, a), db = dot(b, b), ia = inversesqrt(da), ib = inversesqrt(db), la = da * ia, lb = db * ib, ra = a.y * len, rb = b.y * len;
      gap = 1.0 / (gap * gap);
      float ja = joined(a - lastA, gap), jb = joined(b - lastB, gap);
      vec2 ca = 0.5 * cover(a, thick, ia, clamp(1.6 - la * fall, 0.0, 1.0), ja, ra), cb = 0.5 * cover(b, other, ib, clamp(1.6 - lb * fall, 0.0, 1.0), jb, rb);
      shut |= span(0.5 + ca.x, 0.5 + ca.y, jitter) | span(0.5 - cb.y, 0.5 - cb.x, jitter);
      lastA = a; lastB = b; lastOff = far;
      // podíl blízkého okolí, ve kterém něco stojí: nádoba nebo bota ano, obrubník je nízký a zábradlí řídké
      float w = max(0.0, 1.0 - t * t * radius / CONTACT);
      near += 2.0 * w;
      touch += w * (contact(ra, la) * ja + contact(rb, lb) * jb);
    }
    visibility += len * (1.0 - covered(shut));
    weight += len;
  }
  visibility /= weight;
  gl_FragColor = vec4(visibility, -p.z, touch / near, 1.0);
}`;

/** rozostření šumu 4 × 4 v jednom směru, které nepřechází přes hrany (podle vzdálenosti) */
const BLUR_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tAo;
uniform vec2 uStep;
uniform float uSkip;
void main() {
  // Sdílené cíle mají lineární filtr pro záři. Zastínění čte vždy jediný bod.
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(tAo, 0) - 1;
  vec3 c = texelFetch(tAo, at, 0).rgb;
  // obloha a dálka za dosahem zastínění (APPLY_FRAGMENT ho ruší od 420 m): na obraze se neprojeví, dalších šest čtení odpadá. Ukázka samotného zastínění
  // (showAo) útlum nemá, tam se rozostřuje všechno.
  if (c.g > uSkip) { gl_FragColor = vec4(c, 1.0); return; }
  vec2 sum = c.rb * 0.28;
  float w = 0.28;
  for (int i = 1; i <= 3; i++) {
    float g = i == 1 ? 0.24 : i == 2 ? 0.15 : 0.07;
    for (int k = -1; k <= 1; k += 2) {
      ivec2 tap = clamp(at + ivec2(uStep) * (i * k), ivec2(0), last);
      vec3 s = texelFetch(tAo, tap, 0).rgb;
      float q = g * exp(-abs(s.g - c.g) / (0.03 + 0.025 * c.g));
      sum += s.rb * q; w += q;
    }
  }
  gl_FragColor = vec4(sum.x / w, c.g, sum.y / w, 1.0);
}`;

/** přenese zastínění na scénu; výstup je HDR bez MSAA */
const APPLY_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tAo;
uniform float uStrength;
uniform float uShowAo;
uniform float uAmbient;
uniform float uCover;
${VIEW_POSITION}
void main() {
  vec3 c = min(max(texture2D(tScene, vUv).rgb, 0.0), 60.0);
  float depth = texture2D(tDepth, vUv).r;
  if (depth < 1.0) {
    float z = -viewZ(depth);
    // Dosah zastínění je aspoň 1 m. Řidiči by volant před očima zčernil celou palubní desku, proto těsně u kamery slábne.
    float close = mix(0.3, 1.0, smoothstep(0.6, 1.3, z));
    // před zdí je kouř: kout za ním stín nevrhá; záporná alfa patří zrcadlení mokré země, ne krytí
    float seen = texture2D(tScene, vUv).a;
    float bare = seen < 0.0 ? 1.0 : mix(1.0, min(seen, 1.0), uCover);
    vec4 shade = (uStrength > 0.0 || uShowAo > 0.5) ? texelFetch(tAo, ivec2(gl_FragCoord.xy), 0) : vec4(1.0, 0.0, 0.0, 1.0);
    float ao = pow(shade.r, 2.4);
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // Zastínění ubírá světlo oblohy. Co je jasnější, než kolik obloha dá běžnému povrchu, svítí Slunce, lampa nebo
    // vlastní zdroj, a tomu blízký kout nevadí. V dálce kouty překrývá mlha.
    float direct = uAmbient > 0.0 ? 1.0 - min(1.0, uAmbient / max(lum, 1e-4)) : 0.75 * smoothstep(0.45, 1.6, lum);
    float k = uStrength * (1.0 - smoothstep(120.0, 420.0, z)) * (1.0 - 0.7 * direct) * close * bare;
    // světlé povrchy si v koutech část světla odrazí navzájem
    vec3 bounce = vec3(ao) + (1.0 - ao) * ao * 0.7 * clamp(c / (c + 0.35), 0.0, 1.0);
    c *= mix(vec3(1.0), bounce, k);
    // těsně u paty předmětu chybí i část přímého světla (Slunce a lampy nejsou body), jinak by se vznášel
    // řídké zábradlí dává jen slabou hodnotu, ta se zahodí, aby pod ním nebyly šmouhy
    float touch = 0.7 * smoothstep(0.025, 0.15, shade.b) * (1.0 - 0.35 * direct) * (1.0 - smoothstep(35.0, 80.0, z)) * uStrength * close * bare;
    c *= 1.0 - touch;
    if (uShowAo > 0.5) c = vec3(ao * (1.0 - touch));
  }
  // alfa nese podíl zrcadlení (MIRROR_FRAGMENT)
  gl_FragColor = vec4(c, clamp(-texture2D(tScene, vUv).a / 16.0, 0.0, 1.0));
}`;

/**
 * Domy a stromy v horní části obrazu v šesti sloupcích: barva a podíl, v jakém zakrývají oblohu (barva jím je vynásobená). Každý sloupec
 * je průměr 8 × 8 míst a počítá se jen třikrát na snímek ve vrcholech. Kdyby si ho bral každý pixel z několika bodů, okna by na mokré zemi
 * udělala svislé pruhy a kmen nebo římsa by při chůzi celý kraj obrazu rozblikaly.
 */
const MIRROR_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec4 vWall[6];
uniform sampler2D tScene;
uniform mat4 uWorld;
uniform float uTrace;
${VIEW_POSITION}
float heightAt(vec2 uv) { return (uWorld * vec4(viewPos(uv), 1.0)).y; }
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
  // zem u spodního okraje obrazu
  float ground = min(heightAt(vec2(0.2, 0.04)), min(heightAt(vec2(0.5, 0.04)), heightAt(vec2(0.8, 0.04))));
  for (int c = 0; c < 6; c++) {
    vec4 sum = vec4(0.0);
    if (uTrace > 0.5) for (int i = 0; i < 64; i++) {
      vec2 at = vec2((float(c) + (float(i % 8) + 0.5) / 8.0) / 6.0, mix(0.64, 0.98, (float(i / 8) + 0.5) / 8.0));
      float depth = textureLod(tDepth, at, 0.0).r;
      if (depth >= 1.0) continue;
      vec3 p = viewAt(at, viewZ(depth));
      vec4 color = textureLod(tScene, at, 3.0);
      // jediný neplatný bod scény by zkazil celý sloupec
      float lum = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
      if (!(lum >= 0.0 && lum < 1e4)) continue;
      // chodec a sloupek těsně u kamery ulici nezakrývají; mokrá zem (alfa) a svah pod nohama nejsou zeď
      float w = smoothstep(2.0, 5.0, -p.z) * smoothstep(0.3, 1.0, (uWorld * vec4(p, 1.0)).y - ground) * (1.0 - smoothstep(0.0, 0.03, color.a));
      sum += vec4(min(color.rgb, 1.0), 1.0) * w;
    }
    vWall[c] = sum / 64.0;
  }
}`;

/**
 * Zrcadlení v obraze pro vodorovné mokré plochy. Materiál zapíše alfu −16 × podíl odrazu a barvu bez něj. Běžné
 * povrchy, okraje listí (alphaToCoverage) i záře přičítaná k obrazu mají alfu kladnou, ty tedy nezrcadlí a průhledné
 * plochy před kaluží (déšť) odraz jen zeslabí. Paprsek jde po hloubce; co v obraze není, doplní mapa oblohy.
 */
const MIRROR_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec4 vWall[6];
uniform sampler2D tScene;
uniform samplerCube tSky;
uniform float uSkyLod;
uniform mat4 uView;
uniform mat4 uWorld;
uniform float uTime;
uniform float uRain;
uniform float uHasSky;
uniform float uTrace;
${VIEW_POSITION}
#define STEPS 48
#define TAPS 10
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wave(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y) - 0.5;
}
float heightAt(vec2 uv, float z) { return (uWorld * vec4(viewAt(uv, z), 1.0)).y; }
// spodek nízko nad zemí: podvozek auta ano, sedák lavičky a kabát ne
float lowBottom(float height) { return 1.0 - smoothstep(0.36, 0.43, height); }
// kroužky od kapek: v každém poli jedna kapka, kroužek se rozběhne a zanikne, pak dopadne jinam
vec2 drops(vec2 p, float seed) {
  vec2 cell = floor(p);
  float clock = uTime * 1.3 + 7.0 * hash(cell + seed), turn = floor(clock), age = clock - turn;
  if (hash(cell + seed + turn * 0.37) > uRain) return vec2(0.0);
  vec2 d = p - cell - 0.5 - 0.22 * (vec2(hash(cell + turn + seed), hash(cell - turn - seed)) * 2.0 - 1.0);
  float r = length(d), x = r - 0.27 * age;
  return d / max(r, 1e-3) * sin(x * 60.0) * exp(-abs(x) * 26.0) * (1.0 - age);
}
void main() {
  vec4 base = texture2D(tScene, vUv);
  float mirror = base.a;
  float depth = texture2D(tDepth, vUv).r;
  if (mirror < 0.004 || depth >= 1.0) { gl_FragColor = vec4(base.rgb, 1.0); return; }
  vec3 p = viewAt(vUv, viewZ(depth)), v = normalize(p);
  vec3 world = (uWorld * vec4(p, 1.0)).xyz;
  float far = 1.0 / (1.0 + 0.02 * -p.z);
  vec2 q = world.xz;
  vec2 tilt = vec2(wave(q * 2.3 + uTime * 0.7) + 0.6 * wave(q * 6.1 - uTime), wave(q * 2.1 - uTime * 0.6 + 9.0) + 0.6 * wave(q * 5.7 + uTime + 4.0));
  if (uRain > 0.01 && -p.z < 18.0) tilt += (drops(q * 2.6, 3.0) + drops(q * 3.7 + 11.3, 17.0)) * 5.0 * (1.0 - smoothstep(6.0, 18.0, -p.z));
  vec3 up = normalize((uView * vec4(tilt.x * 0.022 * far, 1.0, tilt.y * 0.022 * far, 0.0)).xyz);
  float grazing = 1.0 - clamp(dot(up, -v), 0.0, 1.0);
  // podíl odrazu vůči hladké hladině: kaluž je zrcadlo, vlhký povrch obraz rozmaže
  float fresnel = ${WET_FRESNEL('grazing')};
  float rough = 1.0 - clamp(mirror / fresnel, 0.0, 1.0);
  vec3 r = reflect(v, up);
  vec3 skyDir = (uWorld * vec4(r, 0.0)).xyz;
  skyDir.y = abs(skyDir.y);
  vec3 color = uHasSky > 0.5 ? textureLod(tSky, skyDir, uSkyLod * rough * 0.6).rgb : base.rgb;
  // Mapa má náhradní lampy pro lak a sklo. Na zemi by u kraje obrazu, kde skutečný odraz končí, svítila lampa, která tam není.
  // Strop je násobek průměrného jasu té strany oblohy, takže platí ve dne i v noci.
  vec3 skyMean = uHasSky > 0.5 ? textureLod(tSky, skyDir, 7.0).rgb : color;
  color *= min(1.0, (0.05 + 2.5 * dot(skyMean, vec3(0.2126, 0.7152, 0.0722))) / max(dot(color, vec3(0.2126, 0.7152, 0.0722)), 1e-3));

  // úsečka paprsku v obraze: 1/z se po ní mění lineárně
  float len = r.z > 0.0 ? min(160.0, (-0.2 - p.z) / r.z) : 160.0;
  vec3 e = p + r * len;
  vec4 c0 = uProjection * vec4(p, 1.0), c1 = uProjection * vec4(e, 1.0);
  vec2 a = c0.xy / c0.w * 0.5 + 0.5, b = c1.xy / c1.w * 0.5 + 0.5;
  float ia = 1.0 / p.z, ib = 1.0 / e.z;
  vec2 d = b - a;
  // zkrátí na okraj obrazu, ať se vzorky neplýtvají mimo něj
  float clip = 1.0;
  if (d.x > 0.0) clip = min(clip, (1.0 - a.x) / d.x); else if (d.x < 0.0) clip = min(clip, -a.x / d.x);
  if (d.y > 0.0) clip = min(clip, (1.0 - a.y) / d.y); else if (d.y < 0.0) clip = min(clip, -a.y / d.y);
  float before = 0.0, hit = -1.0, under = 0.0, side = 0.0, roof = 0.0, lastZ = 0.0;
  bool inside = false;
  for (int i = 0; i < STEPS && uTrace > 0.5; i++) {
    float t = clip * pow((float(i) + 0.6) / float(STEPS), 1.35);
    float rayZ = 1.0 / mix(ia, ib, t), last = 1.0 / mix(ia, ib, before);
    float sceneZ = viewZ(textureLod(tDepth, a + d * t, 0.0).r);
    float behind = sceneZ - rayZ, beside = 0.0;
    // Paprsek zakryl člověk nebo auto blíž ke kameře. Co je za ním, není vidět, proto se vezme pozadí hned vedle: bez toho by
    // kolem nohou zůstal pruh oblohy ve tvaru kabátu.
    for (int k = 0; k < 6 && behind >= 3.0 && sceneZ > p.z - 0.1; k++) {
      float o = (k % 2 == 0 ? 1.0 : -1.0) * (k < 2 ? 0.05 : k < 4 ? 0.1 : 0.17), x = a.x + d.x * t + o;
      if (x < 0.0 || x > 1.0) continue;
      float z = viewZ(textureLod(tDepth, vec2(x, a.y + d.y * t), 0.0).r);
      if (z < p.z - 0.1) { beside = o; sceneZ = z; behind = z - rayZ; }
    }
    vec2 origin = a + vec2(beside, 0.0);
    // za tenkým sloupkem nebo postavou paprsek pokračuje dál
    if (behind > 0.02 + 0.002 * -rayZ && behind < abs(rayZ - last) * 1.5 + 0.35 + 0.02 * -rayZ) {
      float lo = before, hi = t;
      for (int k = 0; k < 5; k++) {
        float m = 0.5 * (lo + hi);
        if (viewZ(textureLod(tDepth, origin + d * m, 0.0).r) > 1.0 / mix(ia, ib, m)) hi = m; else lo = m;
      }
      // Paprsek skoro podél země se jí na nerovnostech dotkne: to odraz není, jen by v dálce zrnil.
      vec2 at = origin + d * hi;
      // Paprsek auto podjel: pod hranou nárazníku je vidět zem za ním, nebo je nad kolem ještě blíž ke kameře karoserie.
      // Zeď, sloupek a stoupající ulice navazují na zem bez mezery.
      if (beside == 0.0) {
        float edgeZ = viewZ(textureLod(tDepth, at, 0.0).r), bottom = 0.0;
        if (sceneZ > edgeZ + 0.1) bottom = heightAt(a + d * t, sceneZ) - world.y;
        else if (edgeZ - 1.0 / mix(ia, ib, hi) > 0.06 && viewZ(textureLod(tDepth, a + d * lo, 0.0).r) < edgeZ - 0.1) bottom = heightAt(at, edgeZ) - world.y;
        if (bottom > 0.12 && bottom < 0.43) { roof = max(roof, lowBottom(bottom)); under += 3.0 * smoothstep(0.0, 0.45, 1.0 - at.y); hit = hi; break; }
      }
      if ((uWorld * vec4(viewAt(at, viewZ(textureLod(tDepth, at, 0.0).r)), 1.0)).y > world.y + 0.12 + 0.004 * -p.z) { hit = hi; side = beside; break; }
    }
    // paprsek kousek od země zmizel za něčím blízkým: nad místem je podvozek nebo lavička, ne obloha
    // U kraje obrazu jsou kroky tak krátké, že se paprsek ještě nevzdálil od dlažby: ta sama za překážku neplatí.
    else if (behind > 0.0 && behind < 3.0 && rayZ > p.z - 4.0 && beside == 0.0 && (uWorld * vec4(viewAt(a + d * t, sceneZ), 1.0)).y > world.y + 0.12) {
      // Nad místem je to, co je ke kameře blíž než ono samo, nebo co začíná mezerou nad zemí (viz výš).
      if (sceneZ > p.z || (inside && sceneZ > lastZ + 0.1)) roof = max(roof, lowBottom(heightAt(a + d * t, sceneZ) - world.y));
      else if (!inside) {
        float lo = before, hi = t;
        for (int k = 0; k < 5; k++) {
          float m = 0.5 * (lo + hi);
          if (viewZ(textureLod(tDepth, a + d * m, 0.0).r) > 1.0 / mix(ia, ib, m)) hi = m; else lo = m;
        }
        vec2 at = a + d * hi;
        float edgeZ = viewZ(textureLod(tDepth, at, 0.0).r);
        if (sceneZ > edgeZ + 0.1) roof = max(roof, lowBottom(heightAt(a + d * t, sceneZ) - world.y));
        else if (viewZ(textureLod(tDepth, a + d * lo, 0.0).r) < edgeZ - 0.1) roof = max(roof, lowBottom(heightAt(at, edgeZ) - world.y));
      }
      under += smoothstep(0.0, 0.45, 1.0 - (a + d * t).y) * (1.0 - smoothstep(1.0, 3.0, behind)); // k hornímu okraji a s odstupem slábne, jinak má stín klínové hrany
    }
    inside = behind > 0.02 + 0.002 * -rayZ;
    lastZ = sceneZ;
    before = t;
  }
  float shade = 1.0 - 0.88 * smoothstep(0.0, 4.0, under);
  color *= shade;
  if (uTrace > 0.5) {
    // Paprsek, který nic netrefil a skončil uvnitř obrazu, taky vzorkuje obraz, ať nezmizí odraz lampy proti obloze.
    // Když doběhl až na okraj, je edge nulové a zůstane barva z mapy oblohy.
    vec2 uv = a + d * (hit > 0.0 ? hit : clip) + vec2(side, 0.0);
    float z = viewZ(textureLod(tDepth, uv, 0.0).r);
    float reach = min(length(viewAt(uv, z) - p), 160.0);
    // Zrna vlhkého povrchu sklánějí paprsek hlavně k divákovi a od něj: odraz lampy se protáhne do svislého pruhu.
    float spread = rough * 0.34 * smoothstep(0.3, 8.0, reach);
    // Co paprsek trefil, odráží se vždy. Kamera se dívá šikmo dolů, takže kolo nad místem, kterého se dotýká, má hloubku menší než ono:
    // bez toho by se zahodilo a pod koly by svítila barva oblohy.
    float front = hit > 0.0 ? max(p.z - 0.1, z + 0.1) : p.z - 0.1;
    vec3 sum = vec3(0.0);
    float total = 0.0;
    for (int i = -TAPS; i <= TAPS; i++) {
      float s = float(i) / float(TAPS);
      vec2 at = uv + vec2(0.0, s * abs(s) * spread);
      if (at.y > 0.995 || at.y < 0.005) continue;
      float tapZ = viewZ(textureLod(tDepth, at, 0.0).r);
      vec3 world2 = (uWorld * vec4(viewAt(at, tapZ), 1.0)).xyz;
      // jen to, co stojí za tímto místem (nebo co trefil paprsek) a nad zemí
      if (tapZ > front || world2.y < world.y + 0.12) continue;
      // Každý zdroj se protáhne jen podle své vzdálenosti. Koncové světlo auta by jinak v odrazu domu za ním táhlo pruh přes celou ulici.
      float own = min(length(viewAt(at, tapZ) - p), 160.0);
      float w = exp(-2.2 * s * s) * (i == 0 ? 1.0 : 1.0 - smoothstep(0.6, 1.1, abs(at.y - uv.y) / max(rough * 0.34 * smoothstep(0.3, 8.0, own), 1e-3)));
      if (w < 1e-3) continue;
      float lod = clamp(log2(1.0 + rough * own * 8.0 / max(-p.z, 1.0)) + rough * 2.2, 0.0, 4.5);
      vec3 c = min(textureLod(tScene, at, lod).rgb, 40.0);
      // lampy a výlohy jsou ve hře mnohem slabší než ve skutečnosti: v odrazu by je mokrá zem ztratila
      sum += w * c * (1.0 + 6.0 * smoothstep(0.6, 3.0, dot(c, vec3(0.2126, 0.7152, 0.0722))));
      total += w;
      if (spread < 0.001) { sum /= w; total = 2.0; sum *= 2.0; break; }
    }
    // Kde odraz slábne ke kraji obrazu, zůstala by obloha i v úzké ulici. Místo ní se vezme rozmazaná barva domů v horní části obrazu
    // u místa, kde paprsek skončil, v podílu, v jakém tam zakrývají oblohu (MIRROR_VERTEX).
    vec4 wall = vec4(0.0);
    // náběh u hranic, ať náhrada nezačíná viditelnou čarou
    float near = hit < 0.0 ? 1.0 : max(1.0 - smoothstep(0.12, 0.17, min(uv.x, 1.0 - uv.x)), smoothstep(0.45, 0.54, uv.y));
    if (near > 0.0) {
      // hladké míchání sloupců (kvadratický B-spline), krajní polovina krajního sloupce má jeho barvu
      float column = clamp(uv.x * 6.0 - 0.5, 0.0, 5.0), all = 0.0;
      for (int i = 0; i < 6; i++) {
        float o = abs(column - float(i)), w = o < 0.5 ? 0.75 - o * o : 0.5 * pow(max(0.0, 1.5 - o), 2.0);
        wall += vWall[i] * w;
        all += w;
      }
      wall /= all;
    }
    vec3 around = wall.a > 0.0 ? mix(color, wall.rgb / wall.a * shade, near * wall.a) : color;
    if (total > 0.0) {
      sum /= total;
      // Co je nad obrazem, odraz nezná: k hornímu okraji slábne dlouho, jinak by nohy, auta a domy končily na zemi rovnou hranou.
      // Lampa u horního okraje se rozplývá sama, ta zůstane; pozná se podle jasu proti odrazu oblohy.
      const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
      float top = mix(mix(0.25, 0.45, rough), 0.06, smoothstep(1.5, 4.0, dot(sum, LUM) / max(dot(color, LUM), 0.25)));
      // Mokrý povrch obraz auta a lidí nahoře rozpustí: poslední půlmetr pod siluetou zvlněně přejde do toho, co je v obraze hned nad ní. Zrcadlo by
      // na zemi končilo rovným střihem jako vystřižený obrázek. Lampy a domy (výš než 2,2 m) zůstávají.
      float tall = heightAt(uv, z) - world.y, lift = 0.5 * uProjection[1][1] / -z;
      if (hit > 0.0 && side == 0.0 && tall < 2.2 && uv.y + 0.5 * lift < 0.995 && viewZ(textureLod(tDepth, uv + vec2(0.0, 0.5 * lift), 0.0).r) < z - 2.5) {
        float lo = 0.0, hi = 0.5;
        for (int k = 0; k < 4; k++) {
          float m = 0.5 * (lo + hi);
          if (viewZ(textureLod(tDepth, uv + vec2(0.0, m * lift), 0.0).r) < z - 2.5) hi = m; else lo = m;
        }
        float melt = smoothstep(0.0, 0.5, 0.5 * (lo + hi) + 0.16 * wave(q * 6.0) + 0.1 * wave(q * 17.0));
        vec3 above = min(textureLod(tScene, uv + vec2(0.0, (hi + 0.12) * lift), 2.0).rgb, 4.0);
        sum = mix(above, sum, mix(melt, 1.0, smoothstep(1.7, 2.2, tall)));
      }
      vec2 edge = smoothstep(vec2(0.0), vec2(0.12, 0.06), uv) * smoothstep(vec2(0.0), vec2(0.12, top), 1.0 - uv);
      // Platí i pro místa trefená v dálce. Mapa oblohy je v noci světlejší než konec ulice a nechala by na vozovce světlý obdélník.
      color = mix(around, sum, edge.x * edge.y * min(1.0, total * 0.8));
    } else color = around;
    // Pod autem, tramvají nebo stánkem je v mokru vidět tmavý spodek. Paprsek ho mine a našel by až dům za nimi.
    color *= 1.0 - 0.9 * roof * smoothstep(0.5, 3.0, under);
  }
  gl_FragColor = vec4(base.rgb + color * mirror, 1.0);
}`;

/**
 * Vzduch: opar hustší u země, který rozptyluje světlo oblohy a Slunce. Paprsek z kamery se projde po 28 úsecích a
 * v každém se ze stínových map zjistí, jestli tam Slunce svítí. Proti nízkému Slunci tak mezi domy a stromy vzniknou
 * pruhy světla. Vzdálenou mlhu a barvu oblohy dál dělá hra, tady přibývá jen vrstva nad zemí.
 */
const AIR_COMMON = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
varying vec2 vUv;
uniform sampler2D tMask; // tMask = původní scéna: alfa nad 64 nese metry za ústím tunelu (tunnelMesh.ts)
uniform sampler2DShadow tShadow, tShadowFar;
uniform mat4 uShadow, uShadowFar, uWorld;
uniform vec3 uSunDir, uSunLight, uSkyLight, uGlow, uGlowDir;
uniform float uTunnel; // metry trouby od kamery k ústí, na které hledí (Bore.ahead)
uniform vec4 uAir; // hustota, výška vrstvy, výška země, 1 = stínové mapy platí
${VIEW_POSITION}
#define STEPS 28
float sunAt(vec3 p) {
  if (uAir.w < 0.5) return 1.0;
  vec3 c = (uShadow * vec4(p, 1.0)).xyz;
  if (all(greaterThan(c.xy, vec2(0.01))) && all(lessThan(c.xy, vec2(0.99)))) return c.z < 1.0 ? textureLod(tShadow, c, 0.0) : 1.0;
  c = (uShadowFar * vec4(p, 1.0)).xyz;
  if (all(greaterThan(c.xy, vec2(0.0))) && all(lessThan(c.xy, vec2(1.0))) && c.z < 1.0) return textureLod(tShadowFar, c, 0.0);
  return 1.0;
}
vec3 airSky(vec3 dir) { return uSkyLight + uGlow * pow(0.5 + 0.5 * dot(dir, uGlowDir), 5.0); }
/** rozptýlené světlo (rgb) a propustnost (a) pro paprsek k bodu p; bore = metry za ústím tunelu */
vec4 airMarch(vec3 p, float bore) {
  // v tunelu opar není: zvenku paprsek končí u ústí, zevnitř u něj začíná
  float len = length(p);
  float end = max(uTunnel, uTunnel > 0.0 && bore > 0.0 ? 0.0 : min(len - bore, 900.0));
  vec3 eye = uWorld[3].xyz, dir = (uWorld * vec4(p / len, 0.0)).xyz;
  float mu = dot(dir, uSunDir);
  // Henyey–Greenstein: dopředný rozptyl kolem Slunce a slabý všesměrový
  float phase = 0.55 * (1.0 - 0.4225) / pow(1.4225 - 1.3 * mu, 1.5) + 0.05;
  vec3 sky = airSky(dir);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float through = 1.0, last = uTunnel;
  vec3 light = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + 1.0) / float(STEPS), next = uTunnel + (end - uTunnel) * t * t, seg = next - last;
    vec3 q = eye + dir * (last + seg * jitter);
    float sigma = uAir.x * exp(-max(q.y - uAir.z, 0.0) / uAir.y);
    float keep = exp(-sigma * seg);
    light += through * (1.0 - keep) * (uSunLight * phase * sunAt(q) + sky);
    through *= keep;
    last = next;
  }
  return vec4(light, through);
}`;

/**
 * Opar a paprsky Slunce v poloviční velikosti (čtvrtina výpočtu): rozptýlené světlo (rgb) a propustnost (a) pro paprsek
 * ke každému druhému pixelu v obou směrech. Obsah je hladký, ostré hrany domů proti obloze vrací AIR_APPLY_FRAGMENT.
 */
const AIR_FRAGMENT = AIR_COMMON + /* glsl */ `
void main() {
  ivec2 size = textureSize(tDepth, 0), at = min(ivec2(gl_FragCoord.xy) * 2, size - 1);
  float depth = texelFetch(tDepth, at, 0).r;
  vec3 p = viewAt((vec2(at) + 0.5) / vec2(size), depth >= 1.0 ? -900.0 : viewZ(depth));
  gl_FragColor = airMarch(p, max(texelFetch(tMask, at, 0).a - 64.0, 0.0));
}`;

/**
 * Přenese opar do plné velikosti: ze čtyř nejbližších výsledků váží ty, jejichž bod leží v podobné vzdálenosti. Kde takový
 * není (tenký stožár proti obloze) a za ústím tunelu spočítá paprsek pro svůj pixel.
 */
const AIR_APPLY_FRAGMENT = AIR_COMMON + /* glsl */ `
uniform sampler2D tScene, tAir;
float airZ(float depth) { return depth >= 1.0 ? 900.0 : min(-viewZ(depth), 900.0); }
void main() {
  vec3 color = texture2D(tScene, vUv).rgb;
  // interiéry a metro opar nemají
  if (uAir.x <= 0.0) { gl_FragColor = vec4(color, 1.0); return; }
  float depth = texture2D(tDepth, vUv).r, z = airZ(depth);
  float bore = max(texture2D(tMask, vUv).a - 64.0, 0.0);
  ivec2 pixel = ivec2(gl_FragCoord.xy), base = pixel / 2, last = textureSize(tAir, 0) - 1, full = textureSize(tDepth, 0) - 1;
  vec2 f = vec2(pixel - base * 2) * 0.5;
  vec4 sum = vec4(0.0);
  float weight = 0.0;
  for (int i = 0; i < 4 && bore <= 0.0; i++) {
    ivec2 o = ivec2(i & 1, i >> 1), at = min(base + o, last), source = min(at * 2, full);
    float off = abs(airZ(texelFetch(tDepth, source, 0).r) - z) / z;
    if (off > 0.1 || texelFetch(tMask, source, 0).a > 64.0) continue;
    vec2 b = mix(1.0 - f, f, vec2(o));
    float w = max(b.x * b.y, 0.01) / (0.002 + off);
    sum += texelFetch(tAir, at, 0) * w;
    weight += w;
  }
  vec4 air = weight > 0.0 ? sum / weight : airMarch(viewAt(vUv, depth >= 1.0 ? -900.0 : viewZ(depth)), bore);
  // obloha už opar u obzoru má, přidá se jí jen rozptýlené světlo Slunce
  if (depth >= 1.0) {
    vec3 dir = (uWorld * vec4(normalize(viewAt(vUv, -900.0)), 0.0)).xyz;
    air = vec4(max(air.rgb - airSky(dir) * (1.0 - air.a), 0.0), 1.0);
  }
  gl_FragColor = vec4(color * air.a + air.rgb, 1.0);
}`;

/** Jeden bod: x = zjasnění obrazu (viz eyeGain), y = změřený jas. Vzorky z hrubé mipmapy po celém obraze: stinné popředí samo obraz nezjasní. */
/** Zjasnění z minulého snímku. Neplatné (NaN, Inf) by se jinak drželo v cíli 1 × 1 a začernilo celý obraz. */
const EYE_GAIN = /* glsl */ `
float eyeGainOf(sampler2D t) {
  float g = texture2D(t, vec2(0.5)).x;
  return g > 0.01 && g < 100.0 ? g : 1.0;
}`;

const METER_FRAGMENT = /* glsl */ `
uniform sampler2D tScene, tLast;
uniform vec4 uEye; // obvyklý jas, meze, podíl nového měření, úroveň mipmapy
${EYE_GAIN}
void main() {
  float sum = 0.0, weight = 0.0;
  for (int y = 0; y < 6; y++) for (int x = 0; x < 8; x++) {
    vec2 uv = (vec2(float(x), float(y)) + 0.5) / vec2(8.0, 6.0);
    vec3 c = textureLod(tScene, uv, uEye.w).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    if (!(l >= 0.0 && l < 1e4)) continue; // neplatný bod scény (NaN, Inf)
    sum += log(clamp(l, 1e-4, 8.0));
    weight += 1.0;
  }
  float mean = weight > 0.0 ? exp(sum / weight) : uEye.x, gain = clamp(pow(uEye.x / mean, ${EYE_POWER}), 1.0 / uEye.y, uEye.y);
  if (!(gain > 0.01 && gain < 100.0)) gain = 1.0;
  gl_FragColor = vec4(mix(eyeGainOf(tLast), gain, uEye.z), mean, 0.0, 1.0);
}`;

/** ACES a sRGB doplní three.js podle nastavení rendereru; šum pod úrovní jednoho odstínu zabrání pruhům na obloze */
const OUTPUT_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene, tEye, tBloom; // tBloom = složená záře v poloviční velikosti
uniform float uBloom; // 1 = přičíst záři
uniform float uAdapt; // 0 = bez přizpůsobení (interiéry)
uniform vec3 uBalance, uShadows, uLights;
uniform vec4 uCurve; // S-křivka, sytost, ztmavení rohů, zjasnění tmavých ploch
${EYE_GAIN}
void main() {
  gl_FragColor = vec4((texture2D(tScene, vUv).rgb + uBloom * texture2D(tBloom, vUv).rgb) * uBalance * mix(1.0, eyeGainOf(tEye), uAdapt), 1.0);
  vec2 corner = (vUv - 0.5) * vec2(1.1, 0.9);
  gl_FragColor.rgb *= 1.0 - uCurve.z * smoothstep(0.12, 0.62, dot(corner, corner) * 1.6);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec3 c = clamp(gl_FragColor.rgb, 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), uCurve.x);
  // Zjasnění se řídí nejsilnější složkou: sytá červená má malý jas, ale na obrazovce už svítí naplno a ztratila by kresbu.
  float top = max(c.r, max(c.g, c.b)), pure = top > 0.0 ? 1.0 - min(c.r, min(c.g, c.b)) / top : 0.0;
  c *= (1.0 + uCurve.w * (1.0 - smoothstep(0.0, 0.55, top))) * (1.0 - 0.16 * smoothstep(0.6, 1.0, pure) * smoothstep(0.3, 0.9, top));
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(y), c, mix(uCurve.y, min(uCurve.y, 0.94), smoothstep(0.55, 0.95, pure))) + uShadows * (1.0 - y) * smoothstep(0.0, 0.12, y) + uLights * smoothstep(0.25, 0.9, y);
  gl_FragColor.rgb = c;
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, vertexShader = VERTEX): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });

export interface AirFrame {
  look: AirLook; sunDir: THREE.Vector3; sunLight: THREE.Color; skyLight: THREE.Color; ground: number; rain: number;
  /** metry silničního tunelu od kamery k ústí, opar začíná až za ním */
  tunnel: number;
  /** přídavek oparu ve směru zapadajícího Slunce */
  glow: THREE.Color; glowDir: THREE.Vector3;
  /** světla se stínovou mapou: 90 m kolem hráče a vzdálené; null = bez stínů */
  shadows: readonly [THREE.DirectionalLight, THREE.DirectionalLight] | null;
}

export class UltraPipeline {
  /** HDR cíl scény (RGBA16F, MSAA 4×, hloubka jako textura) */
  readonly sceneTarget: THREE.WebGLRenderTarget;
  /**
   * Prvky nastavení (`setParts`) i ladění z konzole (`game.view.pipeline.tuning`): síla zastínění a vzduchu, odrazy, záře, barevné ladění a
   * zobrazení samotného zastínění. Vypnutý prvek svůj průchod vůbec nekreslí.
   */
  readonly tuning = { ao: 1, mirror: true, bloom: true, showAo: false, air: 1, grade: true };
  /** vzduch a ladění pro tento snímek (UltraWorld.air); null = interiér nebo metro, obraz bez ladění */
  air: AirFrame | null = null;
  /** 0 = den, 1 = noc; v noci září už rozsvícená okna, ve dne jen odlesky, Slunce a jasné mraky */
  night = 0;
  /** jas běžného povrchu jen ve světle oblohy; 0 = neznámý (interiéry) */
  ambient = 0;
  /** mapa oblohy (SkyReflections) pro odrazy toho, co v obraze není; null v interiérech a metru */
  sky: THREE.Texture | null = null;
  /** čas (s) pro vlnky v kalužích */
  time = 0;

  /** naposledy změřený jas a předchozí hodnota (1×1) */
  private readonly eye = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  private readonly eyeAt = new THREE.Vector3();
  private eyeTime = -1;
  private readonly meter: THREE.ShaderMaterial;
  /** scéna se zastíněním a s mipmapami (rozmazané odrazy) */
  private readonly shaded: THREE.WebGLRenderTarget;
  private readonly mirrored: THREE.WebGLRenderTarget;
  private readonly hdr: THREE.WebGLRenderTarget;
  private readonly bloom: UnrealBloomPass;
  /** nepoužitý cíl výběru světlých míst; vrací se před uvolněním, aby se sdílený neuvolnil dvakrát */
  private readonly bright: THREE.WebGLRenderTarget;
  private readonly quad = new FullScreenQuad();
  private readonly projection = { value: new THREE.Matrix4() };
  private readonly ao: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly apply: THREE.ShaderMaterial;
  private readonly mirror: THREE.ShaderMaterial;
  private readonly airPass: THREE.ShaderMaterial;
  private readonly airApply: THREE.ShaderMaterial;
  private readonly output: THREE.ShaderMaterial;
  private readonly size = new THREE.Vector2();
  private readonly fogColor = new THREE.Color();
  private readonly texel = new THREE.Vector2();
  private passes = 0;
  /** má něco ve scéně podíl odrazu (mokrá zem, led)? Bez něj průchod odrazů obraz jen opíše, a proto se vynechá. */
  reflective = true;
  /** shader odrazů je přeložený: první déšť pak kvůli němu nezasekne snímek */
  private mirrorWarm = false;

  constructor(private renderer: THREE.WebGLRenderer, off: readonly UltraPart[] = []) {
    const { x: w, y: h } = renderer.getDrawingBufferSize(this.size);
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.sceneTarget = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: off.includes('antialias') ? 0 : SAMPLES, depthTexture: depth });
    this.sceneTarget.texture.name = 'ultra:scene';
    this.hdr = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    this.hdr.texture.name = 'ultra:hdr';
    this.mirrored = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    this.mirrored.texture.name = 'ultra:mirrored';
    this.shaded = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.shaded.texture.name = 'ultra:shaded';
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0, 0.55, 1);
    // Poslední krok (přičtení k obrazu v plné velikosti) nahrazuje čtení ve výstupním shaderu, neviditelný materiál se nekreslí.
    this.bloom.blendMaterial.visible = false;
    // Výběr světlých míst čte jen první vodorovné rozostření a svislé ho pak přepíše, vlastní cíl proto nepotřebuje.
    this.bright = this.bloom.renderTargetBright;
    this.bloom.renderTargetBright = this.bloom.renderTargetsVertical[0];
    const tDepth = { value: depth };
    this.ao = pass(AO_FRAGMENT, { tDepth, uProjection: this.projection, uTexel: { value: this.texel } });
    this.blur = pass(BLUR_FRAGMENT, { tAo: { value: null }, uStep: { value: new THREE.Vector2() }, uSkip: { value: 600 } });
    this.apply = pass(APPLY_FRAGMENT, {
      tScene: { value: this.sceneTarget.texture }, tAo: { value: this.mirrored.texture }, tDepth, uProjection: this.projection,
      uStrength: { value: 1 }, uAmbient: { value: 0 }, uShowAo: { value: 0 }, uCover: uParticleCover,
    });
    this.mirror = pass(MIRROR_FRAGMENT, {
      tScene: { value: this.shaded.texture }, tDepth, uProjection: this.projection, tSky: { value: null }, uSkyLod: { value: 0 },
      uHasSky: { value: 0 }, uTrace: { value: 1 }, uView: { value: new THREE.Matrix4() }, uWorld: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uRain: { value: 0 },
    }, MIRROR_VERTEX);
    this.airPass = pass(AIR_FRAGMENT, {
      tMask: { value: this.sceneTarget.texture }, tDepth, uProjection: this.projection, uWorld: this.mirror.uniforms.uWorld,
      tShadow: { value: null }, tShadowFar: { value: null }, uShadow: { value: new THREE.Matrix4() }, uShadowFar: { value: new THREE.Matrix4() },
      uSunDir: { value: new THREE.Vector3() }, uSunLight: { value: new THREE.Color() }, uSkyLight: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uGlowDir: { value: new THREE.Vector3() }, uAir: { value: new THREE.Vector4() }, uTunnel: { value: 0 },
    });
    // stejné uniformy, navíc obraz a opar z poloviční velikosti
    this.airApply = pass(AIR_APPLY_FRAGMENT, { ...this.airPass.uniforms, tScene: { value: null }, tAir: { value: this.bloom.renderTargetsVertical[0].texture } });
    this.output = pass(OUTPUT_FRAGMENT, {
      tScene: { value: this.hdr.texture }, tEye: { value: null }, tBloom: { value: null }, uBloom: { value: 0 }, uAdapt: { value: 0 }, uBalance: { value: new THREE.Vector3(1, 1, 1) }, uShadows: { value: new THREE.Vector3() },
      uLights: { value: new THREE.Vector3() }, uCurve: { value: new THREE.Vector4(0, 1, 0, 0) },
    });
    this.meter = pass(METER_FRAGMENT, { tScene: { value: this.shaded.texture }, tLast: { value: null }, uEye: { value: new THREE.Vector4() } });
    this.resize(w, h);
    this.setParts(off);
  }

  /** Vypnuté prvky nastavení. Záře má vlastní cíle, ostatní průchody je sdílejí. */
  setParts(off: readonly UltraPart[]): void {
    const on = (id: UltraPart): boolean => !off.includes(id), samples = on('antialias') ? SAMPLES : 0, { tuning, sceneTarget } = this;
    const [shared, ...vertical] = this.bloom.renderTargetsVertical;
    const bloomOff = tuning.bloom && !on('bloom'), airOff = !!tuning.air && !on('air');
    if (bloomOff) {
      // Materiály zůstanou připravené. Při dalším render() obnoví three.js cíle ve stávající velikosti.
      for (const t of this.bloom.renderTargetsHorizontal) t.dispose();
      for (const t of vertical) t.dispose();
    }
    // první cíl si půjčuje opar, uvolní se až bez záře i oparu
    if ((bloomOff || airOff) && !on('bloom') && !on('air')) shared.dispose();
    tuning.ao = +on('ao'); tuning.mirror = on('reflections'); tuning.air = +on('air'); tuning.bloom = on('bloom'); tuning.grade = on('grade');
    if (sceneTarget.samples === samples) return;
    // dispose uvolní jen paměť karty, při dalším kreslení vznikne cíl znovu s jiným počtem vzorků
    sceneTarget.dispose();
    sceneTarget.samples = samples;
  }

  private resize(w: number, h: number): void {
    this.sceneTarget.setSize(w, h);
    this.shaded.setSize(w, h);
    this.hdr.setSize(w, h);
    this.mirrored.setSize(w, h);
    this.bloom.setSize(w, h);
    this.texel.set(1 / w, 1 / h);
  }

  /** scéna do HDR cíle; `renderer.info` má po něm stejný význam jako při přímém kreslení */
  renderScene(scene: THREE.Scene, camera: THREE.Camera): void {
    const r = this.renderer;
    const { x: w, y: h } = r.getDrawingBufferSize(this.size);
    if (w !== this.sceneTarget.width || h !== this.sceneTarget.height) this.resize(w, h);
    const fog = scene.fog;
    if (fog) { this.fogColor.copy(fog.color); colorToScene(fog.color); }
    uHdrScene.value = 1;
    uParticleCover.value = 0;
    r.setRenderTarget(this.sceneTarget);
    try { r.render(scene, camera); } finally {
      r.setRenderTarget(null);
      uHdrScene.value = 0;
      if (fog) fog.color.copy(this.fogColor);
    }
  }

  /** celoobrazovkové průchody; k `renderer.info` přičtou jeden draw call za průchod */
  compose(camera: THREE.PerspectiveCamera): void {
    const r = this.renderer, info = r.info, auto = info.autoReset, before = info.render.calls;
    info.autoReset = false;
    this.projection.value.copy(camera.projectionMatrix);
    try {
      const { tuning } = this;
      // Zastínění jde přes mirrored → hdr → mirrored. Po přenosu do shaded
      // už ho nic nečte, oba cíle mohou přepsat zrcadlení a opar.
      if (tuning.ao || tuning.showAo) {
        this.draw(this.ao, this.mirrored);
        const step = this.blur.uniforms.uStep.value as THREE.Vector2;
        this.blur.uniforms.tAo.value = this.mirrored.texture;
        this.blur.uniforms.uSkip.value = tuning.showAo ? Infinity : 600;
        step.set(1, 0);
        this.draw(this.blur, this.hdr);
        this.blur.uniforms.tAo.value = this.hdr.texture;
        step.set(0, 1);
        this.draw(this.blur, this.mirrored);
      }
      this.apply.uniforms.uStrength.value = tuning.ao;
      this.apply.uniforms.uAmbient.value = this.ambient;
      this.apply.uniforms.uShowAo.value = +this.tuning.showAo;
      this.draw(this.apply, this.shaded);
      const m = this.mirror.uniforms;
      m.tSky.value = this.sky;
      m.uHasSky.value = +!!this.sky;
      // dlaždice fotostudia vidí jen svůj výřez, odrazy by na spojích nenavazovaly: zrcadlí jen oblohu
      m.uTrace.value = +!camera.view?.enabled;
      m.uSkyLod.value = Math.max(0, (this.sky?.mipmaps?.length ?? 1) - 1);
      (m.uView.value as THREE.Matrix4).copy(camera.matrixWorldInverse);
      (m.uWorld.value as THREE.Matrix4).copy(camera.matrixWorld);
      m.uTime.value = this.time;
      m.uRain.value = this.air?.rain ?? 0;
      // každý vynechaný průchod předá dál obraz předchozího
      let image = this.shaded;
      // Bez oparu čte záře obraz v poloviční velikosti a shaded má na rozdíl od mirrored mipmapy, vzorek by se lišil.
      if (tuning.mirror && (this.reflective || !tuning.air || !this.mirrorWarm)) {
        this.draw(this.mirror, this.mirrored);
        image = this.mirrored;
        this.mirrorWarm = true;
      }
      this.setAir();
      this.adapt(camera);
      if (tuning.air) {
        // Poloviční výsledek oparu si půjčí cíl záře (stejná velikost): záře ho přepíše až potom.
        if ((this.airPass.uniforms.uAir.value as THREE.Vector4).x > 0) this.draw(this.airPass, this.bloom.renderTargetsVertical[0]);
        this.airApply.uniforms.tScene.value = image.texture;
        this.draw(this.airApply, this.hdr);
        image = this.hdr;
      }
      // Dlaždice fotostudia by záře na spojích nenavazovala, kreslí se proto bez ní.
      const o = this.output.uniforms, glow = tuning.bloom && !tuning.showAo && !camera.view?.enabled;
      o.uBloom.value = +glow;
      o.tBloom.value = glow ? this.bloom.renderTargetsHorizontal[0].texture : null;
      if (glow) {
        const n = this.night;
        this.bloom.threshold = 1.3 - 0.75 * n;
        this.bloom.strength = 0.14 + 0.2 * n;
        (this.bloom.highPassUniforms as Record<string, THREE.IUniform>).smoothWidth.value = 1.5 - 0.9 * n;
        this.bloom.render(r, image, image, 0, false);
      }
      this.output.uniforms.tScene.value = image.texture;
      this.draw(this.output, null);
    } finally {
      r.setRenderTarget(null);
      this.passes = info.render.calls - before;
      info.autoReset = auto;
    }
  }

  /** Přizpůsobení jasu: pomalu za chůze, hned po přesunu a po návratu z interiéru; dlaždice fotostudia mají jas posledního snímku. */
  private adapt(camera: THREE.PerspectiveCamera): void {
    const o = this.output.uniforms, look = this.tuning.grade ? this.air?.look : undefined;
    o.uAdapt.value = +!!look;
    if (!look) { this.eyeTime = -1; return; }
    if (!camera.view?.enabled || this.eyeTime < 0) {
      const e = camera.matrixWorld.elements, moved = Math.hypot(e[12] - this.eyeAt.x, e[13] - this.eyeAt.y, e[14] - this.eyeAt.z);
      const dt = this.time - this.eyeTime, cut = this.eyeTime < 0 || moved > 40 || dt < 0;
      const range = EYE_RANGE.day + (EYE_RANGE.night - EYE_RANGE.day) * this.night;
      (this.meter.uniforms.uEye.value as THREE.Vector4).set(look.meter, range, cut ? 1 : 1 - Math.exp(-dt * EYE_SPEED), Math.max(0, Math.log2(this.shaded.width / 16)));
      this.meter.uniforms.tLast.value = this.eye[0].texture;
      this.draw(this.meter, this.eye[1]);
      this.eye.reverse();
      this.eyeTime = this.time;
      this.eyeAt.setFromMatrixPosition(camera.matrixWorld);
    }
    o.tEye.value = this.eye[0].texture;
  }

  /** zjasnění a změřený jas posledního snímku (testy a ladění) */
  readEye(): { gain: number; mean: number } {
    const out = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(this.eye[0], 0, 0, 1, 1, out);
    return { gain: THREE.DataUtils.fromHalfFloat(out[0]), mean: THREE.DataUtils.fromHalfFloat(out[1]) };
  }

  private setAir(): void {
    const { air, tuning } = this, a = this.airPass.uniforms, o = this.output.uniforms;
    const v = (u: THREE.IUniform, c: readonly number[]): void => { (u.value as THREE.Vector3).fromArray(c); };
    const look = air?.look, graded = look && tuning.grade ? look : null;
    v(o.uBalance, graded ? graded.balance.map((x) => x * graded.exposure) : [1, 1, 1]);
    v(o.uShadows, graded?.shadows ?? [0, 0, 0]);
    v(o.uLights, graded?.lights ?? [0, 0, 0]);
    // rohy dlaždic fotostudia by po složení tvořily mřížku
    (o.uCurve.value as THREE.Vector4).set(graded?.contrast ?? 0, graded?.saturation ?? 1, graded && this.mirror.uniforms.uTrace.value ? 0.16 : 0, graded?.fill ?? 0);
    const uAir = a.uAir.value as THREE.Vector4;
    if (!air || !look) { uAir.set(0, 1, 0, 0); return; }
    (a.uSunLight.value as THREE.Color).copy(air.sunLight).multiplyScalar(look.shafts);
    // V noci, v dešti a ve sněhu je přímé světlo oparu nulové a stín by se jím jen vynásobil: mapy se pak nečtou.
    const sun = a.uSunLight.value as THREE.Color, lit = sun.r > 0 || sun.g > 0 || sun.b > 0;
    const near = air.shadows?.[0].shadow, far = air.shadows?.[1].shadow, mapped = lit && !!(near?.map?.depthTexture && far?.map?.depthTexture);
    a.tShadow.value = mapped ? near!.map!.depthTexture : null;
    a.tShadowFar.value = mapped ? far!.map!.depthTexture : null;
    if (mapped) { (a.uShadow.value as THREE.Matrix4).copy(near!.matrix); (a.uShadowFar.value as THREE.Matrix4).copy(far!.matrix); }
    a.uTunnel.value = air.tunnel;
    uAir.set(look.density * tuning.air, look.height, air.ground, +mapped);
    (a.uSunDir.value as THREE.Vector3).copy(air.sunDir);
    (a.uSkyLight.value as THREE.Color).copy(air.skyLight);
    (a.uGlow.value as THREE.Color).copy(air.glow);
    (a.uGlowDir.value as THREE.Vector3).copy(air.glowDir);
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  describe(): { passes: number; targets: { name: string; width: number; height: number; format: string; samples: number }[] } {
    const { width: w, height: h } = this.sceneTarget;
    const targets = [
      { name: 'scéna', width: w, height: h, format: 'RGBA16F + hloubka 24 bitů', samples: this.sceneTarget.samples },
      { name: 'zastíněná scéna s mipmapami', width: w, height: h, format: 'RGBA16F', samples: 0 },
      { name: 'zastínění A / obraz se zrcadlením', width: w, height: h, format: 'RGBA16F', samples: 0 },
      { name: 'zastínění B / HDR obraz', width: w, height: h, format: 'RGBA16F', samples: 0 },
    ];
    let x = Math.round(w / 2), y = Math.round(h / 2);
    for (let i = 0; i < BLOOM_MIPS; i++) {
      targets.push({ name: `záře ${i + 1} (2×)`, width: x, height: y, format: 'RGBA16F', samples: 0 });
      x = Math.round(x / 2); y = Math.round(y / 2);
    }
    targets.push({ name: 'jas obrazu (2×)', width: 1, height: 1, format: 'RGBA16F', samples: 0 });
    return { passes: this.passes, targets };
  }

  dispose(): void {
    this.sceneTarget.depthTexture?.dispose();
    for (const t of [this.sceneTarget, this.shaded, this.mirrored, this.hdr, ...this.eye]) t.dispose();
    for (const m of [this.ao, this.blur, this.apply, this.mirror, this.airPass, this.airApply, this.meter, this.output]) m.dispose();
    this.bloom.renderTargetBright = this.bright;
    this.bloom.dispose();
    this.quad.dispose();
  }
}
