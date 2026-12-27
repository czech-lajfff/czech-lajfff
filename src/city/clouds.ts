// Oblačnost na obloze: šum se stejně častými hodnotami (podíl plochy nad prahem = pokrytí oblohy z dat) a hustota mraku
// ve směru pohledu. Stejný výpočet má shader oblohy (CLOUD_GLSL) i zakrytí Slunce na CPU.
import { mulberry32, smoothstep } from '../core/util';

export const CLOUD_SIZE = 256;
/** výška základny mraků a strana opakujícího se vzoru v metrech */
export const CLOUD_BASE = 1800, CLOUD_TILE = 9000;
/** nejnižší sklon paprsku (zakřivení vrstvy u obzoru), polovina měkkého okraje, síla drobných okrajů */
export const BEND = 0.06, EDGE = 0.09, DETAIL = 0.16, DETAIL_FREQ = 5;
const REACH = EDGE + DETAIL / 2;


/** opakovatelný fraktální šum 0–255 s rovnoměrným rozdělením hodnot */
export function cloudNoise(size = CLOUD_SIZE, seed = 7): Uint8Array {
  const rnd = mulberry32(seed);
  const v = new Float32Array(size * size);
  let amp = 1;
  for (let cells = 4; cells <= size / 4; cells *= 2, amp *= 0.5) {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    const step = cells / size;
    for (let y = 0; y < size; y++) {
      const gy = y * step, y0 = Math.floor(gy), fy = smoothstep(0, 1, gy - y0), r0 = y0 * cells, r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const gx = x * step, x0 = Math.floor(gx), x1 = (x0 + 1) % cells, fx = smoothstep(0, 1, gx - x0);
        const a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * fx, b = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * fx;
        v[y * size + x] += (a + (b - a) * fy) * amp;
      }
    }
  }
  // vyrovnání histogramu: pořadí hodnoty místo hodnoty
  const bins = new Uint32Array(4096);
  const bin = (x: number) => Math.min(4095, Math.floor(x * 2048));
  for (const x of v) bins[bin(x)]++;
  for (let i = 1; i < bins.length; i++) bins[i] += bins[i - 1];
  const out = new Uint8Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = Math.round((bins[bin(v[i])] / v.length) * 255);
  return out;
}

/** práh šumu pro pokrytí oblohy 0–1 (na krajích posunutý, aby 0 = bez mraků a 1 = bez mezer) */
export function cloudThreshold(cover: number): number {
  return 1 - cover + REACH * (1 - 2 * cover) ** 7;
}

function tex(n: Uint8Array, u: number, v: number): number {
  const s = Math.sqrt(n.length);
  const x = (u - Math.floor(u)) * s - 0.5, y = (v - Math.floor(v)) * s - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (i: number, j: number) => n[((j + s) % s) * s + ((i + s) % s)] / 255;
  const a = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx, b = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return a * (1 - fy) + b * fy;
}

/** hustota mraku 0–1 v bodě vzoru */
export function cloudDensity(n: Uint8Array, u: number, v: number, cover: number): number {
  const th = cloudThreshold(cover);
  return smoothstep(th - EDGE, th + EDGE, tex(n, u, v) + (tex(n, u * DETAIL_FREQ, v * DETAIL_FREQ) - 0.5) * DETAIL);
}

/** místo vzoru, kam míří paprsek (dx, dy, dz) z kamery; `ox`, `oz` = posun mraků větrem v metrech */
export function cloudUv(cam: { x: number; y: number; z: number }, dx: number, dy: number, dz: number, ox: number, oz: number): [number, number] {
  const k = Math.max(400, CLOUD_BASE - cam.y) / (Math.max(0, dy) + BEND);
  return [(cam.x + dx * k - ox) / CLOUD_TILE, (cam.z + dz * k - oz) / CLOUD_TILE];
}

/** rychlost mraků v m/s z větru u země (ve výšce základny fouká zhruba dvakrát víc) */
export const cloudSpeed = (ground: number): number => 2 + ground * 1.8;

/** Ultra: mezi těmito prahy přibývá na okrajích mraků světlo Slunce; pod prvním (sníh, déšť) žádné, v oblačnu slabé. Bez něj má okraj nejvýš OVERCAST_EDGE násobek jasu spodku */
export const LIT_COVER = [0.1, 0.4] as const, OVERCAST_EDGE = 1.12;

