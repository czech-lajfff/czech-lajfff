// Sníh na zemi v Ultra (docs/ULTRA-POVRCHY.md): nahrazuje rovnoměrnou bílou vrstvu z Weather.ts. Čerstvý sníh má drobný reliéf a stopy,
// na vyšlapaných pásech z něj vystupují kameny a u stánků a v kolejích kol je břečka.
import { GREEN_PATH, KIND, SQUARE_PATH, WALL_FACE } from '../../roads/roadGeometry';
import { SLUSH_MAX, TREAD_MAX } from '../groundTread';
import { printGlsl } from './printGlsl';

/** za groundGlsl.common */
export const snowCommon = /* glsl */ `
uniform vec4 uTread[${TREAD_MAX}]; uniform int uTreadN, uTreadGreen; uniform vec4 uSlush[${SLUSH_MAX}]; uniform int uSlushN;
${printGlsl}float gSnow = 0.0, gSnowRough = 0.9, gPrintK = 1.0, gHard = 0.0, gPack = 0.0, gGreen = 0.0, gWorn = 0.0, gStall = 0.0; vec3 gSlushCol = vec3(0.105, 0.100, 0.094); vec2 gSnowSlope = vec2(0.0); float gSnowSky = 0.0; vec3 gDrift = vec3(0.0);
float ugSeg(vec2 p, vec4 s) { vec2 a = p - s.xy, e = s.zw - s.xy; return length(a - e * clamp(dot(a, e) / max(dot(e, e), 1e-4), 0.0, 1.0)); }
/** 1 = uprostřed vyšlapaného pásu; gPack = pás vede parkem nebo lesem, kde se sníh neuklízí */
float ugTread(vec2 p) {
  float d = 99.0, dg = 99.0; for (int i = 0; i < uTreadN; i++) { float s = ugSeg(p, uTread[i]); if (((uTreadGreen >> i) & 1) != 0) dg = min(dg, s); else d = min(d, s); }
  float t = 1.0 - smoothstep(0.7, 3.4, min(d, dg) + 1.5 * (ugNoise(p * 0.7) - 0.5));
  gGreen = dg < 95.0 ? smoothstep(-1.5, 1.5, d - dg) : 0.0; gPack = gGreen * smoothstep(0.0, 0.3, t); // gGreen = nejbližší cesta je v zeleni
  return gWorn = t;
}
float ugSlushAt(vec2 p) {
  float d = 99.0; for (int i = 0; i < uSlushN; i++) d = min(d, ugSeg(p, uSlush[i]));
  return gStall = 1.0 - smoothstep(0.4, 2.6, d + 1.2 * (ugNoise(p * 1.1 + 3.0) - 0.5));
}
vec2 ugDir(ivec2 c) { float a = ugH(c) * 6.2831853; return vec2(cos(a), sin(a)); }
/** gradientní šum: hodnota kolem nuly a její sklon; na rozdíl od ugNoise nemá ve sklonu vidět čtverce mřížky */
vec3 ugWave(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0); ivec2 c = ivec2(i);
  vec2 ga = ugDir(c), gb = ugDir(c + ivec2(1, 0)), gc = ugDir(c + ivec2(0, 1)), gd = ugDir(c + ivec2(1));
  float a = dot(ga, f), b = dot(gb, f - vec2(1.0, 0.0)), d = dot(gc, f - vec2(0.0, 1.0)), e = dot(gd, f - 1.0), k = a - b - d + e;
  return vec3(a + u.x * (b - a) + u.y * (d - a) + u.x * u.y * k, ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * k + vec2(b, d) - a));
}
/** jedna vrstva reliéfu: freq = vln na metr, dir = pootočení mimo osy mapy; mizí, jakmile je její vlna na obrazovce malá */
void ugSnowLayer(inout vec3 h, vec2 p, float foot, float freq, float amp, vec2 dir) {
  float k = 1.0 - smoothstep(0.06, 0.36, freq * foot); if (k <= 0.0) return;
  vec3 v = ugWave(vec2(dot(dir, p), dot(vec2(-dir.y, dir.x), p)) * freq + freq * 7.3);
  h += amp * k * vec3(v.x, freq * (dir * v.y + vec2(-dir.y, dir.x) * v.z));
}
/** výška sněhu (m) a její sklon: závěje (gDrift), hrudky a zrno; otisky přidává mapa stop */
vec3 ugSnowH(vec2 p, float foot) {
  vec3 h = vec3(0.036, 0.0, 0.0);
  ugSnowLayer(h, p, foot, 0.9, 0.040, vec2(0.936, 0.352)); gDrift = h; ugSnowLayer(h, p, foot, 3.7, 0.0063, vec2(0.258, 0.966));
  ugSnowLayer(h, p, foot, 11.3, 0.0020, vec2(-0.564, 0.826)); ugSnowLayer(h, p, foot, 27.0, 0.0007, vec2(0.675, 0.738));
  return h;
}
/** col = země pod sněhem; tread = jak moc se tu chodí, slush = rozbředlý podíl, keep = kde sníh může ležet */
void ugSnowOn(inout vec3 col, vec2 p, float cover, float tread, float slush, float keep) {
  if (cover <= 0.0 || keep <= 0.0) return;
  float foot = max(length(dFdx(p)), length(dFdy(p)));
  // skvrny pootočené mimo osy mapy; v barvě se každá tlumí podle své velikosti na obrazovce, jinak by se v dálce slily do vodorovných šmouh
  float n1 = ugNoise(mat2(0.829, -0.559, 0.559, 0.829) * p * 0.55), n2 = ugNoise(mat2(0.446, -0.895, 0.895, 0.446) * p * 2.3 + 4.0), n = n1 * 0.6 + n2 * 0.4;
  float shade = 0.5 + 0.6 * (n1 - 0.5) * (1.0 - 0.8 * smoothstep(0.05, 0.40, 0.55 * foot)) + 0.4 * (n2 - 0.5) * (1.0 - smoothstep(0.06, 0.36, 2.3 * foot));
  // otisk je hlubší v čerstvém sněhu než na udusaném; na dlažbě a asfaltu kolo sníh vytlačí a povrch se odkryje
  float w = 0.02, lod = ugPrintLod(p); vec2 pr = ugPrint(p, lod) * gPrintK, px = ugPrint(p + vec2(w, 0.0), lod) * gPrintK, pz = ugPrint(p + vec2(0.0, w), lod) * gPrintK;
  float t = clamp(tread * (0.75 + 0.5 * n) + gHard * pr.x * (0.70 + 0.6 * ugNoise(p * 3.7 + 8.0)), 0.0, 1.0), deep = mix(0.045, 0.024, t) * min(1.0, cover * 1.6), dark = smoothstep(0.6, 1.0, gHard); // jen vozovka (1,0) má mělké světlé stopy
  // na vyšlapaném pásu zůstává sníh hlavně ve spárách
  float hollow = gRough >= 0.0 ? gHollow : 0.35, a = smoothstep(0.10, 0.62, cover * (1.0 - 0.56 * t) + 0.30 * (n - 0.5) * (0.3 + t) + (hollow - 0.35) * 0.48 * t) * min(1.0, cover * 2.0) * keep;
  // neuklízená cesta v parku: od 5 cm drží udusaný sníh, zem prosvitne jen místy uprostřed nejvyšlapanějšího pásu
  float pack = gPack * smoothstep(0.68, 0.84, cover);
  if (pack > 0.0) a = mix(a, max(a, keep * (1.0 - smoothstep(0.80, 0.98, t) * smoothstep(0.62, 0.78, 0.6 * ugNoise(p * 0.43 + 27.0) + 0.4 * ugNoise(p * 1.9 + 5.0)))), pack);
  float s = (1.0 - 0.7 * pack) * smoothstep(0.38, 0.80, slush + 0.75 * (ugNoise(p * 1.9 + 14.0) * 0.6 + ugNoise(p * 7.0) * 0.4 - 0.5)) * cover * keep;
  vec3 h = ugSnowH(p, foot);
  vec2 gp = vec2(dot(px - pr, vec2(-1.0, 0.35)), dot(pz - pr, vec2(-1.0, 0.35))) * deep / w;
  // barva sněhu se skoro nemění: silnější skvrny byly ve stínu, kde reliéf nic nekreslí, vidět jako šedé šmouhy
  // odrazivost starší městské vrstvy: čerstvá bílá (0,86) by na poledním slunci přišla o kresbu
  vec3 snow = mix(vec3(0.66, 0.685, 0.73), vec3(0.42, 0.425, 0.435), (0.85 - 0.20 * pack) * t) * (0.94 + 0.12 * shade) * (0.98 + 0.04 * smoothstep(0.01, 0.055, h.x));
  // na dně otisku je sníh stlačený, šedší a ve stínu okrajů
  snow *= mix(vec3(1.0), mix(mix(vec3(0.62, 0.66, 0.73), vec3(0.48, 0.52, 0.60), clamp(gHard / 0.6, 0.0, 1.0) * (1.0 - pack)), vec3(0.80, 0.79, 0.78), dark), pow(pr.x, 0.7)) * (1.0 + 0.06 * pr.y);
  // na obnažené dlažbě zůstává po botě mokrý obrys se sněhem na okraji
  float edge = (1.0 - dark) * cover * keep; a = max(a, 0.6 * pr.y * edge); col *= 1.0 - 0.45 * pr.x * edge * (1.0 - a);
  col = mix(col, snow, a);
  col = mix(col, gSlushCol * (0.7 + 0.7 * ugNoise(p * 5.0 + 40.0)), s * 0.86);
  gSnow = max(a, s); gSnowRough = mix(0.93, 0.72, s); // lesklejší břečka zrcadlila teplý obzor a vypadala rezavě
  gSnowSlope = (h.yz * 1.7 + gp * mix(0.6, 0.8, clamp(gHard / 0.6, 0.0, 1.0))) * mix(1.0, 0.45, s); // v měkkém sněhu bez ostrého obrysu
  // ve stínu svítí jen obloha: hrudky přivrácené k její světlejší části jsou jasnější, prohlubně tmavší; závěje jen slabě, dělaly by šmouhy
  gSnowSky = clamp(1.9 * dot(h.yz - 0.7 * gDrift.yz, vec2(-0.80, 0.60)) + 5.0 * (h.x - gDrift.x), -0.16, 0.16) * a * (1.0 - s);
  // stín a voda ve spárách pod sněhem nejsou (kus rough jimi násobí barvu)
  gCav = mix(gCav, 1.0, gSnow); gFilm *= 1.0 - gSnow;
  if (gRough < 0.0) gRough = 0.95;
}
`;

