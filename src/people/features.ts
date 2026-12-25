// Stálé osobní rysy člověka z výšky, těla a barev: společné pro podrobnou postavu v Ultra i jednoduchý model.
import { mulberry32 } from '../core/util';
import { ARCHETYPES, BODIES, type HairStyle } from './archetypes';
import { PART } from './rig';
import { colourGap, type Wear } from './wear';
import type { FaceShape } from './ultra/UltraFigure';
import type { ClothStyle } from './ultra/ultraMaterials';

type Person = Readonly<{ arch: number; scale: number; palette: readonly number[] }>;
export const PLAIN_FACE: FaceShape = { jaw: 0, chin: 0, nose: 0, noseWidth: 0, noseLength: 0, cheeks: 0, lips: 0, width: 0, height: 0, brows: 0, browDensity: 0, freckles: 0, lids: 0, age: 0, beard: 0, beardCut: 'full', glasses: null, recede: 0, crown: 0, hairLength: 0, soot: 0, volume: 1, stubble: 0x4a3a2c };

/** účesy podle těla a jejich váhy (odhad podle běžného složení ulice) */
const HAIR: Partial<Record<string, readonly (readonly [HairStyle, number])[]>> = {
  man: [['short', 52], ['crop', 36], ['bob', 4], ['long', 3], ['bun', 5]], 'man-broad': [['crop', 56], ['short', 38], ['long', 2], ['bun', 4]],
  woman: [['long', 38], ['ponytail', 30], ['bun', 14], ['bob', 12], ['short', 6]], 'woman-bob': [['bob', 40], ['bun', 20], ['ponytail', 20], ['short', 14], ['crop', 6]],
  boy: [['short', 74], ['crop', 26]], girl: [['ponytail', 48], ['long', 36], ['bob', 16]],
  'senior-man': [['crop', 58], ['short', 42]], 'senior-woman': [['short', 38], ['bob', 30], ['bun', 20], ['crop', 12]],
};
const STUBBLE = [0x3a2a1c, 0x2a2420, 0x5a4632, 0x6a5a48, 0x7a7670];

/** podíl lidí, kteří nosí brýle celý den (odhad: brýle má víc lidí, část jen na čtení) */
const GLASSES = { adult: 0.26, senior: 0.5, child: 0.1 };

/** stálé osobní rysy z výšky, těla a barvy pleti, vlasů a očí (ne oblečení, po převlečení zůstává tatáž tvář; jen na běh se dlouhé vlasy svážou): účes, obličej, vousy, brýle, vzor košile a střih kalhot */
export function personFeatures(arch: number, scale: number, palette: ArrayLike<number>, wear?: Wear): { hair: HairStyle; face: FaceShape; cloth: ClothStyle } {
  let seed = Math.round(Math.fround(scale) * 1e6) + ARCHETYPES[arch].body * 7919;
  for (const i of [PART.SKIN, PART.HAIR, PART.FACE]) seed = Math.imul(seed ^ palette[i], 0x01000193);
  const r = mulberry32(seed), b = BODIES[ARCHETYPES[arch].body], child = b.kind === 'child';
  r();
  const list = HAIR[b.id] ?? [[b.hair, 1]], k = child ? 0.4 : 1, side = () => (r() * 2 - 1) * k;
  let at = r() * list.reduce((s, [, w]) => s + w, 0), n = 0;
  while (n < list.length - 1 && at >= list[n][1]) at -= list[n++][1];
  const hair = list[n][0];
  const face: FaceShape = { ...PLAIN_FACE, jaw: side() * (b.female ? 0.75 : 1), chin: side(), nose: side() };
  const beard = r();
  if (!b.female && !child) face.beard = beard < 0.38 ? 0 : beard < 0.68 ? 0.35 : beard < 0.8 ? 0.6 : 0.95;
  const p = r(), t = r();
  // další rysy až na konci losů, aby účes, vousy a oblečení stejného člověka zůstaly
  const some = r();
  let lived = 0; // 0–1 = zhruba 18–62 let
  Object.assign(face, { noseWidth: side(), noseLength: side(), cheeks: side() * (b.female ? 0.7 : 1), lips: side(), width: side(), height: side(), brows: side(), lids: r() * 0.11 * k, age: b.kind === 'adult' ? Math.max(0, (lived = r()) * 1.4 - 0.4) : 0 });
  if (face.beard > 0.5) face.beardCut = some < 0.6 ? 'full' : some < 0.85 ? 'goatee' : 'moustache';
  const g = r();
  if (r() < GLASSES[b.kind]) face.glasses = g < 0.4 ? 'round' : g < 0.75 ? 'square' : 'wire';
  // střih, ustupující vlasy a pleš podle věku: do třiceti výjimečně, seniorům často (odhad)
  const cut = r(), thin = r(), deep = r();
  face.volume = 0.45 + 1.35 * cut * cut;
  face.stubble = STUBBLE[Math.floor(cut * STUBBLE.length)];
  if (!b.female && !child) {
    const senior = b.kind === 'senior', older = lived > 0.6;
    // oholená hlava patří spíš ke starším dospělým
    if (!senior && palette[PART.HAIR] === palette[PART.SKIN]) face.age = Math.max(face.age, 0.25);
    if (hair === 'short' || hair === 'crop') {
      const [corners, bald] = senior ? [0.38, 0.2] : older ? [0.3, 0.08] : lived > 0.27 ? [0.14, 0] : [0.03, 0];
      if (thin < corners) face.recede = senior ? 0.25 + 0.6 * deep : 0.2 + 0.16 * deep;
      if (thin < bald) face.crown = 0.5 + 0.4 * deep;
      // hluboké kouty bez pleše by nechaly stát chomáč nad temenem
      if (face.recede > 0.38) face.crown = Math.max(face.crown, 0.85);
      if (face.crown > 0) face.volume = Math.min(face.volume, 0.6);
    }
  }
  // po pás je má jen asi každá dvacátá s dlouhými vlasy (odhad)
  if (r() < 0.05 && hair === 'long') face.hairLength = 1;
  // Mikuláš má vousy z vaty (díl masky), vlastní by pod nimi prosvítaly
  if (wear?.costume === 'mikulas') { face.beard = 0; face.crown = face.recede = 0; }
  if (wear?.costume === 'devil') { face.soot = 1; face.glasses = null; }
  if (wear?.sunglasses) face.glasses = 'sun';
  const cloth: ClothStyle = wear ? { pattern: wear.pattern, trousers: wear.trousers } : { pattern: p < 0.5 ? 'plain' : p < 0.75 ? 'stripe' : 'check', trousers: t < (b.kind === 'senior' ? 0.7 : child ? 0.2 : 0.4) ? 'chino' : 'jeans' };
  // na běh si dlouhé vlasy svážou do culíku
  const tied = wear?.occasion === 'run' && hair === 'long';
  if (tied) face.hairLength = 0;
  // drdol na temeni by prošel špičatým kloboukem a culík krempou klobouku, pod nimi jsou vlasy rozpuštěné
  const brim = wear?.head === 'hat' || wear?.head === 'straw';
  return { hair: wear?.hair ?? (tied ? 'ponytail' : (wear?.costume === 'witch' || brim) && hair === 'bun' ? 'bob' : brim && hair === 'ponytail' ? 'long' : hair), face, cloth };
}

