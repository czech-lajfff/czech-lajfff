// Shader hladiny v Ultra. Vstupy: vlnové pole (waves.ts), zrcadlový obraz (RiverMirror.ts), stopy překážek (riverMarks.ts),
// hloubka (riverDepth.ts) a pěna (riverFoam.ts). Barva je v lineárním prostoru scény, ACES přijde až v UltraPipeline.
import { WAKE_POINTS } from '../../boatWake';
import { roofGLSL } from '../../roofs';
import { LOG_RANGE } from '../../waterDetail';
import { GLITTER_RANGE } from './lampGlitter';
import { DEPTH_MAX } from './riverDepth';
import { WAVE_TILES } from './waves';
import { SWIM_RIPPLES } from '../../swimRipples';

const f = (x: number): string => x.toFixed(4);

export const RIVER_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
attribute float aFoam; attribute vec3 aFlow; attribute vec2 aWeir;
varying vec3 vW; varying float vFoam; varying vec3 vFlow; varying vec3 vNear; varying vec2 vWeir;
void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vW = worldPosition.xyz; vNear = vW - cameraPosition; vFoam = aFoam; vFlow = aFlow; vWeir = aWeir;
  vec3 transformedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
  #include <fog_vertex>
}`;

export const RIVER_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
varying vec3 vW; varying float vFoam; varying vec3 vFlow; varying vec3 vNear; varying vec2 vWeir;
uniform float uTime, uSunVis, uRiverLamp, uFloodNight;
uniform sampler2D uRiverGlitter;
uniform vec4 uWave;
uniform vec2 uWaveDir;
uniform sampler2D uNoise, uDetail, uDepth, uFoamMap, uMarks, uMirror;
uniform vec4 uAtlas, uDepthRect, uMarksRect;
uniform sampler2D uWaves0, uWaves1, uWaves2;
uniform highp sampler2D uMirrorDepth;
uniform mat4 uMirrorMatrix, uMirrorBack;
uniform vec3 uMirrorInfo; // 1 = obraz platí, výška obrazu v pixelech, měřítko projekce
uniform float uRain;
${roofGLSL}
uniform vec4 uWakeA[${WAKE_POINTS}], uWakeB[${WAKE_POINTS}], uRectA, uRectB;
${SWIM_RIPPLES}

/** nejdelší dráha odraženého paprsku (m); dál už se obraz s délkou nemění */
#define REACH 240.0

float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture2D(uNoise, (i + f + 0.5) / 256.0).r; }

/** NaN ani Inf; pozná se podle bitů, porovnání s NaN smí překladač vynechat */
bool finite(vec4 v) { return all(notEqual(floatBitsToUint(v) & 0x7f800000u, uvec4(0x7f800000u))); }

/** Vadná jemná úroveň mapy (na některých kartách) by dala neplatný sklon a celá hladina by četla jediný bod zrcadla. */
vec4 checkedTap(sampler2D map, vec2 uv, float bias) {
  vec4 c = texture2D(map, uv, bias);
  if (finite(c)) return c;
  c = textureLod(map, uv, 2.0);
  return finite(c) ? c : vec4(0.0);
}

/** sklon x, z a rozptyl sklonu, který se do pixelu nevešel; pootočení jen malé, aby vlny dál šly po větru */
vec3 waveTap(sampler2D map, vec2 p, vec2 turn, float size, float amp) {
  // o půl úrovně ostřejší mipmapa: hřebeny jsou vidět i z mostu, na chvění je odraz příliš měkký
  vec4 w = checkedTap(map, vec2(turn.x * p.x - turn.y * p.y, turn.y * p.x + turn.x * p.y) / size, -0.6);
  return vec3(amp * vec2(turn.x * w.x + turn.y * w.y, turn.x * w.y - turn.y * w.x), amp * amp * max(0.0, w.z - dot(w.xy, w.xy)));
}

/** brázda lodi: sklon x, z a pěna. Rozbíhavé vlny po stranách, rozčeřená voda za zádí. */
vec3 boatWake(vec4 nodes[${WAKE_POINTS}], vec4 rect, vec2 p) {
  if (any(lessThan(p, rect.xy)) || any(greaterThan(p, rect.zw))) return vec3(0.0);
  vec3 best = vec3(0.0);
  float peak = 0.0;
  for (int i = 1; i < ${WAKE_POINTS}; ++i) {
    vec4 a = nodes[i - 1], b = nodes[i];
    if (b.w < 0.0) break;
    vec2 axis = b.xy - a.xy, q = p - a.xy;
    float len2 = max(0.001, dot(axis, axis)), u = dot(q, axis) / len2, k = clamp(u, 0.0, 1.0);
    float end = max(0.0, 1.0 - (u - k) * (u - k) * len2);
    vec2 state = mix(a.zw, b.zw, k), off = q - u * axis;
    float d = length(off), strength = end * (1.0 - state.x / 6.0) * min(1.0, state.y / 2.5);
    if (strength <= 0.0) continue;
    float x = d - 0.8 - state.x * state.y * 0.28, wide = 0.7 + state.x * 0.5;
    float env = exp(-x * x / (wide * wide)), churn = 1.0 - smoothstep(0.3, 1.7 + state.x * 0.35, d);
    float w = strength * max(env, churn);
    if (w <= peak) continue;
    peak = w;
    vec2 outward = off / max(d, 0.05), back = axis / sqrt(len2);
    float inner = cos(2.6 * d - 1.4 * u * sqrt(len2)) * (1.0 - smoothstep(-0.5, 0.5, x)) * 0.10;
    best = vec3(strength * (outward * (cos(x * 3.4) * env * 0.34 + inner) + back * cos(x * 3.4) * env * 0.12),
      strength * (env * exp(-state.x * 0.8) * 0.75 + churn * exp(-state.x * 0.42) * 0.95));
  }
  return best;
}

/** kroužky po kapkách: v každé buňce jedna kapka za periodu, vlnka s vlnovým číslem k se od ní rozbíhá a slábne */
vec2 rainRing(vec2 p, float cell, float k, float seed) {
  vec2 g = p / cell, id = floor(g);
  float r0 = rand(id + seed), period = 0.7 + 0.5 * r0, clock = uTime / period + r0 * 7.0, turn = floor(clock), age = clock - turn;
  vec2 at = 0.25 + 0.5 * vec2(rand(id + seed + turn * 1.7), rand(id.yx - seed + turn * 2.3));
  if (rand(id - seed + turn * 0.37) > uRain * 0.95) return vec2(0.0);
  vec2 d = (g - id - at) * cell;
  float len = length(d), x = len - age * cell * 0.27;
  return d / max(len, 0.004) * sin(x * k) * exp(-x * x * k * k * 0.29) * (1.0 - age) * (1.0 - age) * 0.95;
}

/** bílé prameny na přepadu: q = metry podél hrany a po spádu, f = 0 na hraně, 1 u paty */
float weirStrands(vec2 q, float f) {
  // každé místo hrany se trhá jinak vysoko; nahoře zůstává hladký průhledný jazyk
  float high = n(vec2(q.x * 0.45 + 3.0, uTime * 0.12)) * 0.65 + n(vec2(q.x * 1.7 + 9.0, 4.0 - uTime * 0.2)) * 0.35;
  float torn = smoothstep(0.04 + 0.5 * high, 0.55 + 0.6 * high, f);
  float x = q.x + 0.7 * (n(vec2(q.x * 0.8, q.y * 0.3 - uTime * 0.5)) - 0.5);
  float v = texture2D(uFoamMap, vec2(x / 2.3, q.y / 9.0 - uTime * 0.26)).r * 0.5
    + texture2D(uFoamMap, vec2(x / 0.8 + 0.37, q.y / 3.4 - uTime * 0.72)).r * 0.3
    + n(vec2(x * 7.0, q.y * 0.9 - uTime * 2.6)) * 0.2;
  float need = mix(0.84, 0.50, torn);
  return smoothstep(need - 0.12, need + 0.30, v) * mix(0.55, 1.0, torn);
}

/** pěna kolem paty přepadu: okraj je zvlněný, šplhá po spádu i vybíhá do dolní vody a zvolna se mění */
float weirFoot(float x, float f, float tail) {
  float h = n(vec2(x * 0.9, uTime * 0.35)) * 0.6 + n(vec2(x * 2.7 + 5.0, uTime * 0.6 + 2.0)) * 0.4;
  if (f < 1.0) return 0.84 * smoothstep(0.62 + 0.28 * h, 1.0, f);
  float gone = smoothstep(0.0, 0.18 + 0.55 * h, tail);
  return max(0.84 * (1.0 - gone), 0.3 * (1.0 - tail) * smoothstep(0.0, 0.1, 1.0 - tail));
}

/** pěna o pokrytí c: krajka z textury, v dálce průměr */
float lace(vec2 p, float c, float dist) {
  // dvě fáze unášení proudem se prolínají, vzor se tak nikdy neroztáhne
  vec2 drift = vFlow.yz * 0.55;
  float t = uTime / 5.0, a = fract(t), b = fract(t + 0.5), k = abs(2.0 * a - 1.0);
  vec2 qa = p - drift * a * 5.0 + floor(t) * vec2(1.7, 3.1), qb = p - drift * b * 5.0 + floor(t + 0.5) * vec2(2.3, 1.3) + 4.0;
  float big = mix(texture2D(uFoamMap, qa / 5.3).r, texture2D(uFoamMap, qb / 5.3).r, k);
  float fine = mix(texture2D(uFoamMap, qa.yx / 1.7).r, texture2D(uFoamMap, qb.yx / 1.7).r, k);
  float v = big * 0.62 + fine * 0.38, edge = 0.19 + 0.06 * c;
  // součet dvou rovnoměrných rozložení se kupí uprostřed; k okrajům se proto prahuje strměji
  float need = 0.5 + 0.40 * (1.0 - 2.0 * c);
  // tenká blána mezi bublinami je průsvitná
  float film = smoothstep(need - edge, need + edge, v) * mix(0.35 + 0.65 * fine, 1.0, c);
  // řídká pěna je tenká a na okraji se rozpustí; z dálky z ní zbude jen světlejší voda s většími chomáči
  film *= smoothstep(0.0, 0.42, c);
  float clots = n(p * 0.21) * 0.6 + n(p.yx * 0.53) * 0.4;
  return mix(film, pow(c, 1.25) * 0.85 * smoothstep(0.62 - c, 1.08 - 0.6 * c, clots + 0.25), smoothstep(50.0, 220.0, dist)) * smoothstep(0.0, 0.08, c);
}

/** jiskření odlesků pod rozlišením pixelu; velikost jisker roste se vzdáleností, průměr zůstává kolem 1 */
float sparkle(vec2 p, float dist) {
  float level = max(0.0, log2(dist / 14.0)), l = floor(level), sum = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 q = p * 7.0 / exp2(l + float(i));
    float k = n(q + uTime * vec2(1.3, 0.7)) * n(mat2(0.8, -0.6, 0.6, 0.8) * q * 1.31 - uTime * vec2(0.9, 1.6) + 5.0);
    sum += (i == 0 ? 1.0 - (level - l) : level - l) * smoothstep(0.16, 0.62, k);
  }
  return 0.25 + 3.0 * sum;
}

/** převrácená délka odraženého paprsku: blízká loď se zrcadlí ostře, protější břeh se ve vlnkách protáhne */
float nearness(vec3 r, float len) {
  vec4 c = uMirrorMatrix * vec4(vW + r * len, 1.0);
  vec2 uv = clamp(c.xy / max(c.w, 0.01), 0.002, 0.998);
  vec4 q = uMirrorBack * vec4(uv, textureLod(uMirrorDepth, uv, 0.0).r, 1.0);
  return 1.0 / clamp(distance(q.xyz / q.w, vW), 0.6, REACH);
}

vec3 mirrorAt(vec3 r, float reach, float lod) {
  // po uvolnění zrcadla přijde odpověď dotazu o snímek dva později: do té doby obloha místo prázdné textury
  if (uMirrorInfo.x < 0.5) {
    vec3 open = ambientLightColor;
#if NUM_HEMI_LIGHTS > 0
    open += hemisphereLights[0].skyColor;
#endif
    return open * RECIPROCAL_PI;
  }
  vec4 c = uMirrorMatrix * vec4(vW + r * reach, 1.0);
  vec2 uv = clamp(c.xy / max(c.w, 0.01), 0.002, 0.998);
  return min(textureLod(uMirror, uv, lod).rgb, mix(3.0, 30.0, uFloodNight)); // ve dne by jediné rozsvícené světlo auta udělalo rudou skvrnu
}

void main() {
  vec2 p = vW.xz;
  float dist = distance(cameraPosition, vW);
  vec3 V = (cameraPosition - vW) / dist;
  bool pond = vFoam < -1.5, gate = !pond && vFoam < -0.5, fall = vFoam > 1.001 && vFoam < 1.999;
  vec3 geo = normalize(cross(dFdx(vNear), dFdy(vNear))); // ze světových souřadnic by derivace ve 32 bitech šuměly
  if (geo.y < 0.0) geo = -geo;

  // ---- světlo ----
  float shadow = 1.0;
#if defined( CASCADES )
  shadow = getCascadeShadow();
#elif defined( USE_SHADOWMAP )
  shadow = getShadowMask();
#endif
  vec2 detail = pond ? vec2(0.0) : texture2D(uDetail, (p - uAtlas.xy) * uAtlas.zw).rg;
  vec3 L = vec3(0.0, 1.0, 0.0), sunE = vec3(0.0), skyE = ambientLightColor;
#if NUM_DIR_LIGHTS > 0
  L = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
  sunE = directionalLights[0].color * shadow * step(0.0, L.y);
#endif
#if NUM_HEMI_LIGHTS > 0
  skyE += hemisphereLights[0].skyColor;
#endif
  skyE *= 1.0 - 0.6 * detail.g;
  if (gate) {
    // vrata komory: mokré tmavé fošny
    float board = 0.75 + 0.25 * n(vec2(dot(p, vec2(3.1, 2.3)), vW.y * 0.4));
    gl_FragColor = vec4(vec3(0.050, 0.042, 0.034) * board * RECIPROCAL_PI * (skyE + sunE * max(dot(geo, L), 0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
    return;
  }

  // ---- sklon hladiny ----
  float wind = max(0.0, (uWave.z - 0.26) / 0.03);
  vec4 marks = vec4(0.0);
  vec2 mk = (p - uMarksRect.xy) * uMarksRect.zw, mb = smoothstep(vec2(0.0), vec2(0.06), mk) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - mk);
  if (!pond && mb.x * mb.y > 0.0) marks = checkedTap(uMarks, mk, 0.0) * mb.x * mb.y;
  float turb = clamp(marks.z, 0.0, 1.5);
  // poryvy běží s větrem: skvrny hladké a zčeřené vody od desítek do stovek metrů
  vec2 gp = p - uWave.xy * 0.8;
  float gust = n(gp * 0.0071 + 31.0) * 0.45 + n(mat2(0.8, -0.6, 0.6, 0.8) * gp * 0.023) * 0.33 + n(gp.yx * 0.071 + 17.0) * 0.22;
  float amp = mix(0.32, 1.5, smoothstep(0.3, 0.7, gust)) * (1.0 - 0.55 * detail.g) * (pond ? 0.6 : 1.0) * (1.0 - 0.45 * min(turb, 1.0));
  vec3 w = waveTap(uWaves0, p, vec2(1.0, 0.0), ${f(WAVE_TILES[0])}, 0.72)
         + waveTap(uWaves0, p + 11.3, vec2(0.9394, 0.3429), ${f(WAVE_TILES[0] * 1.43)}, 0.72)
         + waveTap(uWaves1, p, vec2(0.9689, -0.2474), ${f(WAVE_TILES[1])}, 0.72)
         + waveTap(uWaves1, p + 5.7, vec2(0.9801, 0.1987), ${f(WAVE_TILES[1] * 1.57)}, 0.72)
         + waveTap(uWaves2, p, vec2(0.9950, 0.0998), ${f(WAVE_TILES[2])}, 1.0);
  // nejdrobnější vlnky jen u hladiny, dál by zanikly
  float close = 1.0 - smoothstep(4.0, 26.0, dist);
  if (close > 0.0) w += waveTap(uWaves0, p + 3.9, vec2(0.9211, -0.3894), 1.13, 0.55 * close);
  vec2 slope = w.xy * amp;
  // vlnky pod rozlišením textury: drobné kapilární vlnky zblízka rozmažou odraz jen nepatrně
  float var = 0.5 * w.z * amp * amp + (0.00012 + 0.00022 * wind) * amp;

  // proud: víry a hladké „hřiby“ unášené po řece, pod jezem a za pilíři silnější
  if (!pond) {
    float t = uTime / 9.0, a = fract(t), b = fract(t + 0.5), k = abs(2.0 * a - 1.0), e = 0.35;
    vec2 qa = p - vFlow.yz * a * 4.0 + floor(t) * 3.7, qb = p - vFlow.yz * b * 4.0 + floor(t + 0.5) * 5.3 + 60.0;
    #define EDDY(o) mix(n((qa + o) * 0.42) + 0.5 * n((qa + o).yx * 1.13), n((qb + o) * 0.42) + 0.5 * n((qb + o).yx * 1.13), k)
    float e0 = EDDY(vec2(0.0));
    vec2 eddy = vec2(EDDY(vec2(e, 0.0)), EDDY(vec2(0.0, e))) - e0;
    float near = 1.0 / (1.0 + dist * dist * 0.00003), power = 0.13 + 0.8 * turb;
    slope += eddy * power * near;
    var += power * power * 0.022 * (1.0 - near * near);
    slope += marks.xy * near;
    var += dot(marks.xy, marks.xy) * 0.5 * (1.0 - near);
  }
  float foam = marks.w * 0.95;
  if (vFoam == 0.0 && dist < 520.0) {
    vec3 wake = boatWake(uWakeA, uRectA, p) + boatWake(uWakeB, uRectB, p);
    slope += wake.xy;
    foam = max(foam, wake.z);
    if (dist < 60.0) { vec3 swim = swimRipples(p) * (1.0 - smoothstep(35.0, 60.0, dist)); slope += swim.xy; foam = max(foam, swim.z); }
  }
  if (uRain > 0.01) {
    float near = 1.0 - smoothstep(12.0, 34.0, dist), wide = 1.0 - smoothstep(30.0, 80.0, dist);
    // pod mostem neprší: do hladiny tam kapky nepadají, jen u kraje je zanese vítr
    float open = wide > 0.0 ? 1.0 - roofDry(vW) : 1.0;
    if (near * open > 0.0) slope += near * open * (rainRing(p, 0.31, 95.0, 1.0) + rainRing(p + 7.7, 0.23, 95.0, 5.0) + rainRing(p.yx + 3.1, 0.43, 80.0, 9.0).yx);
    // větší kapky dělají širší kroužky, ty jsou vidět i z mostu
    if (wide * open > 0.0) slope += wide * open * (rainRing(p + 1.9, 0.95, 38.0, 13.0) + rainRing(p.yx + 5.3, 1.35, 27.0, 17.0).yx) * 0.8;
    var += uRain * open * (0.0025 + 0.006 * (1.0 - near));
  }
  // bílé čepičky na hřebenech, jen za silného větru
  if (uWave.w > 0.0 && !pond) {
    vec2 wq = vec2(dot(gp, uWaveDir), dot(gp, vec2(-uWaveDir.y, uWaveDir.x)));
    float ridge = 1.0 - abs(2.0 * n(wq * vec2(0.42, 0.14)) - 1.0), patchy = n(wq * vec2(0.19, 0.31) + 9.0) * 0.7 + n(wq * 1.9) * 0.3;
    foam = max(foam, 0.7 * uWave.w * (1.0 - detail.g) * smoothstep(0.84, 0.97, ridge) * smoothstep(0.6 - 0.14 * uWave.w, 0.8 - 0.14 * uWave.w, patchy));
  }

  // ---- přepad jezu ----
  float wall = 0.0, white, seam = 0.0, froth = 1.0;
  if (vFoam > 1.0) {
    float fallT = clamp(vFoam - 1.0, 0.0, 1.0), tail = clamp(vFoam - 2.0, 0.0, 1.0);
    float torn = weirStrands(vWeir, fallT), foot = weirFoot(vWeir.x, fallT, tail);
    if (fall) {
      // voda se přes hranu ohne plynule a u paty zase přejde do roviny, jinak by lomy sítě kreslily rovné čáry
      wall = 1.0;
      float bend = smoothstep(0.0, 0.35, fallT) * (1.0 - smoothstep(0.72, 1.0, fallT));
      vec2 side = normalize(vec2(-geo.z, geo.x) + 1e-5);
      geo = normalize(mix(vec3(0.0, 1.0, 0.0), geo, bend));
      slope = mix(slope, slope * 0.35 + side * (torn - 0.4) * 0.45, bend);
    }
    foam = max(min(foam, 0.8) * step(1.0, fallT), foot);
    // stejný vzor z obou stran paty, čára mezi přepadem a pěnou tak není vidět
    white = max(torn * (1.0 - smoothstep(0.0, 0.16, tail)), lace(p, clamp(foam, 0.0, 1.0), dist));
    // v samé patě kryje pěna úplně z obou stran, voda spádu a řeky mají jiný tón a jejich hrana by prosvítala jako šedá linka
    float torn2 = texture2D(uFoamMap, p / 1.3).r * 0.6 + texture2D(uFoamMap, p.yx / 0.47).r * 0.4;
    seam = smoothstep(torn2 - 0.12, torn2 + 0.12, 1.15 * (fallT < 1.0 ? (fallT - 0.86) / 0.14 : 1.0 - tail / 0.06));
    froth = 1.0 - 0.3 * seam * (1.0 - torn2);
  } else white = lace(p, clamp(foam, 0.0, 1.0), dist);

  // ---- odraz: 8 sklonů z rozdělení, kterým pixel vidí hladinu ----
  float len = length(slope);
  slope *= min(1.0, 0.7 / max(len, 0.001));
  var = clamp(var, 0.00002, 0.06);
  float sigma = sqrt(var), NV = 0.0, sumW = 0.0, sumF = 0.0;
  vec2 along = V.xz / max(length(V.xz), 0.001), across = vec2(-along.y, along.x);
  vec3 seen = vec3(0.0);
  // rozestup vzorků v pixelech zrcadlového obrazu určí mipmapu, jednotlivé odrazy tak nejsou vidět
  vec3 flat0 = vec3(-V.x, V.y, -V.z), tilted = reflect(-V, normalize(vec3(-slope.x, 1.0, -slope.y)));
  tilted.y = max(abs(tilted.y), 0.004);
  float reach = 4.0 / (nearness(flat0, 1.0) + nearness(tilted, 4.0) + nearness(normalize(flat0 + vec3(0.0, sigma * 1.2, 0.0)), 14.0) + nearness(tilted, 60.0));
  float spread = 0.9 * sigma * reach / (reach + dist) * uMirrorInfo.z * uMirrorInfo.y * 0.5;
  float lod = clamp(log2(max(1.0, spread)), 0.0, 6.0);
  for (int i = 0; i < 8; i++) {
    float z = i < 4 ? (i == 0 ? -1.53 : i == 1 ? -0.89 : i == 2 ? -0.49 : -0.16) : (i == 4 ? 0.16 : i == 5 ? 0.49 : i == 6 ? 0.89 : 1.53);
    float x = mod(float(i) * 3.0 + 1.0, 8.0) / 3.5 - 1.0;
    vec2 s = slope + sigma * (along * z + across * x * 1.2);
    vec3 N = normalize(vec3(-s.x, 1.0, -s.y));
    if (fall) N = normalize(geo + vec3(-s.x, 0.0, -s.y));
    float nv = dot(N, V), weight = max(nv, 0.0) + 0.0005;
    nv = max(nv, 0.0);
    float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
    vec3 R = reflect(-V, N);
    // paprsek mířící do vody se odrazí ještě jednou o sousední vlnu
    R.y = max(abs(R.y), 0.004);
    seen += weight * F * mirrorAt(normalize(R), reach, lod);
    sumF += weight * F; sumW += weight;
  }
  vec3 refl = seen / sumW;
  float fres = sumF / sumW;

  // ---- lampy na nábřeží: v obraze mají jas jen pro oko, ve vodě z nich zbydou dlouhé zlaté pruhy (lampGlitter.ts) ----
  if (vFoam == 0.0 && uRiverLamp > 0.01) {
    vec2 off = p - cameraPosition.xz; // od skutečné kamery: mapa se přepočítá až po metru pohybu a pruhy by se nakláněly
    float d = length(off), dip = V.y / max(length(V.xz), 0.05), turn = atan(off.y, off.x + 0.00001) * 0.15915494, row = log2(1.0 + d) / ${GLITTER_RANGE.toFixed(1)};
    // příčný sklon vlny ukáže lampu o kus vedle: nejvíc pod kamerou, u břehu skoro vůbec
    float bend = min(dip + 0.03, 0.6) * 0.115, tilt = dot(slope, across);
    vec4 glitter = vec4(0.0);
    for (int i = 0; i < 5; i++) {
      float z = 0.8 * float(i - 2);
      glitter += (i == 2 ? 0.34 : i == 1 || i == 3 ? 0.23 : 0.10) * texture2D(uRiverGlitter, vec2(turn + (tilt + sigma * z) * bend, row));
    }
    // svítí jen plošky skloněné k lampě; v dálce se jejich podíl zprůměruje
    // Z nábřeží stačí odhad směru k lampě. Z výšky by potlačil i zrcadlový
    // odraz, pro který je sklon nulový. Mapa zná skutečnou výšku i vzdálenost lampy.
    vec3 gold = glitter.rgb;
    float needed = 0.5 * glitter.a / max(glitter.r, 0.0001) - 0.25;
    float spreadUp = var + 0.0012, miss = dot(slope, along) - mix(max(0.0, 0.5 * (dip - 0.04)), needed, smoothstep(15.0, 60.0, -vNear.y));
    gold *= exp(-miss * miss / (2.0 * spreadUp)) * min(2.6, sqrt((spreadUp + 0.006) / spreadUp)) * uRiverLamp * fres * 3.2;
    refl += gold / (1.0 + 0.9 * max(gold.r, max(gold.g, gold.b)));
  }

  // ---- odlesk Slunce nebo Měsíce: hustota sklonů, které ho pošlou do oka (Cox a Munk) ----
  vec3 H = normalize(V + L);
  if (H.y > 0.05 && L.y > 0.0) {
    vec2 hs = -H.xz / H.y - slope;
    float v2 = var * 0.7 + 0.0003, pdf = exp(-min(dot(hs, hs) / (2.0 * v2), 40.0)) / (2.0 * PI * v2);
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
    vec3 glint = sunE * F * pdf / (4.0 * pow(H.y, 4.0) * max(V.y, 0.06)) * (1.0 - wall) * sparkle(p, dist) * uSunVis;
    // jas se plynule omezí, jinak by záře (bloom) z odlesku přetekla přes půl řeky
    refl += glint * 5.0 / (5.0 + max(glint.r, max(glint.g, glint.b)));
  }

  // ---- tělo vody: kalná zelenohnědá, u břehu prosvítá dno ----
  float depth = pond ? 1.6 : texture2D(uDepth, (p - uDepthRect.xy) * uDepthRect.zw).r * ${f(DEPTH_MAX)};
  float refrY = sqrt(1.0 - (1.0 - V.y * V.y) / 1.777);
  vec3 through = exp(-vec3(1.55, 1.15, 1.75) * depth * (1.0 + 1.0 / refrY) * 0.62);
  // z dálky je pod vodou jen hrubý model krajiny s namalovanou řekou, ten prosvítat nesmí
  through *= 1.0 - smoothstep(120.0, 420.0, dist);
  vec3 down = skyE + sunE * max(L.y, 0.0);
  // ve vlnách proti světlu prosvítá zelenější tón
  float glow = max(0.0, dot(normalize(slope + 1e-5), -L.xz)) * min(1.0, len * 3.0) * (1.0 - V.y);
  vec3 murk = vec3(0.078, 0.094, 0.052) + vec3(0.020, 0.042, 0.014) * glow + vec3(0.05, 0.06, 0.05) * min(turb, 1.0) * 0.6;
  // tenká vrstva na přepadu: voda je tmavší, dno pod ní není
  murk = mix(murk, vec3(0.074, 0.088, 0.052), 0.7 * wall);
  through *= 1.0 - wall;
  vec3 body = murk * RECIPROCAL_PI * down * (1.0 - through);
  float T = dot(through, vec3(0.333)) * (1.0 - fres);
  vec3 col = refl + (1.0 - fres) * body;
  float alpha = 1.0 - T;
  col /= max(alpha, 0.02);

  // ---- pěna ----
  vec3 bubbles = vec3(0.70, 0.71, 0.69) * froth * RECIPROCAL_PI * (skyE + sunE * (0.35 + 0.65 * max(dot(normalize(vec3(-slope.x, 1.0, -slope.y)), L), 0.0)));
  float cover = max(clamp(white, 0.0, 1.0) * 0.92, seam);
  col = mix(col, bubbles, cover);
  alpha = mix(alpha, 1.0, cover);
  // pod jezem leží na hladině jen pěna; vlastní voda pásu by na jeho konci kreslila rovnou hranu
  if (vFoam >= 1.999) { col = bubbles; alpha = cover; }
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
