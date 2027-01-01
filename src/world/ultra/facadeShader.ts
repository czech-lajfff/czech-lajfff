// Fasády Ultra (docs/ULTRA-POVRCHY.md). Domy zůstávají stejné sítě; hloubku dává shader:
//  - vystouplý štuk (šambrány, parapety, římsy, bosáž, sokl) je výšková mapa ve fragmentu, pohled i Slunce ji procházejí
//    po krocích, takže se prvky navzájem zakrývají a vrhají stín,
//  - otvory (okna, dveře, výlohy, lodžie) se počítají přesně jako kvádr zapuštěný do zdi, za sklem je místnost.
// Rozteč os a pater je táž jako v běžném shaderu (Buildings.ts, facade.ts): okna sedí na LOD1, výlohy na jejich značky.
import { BAY_W, FLOOR_H, GABLE_STYLE, MIN_PORTAL_WALL, PANEL_STYLE, PARTER_H, parterAxisGLSL } from '../facade';
import { GABLE_CURVED, GABLE_DECOR, GABLE_PACK } from './gableFrames';
import { nightOnly } from '../nightVariant';
import { museumPlaster } from './smetanaSgraffito';
import { passagePlaster, portalStone } from './passagePlaster';
import { PASSAGE_DEPTH, PASSAGE_H, PASSAGE_PLASTER, passageGLSL, SURVEYED_WALL } from '../passageShape';
import { roofBranch, roofCommon } from './roofShader';
import { OPENS } from './shopKinds';
import { SHOP_ENTRANCE, SHOP_HOME, SHOP_MAX_BAYS, SHOP_WINDOW } from '../shopFrontPlan';

/** pořadí vrstev v poli textur */
export const FACADE_SURFACES = ['plaster', 'plaster-worn', 'render', 'stone', 'brick', 'wood'] as const;
const L = Object.fromEntries(FACADE_SURFACES.map((n, i) => [n, `${i}.0`])) as Record<(typeof FACADE_SURFACES)[number], string>;
const f1 = (n: number): string => n.toFixed(1);

/** historické jádro: Staré Město a Malá Strana (střed x, z a poloměr v metrech), kde domy dostanou bohatší štuk */
const OLD_TOWN = [[0, 0, 640], [-1270, -40, 420]];
/** opadaná omítka na průčelí: podíl domů (gHs.w nad hranicí) v širším centru a dál od Staroměstského náměstí než coreEnd (m) */
const WORN = { city: '0.93', core: '0.985', coreEnd: 2700 };

/** nejvyšší vyložení štuku nad líc zdi (m) */
const RELIEF_MAX = '0.24';

