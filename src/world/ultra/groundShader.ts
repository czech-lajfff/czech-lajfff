// Země Ultra (docs/ULTRA-POVRCHY.md): kostky, mozaika, dlaždice, asfalt, koleje a poklopy s hloubkou.
// Síť silnic ani terénu se nemění. Vzor kamenů počítá shader (každý kámen má vlastní velikost, sklon a odstín, takže se
// nic neopakuje), textury dodávají jen zrno. Pohled zblízka prochází výškovou mapou, dál se vzor průměruje podél pohledu.
import { CONTINUOUS_CURB, COPING, COPING_TONE, KIND, RAIL_BED_ONLY, PLATFORM_TILES, SMOOTH_WALL } from '../../roads/roadGeometry';
import { GROUND_MATERIAL } from '../groundMaterialMask';
import { nightOnly } from '../nightVariant';
import { mudCommon, roadSnow, snowCommon, snowRelief, snowRough, terrainSnow } from './snowShader';

/** pořadí vrstev v poli textur */
export const GROUND_SURFACES = ['asphalt', 'stone', 'concrete', 'gravel', 'grass', 'litter'] as const;
const L = Object.fromEntries(GROUND_SURFACES.map((n, i) => [n, `${i}.0`])) as Record<(typeof GROUND_SURFACES)[number], string>;

/** skutečný trávník je tmavší a méně sytý než barva zeleně v mapě */
export const TURF = 'vec3(0.62, 0.56, 0.60)';

/** vzory dlažby pro ugStone */
const P = { rows: 0, arcs: 1, mosaic: 2, slabs: 3, tiles: 4, concrete: 5, small: 6 };

const common = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uGnd; // jediné pole: vrstvy barev (sRGB), za nimi normály s drsností
// výsledek: normála ve světě, drsnost (−1 = nic), podíl přímého slunce, zastínění spár, kov, vodní film
vec3 gN = vec3(0.0, 1.0, 0.0); float gRough = -1.0, gSun = 1.0, gCav = 1.0, gMetal = 0.0, gFilm = 1.0, gHollow = 0.0, gPond = 0.0; // gPond: oprava podílu vody ve spárách, když pixel zabere víc kamenů
// podíl reliéfu, který lampy ještě nakreslí: zkosená hrana desky má 6 mm, v širším pixelu by svítily jen náhodné body
float gEdge = 1.0;
float gPave = 0.0; // průměrná odrazivost chodníku nebo náměstí pro noční strop (ugPaveTame); 0 = vozovka a zeleň
float gPaint = 0.0; // jaký díl odraženého světla vrací bílý nátěr (přechod, čáry); 0 = žádný
float gSoft = 0.0; vec2 gSoil = vec2(0.0); // rozmáčená zem: podíl hlíny a poloha
vec2 gGx, gGy; float gMinor, gMajor; vec2 gAxis;
mat2 gToWorld = mat2(1.0); // sloupce = směr osy x a y vzoru ve světě
vec3 gEye; float gDist;
float ugH(ivec2 c) {
  uint n = uint(c.x) * 1597334673u ^ uint(c.y) * 3812015801u;
  n = (n ^ (n >> 15)) * 2246822519u; n = (n ^ (n >> 13)) * 3266489917u;
  return float((n ^ (n >> 16)) >> 8) / 16777215.0;
}
float ugNoise(vec2 p) {
  vec2 i = floor(p), f = p - i; ivec2 c = ivec2(i); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ugH(c), ugH(c + ivec2(1, 0)), f.x), mix(ugH(c + ivec2(0, 1)), ugH(c + ivec2(1)), f.x), f.y);
}
vec3 ugLinear(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
vec3 ugA(float layer, vec2 p, float size) { return ugLinear(textureGrad(uGnd, vec3(p / size, layer), gGx / size, gGy / size).rgb); }
vec3 ugB(float layer, vec2 p, float size) { return textureGrad(uGnd, vec3(p / size, layer + ${GROUND_SURFACES.length}.0), gGx / size, gGy / size).rgb; }
vec3 ugTint(float layer, vec2 p, float size) { return ugA(layer, p, size) / max(ugLinear(textureLod(uGnd, vec3(0.5, 0.5, layer), 12.0).rgb), vec3(0.02)); }
float ugLine(float d, float w, float aa) { return 1.0 - smoothstep(w - aa, w + aa, abs(d)); }
// podíl pixelu šířky aa, který zakryje pruh od -w do w: úzký pruh s dálkou slábne, ale nerozšíří se ani se nerozpadne na body
float ugCover(float d, float w, float aa) { return (clamp(d + 0.5 * aa, -w, w) - clamp(d - 0.5 * aa, -w, w)) / aa; }

// totéž pro řadu pruhů po s metrech: přesný podíl pixelu šířky f, který zakryjí spáry od -g do g
float ugLines(float x, float s, float g, float f) { float a = x - 0.5 * f, b = x + 0.5 * f, i = floor(a / s + 0.5), j = floor(b / s + 0.5); return ((j - i) * 2.0 * g + clamp(b - j * s, -g, g) - clamp(a - i * s, -g, g)) / f; }

/** jeden kámen: výška 0–1, sklon výšky na metr, vzdálenost ke hraně */
vec4 ugBlock(vec2 f, vec2 h2, float r, float soft) {
  vec2 a = abs(f) - h2 + r, m = max(a, 0.0);
  float l = length(m), d = l + min(max(a.x, a.y), 0.0) - r;
  vec2 g = (l > 1e-5 ? m / l : a.x > a.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) * sign(f);
  float t = clamp(-d / soft, 0.0, 1.0);
  return vec4(t * (2.0 - t), -g * (t < 1.0 && t > 0.0 ? 2.0 * (1.0 - t) / soft : 0.0), d);
}
/** řady kamenů s posunutými spárami; id = číslo kamene */
vec4 ugRows(vec2 p, vec2 s, float jit, float gap, float r, float soft, bool bond, out ivec2 id) {
  float y = p.y / s.y, row = floor(y);
  float x = p.x / s.x + (bond ? 0.5 * mod(row, 2.0) : 0.0) + jit * ugH(ivec2(int(row), 911)), i = floor(x);
  // spára i a i + 1; bod za posunutou spárou patří sousedovi
  float j0 = jit * (ugH(ivec2(int(i), int(row))) - 0.5), j1 = jit * (ugH(ivec2(int(i) + 1, int(row))) - 0.5);
  float go = x < i + j0 ? -1.0 : x > i + 1.0 + j1 ? 1.0 : 0.0, jl = j0, jr = j1;
  if (go != 0.0) { float other = jit * (ugH(ivec2(int(i) + (go < 0.0 ? -1 : 2), int(row))) - 0.5); jl = go < 0.0 ? other : j1; jr = go < 0.0 ? j0 : other; i += go; }
  id = ivec2(int(i), int(row));
  vec2 f = vec2((x - i - 0.5 - 0.5 * (jl + jr)) * s.x, (y - row - 0.5) * s.y);
  vec2 h2 = vec2(0.5 * (1.0 + jr - jl) * s.x - gap, 0.5 * s.y - gap * (jit > 0.0 ? 0.6 + 0.9 * ugH(id + ivec2(37, 5)) : 1.0));
  return ugBlock(f, h2, r, soft);
}
/** desky, dlaždice a betonové panely: rozměr a polovina spáry */
vec3 ugSlab(int mode) { return mode == ${P.slabs} ? vec3(1.2, 0.6, 0.0035) : mode == ${P.tiles} ? vec3(0.3, 0.3, 0.0025) : vec3(1.5, 1.5, 0.006); }
/** podíl spár v pixelu u velkých desek; na šířku i na výšku vzoru zvlášť, aby se úzká spára s dálkou jen zeslabila */
float ugJoints(vec2 p, int mode) {
  vec3 d = ugSlab(mode); vec2 f = max(abs(gGx) + abs(gGy), vec2(0.0005));
  float row = floor(p.y / d.y), bond = mode == ${P.slabs} ? 0.5 * d.x : 0.0;
  float own = ugLines(p.x + bond * mod(row, 2.0), d.x, d.z, f.x), both = 0.5 * (ugLines(p.x, d.x, d.z, f.x) + ugLines(p.x + bond, d.x, d.z, f.x));
  float across = mix(own, both, smoothstep(0.5, 1.0, f.y / d.y)), along = ugLines(p.y, d.y, d.z, f.y);
  return across + along - across * along;
}
/** vzor dlažby v metrech; výška v metrech pod horní rovinou, gradient bezrozměrný */
vec4 ugStone(vec2 p, int mode, out ivec2 id) {
  // rozměr kamene, rozptyl spár, spára, zaoblení, zkosení; všechny vzory jdou jediným voláním ugRows (délka překladu)
  vec2 size = vec2(0.108, 0.102); vec4 k = vec4(0.30, 0.0055, 0.018, 0.017); float depth = 0.013, tilt = 0.15; bool bond = true;
  vec2 q = p; float ca = 1.0, lean = 0.0; int col = 0;
  if (mode == ${P.arcs}) {
    // segmentové oblouky z malých kostek
    const float W = 1.45, R = 1.75;
    float c = floor(p.x / W), lx = p.x - (c + 0.5) * W, an = asin(clamp(lx / R, -1.0, 1.0)); ca = cos(an); lean = lx / (R * ca);
    q = vec2(an * R + c * 0.037, p.y + R * ca); col = int(c) * 977; size = vec2(0.104, 0.098);
  } else if (mode == ${P.rows}) { size = vec2(0.172, 0.142); k = vec4(0.34, 0.0065, 0.024, 0.024); depth = 0.017; tilt = 0.13; }
  else if (mode == ${P.mosaic}) { size = vec2(0.0602, 0.06); k = vec4(0.30, 0.0030, 0.009, 0.0075); depth = 0.0055; tilt = 0.09; bond = false; }
  else if (mode == ${P.slabs}) { size = ugSlab(mode).xy; k = vec4(0.0, ugSlab(mode).z, 0.004, 0.006); depth = 0.007; tilt = 0.008; }
  else if (mode == ${P.tiles}) { size = ugSlab(mode).xy; k = vec4(0.0, ugSlab(mode).z, 0.003, 0.006); depth = 0.006; tilt = 0.018; bond = false; }
  else if (mode == ${P.concrete}) { size = ugSlab(mode).xy; k = vec4(0.0, ugSlab(mode).z, 0.004, 0.008); depth = 0.008; tilt = 0.004; bond = false; }
  vec4 s = ugRows(q, size, k.x, k.y, k.z, k.w, bond, id);
  s.y = s.y / ca - s.z * lean; id.x += col;
  float a = ugH(id + ivec2(11, 3)) - 0.5, b = ugH(id + ivec2(5, 71)) - 0.5;
  // každý kámen je jinak vysoko a mírně nakloněný
  float lift = 0.72 + 0.28 * ugH(id + ivec2(301, 17));
  return vec4((s.x * lift - 1.0) * depth, s.yz * lift * depth + vec2(a, b) * tilt * s.x, s.w);
}
float ugSize(int mode) { return mode == ${P.rows} ? 0.14 : mode == ${P.mosaic} ? 0.06 : mode == ${P.slabs} ? 0.6 : mode == ${P.tiles} ? 0.3 : mode == ${P.concrete} ? 1.5 : 0.1; }

/** odstín kamene se střední hodnotou 1 */
vec3 ugStoneTint(int mode, ivec2 id, vec2 p) {
  float a = ugH(id), b = ugH(id + ivec2(131, 57));
  if (mode >= ${P.slabs} && mode <= ${P.concrete}) return vec3(0.9 + 0.2 * a) * mix(vec3(1.0), vec3(1.03, 1.0, 0.95), b);
  if (mode == ${P.mosaic}) return (0.82 + 0.36 * a) * mix(vec3(1.0), b < 0.12 ? vec3(1.08, 0.94, 0.88) : vec3(0.98, 1.0, 1.03), 0.8);
  vec3 hue = b < 0.18 ? vec3(1.08, 0.98, 0.90) : b < 0.5 ? vec3(0.97, 0.995, 1.03) : vec3(1.02, 1.0, 0.97);
  return hue * (0.74 + 0.52 * a);
}

// zpevněný svah (břeh u jezu, násep) nad 20°: mozaika by tam nedržela, leží na něm hrubá kamenná dlažba. Volat mimo větvení (derivace).
bool ugSteep() { vec3 n = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); return abs((vec4(n, 0.0) * viewMatrix).y) < 0.94; }
/** p a derivace vzoru; volat před povrchem */
void ugSetup(vec2 p, vec2 dx, vec2 dy) {
  gGx = dx; gGy = dy;
  float lx = length(dx), ly = length(dy);
  gAxis = lx > ly ? dx : dy; gMajor = max(lx, ly);
  gMinor = abs(dx.x * dy.y - dx.y * dy.x) / max(gMajor, 1e-6);
}
vec2 ugWorld(vec2 g) { return gToWorld * g; }
/**
 * Světlá dlažba pod lampou (l = osvětlení, albedo = průměr plochy) by skončila na plochém konci tónové křivky a spáry by zmizely.
 * Násobí se celá plocha stejně, takže poměr kamene a spáry zůstane. Tmavé kostky (0,24) se skoro nemění.
 */
