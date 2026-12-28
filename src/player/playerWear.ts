// Oblečení a doplňky hráče z kusů generátoru postav (people/wear.ts). Uložený vzhled má jen nepovinná plochá pole (čísla a krátká
// slova): starší uložení je nemají a vypadají dál stejně, společná procházka je pošle v jedné krátké zprávě. Co se
// k sobě nehodí (šála k tričku, sandály k dlouhým kalhotám), zůstane uložené, ale `outfitOf` to neoblékne.
// Čistá logika bez three.js.
import { BODIES, CUT_NAMES, cutParts, type Cut } from '../people/archetypes';
import { PLAIN_FACE } from '../people/features';
import type { FaceShape } from '../people/ultra/UltraFigure';
import { FABRIC_COLORS, KNIT, KNIT_VIVID, type Bag, type Fabric, type HeadWear, type Pattern, type Shoes, type Wear } from '../people/wear';
import type { PlayerLook } from './playerLook';
import { cleanTraits, traitFace } from './playerTraits';

export const FABRICS = ['cotton', 'knit', 'shell', 'puffer', 'denim', 'leather', 'wool', 'sweat'] as const satisfies readonly Fabric[];
export const PATTERNS = ['plain', 'stripe', 'check'] as const satisfies readonly Pattern[];
export const UNDERS = ['tshirt', 'shirt', 'sweater', 'turtleneck'] as const satisfies readonly Wear['under']['kind'][];
export const FRONTS = ['open', 'closed'] as const;
export const TROUSERS = ['jeans', 'chino', 'linen'] as const satisfies readonly Wear['trousers'][];
export const SKIRTS = ['pencil', 'aline', 'midi'] as const satisfies readonly Wear['skirt'][];
export const FOOTWEAR = ['sneaker', 'leather', 'boot', 'wellies', 'sandal'] as const satisfies readonly Shoes[];
export const SOCKS = ['none', 'ankle', 'crew'] as const satisfies readonly Wear['sock'][];
/** masky (mitra, svatozář, rohy, klobouk čarodějnice) si hráč nevybírá */
export const HEADS = ['cap', 'beanie', 'pom', 'slouch', 'beret', 'flatcap', 'hat', 'straw', 'headband', 'trapper', 'hood', 'parka'] as const satisfies readonly HeadWear[];
export const GLASSES = ['round', 'square', 'wire', 'sun'] as const;
export const BAGS = ['backpack', 'shoulder', 'crossbody'] as const satisfies readonly Bag[];
export const BEARDS = ['stubble', 'short', 'full', 'goatee', 'moustache'] as const;

export interface PlayerPieces {
  fabric?: (typeof FABRICS)[number];
  pattern?: Pattern;
  /** vrstva pod bundou a kabátem */
  under?: (typeof UNDERS)[number];
  underColor?: number;
  underPattern?: Pattern;
  front?: (typeof FRONTS)[number];
  trousers?: (typeof TROUSERS)[number];
  skirt?: (typeof SKIRTS)[number];
  footwear?: (typeof FOOTWEAR)[number];
  sock?: (typeof SOCKS)[number];
  sockColor?: number;
  /** bez pole platí čepice ze zimního střihu */
  head?: (typeof HEADS)[number] | 'none';
  headColor?: number;
  /** barva, nebo −1 = bez šály; bez pole platí šála ze zimního střihu */
  scarf?: number;
  gloves?: number;
  glasses?: (typeof GLASSES)[number];
  bag?: (typeof BAGS)[number];
  bagColor?: number;
  eyes?: number;
  beard?: (typeof BEARDS)[number];
  /** výška a rysy obličeje v zápisu playerTraits.ts */
  traits?: string;
}