const common = /* glsl */ `
#define ULTRA_FACADE
precision highp sampler2DArray;
uniform sampler2DArray uSurfA; uniform sampler2DArray uSurfB; uniform float uWallWet;
// výsledek pro další části shaderu: normála ve stěně (u, v, ven), podíl přímého slunce, drsnost a zastínění
vec3 uN = vec3(0.0, 0.0, 1.0); vec3 uT = vec3(1.0, 0.0, 0.0), uUp = vec3(0.0, 1.0, 0.0);
vec3 uRoomLit = vec3(0.0); // barva místnosti při rozsvícené lampě, plní uRoom
bool uPassage = false; float uSun = 1.0, uSpec = 1.0, uRough = -1.0, uCav = 1.0; bool uOwn = false;
vec2 uGx, uGy; // derivace souřadnic fasády, platí i za posunem paralaxou
float uPx = 0.0; vec2 uAA = vec2(0.0);
vec2 uPos; // souřadnice na zdi: vFac.xy, na štítu od svislice pod vrcholem a od okapu
float gRich, gAmp, gKind, gMedal; // historické jádro, síla štuku, druh výzdoby, osa domovního znamení
vec2 gSide; bool gFrame, gCurved; // šířka štítu vlevo a vpravo od vrcholu
bool uBare = false; // holé stěny a stropy obyčejných průjezdů a podloubí ze základní sítě; Hrad má vlastní omítku (passagePlaster.ts)
bool uVault() { return abs(vFac.x + 10.0) < 0.1 && abs(vFac.z) < 0.5 && vGabK.x < -0.5; }
bool uFront() { return vFac.y > 0.0 || vGabK.y > 1.05; }
// průčelí: délka, rozteč os, výška patra, okap; styl, chodník, štít, zeď s okny
float gStepU; float gLen, gBay, gFh, gH, gStyle, gStep, gGable, gEdge, gWall; bool gPlan, gFull, gPanel; uint gPlanBits;
vec4 gHs; // náhodné vlastnosti domu
float uh1(float n) { n = fract(n * 0.1031); n *= n + 33.33; n *= n + n; return fract(n); }
float uh2(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float unoise(vec2 p) {
  vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(uh2(i), uh2(i + vec2(1.0, 0.0)), f.x), mix(uh2(i + vec2(0.0, 1.0)), uh2(i + vec2(1.0)), f.x), f.y);
}
vec3 usA(float layer, vec2 p, float size) { return textureGrad(uSurfA, vec3(p / size, layer), uGx / size, uGy / size).rgb; }
vec3 usB(float layer, vec2 p, float size) { return textureGrad(uSurfB, vec3(p / size, layer), uGx / size, uGy / size).rgb; }
vec3 usMean(float layer) { return textureLod(uSurfA, vec3(0.5, 0.5, layer), 12.0).rgb; }
/** barevná odchylka povrchu od jeho průměru: barva domu zůstává */
vec3 usTint(float layer, vec2 p, float size) { return usA(layer, p, size) / max(usMean(layer), vec3(0.02)); }
/** stékance: d = metry pod hranou, ze které voda teče. Pruhy různé šířky, délky a rozestupu, část zdi je bez nich. */
float uStreaks(float u, float d, float seed) {
  if (d < 0.0) return 0.0;
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    float w = i == 0 ? 0.47 : i == 1 ? 1.13 : 2.9, k = u / w + seed * 7.0 + float(i) * 13.7, id = floor(k), f = (k - id) * w;
    float a = uh2(vec2(id, float(i) * 17.0 + floor(seed * 91.0)));
    if (a > 0.52) continue;
    float b = uh1(a * 977.0 + 1.0), c = uh1(a * 311.0 + 2.0), t = uh1(a * 713.0 + 3.0);
    float hw = mix(0.012, 0.17 * w, b * b), mid = mix(hw, w - hw, c) + (unoise(vec2(d * 0.7, id)) - 0.5) * 0.09;
    float len = 0.4 + 6.5 * t * t, core = 1.0 - smoothstep(hw * 0.3, hw + 0.01 + uPx, abs(f - mid));
    s = max(s, core * (1.0 - smoothstep(len * 0.3, len, d)) * (0.35 + 0.65 * uh1(a * 1531.0)));
  }
  return s * smoothstep(0.42, 0.62, unoise(vec2(u * 0.16 + seed * 31.0, seed * 7.0)));
}
float ustep(float edge, float x, float w) { return clamp((x - edge) / max(w, 1e-4) + 0.5, 0.0, 1.0); }
/** měkký pás a..b, hrana široká e dovnitř */
float uband(float a, float b, float x, float e) { return clamp(min(x - a, b - x) / e, 0.0, 1.0); }

/** kolik místa je ve výšce t po stranách svislice pod vrcholem štítu */
vec2 uGableAt(float t) { return gSide * clamp((gH - t) / max(vec2(gH) - vGabEnds.xy, vec2(0.05)), 0.0, 1.0); }

struct UCell {
  float x, y, v;     // vodorovně od osy, svisle od podlahy patra, svisle od prahu nebo terénu
  float bi, fl, ks;  // osa, patro, měřítko výšky patra
  float ground, bay;
  int type;          // 0 zeď, 1 okno, 2 domovní dveře, 3 výloha, 4 dveře obchodu, 5 okno štítu, 6 lodžie
  vec4 r;            // polovina šířky, spodní a horní hrana otvoru, pata oblouku
  float d;           // hloubka ostění
};
UCell uCell(vec2 p) {
  UCell c;
  float u = p.x, v = p.y;
  float ground = step(v, gStep + ${f1(PARTER_H)});
  v -= ground * gStep;
  float fh = max(gFh, 1.4), upper = step(1.4, gFh);
  float fl = v < ${f1(FLOOR_H)} ? 0.0 : 1.0 + floor((v - ${f1(FLOOR_H)}) / fh);
  // ve svahu zasahuje parter do dalšího patra: okno tam má vyšší parapet, zeď nezůstane prázdná
  float stepAt = gStep + gStepU * ((floor(u / gBay) + 0.5) * gBay - u), cut = fl > 0.5 ? stepAt + ${f1(PARTER_H)} - ${f1(FLOOR_H)} - (fl - 1.0) * fh : 0.0;
  float bay = gBay, len = gLen, bi = floor(u / bay), isDoor = 0.0;
  c.type = 0; c.r = vec4(0.0); c.d = 0.0; c.ks = 1.0; c.y = v; c.v = v;
  if (gGable > 0.5) {
    if (!gFrame) {
      c.x = u - len * 0.5; c.y = v - gH - 0.55; c.bi = 0.0; c.fl = 90.0; c.ground = 0.0; c.bay = len;
      if (gEdge > 0.5) { c.type = 5; c.r = vec4(0.48, 0.0, 1.25, 9.0); c.d = 0.16; }
      return c;
    }
    // řady podkrovních oken, kolik se jich pod šikminou vejde; ve špici malé okénko se záklenkem
    float row = max(0.0, floor(v / 2.9)), base = row * 2.9;
    c.y = v - base; c.v = v + 20.0; c.fl = 90.0 + row; c.ground = 0.0; c.bi = 0.0; c.bay = len; c.x = u;
    if (gEdge < 0.5) return c;
    vec2 at = uGableAt(base + 2.35) - 0.42;
    float span = at.x + at.y;
    if (span > 1.05) { // vrchol může být i na kraji (pultový štít); rovná stěna nástavby má osy jako fasáda a nejvýš 60 oken
      float level = step(gH - 0.05, min(vGabEnds.x, vGabEnds.y)), n = clamp(floor(span / mix(2.15, 2.6, level)), 1.0, mix(6.0, 60.0, level)), pitch = span / n;
      c.bi = clamp(floor((u + at.x) / pitch), 0.0, n - 1.0); c.bay = pitch; c.x = u + at.x - (c.bi + 0.5) * pitch;
      c.type = 5; c.d = 0.16; c.r = vec4(min(0.46, pitch * 0.5 - 0.17), 0.72, 2.08, 9.0);
    } else {
      at = uGableAt(base + 1.62) - 0.26;
      if (min(at.x, at.y) > 0.24) { c.type = 5; c.d = 0.14; c.r = vec4(0.24, 0.72, 1.36, 1.12); }
    }
    return c;
  }
  if (ground > 0.5 && gPlan) {
    float count = min(${f1(SHOP_MAX_BAYS)}, floor(len / bay + 0.5));
    bay = len / count;
    bi = clamp(floor(u / bay), 0.0, count - 1.0);
    uint section = (gPlanBits >> (2u * uint(bi))) & 3u;
    float edge = (bi < 0.5 || bi >= count - 1.0) ? 1.0 : 0.0;
    if ((gPlanBits & 0x40000u) != 0u) {
      if (section == ${SHOP_HOME}u) { c.type = 2; c.r = vec4(0.65, 0.02, 2.9, 2.25); c.d = 0.30; }
      else { c.type = 1; c.r = vec4(0.5, 1.2, 2.7, 9.0); c.d = 0.17; }
    } else if (section == ${SHOP_WINDOW}u) {
      float hw = gFull ? min(4.4, bay * 0.42) : min(1.48, bay * 0.44);
      if (edge > 0.5) hw = max(hw, bay * 0.5 - 0.8);
      if (edge > 0.5 && gH < 0.5) hw = min(hw, max(0.6, bay * 0.5 - 0.62)); // zadní stěna podloubí: u rohu zbývá zeď pro nárožní pilíř
      c.type = 3; c.r = vec4(hw, 0.34, 2.85, 9.0); c.d = 0.16;
    } else if (section == ${SHOP_ENTRANCE}u) { c.type = 4; c.r = vec4(0.72, 0.05, 2.85, 9.0); c.d = 0.42; }
    else if (gFull && section == ${SHOP_HOME}u) { c.type = 2; c.r = vec4(0.65, 0.02, 2.9, 2.25); c.d = 0.30; }
  } else if (ground > 0.5) {
    ${parterAxisGLSL}
    if (isDoor > 0.5) { c.type = 2; c.r = vec4(0.65, 0.02, 2.9, 2.25); c.d = 0.30; }
    else { c.type = 1; c.r = vec4(0.5, 1.2, 2.7, 9.0); c.d = 0.17; }
  } else {
    c.ks = min(fh, 3.9) / ${f1(FLOOR_H)};
    c.y = fl < 0.5 ? v : v - ${f1(FLOOR_H)} - (fl - 1.0) * fh;
    if (upper > 0.5 && !(gPanel && cut > 0.70 * c.ks)) {
      if (gPanel) {
        bool loggia = mod(bi, 4.0) < 0.5 && len > 15.0;
        c.type = loggia ? 6 : 1;
        c.r = loggia ? vec4(bay * 0.45, 0.22 * c.ks, 2.85 * c.ks, 9.0) : vec4(0.91, 0.93 * c.ks, 2.85 * c.ks, 9.0);
        c.d = loggia ? 1.15 : 0.13;
      } else {
        float sill = max(0.85 * c.ks, cut + 0.35);
        if (2.75 * c.ks - sill > 0.75) { c.type = 1; c.r = vec4(0.59, sill, 2.75 * c.ks, 9.0); c.d = 0.17; }
      }
    }
  }
  // úzké nároží a arkýř nesou jedno okno v patře (v běžném shaderu zůstávají prázdné)
  if (gWall * max(ground, step(${f1(MIN_PORTAL_WALL)}, len)) < 0.5) c.type = 0;
  if (c.type == 1) c.r.x = min(c.r.x, bay * 0.5 - 0.42);
  if (vPassageFacade.y > 0.0 && c.type != 0) {
    float centre = (bi + 0.5) * bay, street = gStep + gStepU * (centre - u);
    float openingFloor = ground > 0.5 ? street : ${f1(FLOOR_H)} + (fl - 1.0) * fh;
    if (c.type == 2 || c.type == 4) {
      if (passageCutsOpening(vPassageFacade, centre, bay * 0.5, max(0.0, gStep))) c.type = 0;
    } else {
      float frame = c.type == 3 ? 0.13 : 0.0;
      if (c.type == 1 && !gPanel && (gStyle > 0.5 || gHs.x > 0.12)) {
        frame = min(0.15 + 0.03 * gHs.w + 0.06 * gRich, bay * 0.5 - c.r.x - 0.03);
      }
      if (passageCutsWindow(vPassageFacade, centre, c.r.x + frame, openingFloor + c.r.y - frame,
        ground > 0.5 ? gStepU : 0.0)) c.type = 0;
    }
  }
  c.x = u - (bi + 0.5) * bay; c.bi = bi; c.fl = fl; c.ground = ground; c.bay = bay;
  return c;
}
/** vzdálenost do zdi od hrany otvoru: záporná uvnitř (oblouk portálu má střed v patě) */
float uHole(UCell c, vec2 q) {
  if (q.y > c.r.w) return length(vec2(q.x, q.y - c.r.w)) - c.r.x;
  return max(abs(q.x) - c.r.x, max(c.r.y - q.y, q.y - c.r.z));
}
/** výška štuku nad lícem zdi v metrech; hrana má šířku e */
float uRelief(vec2 p, float e) {
  if (gWall + gGable < 0.5) return 0.0;
  UCell c = uCell(p);
  float ax = abs(c.x), h = 0.0, y = c.y;
  bool stucco = gStyle > 0.5 && !gPanel, rich = gRich > 0.01 && stucco;
  float hole = c.type == 0 ? 1.0 : uHole(c, vec2(c.x, y));
  if (hole < 0.0) return 0.0;
  if (gPanel) {
    // spáry panelů jsou zapuštěné, plocha proto leží o 2 cm výš
    float seam = min(c.bay * 0.5 - ax, c.fl > 0.5 ? min(y, gFh - y) : 1.0);
    if (c.ground < 0.5) h = 0.022 * clamp((seam - 0.008) / e, 0.0, 1.0);
    if (c.type == 6 && y < 1.12 * c.ks && ax < c.bay * 0.47) h = 0.06;
    return h;
  }
  // sokl
  if (c.ground > 0.5) h = 0.05 * clamp((0.52 - c.v) / (e * 1.5), 0.0, 1.0);
  if (gFrame && gEdge > 0.5) {
    // štít: římsy mezi podkrovími a lem podél šikmin
    h = 0.13 * uband(-0.02, 0.16, p.y, e);
    h = max(h, 0.20 * uband(0.06, 0.16, p.y, e));
    if (p.y > 2.0) { h = max(h, 0.07 * uband(0.0, 0.20, y, e)); h = max(h, 0.12 * uband(0.10, 0.20, y, e)); }
    if (!gCurved) {
      float W = max(p.x < 0.0 ? gSide.x : gSide.y, 0.05), rise = gH - (p.x < 0.0 ? vGabEnds.x : vGabEnds.y), d = (gH - rise * abs(p.x) / W - p.y) * W / length(vec2(rise, W));
      h = max(h, max(0.10 * uband(-9.0, 0.34, d, e), 0.17 * uband(-9.0, 0.15, d, e)));
    }
    if (c.type == 5 && gKind > 0.4) h = max(h, 0.06 * uband(c.bay * 0.5 - 0.12, 9.0, ax, e) * step(0.2, y));
  }
  if (gGable < 0.5) {
    float eave = gH - p.y;
    // korunní římsa ve třech stupních, vlys pod ní
    if (stucco || gHs.y > 0.35) {
      h = max(h, 0.07 * uband(-1.0, 0.46, eave, e));
      h = max(h, 0.15 * uband(-1.0, 0.30, eave, e));
      h = max(h, 0.23 * uband(-1.0, 0.13, eave, e));
      h = max(h, 0.03 * uband(0.70, 0.76, eave, e));
    }
    if (stucco || gHs.z > 0.55) {
      // kordonová římsa nad přízemím
      h = max(h, 0.07 * uband(3.24, 3.56, c.v, e));
      h = max(h, 0.13 * uband(3.42, 3.56, c.v, e * 1.6));
    }
    if (stucco) {
      // římsička pod okny každého patra
      if (c.ground < 0.5 && c.fl > 1.5) h = max(h, (rich ? 0.085 : 0.045) * uband(0.02, 0.20, y, e * 1.5));
      if (rich) {
        // zubořez pod korunní římsou
        float tooth = p.x / 0.36; tooth = abs(tooth - floor(tooth) - 0.5) * 0.36;
        h = max(h, 0.14 * gRich * uband(0.44, 0.64, eave, e) * uband(-1.0, 0.10, tooth, e));
        if (c.ground < 0.5 && c.fl > 0.5) {
          float gap = c.bay * 0.5 - ax, sideD = min(p.x, gLen - p.x), md = length((p - vec2(gMedal, ${f1(FLOOR_H)} + 1.75)) * vec2(1.35, 1.05));
          // vysoký řád: pilastry mezi osami (nebo jen na krajích) s patkou a hlavicí
          float pil = gKind > 0.55 ? gap : gKind > 0.25 ? sideD - 0.24 : 9.0;
          if (md > 0.62 && pil < 0.4) {
            pil = abs(pil);
            h = max(h, 0.075 * gRich * uband(-1.0, 0.17, pil, e) * step(0.7, eave));
            h = max(h, 0.13 * gRich * uband(-1.0, 0.25, pil, e) * uband(0.72, 0.86, eave, e));
            h = max(h, 0.11 * gRich * uband(-1.0, 0.21, pil, e) * uband(0.86, 1.18, eave, e));
            h = max(h, 0.12 * gRich * uband(-1.0, 0.23, pil, e) * uband(3.56, 3.86, c.v, e));
          }
          // domovní znamení: oválný medailon v rámu na pilíři v prvním patře
          if (gMedal > 0.0) { h = max(h, 0.07 * gRich * uband(-1.0, 0.56, md, e)); h = max(h, 0.16 * gRich * uband(0.42, 0.56, md, e)); h = max(h, 0.12 * gRich * clamp((0.30 - md) * 0.4 / e, 0.0, 1.0)); }
          // pole pod oknem: rám s kosočtvercem nebo festonem
          float py = (y - 0.20) / max(c.r.y - 0.42, 0.1), fx = c.r.x + 0.08 - ax, fy = min(py, 1.0 - py) * (c.r.y - 0.42);
          if (c.fl > 1.5 && c.r.y > 0.7 && min(fx, fy) > 0.0) {
            float b = min(fx, fy);
            h = max(h, 0.045 * gRich * uband(0.0, 0.05, b, e * 0.7));
            float shape = gKind > 0.5 ? 1.0 - ax / (c.r.x * 0.85) - abs(py - 0.5) * 2.6 : max(0.5 - length(vec2(ax * 3.2, (py - 0.5) * 1.5)), min(b - 0.09, 0.02) * 6.0);
            h = max(h, 0.06 * gRich * clamp(shape * 0.35 / e, 0.0, 1.0));
          }
        }
      }
      float side = min(p.x, gLen - p.x), row = floor(c.v / 0.42), rv = c.v - row * 0.42;
      if (gStyle < 1.5) {
        // bosované nároží
        float w = 0.55 + 0.25 * mod(row, 2.0);
        h = max(h, 0.04 * clamp((w - side) / (e * 1.5), 0.0, 1.0) * clamp(min(rv, 0.42 - rv) / 0.018, 0.0, 1.0));
      } else if (gStyle < 2.5) {
        // bosované přízemí: kvádry 0,9 × 0,42 m na vazbu
        if (c.ground > 0.5 && hole > 0.2 && c.v < 3.2) {
          float ru = p.x / 0.9 + 0.5 * mod(row, 2.0); ru = (ru - floor(ru)) * 0.9;
          h = max(h, 0.045 * clamp((min(min(rv, 0.42 - rv), min(ru, 0.9 - ru)) - 0.006) / 0.02, 0.0, 1.0));
        }
      } else if (c.ground < 0.5) h = max(h, 0.06 * clamp((ax - c.bay * 0.5 + 0.18) / e, 0.0, 1.0)); // lizény
    }
  }
  if (c.type == 0) return h;
  float hw = c.r.x, y0 = c.r.y, y1 = c.r.z;
  if (c.type == 1 || c.type == 5) {
    float trim = min(0.15 + 0.03 * gHs.w + 0.06 * gRich * (c.type == 1 ? 1.0 : 0.0), c.bay * 0.5 - hw - 0.03);
    if (rich && c.ground < 0.5 && y > y1 - 0.22) trim += 0.05 * gRich; // uši šambrány
    // šambrána se dvěma stupni; hladké domy ji mají jen někdy
    if (stucco || gHs.x > 0.12) {
      float frame = y0 - y > 0.0 ? max(ax - hw, y0 - y) : hole;
      h = max(h, 0.035 * clamp((trim - frame) / e, 0.0, 1.0));
      h = max(h, 0.055 * uband(trim * 0.62, trim, frame, e));
    }
    // parapet
    h = max(h, 0.12 * uband(-1.0, hw + trim + 0.05, ax, e) * uband(y0 - 0.10, y0 + 0.001, y, e));
    h = max(h, 0.05 * uband(-1.0, hw + trim, ax, e) * uband(y0 - 0.18, y0 - 0.08, y, e));
    if (stucco && c.ground < 0.5 && gGable < 0.5) {
      // nadokenní římsa: rovná, trojúhelný fronton v prvním patře, segment
      bool ped = gStyle > 1.5 && gStyle < 2.5;
      if (c.fl < (ped ? 1.5 : 2.5)) {
        float w = min(gStyle < 1.5 ? 0.92 : 1.02, 0.47 * c.bay), t = ax / w, yb = y - y1 - 0.20;
        float rise = gStyle < 1.5 ? 0.0 : ped ? 0.34 * (1.0 - t) : 0.26 * (1.0 - t * t);
        float room = max(0.3, gFh - y1 - 0.24), k = min(1.0, room / 0.58);
        yb /= k;
        float in1 = clamp((w - ax) / e, 0.0, 1.0);
        h = max(h, 0.14 * in1 * uband(0.0, 0.11, yb, e));
        h = max(h, 0.18 * in1 * uband(0.05 + rise, 0.13 + rise, yb, e));
        h = max(h, 0.05 * in1 * uband(0.0, 0.08 + rise, yb, e));
        // konzoly pod římsou
        h = max(h, 0.10 * uband(w - 0.20, w - 0.07, ax, e) * uband(-0.24, 0.02, yb, e));
        // kartuš v poli frontonu a klenák nad oknem
        if (rich) {
          h = max(h, 0.16 * gRich * clamp((0.13 - length(vec2(ax, (y - y1 - 0.13) * 0.8))) / e, 0.0, 1.0));
          h = max(h, 0.11 * gRich * clamp((0.20 - ax - 0.35 * abs(y - y1 - 0.13)) / e, 0.0, 1.0) * uband(-0.04, 0.24, y - y1, e));
        }
      }
    }
  } else if (c.type == 2) {
    float ring = hole;
    h = max(h, 0.06 * clamp((0.22 - ring) / e, 0.0, 1.0));
    h = max(h, 0.09 * uband(0.15, 0.22, ring, e));
    // klenák
    h = max(h, 0.12 * uband(-1.0, 0.11 + 0.10 * (y - 2.8), ax, e) * uband(2.80, 3.20, y, e));
  } else if (c.type == 3 || c.type == 4) {
    // dřevěný výkladec: rám kolem otvoru a krycí lišta
    float frame = max(max(ax - hw, y - y1), y0 - y);
    h = max(h, 0.05 * clamp((0.13 - frame) / e, 0.0, 1.0));
    h = max(h, 0.10 * uband(2.93, 3.04, y, e) * uband(-1.0, hw + 0.2, ax, e));
  }
  return h * gAmp;
}
/** plná plocha okenního rámu: záporná uvnitř příčle (m) */
float uFrame(vec2 q, UCell c) {
  float hw = c.r.x, y0 = c.r.y, y1 = c.r.z, H = y1 - y0, ax = abs(q.x);
  float edge = min(hw - ax, min(q.y - y0, y1 - q.y));
  if (c.type == 3) return min(edge - 0.07, abs(q.y - 2.32) - 0.03);
  if (c.type == 4) {
    // zárubeň 7 cm, dvě křídla s vlastním rámem, nahoře nadsvětlík a dole plná výplň
    float leaf = min(edge - 0.07 - 0.075 * step(q.y, 2.32), abs(q.y - 2.32) - 0.055);
    return min(q.y < 2.32 ? min(leaf, ax - 0.07) : leaf, q.y - 0.62);
  }
  if (gPanel) return min(edge - 0.06, abs(q.x + hw * 0.3) - 0.045);
  float f = min(edge - 0.055, ax - 0.045);
  f = min(f, abs(q.y - y0 - 0.68 * H) - 0.035);
  // příčle podle domu: žádné, jedna v dolních křídlech, nebo celá mřížka
  if (gHs.z > 0.25) f = min(f, abs(q.y - y0 - 0.34 * H) - 0.013);
  // Záporný los označuje doložené okno s jedním svislým sloupkem.
  if (gHs.z > 0.8 && (gFrame || vGabEnds.x >= 0.0)) f = min(f, abs(ax - hw * 0.5) - 0.013);
  return f;
}
/** tlumené barvy knih a zboží */
vec3 uGoods(float id) {
  float a = uh1(id * 71.0 + 1.0), b = 0.55 + 0.75 * uh1(id * 37.0 + 2.0);
  vec3 k = a < 0.25 ? vec3(0.52, 0.42, 0.28) : a < 0.42 ? vec3(0.42, 0.13, 0.09) : a < 0.58 ? vec3(0.12, 0.20, 0.28) : a < 0.72 ? vec3(0.17, 0.25, 0.15) : a < 0.88 ? vec3(0.62, 0.58, 0.50) : vec3(0.16, 0.13, 0.11);
  return k * b;
}
/** výklad: druh provozovny v poli, otevřeno teď a barva světla uvnitř (shopKinds.ts) */
uniform vec2 uShopNow;
int gShop = 0, gLook = 0; float gOwn = 0.0; bool gShopOpen = true, gPub = false; // gOwn = los podniku, stejný ve všech jeho oknech; gLook = rozestavění 0–3, pivnice je bar s 2–3
void uShopAt(float bi, float r) {
  uint at = 4u * uint(clamp(bi, 0.0, 7.0));
  gShop = int((vShops.x >> at) & 15u);
  gLook = int((vShops.w >> (8u + at / 2u)) & 3u);
  gPub = gShop == 4 && gLook > 1;
  gOwn = uh1(float(gShop) * 3.1 + float(gLook) * 7.7 + float((vShops.y >> at) & 15u) * 1.3 + float((vShops.z >> at) & 15u) * 11.9);
  float now = mod(uShopNow.y, 4.0);
  uint code = now < 0.5 ? (vShops.y >> at) & 15u : now > 1.5 && ((vShops.w >> uint(clamp(bi, 0.0, 7.0))) & 1u) == 0u ? 0u : (vShops.z >> at) & 15u;
  const float opens[16] = float[16](${OPENS.map((h) => f1(h)).join(', ')});
  // po zavření se ještě chvíli uklízí; stejný posun má shopOpen, podle kterého svítí chodník
  float late = 0.1 * float((uint(gShop) * 5u + code) & 3u);
  gShopOpen = code == 15u || (code > 0u && uShopNow.x >= opens[gShop] - late && uShopNow.x < 12.0 + float(code) + late);
  // zákaz prodeje o svátcích: velké potraviny a obchodní domy mají rozestavění 3 (LOOKS)
  if (uShopNow.y > 3.5 && gLook == 3 && (gShop == 1 || gShop == 2)) gShopOpen = false;
}
vec3 uShopLight() {
  return gPub ? vec3(1.0, 0.50, 0.19) : gShop == 4 ? vec3(1.0, 0.56, 0.24) : gShop == 3 || gShop == 15 || gShop == 11 ? vec3(1.0, 0.68, 0.36) : gShop == 1 || gShop == 5 || gShop == 8 || gShop == 9 || gShop == 13 ? vec3(0.92, 0.95, 0.96) : vec3(1.0, 0.82, 0.58);
}
/** měkká maska obdélníku se středem c a polovinami stran h */
float uBox(vec2 p, vec2 c, vec2 h) { vec2 d = abs(p - c) - h; return 1.0 - smoothstep(-0.5 * uPx, 0.5 * uPx + 0.004, max(d.x, d.y)); }
/** řada stejných věcí na polici: x podél, y nad policí; výška a barva kus od kusu */
vec4 uRowOf(vec2 p, float pitch, float tall, float vary, float seed) {
  float i = floor(p.x / pitch), a = uh1(i * 3.7 + seed), x = p.x - (i + 0.5) * pitch;
  return vec4(uGoods(a + seed), uBox(vec2(x, p.y), vec2(0.0, tall * (1.0 - vary * a) * 0.5), vec2(pitch * 0.42, tall * (1.0 - vary * a) * 0.5)));
}
/** láhev: tělo, krk a barva skla */
vec4 uBottles(vec2 p, float pitch, float seed) {
  float i = floor(p.x / pitch), a = uh1(i * 5.3 + seed), x = p.x - (i + 0.5) * pitch, tall = 0.27 + 0.05 * a, w = p.y < 0.17 ? 0.034 : mix(0.034, 0.012, smoothstep(0.17, 0.21, p.y));
  vec3 k = a < 0.35 ? vec3(0.05, 0.14, 0.06) : a < 0.6 ? vec3(0.36, 0.15, 0.04) : a < 0.8 ? vec3(0.55, 0.52, 0.42) : vec3(0.20, 0.04, 0.04);
  k = mix(k, vec3(0.62, 0.57, 0.44), uBox(vec2(x, p.y), vec2(0.0, 0.09), vec2(0.03, 0.035)));
  return vec4(k * (0.8 + 0.5 * smoothstep(0.012, 0.0, abs(x + 0.014))), step(0.08, uh1(i * 9.1 + seed)) * uBox(vec2(x, p.y), vec2(0.0, tall * 0.5), vec2(w, tall * 0.5)));
}
/** kus zboží: krabice s víkem, láhev nebo dóza, složené látky; p = od středu dole, h = polovina šířky a výška */
vec4 uWare(vec2 p, vec2 h, float a) {
  vec3 c = uGoods(a) * 1.25; float s = uh1(a * 83.0 + 2.0);
  if (s < 0.40) {
    float lid = step(h.y * 0.74, p.y); vec4 o = vec4(c * (lid > 0.5 ? 1.18 : p.y > h.y * 0.68 ? 0.45 : 0.88), max(uBox(p, vec2(0.0, h.y * 0.5), vec2(h.x * 0.93, h.y * 0.5)), uBox(p, vec2(0.0, h.y * 0.87), vec2(h.x, h.y * 0.13))));
    if (s < 0.2) o.rgb = mix(o.rgb, vec3(0.70, 0.62, 0.46), uBox(p, vec2(0.0, h.y * 0.5), vec2(h.x * 0.12, h.y)));
    else o.rgb = mix(o.rgb, vec3(0.68, 0.64, 0.55), uBox(p, vec2(0.0, h.y * 0.36), vec2(h.x * 0.5, h.y * 0.15)));
    return o;
  }
  if (s < 0.70) {
    float t = p.y / h.y, w = h.x * 0.62 * (t < 0.62 ? 1.0 : mix(1.0, 0.36, smoothstep(0.62, 0.78, t)));
    vec4 o = vec4(c * (0.75 + 0.6 * smoothstep(w * 0.5, 0.0, abs(p.x + w * 0.35))), uBox(p, vec2(0.0, h.y * 0.5), vec2(w, h.y * 0.5)));
    o.rgb = t > 0.92 ? vec3(0.30, 0.22, 0.12) : mix(o.rgb, vec3(0.70, 0.66, 0.56), uBox(p, vec2(0.0, h.y * 0.32), vec2(w, h.y * 0.14))); return o;
  }
  // složené kusy: každá vrstva má svou barvu a oblý kraj
  float n = max(2.0, floor(h.y / 0.055)), k = floor(p.y / h.y * n), f = abs(fract(p.y / h.y * n) - 0.5), b = uh1(k * 3.1 + a * 47.0);
  return vec4(uGoods(b) * (1.3 - 1.5 * f * f), uBox(p, vec2(0.0, h.y * 0.5), vec2(h.x * (0.90 + 0.12 * b - 0.25 * f * f), h.y * 0.5)));
}
/** zadní stěna provozovny: p = poloha od středu pole a od podlahy */
vec3 uShopBack(vec2 p, float r, float half_, vec3 wall) {
  float row = floor(p.y / 0.42), ry = p.y - row * 0.42 - 0.03; vec3 col = wall; vec4 it = vec4(0.0);
  bool shelf = p.y < 2.35;
  if (gShop == 0 && gLook > 0) {
    if (gLook == 1) {
      // děrovaná stěna se zavěšeným zbožím
      if (p.y > 0.35 && p.y < 2.25) {
        float k = floor((p.y - 0.35) / 0.63), y = 0.60 - (p.y - 0.35 - k * 0.63);
        col = vec3(0.60, 0.55, 0.46); it = uRowOf(vec2(p.x, y), 0.23, 0.50, 0.65, k * 2.1 + r * 5.0); it.a *= step(0.18, uh1(floor(p.x / 0.23) * 1.7 + k * 4.0));
        if (abs(y) < 0.012) it = vec4(vec3(0.42), 1.0);
      }
    } else if (gLook == 2) {
      // kupecký krám: dole zásuvky s knoflíky, nahoře prosklené police s dózami
      col = shelf ? vec3(0.29, 0.18, 0.10) : wall;
      if (p.y < 0.98) { vec2 d = abs(vec2(fract(p.x / 0.36), fract(p.y / 0.24)) - 0.5); it = vec4(d.x > 0.46 || d.y > 0.44 ? vec3(0.12, 0.07, 0.04) : length(d * vec2(0.36, 0.24)) < 0.02 ? vec3(0.66, 0.52, 0.24) : vec3(0.36, 0.22, 0.12), 1.0); }
      else if (p.y > 1.12 && shelf) { float k = floor((p.y - 1.12) / 0.40); it = uRowOf(vec2(p.x, p.y - 1.12 - k * 0.40 - 0.03), 0.15, 0.26, 0.35, k * 3.3 + r * 6.0); it.rgb = mix(it.rgb, vec3(0.62, 0.60, 0.52), 0.45); }
    } else if (p.y > 0.5 && p.y < 2.3) {
      // světlé čtvercové niky, některé barevné
      vec2 c = floor(vec2(p.x / 0.60, (p.y - 0.5) / 0.60)), q = vec2(p.x, p.y - 0.5) - (c + 0.5) * 0.60; float a = uh1(c.x * 3.7 + c.y * 9.1 + r * 23.0);
      col = max(abs(q.x), abs(q.y)) > 0.275 ? vec3(0.74, 0.73, 0.70) : a < 0.3 ? uGoods(a * 9.0) : vec3(0.50, 0.49, 0.46);
      float h = 0.10 + 0.14 * uh1(a * 61.0); it = uWare(q + vec2(0.0, 0.27), vec2(0.08 + 0.09 * uh1(a * 17.0), 2.0 * h), a * 5.0 + 0.3); it.a *= step(0.22, a);
    }
  } else if (gShop == 6 || gShop == 0) {
    // knihkupectví má regály plné, obyčejný obchod jen zčásti
    col = shelf ? vec3(0.20, 0.13, 0.08) : wall;
    if (shelf) it = gShop == 6 ? uRowOf(vec2(p.x, ry), 0.045, 0.32, 0.35, row + r * 9.0) : uRowOf(vec2(p.x, ry), 0.24, 0.30, 0.6, row + r * 9.0);
    if (gShop == 0) it.a *= step(0.25, uh1(row * 3.1 + floor(p.x / 0.72) + r * 7.0));
  } else if (gShop == 1) {
    col = shelf ? vec3(0.62, 0.62, 0.60) : wall;
    if (shelf) {
      // na metru police je vždy jeden druh: láhve, krabice s etiketou nebo zavařovací sklenice, stejné kusy vedle sebe
      float bay = floor(p.x / 0.9), a = uh1(bay * 3.3 + row * 7.1 + r * 9.0), pitch = a < 0.68 ? 0.18 : 0.115, i = floor(p.x / pitch); vec2 q = vec2(p.x - (i + 0.5) * pitch, ry);
      if (a < 0.32) it = uBottles(q + vec2(0.05, 0.0), 0.10, floor(p.x / 0.36) + row * 2.0 + r * 9.0);
      else {
        bool jar = a > 0.68; float tall = jar ? 0.15 : 0.19 + 0.10 * uh1(bay + row * 5.0); vec3 k = uGoods(uh1(floor(i / 3.0) * 5.3 + row * 2.9 + r * 6.0)) * 1.5;
        it = vec4(jar && ry > tall - 0.025 ? vec3(0.62, 0.55, 0.36) : jar ? k * (0.7 + 0.6 * smoothstep(0.04, 0.0, abs(q.x + 0.015))) : k, uBox(q, vec2(0.0, tall * 0.5), vec2(pitch * (jar ? 0.38 : 0.45), tall * 0.5)));
        it.rgb = mix(it.rgb, vec3(0.74, 0.71, 0.62), uBox(q, vec2(0.0, tall * (jar ? 0.42 : 0.60)), vec2(pitch * 0.32, tall * 0.17)));
      }
      it.rgb = mix(it.rgb, vec3(0.75, 0.70, 0.45), uBox(vec2(0.0, ry), vec2(0.0, -0.01), vec2(1.0, 0.018))); it.a = max(it.a, step(ry, 0.008));
    }
  } else if (gShop == 2) {
    // štendr s oblečením, nahoře složené kusy
    float i = floor(p.x / 0.075), a = uh1(i * 2.3 + r * 40.0), low = 0.55 + 0.35 * uh1(floor(i / 6.0) + r * 11.0);
    if (p.y > low && p.y < 1.62) it = vec4(uGoods(a) * (0.75 + 0.35 * smoothstep(0.0, 0.03, abs(p.x - i * 0.075 - 0.037))), step(abs(p.x), half_ * 0.85));
    if (abs(p.y - 1.66) < 0.018) it = vec4(vec3(0.45), step(abs(p.x), half_ * 0.88));
    if (p.y > 1.95 && p.y < 2.3) { it = uRowOf(vec2(p.x, p.y - 1.97), 0.34, 0.24, 0.5, r * 5.0); it.a = max(it.a, step(p.y, 1.98)); }
  } else if (gPub) {
    // výčep: tmavý táflunk, pípa na pultu a police s půllitry; druhé rozestavění má pult jen přes půl stěny a vedle kachlová kamna
    if (p.y < 1.45) it = vec4(vec3(0.21, 0.12, 0.065) * (abs(fract(p.x / 0.19) - 0.5) < 0.46 && abs(p.y - 1.40) > 0.02 ? 1.0 : 0.55), 1.0);
    float cx = gLook == 2 ? 0.0 : half_ * 0.42, w = gLook == 2 ? half_ * 0.92 : half_ * 0.52, x = p.x - cx;
    if (abs(x) < w && p.y > 1.62 && p.y < 2.42) {
      float k = floor((p.y - 1.62) / 0.36), y = p.y - 1.62 - k * 0.36; vec4 mug = uRowOf(vec2(p.x, y - 0.03), 0.125, 0.17, 0.12, k + r * 3.0);
      it = y < 0.03 ? vec4(0.25, 0.14, 0.07, 1.0) : k < 2.0 ? mix(vec4(0.13, 0.075, 0.04, 1.0), vec4(0.66, 0.64, 0.55, 1.0), mug.a * 0.85) : vec4(0.0);
    }
    if (abs(x) < w && p.y < 1.10) it = vec4(p.y > 1.03 ? vec3(0.42, 0.26, 0.13) : abs(fract(x / 0.55) - 0.5) < 0.40 && abs(p.y - 0.52) < 0.36 ? vec3(0.27, 0.15, 0.075) : vec3(0.16, 0.085, 0.04), 1.0);
    float tap = max(uBox(vec2(x, p.y), vec2(0.0, 1.27), vec2(0.045, 0.17)), max(uBox(vec2(x, p.y), vec2(0.0, 1.45), vec2(0.27, 0.035)), uBox(vec2(abs(x), p.y), vec2(0.20, 1.36), vec2(0.018, 0.07))));
    it = mix(it, vec4(vec3(0.72, 0.52, 0.20) * (0.8 + 0.5 * smoothstep(0.03, 0.0, abs(x))), 1.0), tap);
    if (gLook == 3) {
      vec2 k = vec2(p.x + half_ * 0.52, p.y); float o = max(uBox(k, vec2(0.0, 0.80), vec2(0.40, 0.80)), uBox(k, vec2(0.0, 1.80), vec2(0.30, 0.22)));
      vec2 g = abs(fract(vec2(k.x / 0.20, k.y / 0.20)) - 0.5); vec3 tile = vec3(0.10, 0.20, 0.12) * (max(g.x, g.y) > 0.46 ? 0.45 : 1.0 + 0.5 * smoothstep(0.35, 0.0, length(g)));
      if (uBox(k, vec2(0.0, 0.48), vec2(0.15, 0.13)) > 0.5) tile = vec3(0.05, 0.04, 0.035);
      it = mix(it, vec4(tile, 1.0), o);
    }
  } else if (gShop == 4 && gLook == 1) {
    // koktejlový bar: podsvícená stěna s jednou dlouhou policí a obložený pult
    if (p.y > 1.10 && p.y < 2.35 && abs(p.x) < half_ * 0.94) {
      float k = floor((p.y - 1.35) / 0.52), y = p.y - 1.35 - k * 0.52, seg = abs(fract(p.x / 0.80) - 0.5);
      col = seg > 0.47 ? vec3(0.10, 0.07, 0.05) : mix(vec3(0.62, 0.36, 0.14), vec3(0.24, 0.12, 0.05), smoothstep(0.0, 0.42, abs(seg - 0.22) + 0.4 * abs(p.y - 1.75)));
      it = y < 0.03 ? vec4(0.16, 0.10, 0.06, 1.0) : p.y > 1.38 ? uBottles(vec2(p.x, y - 0.03), 0.13, k * 2.7 + r * 13.0) : vec4(0.0);
    }
    if (p.y < 1.08) it = vec4(p.y > 1.03 ? vec3(0.50, 0.47, 0.42) : vec3(0.10, 0.14, 0.15) * (abs(fract(p.x / 0.11) - 0.5) < 0.40 ? 1.2 : 0.6), 1.0);
  } else if (gShop == 4 || gShop == 11) {
    // police s láhvemi, v baru podsvícené a před nimi pult
    float rise = gShop == 4 ? 1.12 : 0.10, k = floor((p.y - rise) / 0.38), by = p.y - rise - k * 0.38;
    if (p.y > rise && p.y < rise + 1.52 && abs(p.x) < half_ * 0.9) {
      col = gShop == 4 ? vec3(0.30, 0.20, 0.10) + vec3(0.28, 0.16, 0.05) * exp(-6.0 * by) : vec3(0.22, 0.14, 0.09);
      it = by < 0.025 ? vec4(0.24, 0.14, 0.07, 1.0) : uBottles(vec2(p.x, by - 0.025), 0.10, k * 1.9 + r * 13.0);
    }
    if (gShop == 4 && p.y < 1.08) { float s = abs(fract(p.x / 0.62) - 0.5); it = vec4(p.y > 1.02 ? vec3(0.34, 0.20, 0.10) : vec3(0.17, 0.09, 0.05) * (s < 0.42 && abs(p.y - 0.5) < 0.34 ? 1.25 : 0.8), 1.0); }
  } else if (gShop == 15 && gLook > 0) {
    if (gLook == 1) {
      // vitrína se zákusky v pultu, nad ním police s hrnky
      if (p.y < 1.22) it = vec4(vec3(0.44, 0.31, 0.19) * (abs(fract(p.x / 0.24) - 0.5) < 0.46 ? 1.0 : 0.65), 1.0);
      if (p.y > 0.62 && p.y < 1.16 && abs(p.x) < half_ * 0.72) {
        float k = floor((p.y - 0.62) / 0.27), y = p.y - 0.62 - k * 0.27, a = uh1(floor(p.x / 0.14) * 2.9 + k * 6.0 + r * 14.0); vec4 cake = uRowOf(vec2(p.x, y - 0.03), 0.14, 0.11, 0.45, k + r);
        it = vec4(vec3(0.80, 0.74, 0.62), 1.0); it.rgb = mix(it.rgb, a < 0.3 ? vec3(0.24, 0.12, 0.06) : a < 0.55 ? vec3(0.72, 0.30, 0.28) : a < 0.8 ? vec3(0.70, 0.48, 0.18) : vec3(0.84, 0.80, 0.70), cake.a); if (y < 0.022) it.rgb = vec3(0.40);
      }
      if (p.y > 1.55 && p.y < 2.35 && abs(p.x) < half_ * 0.85) { float k = floor((p.y - 1.55) / 0.40), y = p.y - 1.55 - k * 0.40; it = uRowOf(vec2(p.x, y - 0.03), 0.13, 0.13, 0.4, k * 2.0 + r); it.rgb = mix(it.rgb, vec3(0.74, 0.72, 0.66), 0.75); if (y < 0.03) it = vec4(0.36, 0.23, 0.13, 1.0); }
    } else if (gLook == 2) {
      // cihlová stěna, dlouhá lavice s polštáři a kulaté obrazy
      float n = floor(p.y / 0.085); vec2 b = abs(vec2(fract(p.x / 0.27 + 0.5 * mod(n, 2.0)), fract(p.y / 0.085)) - 0.5);
      vec3 brick = vec3(0.45, 0.21, 0.13) * (0.75 + 0.5 * uh1(floor(p.x / 0.27 + 0.5 * mod(n, 2.0)) * 1.3 + n * 7.0));
      col = mix(b.x > 0.47 || b.y > 0.42 ? vec3(0.42, 0.36, 0.30) : brick, vec3(0.36, 0.20, 0.14), smoothstep(0.012, 0.04, uPx));
      float i = floor(p.x / 0.95), x = p.x - (i + 0.5) * 0.95, d = length(vec2(x, p.y - 1.75)), a = uh1(i * 3.0 + r * 8.0);
      if (d < 0.26) it = vec4(d > 0.235 ? vec3(0.10) : mix(vec3(0.68, 0.62, 0.50), uGoods(a), step(0.45, unoise(p * 6.0 + a * 30.0))), 1.0);
      if (p.y < 0.92) { it = vec4(p.y < 0.48 ? vec3(0.30, 0.19, 0.11) : vec3(0.36, 0.23, 0.14), 1.0); float c = floor(p.x / 0.46); it = mix(it, vec4(uGoods(uh1(c * 5.0 + r * 3.0)) * 1.2, 1.0), uBox(vec2(p.x - (c + 0.5) * 0.46, p.y), vec2(0.0, 0.68), vec2(0.18, 0.17)) * step(0.3, uh1(c * 2.3 + r))); }
    } else {
      // čítárna: knihovna až ke stropu
      col = p.y < 2.75 ? vec3(0.22, 0.13, 0.07) : wall;
      if (p.y < 2.75) { it = uRowOf(vec2(p.x, ry), 0.05, 0.30, 0.4, row + r * 9.0); it.a *= step(0.22, uh1(row * 5.1 + floor(p.x / 0.45) * 1.9 + r * 7.0)); if (abs(fract(p.x / 0.9) - 0.5) > 0.475) it = vec4(0.27, 0.16, 0.09, 1.0); }
    }
  } else if (gShop == 3 && gLook > 0) {
    if (gLook == 1) {
      // čalouněná lavice podél stěny a zrcadla v rámech
      float i = floor(p.x / 1.25), x = p.x - (i + 0.5) * 1.25, m = uBox(vec2(x, p.y), vec2(0.0, 1.88), vec2(0.42, 0.36));
      it = vec4(vec3(0.55, 0.42, 0.20), uBox(vec2(x, p.y), vec2(0.0, 1.88), vec2(0.47, 0.41))); it = mix(it, vec4(vec3(0.36, 0.33, 0.28) + 0.20 * unoise(p * 2.2 + r * 20.0), 1.0), m);
      if (p.y < 1.22) { vec2 q = vec2(p.x / 0.24 + 0.5 * mod(floor(p.y / 0.20), 2.0), p.y / 0.20), d = abs(fract(q) - 0.5); vec3 c = uh1(r * 47.0) < 0.5 ? vec3(0.34, 0.07, 0.06) : vec3(0.07, 0.19, 0.14); it = vec4(p.y < 0.46 ? c * 0.6 : c * (1.15 - 0.9 * max(d.x, d.y)), 1.0); }
    } else if (gLook == 2) {
      // výdejní okno do kuchyně: světlé kachle, digestoř a zavěšené pánve
      if (p.y < 1.02) it = vec4(vec3(0.24, 0.25, 0.25) * (abs(fract(p.x / 0.6) - 0.5) < 0.48 ? 1.0 : 0.6), 1.0);
      if (uBox(p, vec2(0.0, 1.60), vec2(half_ * 0.74, 0.58)) > 0.5) {
        vec2 g = abs(fract(p / vec2(0.15, 0.075)) - 0.5); it = vec4(max(g.x, g.y) > 0.46 ? vec3(0.52) : vec3(0.78, 0.78, 0.74), 1.0);
        float i = floor(p.x / 0.27), x = p.x - (i + 0.5) * 0.27, a = uh1(i * 4.0 + r * 6.0); vec2 d = vec2(x, p.y - 1.62 + 0.06 * a);
        if (length(d) < 0.075 + 0.03 * a || (abs(x) < 0.01 && p.y > 1.62 && p.y < 1.88)) it.rgb = a < 0.4 ? vec3(0.52, 0.27, 0.13) : vec3(0.16);
        if (p.y > 1.86) it.rgb = vec3(0.55, 0.56, 0.56) * (0.7 + 0.6 * (p.y - 1.86));
        if (p.y < 1.08) it.rgb = vec3(0.62, 0.63, 0.63);
      } else if (p.y >= 1.02 && uBox(p, vec2(0.0, 1.60), vec2(half_ * 0.74 + 0.06, 0.64)) > 0.5) it = vec4(0.12, 0.10, 0.08, 1.0);
    } else {
      // stojan na víno do kosočtverců nad příborníkem
      if (p.y < 0.90) { float x = abs(fract(p.x / 0.55) - 0.5); it = vec4(p.y > 0.85 ? vec3(0.40, 0.25, 0.13) : vec3(0.27, 0.15, 0.08) * (x > 0.46 ? 0.5 : 1.0), 1.0); }
      else if (p.y > 1.12 && p.y < 2.36 && abs(p.x) < half_ * 0.8) {
        vec2 q = vec2(p.x + p.y, p.x - p.y) / 0.20, c = floor(q), d = fract(q) - 0.5; float a = uh2(c + r * 30.0);
        col = vec3(0.10, 0.06, 0.04); it = max(abs(d.x), abs(d.y)) > 0.43 ? vec4(0.38, 0.23, 0.12, 1.0) : vec4(a < 0.5 ? vec3(0.32, 0.05, 0.06) : a < 0.75 ? vec3(0.50, 0.42, 0.20) : vec3(0.07, 0.15, 0.08), step(0.15, a) * step(length(d), 0.27));
      }
    }
  } else if (gShop == 3 || gShop == 15) {
    // obklad, obrazy nebo tabule nad pultem
    if (p.y < 1.05) it = vec4(vec3(0.27, 0.16, 0.09) * (abs(fract(p.x / 0.16) - 0.5) < 0.46 ? 1.0 : 0.6), 1.0);
    if (gShop == 15) {
      float b = uBox(p, vec2(0.0, 1.9), vec2(half_ * 0.55, 0.34));
      it = mix(it, vec4(vec3(0.05, 0.06, 0.055) + vec3(0.42) * step(0.72, fract(p.y * 11.0)) * step(0.35, unoise(vec2(p.x * 13.0, floor(p.y * 11.0) + r * 40.0))), 1.0), b);
      if (p.y < 1.12 && p.y > 1.04) it = vec4(0.55, 0.42, 0.28, 1.0);
    } else {
      float i = floor(p.x / 1.1), x = p.x - (i + 0.5) * 1.1, a = uh1(i + r * 17.0); vec2 h = vec2(0.20 + 0.14 * a, 0.24);
      it = mix(it, vec4(mix(vec3(0.30, 0.36, 0.34), vec3(0.58, 0.44, 0.28), unoise(p * 5.0 + a * 20.0)), 1.0), uBox(vec2(x, p.y), vec2(0.0, 1.72), h));
      if (uBox(vec2(x, p.y), vec2(0.0, 1.72), h) > 0.5 && uBox(vec2(x, p.y), vec2(0.0, 1.72), h - 0.03) < 0.5) it.rgb = vec3(0.30, 0.20, 0.09);
    }
  } else if (gShop == 5) {
    col = shelf ? mix(vec3(0.74, 0.76, 0.74), vec3(0.34, 0.39, 0.38), step(0.0, ry)) : wall; // světlá police, za krabičkami stín
    if (p.y > 0.84 && shelf) { it = uRowOf(vec2(p.x, ry), 0.085, 0.17, 0.45, row * 2.3 + r); it.rgb = mix(vec3(0.74, 0.76, 0.74), it.rgb * vec3(0.9, 1.3, 1.3), step(0.28, fract(ry / 0.10)) * 0.75); }
    else if (p.y < 0.84) { vec2 d = abs(vec2(fract(p.x / 0.42), fract(p.y / 0.21)) - 0.5); it = vec4(vec3(d.x > 0.47 || d.y > 0.45 ? 0.40 : d.x < 0.10 && d.y < 0.10 ? 0.30 : 0.60), 1.0); }
  } else if (gShop == 7) {
    // dole zeleň, nad ní police s kyticemi ve vázách
    float g1 = unoise(p * 7.0 + r * 30.0), g2 = unoise(p * 23.0 + 5.0);
    if (p.y < 0.5 + 0.9 * g1) it = vec4(mix(vec3(0.05, 0.12, 0.04), vec3(0.20, 0.32, 0.10), g2), 1.0);
    float i = floor(p.x / 0.62), a = uh1(i * 4.7 + r * 19.0), y = p.y - 1.28; vec2 q = vec2(p.x - (i + 0.5) * 0.62 - 0.12 * (a - 0.5), y);
    if (abs(y + 0.02) < 0.02) it = vec4(0.36, 0.24, 0.14, 1.0);
    if (y > 0.0 && a > 0.15) {
      vec3 vase = a < 0.45 ? vec3(0.66, 0.68, 0.66) : a < 0.7 ? vec3(0.16, 0.27, 0.30) : vec3(0.52, 0.30, 0.18), k = a < 0.4 ? vec3(0.62, 0.06, 0.09) : a < 0.6 ? vec3(0.76, 0.55, 0.08) : a < 0.8 ? vec3(0.76, 0.71, 0.66) : vec3(0.58, 0.24, 0.44);
      vec2 d = (q - vec2(0.0, 0.42 + 0.06 * a)) * vec2(1.0, 1.25), g = d / 0.075 + a * 7.0, c = fract(g + vec2(0.5 * mod(floor(g.y), 2.0), 0.0)) - 0.5;
      it = mix(it, vec4(mix(vec3(0.07, 0.15, 0.05), vec3(0.16, 0.27, 0.08), g2), 1.0), step(length(d), 0.19 + 0.05 * g2) + uBox(q, vec2(0.0, 0.26), vec2(0.05, 0.08)) * step(0.19, length(d)));
      if (length(d) < 0.18 && length(c) < 0.46) it = vec4(mix(k * 1.15, k * 0.5, smoothstep(0.08, 0.46, length(c))), 1.0);
      it = mix(it, vec4(vase * (0.75 + 0.5 * smoothstep(0.07, 0.0, abs(q.x + 0.025))), 1.0), uBox(q, vec2(0.0, 0.11), vec2(0.055 + 0.03 * sin(clamp(y / 0.22, 0.0, 1.0) * 3.14), 0.11)));
    }
  } else if (gShop == 8) {
    // zrcadla s osvětleným rámem a police pod nimi
    float x = (fract(p.x / 1.25 + 0.5) - 0.5) * 1.25, m = uBox(vec2(x, p.y), vec2(0.0, 1.5), vec2(0.36, 0.52)), o = uBox(vec2(x, p.y), vec2(0.0, 1.5), vec2(0.40, 0.56));
    it = vec4(mix(vec3(0.95, 0.92, 0.84), vec3(0.30, 0.34, 0.36) + 0.25 * unoise(p * 2.0 + r * 9.0), m), o);
    if (abs(p.y - 0.86) < 0.025) it = vec4(vec3(0.70), 1.0);
  } else if (gShop == 9) {
    float x = p.x - half_ * 0.35; it = vec4(vec3(0.42, 0.45, 0.48), uBox(vec2(x, p.y), vec2(0.0, 1.0), vec2(0.45, 1.0)));
    if (abs(x) < 0.43) it.rgb *= abs(fract(p.y / 0.5) - 0.5) > 0.47 ? 0.6 : 1.0;
  } else if (gShop == 12) {
    if (p.y > 0.7 && p.y < 2.2) { float k = floor((p.y - 0.7) / 0.5), y = p.y - 0.7 - k * 0.5; it = uRowOf(vec2(p.x, y - 0.02), 0.31, 0.22, 0.7, k + r * 3.0); it.rgb *= 1.25; it.a *= step(0.2, uh1(floor(p.x / 0.31) + k * 7.0)); if (y < 0.02) it = vec4(0.70, 0.72, 0.70, 1.0); }
  } else if (gShop == 13) {
    float k = floor(p.y / 0.5), y = p.y - k * 0.5; col = shelf ? vec3(0.50, 0.51, 0.52) * (fract(p.y / 0.1) < 0.12 ? 0.75 : 1.0) : wall;
    if (shelf && k > 0.0) { it = uRowOf(vec2(p.x, y - 0.06), 0.26, 0.34, 0.4, k * 3.0 + r); it.rgb = mix(it.rgb, vec3(0.10, 0.11, 0.12), 0.55 * step(0.4, uh1(floor(p.x / 0.26) + k))); }
  }
  return mix(col, it.rgb, clamp(it.a, 0.0, 1.0));
}
/** nábytek a zboží uprostřed místnosti jako kulisy: p = poloha od středu pole a od podlahy, z = hloubka kulisy */
vec4 uShopMid(vec2 p, float r) {
  vec4 o = vec4(0.0); vec3 wood = mix(vec3(0.30, 0.17, 0.09), vec3(0.42, 0.28, 0.16), uh1(float(gLook) * 7.7 + 1.0)), dark = vec3(0.09, 0.07, 0.06);
  if (gPub) {
    // těžké stoly s lavicemi a půllitry; u kamen mají lavice opěradla
    float i = floor(p.x / 2.3 + 0.5), x = p.x - i * 2.3, s = abs(x); wood = vec3(0.31, 0.17, 0.08);
    if (gLook == 3) o = vec4(wood * 0.75, uBox(vec2(s, p.y), vec2(1.02, 0.56), vec2(0.03, 0.56)));
    o = mix(o, vec4(wood * 0.85, 1.0), max(uBox(vec2(s, p.y), vec2(0.86, 0.45), vec2(0.19, 0.028)), uBox(vec2(s, p.y), vec2(0.86, 0.22), vec2(0.04, 0.22))));
    o = mix(o, vec4(wood * 0.7, 1.0), max(uBox(vec2(s, p.y), vec2(0.44, 0.36), vec2(0.05, 0.36)), uBox(vec2(x, p.y), vec2(0.0, 0.20), vec2(0.42, 0.03))));
    o = mix(o, vec4(wood * 1.35, 1.0), uBox(vec2(x, p.y), vec2(0.0, 0.755), vec2(0.66, 0.035)));
    float k = floor(x / 0.31), m = x - (k + 0.5) * 0.31, a = uh1(k * 3.0 + i * 7.0 + r * 12.0);
    if (s < 0.6 && a > 0.3) { o = mix(o, vec4(0.62, 0.36, 0.06, 1.0), uBox(vec2(m, p.y), vec2(0.0, 0.86), vec2(0.042, 0.07))); o = mix(o, vec4(0.80, 0.77, 0.68, 1.0), uBox(vec2(m, p.y), vec2(0.0, 0.94), vec2(0.045, 0.018))); }
  } else if (gShop == 15 && gLook == 1) {
    // pult u okna s vysokými stoličkami
    float x = p.x - (floor(p.x / 0.68) + 0.5) * 0.68;
    o = vec4(dark, max(uBox(vec2(x, p.y), vec2(0.0, 0.35), vec2(0.018, 0.35)), max(uBox(vec2(x, p.y), vec2(0.0, 0.02), vec2(0.16, 0.02)), uBox(vec2(x, p.y), vec2(0.0, 0.25), vec2(0.13, 0.012)))));
    o = mix(o, vec4(wood * 1.2, 1.0), max(uBox(vec2(x, p.y), vec2(0.0, 0.72), vec2(0.17, 0.025)), step(abs(p.y - 1.02), 0.025)));
    o = mix(o, vec4(0.74, 0.72, 0.68, 1.0), uBox(vec2(x - 0.1, p.y), vec2(0.0, 1.085), vec2(0.04, 0.04)) * step(0.35, uh1(floor(p.x / 0.68) * 2.0 + r * 9.0)));
  } else if (gShop == 15 && gLook == 2) {
    // kulaté bistro stolky, u každého jedna židle, na stolku kytka
    float i = floor(p.x / 1.35 + 0.5), x = p.x - i * 1.35, e = x * (uh1(i + r * 5.0) < 0.5 ? 1.0 : -1.0);
    o = vec4(0.12, 0.20, 0.17, max(uBox(vec2(e, p.y), vec2(0.58, 0.68), vec2(0.016, 0.22)), max(uBox(vec2(e, p.y), vec2(0.43, 0.45), vec2(0.16, 0.018)), uBox(vec2(abs(e - 0.43), p.y), vec2(0.14, 0.22), vec2(0.012, 0.22)))));
    o = mix(o, vec4(dark, 1.0), max(uBox(vec2(x, p.y), vec2(0.0, 0.36), vec2(0.022, 0.36)), uBox(vec2(x, p.y), vec2(0.0, 0.015), vec2(0.19, 0.015))));
    o = mix(o, vec4(0.74, 0.73, 0.70, 1.0), uBox(vec2(x, p.y), vec2(0.0, 0.735), vec2(0.31, 0.016)));
    o = mix(o, vec4(0.16, 0.26, 0.08, 1.0), step(length(vec2(x, p.y - 0.93) * vec2(1.0, 0.8)), 0.075) * step(0.40, unoise(p * 45.0))); o = mix(o, vec4(0.62, 0.60, 0.56, 1.0), uBox(vec2(x, p.y), vec2(0.0, 0.80), vec2(0.03, 0.05)));
  } else if (gShop == 15 && gLook == 3) {
    // křesla a nízký stolek
    float i = floor(p.x / 2.1 + 0.5), x = p.x - i * 2.1, s = abs(x); vec3 c = mix(vec3(0.38, 0.20, 0.10), vec3(0.16, 0.24, 0.22), step(0.5, uh1(i * 3.0 + r * 4.0)));
    o = vec4(c, max(uBox(vec2(s, p.y), vec2(0.86, 0.62), vec2(0.11, 0.36)), uBox(vec2(s, p.y), vec2(0.64, 0.32), vec2(0.28, 0.13)))); o = mix(o, vec4(c * 1.35, 1.0), uBox(vec2(s, p.y), vec2(0.62, 0.55), vec2(0.27, 0.05)));
    o = mix(o, vec4(wood, 1.0), max(uBox(vec2(x, p.y), vec2(0.0, 0.43), vec2(0.30, 0.02)), uBox(vec2(s, p.y), vec2(0.24, 0.21), vec2(0.015, 0.21)))); o = mix(o, vec4(0.74, 0.72, 0.68, 1.0), uBox(vec2(s, p.y), vec2(0.13, 0.485), vec2(0.04, 0.035)));
  } else if (gShop == 3 && gLook == 1) {
    // prostřené stoly s ubrusem až k zemi a sklenkami na víno
    float i = floor(p.x / 1.65 + 0.5), x = p.x - i * 1.65, s = abs(x), w = 0.40 + 0.05 * smoothstep(0.7, 0.1, p.y);
    o = vec4(0.72, 0.70, 0.64, uBox(vec2(x, p.y), vec2(0.0, 0.38), vec2(w, 0.37))); if (p.y < 0.70) o.rgb *= 0.82 + 0.18 * sin(x * 38.0);
    float glassy = max(uBox(vec2(s, p.y), vec2(0.17, 0.90), vec2(0.035, 0.05)), max(uBox(vec2(s, p.y), vec2(0.17, 0.80), vec2(0.006, 0.05)), uBox(vec2(s, p.y), vec2(0.17, 0.757), vec2(0.028, 0.006))));
    o = mix(o, vec4(0.60, 0.60, 0.56, 1.0), glassy * 0.75); o = mix(o, vec4(0.86, 0.60, 0.24, 1.0), uBox(vec2(x, p.y), vec2(0.0, 0.80), vec2(0.025, 0.045)));
  } else if (gShop == 3 && gLook == 2) {
    // jeden dlouhý společný stůl s lavicí
    float x = p.x - (floor(p.x / 1.5) + 0.5) * 1.5, k = floor(p.x / 0.42), m = p.x - (k + 0.5) * 0.42, a = uh1(k * 2.1 + r * 16.0);
    o = vec4(dark * 1.6, max(uBox(vec2(abs(x), p.y), vec2(0.60, 0.36), vec2(0.035, 0.36)), uBox(vec2(abs(x), p.y), vec2(0.42, 0.21), vec2(0.03, 0.21))));
    o = mix(o, vec4(wood * 1.3, 1.0), max(step(abs(p.y - 0.755), 0.03), step(abs(p.y - 0.44), 0.025)));
    if (a > 0.35) o = mix(o, vec4(a < 0.55 ? vec3(0.10, 0.22, 0.12) : a < 0.8 ? vec3(0.70, 0.69, 0.64) : vec3(0.52, 0.24, 0.12), 1.0), uBox(vec2(m, p.y), vec2(0.0, a < 0.55 ? 0.90 : 0.815), vec2(a < 0.55 ? 0.035 : 0.05, a < 0.55 ? 0.115 : 0.03)));
  } else if (gShop == 3 && gLook == 3) {
    // menší stoly, vysoké židle s čalouněným opěradlem
    float i = floor(p.x / 1.5 + 0.5), x = p.x - i * 1.5, s = abs(x);
    o = vec4(vec3(0.40, 0.33, 0.24), uBox(vec2(s, p.y), vec2(0.56, 0.80), vec2(0.045, 0.33))); o = mix(o, vec4(dark, 1.0), uBox(vec2(abs(s - 0.44), p.y), vec2(0.12, 0.23), vec2(0.014, 0.23))); o = mix(o, vec4(0.40, 0.33, 0.24, 1.0), uBox(vec2(s, p.y), vec2(0.43, 0.47), vec2(0.15, 0.035)));
    o = mix(o, vec4(wood, 1.0), max(uBox(vec2(x, p.y), vec2(0.0, 0.74), vec2(0.34, 0.022)), uBox(vec2(x, p.y), vec2(0.0, 0.37), vec2(0.045, 0.37))));
    o = mix(o, vec4(0.76, 0.74, 0.70, 1.0), max(uBox(vec2(s, p.y), vec2(0.19, 0.772), vec2(0.085, 0.01)), uBox(vec2(x, p.y), vec2(0.0, 0.82), vec2(0.022, 0.06))));
  } else if (gShop == 0) {
    if (gLook == 1) {
      // nízký stůl s vyrovnaným zbožím
      float x = abs(p.x); o = vec4(wood, max(uBox(vec2(x, p.y), vec2(0.0, 0.70), vec2(0.80, 0.03)), uBox(vec2(x, p.y), vec2(0.70, 0.34), vec2(0.03, 0.34))));
      if (p.y > 0.73 && x < 0.76) { float k = floor(p.x / 0.27), b = uh1(k * 3.3 + r * 7.0); vec4 g = uWare(vec2(p.x - (k + 0.5) * 0.27, p.y - 0.73), vec2(0.11, 0.12 + 0.14 * b), b); o = mix(o, vec4(g.rgb, 1.0), g.a); }
    } else if (gLook == 2) {
      // dlouhý prodejní pult s váhou
      o = vec4(p.y > 0.94 ? wood * 1.3 : vec3(0.30, 0.18, 0.10) * (abs(fract(p.x / 0.5) - 0.5) < 0.42 && abs(p.y - 0.48) < 0.34 ? 1.2 : 0.8), step(p.y, 1.0) * step(-0.9, p.x));
      o = mix(o, vec4(0.52, 0.42, 0.20, 1.0), max(uBox(p, vec2(0.2, 1.05), vec2(0.13, 0.05)), uBox(p, vec2(0.2, 1.17), vec2(0.17, 0.015))));
    } else if (gLook == 3) {
      // bílé podstavce různé výšky
      float i = floor(p.x / 0.85), x = p.x - (i + 0.5) * 0.85, a = uh1(i * 2.7 + r * 13.0), h = 0.32 + 0.20 * a;
      o = vec4(vec3(0.70, 0.69, 0.66) * (x > 0.12 ? 0.82 : 1.0), uBox(vec2(x, p.y), vec2(0.0, h), vec2(0.18, h))); vec4 g = uWare(vec2(x, p.y - 2.0 * h), vec2(0.08 + 0.05 * a, 0.22), a * 3.0); o = mix(o, vec4(g.rgb, 1.0), g.a);
    }
  } else if (gShop == 3 || gShop == 15) {
    // stoly se dvěma židlemi
    float i = floor(p.x / 1.7 + 0.5), x = p.x - i * 1.7; vec3 top = gShop == 3 ? vec3(0.74, 0.71, 0.64) : wood;
    float s = abs(x), chair = max(uBox(vec2(s, p.y), vec2(0.62, 0.68), vec2(0.025, 0.24)), max(uBox(vec2(s, p.y), vec2(0.47, 0.45), vec2(0.17, 0.02)), max(uBox(vec2(s, p.y), vec2(0.62, 0.22), vec2(0.018, 0.23)), uBox(vec2(s, p.y), vec2(0.33, 0.22), vec2(0.018, 0.23)))));
    o = vec4(dark * 2.0, chair);
    o = mix(o, vec4(dark, 1.0), max(uBox(vec2(x, p.y), vec2(0.0, 0.36), vec2(0.03, 0.36)), uBox(vec2(x, p.y), vec2(0.0, 0.02), vec2(0.22, 0.02))));
    float cloth = gShop == 3 && top.r > 0.6 ? 0.12 : 0.02;
    o = mix(o, vec4(top, 1.0), uBox(vec2(x, p.y), vec2(0.0, 0.75 - cloth), vec2(0.40, cloth)));
    // sklenička nebo hrnek a svíčka
    o = mix(o, vec4(0.72, 0.72, 0.68, 1.0), max(uBox(vec2(s, p.y), vec2(0.2, 0.80), vec2(0.035, 0.045)), uBox(vec2(x, p.y), vec2(0.0, 0.80), vec2(0.02, 0.05))));
  } else if (gShop == 4 && gLook == 1) {
    // vysoké kulaté stolky, u každého dvě stoličky
    float i = floor(p.x / 1.55 + 0.5), x = p.x - i * 1.55, s = abs(x);
    o = vec4(dark * 1.5, max(uBox(vec2(s, p.y), vec2(0.50, 0.37), vec2(0.018, 0.37)), max(uBox(vec2(s, p.y), vec2(0.50, 0.015), vec2(0.15, 0.015)), uBox(vec2(x, p.y), vec2(0.0, 0.53), vec2(0.028, 0.53)))));
    o = mix(o, vec4(0.10, 0.22, 0.22, 1.0), uBox(vec2(s, p.y), vec2(0.50, 0.77), vec2(0.17, 0.045))); o = mix(o, vec4(0.44, 0.40, 0.34, 1.0), uBox(vec2(x, p.y), vec2(0.0, 1.075), vec2(0.30, 0.018)));
    o = mix(o, vec4(0.80, 0.46, 0.16, 1.0), uBox(vec2(x, p.y), vec2(0.0, 1.13), vec2(0.028, 0.035)));
  } else if (gShop == 4) {
    // barové stoličky
    float x = p.x - (floor(p.x / 0.72) + 0.5) * 0.72;
    o = vec4(mix(dark, vec3(0.32, 0.08, 0.05), step(0.68, p.y)), max(uBox(vec2(x, p.y), vec2(0.0, 0.74), vec2(0.17, 0.045)), max(uBox(vec2(x, p.y), vec2(0.0, 0.36), vec2(0.022, 0.35)), max(uBox(vec2(x, p.y), vec2(0.0, 0.015), vec2(0.18, 0.015)), uBox(vec2(x, p.y), vec2(0.0, 0.26), vec2(0.12, 0.012))))));
  } else if (gShop == 8) {
    float x = p.x - (floor(p.x / 1.25 + 0.5)) * 1.25;
    o = vec4(vec3(0.07), max(uBox(vec2(x, p.y), vec2(0.0, 0.88), vec2(0.23, 0.32)), max(uBox(vec2(x, p.y), vec2(0.0, 0.52), vec2(0.30, 0.07)), max(uBox(vec2(x, p.y), vec2(0.0, 0.24), vec2(0.035, 0.22)), uBox(vec2(x, p.y), vec2(0.0, 0.02), vec2(0.26, 0.02))))));
  } else if (gShop == 9) {
    float x = p.x * (gLook == 1 || gLook == 2 ? -1.0 : 1.0) + 0.25;
    o = vec4(vec3(0.52, 0.42, 0.30), max(uBox(vec2(x, p.y), vec2(0.0, 0.74), vec2(0.72, 0.02)), uBox(vec2(abs(x), p.y), vec2(0.68, 0.37), vec2(0.02, 0.37))));
    o = mix(o, vec4(vec3(0.05), 1.0), max(uBox(vec2(x, p.y), vec2(0.15, 1.02), vec2(0.27, 0.16)), uBox(vec2(x, p.y), vec2(0.15, 0.81), vec2(0.03, 0.06))));
    o = mix(o, vec4(vec3(0.12, 0.13, 0.15), 1.0), uBox(vec2(x, p.y), vec2(-0.35, 0.72), vec2(0.22, 0.38)) * (1.0 - o.a));
  } else if (gShop == 5 || gShop == 1 || gShop == 11 || gShop == 13) {
    // prodejní pult, v polovině provozoven na druhé straně
    float x = p.x * (gLook == 1 || gLook == 2 ? -1.0 : 1.0) - 0.5; vec3 c = gShop == 5 ? vec3(0.50, 0.54, 0.52) : gShop == 11 ? wood : vec3(0.46, 0.47, 0.47);
    o = vec4(c * (p.y > 0.93 ? 1.15 : 0.85), uBox(vec2(x, p.y), vec2(0.0, 0.49), vec2(0.75, 0.49)));
    o = mix(o, vec4(vec3(0.08), 1.0), uBox(vec2(x, p.y), vec2(0.3, 1.09), vec2(0.15, 0.11)));
  }
  return o;
}
/** zboží na stupni za sklem: p = poloha od středu pole a od chodníku */
vec4 uShopFront(vec2 p, float r, float hw) {
  vec4 o = vec4(0.0); float base = 0.62, y = p.y - base;
  if (gShop == 3 || gShop == 4 || gShop == 15 || gShop == 8 || gShop == 9 || gShop == 10) return o; // do místnosti je vidět
  o = vec4(vec3(0.34, 0.27, 0.20) * (gShop == 5 || gShop == 13 ? 1.6 : 1.0), step(y, 0.0));
  if (y <= 0.0) return o;
  if (gShop == 1) {
    // bedýnky s ovocem a zeleninou ve dvou stupních
    float k = floor(y / 0.30), iy = y - k * 0.30, i = floor(p.x / 0.52), x = p.x - (i + 0.5) * 0.52, a = uh1(i * 3.1 + k * 7.7 + r * 21.0);
    if (k < 2.0 && abs(x) < 0.245) {
      vec3 c = a < 0.2 ? vec3(0.62, 0.10, 0.05) : a < 0.4 ? vec3(0.72, 0.34, 0.04) : a < 0.6 ? vec3(0.25, 0.38, 0.08) : a < 0.8 ? vec3(0.72, 0.58, 0.10) : vec3(0.45, 0.30, 0.14);
      vec2 b = fract(vec2(x / 0.075 + 0.5 * floor(iy / 0.06), iy / 0.06)) - 0.5; float top = 0.20 + 0.035 * cos(x * 6.0);
      if (iy < 0.13) o = vec4(vec3(0.42, 0.29, 0.16) * (abs(fract(iy / 0.065) - 0.5) > 0.42 ? 0.5 : 1.0), 1.0);
      else if (iy < top) o = vec4(c * (1.15 - 1.4 * dot(b, b)), 1.0);
    }
  } else if (gShop == 2) {
    // figuríny
    float n = max(1.0, floor(hw * 2.0 / 0.95)), w = hw * 2.0 / n, i = floor((p.x + hw) / w), x = p.x + hw - (i + 0.5) * w, a = uh1(i * 5.1 + r * 33.0), s = abs(x + 0.02 * sin(y * 4.0 + a * 6.0));
    vec3 top = uGoods(a) * 1.3, low = uGoods(uh1(a * 91.0)) * 0.9; bool dress = a > 0.55;
    float leg = uBox(vec2(s, y), vec2(0.075, 0.42), vec2(dress ? 0.03 : 0.06, 0.40)), hip = dress ? mix(0.27, 0.14, smoothstep(0.35, 0.95, y)) : 0.15;
    o = vec4(dress ? vec3(0.62, 0.55, 0.47) : low, leg);
    float torso = step(dress ? 0.35 : 0.80, y) * step(y, 1.36) * (1.0 - smoothstep(-0.005, 0.005 + uPx, s - (y > 0.95 ? mix(0.13, 0.20, smoothstep(0.95, 1.28, y)) : hip)));
    o = mix(o, vec4(top * (0.8 + 0.3 * smoothstep(0.2, 0.0, s)), 1.0), max(torso, uBox(vec2(s, y), vec2(0.215, 1.08), vec2(0.035, 0.27))));
    float head = 1.0 - smoothstep(0.0, 0.01 + uPx, length(vec2(x, (y - 1.53) * 0.78)) - 0.082);
    o = mix(o, vec4(0.64, 0.59, 0.53, 1.0), max(head, uBox(vec2(x, y), vec2(0.0, 1.41), vec2(0.04, 0.06))));
  } else if (gShop == 5) {
    // pastelové tabule a pár krabiček
    float i = floor(p.x / 0.8), x = p.x - (i + 0.5) * 0.8, a = uh1(i + r * 12.0);
    o = uRowOf(vec2(p.x, y), 0.16, 0.17, 0.6, r * 4.0); o.rgb = mix(vec3(0.76), o.rgb * vec3(0.8, 1.2, 1.2), 0.4);
    if (a > 0.35) o = mix(o, vec4(mix(vec3(0.16, 0.42, 0.35), vec3(0.42, 0.54, 0.53), smoothstep(0.3, 1.2, y + 0.2 * sin(x * 5.0 + a * 9.0))), 1.0), uBox(vec2(x, y), vec2(0.0, 0.72), vec2(0.27, 0.42)));
  } else if (gShop == 6) {
    // vystavené knihy na výšku ve dvou řadách
    float k = floor(y / 0.42), i = floor(p.x / 0.27 + 0.5 * k); vec2 q = vec2(p.x - (i + 0.5 - 0.5 * k) * 0.27, y - k * 0.42); float a = uh1(i * 2.7 + k * 5.0 + r * 8.0);
    if (k < 2.0) { o = vec4(uGoods(a) * 1.3, uBox(q, vec2(0.0, 0.15), vec2(0.095, 0.135)) * step(0.15, a)); o.rgb = mix(o.rgb, vec3(0.72, 0.68, 0.56), uBox(q, vec2(0.0, 0.20 - 0.1 * a), vec2(0.06, 0.02))); }
  } else if (gShop == 7) {
    // kytice ve vědrech
    float i = floor(p.x / 0.36), x = p.x - (i + 0.5) * 0.36, a = uh1(i * 4.3 + r * 27.0), tall = 0.50 + 0.35 * a; vec2 d = vec2(x, y - tall);
    o = vec4(vec3(0.40, 0.42, 0.43), step(y, 0.26) * step(abs(x), 0.10 + 0.10 * y));
    float leaf = step(0.24, y) * step(y, tall) * step(abs(x), 0.05 + 0.13 * smoothstep(0.24, tall, y)) * step(0.38, unoise(vec2(x * 40.0, y * 14.0) + a * 30.0));
    o = mix(o, vec4(0.10, 0.20, 0.06, 1.0), leaf);
    vec2 g = vec2(x / 0.07, d.y / 0.07) + a * 5.0, c = fract(g) - 0.5; vec3 k = a < 0.25 ? vec3(0.62, 0.05, 0.08) : a < 0.5 ? vec3(0.76, 0.52, 0.06) : a < 0.75 ? vec3(0.72, 0.66, 0.62) : vec3(0.55, 0.22, 0.42);
    if (length(d * vec2(1.0, 1.4)) < 0.17) o = mix(o, vec4(mix(k, k * 0.5, smoothstep(0.1, 0.5, length(c))), 1.0), step(length(c), 0.5));
  } else if (gShop == 11) {
    float k = floor(y / 0.40); if (k < 2.0) { o = uBottles(vec2(p.x, y - k * 0.40), 0.15, k * 3.0 + r * 5.0); if (k > 0.0 && y < 0.415) o = vec4(0.36, 0.24, 0.13, 1.0); }
  } else if (gShop == 12) {
    // podstavce různé výšky s drobností
    float i = floor(p.x / 0.34), x = p.x - (i + 0.5) * 0.34, a = uh1(i * 3.9 + r * 15.0), h = 0.10 + 0.45 * a;
    o = vec4(0.70, 0.66, 0.60, uBox(vec2(x, y), vec2(0.0, h * 0.5), vec2(0.12, h * 0.5)));
    vec2 d = vec2(x, y - h - 0.08); float b = uh1(a * 53.0); vec3 c = b < 0.4 ? vec3(0.66, 0.50, 0.20) : uGoods(b) * 1.4;
    o = mix(o, vec4(c, 1.0), b < 0.5 ? 1.0 - smoothstep(0.0, 0.01 + uPx, length(d) - 0.07) : uBox(d, vec2(0.0), vec2(0.075, 0.08)));
  } else if (gShop == 13) {
    float i = floor(p.x / 0.55), x = p.x - (i + 0.5) * 0.55, a = uh1(i * 6.1 + r * 9.0), h = 0.22 + 0.22 * a;
    o = vec4(a < 0.5 ? vec3(0.06, 0.07, 0.08) : vec3(0.52, 0.42, 0.30), uBox(vec2(x, y), vec2(0.0, h * 0.5), vec2(0.13 + 0.09 * a, h * 0.5)));
    if (a < 0.5) o.rgb = mix(o.rgb, vec3(0.16, 0.24, 0.32), uBox(vec2(x, y), vec2(0.0, h * 0.55), vec2(0.10 + 0.09 * a, h * 0.36)));
  } else if (gShop == 14) {
    // pohovka a stojací lampa
    vec3 c = uGoods(r * 3.0) * 1.2; float s = abs(p.x + 0.2);
    o = vec4(c * 0.8, max(uBox(vec2(s, y), vec2(0.0, 0.46), vec2(0.72, 0.26)), uBox(vec2(s, y), vec2(0.78, 0.33), vec2(0.09, 0.25))));
    o = mix(o, vec4(c * (abs(s) < 0.01 ? 0.6 : 1.1), 1.0), uBox(vec2(s, y), vec2(0.0, 0.26), vec2(0.70, 0.13)));
    float x = p.x - 0.95; o = mix(o, vec4(vec3(0.12), 1.0), uBox(vec2(x, y), vec2(0.0, 0.62), vec2(0.012, 0.62)));
    if (abs(y - 1.36) < 0.15) o = mix(o, vec4(0.80, 0.72, 0.55, 1.0), 1.0 - smoothstep(0.0, 0.01 + uPx, abs(x) - mix(0.19, 0.12, (y - 1.21) / 0.30)));
  } else if (gLook == 1) {
    // schody ze tří stupňů, na každém pár větších kusů
    float k = min(2.0, floor((p.x + hw) / (hw * 0.667))), h0 = (r < 0.5 ? k : 2.0 - k) * 0.24, i = floor(p.x / 0.44), x = p.x - (i + 0.5) * 0.44, a = uh1(i * 5.7 + r * 29.0), h = 0.22 + 0.26 * a;
    o = vec4(0.52, 0.46, 0.38, step(y, h0)); if (y > h0) { o = uWare(vec2(x, y - h0), vec2(0.11 + 0.07 * uh1(a * 43.0), h), a); o.a *= step(0.2, a); }
  } else if (gLook == 2) {
    // drobnosti zavěšené na šňůrkách, dole řada krabic
    float i = floor(p.x / 0.33), x = p.x - (i + 0.5) * 0.33, a = uh1(i * 4.9 + r * 25.0), c = 0.62 + 0.62 * a, b = uh1(a * 37.0);
    float j = floor(p.x / 0.26), e = uh1(j * 2.7 + r * 6.0); o = uWare(vec2(p.x - (j + 0.5) * 0.26, y), vec2(0.105, 0.12 + 0.09 * e), e); o = mix(o, vec4(vec3(0.30), 1.0), uBox(vec2(x, y), vec2(0.0, c + 1.0), vec2(0.003, 1.0)));
    vec2 d = vec2(x, y - c); o = mix(o, vec4(uGoods(b) * 1.4, 1.0), b < 0.5 ? 1.0 - smoothstep(0.0, 0.01 + uPx, length(d) - 0.085) : uBox(d, vec2(0.0), vec2(0.075, 0.12)));
  } else if (gLook == 3) {
    // jen nízká řada, dovnitř je dobře vidět
    float i = floor(p.x / 0.62), x = p.x - (i + 0.5) * 0.62, a = uh1(i * 7.1 + r * 17.0);
    o = uWare(vec2(x, y), vec2(0.12 + 0.07 * a, 0.19 + 0.10 * a), a);
  } else {
    float i = floor(p.x / 0.42), x = p.x - (i + 0.5) * 0.42, a = uh1(i * 8.3 + r * 19.0), h = 0.16 + 0.42 * a;
    o = uWare(vec2(x, y), vec2(0.10 + 0.08 * uh1(a * 31.0), h), a); o.a *= step(0.22, a);
  }
  return o;
}
/** pokoj za sklem: odražené světlo a jeho barva; w = svítivost v noci */
vec4 uRoom(vec2 q, vec3 dir, UCell c, float r) {
  bool shop = c.type == 3 || c.type == 4;
  float r2 = uh1(r * 91.7 + 3.1), r3 = uh1(r * 57.3 + 7.7), r4 = uh1(r * 33.1 + 1.9);
  float half_ = max(c.bay * 0.5 - 0.08, c.r.x + 0.1), depth = shop ? 4.5 : 3.2 + 2.0 * r2;
  float floorY = shop ? 0.05 : c.ground > 0.5 ? 0.35 : 0.02, ceilY = shop ? 3.15 : max(c.r.z + 0.18, c.ground > 0.5 ? 3.0 : gFh - 0.3);
  // dopad paprsku: boční stěny, podlaha nebo strop, zadní stěna
  vec3 inv = 1.0 / (abs(dir) + 1e-5) * vec3(sign(dir.x + 1e-6), sign(dir.y + 1e-6), 1.0);
  float tx = ((dir.x > 0.0 ? half_ : -half_) - q.x) * inv.x, ty = ((dir.y > 0.0 ? ceilY : floorY) - q.y) * inv.y, tz = depth;
  float t = min(tx, min(ty, tz));
  vec3 p = vec3(q, 0.0) + dir * t;
  vec3 paint = r3 < 0.3 ? vec3(0.72, 0.66, 0.54) : r3 < 0.5 ? vec3(0.55, 0.62, 0.52) : r3 < 0.65 ? vec3(0.50, 0.58, 0.66) : r3 < 0.8 ? vec3(0.70, 0.52, 0.42) : vec3(0.74, 0.72, 0.68);
  vec3 col = paint;
  if (shop) {
    paint = gShop == 5 || gShop == 8 || gShop == 9 || gShop == 13 || gShop == 1 ? vec3(0.70, 0.70, 0.67) : gPub ? vec3(0.50, 0.40, 0.25) : gShop == 4 ? vec3(0.27, 0.19, 0.13) : gShop == 10 ? vec3(0.56, 0.54, 0.50) : gLook == 0 ? vec3(0.66, 0.58, 0.45) : gLook == 1 ? vec3(0.46, 0.50, 0.44) : gLook == 2 ? vec3(0.64, 0.61, 0.55) : vec3(0.48, 0.42, 0.35);
    col = paint;
  }
  float h = p.y - floorY;
  if (t == ty) {
    if (dir.y > 0.0) col = vec3(0.80);
    else {
      float plank = fract(p.x * 6.0);
      col = mix(vec3(0.36, 0.22, 0.12), vec3(0.46, 0.30, 0.17), uh1(floor(p.x * 6.0) + r * 40.0)) * (0.85 + 0.15 * smoothstep(0.0, 0.08, plank));
      if (shop && (gShop == 1 || gShop == 5 || gShop == 8 || gShop == 13 || gShop == 10)) col = vec3(0.44, 0.43, 0.41) * (abs(fract(p.x / 0.4) - 0.5) > 0.48 || abs(fract(p.z / 0.4) - 0.5) > 0.48 ? 0.8 : 1.0);
      if (shop && gLook == 2 && (gShop == 3 || gShop == 15)) col = mod(floor(p.x / 0.3) + floor(p.z / 0.3), 2.0) < 0.5 ? vec3(0.56, 0.54, 0.50) : vec3(0.15, 0.14, 0.13);
      if (gPub && shop) col *= 0.7;
      if (!shop && abs(p.z - depth * 0.5) < 0.9 && abs(p.x) < half_ * 0.6) col = mix(vec3(0.45, 0.13, 0.10), vec3(0.18, 0.24, 0.36), step(0.5, r4));
    }
  } else if (shop && (t == tz || (gShop != 3 && gShop != 4 && gShop != 15 && p.z > 0.6))) {
    // obchody mají vybavení i na bočních stěnách, z chodníku jsou vidět víc než zadní; jediné volání pro obě
    bool back = t == tz;
    col = uShopBack(vec2(back ? p.x : p.z - 2.55, h), back ? r : fract(r + (p.x > 0.0 ? 0.37 : 0.61)), back ? half_ : 1.95, paint);
  } else if (shop) {
    // podniky: obklad do výšky stolu, v pivnici tmavý táflunk; obrazů je podle rozestavění různě, protější stěny je mají posunuté
    float top = gPub ? 1.45 : gShop == 4 ? 1.10 : 0.95; vec3 wood = gPub ? vec3(0.21, 0.12, 0.065) : gShop == 4 ? vec3(0.13, 0.08, 0.055) : gLook == 2 ? vec3(0.34, 0.37, 0.33) : vec3(0.29, 0.18, 0.10);
    if (gShop == 3 || gShop == 4 || gShop == 15) {
      if (h < top) col = wood * (abs(fract(p.z / 0.32) - 0.5) < 0.46 && h > 0.12 && h < top - 0.05 ? 1.0 : 0.62);
      // podíl prázdných míst: koktejlový bar a výdejní okno skoro bez obrazů, kavárna s kulatými jich má nejvíc
      float bare = gPub ? 0.30 : gShop == 4 ? (gLook == 1 ? 1.0 : 0.45) : gShop == 15 ? (gLook == 3 ? 0.75 : gLook == 1 ? 0.50 : 0.15) : gLook == 2 ? 0.80 : gLook == 0 ? 0.20 : 0.50;
      float wall = p.x > 0.0 ? 5.0 : 0.0, pitch = gPub ? 0.85 : 1.20, z = p.z + pitch * uh1(r * 13.0 + wall), i = floor(z / pitch), a = uh1(i * 3.0 + r * 21.0 + wall); bool disc = gShop == 15 && gLook == 2;
      vec2 v = vec2(z - (i + 0.5) * pitch, h - (gPub ? 2.02 : 1.80) - 0.12 * fract(a * 11.0)), d = abs(v) - vec2(0.17 + 0.15 * a, 0.20 + 0.10 * fract(a * 7.0)); float edge = disc ? length(v) - 0.25 : max(d.x, d.y);
      if (edge < 0.0 && uh1(i * 7.0 + r * 5.0 + wall) > bare) col = edge > -0.03 ? (a > 0.55 ? vec3(0.40, 0.29, 0.12) : vec3(0.09, 0.07, 0.06)) : mix(uGoods(a * 3.0), vec3(0.60, 0.52, 0.38), unoise(v * 6.0 + a * 40.0));
    }
  } else if (t == tz) {
    // dveře, obraz a skříň nebo knihovna
    float dx = p.x - half_ * (r4 - 0.5) * 1.2;
    if (abs(dx) < 0.42 && h < 2.02) col = mix(vec3(0.78, 0.76, 0.70), vec3(0.40, 0.25, 0.14), step(0.5, r2)) * (0.8 + 0.2 * step(0.06, abs(abs(dx) - 0.3)));
    float px = p.x + half_ * (r4 - 0.5) * 1.1;
    if (abs(px) < 0.36 && abs(h - 1.65) < 0.26) col = abs(px) > 0.32 || abs(h - 1.65) > 0.22 ? vec3(0.42, 0.30, 0.12) : mix(vec3(0.25, 0.36, 0.40), vec3(0.60, 0.44, 0.28), unoise(p.xy * 6.0 + r * 30.0));
  } else {
    // boční stěna: skříň nebo police
    if (p.z > 1.0 && p.z < 2.6 && h < 2.1 && r2 > 0.4) {
      float row = floor(h / 0.35), slot = floor(p.z * 14.0 + row * 3.0);
      col = r4 > 0.5 ? mix(vec3(0.24, 0.15, 0.09), uGoods(slot * 0.13 + row * 0.37), step(0.12, fract(h / 0.35)) * step(fract(h / 0.35), 0.85)) : vec3(0.42, 0.27, 0.16);
    }
  }
  // kouty místnosti jsou tmavší
  float corner = min(min(half_ - abs(p.x), min(p.y - floorY, ceilY - p.y)), depth - p.z);
  corner = 0.62 + 0.38 * smoothstep(-0.02, 0.45, t == tz ? min(half_ - abs(p.x), min(p.y - floorY, ceilY - p.y)) : depth - p.z);
  vec3 lamp = vec3(p.x, p.y - ceilY + 0.55, p.z - depth * 0.5);
  float glow = 0.35 + 1.5 / (1.0 + 1.1 * dot(lamp, lamp));
  float day = shop ? 0.55 : 0.10 + 0.55 * exp(-0.55 * p.z);
  col *= corner;
  // lustr v dráze paprsku
  vec3 lc = vec3(0.0, ceilY - 0.55, depth * 0.5) - vec3(q, 0.0);
  float ld = length(lc - dir * dot(lc, dir) / dot(dir, dir));
  float bulb = shop ? 0.0 : (1.0 - smoothstep(0.13, 0.17, ld)) * step(dot(lc, dir) / dot(dir, dir), t);
  vec4 res = vec4(col * day, glow);
  uRoomLit = col * glow + bulb * 4.0;
  if (shop) {
    // kulisa uprostřed místnosti, závěsná svítidla a zboží těsně za sklem
    float zm = gShop == 15 && gLook == 1 ? 0.65 : gShop == 3 || gShop == 15 || gPub ? 1.25 : gShop == 4 ? (gLook == 1 ? 1.6 : 3.0) : 2.3; vec2 m = q + dir.xy * zm;
    if (zm < t && gShop != 10) { vec4 o = uShopMid(m - vec2(0.0, floorY), r); res.rgb = mix(res.rgb, o.rgb * 0.55, o.a); uRoomLit = mix(uRoomLit, o.rgb * 1.25, o.a); }
    if (gShop == 3 || gShop == 4 || gShop == 15) {
      vec2 l = q + dir.xy * 1.5; l.x -= (floor(l.x / 1.15) + 0.5) * 1.15; float shade = uBox(l, vec2(0.0, 2.24), vec2(0.13 * clamp((2.36 - l.y) / 0.24, 0.2, 1.0), 0.09));
      res.rgb = mix(res.rgb, vec3(0.07, 0.06, 0.05), max(shade, uBox(l, vec2(0.0, 2.75), vec2(0.006, 0.42)))); float g = uBox(l, vec2(0.0, 2.14), vec2(0.10, 0.018)); uRoomLit = mix(uRoomLit, vec3(0.05), shade) + 3.0 * g;
    }
    if (c.type == 3) { vec4 o = uShopFront(q + dir.xy * 0.45, r, c.r.x); res.rgb = mix(res.rgb, o.rgb * 0.62, o.a); uRoomLit = mix(uRoomLit, o.rgb * 1.2, o.a); }
    if (gShop == 10 && r2 < 0.6) {
      // prázdný výklad bývá zevnitř zalepený papírem
      float seam = abs(fract(q.x / 0.9 + r3) - 0.5); vec3 paper = vec3(0.50, 0.41, 0.29) * (0.88 + 0.18 * unoise(q * vec2(3.0, 1.2) + r * 20.0)) * (seam > 0.488 ? 0.75 : 1.0);
      float on = step(q.y, 2.1 + 0.5 * r4); res.rgb = mix(res.rgb, paper * 0.5, on); uRoomLit = mix(uRoomLit, paper * 0.2, on);
    }
  }
  return res;
}
`;

