// Vzhled hráče (C3b #68): tělo, střih, účes a barvy oblečení. Čistá logika bez three.js: validace uložených dat
// (save i nastavení), paleta 12 barev podle PART a nabídky pro menu. Ukládá se podle id (tělo, střih), ne podle
// indexů, aby přidání archetypu nerozbilo starší uložení.
import { BODIES, CUT, CUT_NAMES, archetypeIndex, cutParts, type Cut, type HairStyle } from '../people/archetypes';
import { PALETTE_SIZE, PART } from '../people/rig';
import { shoeSoleColor } from '../people/generator';
import { BAG_COLORS, BAGS, BEARDS, bottomsFor, EYE_COLORS, footwearFor, GLASSES, hasPieces, headsFor, KNIT_COLORS, outfitOf, PATTERNS, PERSON_KEYS, PIECE_KEYS,
  sanitizePieces, SOCK_COLORS, SOCKS, STRAW_COLORS, topColorsFor, TOPS, UNDER_COLORS, UNDERS, withBottom, withPieces, withTop, type PlayerPieces } from './playerWear';
import { readTraits, RECEDE_READY, TRAITS, writeTraits, type Trait } from './playerTraits';

/** délka rukávů: dlouhé = rukáv v barvě vršku, krátké = holé paže, žádné = tílko (podrobná postava, jinak jako krátké) */
export type Sleeves = 'long' | 'short' | 'none';
/** účes; oholená hlava si pamatuje barvu vlasů, má ji obočí a strniště */
export type PlayerHair = HairStyle | 'shaved';
/** nohy: zakryté = nohavice (u sukně punčocháče), holé = kraťasy (u sukně holé nohy) */
export type Legs = 'covered' | 'bare';
/** Career outfit; availability comes from the saved rank, while the look stores only the selected variant. */
export const CAREER_UNIFORMS = ['tram-summer', 'tram-winter', 'ems-duty', 'police-duty'] as const;
export type CareerUniform = (typeof CAREER_UNIFORMS)[number];

export interface PlayerLook extends PlayerPieces {
  /** id těla v BODIES (jen dospělí a senioři, viz PLAYER_BODIES) */
  body: string;
  /** střih oblečení (CUT_NAMES); tělo ho musí nosit */
  cut: (typeof CUT_NAMES)[number];
  hair: PlayerHair;
  /** barvy sRGB 0xRRGGBB */
  skin: number;
  hairColor: number;
  top: number;
  bottom: number;
  shoes: number;
  /** čepice a šála (zimní střihy) */
  accent: number;
  sleeves: Sleeves;
  legs: Legs;
  /** Selected outfit preset; absent for personal clothes and legacy saves. */
  uniform?: CareerUniform;
}

/** těla, ze kterých si hráč vybírá (děti ne: hráč řídí auto, letadlo i tramvaj a pije pivo) */
export const PLAYER_BODIES = ['man', 'man-broad', 'woman', 'woman-bob', 'senior-man', 'senior-woman'] as const;
export const HAIR_STYLES: readonly HairStyle[] = ['short', 'crop', 'long', 'bob', 'ponytail', 'bun'];
/** účesy, které si tělo může vybrat; oholenou hlavu má model jen u mužů */
export function hairFor(body: string): readonly PlayerHair[] { return BODIES[bodyIndex(body)]?.female ? HAIR_STYLES : [...HAIR_STYLES, 'shaved']; }