const CHOICES = {
  fabric: FABRICS, pattern: PATTERNS, under: UNDERS, underPattern: PATTERNS, front: FRONTS, trousers: TROUSERS, skirt: SKIRTS,
  footwear: FOOTWEAR, sock: SOCKS, head: [...HEADS, 'none'], glasses: GLASSES, bag: BAGS, beard: BEARDS,
} as const;
const COLORS = ['underColor', 'sockColor', 'headColor', 'scarf', 'gloves', 'bagColor', 'eyes'] as const;
/** všechna nepovinná pole; server/spolu/room.mjs propouští tytéž (hlídá tests/unit/playerWear.test.ts) */
export const PIECE_KEYS: readonly (keyof PlayerPieces)[] = [...(Object.keys(CHOICES) as (keyof typeof CHOICES)[]), ...COLORS, 'traits'];
/** pole, která se na oblečení neprojeví */
export const PERSON_KEYS = ['glasses', 'eyes', 'beard', 'traits'] as const satisfies readonly (keyof PlayerPieces)[];
const NOT_CLOTHES: ReadonlySet<string> = new Set(PERSON_KEYS);

export const isColor = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 0xffffff;

/** platná nepovinná pole z uloženého nebo přijatého obsahu; ostatní vynechá */
export function sanitizePieces(raw: Record<string, unknown>): PlayerPieces {
  const out: Record<string, unknown> = {};
  for (const [key, list] of Object.entries(CHOICES)) if ((list as readonly unknown[]).includes(raw[key])) out[key] = raw[key];
  for (const key of COLORS) if (isColor(raw[key]) || (key === 'scarf' || key === 'gloves') && raw[key] === -1) out[key] = raw[key];
  const traits = cleanTraits(raw.traits);
  if (traits) out.traits = traits;
  return out as PlayerPieces;
}

/** druh svršku tak, jak ho nabízí editor */
export const TOPS = ['tee', 'tank', 'shirt', 'sweater', 'hoodie', 'shell', 'puffer', 'denim', 'leather', 'coat'] as const;
export type Top = (typeof TOPS)[number];
export const BOTTOMS = ['jeans', 'chino', 'linen', 'shorts', 'pencil', 'aline', 'midi'] as const;
export type Bottom = (typeof BOTTOMS)[number];

const isSkirt = (b: Bottom): b is 'pencil' | 'aline' | 'midi' => (SKIRTS as readonly string[]).includes(b);
const cutParted = (name: string) => cutParts(Math.max(0, CUT_NAMES.indexOf(name as (typeof CUT_NAMES)[number])) as Cut);
const bodyOf = (l: Pick<PlayerLook, 'body'>) => BODIES.find((b) => b.id === l.body) ?? BODIES[0];

/** co má hráč doopravdy na sobě: uložená volba bez kusů, které se k sobě nehodí */
export interface Outfit {
  top: Top; bottom: Bottom;
  fabric: Fabric; pattern: Pattern;
  /** bunda nebo kabát */
  outer: boolean;
  closed: boolean;
  under: Wear['under'];
  shoes: Shoes;
  /** holé nohy: kraťasy a sukně bez punčocháčů */
  bare: boolean;
  sock: Wear['sock']; sockColor: number;
  head: HeadWear | null; headColor: number;
  scarf: number | null; gloves: number | null;
  bag: Bag | null; bagColor: number;
}