const facadeOwn = /* glsl */ `
// domy s okny a holé zdi (styly 0–3 a panel); ostatní pláště kreslí běžná větev
bool uOwnFacade() {
  if (vGabK.y > 1.05) return true;
  // Záporná část běžné venkovní zdi pokračuje stejným soklem a stejným sklonem jako parter.
  if (vFac.y <= 0.0 && !(vGabK.x == 1.0 && vGabK.y == 0.0)) return false;
  float style = floor(vWal.w + 0.5); if (style > ${f1(GABLE_STYLE)} - 0.5) style -= ${f1(GABLE_STYLE)};
  return style < 3.5 || abs(style - ${f1(PANEL_STYLE)}) < 0.5;
}
`;

const facadeSetup = /* glsl */ `
{
  uUp = viewMatrix[1].xyz;
  vec3 nv = normalize(vNormal);
  uPos = vGabK.y > 1.05 ? vGab : vFac.xy;
  float sgn = sign(dFdx(uPos.x) * dFdy(uPos.y) - dFdy(uPos.x) * dFdx(uPos.y));
  uT = normalize(cross(uUp, nv) + vec3(1e-6)) * (sgn == 0.0 ? 1.0 : sgn);
  uGx = dFdx(uPos); uGy = dFdy(uPos);
  uAA = max(abs(uGx) + abs(uGy), vec2(1e-4));
  uPx = 0.6 * uAA.y + 0.4 * uAA.x;
}
`;

