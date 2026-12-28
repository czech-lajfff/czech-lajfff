// Lidé v maskách ve dnech, kdy k ulici patří: 5. prosince navečer trojice Mikuláš, anděl a čert, 30. dubna čarodějnice. Čistá logika bez
// three.js: kdo si co oblékne a jaké má barvy; pokrývky hlavy a křídla kreslí v Ultra ultra/ultraWear.ts. Vlastní obecné podoby bez předlohy.
import { mulberry32 } from '../core/util';
import { toLocal } from '../geo/proj';
import type { BodyKind } from './archetypes';
import type { HeadWear, Occasion, Wear } from './wear';

/** barva rohů jednoduché postavy */
export const HORN = 0xc9b792;
/** jednoduchá postava: saze na tváři a kožich čerta, zlatý kříž a lem Mikuláše */
export const SOOT = 0x5a3d2a, GOLD = 0xc79a3c;
export type Costume = 'mikulas' | 'angel' | 'devil' | 'witch';
export const COSTUMES: ReadonlySet<Occasion> = new Set<Occasion>(['mikulas', 'angel', 'devil', 'witch']);
export const isCostume = (why: Occasion): why is Costume => COSTUMES.has(why);

/** `cap` = barva pokrývky hlavy u jednoduché postavy; podrobná má vlastní barvy dílů */
interface Look { top: readonly number[]; bottom: readonly number[]; shoes: number; head: HeadWear; cap: number; scarf?: readonly number[] }
export const COSTUME_LOOKS: Readonly<Record<Costume, Look>> = {
  mikulas: { top: [0x9c1f26, 0xe9e3d4], bottom: [0xe9e3d4], shoes: 0x2a241f, head: 'mitre', cap: 0xe6dcc0 },
  angel: { top: [0xeeece6, 0xe6e8ec], bottom: [0xeeece6], shoes: 0xd8d6d0, head: 'halo', cap: 0xd9b65a },
  devil: { top: [0x43342a, 0x35302e, 0x4a3426], bottom: [0x2b2725, 0x382c25], shoes: 0x1c1a1a, head: 'horns', cap: 0x2a211d },
  witch: { top: [0x35313b, 0x4b3856, 0x37493c, 0x59403a], bottom: [0x2e2c33, 0x4c3249, 0x3f4437], shoes: 0x1f1c1c, head: 'witch', cap: 0x1b1a1f, scarf: [0x7a3a24, 0x5a2f5c, 0x4b5a34, 0x8a6a2c] },
};

/** může tohle tělo masku nést? čarodějnice jsou i děti, Mikuláš má plnovous */
export function fits(costume: Costume, kind: BodyKind, female: boolean): boolean {
  if (costume === 'witch') return female || kind === 'child';
  if (kind === 'child') return false;
  return costume === 'mikulas' ? !female : costume === 'angel' ? female : true;
}

/** `market` = Staroměstské náměstí a trhy, `children` = poblíž jde dítě, `bonfire` = park, kde se pálí čarodějnice */
export interface FestiveMoment { month: number; day: number; hour: number; market?: boolean; children?: boolean; bonfire?: boolean }
/**
 * Podíly (ODHAD, docs/DEMOGRAFIE.md). Mikulášská trojice potřebuje aspoň tři dospělé, muže i ženu, a to splní zhruba čtvrtina skupinek:
 * tyto podíly z nich dají asi 5 % všech skupinek dospělých ve městě a 15 % na trzích.
 */