export function outfitOf(l: PlayerLook): Outfit {
  const c = cutParted(l.cut), outer = c.jacket || c.coat, b = bodyOf(l);
  const fabric: Fabric = c.coat ? 'wool' : c.jacket ? (l.fabric && ['shell', 'puffer', 'denim', 'leather'].includes(l.fabric) ? l.fabric : 'shell') : l.sleeves === 'long' && (l.fabric === 'knit' || l.fabric === 'sweat') ? l.fabric : 'cotton';
  const top: Top = c.coat ? 'coat' : c.jacket ? fabric as Top : fabric === 'knit' ? 'sweater' : fabric === 'sweat' ? 'hoodie' : l.sleeves === 'long' ? 'shirt' : l.sleeves === 'none' ? 'tank' : 'tee';
  const bottom: Bottom = c.skirt ? l.skirt ?? 'aline' : l.legs === 'bare' ? 'shorts' : l.trousers ?? 'jeans';
  const bare = l.legs === 'bare';
  const own = l.head === undefined ? (c.cap ? (b.hat ? 'hat' : 'beanie') : null) : l.head === 'none' ? null : l.head;
  const hooded = own === 'hood' || own === 'parka';
  const head = hooded && fabric !== 'shell' && fabric !== 'puffer' ? null : own;
  return {
    top, bottom, fabric, outer, bare,
    pattern: outer || fabric === 'sweat' ? 'plain' : l.pattern ?? 'plain',
    closed: outer && l.front === 'closed',
    under: { kind: l.under ?? 'tshirt', color: l.underColor ?? UNDER_COLORS[0], pattern: l.under === 'turtleneck' ? 'plain' : l.underPattern ?? 'plain' },
    shoes: l.footwear === 'sandal' && !bare ? 'sneaker' : l.footwear ?? 'sneaker',
    sock: l.footwear === 'sandal' ? 'none' : l.sock ?? 'ankle', sockColor: l.sockColor ?? SOCK_COLORS[0],
    head, headColor: hooded ? l.top : l.headColor ?? l.accent,
    scarf: !outer ? null : l.scarf === undefined ? (c.scarf ? l.accent : null) : l.scarf < 0 ? null : l.scarf,
    gloves: outer && l.gloves !== undefined && l.gloves >= 0 ? l.gloves : null,
    bag: l.bag ?? null, bagColor: l.bagColor ?? BAG_COLORS[0],
  };
}

/** má vzhled některý kus navíc? Bez nich a ve stejnokroji se postava kreslí podle střihu a palety jako dosud. */
export function hasPieces(l: PlayerLook): boolean {
  return l.uniform === undefined && (l.sleeves === 'none' || PIECE_KEYS.some((k) => !NOT_CLOTHES.has(k) && l[k] !== undefined));
}

/** oblečení pro podrobnou postavu, nebo nic, když ho určuje jen střih */
export function playerWear(l: PlayerLook): Wear | undefined {
  if (!hasPieces(l)) return undefined;
  const o = outfitOf(l);
  return {
    occasion: 'everyday', fabric: o.fabric, ...(o.top === 'hoodie' && { hoodie: 'pullover' as const }), topColor: l.top, pattern: o.pattern, under: o.under, closed: o.closed,
    trousers: isSkirt(o.bottom) || o.bottom === 'shorts' ? l.trousers ?? 'chino' : o.bottom, skirt: l.skirt ?? 'aline', tank: o.top === 'tank',
    shoes: o.shoes, sock: o.sock, socks: o.sockColor, head: o.head, headColor: o.headColor, scarf: o.scarf, gloves: o.gloves,
    sunglasses: l.glasses === 'sun', bag: o.bag, bagColor: o.bagColor,
  };
}

/** hustota a střih vousů; hodnoty jako u chodců (`personFeatures`) */
const BEARD: Record<(typeof BEARDS)[number], Pick<FaceShape, 'beard' | 'beardCut'>> = {
  stubble: { beard: 0.35, beardCut: 'full' }, short: { beard: 0.6, beardCut: 'full' }, full: { beard: 0.95, beardCut: 'full' },
  goatee: { beard: 0.95, beardCut: 'goatee' }, moustache: { beard: 0.95, beardCut: 'moustache' },
};

/** Obličej hráče. Rysy se nelosují z barev jako u chodců, jiná barva vlasů proto tvář nezmění. */
export function playerFace(l: PlayerLook): FaceShape {
  // při `jaw` přesně 0 shader vynechá i objem vousů
  // rozpuštěné vlasy hráče zůstávají dlouhé jako v uložených postupech, chodci je mají většinou k lopatkám
  return { ...PLAIN_FACE, hairLength: 1, ...(l.beard && !bodyOf(l).female && { ...BEARD[l.beard], jaw: 1e-4 }), ...traitFace(l), glasses: l.glasses ?? null, stubble: l.hairColor };
}