float ugPaveTame(float l, float albedo) { return mix(1.0, 1.0 / (1.0 + 2.3 * max(0.0, l * albedo - 0.15)), smoothstep(0.22, 0.30, albedo)); }
/** Bílý nátěr má mírnější strop: pod lampou zůstane světlejší než chodník, ale přechod v dálce se neslije do bílé desky. */
float ugPaintTame(float l) { return 1.0 / (1.0 + 1.1 * max(0.0, l * 0.79 - 0.15)); }

/**
 * Dlažba: násobek základní barvy, zároveň nastaví normálu, drsnost, zastínění a stín ve spárách.
 * joint = barva výplně spár vůči kameni
 */
vec3 ugPave(vec2 p, int mode, float grain, vec3 joint) {
  float size = ugSize(mode), stones = 1.0 - smoothstep(0.25, 0.6, gMajor / size), near = stones;
  // Desky mají spáru proti kameni velmi úzkou: jediný vzorek na pixel by ji v dálce trefil jen občas (černé tečky).
  bool slab = mode >= ${P.slabs} && mode <= ${P.concrete}; float joints = 0.0;
  if (slab) { float gap = 2.0 * ugSlab(mode).z; near *= 1.0 - smoothstep(0.6 * gap, 2.0 * gap, gMajor); joints = ugJoints(p, mode); }
  ivec2 id; vec2 q = p; vec4 s;
  float depth = mode == ${P.rows} ? 0.017 : mode == ${P.mosaic} ? 0.0055 : mode >= ${P.slabs} && mode <= ${P.concrete} ? 0.007 : 0.013;
  if (mode >= ${P.slabs} && mode <= ${P.concrete}) gEdge = 1.0 - smoothstep(0.003, 0.009, gMajor);
  vec3 col; vec2 grad; float hollow, pond = 0.0;
  if (near > 0.0) {
    // paralaxa: paprsek od kamery klesá výškovou mapou
    vec3 rd = normalize(gEye); vec2 dir = (transpose(gToWorld) * rd.xz) / max(-rd.y, 0.09) * depth * near;
    float t = 0.0, prev = 0.0, last = 0.0;
    for (int i = 0; i < 10; i++) {
      s = ugStone(p + dir * t, mode, id);
      float below = -t * depth - s.x;
      if (below < 0.0) { t = mix(prev, t, last / max(last - below, 1e-5)); break; }
      prev = t; last = below; t += 0.1;
    }
    q = p + dir * min(t, 1.0); s = ugStone(q, mode, id);
    // stín sousedního kamene ve spáře
    #if NUM_DIR_LIGHTS > 0
    vec3 sun = transformDirectionByInverseViewMatrix(directionalLights[0].direction, viewMatrix);
    if (sun.y > 0.02) {
      vec2 toSun = (transpose(gToWorld) * sun.xz) / max(sun.y, 0.12) * depth; ivec2 k; float occ = 0.0;
      for (int i = 1; i <= 3; i++) { float a = float(i) * 0.3; occ = max(occ, ugStone(q + toSun * a, mode, k).x - s.x - depth * a); }
      gSun = 1.0 - near * smoothstep(0.0, depth * 0.28, occ);
    }
    #endif
    hollow = clamp(-s.x / depth, 0.0, 1.0);
    grad = s.yz;
    col = mix(ugStoneTint(mode, id, q), joint, smoothstep(-0.0015, 0.0025, s.w));
  }
  if (near < 1.0) {
    // dál: průměr podél delší osy pixelu, v dálce střední hodnota
    // vzorky se střídají i napříč pixelem; voda ve spárách se průměruje až po prahu, jinak by pixel skákal mezi kaluží a kamenem
    vec3 sum = vec3(0.0); vec2 gs = vec2(0.0), across = (length(gGx) > length(gGy) ? gGy : gGx) * 0.25; float hs = 0.0, ps = 0.0, js = 0.0;
    int n = int(clamp(ceil(gMajor / (size * 0.42)), slab ? 2.0 : 4.0, 9.0));
    float w = max(gMinor * 0.6, 0.0015);
    for (int i = 0; i < n; i++) {
      ivec2 k; vec4 e = ugStone(p + gAxis * ((float(i) + 0.5) / float(n) - 0.5) + (slab ? vec2(0.0) : (i & 1) == 0 ? -across : across), mode, k);
      vec3 tint = ugStoneTint(mode, k, p);
      if (slab) { sum += tint; if (near <= 0.0 && i == n / 2) id = k; }
      else { sum += tint; js += smoothstep(-w, w, e.w); gs += e.yz; float hk = clamp(-e.x / depth, 0.0, 1.0); hs += hk; ps += smoothstep(0.30, 0.75, hk); }
    }
    // Vlny (moaré) dělá pravidelná síť spár, ne náhodné odstíny kamenů: spáry, sklon a voda proto přejdou na střední hodnoty
    // už od pěti po dva a půl pixelu na kámen (podíl spár 0,22, hloubka 0,45, voda 0,37), odstíny vydrží dál.
    float far = slab ? max(smoothstep(0.35, 0.9, gMinor / size), smoothstep(3.0, 7.0, gMajor / size) * 0.85) : max(smoothstep(0.30, 0.65, gMinor / size), smoothstep(2.0, 6.0, gMajor / size));
    float grid = slab ? far : max(smoothstep(0.20, 0.38, gMinor / size), smoothstep(0.7, 1.6, gMajor / size));
    vec3 fc = mix(sum / float(n), vec3(1.0), far); if (!slab) fc = mix(fc, joint, mix(js / float(n), 0.22, grid));
    vec2 fg = gs / float(n) * (1.0 - grid); float fh = mix(hs / float(n), 0.45, grid), fp = mix(ps / float(n), 0.37, grid);
    if (slab) {
      fc = mix(fc, joint, joints); fh = joints; fp = smoothstep(0.30, 0.75, joints);
      #if NUM_DIR_LIGHTS > 0
      if (transformDirectionByInverseViewMatrix(directionalLights[0].direction, viewMatrix).y > 0.02) gSun = min(gSun, 1.0 - 0.7 * joints * (1.0 - near));
      #endif
    }
    pond = near > 0.0 ? mix(fp, smoothstep(0.30, 0.75, hollow), near) : fp;
    col = near > 0.0 ? mix(fc, col, near) : fc; grad = near > 0.0 ? mix(fg, grad, near) : fg; hollow = near > 0.0 ? mix(fh, hollow, near) : fh;
    pond -= smoothstep(0.30, 0.75, hollow);
  }
  float layer = mode >= ${P.slabs} && mode <= ${P.concrete} ? ${L.concrete} : ${L.stone}, ts = mode >= ${P.slabs} && mode <= ${P.concrete} ? 3.0 : 1.3;
  vec2 tp = q + (stones > 0.0 ? vec2(ugH(id + ivec2(3, 9)), ugH(id + ivec2(8, 2))) * 5.0 * stones : vec2(0.0));
  vec3 nm = ugB(layer, tp, ts); float bk = 1.0 - smoothstep(0.004, 0.02, gMajor);
  col *= mix(vec3(1.0), ugTint(layer, tp, ts), grain);
  // sešlapané vršky jsou hladší než spáry
  gRough = clamp(0.60 + 0.30 * nm.z + 0.18 * hollow, 0.0, 1.0);
  gCav = 1.0 - 0.30 * hollow; gHollow = hollow; gPond = pond; gFilm = 1.0;
  gN = vec3(0.0); gN.xz = ugWorld(-grad + (nm.xy - 0.5) * 0.7 * bk * (1.0 - hollow)); gN.y = 1.0; gN = normalize(gN);
  return col;
}