/** nabídky barev v menu (sRGB); vlastní barva (např. tričko z obchodu) se v menu přidá jako další vzorek */
export const SKIN_TONES = [0xf3d2b8, 0xe0b896, 0xd9a47c, 0xc08a62, 0x9a6845, 0x6e4a32, 0x523425, 0x3a241a];
/** plavé odstíny jsou stejné jako u chodců (`HAIR_YOUNG`) */
export const HAIR_COLORS = [0x1f1610, 0x2b1d14, 0x4a3020, 0x6b4a2c, 0x83694a, 0xaa9370, 0xc2b294, 0x7a3a22, 0xb8b8b4];
export const TOP_COLORS = [0xc0392b, 0xf2f2f0, 0x1c1c1e, 0x2f6fb0, 0x3a8a4a, 0xe8c547, 0x7a4a8c, 0xe07a3a, 0x9ac0d8, 0xe89ab0, 0x5a6470, 0x8a6a48];
export const BOTTOM_COLORS = [0x27313d, 0x2f3b55, 0x1c1c1c, 0x4a4a4f, 0x8a7a5c, 0x3b2f2a, 0x4a5a3a, 0xc8b890, 0x7a1e22];
export const SHOE_COLORS = [0x1a1a1a, 0x3a2a1c, 0x6a4a2c, 0x5a5a5a, 0xe6e6e6, 0x2a3a5a];
export const ACCENT_COLORS = [0x3a3a3e, 0xb02a2a, 0x2a3a6a, 0xd8c8a0, 0x2a5a3a, 0x6a2a5a, 0xe8e8e0, 0xc87a2a];
/** punčocháče pod sukní (nohy zakryté) */
const TIGHTS = 0x1a1a1c;

/** výchozí vzhled: muž v červeném svetru s dlouhým rukávem a tmavých kalhotách (jako před C3b) */
export const DEFAULT_LOOK: Readonly<PlayerLook> = Object.freeze({
  body: 'man', cut: 'casual', hair: 'short',
  skin: 0xe0b896, hairColor: 0x2b1d14, top: 0xc0392b, bottom: 0x27313d, shoes: 0x1a1a1a, accent: 0x3a3a3e,
  sleeves: 'long', legs: 'covered',
});

/** výchozí vzhled v prosinci a na sněhu: stejný muž v tmavě modrém kabátu s červenou čepicí a šálou; ukládá se dál výchozí vzhled */
const DEFAULT_WINTER: Readonly<PlayerLook> = Object.freeze({ ...DEFAULT_LOOK, cut: 'coat-winter', top: 0x1e2638, accent: 0xb02a2a });
/** na běžkách místo dlouhého kabátu krátká bunda ve stejných barvách */
const DEFAULT_SKI: Readonly<PlayerLook> = Object.freeze({ ...DEFAULT_WINTER, cut: 'jacket-winter' });
/** Co má hráč na sobě: v zimě a na běžkách se přestrojí jen výchozí vzhled, vlastní volba hráče platí vždy. Výška, rysy, oči, vousy a brýle oblečení nemění. */
export function wornLook(l: PlayerLook, winter: boolean, skiing = false): PlayerLook {
  if (!winter && !skiing) return l;
  const person: PlayerPieces = Object.fromEntries(PERSON_KEYS.filter((k) => l[k] !== undefined).map((k) => [k, l[k]]));
  return sameLook(l, { ...DEFAULT_LOOK, ...person }) ? { ...(skiing ? DEFAULT_SKI : DEFAULT_WINTER), ...person } : l;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const color = (x: unknown, def: number): number => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 0xffffff ? x : def);
const oneOf = <T extends string>(x: unknown, list: readonly T[], def: T): T => (list.includes(x as T) ? (x as T) : def);

export function bodyIndex(id: string): number { return BODIES.findIndex((b) => b.id === id); }
export function cutOf(name: string): Cut { const i = CUT_NAMES.indexOf(name as (typeof CUT_NAMES)[number]); return (i < 0 ? CUT.CASUAL : i) as Cut; }
/** střihy, které tělo nosí (názvy CUT_NAMES) */
export function cutsFor(body: string): (typeof CUT_NAMES)[number][] {
  const b = BODIES[bodyIndex(body)];
  return b ? b.cuts.map((c) => CUT_NAMES[c]) : ['casual'];
}

/**
 * Z libovolného uloženého obsahu (save, nastavení, starší verze bez pole) udělá platný vzhled: neznámé a poškozené
 * položky nahradí výchozími, střih, který tělo nenosí, nahradí běžným oblečením.
 */
