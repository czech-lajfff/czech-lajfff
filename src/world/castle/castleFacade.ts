// Průčelí Pražského hradu ve shaderu budov: skutečné řady oken podle fotografií místo jednotné mřížky (#1411).
//
// aFac stěny = (metry podél úseku, výška nad CASTLE_DATUM, délka + kód × PROFILE_FLAG, členění × STYLE_FLAG + rozteč os × 100).
// Řady jsou dané výškou nad hladinou, ne nad terénem: okna tak drží rovinu po celém průčelí, i když svah klesá o 10 m.
import { Color } from 'three';
import type { ModernFacadeProfile } from '../modernFacadeProfile';
import { nightOnly } from '../nightVariant';
import { GLASS_DAY_GLSL, GLASS_VARIES } from '../windowGlass';
import { FRAME, FRONT, LADIES_TERRACE_STONE } from './castlePlan';
import { EAST, EAST_PASSAGES, EAST_RING } from './blackTowerPlan';
import { castleHalls } from './castlePassages';

export const CASTLE_CODE = 8;
export const CASTLE_DATUM = 40;
/** Celá část aFac.w je členění a rozteč. Zlomek nese kótu dlažby v osminách metru
 * (10 volných bitů Float32 i u členění 16 × 800). Nula = bez vzorku terénu. */
export const CASTLE_STREET_SCALE = 128;
/** Komíny, vikýře a štíty bez kresby: aFac = (BARE_WALL + výška nad CASTLE_DATUM, −1, 0, 0), výšku čte noční nasvícení. */
export const BARE_WALL = 1000;
/** Členění stěny v alfa kanálu barvy vzdáleného bloku (LOD1): CASTLE_FAR + FRONT. */
export const CASTLE_FAR = 240;
// Mezi sokly Ústavu musí při přechodu na vzdálený model zůstat stejný odstín zdi.
const terraceWall = 'vec3(0.36, 0.38, 0.38)';

/** Řada oken: spodní mez pásu, střed, poloviční výška a šířka skla (m). */
type Row = readonly [from: number, y: number, hh: number, hw: number];
/** Výšky řad ze snímků od Petřína: měřítko dává okap (IPR 89,7 a 78,5) a terén pod průčelím (DMR 5G). */
export const ROWS = {
  south: [[86.7, 88.5, 0.85, 0.6], [81.7, 84.1, 1.3, 0.66], [76.4, 79.2, 1.75, 0.7], [73.2, 74.8, 0.9, 0.66], [69.2, 71.2, 0.75, 0.6], [0, 67.7, 0.45, 0.3]],
  court: [[86.7, 88.5, 0.85, 0.6], [81.7, 84.1, 1.3, 0.66], [76.4, 79.2, 1.75, 0.7], [0, 74.6, 0.95, 0.66]],
  ladies: [[74.6, 76.9, 0.95, 0.6], [69.2, 71.7, 1.2, 0.62], [0, 66, 1.2, 0.66]],
  ludvik: [[79.5, 83.5, 1.85, 0.85], [71.6, 75.8, 1.8, 0.85], [0, 68.5, 1.4, 0.75]],
  lobkowicz: [[68.1, 70.8, 1.1, 0.62], [61.3, 65.1, 1.4, 0.66], [55.1, 58.1, 0.85, 0.55], [0, 52.6, 0.45, 0.5]],
  /** do Jiřské: pod dvěma velkými řadami jen několik zamřížovaných oken */
  lobkowiczNorth: [[68.1, 70.8, 1.1, 0.62], [63.3, 65.4, 1.4, 0.66], [0, 60.2, 0.9, 0.42]],
} satisfies Record<string, Row[]>;

const f = (v: number) => v.toFixed(3);
// Stejný převod z barvy kamene do lineárního RGB jako u blízké geometrie v castleMesh.
const terraceStone = new Color(LADIES_TERRACE_STONE).toArray().map(f).join(', ');
/** podíl rozsvícených oken paláců podle hodiny (uLit.x), stejný zblízka i ve vzdálených blocích */
const LIT_SHARE = 'min(0.10, 0.25 * uLit.x)';
const rows = (list: readonly Row[]) => list.map(([from, y, hh, hw], i) => i === list.length - 1
  ? `row = vec3(${f(y)}, ${f(hh)}, ${f(hw)});` : `if (y > ${f(from)}) row = vec3(${f(y)}, ${f(hh)}, ${f(hw)}); else`).join(' ');

