// Sochy Karlova mostu v běžných kvalitách: skladba z Ultra zjednodušená nástrojem tools/ultra-landmarks/charles-medium.ts
// (public/models/sochy-most.bin). Bez souboru zůstanou postavy z generátoru lidí (charlesStatues.ts).
import * as THREE from 'three';
import type { CharlesStatue } from '../data/charlesBridge';
import type { TowerKit } from './towerModels';

/** nejvyšší počty trojúhelníků sochy s podstavcem podle úrovně detailu: tolik jich měly postavy z generátoru lidí */
export const TRIANGLES: Record<number, [number, number, number]> = {
  1326652925: [1012, 168, 144], 1326653642: [1316, 252, 216], 1326653738: [1336, 248, 192], 1326691541: [1012, 168, 96], 1326692838: [1366, 272, 236],
  1326694419: [1012, 168, 96], 1326696034: [1246, 228, 192], 1326697443: [1022, 168, 144], 1326698533: [1246, 228, 192], 1714896921: [1012, 168, 144],
  1714896919: [1742, 280, 176], 1714896924: [778, 108, 96], 1326712565: [1620, 344, 296], 1326713041: [778, 108, 96], 1326714464: [1276, 240, 156],
  1326744552: [1530, 312, 216], 1326746379: [1460, 344, 228], 1326748501: [1286, 240, 156], 1326750530: [1630, 344, 296], 1326751694: [778, 108, 96],
  1326752829: [1286, 252, 216], 1326769332: [874, 180, 104], 1326770692: [1012, 168, 96], 1326772759: [778, 108, 96], 4799904788: [1112, 200, 176],
  1370412303: [1012, 168, 144], 1714896917: [1246, 228, 192], 1714896915: [778, 108, 96], 1714896926: [858, 128, 116], 1326780320: [1286, 252, 216],
  1346673301: [806, 156, 92],
};

/** kvádr podstavce: střed x, z, šířka, hloubka, spodek a vrch nad deskou mostu (první je předstupeň, sahá do pilíře); `stone` = kámen dříku: 0 pískovec, 1 zčernalý, 2 světlý */
export type PedestalBox = [x: number, z: number, w: number, d: number, y0: number, y1: number, stone?: number];
interface Part { g: 'stone' | 'gold' | 'bronze'; geometry: THREE.BufferGeometry }
export interface CharlesFigure { tone: string; boxes: PedestalBox[]; levels: Part[][] }
export type CharlesFigures = Map<number, CharlesFigure>;

/** výška římsy podstavce a její vyložení */
const CAP = 0.2, OUT = 0.2;
/** kvádry podstavce v dané úrovni: předstupeň, dříky a od druhé úrovně bez říms */
export function pedestalBoxes(boxes: PedestalBox[], lod: number): { box: PedestalBox; kind: 'pier' | 'shaft' | 'cap' }[] {
  return boxes.flatMap(([x, z, w, d, y0, y1, stone], i): { box: PedestalBox; kind: 'pier' | 'shaft' | 'cap' }[] => !i ? [{ box: [x, z, w, d, y0, y1], kind: 'pier' }]
    : lod > 0 ? [{ box: [x, z, w, d, y0, y1, stone], kind: 'shaft' }] : [{ box: [x, z, w, d, y0, y1 - CAP, stone], kind: 'shaft' }, { box: [x, z, w + OUT, d + OUT, y1 - CAP, y1, stone], kind: 'cap' }]);
}
/** trojúhelníky podstavce; Bruncvík a sv. Jan Nepomucký mají vlastní v charlesStatues.ts */
export function pedestalTriangles(st: CharlesStatue, boxes: PedestalBox[], lod: number): number {
  if (st.kind === 'nepomuk') return [96, 60, 36][lod];
  if (st.kind === 'bruncvik') return [76, 76, 44][lod];
  return pedestalBoxes(boxes, lod).length * 12;
}