/** místo, kam Buildings.ts vloží kresbu stahované rolety (stejnou jako v běžném shaderu) */
export const SHUTTER_SLOT = '//ULTRA_SHUTTERS\n';
const shutters = SHUTTER_SLOT;

const facadeBranch = /* glsl */ `
  uOwn = true;
  gLen = floor(vFac.z * 20.0 + 0.5) / 20.0; gBay = vWal.x; gFh = vWal.y; gH = vWal.z;
  gGable = step(${f1(GABLE_STYLE)} - 0.5, vWal.w);
  gStyle = floor(vWal.w - ${f1(GABLE_STYLE)} * gGable + 0.5);
  gPanel = gStyle > 6.5; gStep = vFac.w; { float k = uGx.x * uGy.y - uGx.y * uGy.x; gStepU = abs(k) > 1e-12 ? clamp((dFdx(vFac.w) * uGy.y - dFdy(vFac.w) * uGx.y) / k, -0.3, 0.3) : 0.0; } gEdge = step(0.6, gLen); gWall = gEdge * (1.0 - gGable);
  gPlan = vShopPlan != 0u; gFull = (vShopPlan & 0x20000u) != 0u; gPlanBits = vShopPlan;
  gFrame = vGabK.y > 1.05; gCurved = false; gSide = vec2(0.0);
  if (gFrame) {
    float w = vGabK.y, r = floor(vGabK.x / ${f1(GABLE_PACK)}), style;
    gCurved = w > ${f1(GABLE_CURVED)}; if (gCurved) w -= ${f1(GABLE_CURVED)};
    style = floor(w / ${f1(GABLE_DECOR)}); gH = w - style * ${f1(GABLE_DECOR)};
    gSide = vec2(floor(vGabK.x - r * ${f1(GABLE_PACK)}), r) * 0.1; gLen = gSide.x + gSide.y;
    gGable = 1.0; gEdge = min(style, 1.0); gStyle = max(style - 1.0, 0.0); gWall = 0.0; gPanel = false;
    gBay = 2.15; gFh = 2.9; gStep = 0.0; gPlan = false; gFull = false;
  }
  vec3 paint = diffuseColor.rgb;
  #ifdef USE_COLOR
  vec3 seed = floor(vColor.rgb * 255.0 + 0.5);
  #else
  vec3 seed = vec3(7.0);
  #endif
  float hs = uh2(vec2(seed.r + seed.b * 3.0, seed.g + 17.0 * gStyle)) + (gFrame ? floor(gH * 0.5) : floor(vGabEnds.x + 0.5)) * 0.137; // zeď: los domu (addHouseDraws), štít: jeho výška
  gHs = vec4(uh1(hs * 311.0 + 1.0), uh1(hs * 173.0 + 5.0), uh1(hs * 97.0 + 9.0), uh1(hs * 53.0 + 13.0));

  // historické jádro: hladké domy dostanou štuk, ostatní bohatší; k okraji jádra plynule mizí
  gRich = max(${OLD_TOWN.map(([x, z, r]) => `1.0 - smoothstep(${f1(r - 90)}, ${f1(r)}, length(vFireWorldXZ - vec2(${f1(x)}, ${f1(z)})))`).join(', ')});
  if (gPanel || gEdge < 0.5 || (!gFrame && gH < 7.0) || gLen < 4.5) gRich = 0.0;
  gAmp = 1.0; gKind = uh1(hs * 41.0 + 3.0); gMedal = -1.0;
  if (gRich > 0.01 && gStyle < 0.5) { gAmp = gFrame ? 1.0 : gRich; gStyle = 1.0 + floor(gHs.y * 2.99); }
  if (gRich > 0.01 && gWall > 0.5 && gLen > 7.0 && gHs.z > 0.35) gMedal = gHs.y > 0.45 ? -1.0 : gBay * floor(gLen / gBay * 0.5 + 0.25);

  vec3 nv = normalize(vNormal), Vt = vec3(dot(vViewPosition, uT), dot(vViewPosition, uUp), dot(vViewPosition, nv));
  vec2 vt = Vt.xy / max(Vt.z, 1e-3);
  float slope = length(vt); if (slope > 9.0) vt *= 9.0 / slope;
  vec3 S = vec3(0.0, 0.0, -1.0);
  #if NUM_DIR_LIGHTS > 0
  S = vec3(dot(directionalLights[0].direction, uT), dot(directionalLights[0].direction, uUp), dot(directionalLights[0].direction, nv));
  #endif
  vec2 st = S.xy / max(S.z, 0.05);
  float detail = 1.0 - smoothstep(mix(0.03, 0.07, gRich), mix(0.075, 0.17, gRich), uPx), e = max(0.010, uPx * 1.2);
  vec2 p = uPos, pw = p;
  float h = 0.0, hm = ${RELIEF_MAX};
  bool deco = gWall + gGable * gEdge > 0.5 && detail > 0.0;
  // 1. paprsek od oka vrstvou štuku před zdí
  if (deco) {
    float prev = hm;
    // krok zhruba po pixelu: z dálky stačí pár kroků, zblízka a z boku až 18
    float steps = clamp(ceil(length(vt) * hm * detail / max(uPx, 0.012)), 3.0, 18.0);
    for (int i = 1; i <= 18; i++) {
      if (float(i) > steps) break;
      float hi = hm * (1.0 - float(i) / steps);
      vec2 q = p + vt * hi * detail;
      if (uRelief(q, e) > hi + 1e-4) {
        float lo = hi, top = prev;
        for (int k = 0; k < (uPx > 0.02 ? 3 : 5); k++) { float m = 0.5 * (lo + top); if (uRelief(p + vt * m * detail, e) > m) lo = m; else top = m; }
        h = lo; pw = p + vt * lo * detail;
        break;
      }
      prev = hi;
    }
  }
  UCell c = uCell(pw);
  float r = uh2(vec2(c.bi + 31.0 * c.fl, floor(gLen * 20.0) + hs * 40.0));
  float hole = c.type == 0 || h > 0.004 ? 1.0 : uHole(c, vec2(c.x, c.y));
  float shopFront = c.type == 3 || c.type == 4 ? 1.0 : 0.0, door = 0.0;
  float v = c.v;
  wash = 1.0 - smoothstep(3.0, 12.0, v);
  // štuk: na barevném domě světlý, na bílém a smetanovém pískovcový nebo okrový, aby se kreslil i z dálky
  float pale = smoothstep(0.50, 0.66, dot(paint, vec3(0.3, 0.59, 0.11))) * (1.0 - gHs.x * 0.35);
  vec3 cream = mix(mix(paint, vec3(0.95, 0.93, 0.88), 0.5 + 0.25 * gRich), gHs.w < 0.5 ? vec3(0.56, 0.44, 0.29) : gHs.w < 0.8 ? vec3(0.47, 0.44, 0.38) : vec3(0.66, 0.42, 0.24), pale * (0.35 + 0.4 * gRich));
  if (hole < 0.0) {
    // 2. otvor: kvádr hluboký c.d; paprsek končí na ostění, nebo na rovině okna
    vec2 q = vec2(c.x, c.y), dir = -vt;
    float d = c.d, t = d; vec3 n = vec3(0.0, 0.0, 1.0);
    // u paprsku rovnoběžného s hranou musí zůstat znaménko, jinak by na výšce oka protla sklo čárka omítky
    float tx = ((dir.x > 0.0 ? c.r.x : -c.r.x) - q.x) / (dir.x > 0.0 ? max(dir.x, 1e-5) : min(dir.x, -1e-5));
    float ty = ((dir.y > 0.0 ? c.r.z : c.r.y) - q.y) / (dir.y > 0.0 ? max(dir.y, 1e-5) : min(dir.y, -1e-5));
    if (tx < t) { t = tx; n = vec3(-sign(dir.x), 0.0, 0.0); }
    if (ty < t) { t = ty; n = vec3(0.0, -sign(dir.y), 0.0); }
    vec2 qe = q + dir * min(t, d);
    if (qe.y > c.r.w && length(qe - vec2(0.0, c.r.w)) > c.r.x) {
      // záklenek portálu
      vec2 o = q - vec2(0.0, c.r.w); float a = dot(dir, dir), b = dot(o, dir), k = dot(o, o) - c.r.x * c.r.x;
      t = clamp((-b + sqrt(max(b * b - a * k, 0.0))) / max(a, 1e-6), 0.0, d);
      qe = q + dir * t; vec2 arch = qe - vec2(0.0, c.r.w); n = vec3(-arch / max(length(arch), 1e-4), 0.0);
    }
    vec2 lit2 = qe + st * t; // kudy sem jde Slunce lícem zdi
    float open_ = S.z > 0.0 ? 1.0 - smoothstep(-0.015 - uPx, 0.005 + uPx, uHole(c, lit2)) : 0.0;
    // parapet a nadokenní římsa před otvorem také stíní
    if (open_ > 0.0 && deco) for (int i = 1; i <= 4; i++) { float hi = hm * float(i) / 4.0; open_ *= 1.0 - smoothstep(0.0, 0.03, uRelief(pw + (lit2 - q) + st * hi, e) - hi); }
    uSun = uSpec = open_;
    if (t < d - 1e-3) {
      // ostění: omítka nebo kámen, do hloubky tmavne
      vec2 tp = abs(n.x) > 0.5 ? vec2(t, qe.y) : vec2(qe.x, t);
      diffuseColor.rgb = (shopFront > 0.5 ? paint * 0.55 : c.type == 6 ? paint * 0.92 : cream) * mix(vec3(1.0), usTint(${L.plaster}, tp + r, 1.5), 0.7);
      uN = n; uCav = mix(1.0, 0.55, clamp(t / max(d, 1e-4), 0.0, 1.0)); uRough = 0.9;
      if (n.y > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, c.type == 6 ? vec3(0.42, 0.40, 0.37) : vec3(0.50, 0.50, 0.49), 0.6);
    } else {
      isWin = 1.0;
      vec3 frameCol = gPanel ? vec3(0.86) : gHs.w < 0.55 ? vec3(0.86, 0.84, 0.78) : gHs.w < 0.72 ? vec3(0.30, 0.17, 0.09) : gHs.w < 0.86 ? vec3(0.62, 0.60, 0.54) : vec3(0.16, 0.22, 0.17);
      vec3 shopCol = gHs.x < 0.3 ? vec3(0.10, 0.16, 0.13) : gHs.x < 0.55 ? vec3(0.22, 0.11, 0.06) : gHs.x < 0.75 ? vec3(0.09, 0.11, 0.16) : vec3(0.30, 0.09, 0.07);
      float shade = 1.0;
      if (c.type == 6) {
        // lodžie: zadní stěna s dveřmi a oknem, vlastní zapuštění už se nepočítá
        c.r = vec4(c.bay * 0.36, 0.25 * c.ks, 2.55 * c.ks, 9.0);
        shade = 0.72;
      }
      if (c.type == 2) {
        // domovní dveře: dvě křídla s výplněmi, nahoře prosklený nadsvětlík
        isWin = 0.0; door = 1.0;
        float leaf = abs(qe.x) - 0.325, py = qe.y;
        vec2 pc = vec2(abs(leaf), py < 1.05 ? abs(py - 0.56) : abs(py - 1.62)), ps = vec2(0.20, py < 1.05 ? 0.32 : 0.46);
        float panel = max(pc.x - ps.x, pc.y - ps.y);
        vec3 wood = gHs.y < 0.45 ? vec3(0.24, 0.13, 0.07) : gHs.y < 0.7 ? vec3(0.09, 0.16, 0.12) : gHs.y < 0.85 ? vec3(0.30, 0.10, 0.07) : vec3(0.15, 0.10, 0.08);
        // na natřených vratech je z dřeva znát jen kresba, ne barva
        vec3 vein = usTint(${L.wood}, vec2(qe.y, qe.x) + r, 1.1);
        vec3 col = wood * (gHs.y < 0.45 || gHs.y >= 0.85 ? mix(vec3(1.0), vein, 0.85) : vec3(0.72 + 0.28 * dot(vein, vec3(0.3333))));
        vec3 wn = usB(${L.wood}, vec2(qe.y, qe.x) + r, 1.1); uRough = 0.35 + 0.4 * wn.z;
        uN = normalize(vec3((wn.y - 0.5) * 0.6, (wn.x - 0.5) * 0.6, 1.0));
        float bevel = uband(-0.05, 0.0, panel, 0.012) * detail;
        vec2 bd = pc.x - ps.x > pc.y - ps.y ? vec2(sign(leaf) * sign(qe.x), 0.0) : vec2(0.0, sign(py - (py < 1.05 ? 0.56 : 1.62)));
        uN = normalize(uN + vec3(-bd * 0.9 * bevel, 0.0));
        col *= 1.0 - 0.55 * bevel * step(-0.012, panel);
        col *= 1.0 - 0.75 * (1.0 - smoothstep(0.004, 0.012 + uPx, abs(qe.x)));
        // klika a štítek
        if (abs(qe.x - 0.07) < 0.022 && abs(py - 1.08) < 0.11) { col = vec3(0.55, 0.42, 0.18); uRough = 0.3; }
        float fan = py - 2.2;
        if (fan > 0.0) {
          vec2 o = vec2(qe.x, py - 2.25); float ang = atan(o.x, max(o.y, 0.0)) / 0.5236;
          float bar = min(min(c.r.x - length(o) - 0.05, abs(fract(ang + 0.5) - 0.5) * 0.5236 * length(o) - 0.014), min(abs(length(o) - 0.28) - 0.012, fan - 0.06));
          if (bar > 0.0) { glass = 1.0; gRoom = 1.0; col = vec3(0.035, 0.04, 0.045); lit = step(0.45, r) * 0.35; litCol = vec3(1.0, 0.72, 0.4); uRough = 0.08; uN = vec3(0.0, 0.0, 1.0); }
          else uN = vec3(0.0, 0.0, 1.0);
        }
        diffuseColor.rgb = col;
        uCav = 0.75;
      } else {
        float fr = uFrame(qe, c), frame = 1.0 - smoothstep(-0.5 * uPx, 0.5 * uPx + 0.002, fr);
        vec3 fc = shopFront > 0.5 ? shopCol : frameCol;
        // sklo leží 4 cm za rámem: z boku je vidět tloušťka příčlí
        vec2 qg = qe + dir * 0.04;
        float fr2 = uFrame(qg, c), side = (1.0 - smoothstep(-0.5 * uPx, 0.5 * uPx + 0.002, fr2)) * (1.0 - frame);
        vec3 rayIn = vec3(dir, 1.0);
        if (shopFront > 0.5) uShopAt(c.bi, r);
        vec4 room = uRoom(qg, rayIn, c, r);
        // zavřená provozovna má uvnitř šero
        vec3 inside = room.rgb * (shopFront > 0.5 && !gShopOpen ? 0.45 : 1.0);
        float hw = c.r.x, wy = (qg.y - c.r.y) / (c.r.z - c.r.y), rc = uh1(r * 211.0);
        // záclony a závěsy 10 cm za sklem, rolety; ve výlohách nejsou
        if (shopFront < 0.5) {
          vec2 qc = qg + dir * 0.10;
          float ax = abs(qc.x) / hw, fold = 0.5 + 0.5 * sin(qc.x * 46.0 + 2.0 * sin(qc.y * 1.7 + r * 9.0) + r * 20.0);
          fold = mix(0.6, fold, 1.0 - smoothstep(0.02, 0.06, uPx));
          float net = 0.0; vec3 cloth = vec3(0.80, 0.79, 0.75);
          if (rc < 0.42) net = 0.62 + 0.22 * fold;                                    // záclona přes celé okno
          else if (rc < 0.62) { net = step(0.52 + 0.10 * uh1(rc * 90.0), ax); cloth = mix(vec3(0.62, 0.50, 0.36), vec3(0.40, 0.16, 0.13), step(0.5, uh1(rc * 131.0))); } // závěsy
          else if (rc < 0.76) { net = step(0.35 + 0.6 * uh1(rc * 71.0), wy); cloth = vec3(0.70, 0.67, 0.60); fold = 0.75; } // roleta
          else if (rc < 0.84) { net = step(0.35, fract(qc.y * 22.0)) * step(0.2, wy); cloth = vec3(0.72); fold = 0.8; } // žaluzie
          if (c.ground > 0.5 && gGable < 0.5) net = max(net, 0.55);
          vec3 lit3 = cloth * (0.55 + 0.45 * fold);
          inside = mix(inside, lit3 * 0.42, net);
          uRoomLit = mix(uRoomLit, lit3 * (0.55 + 0.25 * uRoomLit), net);
        }
        glass = (1.0 - frame) * (1.0 - side);
        vec3 vein = usTint(${L.wood}, qe.yx + r, 0.8);
        // olejový nátěr výlohy je hladký, z dřeva pod ním je znát jen slabá kresba; kresba dřeva zůstává na mořených rámech
        bool stained = gHs.x >= 0.3 && gHs.x < 0.55;
        vec3 fcol = fc * (shopFront < 0.5 ? mix(vec3(1.0), vein, 0.18) : stained ? mix(vec3(1.0), vein, 0.5) : vec3(1.0 + 0.10 * (clamp(dot(vein, vec3(0.3333)), 0.3, 1.7) - 1.0)));
        float bevel = clamp(-fr / 0.012, 0.0, 1.0);
        diffuseColor.rgb = mix(mix(inside, fcol * 0.45, side), fcol * mix(0.72, 1.0, bevel), frame);
        uRough = mix(mix(0.6, 0.45, shopFront), 0.06, glass);
        if (c.type == 4) {
          float ax = abs(qe.x), low = step(qe.y, 2.32), gap = min(abs(ax - c.r.x + 0.07), ax);
          // spáry mezi křídly a zárubní, zapuštěná výplň dole
          diffuseColor.rgb *= 1.0 - 0.7 * low * frame * (1.0 - smoothstep(0.003, 0.007 + uPx, gap));
          float ring = max(abs(ax - c.r.x * 0.5 + 0.03) - 0.20, abs(qe.y - 0.36) - 0.17);
          diffuseColor.rgb *= 1.0 - 0.45 * uband(-0.018, 0.0, ring, 0.004 + uPx) * detail;
          // svislé madlo na každém křídle
          float grip = max(abs(ax - 0.040) - 0.011, abs(qe.y - 1.20) - 0.28);
          if (grip < 0.0) { diffuseColor.rgb = vec3(0.50, 0.44, 0.32) * (0.75 + 0.25 * step(ax, 0.040)); uRough = 0.28; }
          // kamenný práh
          if (qe.y < c.r.y + 0.06) { diffuseColor.rgb = vec3(0.40, 0.39, 0.36) * mix(vec3(1.0), usTint(${L.stone}, qe * 1.3 + r, 1.6), 0.7); uRough = 0.85; }
        }
        // staré sklo je mírně zvlněné a každá tabulka trochu jinak nakloněná
        vec2 pane = vec2(step(0.0, qe.x), step(c.r.y + 0.68 * (c.r.z - c.r.y), qe.y));
        vec2 tilt = (vec2(uh2(pane + r * 91.0), uh2(pane + r * 37.0 + 5.0)) - 0.5) * 0.06;
        tilt += (vec2(unoise(qe * 5.0 + r * 60.0), unoise(qe * 5.0 + r * 60.0 + 40.0)) - 0.5) * (gPanel || shopFront > 0.5 ? 0.008 : 0.03);
        uN = normalize(vec3(tilt * glass, 1.0));
        uSun *= mix(1.0, 0.0, glass); // Slunce kreslí jen odlesk na skle (viz konec shaderu), místnost ne
        uCav = mix(1.0, shade, 1.0 - glass) * mix(0.8, 1.0, smoothstep(0.0, 0.18, min(c.r.x - abs(qe.x), c.r.z - qe.y)));
        uCav = mix(uCav, 1.0, glass);
        float share = uLit.x, r2 = fract(r * 7.31), r3 = fract(r * 13.7);
        lit = step(1.0 - share, r) * glass * (0.40 + 0.45 * r2);
        // výklady svítí podle otevírací doby, po zavření zůstane u části tlumené světlo
        if (shopFront > 0.5) lit = glass * (gShop == 10 ? 0.0 : gShopOpen ? (gPub ? 0.38 : gShop == 4 ? 0.48 : 0.62) : step(0.5, fract(gOwn * 7.31)) * 0.09);
        gRoom = shopFront > 0.5 ? 2.0 : 1.0;
        litCol = mix(vec3(1.0, 0.68, 0.34), vec3(0.95, 0.88, 0.74), step(0.72, r3)) * uRoomLit * 1.6;
        if (shopFront > 0.5) {
          // světlé regály a figuríny blízko lampy by přepálily do bíla: nad 0,5 jas přibývá pozvolna, nejvýš k 0,85; žárovka (nad 2,5) svítí dál naplno
          litCol = uShopLight() * uRoomLit * 1.45;
          float top = max(litCol.r, max(litCol.g, litCol.b));
          if (top > 0.5 && uRoomLit.r < 2.5) litCol *= (0.85 - 0.35 * exp((0.5 - top) / 0.55)) / top;
        }
        officeFront = 0.0;
        // zavřený obchod mívá za sklem mříž; zdálky zbude jen její průměr
        if (shopFront > 0.5 && !gShopOpen && gShop != 3 && gShop != 15 && gShop != 9 && gShop != 10 && fract(gOwn * 31.7) < 0.45) {
          vec2 gp = qg + dir * 0.12; gp = vec2(gp.x + gp.y, gp.x - gp.y) / 0.17; vec2 gd = abs(fract(gp) - 0.5) * 0.17;
          float bars = mix(1.0 - smoothstep(0.006, 0.010 + uPx, min(gd.x, gd.y)), 0.16, smoothstep(0.02, 0.07, uPx)) * glass;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.21, 0.22), bars); lit *= 1.0 - bars;
        }
        if (shopFront > 0.5) { ${shutters} }
      }
    }
  } else {
    // 3. zeď: normála z výšky štuku, stín, omítka
    vec2 dn = vec2(0.0);
    float hc = 0.0;
    if (deco) {
      float w = max(0.006, uPx * 0.7);
      hc = uRelief(pw, e);
      dn = vec2(uRelief(pw + vec2(w, 0.0), e) - uRelief(pw - vec2(w, 0.0), e), uRelief(pw + vec2(0.0, w), e) - uRelief(pw - vec2(0.0, w), e)) / (2.0 * w);
      dn = clamp(dn, -3.0, 3.0) * detail;
      if (S.z > 0.0) {
        float occ = 0.0;
        float n = clamp(ceil(length(st) * (hm - h) / max(uPx * 1.5, 0.03)), 3.0, 10.0);
        for (int i = 1; i <= 10; i++) {
          if (float(i) > n) break;
          float k = float(i) / n, hi = h + (hm - h) * k * k + 0.004;
          occ = max(occ, smoothstep(0.0, 0.02, uRelief(pw + st * (hi - h), e) - hi));
        }
        uSun = uSpec = 1.0 - occ * detail;
      }
      // u paty vystouplých prvků je kout tmavší
      float around = 0.25 * (uRelief(pw + vec2(0.07, 0.0), e) + uRelief(pw - vec2(0.07, 0.0), e) + uRelief(pw + vec2(0.0, 0.10), e) * 1.6 + uRelief(pw - vec2(0.0, 0.07), e) * 0.4);
      uCav = 1.0 - clamp((around - hc) * 5.0, 0.0, 0.45) * detail;
    } else hc = deco ? 0.0 : gWall + gGable > 0.5 ? uRelief(pw, max(e, 0.06)) : 0.0;
    if (gFrame) v += 20.0;
    float raised = smoothstep(0.012, 0.03, hc), sokl = c.ground * (1.0 - ustep(0.52, v, 0.02 + uPx)) * gWall;
    vec2 tp = pw + vec2(gHs.x, gHs.y) * 13.0;
    bool blank = gEdge < 0.5 && gLen < 0.05; // zdivo podloubí a krátké kouty (ARCADE_WALL) mají omítku průčelí
    float layer = blank ? ${L.render} : ${L.plaster}, size = blank ? 1.7 : 2.3;
    // dvě měřítka téže omítky a velké skvrny: opakování není vidět ani z dálky
    vec3 tint = usTint(layer, tp, size) * mix(vec3(1.0), usTint(${L['plaster-worn']}, tp.yx * 1.03 + 3.7, 7.3), 0.55);
    vec3 nm = usB(layer, tp, size);
    float cloud = unoise(tp * 0.23) * 0.6 + unoise(tp * vec2(0.9, 0.35) + 9.0) * 0.4;
    float age = 0.35 + 0.65 * gHs.w;
    vec3 col = mix(paint, cream, raised * (gPanel ? 0.0 : 0.95));
    col *= mix(vec3(1.0), tint, blank ? 0.8 : 0.55) * (1.0 + (cloud - 0.5) * 0.22 * age);
    uRough = 0.82 + 0.16 * nm.z;
    vec2 bump = (nm.xy - 0.5) * (blank ? 1.3 : 0.7);
    // sokl a bosáž z kamene
    float stone = max(sokl, step(1.5, gStyle) * step(gStyle, 2.5) * c.ground * step(v, 3.24) * step(0.3, gHs.z));
    if (gPanel) stone *= 0.4;
    if (stone > 0.01) {
      vec3 rock = mix(vec3(0.50, 0.46, 0.39), vec3(0.36, 0.36, 0.36), step(0.6, gHs.x) * sokl);
      vec2 bl = floor(vec2(pw.x / 0.9 + 0.5 * mod(floor(v / 0.42), 2.0), v / 0.42));
      if (sokl > 0.5) bl = vec2(floor(pw.x / 1.1), -1.0);
      vec3 sc = rock * mix(vec3(1.0), usTint(${L.stone}, tp + uh2(bl) * 5.0, 1.6), 0.9) * (0.88 + 0.24 * uh2(bl + hs));
      float jx = abs(fract(pw.x / 1.1) - 0.5) * 1.1;
      sc *= 1.0 - 0.5 * sokl * ustep(0.543 - uPx, jx, 0.008 + uPx) * detail;
      col = mix(col, sc, stone); bump = mix(bump, (usB(${L.stone}, tp + uh2(bl) * 5.0, 1.6).xy - 0.5) * 1.5, stone);
      uRough = mix(uRough, 0.78, stone);
    }
    // opadaná omítka: na štítových zdech cihly, na zanedbaných průčelích jádrová vrstva jen nad soklem a pod okapem
    float bare = 0.0, peel = 0.0, peelK = 2.0, lip = 0.0, core = length(vFireWorldXZ);
    bool worn = !blank && !gFrame && gHs.w > ${WORN.city} && (gHs.w > ${WORN.core} || core > ${f1(WORN.coreEnd)});
    if (!gPanel && (blank || worn)) {
      // poloha podél zdi ze světa a posun podle směru zdi: dvě stěny nároží ani sousední domy nemají stejné skvrny
      vec3 pn = normalize(vNormal) * mat3(viewMatrix); vec2 pt = normalize(vec2(-pn.z, pn.x) + vec2(1e-6, 0.0));
      float px = gCurved ? pw.x : dot(vFireWorldXZ, pt), ps = (gCurved ? 0.0 : floor(mod(atan(pt.y, pt.x) * 8.0 + 0.5, 50.265482)) * 3.7) + gHs.x * 31.0;
      vec2 pq = vec2(px * mix(0.65, 1.6, gHs.y), pw.y * mix(0.75, 1.7, gHs.z)) + vec2(ps, ps * 1.7);
      pq += 0.9 * (vec2(unoise(pq * 0.8 + 4.0), unoise(pq * 0.8 + 17.0)) - 0.5);
      peel = unoise(pq * 0.55 + 20.0) * 0.50 + unoise(pq * 1.9) * 0.28 + unoise(pq * 5.3) * 0.14 + unoise(pq * 17.0) * (blank ? 0.08 : 0.035);
      if (blank) peelK = 0.68 - 0.05 * gHs.x + 0.6 * (1.0 - smoothstep(4.0, 10.0, v)) + 0.6 * (1.0 - smoothstep(1700.0, 1800.0, core)); // v historickém jádru jsou štíty opravené
      else {
        // nejvýš jedno místo na 11 m zdi: u země, pod okapem, nebo menší uprostřed; poloha, velikost i sklon jsou pokaždé jiné
        float pc = px / 11.0 + gHs.x * 5.0, pi = floor(pc), ph = pi * 7.3 + ps * 1.9, pa = uh1(ph + 1.0), pb = uh1(ph + 2.0), pk = uh1(ph + 3.0);
        vec2 pd = vec2((pc - pi - 0.5) * 11.0 - (pa - 0.5) * 3.0, pk < 0.45 ? v - mix(0.4, 1.9, pb) : pk < 0.75 ? gH - pw.y - mix(0.3, 1.3, pb) : v - mix(2.8, max(2.9, gH * 0.6), pb));
        pd.x += (pb - 0.5) * 1.2 * pd.y;
        float spot = (1.0 - smoothstep(0.35, 1.0, length(pd / vec2(mix(0.7, 2.3, uh1(ph + 4.0)), mix(0.5, 1.4, uh1(ph + 5.0))) / (pk < 0.75 ? 1.0 : 0.7)))) * step(uh1(ph + 6.0), core > ${f1(WORN.coreEnd)} ? 0.7 : 0.4);
        peelK = 1.05 - 0.62 * spot;
      }
      bare = smoothstep(peelK, peelK + 0.012 + uPx * 0.3, peel) * (1.0 - raised) * (1.0 - stone);
      // omítka má tloušťku: pod horní hranou odpadlého místa leží stín, dolní hranu lomu osvětlí obloha
      if (peel > peelK - 0.02 && peel < peelK + 0.10) {
        vec2 pu = pq + vec2(0.0, 0.035);
        lip = clamp((peel - unoise(pu * 0.55 + 20.0) * 0.50 - unoise(pu * 1.9) * 0.28 - unoise(pu * 5.3) * 0.14 - unoise(pq * 17.0) * (blank ? 0.08 : 0.035)) * 45.0, -1.0, 1.0);
      }
    }
    // vlhkost kolem odpadlého místa slábne do ztracena
    if (worn) col *= 1.0 - 0.16 * smoothstep(peelK - 0.16, peelK, peel) * (1.0 - raised) * (1.0 - stone);
    if (bare > 0.0) {
      // na průčelí je pod nátěrem jádrová omítka a teprve v hloubce místa cihla
      float deep = blank ? 1.0 : smoothstep(0.075, 0.115, peel - peelK + 0.03 * (unoise(pw * 9.0) - 0.5));
      vec3 under = vec3(0.0); vec2 ub = vec2(0.0);
      if (deep > 0.0) { under += deep * usA(${L.brick}, pw, 1.9) * 0.85; ub += deep * (usB(${L.brick}, pw, 1.9).xy - 0.5); }
      if (deep < 1.0) { under += (1.0 - deep) * usA(${L.render}, tp, 1.4) * vec3(0.88, 0.82, 0.73); ub += (1.0 - deep) * (usB(${L.render}, tp, 1.4).xy - 0.5); }
      float near = 1.0 - smoothstep(peelK + 0.01, peelK + 0.05, peel), chip = near * (1.0 - smoothstep(peelK + 0.004, peelK + 0.018, peel));
      under *= 1.0 - 0.38 * near * max(lip, 0.0);
      under = mix(under, vec3(0.74, 0.71, 0.65), 0.45 * chip * max(-lip, 0.0));
      col = mix(col, under, bare); bump = mix(bump, ub * 1.6, bare);
    }
    if (blank) {
      // slepá štítová zeď: komínová tělesa vystupují jako svislé pásy, vysprávky mají jiný odstín; osa ze světa navazuje i nad okapem
      vec3 wn = normalize(vNormal) * mat3(viewMatrix); float wx = dot(vFireWorldXZ, normalize(vec2(-wn.z, wn.x) + vec2(1e-6, 0.0))), wh = uh2(vec2(seed.r + seed.b * 3.0, seed.g));
      float fk = wx / 5.7 + wh * 7.0, fi = floor(fk), fx = (fk - fi - 0.5) * 5.7 + (uh2(vec2(fi, wh * 91.0)) - 0.5) * 2.2, fw = 0.36 + 0.42 * uh2(vec2(fi, 3.0 + wh * 37.0));
      // jen na zdi od země a na štítu, který na ní stojí: na nástavbě nad střechou by tělesa vypadala jako chybný stín
      float flue = step(uh2(vec2(fi, 7.0 + wh * 53.0)), 0.62) * (vFac.y > 0.0 || (gFrame && fract(vGabK.x) > 0.25) ? 1.0 : 0.0), ex = fw - abs(fx), side = flue * uband(-0.03 - uPx, 0.03 + uPx, ex, 0.02);
      col *= 1.0 - 0.34 * side; col *= 1.0 + 0.07 * flue * step(0.0, ex); bump.x += sign(fx) * 1.8 * side;
      vec2 pk = vec2(wx / 4.3 + wh * 5.0, tp.y / 3.1), pi = floor(pk), pf = (pk - pi) * vec2(4.3, 3.1); float pa = uh2(pi + wh * 61.0);
      float patch_ = step(pa, 0.34) * uband(0.35 + pa * 2.0, 3.9 - pa * 2.5, pf.x + 0.10 * unoise(pw * 3.0), 0.03 + uPx) * uband(0.3, 2.6 - pa * 2.0, pf.y + 0.10 * unoise(pw * 3.0 + 9.0), 0.03 + uPx) * (1.0 - bare);
      col *= mix(1.0, pa < 0.17 ? 0.84 : 1.13, patch_);
    }
    // vlhkost od země, stékance pod parapety a římsami, saze pod vystouplými prvky
    float damp = smoothstep(0.0, 1.0, (0.35 + 1.25 * unoise(vec2(tp.x * 0.7, 3.0)) + 0.3 * unoise(tp * 3.0) - v) / 0.55) * (0.35 + 0.65 * age) * step(-0.5, v) * (gGable > 0.5 ? 0.0 : 1.0);
    col *= mix(vec3(1.0), vec3(0.66, 0.65, 0.58), damp * (1.0 - 0.5 * stone) * 0.85);
    float under = 0.0, eaveD = gFrame ? 99.0 : gH - pw.y;
    if (c.type == 1 && gWall > 0.5) {
      // pod parapetem teče voda hlavně z jeho konců
      float below = c.r.y - 0.16 - c.y;
      under = uStreaks(pw.x, below, hs + 0.31) * (1.0 - smoothstep(c.r.x * 0.9, c.r.x + 0.26, abs(c.x))) * (0.35 + 0.65 * smoothstep(c.r.x - 0.15, c.r.x + 0.08, abs(c.x)));
    }
    float drip = uStreaks(pw.x, eaveD - 0.45, hs);
    col *= 1.0 - 0.42 * max(under, 0.6 * drip) * age;
    // prach na vodorovných hranách štuku
    col *= 1.0 - 0.22 * smoothstep(0.25, 1.2, -dn.y) * raised;
    // domovní znamení: malované pole v pozlaceném rámu
    if (gMedal > 0.0 && c.ground < 0.5) {
      vec2 mp = (pw - vec2(gMedal, ${f1(FLOOR_H)} + 1.75)) * vec2(1.35, 1.05); float md = length(mp);
      vec3 field = gHs.y < 0.15 ? vec3(0.13, 0.18, 0.26) : gHs.y < 0.3 ? vec3(0.27, 0.12, 0.09) : vec3(0.15, 0.21, 0.15);
      vec3 gold = vec3(0.50, 0.38, 0.18);
      float on = ustep(-0.56, -md, 0.01 + uPx) * gRich, em = ustep(-0.24, -md, 0.02 + uPx) * (0.35 + 0.65 * unoise(mp * 16.0 + hs * 9.0)), rim = ustep(0.42, md, 0.01 + uPx);
      col = mix(col, mix(field, gold, max(rim, em)), on); uRough = mix(uRough, mix(0.6, 0.38, max(rim, em)), on);
    }
    // déšť: zeď u země a stékance tmavnou a lesknou se, zbytek jen lehce navlhne
    float splash = 1.0 - smoothstep(0.1, 0.5 + 1.7 * unoise(vec2(pw.x * 0.45, 5.0 + hs)), v);
    // pod korunní římsou prosákne pruh s nepravidelným spodním okrajem, pod střechou je zeď v závětří sušší
    float eaveWet = (1.0 - smoothstep(0.35, 0.7 + 1.5 * unoise(vec2(pw.x * 0.9, 11.0 + hs * 7.0)) * unoise(vec2(pw.x * 0.23, 2.0 + hs)), eaveD)) * step(0.0, eaveD);
    float wet = uWallWet * clamp(0.30 + 0.24 * smoothstep(0.35, 0.75, cloud) + 0.45 * eaveWet + 0.55 * splash + 0.75 * drip + 0.6 * under, 0.0, 1.0);
    col *= 1.0 - 0.36 * wet; uRough = mix(uRough, 0.40, wet * 0.8);
    diffuseColor.rgb = col;
    float bk = 1.0 - smoothstep(0.012, 0.06, uPx);
    uN = normalize(vec3(-dn + bump * bk, 1.0));
  }
`;