/** okna věnce kaplí jako v Ultra (cathedral.ts): parapet 75,6 a vrchol 86,6 m; úzké boky pilířů jsou bez oken */
const AISLE_ROW = 'vec3(81.1, bay < 2.6 ? -1.0 : 5.5, min(1.5, bay * 0.29))';
/** okna hlavní lodi: střed, poloviční výška a šířka podle rozteče pilířů */
const CATHEDRAL_ROW = 'vec3(100.6, 7.0, bay > 7.9 ? 2.7 : min(2.1, bay * 0.3))';

export const CASTLE_FACADE = {
  code: CASTLE_CODE,
  surface: `
    float front = mod(floor(vWal.w + 0.25), 32.0);
    float bay = max(vWal.z * 0.01, 0.5), u = vFac.x, y = vFac.y + ${f(CASTLE_DATUM)};
    float bi = floor(u / bay), side = u - (bi + 0.5) * bay, cx = abs(side);
    float px = max(fwidth(u), fwidth(y));
    float fine = 1.0 - smoothstep(0.03, 0.09, px), broad = 1.0 - smoothstep(0.10, 0.35, px);
    float aa = clamp(px * 0.6, 0.004, 0.4);
    vec3 row = vec3(0.0, 0.0, 0.0), white = vec3(0.93, 0.91, 0.85);
    float light = 0.0, shade = 0.0, arch = 0.0, halfRound = 0.0, lob = step(${f(FRONT.lobkowicz - 0.5)}, front) * step(front, ${f(FRONT.lobkowiczNorth + 0.5)});
    float ladiesStreet = step(${f(FRONT.ladiesStreet - 0.5)}, front) * step(front, ${f(FRONT.ladiesGrilled + 0.5)});
    float ladiesGrilled = step(${f(FRONT.ladiesGrilled - 0.5)}, front) * step(front, ${f(FRONT.ladiesGrilled + 0.5)});
    if (ladiesStreet > 0.5) front = ${f(FRONT.ladies)};
    if (lob > 0.5) {
      if (front < ${f(FRONT.lobkowicz + 0.5)}) { ${rows(ROWS.lobkowicz)} } else { ${rows(ROWS.lobkowiczNorth)} }
      bool street = front > ${f(FRONT.lobkowicz + 0.5)}, west = vFac.z < 16.0;
      // do zahrad má sklepní okna jen východní blok; v Jiřské jsou dole tři okna východně od hlavního portálu a jedno západně, první osa za ním je slepá
      if (!street && y < 54.95 && vFac.z < 22.0) row.y = -1.0;
      if (street && y < 63.3) { if (vFac.z < 10.0) row.y = -1.0; else if (bi == (west ? 1.0 : 7.0)) row.x = west ? 61.6 : 61.95; else if (west || abs(bi - 5.5) > 0.6) row.y = -1.0; }
      if (street && west && bi < 0.5 && vFac.z > 10.0) row.y = -1.0;
      // Lobkowiczký palác: okrový sokl, okrový vlys pod okapem a bosáž nároží rizalitu a východního bloku, kamenná ostění
      float south = step(front, ${f(FRONT.lobkowicz + 0.5)}), edge = min(u, vFac.z - u);
      float ochre = max(step(71.95, y) * step(y, 72.35), south * step(edge, 0.75 + 0.35 * mod(floor(y / 0.62), 2.0)) * step(54.95, y) * step(y, 71.95) * max(step(vFac.z, 5.6) * step(5.0, vFac.z), step(22.0, vFac.z)));
      ochre = max(ochre, south * step(y, abs(vFac.z - 9.06) < 0.1 ? 61.1 : 54.95));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.49, 0.25), 0.75 * ochre);
      shade = max(0.25 * step(abs(y - 71.92), 0.05), 0.30 * step(72.9, y));
      front = ${f(FRONT.ladies)};
    } else if (front < ${f(FRONT.plain + 0.5)}) {
      row.y = -1.0;
    } else if (front < ${f(FRONT.court + 0.5)}) {
      ${`if (front < ${f(FRONT.south + 0.5)}) { ${rows(ROWS.south)} } else { ${rows(ROWS.court)} }`}
      // světlé pole mezi druhou a čtvrtou řadou, římsa pod horním patrem a sokl
      light = 0.45 * step(cx, 1.02) * step(73.4, y) * step(y, 85.9);
      // žlutá průčelí jako v Ultra (krémová a sgrafita ne, pozná je podíl modré v barvě stěny): pole v barvě omítky, světlé lizény po stranách oken a světlé horní patro
      if (front > ${f(FRONT.south + 0.5)} && vColor.b < 0.56 * vColor.r) light = max(0.8 * smoothstep(-aa, aa, cx - 1.0) * smoothstep(-aa, aa, min(1.32, bay * 0.5 - 0.3) - cx) * step(76.7, y) * step(y, 86.35), 0.8 * step(86.75, y));
      light = max(light, 0.75 * step(abs(y - 86.75), 0.16));
      shade = 0.5 * step(abs(y - 86.50), 0.09);
      // nadokenní římsy hlavního patra
      light = max(light, step(cx, 1.12) * step(abs(y - 81.45 + 0.22 * cx * cx), 0.14));
      shade = max(shade, 0.55 * step(cx, 1.05) * step(abs(y - 81.18 + 0.22 * cx * cx), 0.12));
      float cornice = step(89.15, y);
      light = max(light, cornice);
      shade = max(shade, 0.45 * step(abs(y - 89.10), 0.12));
      if (front > ${f(FRONT.south + 0.5)}) shade = max(shade, 0.35 * step(y, 76.2) * step(fract(y / 0.55), 0.10) * fine);
      else shade = max(shade, 0.10 * step(y, 73.1));
    } else if (front < ${f(FRONT.ladies + 0.5)}) {
      ${rows(ROWS.ladies)}
      float wallZone = step(63.6, y);
      // lizény mezi osami, římsy a frontony střídavě trojúhelné a obloukové
      light = 0.65 * wallZone * step(bay * 0.5 - 0.24, cx);
      light = max(light, 0.6 * wallZone * step(abs(y - 69.0), 0.14));
      float pedi = mod(bi, 2.0) < 0.5 ? 0.62 * (1.0 - cx) : 0.62 * sqrt(max(1.0 - cx * cx, 0.0));
      float hood = (1.0 - ladiesStreet) * step(cx, 1.0) * step(73.15, y) * step(y, 73.3 + pedi);
      light = max(light, hood);
      shade = max(shade, 0.5 * step(cx, 1.0) * step(abs(y - 73.08), 0.10));
      // šedý šikmý sokl a měděná římsa
      diffuseColor.rgb = mix(${terraceWall}, diffuseColor.rgb, wallZone);
      row.y = y < 63.8 ? -1.0 : row.y;
      float copper = step(77.95, y);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.42, 0.34), copper);
      light *= 1.0 - copper;
    } else if (front < ${f(FRONT.ludvik + 0.5)}) {
      ${rows(ROWS.ludvik)}
      // jižní průčelí má jednu trojdílnou osu, východní tři dvojdílné a za svodem malá okna, severní díl západního je bez oken
      if (vFac.z > 24.0) {
        bi = floor((u - 2.2) / bay); side = u - 2.2 - (bi + 0.5) * bay; cx = abs(side);
        if (bi < 0.0) row.y = -1.0;
        else if (bi > 2.5) { row.y *= 0.45; row.z *= 0.55; }
      } else if (vFac.z < 14.0) row.z = 1.3;
      else if (bi < 2.0) row.y = -1.0;
      // pískovcové kvádry různých odstínů, pod druhou římsou cihla s kamennými nárožími
      float course = floor(y / 0.36), edge = min(u, (vFac.z < 14.0 ? bay : vFac.z) - u);
      vec2 stone = vec2(u / 0.85 + 0.5 * mod(course, 2.0), y / 0.36);
      float tone = bh(vec3(floor(stone), 3.0)), hue = bh(vec3(floor(stone), 11.0));
      vec2 joint = min(fract(stone), 1.0 - fract(stone)) * vec2(0.85, 0.36);
      vec3 block = mix(vec3(0.86, 0.90, 0.96), vec3(1.06, 0.95, 0.82), hue) * (0.78 + 0.40 * tone) * (1.0 - 0.22 * fine * (1.0 - step(0.015, min(joint.x, joint.y))));
      float brick = step(y, 73.8) * step(1.3 + 0.7 * mod(floor(y / 0.72), 2.0), edge);
      vec3 clay = vec3(0.84, 0.66, 0.60) * (0.92 + 0.16 * bh(vec3(floor(vec2(u / 0.29, y / 0.09)), 5.0)) * fine);
      diffuseColor.rgb *= mix(mix(vec3(0.94, 0.91, 0.87), block, broad), clay, brick);
      light = 0.0;
      shade = max(0.45 * step(cx, row.z + 0.75) * step(abs(y - row.x - row.y - 0.75), 0.14) * step(1.0, row.y),
        0.4 * max(step(abs(y - 81.3), 0.12), step(abs(y - 74.0), 0.14)));
    } else if (front < ${f(FRONT.vladislav + 0.5)}) {
      row = vec3(77.6, 2.6, 1.12);
      // sgrafitové kvádrování
      vec2 q = vec2(fract(u / 1.1 + 0.5 * mod(floor(y / 0.55), 2.0)), fract(y / 0.55)) - 0.5;
      shade = mix(0.12, 0.32 * step(q.y, -abs(q.x)), fine);
      light = 0.8 * step(cx, row.z + 0.45) * step(abs(y - row.x), row.y + 0.45);
      shade *= 1.0 - light;
    } else if (front < ${f(FRONT.church + 0.5)}) {
      row = vec3(77.8, 4.6, min(1.15, bay * 0.28));
      arch = 1.0;
      if (bay < 3.0) row.y = -1.0;
    } else if (front < ${f(FRONT.gallery + 0.5)}) {
      // hrázděná chodba: tmavé trámy, bílé výplně a nízká okna
      row = vec3(85.2, 0.42, 0.5);
      shade = 0.8 * max(step(bay * 0.5 - 0.12, cx), max(step(abs(y - 84.55), 0.10), step(86.0, y)));
    } else if (front < ${f(FRONT.cathedral + 0.5)}) {
      // katedrála: vysoká okna hlavní lodi nad střechami kaplí, čelo transeptu má jedno velké (rozteč nad 7,9 m)
      row = ${CATHEDRAL_ROW};
      arch = 1.0;
      vec2 ashlar = vec2(u / 1.3 + 0.5 * mod(floor(y / 0.55), 2.0), y / 0.55);
      diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * bh(vec3(floor(ashlar), 5.0)), broad);
      // balustráda na římse a římsa pod okny
      light = 0.5 * step(109.2, y) * mix(0.6, step(0.35, abs(fract(u / 0.7) - 0.5) * 2.0), fine);
      shade = 0.5 * max(step(abs(y - 109.0), 0.16), step(abs(y - 92.6), 0.14));
    } else if (front < ${f(FRONT.gate + 0.5)}) {
      // Zlatá brána: tři lomené oblouky, nad nimi tři pole mozaiky v barvách Ultra (goldenGate.ts): uprostřed Kristus v mandorle
      // a pod ním patroni na modrém, vlevo vzkříšení z hrobů, vpravo zatracení; postavy jsou jen barevné skvrny
      row = vec3(76.2, bay < 3.0 || bay > 4.5 ? -1.0 : 4.0, 1.3);
      arch = 1.0;
      if (row.y > 0.0 && y > 79.6 && y < 86.7) {
        float mitte = 1.0 - step(0.5, abs(bi - 1.0)), v = y - 79.3, w = bay * 0.5 - 0.16, up = step(3.7, v);
        vec3 pale = vec3(0.42, 0.38, 0.30), red = vec3(0.20, 0.032, 0.022), skin = vec3(0.36, 0.22, 0.14);
        vec3 pole = up > 0.5 ? vec3(0.27, 0.20, 0.085) : mitte > 0.5 ? vec3(0.045, 0.07, 0.13) : vec3(0.095, 0.068, 0.034);
        // zástup: sloupce různě vysoko, roucho se nahoru zužuje, nad ním hlava
        float col = floor(side / 0.44), lift = mitte > 0.5 ? 0.12 * mod(col, 2.0) - 3.72 : 0.95 * bh(vec3(col, bi, 2.0));
        vec2 q = vec2(fract(side / 0.44) - 0.5, fract((v + lift) / 1.12)), id = vec2(col, floor((v + lift) / 1.12));
        float pick = bh(vec3(id, bi + 11.0)), some = bh(vec3(id, bi + 3.0));
        float crowd = mitte > 0.5 ? step(cx, 1.32) * step(0.0, id.y) * step(id.y, 0.0) : bi < 0.5 ? up * step(0.88, cx) : mix(step(0.25, some), step(0.88, cx), up);
        if (mitte > 0.5 && up < 0.5) { crowd = step(0.88, cx) * step(cx, 1.32) * step(1.9, v) * step(v, 3.02); q.y = (v - 1.9) / 1.12; pick = 0.1; }
        // nad mandorlou a pod rámem jen celé postavy
        if (up > 0.5) crowd *= step((id.y + 1.0) * 1.12 - lift, 6.9);
        vec3 robe = pick < 0.24 ? red : pick < 0.5 ? vec3(0.045, 0.085, 0.17) : pick < 0.74 ? vec3(0.055, 0.11, 0.045) : pale;
        pole = mix(pole, robe * (0.65 + 0.7 * bh(vec3(floor(vec2(u / 0.09, y / 0.3)), 6.0))), step(abs(q.x), 0.47 - 0.30 * q.y) * step(q.y, 0.78) * crowd);
        pole = mix(pole, skin, step(length(vec2(q.x * 0.44, (q.y - 0.84) * 1.12)), 0.11) * crowd);
        // vlevo bílé tumby vzkříšených
        float tier = floor(v / 0.78);
        pole = mix(pole, pale, (1.0 - step(0.5, bi)) * (1.0 - up) * step(fract(v / 0.78), 0.42) * step(0.35, bh(vec3(floor((side + 0.5 * tier) / 0.55), tier, 9.0))));
        // Kristus v mandorle
        float ring = length(vec2(side / 0.80, (v - 5.95) / 1.18));
        vec3 lord = ring > 0.88 ? vec3(0.05, 0.10, 0.045) : ring > 0.76 ? vec3(0.27, 0.20, 0.085) : red;
        lord = mix(lord, vec3(0.04, 0.045, 0.075), step(cx, 0.44 - 0.2 * (v - 5.1)) * step(5.1, v) * step(v, 5.85));
        lord = mix(lord, skin, max(step(cx, 0.21) * step(abs(v - 6.05), 0.22), step(length(vec2(side, v - 6.47)), 0.15)));
        pole = mix(pole, lord, mitte * step(ring, 1.0));
        // bílý a červený rám polí
        pole = mix(pole, pale, step(w - 0.10, cx)); pole = mix(pole, red, max(step(w, cx), step(86.58, y)));
        // z dálky splynou v průměr pole
        vec3 far = mitte > 0.5 ? mix(vec3(0.07, 0.065, 0.10), vec3(0.20, 0.13, 0.07), up) : mix(bi < 0.5 ? vec3(0.21, 0.18, 0.13) : vec3(0.13, 0.09, 0.065), vec3(0.21, 0.16, 0.08), up);
        diffuseColor.rgb = mix(far, pole, broad) * mix(1.0, 0.86 + 0.28 * bh(vec3(floor(vec2(u, y) * 9.0), 5.0)), fine);
      }
    } else if (front > ${f(FRONT.rubble - 0.5)}) {
      // Černá věž: lomová opuka ve vrstvách různé výšky, bez oken (ta jsou v hmotě)
      row.y = -1.0;
      float course = floor(y / 0.27 + 0.35 * sin(y * 1.7)), wide = 0.42 + 0.35 * bh(vec3(course, 2.0, 7.0));
      vec2 stone = vec2(floor(u / wide + 0.6 * course), course);
      diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.92, 0.94, 0.98), vec3(1.05, 0.97, 0.86), bh(vec3(stone, 11.0))) * (0.76 + 0.44 * bh(vec3(stone, 3.0))), broad);
    } else if (front > ${f(FRONT.aisle - 0.5)}) {
      // věnec kaplí a boční lodě pod stany: stejné kvádry jako loď, sokl, římsa pod okny a korunní římsa s balustrádou
      row = ${AISLE_ROW};
      arch = 1.0;
      vec2 ashlar = vec2(u / 1.3 + 0.5 * mod(floor(y / 0.55), 2.0), y / 0.55);
      diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * bh(vec3(floor(ashlar), 5.0)), broad);
      float ledge = step(abs(y - 74.9), 0.16);
      light = max(0.35 * max(ledge, step(abs(y - 73.5), 0.14)), 0.45 * step(87.6, y) * mix(0.6, step(0.35, abs(fract(u / 0.7) - 0.5) * 2.0), fine));
      shade = max(0.5 * max(step(abs(y - 73.22), 0.14), step(abs(y - 87.45), 0.15)), 0.14 * step(y, 73.1));
      shade = max(shade, 0.5 * step(abs(y - 74.62), 0.12) * step(cx, row.z + 0.6) * step(0.0, row.y));
    } else if (front > ${f(FRONT.gable - 0.5)}) {
      // štít západního průčelí katedrály (okap 110,6, vrchol 123,3): kvádry, pět slepých polí s lomeným vrcholem a tmavá šikmá římsa
      row.y = -1.0;
      vec2 ashlar = vec2(u / 1.3 + 0.5 * mod(floor(y / 0.55), 2.0), y / 0.55);
      diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * bh(vec3(floor(ashlar), 5.0)), broad);
      float x = u - bay, k = clamp(floor(x / 1.45 + 0.5), -2.0, 2.0), px0 = abs(x - k * 1.45);
      float head = 112.1 + 12.7 * (1.0 - abs(k) * 1.45 / bay) - 3.1 - 1.7 * px0;
      float field = smoothstep(-aa, aa, 0.52 - px0) * smoothstep(-aa, aa, head - y) * smoothstep(-aa, aa, y - 112.1);
      float core = smoothstep(-aa, aa, 0.40 - px0) * smoothstep(-aa, aa, head - 0.25 - y) * smoothstep(-aa, aa, y - 112.25);
      light = 0.25 * (field - core);
      shade = max(0.30 * core, 0.55 * smoothstep(-aa, aa, 0.95 - (123.3 - 12.7 * abs(x) / bay - y)));
      shade = max(shade, 0.5 * step(y, 110.95));
    } else if (front > ${f(FRONT.chapel - 0.5)}) {
      // kaple sv. Kříže: vysoká okna s půlkruhovým záklenkem mezi pilastry, na krajích dlouhé strany jsou dveře
      float edge = vFac.z > 20.0 && (bi < 0.5 || bi > 5.5) ? 1.0 : 0.0;
      row = vec3(80.4, edge > 0.5 ? -1.0 : 2.4, min(0.95, bay * 0.3));
      arch = 1.0; halfRound = 1.0;
      light = 0.7 * step(77.4, y) * step(bay * 0.5 - 0.3, cx) * step(3.0, bay);
      shade = max(0.4 * step(y, 73.1), 0.45 * step(abs(y - 77.25), 0.12));
    } else {
      // prolamovaná lucerna sanktusníku
      row = vec3(126.6, 3.0, bay * 0.3);
      arch = 1.0;
    }
    // sklo: rovné nebo s lomeným záklenkem (oblouk o poloměru šířky okna)
    float dy = y - row.x, hw = row.z, top = row.y;
    if (arch > 0.5) {
      float over = max(dy - (row.y - 1.73 * row.z), 0.0);
      hw = sqrt(max(4.0 * row.z * row.z - over * over, 0.0)) - row.z;
      if (halfRound > 0.5) { over = max(dy - row.y + row.z, 0.0); hw = sqrt(max(row.z * row.z - over * over, 0.0)); }
    }
    isWin = smoothstep(-aa, aa, hw - cx) * smoothstep(-aa, aa, top - abs(dy)) * step(0.0, row.y) * step(1.6, vFac.z);
    // užší než dva pixely: podíl skla místo ostré hrany
    float bar = max(max(step(hw - 0.07, cx), 1.0 - step(0.045, cx)), max(step(top - 0.07, abs(dy)), step(abs(dy - top * 0.34), 0.045)));
    float frame = isWin * bar * fine * (1.0 - 0.6 * arch);
    if (front > ${f(FRONT.gallery + 0.5)} && front < ${f(FRONT.cathedral + 0.5)} || front > ${f(FRONT.aisle - 0.5)}) {
      // kružba: čtyři pruty a kruh pod vrcholem, z dálky splynou do světlejšího skla
      float rod = abs(fract(cx / (row.z * 0.5)) - 0.5) * row.z * 0.5, head = top - 1.73 * row.z;
      float ring = abs(length(vec2(cx, dy - head - 0.45 * row.z)) - 0.5 * row.z);
      float lace = dy < head ? step(row.z * 0.25 - 0.10, rod) : step(ring, 0.12);
      frame = isWin * mix(0.3, max(lace, step(abs(fract(dy / 2.4) - 0.5), 0.02)), broad);
    }
    if (front > ${f(FRONT.ladies + 0.5)} && front < ${f(FRONT.ludvik + 0.5)}) {
      // kamenné kříže oken, v jižním průčelí se dvěma sloupky
      float post = hw > 1.2 ? abs(cx - hw / 3.0) : cx;
      frame = isWin * max(step(post, 0.09), step(abs(dy - top * 0.3), 0.08)) * broad;
    }
    float jamb = step(cx, hw + 0.2) * step(abs(dy), top + 0.2) * step(0.0, row.y) * (1.0 - isWin);
    if (lob > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.31, 0.22), 0.85 * jamb * mix(0.5, 1.0, broad));
    else if (front < ${f(FRONT.ladies + 0.5)}) light = max(light, 0.9 * jamb);
    else if (arch > 0.5) shade = max(shade, 0.22 * jamb);
    float free = 1.0 - isWin;
    diffuseColor.rgb = mix(diffuseColor.rgb, white, 0.62 * light * free * mix(0.55, 1.0, broad));
    diffuseColor.rgb *= 1.0 - shade * free * mix(0.45, 1.0, broad);
    // délka je násobek 5 cm; celé metry by interpolace o ULP přehodila a okno by v noci šumělo
    float rnd = bh(vec3(bi, row.x, floor(vFac.z + 0.02)));
    glass = isWin * (1.0 - frame);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${GLASS_DAY_GLSL} + ${f(GLASS_VARIES)} * rnd, glass * 0.96);
    gPane = vec3(bi + 0.5 * step(0.0, side), row.x + 0.5 * step(top * 0.34, dy), floor(vFac.z + 0.02));
    float darkGrid = ladiesGrilled * step(69.2, y) * step(y, 74.6);
    diffuseColor.rgb = mix(diffuseColor.rgb, front > ${f(FRONT.gallery + 0.5)} ? vec3(0.40, 0.37, 0.32) : front > ${f(FRONT.ladies + 0.5)} && front < ${f(FRONT.ludvik + 0.5)} ? vec3(0.42, 0.36, 0.27) : arch > 0.5 || front > ${f(FRONT.ladies + 0.5)} ? vec3(0.23, 0.18, 0.14) : mix(mix(white, vec3(0.20, 0.10, 0.05), lob), vec3(0.14, 0.13, 0.12), darkGrid), frame);
    if (front > ${f(FRONT.cathedral + 0.5)} && front < ${f(FRONT.gate + 0.5)}) {
      // vchody předsíně: tma, dole vrata a v oblouku mříž; nejsou to skla
      float lattice = max(step(abs(fract(side / 0.32) - 0.5), 0.09), step(abs(fract(y / 0.32) - 0.5), 0.09)) * fine;
      diffuseColor.rgb = mix(diffuseColor.rgb, y < 76.0 ? vec3(0.055, 0.032, 0.02) * (0.85 + 0.3 * step(0.5, fract(side / 0.5))) : mix(vec3(0.012, 0.011, 0.010), vec3(0.05, 0.043, 0.032), lattice), isWin);
      glass = 0.0; isWin = 0.0;
    }
    ${nightOnly(`// v palácích svítí nejvýš desetina oken; kaple sv. Kříže je od zrušení expozice (2021) běžně zavřená a tmavá
    lit = glass * step(1.0 - ${LIT_SHARE}, rnd) * (0.40 + 2.0 * (1.0 - rnd)) * (1.0 - arch);
    if (front > ${f(FRONT.chapel - 0.5)}) lit = 0.0;`)}
  `,
} as const satisfies ModernFacadeProfile;