/** GLSL: cloudAt(směr, vec2 vystup) = hustota a tloušťka; uniformy uCloudTex, uCover (práh), uCloudCam (xz bez posunu, výška) */
export const CLOUD_GLSL = `
  uniform sampler2D uCloudTex; uniform float uCover; uniform vec3 uCloudCam;
  vec2 cloudAt(vec3 d){
    vec2 uv = (uCloudCam.xz + d.xz * uCloudCam.y / (max(d.y, 0.0) + ${BEND})) / ${CLOUD_TILE.toFixed(1)};
    float v = texture2D(uCloudTex, uv).r + (texture2D(uCloudTex, uv * ${DETAIL_FREQ.toFixed(1)}).r - 0.5) * ${DETAIL};
    return vec2(smoothstep(uCover - ${EDGE}, uCover + ${EDGE}, v), smoothstep(uCover - ${EDGE}, uCover + 0.95, v));
  }`;

/** tloušťka kupy v metrech a počet vrstev, kterými paprsek v Ultra projde */
export const DEEP_HEIGHT = 650, DEEP_STEPS = 44;

/**
 * GLSL jen pro Ultra: kupy s výškou. Paprsek projde vrstvou nad základnou a v každé výšce se ptá stejného šumu jako
 * `cloudAt`, jen s prahem, který s výškou roste. Stejný je tedy základní šum; kotouč Slunce kryje výsledek
 * `deepClouds` a přímé světlo podle téhož vzorce tlumí `sunCover` v render/ultraClouds.ts (při změně uprav obojí).
 * deepClouds(směr, směr světla) = světlo 0–1, prosvícení okraje, krytí; vyžaduje CLOUD_GLSL a uCloudIsles.
 */
export const DEEP_CLOUD_GLSL = `
  uniform sampler2D uCloudIsles;
  float cloudField(vec2 uv, float high, float lod){
    // r = vzor mraků jako uCloudTex, g = hladina, na které se ostrůvek spojí s velkým mrakem, i s okolím ostrůvku;
    // jinde je g nad vzorem, takže velký mrak zůstává celý (render/ultraClouds.ts)
    vec2 field = textureLod(uCloudIsles, uv, lod).rg;
    float core = field.r - uCover;
    if (core < -0.18) return 0.0; // tady drobný šum mrak přidat nemůže
    // osamělý ostrůvek 0–1: řídký, nízký a s roztřepeným okrajem; plná výška a hustota by z něj udělaly hladké vejce
    float small = smoothstep(-0.03, 0.08, uCover - field.g), torn = small * smoothstep(-0.1, -0.02, core);
    float v = core + (textureLod(uCloudTex, uv * ${DETAIL_FREQ.toFixed(1)} + vec2(0.3, -0.3) * high * small, lod + 2.3).r - 0.5) * (${DETAIL} + 0.4 * torn)
      + (textureLod(uCloudTex, uv * 17.0 + high * 0.21, lod + 4.1).r - 0.5) * (0.09 * high + 0.2 * torn);
    // zaoblený vršek: s výškou zbývá jen jádro kupy
    return smoothstep(-0.05, ${(EDGE * 0.85).toFixed(3)} + 0.25 * small, v - 0.4 * small * max(0.0, field.r - field.g) - (0.3 + 1.5 * small) * high * high) * (1.0 - 0.75 * small);
  }
  vec3 deepClouds(vec3 d, vec3 sun){
    float slope = 1.0 / (max(d.y, 0.0) + ${BEND}), lod = max(0.0, log2(uCloudCam.y * slope * slope * 0.00004));
    vec2 toSun = sun.xz / max(length(sun.xz), 1e-4) * min(length(sun.xz) / max(sun.y, 0.12), 3.0);
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float through = 1.0, light = 0.0, rim = 0.0, sum = 0.0;
    for (int i = 0; i < ${DEEP_STEPS}; i++) {
      // posun začátku bod od bodu rozbije vodorovné pruhy mraků nízko nad obzorem
      float high = (float(i) + jitter) / ${DEEP_STEPS}.0;
      vec2 at = uCloudCam.xz + d.xz * (uCloudCam.y + high * ${DEEP_HEIGHT.toFixed(1)}) * slope;
      float m = cloudField(at / ${CLOUD_TILE.toFixed(1)}, high, lod);
      if (m < 0.01) continue;
      // kolik mraku leží mezi tímto místem a světlem
      float over = 0.0;
      for (int k = 1; k <= 3; k++) {
        float up = high + float(k * k) * 0.09;
        if (up < 1.0) over += cloudField((at + toSun * float(k * k) * ${(0.09 * DEEP_HEIGHT).toFixed(1)}) / ${CLOUD_TILE.toFixed(1)}, up, lod);
      }
      float take = through * (1.0 - exp(-m * 0.55 * min(slope, 3.0) * 0.37));
      light += take * (exp(-over * 1.25) * 0.78 + 0.22 * high);
      rim += take * exp(-over * 1.6) * (1.0 - m);
      sum += take;
      through -= take;
      if (through < 0.03) break;
    }
    return vec3(light / max(sum, 1e-3), rim, smoothstep(0.02, 0.8, 1.0 - through));
  }`;