/** bláto po dešti (za snowCommon, volá ho kus rough): hlína ztmavne, vyšlapaná místa a otisky jsou rozbředlé a stojí v nich voda */
export const mudCommon = /* glsl */ `
void ugMud(inout vec3 col, inout float rough) {
  float wet = gSoft * smoothstep(0.15, 0.75, wetHere) * (1.0 - smoothstep(0.02, 0.10, snowHere));
  if (wet <= 0.0) return;
  float foot = max(length(dFdx(gSoil)), length(dFdy(gSoil))), lod = ugPrintLod(gSoil), w = 0.02, soil = smoothstep(0.7, 1.0, gSoft);
  vec2 pr = ugPrint(gSoil, lod), px = ugPrint(gSoil + vec2(w, 0.0), lod), pz = ugPrint(gSoil + vec2(0.0, w), lod);
  // vytlačená hlína: pás kolem otisku z hrubší úrovně mapy, široký asi 10 cm a hrudkovitý
  float lb = max(lod, 2.6), clod = 0.45 + 0.9 * ugNoise(gSoil * 8.0 + 21.0);
  vec3 bl = vec3(ugPrint(gSoil, lb).x, ugPrint(gSoil + vec2(w, 0.0), lb).x, ugPrint(gSoil + vec2(0.0, w), lb).x);
  vec3 bank = smoothstep(0.05, 0.27, bl) * (1.0 - smoothstep(0.25, 0.65, vec3(pr.x, px.x, pz.x))) * clod;
  float n = ugNoise(gSoil * 0.55) * 0.55 + ugNoise(gSoil * 2.3 + 6.0) * 0.45, fine = ugNoise(gSoil * 19.0);
  float worn = max(ugTread(gSoil) * (1.0 - soil) * 0.8, soil * 0.75), damp = smoothstep(0.15, 0.75, wetHere) * step(0.05, gSoft), mud = clamp(worn * smoothstep(0.42, 0.72, n) * wet + max(pr.x * 0.95 + pr.y * 0.75, bank.x * 0.9) * damp, 0.0, 1.0);
  float pool = wet * smoothstep(0.55, 0.95, wetHere) * max(pr.x * smoothstep(0.50, 0.70, n + 0.15 * soil) * 0.85, worn * smoothstep(0.66, 0.78, n));
  col *= 1.0 - 0.28 * wet;
  col = mix(col, mix(vec3(0.062, 0.040, 0.023), vec3(0.132, 0.092, 0.056), clamp(pr.y * 1.2 + bank.x - pr.x, 0.0, 1.0)) * (0.60 + 0.70 * fine), mud * 0.94); col *= 1.0 - 0.35 * pool;
  rough = mix(mix(rough, 0.46, mud), 0.10, pool); gRough = rough; gHollow = 0.0; gPond = 0.0;
  vec2 g = vec2(dot(px - pr, vec2(-1.0, 0.5)), dot(pz - pr, vec2(-1.0, 0.5))) * 0.045 / w - (bank.yz - bank.x) * 0.05 / w + (vec2(ugNoise(gSoil * 19.0 + vec2(0.4, 0.0)), ugNoise(gSoil * 19.0 + vec2(0.0, 0.4))) - fine) * 0.35 * (1.0 - smoothstep(0.01, 0.05, foot));
  gN = normalize(mix(gN, mix(vec3(-g.x, 1.0, -g.y), vec3(0.0, 1.0, 0.0), pool * 0.9), mud));
}
`;