/** zimní střih rozdělí na bundu nebo kabát a samostatnou čepici a šálu, aby šlo každý kus změnit zvlášť */
function split(l: PlayerLook): PlayerLook {
  const c = cutParted(l.cut);
  if (!c.cap && !c.scarf) return l;
  const o = outfitOf(l);
  return { ...l, cut: c.coat ? 'coat' : 'jacket', head: l.head ?? (o.head as PlayerPieces['head']) ?? 'none', headColor: l.headColor ?? l.accent, scarf: l.scarf ?? l.accent };
}

/** Změní nepovinná pole; `undefined` pole odebere. */
export function withPieces(l: PlayerLook, change: PlayerPieces): PlayerLook {
  const out = { ...split(l), ...change };
  for (const k of PIECE_KEYS) if (out[k] === undefined) delete out[k];
  return out;
}

/** Vzhled bez pokrývky hlavy, aby byl v editoru vidět účes; uložený vzhled se nemění. */
export function bareHead(l: PlayerLook): PlayerLook {
  return outfitOf(l).head ? withPieces(l, { head: 'none' }) : l;
}

export function withTop(l: PlayerLook, top: Top): PlayerLook {
  const s = split(l), o = outfitOf(s), outer = top === 'coat' || top === 'shell' || top === 'puffer' || top === 'denim' || top === 'leather';
  const out: PlayerLook = {
    ...s, fabric: top === 'coat' ? 'wool' : top === 'sweater' ? 'knit' : top === 'hoodie' ? 'sweat' : outer ? top as PlayerPieces['fabric'] : 'cotton',
    sleeves: top === 'tee' ? 'short' : top === 'tank' ? 'none' : 'long',
    cut: top === 'coat' ? 'coat' : outer ? 'jacket' : isSkirt(o.bottom) ? 'skirt' : 'casual',
  };
  // bunda ani kabát se sukní nejdou, kabát nejde ani s kraťasy
  if (outer && (isSkirt(o.bottom) || top === 'coat')) out.legs = 'covered';
  const dyes = FABRIC_COLORS[out.fabric!];
  if (dyes && !dyes.includes(out.top)) out.top = dyes[0];
  return out;
}

/** spodní díly, které jdou k tělu a svršku */
export function bottomsFor(l: PlayerLook): Bottom[] {
  const o = outfitOf(l), b = bodyOf(l);
  return BOTTOMS.filter((x) => isSkirt(x) ? b.female && !o.outer : x !== 'shorts' || o.top !== 'coat');
}
export function withBottom(l: PlayerLook, bottom: Bottom): PlayerLook {
  const s = split(l);
  if (!bottomsFor(s).includes(bottom)) return l;
  if (isSkirt(bottom)) return { ...s, cut: 'skirt', skirt: bottom };
  const cut = s.cut === 'skirt' ? 'casual' : s.cut;
  return bottom === 'shorts' ? { ...s, cut, legs: 'bare' } : { ...s, cut, legs: 'covered', trousers: bottom };
}
/** spodní díl, který bunda nebo kabát jen dočasně vyměnily; `trousers` a `legs` = stav hned po výměně */
export interface HiddenBottom { bottom: Bottom; bare: PlayerLook['legs']; legs: PlayerLook['legs']; trousers: PlayerLook['trousers'] }
/** Výměna svršku v editoru: vyzkoušení bundy nebo kabátu nepřipraví o sukni ani kraťasy. Vlastní volba spodku má přednost. */
export function changeTop(l: PlayerLook, top: Top, hidden?: HiddenBottom): { look: PlayerLook; hidden?: HiddenBottom } {
  const before = outfitOf(l), look = withTop(l, top), after = outfitOf(look);
  const kept = hidden && before.outer && l.legs === hidden.legs && l.trousers === hidden.trousers ? hidden : undefined;
  if (kept && bottomsFor(look).includes(kept.bottom)) {
    const back = withBottom(look, kept.bottom);
    return { look: isSkirt(kept.bottom) ? { ...back, legs: kept.bare } : back };
  }
  if (kept) return { look, hidden: kept };
  return before.bottom === after.bottom ? { look } : { look, hidden: { bottom: before.bottom, bare: l.legs, legs: look.legs, trousers: look.trousers } };
}
/** kapuce patří jen k šusťákové a péřové bundě */
export function headsFor(l: PlayerLook): (typeof HEADS)[number][] {
  const { fabric } = outfitOf(l), hood = fabric === 'shell' || fabric === 'puffer';
  return HEADS.filter((h) => hood || h !== 'hood' && h !== 'parka');
}
export function footwearFor(l: PlayerLook): (typeof FOOTWEAR)[number][] {
  return FOOTWEAR.filter((f) => f !== 'sandal' || outfitOf(l).bare);
}
export const patternsFor = (l: PlayerLook): readonly Pattern[] => { const o = outfitOf(l); return o.outer || o.top === 'hoodie' ? [] : PATTERNS; };
/** barvy svršku: džínovina a kůže mají vlastní */
export const topColorsFor = (l: PlayerLook, all: readonly number[]): readonly number[] => FABRIC_COLORS[outfitOf(l).fabric] ?? all;

