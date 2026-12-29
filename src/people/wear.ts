// Osobní styl člověka: co má pod bundou, z jaké látky je svršek, čepice, šála, rukavice, brýle proti slunci a taška.
// Každý kus se losuje zvlášť z vlastní řady ze semínka, takže se části oblečení kombinují nezávisle a stejné semínko dá
// za stejného počasí stejného člověka. Čistá logika bez three.js; podrobnou podobu kreslí ultra/ultraWear.ts, jednoduchá
// postava z ní má barvu čepice a šály. Podíly jsou náš odhad, žádná statistika oblečení chodců neexistuje.
import type { Costume } from './festive';
import type { Trade } from './workwear';
import { mulberry32 } from '../core/util';
import type { BodyKind } from './archetypes';

/** proč je člověk venku; určuje se při vzniku a po převlečení zůstává */
export type Occasion = 'everyday' | 'office' | 'tourist' | 'park' | 'evening' | 'run' | 'beach' | 'bathe' | 'work' | 'school' | 'mikulas' | 'angel' | 'devil' | 'witch';
/** plavky: šortkové, přiléhavé s krátkou nohavičkou, jednodílné, dvoudílné; jen dospělí */
export type SwimStyle = 'trunks' | 'fitted' | 'onepiece' | 'bikini';
export type Pattern = 'plain' | 'stripe' | 'check';
/** látka svršku; `wool` = kabát, `knit` = svetr, `sweat` = mikina s kapucí (střih `Wear.hoodie`) */
export type Fabric = 'cotton' | 'knit' | 'shell' | 'puffer' | 'denim' | 'leather' | 'wool' | 'sweat';
/** mikina přes hlavu, nebo na zip */
export type Hoodie = 'pullover' | 'zip';
/** pletená čepice hladká, s bambulí a volná vzadu, klobouk, kšiltovka, slamák, kapuce hladká a s kožešinovým lemem, baret, bekovka, ušanka, pletená čelenka, úzká sportovní čelenka; k maskám mitra, svatozář, rohy a špičatý klobouk */
export type HeadWear = 'beanie' | 'pom' | 'hat' | 'cap' | 'straw' | 'hood' | 'slouch' | 'parka' | 'beret' | 'flatcap' | 'trapper' | 'headband' | 'sweatband' | 'mitre' | 'halo' | 'horns' | 'witch';
/** díly, pod kterými zmizí stejné vlasy jako pod pletenou čepicí */
export const COVERS_HAIR: ReadonlySet<HeadWear> = new Set<HeadWear>(['cap', 'hood', 'slouch', 'parka', 'beret', 'flatcap', 'trapper', 'horns']);
/** druh bot: tenisky, polobotky a kotníkové kožené boty, zimní boty, holínky, sandály */
export type Shoes = 'sneaker' | 'leather' | 'boot' | 'wellies' | 'sandal';
/** taška; andělská křídla a kožich čerta s řetězem jsou na trupu místo ní */
export type Bag = 'backpack' | 'shoulder' | 'crossbody' | 'wings' | 'pelt';