export function sanitizeLook(raw: unknown): PlayerLook {
  const d = DEFAULT_LOOK;
  if (!isObj(raw)) return { ...d };
  const body = oneOf(raw.body, PLAYER_BODIES, d.body as (typeof PLAYER_BODIES)[number]);
  const cuts = cutsFor(body);
  return {
    body,
    cut: oneOf(raw.cut, cuts, 'casual'),
    hair: oneOf(raw.hair, hairFor(body), BODIES[bodyIndex(body)].hair),
    skin: color(raw.skin, d.skin),
    hairColor: color(raw.hairColor, d.hairColor),
    top: color(raw.top, d.top),
    bottom: color(raw.bottom, d.bottom),
    shoes: color(raw.shoes, d.shoes),
    accent: color(raw.accent, d.accent),
    sleeves: oneOf(raw.sleeves, ['long', 'short', 'none'] as const, d.sleeves),
    legs: oneOf(raw.legs, ['covered', 'bare'] as const, d.legs),
    ...sanitizePieces(raw),
    ...(CAREER_UNIFORMS.includes(raw.uniform as CareerUniform) ? { uniform: raw.uniform as CareerUniform } : {}),
  };
}

/** vzhled pro novou hru: z nastavení (poslední volba hráče), jinak ze savu, jinak výchozí */
export function resolveLook(fromSettings: unknown, fromSave: unknown): PlayerLook {
  return sanitizeLook(fromSettings ?? fromSave);
}

/** šedé vlasy, se kterými začínají starší těla */
export const SENIOR_HAIR = 0xb8b8b4;
/** Změna těla: střih, který nové tělo nenosí, se nahradí běžným oblečením; účes zůstává. Barva vlasů, kterou si hráč nevybral (`ownHair`), se řídí věkem. */
export function withBody(l: PlayerLook, body: string, ownHair = true): PlayerLook {
  const grey = BODIES[bodyIndex(body)]?.kind === 'senior';
  return sanitizeLook({ ...l, body, ...(!ownHair && { hairColor: grey ? SENIOR_HAIR : DEFAULT_LOOK.hairColor }) });
}

/** Střih jednoduché postavy: čepici i šálu má jen v zimním střihu, klobouk s krempou jen ten, kdo si ho vybral (stejně jako chodci). */
function simpleCut(l: PlayerLook): Cut {
  const cut = cutOf(l.cut);
  if (!hasPieces(l)) return cut;
  const o = outfitOf(l), c = cutParts(cut);
  if (!o.outer) return cut;
  if (!capped(l) && o.scarf === null) return c.coat ? CUT.COAT : CUT.JACKET;
  const plain = !!BODIES[bodyIndex(l.body)].hat && o.head !== 'hat';
  return c.coat ? (plain ? CUT.COAT_CAP : CUT.COAT_WINTER) : plain ? CUT.JACKET_CAP : CUT.JACKET_WINTER;
}
const capped = (l: PlayerLook): boolean => { const { head } = outfitOf(l); return head !== null && head !== 'headband'; };

/** index archetypu (tělo × střih) */
export function lookArch(l: PlayerLook): number {
  const a = archetypeIndex(bodyIndex(l.body), simpleCut(l));
  return a < 0 ? archetypeIndex(bodyIndex(l.body), CUT.CASUAL) : a;
}

/** paleta 12 barev podle PART (sRGB); nové detaily jsou odvozené od uloženého vzhledu */
export function lookPalette(l: PlayerLook): number[] {
  const p = new Array<number>(PALETTE_SIZE).fill(0);
  const skirt = cutParts(cutOf(l.cut)).skirt;
  p[PART.SKIN] = l.skin;
  p[PART.HAIR] = l.hair === 'shaved' ? l.skin : l.hairColor;
  p[PART.TOP] = l.top;
  p[PART.BOTTOM] = l.bottom;
  p[PART.SHOES] = l.shoes;
  p[PART.ACCENT] = l.accent;
  p[PART.SLEEVE] = l.sleeves === 'long' ? l.top : l.skin;
  p[PART.SHIN] = l.legs === 'bare' ? l.skin : skirt ? TIGHTS : l.bottom;
  p[PART.FACE] = 0x30231d;
  p[PART.DETAIL] = 0x6d655b;
  p[PART.SPARE] = l.accent;
  p[PART.SOLE] = shoeSoleColor(l.shoes);
  if (hasPieces(l)) {
    // chybějící čepice má barvu vlasů a chybějící šála barvu svršku
    const o = outfitOf(l);
    p[PART.ACCENT] = capped(l) ? o.headColor : p[PART.HAIR];
    p[PART.SPARE] = o.scarf ?? l.top;
  }
  return p;
}

