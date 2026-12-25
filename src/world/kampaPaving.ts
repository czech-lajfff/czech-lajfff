// Povrch mostku na Kampu podle fotografií (docs/visuals/mostek-na-kampu.md): tmavá vozovka z kostek, žulové obrubníky a po stranách
// zvednuté chodníky ze světlé mozaiky s tmavým žebříkem. Rozdělení plochy počítá shader mostů ze souřadnic mostku, takže
// vozovka, předpolí i chodníky mají v dávce jednu barvu a síť navíc nese jen zvednuté pásy.
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { deckFrame } from './bridgeEdges';
import { clamp, lerp } from '../core/util';

/** barva v dávce mostů, podle které shader tuhle plochu pozná (stejná jako dlážděné vozovky v ulicích) */
export const KAMPA_PAVING = '#6c665f';
/** osa mostku OSM 28702005 */
export const KAMPA_AXIS = { ax: -933.5, az: 49, bx: Math.fround(-938.9), bz: Math.fround(37.2) } as const;
/** délka předpolí od konce osy; tady navazuje pás ulice */
export const KAMPA_END = 7.8;
/** půlka vozovky na mostku, na severním rohu a v ulici; mezi nimi se rozšiřuje přímo */
const HALF = 1.9, MOUTH = 2.54, STREET = 2.75;
const CURB = 0.2, RAISE = 0.12;
/** vnější okraj chodníku u zábradlí */
const RIM = 2.9;
const { length: L, ux, uz } = deckFrame(KAMPA_AXIS.ax, KAMPA_AXIS.az, KAMPA_AXIS.bx, KAMPA_AXIS.bz);
/** jižní rozšíření začíná 2 m za mostkem, severní 0,6 m před koncem osy a 0,5 m za ním je hotové */
const SOUTH = -2, NORTH = L - 0.6, CROSS = L + 0.5;
/** zvednutý chodník: od kterého `s` stoupá a kde na severu před koncem osy klesne */
const RISE = [-5, -2, L - 1.2, L] as const;

/** hrana vozovky od osy (m); `s` = metry od začátku osy na Kampě */
export function kampaHalf(s: number): number {
  return HALF + (STREET - HALF) * clamp((SOUTH - s) / (KAMPA_END + SOUTH), 0, 1)
    + (MOUTH - HALF) * clamp((s - NORTH) / (CROSS - NORTH), 0, 1) + (STREET - MOUTH) * clamp((s - CROSS) / (L + KAMPA_END - CROSS), 0, 1);
}

/** na západní straně ústí do předpolí ulice U Lužického semináře: obrubník tu zahne za roh a dál je jen vozovka */
const CORNER = L + 2.8, TURN = 0.8, BEYOND = 1.5;

/** o kolik je chodník výš než vozovka vedle něj; na obou koncích doběhne k zemi */
export function kampaRaise(s: number): number {
  return RAISE * Math.min(clamp((s - RISE[0]) / (RISE[1] - RISE[0]), 0, 1), clamp((RISE[3] - s) / (RISE[3] - RISE[2]), 0, 1));
}

/** Zvednuté pásy po obou stranách: svislé líc obrubníku, vršek a vnější bok. `floor` = kreslená podlaha vedle nich. */
export function kampaWalks(at: (s: number, n: number) => [number, number], floor: (s: number, n: number) => number, hw: number, south: number): BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const stations = [RISE[0], -4, -3, RISE[1], -south, RISE[2], NORTH, L];
  for (const side of [1, -1]) {
    const first = pos.length / 3;
    for (const s of stations) for (const [n, up] of [[kampaHalf(s), 0], [kampaHalf(s), 1], [hw, 1], [hw, 0]]) {
      const [x, z] = at(s, side * n);
      pos.push(x, floor(s, side * n) + up * kampaRaise(s), z);
    }
    for (let i = 0; i + 1 < stations.length; i++) for (let j = 0; j < 3; j++) {
      const a = first + i * 4 + j, b = a + 1, c = a + 4, d = a + 5;
      if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // hrany obrubníku mají být ostré
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat.setIndex(Array.from({ length: idx.length }, (_, i) => i));
}

const f = (x: number): string => x.toFixed(6);

/**
 * `kampaSpot`: poloha na mostku v metrech, x = napříč (kladně na obě strany), y = podél, z = vzdálenost za hranou vozovky.
 * `kampaTone`: plochá barva místa (vozovka, obrubník, mozaika s žebříkem, okolní dlažba).
 */
export const KAMPA_GLSL = /* glsl */ `
const mat2 kampaTurn = mat2(${f(-uz)}, ${f(ux)}, ${f(ux)}, ${f(uz)});
vec3 kampaSpot(vec2 p) {
  vec2 q = (p - vec2(${f(KAMPA_AXIS.ax)}, ${f(KAMPA_AXIS.az)})) * kampaTurn;
  float r = ${f(HALF)} + ${f(STREET - HALF)} * clamp((${f(SOUTH)} - q.y) / ${f(KAMPA_END + SOUTH)}, 0.0, 1.0)
    + ${f(MOUTH - HALF)} * clamp((q.y - ${f(NORTH)}) / ${f(CROSS - NORTH)}, 0.0, 1.0) + ${f(STREET - MOUTH)} * clamp((q.y - ${f(CROSS)}) / ${f(L + KAMPA_END - CROSS)}, 0.0, 1.0);
  if (q.x < 0.0) r += ${f(BEYOND)} * smoothstep(${f(CORNER)}, ${f(CORNER + TURN)}, q.y);
  return vec3(q, abs(q.x) - r);
}
// šířka mozaiky za obrubníkem; za severním koncem pokračuje kolem nároží
float kampaWalk(vec3 k) { return k.y < 0.0 ? max(${f(RIM - CURB)} - abs(k.x) + k.z, 0.0) : ${f(RIM - HALF - CURB)}; }
vec3 kampaTone(vec3 k, float px) {
  const vec3 sett = vec3(0.150, 0.133, 0.114), curb = vec3(0.262, 0.246, 0.223), light = vec3(0.366, 0.332, 0.279), dark = vec3(0.105, 0.098, 0.092);
  float aa = max(px, 0.004), w = kampaWalk(k), t = k.z - ${f(CURB)}, inside = smoothstep(-aa, aa, t) * (1.0 - smoothstep(-aa, aa, t - w));
  // žebřík: pás u obrubníku a u zábradlí, mezi nimi příčky po 0,9 m; v dálce jen jejich průměr
  float rail = max(1.0 - smoothstep(0.12 - aa, 0.12 + aa, t), smoothstep(w - 0.12 - aa, w - 0.12 + aa, t));
  float rung = 1.0 - smoothstep(0.09 - aa, 0.09 + aa, abs(fract(k.y / 0.9) - 0.5) * 0.9);
  float ink = max(rail, mix(rung, 0.2, smoothstep(0.15, 0.5, px)));
  vec3 c = mix(light, dark, inside * ink * step(0.3, w));
  return mix(sett, mix(curb, c, smoothstep(-aa, aa, t)), smoothstep(-aa, aa, k.z));
}`;