export interface Wear {
  occasion: Occasion;
  fabric: Fabric;
  /** barva svršku; džínovina a kůže mají vlastní barvy, jinak ta z generátoru */
  topColor: number;
  /** vzor košile nebo trička, když je to vrchní vrstva */
  pattern: Pattern;
  /** co je vidět pod rozepnutou bundou nebo kabátem */
  under: { kind: 'tshirt' | 'shirt' | 'sweater' | 'turtleneck'; color: number; pattern: Pattern };
  /** zapnutá bunda nebo kabát: v mrazu a dešti skoro každý, na podzim málokdo */
  closed: boolean;
  /** `sport` = hladká pružná látka tepláků a běžeckých šortek */
  trousers: 'jeans' | 'chino' | 'linen' | 'sport';
  /** běžecké legíny v barvě holení: samotné, nebo pod šortkami; jinak chybí */
  leggings?: 'bare' | 'under';
  /** střih mikiny (`fabric` je pak `sweat`); jinak chybí */
  hoodie?: Hoodie;
  /** úzká po kolena, áčková, delší do půli lýtek */
  skirt: 'pencil' | 'aline' | 'midi';
  /** tílko nebo šaty bez rukávů */
  tank: boolean;
  /** barva drobného potisku letních šatů a sukní; jinak bez něj */
  print?: number;
  shoes: Shoes;
  /** ponožky k holým nohám: žádné vidět nejsou, po kotníky, do půli lýtek */
  sock: 'none' | 'ankle' | 'crew';
  /** ponožky ke kraťasům */
  socks: number;
  head: HeadWear | null;
  headColor: number;
  scarf: number | null;
  gloves: number | null;
  /** vlasy stažené k činnosti; když chybí, rozhodují osobní rysy (`personFeatures`) */
  hair?: 'ponytail' | 'bun';
  sunglasses: boolean;
  bag: Bag | null;
  bagColor: number;
  /** obor člověka v pracovním oděvu; jinak chybí */
  trade?: Trade;
  /** dítě na školním výletě v reflexní vestě; jinak chybí */
  vest?: boolean;
  /** sváteční maska; jinak chybí */
  costume?: Costume;
  /** v plavkách (koupání, slunění); jinak chybí */
  swim?: { style: SwimStyle; color: number };
  /** startovní číslo závodníka na hrudi; jinak chybí */
  bib?: number;
}

/** co o člověku a počasí styl potřebuje vědět */
export interface WearInput {
  seed: number;
  kind: BodyKind;
  female: boolean;
  /** starší muži nosí klobouk (`Body.hat`) */
  hat: boolean;
  occasion: Occasion;
  /** pocitová teplota (`dressTemp` s osobním posunem) */
  t: number;
  rain: number;
  snow: number;
  /** svítí slunce (brýle proti slunci) */
  sun: boolean;
  top: 'tshirt' | 'shirt' | 'sweater' | 'jacket' | 'coat';
  topColor: number;
  /** oblečený do zimy: většina má čepici nebo šálu */
  winter: boolean;
  /** ve voze nebo v hale: část lidí si čepici a šálu sundá */
  inside?: boolean;
  deep: boolean;
  /** nese deštník; `false` = nemá ho, za deště si vezme kapuci; bez údaje se neví (jízda, interiér) */
  umbrella?: boolean;
  /** kraťasy nebo sukně bez punčocháčů */
  bare?: boolean;
  /** sukně tvoří se svrškem šaty */
  dress?: boolean;
}

/** běžné tlumené barvy čepic, šál a rukavic: černá, šedé, námořnická, hnědé, vínová, lahvová, krémová, okrová */
export const KNIT = [0x26272a, 0x3b3d42, 0x55585c, 0x8b8c8a, 0xb4b2ac, 0x2b3547, 0x4b5a68, 0x5a4a3c, 0x7d6a55, 0x5c2f34, 0x35463b, 0xb9ae99, 0x8a7440, 0xd2c8b4, 0x6b5564, 0x39505c];
/** občasná výrazná čepice */
export const KNIT_VIVID = [0xa8352e, 0x2a5a9a, 0xc8922a, 0x2f7a55, 0xb85a7a, 0xc8602a];
export const VIVID_KNIT_SHARE = 0.14;
/** déšť, od kterého si lidé berou bundu do deště a kapuci */
export const WET = 0.3;
/** kolik lidí v bundě si bez deštníku nasadí kapuci (odhad) */
const HOOD_IN_RAIN = 0.9;
/** kolik svetrů nahradí v běžném oblečení mikina (odhad): děti nejvíc, senioři skoro nikdy */
const HOODIES = { child: 0.6, adult: 0.42, senior: 0.06 } as const;
const SHIRTS = [0xf2f2ee, 0xd8e4f0, 0xa8c0d8, 0xe4dccb, 0x6f87a3, 0x4a5a78, 0xc9d3c4, 0xe6d2d0, 0x5b6a5a, 0x7a3a3a];
const TEES = [0xf0f0ee, 0x1c1c1e, 0x3a3c40, 0x8b8d90, 0x2b3547, 0x6a2f34, 0x4d5a45, 0xcabfa8, 0x44617c, 0xb0563f];
const JUMPERS = [0x2b3547, 0x4a4b4f, 0x8f8b82, 0xcfc4b0, 0x6a2f34, 0x43533f, 0x8a6a44, 0x3a3034, 0x5d6f7f, 0xe2dccf];
const BAGS = [0x1c1c1e, 0x2b3547, 0x55585c, 0x5a4232, 0x8a6a48, 0x43533f, 0x6a2f34, 0x1f2a30];
const BAGS_VIVID = [0x2a6a9a, 0xb0402a, 0x2f7a66, 0xc8922a];
const CAPS = [0x1c1c1e, 0x2b3547, 0x55585c, 0xcabfa8, 0x43533f, 0x6a2f34, 0xe8e6e0];
const SOCKS = [0xd8d8d4, 0xc4c4c0, 0xe0e0dc, 0x2a2a2e, 0x8b8d90, 0x2b3547, 0x55585c, 0x1c1c1e];
const PRINTS = [0xf2efe6, 0xf0d9a8, 0xe8b7b0, 0xb9cfe0, 0x2b3547];
const STRAW = [0xd8c08a, 0xe2d2a6, 0xc9ab72, 0xefe6d2];
const FELT = [0x3a3a3e, 0x5a4a3c, 0x2b3547, 0x7d6a55, 0x55585c, 0x35463b];