/** ostatní svislé stěny z téhož materiálu (kostely, kanceláře, haly, sgrafita): zrno, normály a drsnost povrchu */
const facadeOverlay = /* glsl */ `
if (!uOwn && vFac.y > 0.0 && glass < 0.5) {
  bool church = vFac.z < 0.0;
  float layer = church ? ${L.stone} : ${L.plaster}, size = church ? 1.9 : 2.3;
  vec3 nm = usB(layer, vFac.xy, size);
  float bk = 1.0 - smoothstep(0.012, 0.06, uPx), cloud = unoise(vFac.xy * 0.23) * 0.6 + unoise(vFac.xy * vec2(0.9, 0.35)) * 0.4;
  diffuseColor.rgb *= mix(vec3(1.0), usTint(layer, vFac.xy, size) * mix(vec3(1.0), usTint(${L['plaster-worn']}, vFac.yx, 7.3), 0.5), 0.75) * (0.92 + 0.16 * cloud);
  if (isWin < 0.5) uN = normalize(vec3((nm.xy - 0.5) * 1.2 * bk, 1.0));
  uRough = mix(0.8 + 0.16 * nm.z, 0.55, uWallWet * 0.4 * smoothstep(0.4, 0.7, cloud));
  diffuseColor.rgb *= 1.0 - 0.18 * uWallWet;
}
if (!uOwn && glass > 0.5 && vFac.y > 0.0) { uRough = 0.08; uN = normalize(vec3(paneTilt(gPane), 1.0)); }
// ostatní stěny a stropy průjezdů a stropy podloubí mají v síti jen barvu: omítka podle polohy ve světě, u země kamenný sokl
{
  vec3 bn = normalize(vNormal) * mat3(viewMatrix);
  // portály na průčelí (portalParts.ts) mají stejnou značku a nulu: kámen jim zůstane
  bool wall = abs(vFac.x + 10.0) < 0.1 && abs(vFac.y + 2.0) < 0.1 && vWal.z > ${f1(PASSAGE_DEPTH - 0.5)};
  uBare = !uOwn && !gRoof && !uFront() && !uVault() && glass < 0.5 && abs(vFac.z) < 0.5 && (wall || (abs(vFac.x) < 0.1 && abs(vFac.y + 1.0) < 0.1 && bn.y < -0.9));
  if (uBare) {
    vec3 rel = -vViewPosition * mat3(viewMatrix); bool down = bn.y < -0.5; vec2 side = normalize(vec2(-bn.z, bn.x) + vec2(1e-6, 0.0));
    vec2 q = down ? rel.xz : vec2(dot(rel.xz, side), rel.y), gx = dFdx(q), gy = dFdy(q); q += down ? cameraPosition.xz : vec2(dot(cameraPosition.xz, side), cameraPosition.y);
    uT = down ? viewMatrix[0].xyz : normalize(side.x * viewMatrix[0].xyz + side.y * viewMatrix[2].xyz); uUp = down ? viewMatrix[2].xyz : viewMatrix[1].xyz;
    float px = max(length(gx), length(gy)), up = ${f1(PASSAGE_H + PASSAGE_DEPTH)} - vWal.z, cloud = unoise(q * 0.6) * 0.6 + unoise(q * 2.3) * 0.4;
    vec3 tint = textureGrad(uSurfA, vec3(q / 2.3, ${L.plaster}), gx / 2.3, gy / 2.3).rgb / max(usMean(${L.plaster}), vec3(0.02)), nm = textureGrad(uSurfB, vec3(q / 2.3, ${L.plaster}), gx / 2.3, gy / 2.3).rgb;
    vec3 col = mix(diffuseColor.rgb, vec3(0.62, 0.59, 0.53), 0.35) * mix(vec3(1.0), tint, 0.9) * (0.84 + 0.30 * cloud);
    vec2 bump = (nm.xy - 0.5) * 1.1;
    if (wall && !down) {
      // vlhkost a ošoupání nad soklem, sokl z kvádrů po 1,1 m
      col *= 1.0 - 0.25 * (1.0 - smoothstep(0.5, 1.1 + 0.7 * unoise(vec2(q.x * 0.8, 4.0)), up));
      float sokl = 1.0 - ustep(0.52, up, 0.02 + px); vec2 bl = vec2(floor(q.x / 1.1), 3.0);
      vec3 rock = textureGrad(uSurfA, vec3(q / 1.6 + uh2(bl), ${L.stone}), gx / 1.6, gy / 1.6).rgb / max(usMean(${L.stone}), vec3(0.02)) * vec3(0.36, 0.35, 0.33) * (0.88 + 0.24 * uh2(bl));
      rock *= 1.0 - 0.5 * ustep(0.543 - px, abs(fract(q.x / 1.1) - 0.5) * 1.1, 0.008 + px);
      col = mix(col, rock, sokl); col *= 1.0 - 0.3 * uband(0.50, 0.56, up, 0.02 + px) * (1.0 - sokl);
    }
    diffuseColor.rgb = col; uRough = 0.78 + 0.16 * nm.z;
    uN = normalize(vec3(bump * (1.0 - smoothstep(0.012, 0.06, px)), 1.0));
  }
}
// klenby a portály průjezdů a podloubí (passageVaults.ts, arcadeVaults.ts): aGab.xy = metry na ploše, aGab.z = druh povrchu
if (uVault()) {
  vec2 q = vGab, gx = dFdx(q), gy = dFdy(q); float px = max(length(gx), length(gy));
  if (vGabK.x > -2.5) {
    bool stone = vGabK.x < -1.5; float layer = stone ? ${L.stone} : ${L.plaster}, size = stone ? 1.6 : 2.3, cloud = unoise(q * 0.6) * 0.6 + unoise(q * 2.3) * 0.4;
    vec3 tint = textureGrad(uSurfA, vec3(q / size, layer), gx / size, gy / size).rgb / max(usMean(layer), vec3(0.02));
    vec3 nm = textureGrad(uSurfB, vec3(q / size, layer), gx / size, gy / size).rgb;
    diffuseColor.rgb *= mix(vec3(1.0), tint, 0.9) * (0.84 + 0.30 * cloud);
    uN = normalize(vec3((nm.xy - 0.5) * (stone ? 1.5 : 1.1) * (1.0 - smoothstep(0.012, 0.06, px)), 1.0)); uRough = 0.78 + 0.16 * nm.z;
  } else { uN = vec3(0.0, 0.0, 1.0); uRough = 0.55; if (vGabK.x < -3.5) { glass = 1.0; uRough = 0.08; } }
}
`;