/** asfalt: kamenivo ve dvou měřítkách, praskliny, skvrny a vyjeté stopy */
vec3 ugAsphalt(vec2 p, float track) {
  vec3 nm = ugB(${L.asphalt}, p, 2.7), t = ugTint(${L.asphalt}, p, 2.7) * mix(vec3(1.0), ugTint(${L.asphalt}, p.yx * 1.07 + 4.3, 9.7), 0.6);
  float cloud = ugNoise(p * 0.31) * 0.6 + ugNoise(p * 1.3 + 7.0) * 0.4;
  float fine = 1.0 - smoothstep(0.004, 0.03, gMajor);
  vec3 c = mix(vec3(1.0), t, 0.9) * (0.86 + 0.28 * cloud);
  // praskliny: lomená síť s větvením jen v popraskaných místech, vlasové až půlcentimetrové
  float zone = smoothstep(0.60, 0.74, ugNoise(p * 0.13 + 3.0)) * (1.0 - smoothstep(0.012, 0.05, gMajor)), crack = 0.0;
  if (zone > 0.0) {
    vec2 q = p * 1.35 + 0.10 * (vec2(ugNoise(p * 9.0), ugNoise(p * 9.0 + 31.0)) - 0.5) + 0.05 * (vec2(ugNoise(p * 31.0), ugNoise(p * 31.0 + 17.0)) - 0.5), qi = floor(q), qf = q - qi;
    vec2 near = vec2(0.0), nc = vec2(0.0); float best = 9.0, edge = 9.0, on = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j)); ivec2 c = ivec2(qi + o); vec2 d = o + vec2(ugH(c), ugH(c + ivec2(57, 13))) - qf;
      if (dot(d, d) < best) { best = dot(d, d); near = d; nc = qi + o; }
    }
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
      vec2 o = vec2(float(i), float(j)), cc = qi + o; if (cc == nc) continue; ivec2 c = ivec2(cc);
      vec2 d = o + vec2(ugH(c), ugH(c + ivec2(57, 13))) - qf; float e = dot(0.5 * (near + d), normalize(d - near));
      // jen část hran sítě je prasklá
      if (e < edge) { edge = e; on = step(0.52, ugH(ivec2(cc + nc) + 401)); }
    }
    float cw = 0.0012 + 0.0022 * ugNoise(p * 2.3);
    crack = zone * on * (1.0 - smoothstep(cw, cw + gMinor * 0.8 + 0.0012, edge / 1.35));
  }
  c = mix(c, vec3(0.42), crack * 0.8);
  float oil = smoothstep(0.66, 0.8, ugNoise(p * vec2(0.9, 0.9) + 60.0)) * 0.22;
  c *= 1.0 - oil; c *= 1.0 + 0.10 * track;
  gRough = mix(0.74 + 0.22 * nm.z, 0.70, track * 0.5);
  gCav = 1.0 - 0.3 * crack; gFilm = 0.85;
  gN = normalize(vec3(0.0, 1.0, 0.0) + vec3(1.0, 0.0, 1.0) * ugWorld((nm.xy - 0.5) * 1.5 * fine).xxy);
  return c;
}
/** sypký povrch */
vec3 ugGravel(vec2 p, float size, float strength) {
  vec3 nm = ugB(${L.gravel}, p, size), t = ugTint(${L.gravel}, p, size), g = vec3(dot(t, vec3(0.333)));
  float bk = 1.0 - smoothstep(0.008, 0.05, gMajor);
  gRough = 0.92; gFilm = 0.35; gCav = mix(1.0, clamp(0.55 + 0.45 * g.x, 0.4, 1.0), 0.7);
  gN = normalize(vec3(0.0, 1.0, 0.0) + vec3(1.0, 0.0, 1.0) * ugWorld((nm.xy - 0.5) * 2.2 * bk * strength).xxy);
  return mix(vec3(1.0), clamp(mix(g, t, 0.35), 0.25, 1.9), strength) * (0.88 + 0.24 * ugNoise(p * 0.4));
}
/** trávník a lesní zem: dvě měřítka přes sebe, trsy, vyšlapaná a suchá místa; leaves = podíl spadaného listí */
vec3 ugTurf(vec2 p, vec3 base, float leaves) {
  vec2 turned = vec2(p.x * 0.80 - p.y * 0.60, p.x * 0.60 + p.y * 0.80);
  vec3 a = ugTint(${L.grass}, p, 1.9), b = ugTint(${L.grass}, turned + 3.1, 4.7), nm = ugB(${L.grass}, p, 1.9);
  float lum = dot(a, vec3(0.3, 0.59, 0.11)) * 0.6 + dot(b, vec3(0.3, 0.59, 0.11)) * 0.4, bk = 1.0 - smoothstep(0.008, 0.06, gMajor);
  float tuft = ugNoise(p * 2.6) * 0.5 + ugNoise(p * 0.7 + 9.0) * 0.5, dry = smoothstep(0.55, 0.85, ugNoise(p * 0.16 + 21.0) * 0.65 + ugNoise(p * 1.1 + 2.0) * 0.35);
  base *= ${TURF};
  vec3 c = base * mix(1.0, clamp(1.0 + (lum - 1.0) * 1.35, 0.2, 2.2), 0.95) * mix(vec3(1.0), a / max(dot(a, vec3(0.333)), 0.05), 0.35) * (0.72 + 0.56 * tuft);
  c = mix(c, dot(base, vec3(0.3, 0.59, 0.11)) * vec3(1.55, 1.25, 0.55) * clamp(lum, 0.4, 1.6), dry * 0.45);
  if (leaves > 0.0) {
    vec3 l = ugA(${L.litter}, turned, 1.7), ln = ugB(${L.litter}, turned, 1.7);
    float cover = smoothstep(0.30, 0.85, leaves + 0.7 * (ugNoise(p * 0.9 + 60.0) - 0.5) + 0.35 * (ugNoise(p * 5.3 + 8.0) - 0.5) + 0.35 * (dot(l, vec3(0.333)) * 5.0 - 0.5));
    c = mix(c, mix(l * (1.0 + 0.6 * tuft), c, 0.25), cover); nm = mix(nm, ln, cover);
  }
  gRough = 0.94; gFilm = 0.22; gCav = mix(1.0, clamp(0.45 + 0.55 * lum, 0.35, 1.0), 0.55 * bk);
  gN = normalize(vec3(0.0, 1.0, 0.0) + vec3(1.0, 0.0, 1.0) * ((nm.xy - 0.5) * 1.7 * bk).xxy);
  return c;
}
/** umělý trávník: krátká vlákna a zrnka gumy, bez trsů a suchých míst; bílé čáry (line) mají jen vlákna */
vec3 ugPitch(vec2 p, vec3 base, float line) {
  vec3 nm = ugB(${L.grass}, p, 0.9);
  float lum = dot(ugTint(${L.grass}, p, 0.9), vec3(0.3, 0.59, 0.11)), bk = 1.0 - smoothstep(0.006, 0.05, gMajor), fine = 1.0 - smoothstep(0.002, 0.010, gMajor);
  float blade = clamp(1.0 + (lum - 1.0) * 0.9, 0.45, 1.6), crumb = fine * smoothstep(0.66, 0.86, ugNoise(p * 85.0));
  vec3 c = base * mix(vec3(0.90, 1.14, 0.86) * mix(1.0, blade, 0.85 * bk) * (0.93 + 0.14 * ugNoise(p * 0.35)) * (1.0 - 0.35 * crumb), vec3(mix(1.0, blade, 0.22 * bk)), line);
  gRough = 0.90; gFilm = 0.30; gCav = mix(1.0, clamp(0.5 + 0.5 * lum, 0.45, 1.0), 0.45 * bk * (1.0 - line));
  gN = normalize(vec3(0.0, 1.0, 0.0) + vec3(1.0, 0.0, 1.0) * ((nm.xy - 0.5) * 1.1 * bk).xxy);
  return c;
}
/** litinový poklop s dezénem a obrubou; d = poloha od středu */
/** mlat z barvy mapy; zelený nádech od sousedního trávníku ubere */
vec3 ugBare(vec3 c) { return vec3(c.r, min(c.g, c.r), c.b) * vec3(0.80, 0.78, 0.74); }
void ugLid(vec2 d, float cover, inout vec3 col, vec3 around) {
  if (cover <= 0.0 && length(d) > 0.45) return;
  float r = length(d), aa = max(gMinor, 0.001), fine = 1.0 - smoothstep(0.006, 0.03, gMajor);
  float seat = smoothstep(0.31, 0.318, r) * (1.0 - smoothstep(0.327, 0.335, r)), frame = smoothstep(0.327, 0.335, r) * (1.0 - smoothstep(0.38, 0.38 + aa, r));
  vec2 q = vec2(d.x + d.y, d.x - d.y) * 0.7071 / 0.047, c = abs(fract(q) - 0.5);
  float flip = mod(floor(q.x) + floor(q.y), 2.0); vec2 bar = flip > 0.5 ? c : c.yx;
  float rib = (1.0 - smoothstep(0.13, 0.20, bar.x)) * (1.0 - smoothstep(0.36, 0.43, bar.y)) * (1.0 - smoothstep(0.275, 0.28, r));
  float ring = smoothstep(0.283, 0.287, r) * (1.0 - smoothstep(0.306, 0.31, r)), top = max(rib, ring);
  vec3 iron = mix(vec3(0.040, 0.036, 0.032), vec3(0.115, 0.108, 0.100), mix(0.45, top, fine));
  iron *= 0.8 + 0.4 * ugNoise(d * 21.0);
  float inside = 1.0 - smoothstep(0.38, 0.38 + aa, r);
  iron = mix(iron, vec3(0.012), seat * fine); iron = mix(iron, vec3(0.095, 0.09, 0.084), frame);
  col = mix(col, iron, inside * cover);
  vec2 slope = vec2(0.0);
  if (fine > 0.0 && r < 0.28) { vec2 e = vec2(smoothstep(0.10, 0.165, bar.x) * (1.0 - smoothstep(0.165, 0.23, bar.x)), 0.0) * sign(fract(flip > 0.5 ? q.x : q.y) - 0.5); vec2 a = flip > 0.5 ? vec2(0.7071, 0.7071) : vec2(0.7071, -0.7071); slope = a * e.x * 0.9; }
  gN = normalize(mix(gN, normalize(vec3(ugWorld(slope), 1.0).xzy), inside * cover * step(0.5, fine)));
  gRough = mix(gRough, mix(0.62, 0.36, top), inside * cover); gMetal = max(gMetal, 0.55 * inside * cover * max(top, frame));
  gCav = mix(gCav, 1.0 - 0.5 * seat, inside * cover);
}
`;

/** kód silnic: běží na konci kreslení barvy, místo přidání nátěru; `base` = barva pásu, `paint` = nátěr */
const road = /* glsl */ `
{
  bool steep = ugSteep();
  float rd2 = length(vViewPosition);
  gDist = rd2; gEye = -(vec4(vViewPosition, 0.0) * viewMatrix).xyz;
  vec2 dwx = (vec4(-dFdx(vViewPosition), 0.0) * viewMatrix).xz, dwy = (vec4(-dFdy(vViewPosition), 0.0) * viewMatrix).xz;
  vec2 rx = dFdx(vRoad.xy), ry = dFdy(vRoad.xy);
  float det = dwx.x * dwy.y - dwy.x * dwx.y;
  bool walk = kind == ${KIND.sidewalk} || kind == ${KIND.footway} || kind == ${KIND.pedestrian};
  float core = 1.0 - smoothstep(2600.0, 3200.0, length(vRW));
  vec3 was = diffuseColor.rgb, base = roadBase, c = vec3(1.0); bool own = true;
  // směr osy u ve světě; vzor pak sleduje ulici
  vec2 ax = vec2(1.0, 0.0);
  if (abs(det) > 1e-12) ax = vec2(rx.x * dwy.y - ry.x * dwx.y, ry.x * dwx.x - rx.x * dwy.x) / det;
  float al = length(ax); ax = al > 0.05 && al < 20.0 ? ax / al : vec2(1.0, 0.0);
  gToWorld = mat2(ax, vec2(-ax.y, ax.x));
  // orientace v: podle derivace, aby se obě osy nepřeklopily
  vec2 vx = abs(det) > 1e-12 ? vec2(rx.y * dwy.y - ry.y * dwx.y, ry.y * dwx.x - rx.y * dwy.x) / det : gToWorld[1];
  if (dot(vx, gToWorld[1]) < 0.0) gToWorld[1] = -gToWorld[1];
  // povrch: 0 dlažba, 1 asfalt, 2 štěrk; mul = skvrny, vzor a záplaty
  int surf = -1, pave = 0; float grain = 0.7, wear = 0.0, gsz = 1.0, gst = 1.0; vec3 joint = vec3(0.5), mul = vec3(1.0);
  vec2 lp = vec2(u, v); mat2 inv = transpose(gToWorld); ugSetup(lp, inv * dwx, inv * dwy);
  float aaR = max(gMinor, 0.001);
  // Schod obrubníku: vozovka leží u kraje pod úrovní chodníku a paprsek pohledu narazí na líc kamene. Síť je dál rovná.
  float cUp = 0.0, cQ = 9.0, cDeep = 0.0, cSide = sign(u), cFace = 0.0, cTop = 0.0, cFade = 0.0; vec2 cMove = vec2(0.0);
  const float CURB_TOP = 0.15;
  if (kind == ${KIND.carriage} && hw - abs(u) < 2.2) {
    cFade = vMask * smoothstep(0.45, 0.6, vCurb.y) * (1.0 - smoothstep(0.05, 0.15, fu));
    cUp = 0.11 * cFade * mix(0.16, 1.0, smoothstep(1.7, 2.9, vCurb.x));
    cQ = hw - abs(u) - CURB_TOP;
    cTop = cFade * (1.0 - smoothstep(-aaR, aaR, cQ));
    if (cQ > 0.0 && cUp > 0.001) {
      vec3 rd = normalize(gEye); float down = max(-rd.y, 0.03), w = dot(rd.xz, ax) * cSide;
      float tFace = w > 1e-4 ? cQ / w : 1e3, tEnd = min(tFace, cUp / down), t = tEnd, prev = 0.0, last = 0.0; bool hit = false;
      for (int i = 1; i <= 7; i++) {
        float a = tEnd * float(i) / 7.0, q = cQ - w * a, road = cUp * (1.0 - smoothstep(0.0, 1.1, q)), over = a * down - road;
        if (over >= 0.0) { t = mix(prev, a, last / max(last + over, 1e-5)); hit = true; break; }
        prev = a; last = -over;
      }
      if (!hit && tFace <= cUp / down) { cFace = 1.0; t = tFace; }
      cMove = rd.xz * t; cDeep = t * down; cQ = max(cQ - w * t, 0.0);
      lp += vec2(dot(cMove, gToWorld[0]), dot(cMove, gToWorld[1]));
    }
  }
  bool drive = kind == ${KIND.carriage} || kind == ${KIND.nonAsphalt} || kind == ${KIND.tram} || kind == ${KIND.zebra} || kind == ${KIND.stopline} || kind == ${KIND.arrow};
  bool grass = kind == ${KIND.tram} && (code & 1) != 0, ballast = kind == ${KIND.tram} && (code & 64) != 0; float track = 0.0;
  if (drive) {
    float edgeD = hw - abs(u), lw = 2.0 * hw / float(max(1, (code & 7)));
    track = kind == ${KIND.carriage} ? 1.0 - smoothstep(0.12, 0.42, abs(abs(mod(u + hw, lw) - lw * 0.5) - 0.78)) : 0.0;
    vec3 worn = was / max(base, vec3(0.01)); // záplaty, spáry a pražce z běžného shaderu
    if (grass) own = false;
    else if (ballast) { surf = 2; gsz = 1.5; mul = worn; }
    else if (settSurface) {
      surf = 0; pave = ${P.rows}; grain = 0.75; joint = vec3(0.62, 0.57, 0.48);
      mul = vec3((0.84 + 0.32 * (ugNoise(vRW * 0.35) * 0.6 + ugNoise(vRW * 1.7) * 0.4)) * (1.0 + 0.10 * track));
    } else { surf = 1; wear = track; if (kind == ${KIND.carriage}) mul = worn; }
    // prach a voda u obrubníku
    if (kind == ${KIND.carriage}) mul *= 1.0 - 0.30 * (1.0 - smoothstep(0.05, 0.55, edgeD + 0.25 * ugNoise(vRW * 2.3))) * vMask;
  } else if (${SMOOTH_WALL}) {
    diffuseColor.rgb = roadBase;
    gRough = 0.85;
    own = false;
  } else if (kind == ${KIND.curb} && (code & 8) != 0) {
    // opěrná zeď: kvádry a krycí desky jako nábřežní zdi (quay.ts); v = metry podél zdi, u viz STONE_WALL v roadGeometry.ts
    bool top = u > -0.5, slab = u > -1.0 - ${COPING};
    vec3 wn = normalize((vec4(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), 0.0) * viewMatrix).xyz); if (dot(wn, gEye) > 0.0) wn = -wn;
    vec2 p = vec2(v, slab ? (top ? u + 0.05 : u + 1.35) : vRoadY); ugSetup(p, vec2(rx.y, slab ? rx.x : dFdx(vRoadY)), vec2(ry.y, slab ? ry.x : dFdy(vRoadY)));
    vec2 size = slab ? vec2(1.15, 1.2) : vec2(0.92, 0.40); ivec2 id; vec4 s = ugRows(p, size, slab ? 0.12 : 0.34, 0.007, 0.02, slab ? 0.014 : 0.035, true, id);
    if (slab && !top) { float under = abs(u + 1.0 + ${COPING}); s.x = min(s.x, smoothstep(0.004, 0.02, under)); s.yz = vec2(0.0); }
    // zeď je z ulice vidět pod ostrým úhlem: délka kvádrů splyne dřív než vrstvy, ty proto mají vlastní útlum podle výšky
    float rise = slab ? 0.0 : abs(gGx.y) + abs(gGy.y), course = 1.0 - smoothstep(0.35, 0.9, rise / size.y);
    float near = 1.0 - smoothstep(0.10, 0.45, gMajor / size.y), joints = 1.0 - smoothstep(0.012, 0.045, gMajor), a = ugH(id), b = ugH(id + ivec2(131, 57));
    vec3 hue = b < 0.2 ? vec3(1.03, 0.99, 0.94) : b < 0.5 ? vec3(0.96, 0.99, 1.02) : vec3(1.0, 1.0, 0.98);
    vec3 grain = ugTint(${L.stone}, p + vec2(a, b) * 7.0, 1.3); grain = mix(vec3(dot(grain, vec3(0.3, 0.59, 0.11))), grain, 0.35);
    vec3 stone = hue * (0.74 + 0.46 * a) * mix(vec3(1.0), grain, 0.85) * mix(0.95, mix(0.52, 1.0, s.x), joints);
    float run = ugNoise(vec2(p.x * 1.4, p.y * 0.22)) * 0.6 + ugNoise(p * vec2(0.55, 0.4) + 31.0) * 0.4;
    vec3 far = vec3(0.93);
    if (!slab) far *= mix(1.0, (0.90 + 0.18 * ugH(ivec2(int(floor(p.y / size.y)), 211))) * (1.0 - 0.45 * ugLines(p.y, size.y, 0.012, max(rise, 0.002))), course);
    // líc je šedohnědý jako ve střední kvalitě: tónování Ultra by hnědou barvu zdi vytáhlo do oranžova
    if (!slab) base = mix(vec3(dot(base, vec3(0.2126, 0.7152, 0.0722))), base, 0.5) * 1.25;
    diffuseColor.rgb = base * mix(far, stone, near) * (slab ? ${COPING_TONE} * (0.92 + 0.16 * run) : 1.04 - 0.14 * smoothstep(0.42, 0.78, run) * mix(0.35, 1.0, near));
    vec3 nm = ugB(${L.stone}, p + vec2(a, b) * 7.0, 1.3); vec2 g = (s.yz * (slab ? 0.008 : 0.026) - (nm.xy * 2.0 - 1.0) * 0.6) * near * joints;
    vec3 along = top ? vec3(gToWorld[1].x, 0.0, gToWorld[1].y) : normalize(vec3(wn.z, 0.0, -wn.x) + 1e-6);
    if (!top && dot(along.xz, rx.y * dwx + ry.y * dwy) < 0.0) along = -along;
    gN = normalize(wn - along * g.x - (top ? vec3(gToWorld[0].x, 0.0, gToWorld[0].y) : vec3(0.0, 1.0, 0.0)) * g.y); gRough = 0.72 + 0.2 * nm.z; gFilm = top ? 0.9 : 0.5;
  } else if (kind == ${KIND.curb} && code != ${CONTINUOUS_CURB}) {
    // žulový obrubník: metrové kusy, sražená hrana, svislé líc s vlastní normálou
    vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); vec3 wn = normalize((vec4(fn, 0.0) * viewMatrix).xyz);
    if (dot(wn, gEye) > 0.0) wn = -wn;
    bool face = abs(wn.y) < 0.6; float seg = floor(v), j = abs(fract(v) - 0.5);
    vec2 cp = vec2(v, face ? vRoadY : u); gGx = vec2(rx.y, face ? dFdx(vRoadY) : rx.x); gGy = vec2(ry.y, face ? dFdy(vRoadY) : ry.x);
    vec2 shift = vec2(ugH(ivec2(int(seg), 7)), ugH(ivec2(int(seg), 19))) * 4.0; vec3 nm = ugB(${L.stone}, cp + shift, 1.1);
    float jw = max(abs(rx.y) + abs(ry.y), 0.0015), joint = smoothstep(0.494 - jw, 0.496, j) * (1.0 - smoothstep(0.02, 0.10, jw));
    c = mix(vec3(1.0), ugTint(${L.stone}, cp + shift, 1.1), 0.75) * (0.84 + 0.30 * ugH(ivec2(int(seg), 3))) * (1.0 - 0.6 * joint);
    float dirt = face ? 0.30 : 0.14; c *= 1.0 - dirt * smoothstep(0.35, 0.75, ugNoise(vec2(v * 2.1, 4.0)));
    vec2 b = (nm.xy - 0.5) * 0.7 * (1.0 - smoothstep(0.004, 0.03, gMajor));
    vec3 along = vec3(gToWorld[1].x, 0.0, gToWorld[1].y), upv = face ? vec3(0.0, 1.0, 0.0) : vec3(gToWorld[0].x, 0.0, gToWorld[0].y);
    gN = normalize(wn + along * b.x + upv * b.y); gRough = 0.68 + 0.2 * nm.z; gFilm = face ? 0.5 : 0.9;
    diffuseColor.rgb = base * c;
  } else if (walk || kind == ${KIND.mosaic}) {
    float warm = vColor.r - vColor.b;
    float cloud = ugNoise(vRW * 0.31) * 0.55 + ugNoise(vRW * 1.6 + 5.0) * 0.45;
    surf = 0; pave = ${P.mosaic}; grain = 0.5; joint = vec3(0.64, 0.60, 0.52);
    if (steep) { pave = ${P.rows}; grain = 0.9; joint = vec3(0.36, 0.34, 0.30); base *= 0.82; }
    else if (kind == ${KIND.mosaic}) {
      vec2 cell = mod(floor(lp / 0.06), 12.0); float ink = max(step(cell.x, 0.5), step(cell.y, 0.5));
      ink = mix(ink, 23.0 / 144.0, smoothstep(0.05, 0.25, gMajor)); base = mix(vec3(0.50, 0.46, 0.40), vec3(0.115, 0.108, 0.108), ink);
    } else if (settSurface) {
      pave = kind == ${KIND.pedestrian} ? ${P.arcs} : ${P.small}; grain = 0.7; joint = vec3(0.64, 0.59, 0.50);
      // pás přes náměstí leží v jiné dlažbě: po stranách ho lemují dva řádky větších tmavších kostek podél hrany
      float rim = hw - abs(u);
      if (kind != ${KIND.sidewalk} && hw > 0.9 && rim < 0.284) {
        pave = ${P.rows}; lp = vec2(v, rim); gToWorld = mat2(gToWorld[1], gToWorld[0] * (u > 0.0 ? -1.0 : 1.0));
        inv = transpose(gToWorld); ugSetup(lp, inv * dwx, inv * dwy); mul = vec3(0.60, 0.61, 0.64);
      }
    }
    else if (warm > 0.13) { surf = vColor.g - vColor.b > 0.06 ? 2 : 1; gsz = 1.1; gst = 0.55; }
    else if (core > 0.5 && !(kind == ${KIND.sidewalk} && (code & 7) == ${PLATFORM_TILES})) {
      // pražská mozaika: světlé pole s tmavým lemem u okrajů a řádkou čtverců uprostřed širších chodníků
      vec2 cell = floor(lp / 0.0602); float inset = hw - abs(u), band = smoothstep(0.30, 0.31, inset) * (1.0 - smoothstep(0.42, 0.43, inset));
      float rep = mod(cell.y, 40.0) - 20.0, dia = step(abs(cell.x) + abs(rep), 6.0) * step(2.0, abs(cell.x) + abs(rep)) * step(0.95, hw);
      float ink = max(band * step(0.85, hw), dia); ink *= 1.0 - smoothstep(0.10, 0.45, gMajor);
      mul = mix(vec3(1.0), vec3(0.42, 0.44, 0.48), ink);
    } else { pave = ${P.tiles}; grain = 0.7; }
    // skvrny, žvýkačky a špína u hran
    float gum = 1.0 - smoothstep(0.012, 0.018 + gMinor, length(fract(vRW * 1.3 + 0.5 * vec2(ugH(ivec2(floor(vRW * 1.3))), ugH(ivec2(floor(vRW * 1.3)) + ivec2(9, 1)))) - 0.5) / 1.3);
    mul *= (0.84 + 0.32 * cloud) * (1.0 - 0.28 * gum * step(0.45, ugH(ivec2(floor(vRW * 1.3)) + 77)) * (1.0 - smoothstep(0.01, 0.05, gMajor)));
    mul *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.35, hw - abs(u)));
  }
  if (walk && surf == 2) { gSoft = 1.0; gSoil = vRW; }
  // každý povrch se volá z jediného místa: překladač ho jinak rozbalí tolikrát, kolik je volání
  if (surf == 0) c = ugPave(lp, pave, grain, joint);
  else if (surf > 0) {
    // asfalt a štěrk leží v souřadnicích světa, pásy na sebe v křižovatkách navazují
    mat2 keep = gToWorld; gToWorld = mat2(1.0); gGx = dwx; gGy = dwy;
    c = surf == 1 ? ugAsphalt(vRW + cMove, wear) : ugGravel(vRW, gsz, gst);
    gToWorld = keep;
  }
  if (surf >= 0 && own) diffuseColor.rgb = base * c * mul;
  // mozaika má tmavý vzor: strop platí pro celou plochu, jinak by vzor pod lampou zesvětlal
  if (kind == ${KIND.mosaic}) gPave = 0.41;
  else if (walk) gPave = dot(base, vec3(0.3, 0.59, 0.11));
  else if (kind == ${KIND.curb}) gPave = 1.15 * dot(base, vec3(0.3, 0.59, 0.11));
  if (cFade > 0.0) {
    // splaveniny, přitemnění a stín pod schodem
    float low = cUp / 0.11 * (1.0 - smoothstep(0.0, 0.32, cQ));
    diffuseColor.rgb *= 1.0 - 0.28 * low * (0.6 + 0.6 * ugNoise(vRW * 3.1)); gCav *= 1.0 - 0.45 * cUp / 0.11 * (1.0 - smoothstep(0.0, 0.16, cQ));
    gHollow = max(gHollow, 0.85 * low * (1.0 - smoothstep(0.10, 0.28, cQ)));
    #if NUM_DIR_LIGHTS > 0
    vec3 sun = transformDirectionByInverseViewMatrix(directionalLights[0].direction, viewMatrix);
    float over = dot(sun.xz, ax) * cSide;
    if (sun.y > 0.02 && over > 0.0) { float reach = cDeep * over / sun.y; gSun *= smoothstep(reach - 0.02, reach + 0.02, cQ + 0.001) * (1.0 - cFace); }
    #endif
    float stone = max(cFace, cTop);
    if (stone > 0.0) {
      // metrové kusy žuly: horní plocha a svislý líc
      float along = lp.y, seg = floor(along); vec2 cp = vec2(along, cFace > 0.5 ? -cDeep : u) + vec2(ugH(ivec2(int(seg), 7)), ugH(ivec2(int(seg), 19))) * 4.0;
      vec3 nm = ugB(${L.stone}, cp, 1.1), g = vec3(0.295, 0.285, 0.27) * mix(vec3(1.0), ugTint(${L.stone}, cp, 1.1), 0.75) * (0.82 + 0.34 * ugH(ivec2(int(seg), 3)));
      float jw = max(abs(ry.y) + abs(rx.y), 0.0015); g *= 1.0 - 0.55 * smoothstep(0.494 - jw, 0.496, abs(fract(along) - 0.5)) * (1.0 - smoothstep(0.02, 0.10, jw));
      // sražená hrana je ošlapaná a světlejší, pata líce špinavá
      float lip = cFace > 0.5 ? 1.0 - smoothstep(0.004, 0.022, cDeep) : 1.0 - smoothstep(0.004, 0.022, abs(hw - abs(u) - CURB_TOP));
      g *= 1.0 + 0.30 * lip; if (cFace > 0.5) g *= 1.0 - 0.38 * smoothstep(0.03, 0.11, cDeep);
      g *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.012, hw - abs(u))) * (1.0 - cFace);
      diffuseColor.rgb = mix(diffuseColor.rgb, g, stone); paint *= 1.0 - stone; gPave = mix(gPave, 0.30, stone);
      vec3 out3 = vec3(ax.x, 0.0, ax.y) * -cSide, face3 = normalize(out3 + vec3(0.0, 0.9 * lip, 0.0)), top3 = normalize(vec3(0.0, 1.0, 0.0) + out3 * 0.7 * lip + vec3(nm.x - 0.5, 0.0, nm.y - 0.5) * 0.5 * (1.0 - smoothstep(0.004, 0.03, gMajor)));
      gN = normalize(mix(gN, cFace > 0.5 ? face3 : top3, stone)); gRough = mix(gRough, 0.68 + 0.2 * nm.z, stone); gHollow *= 1.0 - stone; gPond *= 1.0 - stone; gFilm = mix(gFilm, 0.7, stone); gCav = mix(gCav, 1.0, cTop);
    }
  }
  if (drive) {
    if (kind == ${KIND.zebra} && paint > 0.0) {
      // přechod: sjetý ve stopách kol, okraje pruhů drží; každý pruh jinak
      float len = max(vCurb.x, 1.0), lw = len / max(1.0, floor(len / 3.0 + 0.3)), wheel = 1.0 - smoothstep(0.10, 0.42, abs(abs(mod(v + gZebra, lw) - 0.5 * lw) - 0.78));
      float own = ugH(ivec2(int(floor(v)), int(floor(vRW.x * 0.05)) * 31 + int(floor(vRW.y * 0.05)))), m = mod(v, 1.0), inset = min(min(m, 0.5 - m), hw - 0.2 - abs(u));
      float worn = ugNoise(vRW * 9.0) * 0.40 + ugNoise(vRW * 34.0) * 0.35 + ugNoise(vRW * 2.1) * 0.25;
      float gone = smoothstep(0.62 - 0.10 * own, 0.72, worn + 0.24 * wheel * (0.6 + 0.6 * own)) * smoothstep(0.015, 0.07, inset) * (1.0 - smoothstep(0.02, 0.12, gMajor));
      paint *= 1.0 - 0.88 * gone;
      gRough = mix(gRough, 0.58, paint * 0.8); gN = normalize(mix(gN, vec3(0.0, 1.0, 0.0), paint * 0.45));
    } else if (paint > 0.0) {
      // sjetý nátěr: vrstva barvy s vlastním leskem, prosvítá jí kamenivo
      float rub = ugNoise(vRW * 7.0) * 0.45 + ugNoise(vRW * 31.0) * 0.35 + 0.2 * ugNoise(vRW * 1.1);
      paint *= 1.0 - smoothstep(0.50, 0.72, rub + 0.16 * track) * 0.85 * (1.0 - smoothstep(0.02, 0.12, gMajor));
      gRough = mix(gRough, 0.58, paint * 0.8); gN = normalize(mix(gN, vec3(0.0, 1.0, 0.0), paint * 0.45));
    }
    if (kind == ${KIND.stopline} || kind == ${KIND.arrow}) diffuseColor.rgb = was * mix(vec3(1.0), c, 0.55);
    if (kind == ${KIND.carriage} && !settSurface) ugLid(gLidP, gLidK, diffuseColor.rgb, base);
    if (kind == ${KIND.tram} && (code & ${RAIL_BED_ONLY}) == 0) {
${tramRailGlsl('!ballast && !grass')}    }
    float cover = kind == ${KIND.stopline} || kind == ${KIND.arrow} ? 1.0 : clamp(paint, 0.0, 1.0) * 0.92;
    gPaint = 0.79 * cover / max(0.79 * cover + dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) * (1.0 - cover), 0.001);
  }
}
`;

/** terén: náměstí, dlážděné plochy a sypké cesty; za kreslením vzoru v Terrain.ts */
const terrain = /* glsl */ `
bool steep = ugSteep();
if (dw > 0.0) {
  gEye = vWPos - cameraPosition; gDist = length(gEye);
  vec2 dwx = (vec4(-dFdx(vViewPosition), 0.0) * viewMatrix).xz, dwy = (vec4(-dFdy(vViewPosition), 0.0) * viewMatrix).xz;
  ugSetup(vWPos.xz, dwx, dwy);
  vec2 p = vWPos.xz; float cloud = ugNoise(p * 0.27) * 0.55 + ugNoise(p * 1.4 + 5.0) * 0.45, k = 0.0; vec3 c = vec3(1.0);
  int surf = -1, pave = ${P.arcs}; float grain = 0.7; vec3 joint = vec3(0.64, 0.59, 0.50), base = vec3(0.25, 0.24, 0.225);
  if (settMask > 0.01) { k = settMask; surf = 0; }
  else if (taggedPaving > 0.01) { k = taggedPaving; surf = 0; pave = ${P.slabs}; grain = 0.8; base = vec3(0.31, 0.30, 0.28); }
  else if (taggedMosaic > 0.01) {
    k = taggedMosaic; surf = 0; pave = ${P.mosaic}; grain = 0.5; joint = vec3(0.64, 0.60, 0.52);
    vec2 cell = mod(floor(p / 0.06), 12.0); float ink = mix(max(step(cell.x, 0.5), step(cell.y, 0.5)), 23.0 / 144.0, smoothstep(0.05, 0.25, gMajor));
    base = mix(vec3(0.36, 0.34, 0.30), vec3(0.13, 0.125, 0.12), ink);
  } else if (taggedAsphalt > 0.01) { k = taggedAsphalt; surf = 1; base = vec3(0.16); }
  else if (taggedConcrete > 0.01) { k = taggedConcrete; surf = 0; pave = ${P.concrete}; grain = 0.9; joint = vec3(0.35); base = vec3(0.31); }
  else if (taggedUnpaved > 0.01) { k = taggedUnpaved; surf = 2; base = vec3(0.25, 0.20, 0.14); }
  else if (materialId == ${GROUND_MATERIAL.ground}) { k = dw; surf = 0; pave = ${P.mosaic}; grain = 0.5; joint = vec3(0.64, 0.60, 0.52); base = diffuseColor.rgb; // chodníky a dvory mimo centrum
    // bod mapy má půl metru, sousední trávník se do dlažby rozpíjí: zelený nádech nahradí barva neurčené země (GROUND_COLOR)
    base = mix(base, vec3(0.456, 0.418, 0.347), clamp((base.g - base.r + 0.02) * 10.0, 0.0, 1.0));
    if (steep) { pave = ${P.rows}; grain = 0.9; joint = vec3(0.36, 0.34, 0.30); base *= 0.82; }
  }
  else if (materialId == ${GROUND_MATERIAL.path}) { k = dw; surf = 2; base = diffuseColor.rgb; }
  else if (materialId == ${GROUND_MATERIAL.turf}) { k = dw; c = ugPitch(p, diffuseColor.rgb, smoothstep(0.20, 0.50, diffuseColor.r)); }
  else if (materialId == ${GROUND_MATERIAL.none} && seasonGreen < 0.05 && diffuseColor.r >= diffuseColor.g * 0.97 && diffuseColor.r - diffuseColor.b < 0.12) {
    // šedé zbytky mezi vozovkou a chodníkem bez určeného povrchu: v centru (západně od nádraží) kostky jako okolí, jinde asfalt
    k = dw; base = diffuseColor.rgb;
    if (core > 0.5 && p.x < 620.0) { surf = 0; pave = ${P.small}; base = min(base, vec3(0.25, 0.24, 0.225)); } else surf = 1;
  }
  else if (materialId == ${GROUND_MATERIAL.none} && seasonGreen > 0.05) {
    // trávník a les; barvu podle období už má diffuseColor, koruny malované shora na lesní zem zblízka zakryje listí
    k = dw;
    float wood = clamp(5.7 - gcol.g * 20.0, 0.0, 1.0);
    c = ugTurf(p, diffuseColor.rgb, max(wood * 0.52 * (1.0 - smoothstep(70.0, 190.0, gDist)), uLitter.x * 0.35));
    if (seasonGreen < 0.6) {
      // Kraj trávníku je v mapě rozpitý přes půl metru. Stébla rostou od 0,45, pod řídnoucími trsy je už holá zem, stejně tmavá jako mlat vedle, ne světlá směs obou barev.
      float turf = smoothstep(0.30, 0.56, seasonGreen + 0.22 * (ugNoise(p * 6.3 + 17.0) - 0.5) + 0.10 * (ugNoise(p * 19.0) - 0.5));
      if (turf < 1.0) {
        vec3 soil = mix(ugBare(diffuseColor.rgb), dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) * vec3(0.72, 0.62, 0.47), smoothstep(0.05, 0.35, seasonGreen)), n = gN; float r = gRough, film = gFilm, cav = gCav;
        c = mix(soil * ugGravel(p, 1.1, 0.6), c, turf);
        gN = normalize(mix(gN, n, turf)); gRough = mix(gRough, r, turf); gFilm = mix(gFilm, film, turf); gCav = mix(gCav, cav, turf);
      }
    }
  }
  else if (materialId == ${GROUND_MATERIAL.none} && seasonGreen < 0.05 && diffuseColor.r > diffuseColor.g * 0.88 && diffuseColor.g > diffuseColor.b && diffuseColor.r - diffuseColor.b < 0.34) {
    // béžové plochy v parcích bez určeného povrchu: mlat; i nazelenalý kraj trávníku, který by jinak zůstal holou barvou z mapy
    k = dw; surf = 2; base = ugBare(diffuseColor.rgb);
  }
  if (surf == 0) c = base * ugPave(p, pave, grain, joint); else if (surf == 1) c = base * ugAsphalt(p, 0.0); else if (surf == 2) c = base * ugGravel(p, 1.1, 0.6);
  if (surf >= 0) gPave = k * (taggedMosaic > 0.01 && settMask <= 0.01 && taggedPaving <= 0.01 ? 0.31 : dot(base, vec3(0.3, 0.59, 0.11)));
  if (k > 0.0) {
    gSoil = p; gSoft = surf == 2 ? k : surf < 0 && seasonGreen > 0.05 ? k * 0.65 : 0.0;
    c *= 0.84 + 0.32 * cloud;
    diffuseColor.rgb = mix(diffuseColor.rgb, c, k);
    gN = normalize(mix(vec3(0.0, 1.0, 0.0), gN, k)); gRough = mix(0.95, gRough, k); gSun = mix(1.0, gSun, k); gCav = mix(1.0, gCav, k);
  }
}
`;

/** za drsností (i tou z počasí): kámen za mokra se leskne víc než spáry, v noci reliéf kreslí světlo lamp */
const rough = /* glsl */ `
ugMud(diffuseColor.rgb, roughnessFactor);
if (gRough >= 0.0) {
  gN = normalize(mix(gN, vec3(0.0, 1.0, 0.0), snowMask * 0.7));
  float film = wetMask * gFilm * (1.0 - puddleWet);
  // voda stojí ve spárách a prohlubních: rovná tmavá hladina; kámen nad ní je jen mokrý, tmavší a hladší
  float pool = film * clamp(smoothstep(0.30, 0.75, gHollow) + gPond, 0.0, 1.0);
  roughnessFactor = mix(mix(roughnessFactor, 0.24, film * 0.9), 0.07, pool);
  diffuseColor.rgb *= mix(mix(1.0, 0.82, film), 0.70, pool); gN = normalize(mix(gN, vec3(0.0, 1.0, 0.0), pool * 0.85));
  gSun = mix(gSun, 1.0, puddleWet); gCav = mix(gCav, 1.0, max(puddleWet, snowMask) * 0.7);
  diffuseColor.rgb *= mix(1.0, gCav, 0.35);
  ${nightOnly(`if (uLampK.x + uLampK.y > 0.001 && gSnow > 0.0) diffuseColor.rgb *= mix(1.0, ugSnowTame(dot(lampAt(vLampP), vec3(0.3, 0.59, 0.11)) * (1.0 + 0.7 * uLampK.z)), gSnow);
  if (uLampK.x + uLampK.y > 0.001 && gPave > 0.2) diffuseColor.rgb *= mix(ugPaveTame(dot(lampAt(vLampP), vec3(0.3, 0.59, 0.11)) * (1.0 + 0.7 * uLampK.z), gPave), 1.0, gSnow);
  if (uLampK.x + uLampK.y > 0.001 && gPaint > 0.0) diffuseColor.rgb *= mix(1.0, ugPaintTame(dot(lampAt(vLampP), vec3(0.3, 0.59, 0.11)) * (1.0 + 0.7 * uLampK.z)), gPaint * (1.0 - gSnow));
  if (uLampK.x + uLampK.y > 0.001 && gDist < 45.0) {
    const vec3 Y = vec3(0.3, 0.59, 0.11); float l0 = dot(lampAt(vLampP), Y);
    vec2 g = vec2(dot(lampAt(vLampP + vec2(1.6, 0.0)), Y) - l0, dot(lampAt(vLampP + vec2(0.0, 1.6)), Y) - l0) / max(l0, 0.004);
    float gl = length(g); g *= min(1.0, 1.1 / max(gl, 1e-4)) * 1.6;
    diffuseColor.rgb *= clamp(1.0 + dot(gN.xz, g) * gEdge * mix(1.7, 0.8, gSnow), 0.35, 1.9) * mix(1.0, gCav, 0.6);
  }`)}
}
`;

const light = /* glsl */ `
reflectedLight.directDiffuse *= gSun; reflectedLight.directSpecular *= gSun; reflectedLight.indirectDiffuse *= gCav; reflectedLight.indirectSpecular *= gCav;
// kresba sněhu mimo přímé slunce (snowShader.ts); na slunci ji dělá normála
if (gSnow > 0.0) reflectedLight.indirectDiffuse *= 1.0 + gSnowSky * (1.0 - smoothstep(0.15, 0.6, dot(reflectedLight.directDiffuse, vec3(1.0)) / max(dot(reflectedLight.indirectDiffuse, vec3(1.0)), 1e-5)));
#ifndef USE_ENVMAP
if (gRough >= 0.0) {
  // než se nasadí mapa okolí: odlesk oblohy v mokrém filmu a na kovu. S mapou ho dává materiál a zrcadlení v obraze.
  float cv = saturate(dot(normal, geometryViewDir)), fr = pow(1.0 - cv, 5.0), film = wetMask * gFilm * (1.0 - puddleWet);
  vec3 rw = transformDirectionByInverseViewMatrix(reflect(-geometryViewDir, normal), viewMatrix);
  reflectedLight.indirectSpecular += uWetSky * ((0.02 + 0.55 * fr) * film + gMetal * (0.16 + 0.5 * fr)) * (1.0 - uWetNight) * smoothstep(-0.05, 0.35, rw.y);
}
#endif
`;

const normal = (keep: string): string => /* glsl */ `
if (gRough >= 0.0) normal = normalize(${keep} + (viewMatrix * vec4(gN, 0.0)).xyz - (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
`;

/** vozovka v otevřeném zářezu před tunelem; `k` a `vSection` z tunnelMesh.ts, `vBW` = poloha ve světě */
const cut = /* glsl */ `
if (k > 4.5 && vSection.y < 0.01) {
  gDist = length(vViewPosition); gEye = -(vec4(vViewPosition, 0.0) * viewMatrix).xyz;
  ugSetup(vBW.xz, dFdx(vBW.xz), dFdy(vBW.xz));
  diffuseColor.rgb *= ugAsphalt(vBW.xz, 0.0);
}
`;
const cutRough = /* glsl */ `
if (gRough >= 0.0) {
  float cutFilm = wetMask * gFilm * (1.0 - puddleWet);
  roughnessFactor = mix(mix(max(roughnessFactor, gRough), 0.24, cutFilm * 0.9), roughnessFactor, max(puddleWet, snowMask));
  diffuseColor.rgb *= mix(1.0, 0.82, cutFilm) * mix(1.0, gCav, 0.35);
  normal = normalize(normal + ((viewMatrix * vec4(gN, 0.0)).xyz - (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) * (1.0 - max(puddleWet, snowMask)));
}
`;

/**
 * Kresba hlavy a žlábku tramvajové kolejnice: stejný text pro zem i pro kolejnice na mostech (bridgeSurface.ts).
 * Čte `u` (napříč od osy koleje), `v` (podél), `fu` (šířka pixelu napříč) a `gToWorld` se směrem napříč.
 */
export function tramRailGlsl(grooved: string): string {
  return `      // kolejnice: leštěná pojížděná hlava, tmavý žlábek, rezavý okraj
      float au = abs(u), d = au - 0.7175;
      // šířka pixelu napříč kolejí; užší rozměr stopy (aaR) je při šikmém pohledu mnohem menší
      float fine = 1.0 - smoothstep(0.008, 0.03, fu), head = ugCover(d, 0.031, fu);
      float shine = min(ugCover(d - 0.004, 0.019, fu + 0.003) / max(head, 1e-3), 1.0);
      bool grooved = ${grooved};
      vec3 steel = mix(vec3(0.16, 0.115, 0.085), vec3(0.50, 0.49, 0.47), shine);
      steel *= mix(1.0, 0.92 + 0.16 * ugNoise(vec2(u * 90.0, v * 0.8)), fine);
      if (grooved) {
        float groove = ugCover(au - 0.6675, 0.019, fu), lip = ugCover(au - 0.640, 0.009, fu);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.20, 0.17), lip);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), groove); gRough = mix(gRough, 0.9, groove); gCav = mix(gCav, 0.35, groove); gSun *= 1.0 - 0.8 * groove;
        // spára se zálivkou mezi hlavou a dlažbou
        diffuseColor.rgb *= 1.0 - 0.55 * ugCover(au - 0.757, 0.009, fu);
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, steel, head); gRough = mix(gRough, mix(0.6, 0.24, shine), head); gMetal = max(gMetal, 0.8 * shine * head);
      gN = normalize(mix(gN, vec3(0.0, 1.0, 0.0) + vec3(ugWorld(vec2(sign(u) * clamp(d / 0.031, -1.0, 1.0) * 0.22 * fine, 0.0)), 0.0).xzy, head));
`;
}

export const groundGlsl = {
  common, road, terrain, cut, cutRough, rough: snowRelief + rough + snowRough, light, snowCommon, roadSnow, terrainSnow, mud: mudCommon,
  // silnice mají normálu přesně nahoru, terén podle svahu
  normal: normal('normal'),
};