/** látky, které nejsou v libovolné barvě */
export const FABRIC_COLORS: Partial<Record<Fabric, readonly number[]>> = {
  denim: [0x2c4058, 0x3f5674, 0x5c7488, 0x222e42, 0x2a2c30],
  leather: [0x1a1a1c, 0x2a211c, 0x4a3022, 0x6a4a34],
};

type Rnd = () => number;
const pick = <T>(r: Rnd, a: readonly T[]): T => a[Math.floor(r() * a.length)];

/** jak daleko od sebe jsou dvě barvy (0–1), stačí na „ladí, ale není to totéž“ */
export function colourGap(a: number, b: number): number {
  return Math.hypot(((a >> 16) - (b >> 16)) * 0.55, (((a >> 8) & 255) - ((b >> 8) & 255)) * 0.77, ((a & 255) - (b & 255)) * 0.33) / 255;
}
/** barva, která se od `from` zřetelně liší; po pár pokusech vezme poslední */
function other(r: Rnd, list: readonly number[], from: number, gap = 0.12): number {
  let c = pick(r, list);
  for (let i = 0; i < 6 && colourGap(c, from) < gap; i++) c = pick(r, list);
  return c;
}
const pattern = (r: Rnd, plain: number): Pattern => { const x = r(); return x < plain ? 'plain' : x < plain + (1 - plain) * 0.55 ? 'stripe' : 'check'; };

/** 0 pod `lo`, 1 nad `hi`, mezi nimi plynule: oblečení se mění s teplotou, ne skokem */
const ramp = (t: number, lo: number, hi: number): number => Math.max(0, Math.min(1, (t - lo) / (hi - lo)));
/**
 * Podíl lidí v rukavicích podle pocitové teploty (odhad). Do mírného mrazu nejvýš 80 % lidí v bundě,
 * v silném mrazu velká většina a děti skoro všechny; od 5 °C už skoro nikdo.
 */
export function gloveShare(t: number, child: boolean): number {
  const mild = 0.8 * (1 - ramp(t, -4, 5));
  const frost = 1 - ramp(t, -12, -2);
  return Math.min(0.99, mild + (child ? 0.18 : 0.1) * frost);
}

/** Podíl zimně oblečených bez čepice a bez šály (odhad): v mrazu méně, děti a senioři je nosí spíš, pod střechou si je část sundá. */
export function bareShares(o: Pick<WearInput, 'kind' | 'female' | 't' | 'snow' | 'inside'>, formal = false): { head: number; neck: number } {
  const mild = ramp(o.t, -6, 6), child = o.kind === 'child', senior = o.kind === 'senior';
  const head = (0.2 + 0.36 * mild) * (child ? 0.3 : senior ? 0.5 : formal ? 1.3 : 1) * (o.snow > 0.1 ? 0.65 : 1);
  const neck = (0.24 + 0.3 * mild) * (child ? 0.8 : senior ? 0.7 : o.female ? 0.75 : 1.25);
  return o.inside ? { head: head + (1 - head) * 0.5, neck: neck + (1 - neck) * 0.3 } : { head, neck };
}