const surveyedWall = /* glsl */ `
if (${passageGLSL(PASSAGE_PLASTER)} && vWal.w >= ${f1(SURVEYED_WALL.plinth - SURVEYED_WALL.below)} &&
    vWal.w <= ${f1(SURVEYED_WALL.plaster)}) {
  uPassage = true;
  vec3 wn = normalize(vNormal) * mat3(viewMatrix);
  vec2 axis = normalize(vec2(wn.z, -wn.x));
  vec3 rel = -vViewPosition * mat3(viewMatrix);
  vec2 q = vec2(dot(rel.xz, axis), rel.y);
  uGx = dFdx(q); uGy = dFdy(q);
  q += vec2(dot(cameraPosition.xz, axis), cameraPosition.y);
  uT = normalize(cross(viewMatrix[1].xyz, vNormal));
  uUp = viewMatrix[1].xyz;
  float px = max(length(uGx), length(uGy));
  float height = vWal.w - ${f1(SURVEYED_WALL.plinth)};
  float stone = 1.0 - ustep(0.0, height, 0.02 + px);
  vec3 paint = diffuseColor.rgb, col = vec3(0.0), nm = vec3(0.0);
  if (stone < 1.0) {
    float cloud = unoise(q * 0.23) * 0.6 + unoise(q * vec2(0.9, 0.35)) * 0.4;
    col = paint * mix(vec3(1.0), usTint(${L.plaster}, q, 2.3), 0.75) * (0.92 + 0.16 * cloud);
    nm = usB(${L.plaster}, q, 2.3);
  }
  if (stone > 0.0) {
    float block = floor(q.x / 1.1);
    vec2 sampleAt = q + uh2(vec2(block, 3.0)) * 5.0;
    float joint = ustep(0.543, abs(fract(q.x / 1.1) - 0.5) * 1.1, 0.008 + px);
    vec3 rock = vec3(0.43, 0.41, 0.37) * mix(vec3(1.0), usTint(${L.stone}, sampleAt, 1.6), 0.8);
    rock *= (0.93 + 0.14 * uh2(vec2(block, 4.0))) * (1.0 - 0.40 * joint);
    col = mix(col, rock, stone);
    nm = mix(nm, usB(${L.stone}, sampleAt, 1.6), stone);
  }
  float wet = uWallWet * mix(0.35, 0.75, stone);
  diffuseColor.rgb = col * (1.0 - 0.28 * wet);
  uRough = mix(0.80 + 0.16 * nm.z, 0.52, wet);
  uN = normalize(vec3((nm.xy - 0.5) * (1.0 - smoothstep(0.012, 0.06, px)), 1.0));
}
`;