/** má střih čepici nebo šálu (barva doplňků je vidět) */
export function lookHasAccent(l: PlayerLook): boolean {
  const c = cutParts(cutOf(l.cut));
  return c.cap || c.scarf;
}

/** stejný vzhled (porovnání položek) */
export function sameLook(a: PlayerLook, b: PlayerLook): boolean {
  return a.uniform === b.uniform && [...(Object.keys(DEFAULT_LOOK) as (keyof PlayerLook)[]), ...PIECE_KEYS].every((k) => a[k] === b[k]);
}

const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];

/** rysy náhodné postavy: nejvýš polovina rozsahu a součet tří losů, takže většina je blízko průměru */
function randomTraits(r: () => number, senior: boolean): string | undefined {
  const t = { ...readTraits(undefined) } as Record<Trait, number>;
  for (const k of TRAITS) t[k] = Math.round((r() + r() + r() - 1.5) / 1.5 * 5);
  t.lids = Math.floor(r() * r() * 6);
  t.age = Math.max(0, Math.round(r() * 9 - 4));
  if (RECEDE_READY) t.recede = r() < (senior ? 0.5 : 0.15) ? 1 + Math.floor(r() * 5) : 0;
  return writeTraits(t);
}

/** Náhodný vzhled z nabídek menu (`r` = generátor 0..1). Kusy se vybírají jen z těch, které k sobě jdou. */
export function randomLook(r: () => number = Math.random): PlayerLook {
  const body = pick(r, PLAYER_BODIES), b = BODIES[bodyIndex(body)], senior = b.kind === 'senior';
  let l = sanitizeLook({
    body, cut: 'casual', hair: pick(r, hairFor(body)),
    skin: pick(r, SKIN_TONES), hairColor: senior ? pick(r, [0xb8b8b4, 0x9a9a9a, 0xd8d6d0]) : pick(r, HAIR_COLORS),
    bottom: pick(r, BOTTOM_COLORS), shoes: pick(r, SHOE_COLORS), accent: pick(r, ACCENT_COLORS), legs: r() < 0.75 ? 'covered' : 'bare',
  });
  l = withTop(l, pick(r, TOPS));
  l = withBottom(l, pick(r, bottomsFor(l)));
  const { outer, bare } = outfitOf(l), cold = outer && !bare, knit = () => pick(r, KNIT_COLORS);
  // slamák a kšiltovka patří k létu, pletené čepice a ušanka k bundě
  const heads = headsFor(l).filter((h) => (h === 'straw' ? !outer : h === 'cap' || h === 'flatcap' || h === 'hat' || cold));
  const head = r() < (cold ? 0.6 : 0.25) ? pick(r, heads) : 'none';
  return sanitizeLook(withPieces({ ...l, top: pick(r, topColorsFor(l, TOP_COLORS)) }, {
    eyes: pick(r, EYE_COLORS), beard: !b.female && r() < 0.5 ? pick(r, BEARDS) : undefined,
    glasses: r() < 0.3 ? pick(r, GLASSES) : undefined,
    pattern: outer || r() < 0.6 ? 'plain' : pick(r, PATTERNS),
    under: pick(r, UNDERS), underColor: pick(r, UNDER_COLORS), front: cold && r() < 0.6 ? 'closed' : 'open',
    footwear: pick(r, footwearFor(l).filter((f) => f !== 'wellies' && (f !== 'boot' || cold))),
    sock: pick(r, SOCKS), sockColor: pick(r, SOCK_COLORS),
    head, headColor: head === 'straw' ? pick(r, STRAW_COLORS) : knit(),
    scarf: cold && r() < 0.45 ? knit() : -1, gloves: cold && r() < 0.35 ? knit() : -1,
    bag: r() < 0.45 ? pick(r, BAGS) : undefined, bagColor: pick(r, BAG_COLORS),
    traits: randomTraits(r, senior),
  }));
}

/** sRGB 0xRRGGBB → '#rrggbb' */
export function hexCss(c: number): string { return '#' + c.toString(16).padStart(6, '0'); }