/** tvar zimní pokrývky hlavy z losu 0–1; váhy v procentech jsou odhad */
function winterHead(o: WearInput, x: number, formal: boolean): HeadWear {
  const list: readonly (readonly [HeadWear, number])[] = o.kind === 'child' ? [['beanie', 38], ['pom', 48], ['trapper', 14]]
    : o.hat ? [['hat', 34], ['flatcap', 30], ['beanie', 28], ['trapper', 8]]
      : !o.female ? (formal ? [['beanie', 52], ['hat', 24], ['flatcap', 24]] : [['beanie', 62], ['pom', 8], ['slouch', 10], ['flatcap', 8], ['cap', 7], ['trapper', 5]])
        : o.kind === 'senior' ? [['beanie', 44], ['beret', 34], ['pom', 14], ['trapper', 8]]
          : formal ? [['beanie', 42], ['beret', 34], ['headband', 14], ['slouch', 10]] : [['beanie', 38], ['pom', 24], ['slouch', 13], ['beret', 12], ['headband', 10], ['trapper', 3]];
  let at = x * list.reduce((s, [, w]) => s + w, 0), i = 0;
  while (i < list.length - 1 && at >= list[i][1]) at -= list[i++][1];
  return list[i][0];
}

export function chooseWear(o: WearInput): Wear {
  const r = mulberry32(Math.imul(o.seed ^ 0x6c8e9cf5, 0x2545f491) ^ 0x1b873593);
  r();
  const child = o.kind === 'child', senior = o.kind === 'senior', { occasion: why, t } = o;
  const formal = why === 'office' || why === 'evening', outer = o.top === 'jacket' || o.top === 'coat';
  // losy se berou vždy ve stejném pořadí a počtu, aby změna počasí neměnila povahu člověka (vzor, kalhoty, taška)
  const own = Array.from({ length: 13 }, r);

  let fabric: Fabric = 'cotton';
  // sportovní oblečení a mikiny mají vlastní řadu losů, ostatní oblečení se jimi nemění
  const gym = mulberry32(Math.imul(o.seed ^ 0x71c9a3e5, 0x2c1b3c6d) ^ 0x4a7f19b3), sporty = (gym(), Array.from({ length: 6 }, gym));
  let hoodie: Hoodie | undefined;
  if (o.top === 'sweater') {
    fabric = 'knit';
    if ((why === 'everyday' || why === 'tourist' || why === 'park') && sporty[0] < HOODIES[o.kind]) { fabric = 'sweat'; hoodie = sporty[1] < 0.6 ? 'pullover' : 'zip'; }
  }
  else if (o.top === 'coat') fabric = 'wool';
  else if (o.top === 'jacket') {
    const f = own[1], puffer = 0.68 * (1 - ramp(t, 0, 11));
    fabric = why === 'run' || o.rain > 0.3 ? 'shell' : f < puffer ? 'puffer' : f < puffer + (1 - puffer) * 0.5 ? 'shell'
      : t < 3 || child || senior ? 'shell' : f < puffer + (1 - puffer) * 0.76 ? 'denim' : 'leather';
  }
  const dyes = FABRIC_COLORS[fabric], topColor = dyes ? dyes[Math.floor(own[11] * dyes.length)] : o.topColor;

  const kindRoll = own[0], cold = 1 - ramp(t, 2, 14);
  // rolák místo svetru jen v chladu a jen dospělí
  const underKind = !child && kindRoll < 0.17 * cold ? 'turtleneck' : formal ? (kindRoll < 0.25 + 0.3 * cold ? 'sweater' : 'shirt') : kindRoll < 0.2 + 0.42 * cold ? 'sweater' : kindRoll < 0.72 ? 'tshirt' : 'shirt';
  const underColor = other(r, underKind === 'sweater' || underKind === 'turtleneck' ? JUMPERS : underKind === 'shirt' ? SHIRTS : TEES, topColor, 0.14);
  const underPattern = pattern(r, underKind === 'turtleneck' ? 1 : formal ? 0.72 : underKind === 'shirt' ? 0.62 : 0.86);
  const topPattern = pattern(r, o.top === 'shirt' ? (formal ? 0.75 : 0.45) : 0.84);

  // čepice a šála mají každá svou barvu; soupravu nosí asi čtvrtina
  // Barvy doplňků mají vlastní řady a neřídí se svrškem: jiná teplota nesmí změnit barvu čepice, šály ani batohu.
  const dye = (k: number): Rnd => { const q = mulberry32(Math.imul(o.seed ^ k, 0x45d9f3b) ^ 0x2745937f); q(); return q; }, caps = dye(0x1b56c4e9), wraps = dye(0x4f1bbcdd), hands = dye(0x6a09e667), bags = dye(0x3c6ef35f);
  const vivid = own[2] < VIVID_KNIT_SHARE;
  const winterHat = winterHead(o, own[3], formal), sewn = winterHat === 'hat' || winterHat === 'flatcap' || winterHat === 'trapper';
  const winterColor = pick(caps, sewn ? FELT : winterHat === 'cap' ? CAPS : vivid ? KNIT_VIVID : KNIT);
  let head: HeadWear | null = null, headColor = 0;
  if (o.winter) { head = winterHat; headColor = winterColor; } else if (o.rain > 0.3 && fabric === 'shell' && own[3] < 0.55) { head = 'hood'; headColor = topColor; }
  else if (why === 'run') { if (own[3] < 0.42) { head = own[3] < 0.35 ? 'cap' : 'sweatband'; headColor = pick(caps, CAPS); } }
  else if (t >= 20 && !formal) {
    const sun = own[3], more = why === 'tourist' ? 1.8 : 1, k = ramp(t, 20, 28) * more;
    if (sun < k * (o.female || senior ? 0.13 : 0.05)) { head = 'straw'; headColor = pick(caps, STRAW); }
    else if (sun < k * (o.female ? 0.19 : child ? 0.34 : 0.22)) { head = 'cap'; headColor = pick(caps, CAPS); }
  } else if (senior && !o.female && t < 17 && own[3] < 0.3) { head = 'hat'; headColor = winterColor; }
  else if (!formal && !o.female && t < 20 && own[3] > 0.93) { head = 'cap'; headColor = winterHat === 'cap' ? winterColor : pick(caps, CAPS); }

  // klobouk, baret ani bekovka k běhu nepatří
  if (head && o.winter && why === 'run') { head = own[3] < (o.female ? 0.5 : 0.25) ? 'headband' : 'beanie'; headColor = pick(caps, vivid ? KNIT_VIVID : KNIT); }

  let scarf: number | null = null;
  const set = own[4] < 0.24 && !sewn && winterHat !== 'cap', scarfColor = set ? winterColor : other(wraps, KNIT, winterColor, 0.1);
  if (o.winter ? why !== 'run' : outer && own[5] < 0.26 * (1 - ramp(t, 5, 13)) * (o.female ? 1.5 : 1))
    scarf = scarfColor;
  if (o.winter) {
    // čepici a šálu si každý bere nebo nebere zvlášť; bez čepice si část lidí v bundě přetáhne kapuci
    const cold = mulberry32(Math.imul(o.seed ^ 0x5b2f1d83, 0x7a3d9e2b) ^ 0x11c4f0a7);
    cold();
    const noHead = cold(), noNeck = cold(), up = cold(), fur = cold(), bareAs = bareShares(o, formal);
    if (noHead < bareAs.head) {
      const hood = !o.inside && !formal && why !== 'run' && (fabric === 'puffer' || fabric === 'shell') && up < (o.snow > 0.1 || o.rain > 0.3 ? 0.7 : 0.22);
      head = hood ? (fabric === 'puffer' && fur < 0.5 ? 'parka' : 'hood') : null;
      headColor = hood ? topColor : 0;
    }
    if (noNeck < bareAs.neck) scarf = null;
  }
  // bez deštníku v dešti: kapuce i místo zimní čepice, z vlastního losu
  if (o.umbrella === false && o.rain > WET && !o.inside && (fabric === 'shell' || fabric === 'puffer') && mulberry32(Math.imul(o.seed ^ 0x2d51a7c3, 0x5f356495))() < HOOD_IN_RAIN) { head = 'hood'; headColor = topColor; }
  const gloves = outer && own[6] < gloveShare(t, child) ? pick(hands, KNIT.slice(0, 11)) : null;
  const sunglasses = o.sun && !child && o.rain < 0.1 && o.snow < 0.05 && own[7] < ramp(t, 14, 25) * (senior ? 0.14 : why === 'tourist' ? 0.42 : 0.28);

  let bag: Bag | null = null;
  const b = own[8];
  if (why === 'tourist') bag = b < 0.42 ? 'backpack' : b < 0.68 ? 'crossbody' : b < 0.76 && o.female ? 'shoulder' : null;
  else if (why === 'office') bag = o.female ? (b < 0.62 ? 'shoulder' : b < 0.72 ? 'backpack' : null) : b < 0.34 ? 'backpack' : b < 0.55 ? 'crossbody' : null;
  else if (why === 'evening') bag = o.female && b < 0.5 ? 'shoulder' : null;
  else if (why !== 'run') bag = child ? (b < 0.3 ? 'backpack' : null) : o.female ? (b < 0.36 ? 'shoulder' : b < 0.5 ? 'crossbody' : b < 0.62 ? 'backpack' : null) : b < 0.2 ? 'backpack' : b < 0.28 ? 'crossbody' : null;
  const bagColor = bag === 'backpack' && !formal && own[9] < (child ? 0.7 : 0.2) ? pick(bags, BAGS_VIVID) : pick(bags, BAGS);

  // pozdější losy mají vlastní řadu, aby ty dosavadní zůstaly
  const more = mulberry32(Math.imul(o.seed ^ 0x3c79ac49, 0x1c69b3f7) ^ 0x2f8d1e57), late = Array.from({ length: 10 }, more);
  const closed = outer && late[0] < Math.max(formal ? 0.8 : child ? 0.95 : 0.9, 0) * Math.max(1 - 0.88 * ramp(t, 5, 14), o.rain > 0.3 || o.snow > 0.1 ? 1 : 0);
  const shoes = chooseShoes(o, late[1], late[2]);
  // k šortkám a sukni v teple nízké ponožky nebo žádné; vysoké si vezmou spíš senioři a sportovci
  const crew = (senior && !o.female ? 0.4 : why === 'run' ? 0.25 : o.female ? 0.05 : 0.14) + 0.5 * (1 - ramp(t, 12, 20));
  // léto: tílka, šaty bez rukávů, lněné kalhoty a volnější sukně
  const heat = ramp(t, 21, 29), summer = o.top === 'tshirt' && !child && why !== 'office';
  const tank = why === 'run' ? o.top === 'tshirt' && t >= 17 && late[5] < (o.female ? 0.4 : 0.22) : summer && late[5] < heat * (o.dress ? 0.6 : o.female ? (senior ? 0.12 : 0.42) : senior ? 0.02 : 0.12);
  const light = !child && why !== 'run' && late[6] < heat * (o.female ? 0.7 : 0.4);
  const skirt = late[7] < (why === 'office' ? 0.75 : 0.2 + 0.25 * (1 - ramp(t, 8, 20))) ? 'pencil' : late[7] < 0.72 || child ? 'aline' : 'midi';
  const print = (o.dress || o.female && skirt !== 'pencil' && !o.dress && late[8] < 0.1) && why !== 'office' && why !== 'evening' && late[8] < 0.45 ? PRINTS[Math.floor(late[9] * PRINTS.length)] : undefined;
  const sock = shoes === 'sandal' ? 'none' : late[3] < crew ? 'crew' : late[4] < (o.female ? 0.62 : 0.38) ? 'none' : 'ankle';

  // k běhu legíny (ženy většinou samotné, muži spíš pod šortky), nebo volné tepláky; v teple šortky bez nich
  const leggings = why !== 'run' || o.bare ? undefined : sporty[2] < (o.female ? 0.9 : 0.62) ? (sporty[3] < (o.female ? 0.25 : 0.85) ? 'under' as const : 'bare' as const) : undefined;

  return {
    ...(hoodie && { hoodie }), ...(leggings && { leggings }), closed, shoes, sock, skirt, tank, ...(print !== undefined && { print }), occasion: why, fabric, topColor, pattern: o.dress || hoodie || why === 'run' ? 'plain' : topPattern, under: { kind: underKind, color: underColor, pattern: underPattern },
    trousers: why === 'run' ? 'sport' : formal || own[10] < (senior ? 0.7 : child ? 0.2 : 0.4) ? (light ? 'linen' : 'chino') : light && own[10] > 0.75 ? 'linen' : 'jeans',
    socks: SOCKS[Math.floor(own[12] * SOCKS.length)],
    head, headColor, scarf, gloves, sunglasses, bag, bagColor,
  };
}