/** po `normal_fragment_maps`: normála ze štuku a povrchu do prostoru kamery */
const facadeNormal = /* glsl */ `
if (uVault()) {
  // tečny z polohy a souřadnic plochy: klenba nemá svislou osu jako zeď
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), n = normalize(vNormal); vec2 gx = dFdx(vGab), gy = dFdy(vGab);
  vec3 a = cross(py, n), b = cross(n, px), t = a * gx.x + b * gy.x, s = a * gx.y + b * gy.y; float k = max(dot(t, t), dot(s, s));
  normal = k > 1e-20 ? normalize((t * uN.x + s * uN.y) * inversesqrt(k) + n * uN.z) : n;
} else if (uOwn || uFront() || gRoof || uPassage || uBare) normal = normalize(uT * uN.x + uUp * uN.y + normalize(vNormal) * uN.z);
`;

/** po sečtení světel: stíny ostění a štuku, tmavší kouty */
const facadeLight = /* glsl */ `
reflectedLight.directDiffuse *= uSun; reflectedLight.indirectDiffuse *= uCav; reflectedLight.indirectSpecular *= uCav;
reflectedLight.directSpecular *= uSpec;
#ifdef USE_ENVMAP
// odraz skla přidá až facadeReflection; bez tohohle by materiál přičetl tutéž oblohu z mapy podruhé
if (uFront() || uVault()) reflectedLight.indirectSpecular *= 1.0 - glass;
#endif
`;