export const MIKULAS_SHARE = 0.2, MIKULAS_MARKET_SHARE = 0.6, WITCH_SHARE = 0.02, WITCH_BONFIRE_SHARE = 0.15;
/** trojice chodí hlavně za dětmi */
const NEAR_CHILDREN = 1.4, NO_CHILDREN = 0.6;
/** náměstí s vánočními trhy */
export const MARKET_SQUARES: ReadonlySet<string> = new Set(['Staroměstské náměstí', 'Václavské náměstí', 'náměstí Republiky', 'náměstí Míru', 'Tylovo náměstí']);
/** parky s ohněm 30. dubna 2026 [x, z, dosah m]: Kampa (praha1.cz) a Ladronka (kudyznudy.cz) */
export const BONFIRES: readonly (readonly [number, number, number])[] = ([[50.0838, 14.4077, 220], [50.0785, 14.3625, 700]] as const).map(([lat, lon, r]) => [...toLocal(lat, lon), r]);
export const atBonfire = (x: number, z: number): boolean => BONFIRES.some(([a, b, r]) => Math.hypot(a - x, b - z) < r);
const roll = (seed: number, salt: number): number => { const r = mulberry32(Math.imul(seed ^ salt, 0x9e3779b1)); r(); return r(); };

/** co na hlavě mají masky, které ten den chodí po ulici (`festiveParty`); vykreslovač je podle toho postaví předem */
export function costumeHeads(month: number, day: number): readonly HeadWear[] {
  if (month === 12 && day === 5) return MIKULAS_HEADS;
  return month === 4 && day === 30 ? WITCH_HEADS : NO_HEADS;
}
const MIKULAS_HEADS: readonly HeadWear[] = ['mitre', 'halo', 'horns'], WITCH_HEADS: readonly HeadWear[] = ['witch'], NO_HEADS: readonly HeadWear[] = [];

/**
 * Masky party: pro každého maska, nebo null. Mikulášská parta jde bez dětí a vždy celá: Mikuláš, anděl a čert, každý jednou. Na čarodějnice se každý oblékne sám za sebe.
 */
export function festiveParty(people: readonly { seed: number; kind: BodyKind; female: boolean }[], now: FestiveMoment): (Costume | null)[] {
  const none = people.map((): Costume | null => null);
  if (now.month === 12 && now.day === 5 && now.hour >= 16 && now.hour < 21) {
    const share = (now.market ? MIKULAS_MARKET_SHARE : MIKULAS_SHARE) * (now.children ? NEAR_CHILDREN : NO_CHILDREN);
    if (people.length < 3 || people.some((p) => p.kind === 'child') || roll(people[0].seed, 0x4d696b75) >= share) return none;
    const out = none.slice();
    for (const c of ['mikulas', 'angel', 'devil'] as const) {
      const i = people.findIndex((p, k) => out[k] === null && fits(c, p.kind, p.female));
      if (i >= 0) out[i] = c;
    }
    return out.filter(Boolean).length === 3 ? out : none;
  }
  if (now.month === 4 && now.day === 30 && now.hour >= 14 && now.hour < 23) {
    return people.map((p) => (fits('witch', p.kind, p.female) && roll(p.seed, 0x57697463) < (now.bonfire ? WITCH_BONFIRE_SHARE : WITCH_SHARE) ? 'witch' : null));
  }
  return none;
}

/** co maska mění na osobním stylu; `a` a `b` jsou losy 0–1 */
export function costumeWear(costume: Costume, a: number, b: number): { top: number; bottom: number; shoes: number; wear: Partial<Wear> } {
  const c = COSTUME_LOOKS[costume], of = (list: readonly number[], u: number) => list[Math.floor(u * list.length)], top = of(c.top, a);
  return { top, bottom: of(c.bottom, b), shoes: c.shoes, wear: {
    costume, head: c.head, headColor: c.cap, scarf: c.scarf ? of(c.scarf, (a * 7 + b) % 1) : null, under: { kind: costume === 'mikulas' ? 'turtleneck' : 'sweater', color: costume === 'mikulas' ? 0xe9e3d4 : 0x6e2220, pattern: 'plain' }, topColor: top, pattern: 'plain', closed: true, trousers: costume === 'mikulas' ? 'linen' : 'chino', skirt: 'midi', shoes: 'leather',
    tank: false, print: undefined, sunglasses: false, bag: costume === 'angel' ? 'wings' : costume === 'devil' ? 'pelt' : null, bagColor: costume === 'devil' ? 0xffffff : 0xf4f2ec,
  } };
}