/** Boty podle počasí, příležitosti a věku. Podíly jsou odhad, sandály a holínky jen tam, kde dávají smysl. */
export function chooseShoes(o: WearInput, a: number, b: number): Shoes {
  const child = o.kind === 'child', senior = o.kind === 'senior', formal = o.occasion === 'office' || o.occasion === 'evening';
  if (o.occasion === 'run') return 'sneaker';
  if (!formal && o.rain > 0.3 && !o.deep && a < (child ? 0.5 : o.female ? 0.16 : 0.05)) return 'wellies';
  if (o.bare && !formal && o.rain < 0.1 && a < ramp(o.t, 19, 28) * (o.female ? 0.45 : child ? 0.35 : 0.24)) return 'sandal';
  if (o.deep || o.t < 3) { if (a < (child ? 0.9 : formal ? 0.35 : 0.7)) return 'boot'; }
  if (formal) return 'leather';
  return b < (child ? 0.95 : senior ? 0.35 : o.occasion === 'tourist' || o.bare ? 0.85 : 0.62) ? 'sneaker' : 'leather';
}

/** místo a chvíle, ze kterých se odvodí důvod cesty */
export interface OccasionPlace {
  running?: boolean;
  park?: boolean;
  /** Královská cesta: převažují hosté města */
  royal?: boolean;
  /** historické jádro (kanceláře, úřady) */
  core?: boolean;
  /** vzdálenost k nejbližší scéně z `STAGES` v city/occasions.ts (m) */
  stage?: number;
  /** víkend nebo svátek */
  dayOff?: boolean;
  hour: number;
}