/** vzhled k odeslání: vynechá uložené kusy, které teď vidět nejsou, aby zpráva zůstala krátká */
export function sharedPieces(look: Partial<PlayerLook>): Partial<PlayerLook> {
  const { uniform, ...out } = look;
  // stejnokroj určují barvy a střih, vlastní kusy pod ním ostatní nevidí
  if (uniform) for (const k of PIECE_KEYS) if (!NOT_CLOTHES.has(k)) delete out[k];
  if (uniform || !look.cut) return out;
  const o = outfitOf(look as PlayerLook);
  const drop = (...keys: (keyof PlayerPieces)[]) => { for (const k of keys) delete out[k]; };
  if (!o.outer) { drop('under', 'underColor', 'underPattern', 'front', 'gloves', 'scarf'); if (o.top === 'hoodie') drop('pattern'); }
  else { drop('pattern'); if (!o.closed) drop('front'); else drop('under', 'underColor', 'underPattern'); }
  if (!o.bare) drop('sock', 'sockColor');
  if (o.bottom !== 'pencil' && o.bottom !== 'aline' && o.bottom !== 'midi') drop('skirt');
  if (o.head === null) drop('headColor');
  if (o.bag === null) drop('bagColor');
  return out;
}

export const UNDER_COLORS = [0xf0f0ee, 0x1c1c1e, 0x8b8d90, 0x2b3547, 0x6a2f34, 0x4d5a45, 0xcabfa8, 0xa8c0d8, 0x8a6a44, 0xb0563f];
export const SOCK_COLORS = [0xe0e0dc, 0x8b8d90, 0x1c1c1e, 0x2b3547, 0x6a2f34, 0x43533f];
/** pletené doplňky a klobouky: tlumené i několik výrazných barev jako u chodců */
export const KNIT_COLORS: readonly number[] = [...KNIT, ...KNIT_VIVID];
export const STRAW_COLORS = [0xd8c08a, 0xe2d2a6, 0xc9ab72, 0xefe6d2];
export const BAG_COLORS = [0x1c1c1e, 0x2b3547, 0x55585c, 0x5a4232, 0x8a6a48, 0x43533f, 0x6a2f34, 0x2a6a9a, 0xb0402a, 0x2f7a66, 0xc8922a];
/** přirozené barvy duhovky: tmavě hnědá, hnědá, oříšková, zelená, šedozelená, modrá, šedomodrá, šedá */
export const EYE_COLORS = [0x3a2010, 0x5a3a1c, 0x7a5a2c, 0x55703f, 0x6f7f5c, 0x4a78a8, 0x5f7f9c, 0x7c858c];