/** jak daleko od sebe smějí být odstíny, aby je oko vedle sebe bralo za stejné */
const NEAR_TONE = 0.09;
/** číselné rysy, které mění obrys a výraz tváře */
const TRAITS = ['jaw', 'chin', 'nose', 'noseWidth', 'noseLength', 'cheeks', 'width', 'height'] as const;
/**
 * Vypadají dva lidé jako dvojčata? Stejné tělo, podobná výška, pleť a vlasy, stejný účes, vousy a brýle a blízké rysy.
 * Oblečení nerozhoduje. Čistá logika bez Ultra, pro výběr lidí do jedné skupinky.
 */
export function similarFaces(a: Person, b: Person): boolean {
  if (ARCHETYPES[a.arch].body !== ARCHETYPES[b.arch].body || Math.abs(a.scale - b.scale) > 0.04) return false;
  if (colourGap(a.palette[PART.SKIN], b.palette[PART.SKIN]) > NEAR_TONE) return false;
  const bald = bareCrown(a.arch, a.scale, a.palette);
  if (bald !== bareCrown(b.arch, b.scale, b.palette) || !bald && colourGap(a.palette[PART.HAIR], b.palette[PART.HAIR]) > NEAR_TONE) return false;
  const p = personFeatures(a.arch, a.scale, a.palette), q = personFeatures(b.arch, b.scale, b.palette);
  if (!bald && p.hair !== q.hair || p.face.beard > 0.5 !== q.face.beard > 0.5 || (p.face.glasses === null) !== (q.face.glasses === null)) return false;
  return Math.sqrt(TRAITS.reduce((s, k) => s + (p.face[k] - q.face[k]) ** 2, 0) / TRAITS.length) < 0.95;
}

/** Bez vlasů na temeni: oholená hlava, celá pleš nebo věnec vlasů. */
export function bareCrown(arch: number, scale: number, palette: ArrayLike<number>): boolean {
  const b = BODIES[ARCHETYPES[arch].body];
  if (b.female || b.kind === 'child') return false;
  return palette[PART.HAIR] === palette[PART.SKIN] || personFeatures(arch, scale, palette).face.crown > 0;
}

/** Paleta jednoduché postavy: věnec vlasů neumí, muž s pleší má proto vlasy v barvě kůže a při výměně modelů nezmění účes. */
export function simplePalette(arch: number, scale: number, palette: readonly number[]): readonly number[] {
  if (palette[PART.HAIR] === palette[PART.SKIN] || !bareCrown(arch, scale, palette)) return palette;
  const out = palette.slice();
  out[PART.HAIR] = palette[PART.SKIN];
  return out;
}