/** kolik lidí jde ve všední den po ulici v pracovním oděvu (ODHAD) */
export const WORKWEAR_SHARE = 0.03;
const hash = (seed: number): number => mulberry32(Math.imul(seed ^ 0x3c6ef372, 0x9e3779b1))();
/** proč tu člověk je; podíly jsou odhad (v centru jsou podle ČSÚ hosté převážně ze zahraničí, docs/DEMOGRAFIE.md) */
export function occasionAt(p: OccasionPlace, seed: number): Occasion {
  if (p.running) return 'run';
  const u = hash(seed);
  if (p.stage !== undefined && p.stage < 110 && p.hour >= 18 && p.hour < 23 && u < 0.6) return 'evening';
  if (p.park) return u < 0.85 ? 'park' : 'tourist';
  const work = !p.dayOff && p.hour >= 7 && p.hour < 18.5 ? (p.core ? 0.34 : 0.2) : 0;
  const trades = !p.dayOff && p.hour >= 6 && p.hour < 18 ? WORKWEAR_SHARE : 0;
  if (p.royal) return u < 0.55 ? 'tourist' : u < 0.55 + work * 0.6 ? 'office' : u < 0.55 + (work + trades) * 0.6 ? 'work' : 'everyday';
  return u < work ? 'office' : u < work + trades ? 'work' : p.core && u > 0.8 ? 'tourist' : 'everyday';
}