// Stejná osa a půlkruhové zakončení jako ve skutečném otvoru LOD0. V dálce stačí
// vzdálenost od středu na obou lících, takže není potřeba dělit žádnou stěnu.
const gateEnds = castleHalls([{ p: [...EAST_RING, EAST_RING[0]] }], EAST_PASSAGES)[0].ends;
const gateCentres = gateEnds.map(({ at: [u, v] }) => {
  const c = Math.cos(FRAME.a), s = Math.sin(FRAME.a);
  return `vec2(${f(FRAME.x + u * c - v * s)}, ${f(FRAME.z + u * s + v * c)})`;
});

/** Řady oken Hradu i ve vzdálených blocích (LOD1, denní pohled z nábřeží a z Petřína); čte vColor.a, vSurfacePos, vSurfaceNormal, v noci doplní lodWin a lodLight. */
export const CASTLE_FAR_SURFACE = `
#ifdef USE_COLOR_ALPHA
{
  float front = floor(vColor.a * 255.0 + 0.5) - ${f(CASTLE_FAR)};
  if (front == 0.0) {
    float y = vSurfacePos.y;
    float d = min(distance(vSurfacePos.xz, ${gateCentres[0]}), distance(vSurfacePos.xz, ${gateCentres[1]}));
    float aa = clamp(0.55 * max(fwidth(d), fwidth(y)), 0.02, 0.8);
    float arch = length(vec2(d, max(0.0, y - ${f(EAST.crown - gateEnds[0].half)})));
    diffuseColor.rgb *= mix(0.52, 1.0, smoothstep(-aa, aa, y - ${f(EAST.stone)}));
    diffuseColor.rgb *= mix(0.09, 1.0, smoothstep(-aa, aa, arch - ${f(gateEnds[0].half)}));
  } else if (front > 0.5 && front < ${f(FRONT.chapel + 0.5)} || front > ${f(FRONT.aisle - 0.5)}) {
    float y = vSurfacePos.y, u = vSurfacePos.x * vSurfaceNormal.z - vSurfacePos.z * vSurfaceNormal.x, bay = 3.3;
    vec3 row;
    if (front == ${f(FRONT.lobkowicz)}) {
      float edge = clamp(0.6 * fwidth(y), 0.02, 1.0);
      diffuseColor.rgb = mix(vec3(0.52, 0.34, 0.17), diffuseColor.rgb, smoothstep(-edge, edge, y - 54.95));
    }
    if (front > ${f(FRONT.lobkowicz - 0.5)}) { ${rows(ROWS.lobkowicz)} bay = 3.6; front = ${f(FRONT.ladies)}; }
    else if (front < ${f(FRONT.south + 0.5)}) { ${rows(ROWS.south)} }
    else if (front < ${f(FRONT.court + 0.5)}) { ${rows(ROWS.court)} }
    else if (front < ${f(FRONT.ladies + 0.5)}) { ${rows(ROWS.ladies)} }
    else if (front < ${f(FRONT.ludvik + 0.5)}) { ${rows(ROWS.ludvik)} bay = 5.2; }
    else if (front < ${f(FRONT.vladislav + 0.5)}) { row = vec3(77.6, 2.6, 1.4); bay = 9.94; }
    else if (front < ${f(FRONT.church + 0.5)}) { row = vec3(77.8, 4.2, 1.0); bay = 7.0; }
    else if (front > ${f(FRONT.aisle - 0.5)}) { row = vec3(81.1, 5.2, 1.4); bay = 7.0; }
    else if (front > ${f(FRONT.chapel - 0.5)}) { row = vec3(80.4, 2.4, 0.95); bay = 3.93; }
    else { row = vec3(100.4, front < ${f(FRONT.cathedral + 0.5)} ? 6.2 : -9.0, 1.9); bay = 7.2; }
    float px = max(fwidth(u), fwidth(y)), aa = clamp(px * 0.6, 0.01, 1.6);
    float side = abs(fract(u / bay) - 0.5) * bay;
    // Stín ve vysokých polích mezi opěráky chóru a světlý líc pilíře.
    if (abs(front - ${f(FRONT.cathedral)}) < 0.5) {
      float recess = smoothstep(-aa, aa, 2.85 - side) * smoothstep(90.0, 95.0, y);
      diffuseColor.rgb *= 1.06 - 0.37 * recess;
    }
    float across = mix(smoothstep(-aa, aa, row.z - side), 2.0 * row.z / bay, smoothstep(0.35 * bay, 0.7 * bay, px));
    float win = across * smoothstep(-aa, aa, row.y - abs(y - row.x));
    if (abs(front - ${f(FRONT.church)}) < 0.5) {
      // Vysoký lomený závěr kaple Všech svatých, světlé hrany mezi okny.
      win = smoothstep(-aa, aa, 1.33 - side - max(0.0, y - 81.0) * 0.52) * smoothstep(71.7 - aa, 71.7 + aa, y);
      diffuseColor.rgb *= 1.0 + 0.23 * smoothstep(2.6 - aa, 2.6 + aa, side);
    }
    if (abs(vColor.a * 255.0 - ${f(CASTLE_FAR + FRONT.ladies)}) < 0.5 && y < 65.0) {
      // Sedm teras Ústavu. Rozměry podle částí OSM jako v Ultra, jen na jižním líci.
      vec2 p = vSurfacePos.xz + vec2(1500.0, 355.0);
      float x = dot(p, vec2(0.935897, -0.352274));
      float v = dot(p, vec2(0.352274, 0.935897));
      if (x > 161.0 && x < 303.0 && v > 82.0 - x * 0.17) {
        float edge = min(min(abs(x - 171.1) - 3.9, abs(x - 193.7) - 4.3), min(abs(x - 215.6) - 4.9, abs(x - 232.6) - 8.8));
        edge = min(edge, min(abs(x - 248.5) - 5.1, min(abs(x - 270.0) - 4.2, abs(x - 292.9) - 3.9)));
        float face = 1.0 - smoothstep(-aa, aa, edge);
        float trim = smoothstep(-aa, aa, 0.5 - abs(y - 63.6));
        diffuseColor.rgb = mix(${terraceWall}, vec3(${terraceStone}) + 0.22 * trim, face);
        win *= smoothstep(63.6 - aa, 63.6 + aa, y);
      }
    }
    float band = front < ${f(FRONT.court + 0.5)} ? smoothstep(-aa, aa, 0.3 - abs(y - 86.75)) * 0.5 : 0.0;
    if (abs(front - ${f(FRONT.south)}) < 0.5) {
      band = max(band, 0.7 * smoothstep(-aa, aa, y - 89.05));
      diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(-aa, aa, 0.38 - abs(y - 88.7));
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.91, 0.85), band);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.14, 0.16), 0.85 * win);
    ${nightOnly(`// v nasvíceném průčelí svítí jen málo oken, a to v téže mřížce řad a os
    vec2 cell = fract(vec2(floor(u / bay), row.x) * vec2(0.1031, 0.1097));
    cell += dot(cell, cell.yx + 33.33);
    lodWin = win;
    diffuseColor.rgb *= 1.0 - 0.88 * win * uNight;
    float on = front > ${f(FRONT.chapel - 0.5)} ? 0.0 : step(fract((cell.x + cell.y) * cell.x), ${LIT_SHARE});
    lodLight = vec3(1.0, 0.80, 0.52) * win * on * uNight * 0.22 * (1.0 - smoothstep(0.35 * bay, 0.7 * bay, px));`)}
  }
}
#endif`;