interface Head { tone: string; boxes: PedestalBox[]; levels: { g: Part['g']; n: number; t: number; lo: number[]; hi: number[]; pos: number; nor: number; ao: number; idx: number }[][] }

export function parseCharlesFigures(data: ArrayBuffer): CharlesFigures {
  const size = new DataView(data).getUint32(0, true), at = 4 + size, head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))) as Record<string, Head>;
  return new Map(Object.entries(head).map(([id, h]) => [Number(id), {
    tone: h.tone, boxes: h.boxes, levels: h.levels.map((parts) => parts.map((p) => {
      const q = new Uint16Array(data, at + p.pos, p.n * 3), s = new Int8Array(data, at + p.nor, p.n * 3), ao = new Uint8Array(data, at + p.ao, p.n), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(q, (v, i) => p.lo[i % 3] + v / 65535 * (p.hi[i % 3] - p.lo[i % 3])), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(s, (v) => v / 127), 3));
      // kouty a záhyby tmavší; bronz má na vystouplých plochách světlou patinu, jinde zůstává skoro černý
      g.setAttribute('shade', new THREE.BufferAttribute(Float32Array.from(ao, (v, i) => p.g === 'gold' ? 1 : p.g === 'bronze' ? 0.42 + 0.85 * (v / 255) * Math.max(0, 0.55 + 0.45 * s[i * 3 + 1] / 127) : 0.5 + 0.55 * v / 255), 1));
      return { g: p.g, geometry: g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at + p.idx, p.t * 3), 1)) };
    })),
  }]));
}

/** sítě ze stažených dat; poškozený soubor simulaci nezastaví, zůstanou obecné postavy */
export function readCharlesFigures(data: ArrayBuffer | null): CharlesFigures | null {
  try { return data && parseCharlesFigures(data); } catch (error) { console.warn('Sochy Karlova mostu: vadný soubor', error); return null; }
}

/** vrcholy a indexy všech soch s podstavci podle povrchu dávky památek (Landmarks.ts); kvádr má 24 vrcholů a 36 indexů */
export function figureSize(figures: CharlesFigures): Record<'matte' | 'semi' | 'metal', [number, number]> {
  const out = { matte: [0, 0], semi: [0, 0], metal: [0, 0] } as Record<'matte' | 'semi' | 'metal', [number, number]>;
  const add = (k: keyof typeof out, v: number, i: number): void => { out[k][0] += v; out[k][1] += i; };
  for (const f of figures.values()) f.levels.forEach((parts, lod) => {
    const boxes = f.boxes.length ? pedestalBoxes(f.boxes, lod).length : 8;
    add('matte', boxes * 24, boxes * 36);
    if (!f.boxes.length) add('semi', 48, 72); // reliéfy sv. Jana Nepomuckého
    for (const { g, geometry } of parts) add(g === 'stone' ? 'matte' : 'semi', geometry.getAttribute('position').count, geometry.index!.count);
  });
  return out;
}

/** barvy zjednodušených soch podle kamene v Ultra; zčernalý pískovec nechává i v protisvětle vidět záhyby rouch */
const TONES: Record<string, string> = { '#5f574c': '#514b43', '#7d705c': '#544b3f', '#a2957e': '#6f6656', '#cbc6ba': '#9a958a' };
export const figureTone = (tone: string): string => TONES[tone] ?? '#514b43';

export function addCharlesFigure(k: TowerKit, f: CharlesFigure, colors: { bronze: string; gold: string; metal: number }, bronzeStatue: boolean): void {
  for (const { g, geometry } of f.levels[k.lod]) {
    // lesklý kov nemá bez odrazů okolí ve stínu žádnou barvu, zlato proto drží hlavně rozptyl
    if (g === 'gold') k.add(geometry, colors.gold, 0.3);
    else if (g === 'bronze' || bronzeStatue) k.add(geometry, colors.bronze, colors.metal);
    else k.add(geometry, figureTone(f.tone));
  }
}