/** odraz ulice a oblohy ve skle místo rovnoměrné mlhy */
const facadeReflection = /* glsl */ `
#ifdef USE_FOG
if (glass > 0.0 && (uFront() || uVault())) {
  vec3 rd = reflect(-geometryViewDir, normal);
  float up = dot(rd, uUp), g = 1.0 - saturate(abs(dot(normal, geometryViewDir))), night = 0.0;
  ${nightOnly('night = uNight;')}
  // protější domy: nepravidelná silueta střech, nad ní obloha od obzoru k zenitu
  float az = dot(rd, uT) * 5.0 + uPos.x * 0.05;
  float roofs = 0.30 + 0.20 * unoise(vec2(floor(az * 1.3) + 0.5, 3.0)) - 0.012 * min(uPos.y, 20.0);
  vec3 sky = mix(fogColor * 1.05, fogColor * vec3(0.50, 0.68, 0.98), smoothstep(0.0, 0.75, up));
  vec3 street = fogColor * vec3(0.36, 0.33, 0.29) * (0.7 + 0.5 * unoise(vec2(az * 2.0, up * 9.0)));
  float reflection = glass * glassMirror(night, g);
#ifdef USE_ENVMAP
  // obloha s mraky a soumrakem z téže mapy jako odlesky aut. Mapa má u obzoru vlastní pás domů: pro oblohu se odraz
  // zvedne nad něj, ulice je rozmazaný pás domů a země (v noci i s lampami).
  sky = getIBLRadiance(geometryViewDir, normalize(normal + uUp * 0.14), max(0.04, uPaneRough));
  street = getIBLRadiance(geometryViewDir, normalize(normal - uUp * 0.10), 0.45) * (0.55 + 0.45 * unoise(vec2(az * 2.0, up * 9.0)));
#endif
  vec3 mirror = mix(street, sky, smoothstep(roofs - 0.03, roofs + 0.03, up));
  outgoingLight = mix(outgoingLight, mirror, reflection);
}
#endif
// Na hranách čte MSAA hodnoty i těsně mimo trojúhelník, vychází z nich záporné světlo a občas NaN. V zrcadle řeky by takový
// bod zmenšené kopie obrazu rozlily do skvrny přes půl hladiny.
{ float sum = dot(outgoingLight, vec3(1.0)); outgoingLight = isnan(sum) || isinf(sum) ? diffuseColor.rgb * 0.05 : clamp(outgoingLight, 0.0, 48.0); }
if (isnan(dot(outgoingLight, vec3(1.0)))) outgoingLight = vec3(0.0);
`;

/** kusy GLSL, které Buildings.ts vloží do své kopie materiálu domů */
export const facadeGlsl = {
  common: common + facadeOwn + roofCommon, roof: roofBranch(L.render), setup: facadeSetup, branch: facadeBranch, overlay: facadeOverlay + museumPlaster(L.plaster) + passagePlaster(L.plaster) + portalStone(L.stone) + surveyedWall,
  normal: facadeNormal, light: facadeLight, reflection: facadeReflection,
};