/** náměstí, trávníky a cesty v terénu; `green` a masky dlažby počítá Terrain.ts a Weather.ts */
export const terrainSnow = '#define GROUND_SNOW(base, mask, cover) { float tr = max(max(settMask * 0.30, ugTread(vWPos.xz)) * (1.0 - 0.7 * green), 0.9 * dw * paintedPath); gPack = max(gPack, gGreen * dw * paintedPath); ugSnowOn(base, vWPos.xz, cover, tr, max(ugSlushAt(vWPos.xz), 0.25 * dw * paintedPath), 1.0 - 0.38 * seasonWood); mask = 0.0; }';

/** silnice a chodníky (za `snowCommon`, potřebuje vRoad a vRW) */
export const roadSnow = /* glsl */ `
void ugRoadSnow(inout vec3 base, inout float mask, float cover) {
  float u = abs(vRoad.x), hw = vRoad.z, inset = hw - u; int code = int(vRoad.w + 0.5), kind = code >> 8;
  float n = ugNoise(vRW * 0.83), tread = 0.3, slush = 0.0, keep = 1.0;
  if (kind == ${KIND.stairRail}) keep = 0.1;
  else if (${WALL_FACE}) keep = 0.04;
  else if (kind == ${KIND.footway} || kind == ${KIND.sidewalk} || kind == ${KIND.pedestrian} || kind == ${KIND.mosaic}) {
    float mid = kind == ${KIND.sidewalk} ? smoothstep(0.1, 0.9, inset + 0.5 * (n - 0.5)) * 0.8 : 0.0;
    tread = max(max(0.34, mid), ugTread(vRW)); slush = max(0.20 * mid, ugSlushAt(vRW)); gHard = 0.6;
    gPack = (kind == ${KIND.footway} || kind == ${KIND.pedestrian}) && (code & ${GREEN_PATH}) != 0 ? 1.0 : 0.0;
    if (kind == ${KIND.footway} || kind == ${KIND.pedestrian}) {
      // sníh ze stran přesahuje přes kraj cesty nepravidelně; volný konec pásu je vykousaný a navazuje na zem pod ním
      float ragged = 0.50 * ugNoise(vRW * 1.4 + 3.0) + 0.32 * ugNoise(vRW * 4.7) + 0.18 * ugNoise(vRW * 13.0 + 7.0);
      if (cover > 0.05 && min(vCurb.x, vCurb.y) < 1.5 * ragged - 0.15) discard;
      float e = smoothstep(0.0, 0.34, inset - min(1.3, hw * 0.8) * (ragged - 0.12));
      // zasněžený okraj se nekreslí: na křížení by zakryl vyšlapaný střed druhé cesty, jinde pod ním leží sníh na zemi
      if (e < 0.5 * smoothstep(0.25, 0.6, cover)) discard;
      tread *= e; slush *= e;
    }
  } else if (kind == ${KIND.tram}) { bool soft = (code & 65) != 0; tread = soft ? 0.25 : 0.95; slush = soft ? 0.0 : 0.55; keep = smoothstep(0.06, 0.19, abs(u - 0.7175)); }
  else if (kind == ${KIND.carriage} || kind == ${KIND.nonAsphalt}) {
    // provoz podle třídy ulice: asfalt ji nese v barvě vrcholů (roadGeometry), sběrné a hlavní ulice mají dělicí čáru.
    // Šířka nerozhoduje, pás zahrnuje i parkování.
    bool lined = (code & 48) != 0;
    float busy = abs(vColor.r - vColor.b) > 0.045 ? (lined ? 0.65 : 0.12) : vColor.g < 0.30 ? 1.0 : vColor.g < 0.34 ? (lined ? 0.70 : 0.28) : 0.0;
    // v boční ulici jezdí všichni prostředkem v jedné stopě
    float lane = busy < 0.4 ? 2.0 * hw : max(1.0, 2.0 * hw / float(max(code & 7, 1))), wheel = abs(abs(mod(vRoad.x + hw, lane) - lane * 0.5) - 0.76);
    // okraj koleje je roztrhaný, podél ní leží vytlačená břečka
    float d = wheel + 0.36 * (ugNoise(vRW * 1.3 + 5.0) - 0.5) + 0.24 * (ugNoise(vRW * 4.1 + 2.0) - 0.5) + 0.12 * (ugNoise(vRW * 11.0) - 0.5);
    float rut = 1.0 - smoothstep(0.07, 0.31, d), ridge = smoothstep(0.12, 0.28, d) * (1.0 - smoothstep(0.32, 0.85, d)), bank = 1.0 - smoothstep(0.05, 0.75, inset - 0.5 * n);
    float lump = 0.6 * ugNoise(vRW * 2.6 + 30.0) + 0.4 * ugNoise(vRW * 8.0 + 11.0), street = smoothstep(0.2, 0.6, busy);
    // vyjetý mokrý povrch: na hlavní ulici skoro celá kolej, v boční jen místy
    float bare = rut * (1.0 - bank) * smoothstep(0.46, 0.78, lump + 0.42 * busy) * min(1.0, cover * 2.0);
    tread = mix(mix(0.80 * busy * street, 1.0, rut), 0.10, bank);
    slush = mix(mix(max(0.52 * busy * street, (0.30 + 0.65 * busy) * ridge * street), 0.14 + 0.50 * busy, rut), 0.15 * busy, bank);
    // u obnaženého asfaltu sníh nejdřív roztaje na břečku, světlý lem mezi nimi není
    slush = max(slush, 1.1 * smoothstep(0.0, 0.25, bare));
    gSlushCol = mix(vec3(0.192, 0.184, 0.173), vec3(0.122, 0.118, 0.112), rut);
    gPrintK = 1.0 - 0.9 * street; gHard = 1.0; // jednotlivou stopu v břečce hned přejedou další kola
    keep = 1.0 - 0.94 * bare; base *= 1.0 - 0.08 * bare; if (gRough >= 0.0) gRough = mix(gRough, 0.45, 0.7 * bare);
  } else if (kind != ${KIND.curb}) { tread = 1.0; slush = 0.45; keep = 0.8; }
  // na náměstí pokračuje vyšlapaná dlažba i za krajem pásu (terrainSnow): zeslabený kraj by tu končil světlým švem
  if ((kind == ${KIND.footway} || kind == ${KIND.pedestrian}) && (code & ${SQUARE_PATH}) != 0) { tread = max(tread, max(0.30, gWorn)); slush = max(slush, gStall); }
  // pruh po pluhu (ploughTrack.ts): mokrý povrch jen s tenkými zbytky sněhu, u pravého kraje hrabanec
  vec2 pl = vec2(0.0);
  if (uPloughN > 0 && kind != ${KIND.footway} && kind != ${KIND.sidewalk} && kind != ${KIND.pedestrian} && kind != ${KIND.mosaic} && kind != ${KIND.stairRail} && kind != ${KIND.curb}) pl = ploughAt(vRW);
  if (pl.x + pl.y > 0.0) {
    float rest = smoothstep(0.62, 0.86, 0.55 * ugNoise(vRW * 2.1 + 17.0) + 0.45 * ugNoise(vRW * 9.0 + 5.0));
    keep = mix(keep, 0.05 + 0.40 * rest, pl.x); slush = mix(slush, 0.0, pl.x); tread = mix(tread, 1.0, pl.x); gPrintK *= 1.0 - 0.85 * pl.x;
    base *= 1.0 - 0.18 * pl.x; if (gRough >= 0.0) gRough = mix(gRough, 0.45, 0.7 * pl.x);
    keep = mix(keep, 1.0, pl.y); slush = mix(slush, 0.12, pl.y); tread = mix(tread, 0.0, pl.y);
  }
  ugSnowOn(base, vRW, cover, tread, slush, keep); mask = 0.0;
  // hrudkovitý hřbet hrabance; sklon až po ugSnowOn, ten si ho počítá znovu
  if (pl.y > 0.0) {
    float w = 0.05, clod = 0.75 + 0.5 * ugNoise(vRW * 6.0);
    gSnowSlope += vec2(ploughAt(vRW + vec2(w, 0.0)).y - pl.y, ploughAt(vRW + vec2(0.0, w)).y - pl.y) * 0.14 * clod / w;
  }
}
#define GROUND_SNOW ugRoadSnow
`;

/** před kusem `rough` země: sníh překryje reliéf kamenů svým dřív, než ho v noci nakreslí světlo lamp */
export const snowRelief = /* glsl */ `
if (gSnow > 0.0) { gN = normalize(mix(gN, vec3(-gSnowSlope.x, 1.0, -gSnowSlope.y), gSnow)); gSun = mix(gSun, 1.0, gSnow); gMetal *= 1.0 - gSnow; }
`;
/** za kusem `rough` */
export const snowRough = /* glsl */ `
if (gSnow > 0.0) roughnessFactor = mix(roughnessFactor, gSnowRough, gSnow);
`;
