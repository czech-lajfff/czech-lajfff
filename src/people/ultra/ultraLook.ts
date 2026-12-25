// Z archetypu, účesu a palety určí díly postavy Ultra. Čistá logika bez three.js. Délku rukávů a nohavic nese ve hře
// jen paleta (rukáv v barvě kůže = krátký), stejně se tu pozná i pro chodce z generátoru.
import { ARCHETYPES, BODIES, CUT, cutParts, type HairStyle } from '../archetypes';
import { linear, okLab } from '../okLab';
import { PART } from '../rig';
import type { Wear } from '../wear';

/** pořadí bitů skrývání kůže a vlasů, shodné s BIT v tools/people-ultra/build.py */
export const GARMENT_BITS = ['tee', 'shirt', 'jacket', 'coat', 'jeans', 'shorts', 'skirt', 'shoes', 'cap', 'hat'] as const;
/** mikina je odvozená z košile (ultraHoodie.ts) a zakrývá tatáž místa */
export type Garment = (typeof GARMENT_BITS)[number] | 'hoodie';
export const garmentMask = (list: readonly Garment[]): number => list.reduce((m, g) => m | (1 << GARMENT_BITS.indexOf(g === 'hoodie' ? 'shirt' : g)), 0);

/** mikina: pružný lem dole (m postavy vysoké 1,78 m) a řádky sítě kapuce od okraje dolů */
export const HEM_BAND = 0.055, HOODIE_ROWS = 14;

export interface UltraOutfit {
  body: string;
  female: boolean;
  senior: boolean;
  hair: HairStyle;
  /** generátor plešatost vyjadřuje vlasy v barvě kůže */
  bald: boolean;
  garments: Garment[];
  scarf: boolean;
  /** plavky namalované na kůži: jednodílné, dvoudílné nebo přiléhavé pánské */
  swimsuit: boolean;
}

export function ultraOutfit(arch: number, hair: HairStyle | undefined, palette: readonly number[], swim = false, wear?: Wear): UltraOutfit {
  const a = ARCHETYPES[arch], b = BODIES[a.body], c = cutParts(a.cut);
  const who = { body: b.id, female: b.female, senior: b.kind === 'senior', hair: hair ?? b.hair, bald: palette[PART.HAIR] === palette[PART.SKIN] };
  const trunks = !b.female && wear?.swim?.style !== 'fitted';
  if (swim) return { ...who, garments: trunks ? ['shorts'] : [], scarf: false, swimsuit: !trunks };
  const garments: Garment[] = [];
  const short = palette[PART.SLEEVE] === palette[PART.SKIN];
  garments.push(a.cut === CUT.CASUAL || c.skirt ? (short ? 'tee' : wear?.fabric === 'sweat' ? 'hoodie' : 'shirt') : c.coat ? 'coat' : 'jacket');
  // legíny kreslí kůže nohou, přes ně můžou být šortky
  const legs = palette[PART.SHIN] === palette[PART.SKIN] ? undefined : wear?.leggings;
  if (c.skirt) garments.push('skirt'); else if (legs !== 'bare') garments.push(legs || palette[PART.SHIN] === palette[PART.SKIN] ? 'shorts' : 'jeans');
  // sandály jsou vlastní díl na bosé noze (ultraSandals.ts)
  if (wear?.shoes !== 'sandal' || garments.includes('jeans')) garments.push('shoes');
  // osobní styl vybírá pokrývku hlavy a šálu zvlášť; bez něj (hráč, uniformy) je určuje střih
  const head = wear ? wear.head === 'hat' || wear.head === 'straw' ? 'hat' : wear.head === 'beanie' || wear.head === 'pom' ? 'cap' : null : c.cap ? (b.hat && !c.noHat ? 'hat' : 'cap') : null;
  if (head) garments.push(head);
  return { ...who, garments, scarf: wear ? wear.scarf !== null : c.scarf, swimsuit: false };
}

export { okLab };
/** nejmenší rozdíl vlasů a kůže, při kterém účes zblízka nesplyne s čelem */
export const HAIR_CONTRAST = 0.15;
const BALD_STUBBLE = 0x8a8782;
/** Barva vlasů, obočí a strniště podrobné postavy: odstín z palety, a když skoro splývá s kůží, tentýž odstín tmavší. */
export function ultraHairColor(hair: number, skin: number, stubble = BALD_STUBBLE): number {
  if (hair === skin) hair = stubble;
  const h = okLab(hair), k = okLab(skin);
  if (Math.hypot(h[0] - k[0], h[1] - k[1], h[2] - k[2]) >= HAIR_CONTRAST) return hair;
  // násobek lineárních složek mění jen světlost, odstín a poměr sytosti zůstává
  const f = Math.min(1, (k[0] - HAIR_CONTRAST - 0.01) / h[0]) ** 3;
  return [16, 8, 0].reduce((out, s) => { const c = linear(((hair >> s) & 255) / 255) * f; return out | Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)) << s; }, 0);
}
