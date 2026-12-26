// Skupinky chodců (#1108): kolik lidí jde spolu, jak vedle sebe jdou a stojí a kdo do skupiny patří. Čistá logika.
// Zdroje a odhady jsou v docs/SKUPINKY.md.
import type { BodyKind } from '../people/archetypes';

/**
 * Podíl chodců, kteří jdou s někým. Moussaïd a kol. 2010 (PLoS ONE 5(4): e10047, CC BY): 55 % ve všední den odpoledne
 * na veřejném prostranství, 70 % v sobotu odpoledne v rušné obchodní ulici (Toulouse). Obytné ulice a ranní dojíždění
 * studie neměří, jejich hodnoty jsou náš odhad.
 */
export const GROUP_SHARE = { busy: 0.7, square: 0.55, residential: 0.35, commute: 0.2 } as const;
export type GroupPlace = 'core' | 'open' | 'residential';

export function groupShare(place: GroupPlace, hour: number, weekend: boolean): number {
  if (!weekend && hour >= 5 && hour < 9) return GROUP_SHARE.commute;
  if (place === 'residential') return GROUP_SHARE.residential;
  return place === 'core' && (weekend || hour >= 17) ? GROUP_SHARE.busy : GROUP_SHARE.square;
}

export const MAX_GROUP = 4;
/**
 * Velikost skupiny z rovnoměrného `u`. Velikosti mají useknuté Poissonovo rozdělení; u něj je podíl lidí, kteří jdou
 * sami, e^−λ, takže λ plyne přímo z podílu lidí ve skupinách.
 */
export function groupSize(u: number, share: number): number {
  if (!(share > 0)) return 1;
  const lambda = -Math.log(1 - Math.min(0.95, share));
  let p = lambda / (Math.exp(lambda) - 1), rest = u;
  for (let n = 1; n < MAX_GROUP; n++) {
    if (rest < p) return n;
    rest -= p;
    p *= lambda / (n + 1);
  }
  return MAX_GROUP;
}

/** Větší skupina jde pomaleji: pokles 0,04 m/s na osobu (tamtéž, menší hustota). */
export function groupSpeed(speed: number, members: number): number {
  return Math.max(0.75, speed - 0.04 * (members - 1));
}

/** děti chodí ven přes den, večer už ne (odhad) */
export function childrenOut(hour: number): boolean { return hour >= 7 && hour < 21; }

export interface Slot { lat: number; back: number }
/** rozestup sousedů vedle sebe (m) */
export const ABREAST = 0.72;
const INNER = 0.32, EXTRA_WIDTH = 0.09, STAGGER = 0.18;
/** Největší vzdálenost vnějšího chodce od osy pěší cesty. */
export const PAIR_LAT = INNER + ABREAST + 2 * EXTRA_WIDTH;
const PAIR_REACH = Math.hypot(ABREAST + EXTRA_WIDTH, STAGGER);
/** O kolik metrů může být někdo ze skupiny o `n` lidech stranou od vedoucího. */
export const groupReach = (n: number): number => n === 2 ? PAIR_REACH : ABREAST * Math.min(3, Math.max(0, n - 1));
/** nejvyšší odsazení od osy chodníku (m): dál už je obrubník a auta v krajním pruhu */
export const SIDEWALK_LAT = 0.66;
const SIDEWALK: readonly Slot[] = [
  { lat: SIDEWALK_LAT - ABREAST, back: 0 }, { lat: SIDEWALK_LAT, back: 0 },
  { lat: SIDEWALK_LAT - ABREAST, back: 0.95 }, { lat: SIDEWALK_LAT, back: 0.95 },
];
// na volné ploše ve třech tvar V, ve čtyřech U: prostřední jdou o krok vzadu, aby na sebe všichni viděli
const OPEN: readonly (readonly Slot[])[] = [
  [{ lat: 0, back: 0 }],
  [{ lat: -ABREAST / 2, back: 0 }, { lat: ABREAST / 2, back: 0 }],
  [{ lat: -ABREAST, back: 0 }, { lat: ABREAST, back: 0 }, { lat: 0, back: 0.25 }],
  [{ lat: -ABREAST * 1.5, back: 0 }, { lat: ABREAST * 1.5, back: 0 }, { lat: -ABREAST / 2, back: 0.3 }, { lat: ABREAST / 2, back: 0.3 }],
];
/** v hovoru stojí v kroužku */
const CIRCLE: readonly (readonly Slot[])[] = [
  [{ lat: 0, back: 0 }],
  [{ lat: -0.4, back: 0 }, { lat: 0.4, back: 0 }],
  [{ lat: -0.45, back: 0 }, { lat: 0.45, back: 0 }, { lat: 0, back: 0.8 }],
  [{ lat: -0.45, back: 0 }, { lat: 0.45, back: 0 }, { lat: -0.45, back: 0.9 }, { lat: 0.45, back: 0.9 }],
];

/**
 * Místo člena `i` ve skupině o `n` lidech: `lat` vpravo od osy trasy ve směru chůze, `back` za vedoucím.
 * `mirror` prohodí strany v rámci chodníku (dítě jde dál od vozovky), `lat` tím z chodníku nevybočí.
 */
export function groupSlot(i: number, n: number, open: boolean, standing: boolean, mirror = false): Slot {
  const k = Math.min(n, MAX_GROUP);
  if (open) return (standing ? CIRCLE : OPEN)[k - 1][Math.min(i, k - 1)];
  const slot = SIDEWALK[Math.min(i, SIDEWALK.length - 1)];
  return mirror ? { lat: 2 * SIDEWALK_LAT - ABREAST - slot.lat, back: slot.back } : slot;
}

/**
 * Na náměstí se dvojice míjejí vpravo. Samostatní chodci si vybírají mezi oběma místy,
 * aby všichni nešli po ose okruhu. Odstupy jsou stálé i po zastavení a v zatáčkách.
 */
export function squareSlot(seed: number, i?: number, child = false): Slot {
  const bits = Math.imul(seed, 0x9e3779b1) >>> 0;
  const inner = INNER + (bits & 255) * (EXTRA_WIDTH / 255);
  if (!(i ?? (seed & 1))) return { lat: inner, back: 0 };
  // Dítě má kratší paži. Jde přímo vedle dospělého, aby mu při kroku neutíkala dlaň dozadu.
  if (child) return { lat: inner + 0.64, back: 0 };
  return { lat: inner + ABREAST + ((bits >>> 8) & 255) * (EXTRA_WIDTH / 255), back: i === undefined ? 0 : (bits >>> 24) * (STAGGER / 255) };
}

/** rozestup dospělého a dítěte, když jdou tři vedle sebe i na chodníku (m) */
const KID_GAP = 0.52;
/**
 * Totéž pro skupinu s dětmi v Ultra: každé dítě jde vedle dospělého, ne za ním. Se dvěma dětmi jde dospělý uprostřed,
 * jinak má každý dospělý jedno. `kinds[0]` je vedoucí a vždy dospělý.
 */
export function familySlot(i: number, kinds: readonly { kind: BodyKind }[], open: boolean, standing: boolean, mirror = false): Slot {
  const n = kinds.length, child = (k: number) => kinds[k].kind === 'child', kids = kinds.filter((p) => p.kind === 'child').length;
  if (standing || !kids || n < 3 || n > MAX_GROUP || i < 0 || i >= n || child(0)) return groupSlot(i, n, open, standing, mirror);
  if (n === 3 && kids === 2) return { lat: (open ? 0 : SIDEWALK_LAT - KID_GAP) + [0, -KID_GAP, KID_GAP][i], back: 0 };
  // kolikátý je mezi svými: na chodníku se střídá dospělý a dítě, na volné ploše jdou dospělí po stranách a děti mezi nimi
  let own = 0; for (let k = 0; k < i; k++) if (child(k) === child(i)) own++;
  const pairs = Math.min(kids, n - kids);
  return groupSlot(open ? own + (child(i) ? n - kids : 0) : own < pairs ? own * 2 + (child(i) ? 1 : 0) : pairs * 2 + own - pairs, n, open, false, mirror);
}

/** rozestup řad organizované skupiny (m) */
export const ROW_GAP = 1.4;
/**
 * Místo i-tého z `n` lidí v organizované skupině za vedoucím (průvodce, školní třída): dvojice vedle sebe, lichý poslední uprostřed.
 * `narrow` = úzké místo, jde se v zástupu.
 */
export function columnSlot(i: number, n: number, narrow = false): Slot {
  if (narrow) return { lat: 0, back: i * ROW_GAP };
  return { lat: i === n - 1 && i % 2 === 0 ? 0 : i % 2 ? ABREAST / 2 : -ABREAST / 2, back: (i >> 1) * ROW_GAP };
}

/** Rychlost, kterou člen dorovnává své místo: krok stejný jako vedoucí, při zpoždění přidá, nikdy neskočí. */
export function followStep(gap: number, leaderSpeed: number, dt: number): number {
  const limit = (leaderSpeed * 1.5 + 0.35) * dt;
  return Math.max(-limit, Math.min(limit, gap));
}

/**
 * Zásobník semínek vzhledu. Kdo se do právě skládané skupiny nehodí, zůstane pro další, takže složení davu podle věku
 * a pohlaví zůstává přesně takové, jaké dává generátor postav; skupiny jen rozhodují, kdo jde s kým.
 */
export class SeedPool {
  private waiting: { seed: number; kind: BodyKind }[] = [];
  constructor(private draw: () => number, private kindOf: (seed: number) => BodyKind, private limit = 24) {}

  take(fits: (kind: BodyKind, seed: number) => boolean = () => true): { seed: number; kind: BodyKind } | null {
    const at = this.waiting.findIndex((p) => fits(p.kind, p.seed));
    if (at >= 0) return this.waiting.splice(at, 1)[0];
    while (this.waiting.length < this.limit) {
      const seed = this.draw(), person = { seed, kind: this.kindOf(seed) };
      if (fits(person.kind, seed)) return person;
      this.waiting.push(person);
    }
    return null;
  }

  /** kdo se do skupiny nevešel (zeď, úzká ulice), jde s některou další */
  giveBack(people: readonly { seed: number; kind: BodyKind }[]): void { this.waiting.push(...people); }

  /** kolik lidí už čeká na vhodnou skupinu */
  get backlog(): number { return this.waiting.length; }

  /** kdo na tuhle hodinu nepatří ven, z čekajících odejde */
  forget(gone: (kind: BodyKind) => boolean): void { this.waiting = this.waiting.filter((p) => !gone(p.kind)); }
}

/** Členové skupiny o velikosti `size`: vedoucí je vždy dospělý nebo senior, dítě nejde samo a na dospělého připadnou nejvýš dvě.
 * S `bodyOf` dostane vrstevník přednostně jiné tělo (pohlaví nebo účes), vedle sebe tak nejdou dva skoro stejní; třetina seniorů
 * se vybírá volně, ať chodí i dvě kamarádky. Složení celého davu to nemění, přeskočení počkají na další skupinu. */
export function gatherGroup(pool: SeedPool, size: number, limit: number, children: boolean, bodyOf?: (seed: number) => number): { seed: number; kind: BodyKind }[] {
  if (limit < 1) return [];
  if (!children) pool.forget((k) => k === 'child');
  const grown = (k: BodyKind) => k !== 'child';
  // dítě počká na skutečnou skupinu, jinak by z každého jednotlivce udělalo dvojici; jen když jich čeká moc, vyjde s dospělým hned
  const first = pool.take(limit >= 2 && children && (size >= 2 || pool.backlog > 12) ? undefined : grown);
  if (!first) return [];
  const members = [first];
  if (first.kind === 'child') {
    const adult = pool.take(grown);
    if (!adult) return [];
    members.unshift(adult);
  }
  const want = Math.min(limit, Math.max(size, members.length));
  while (members.length < want) {
    const adults = members.filter((p) => p.kind !== 'child').length, kids = members.length - adults;
    // vrstevníci spolu: k seniorovi nejdřív senior, k dospělému dospělý
    const lead = members[0], alike = (seed: number) => members.some((p) => bodyOf!(p.seed) === bodyOf!(seed));
    const varied = !kids && bodyOf && (lead.kind !== 'senior' || lead.seed % 3 !== 0) && new Set(members.map((p) => bodyOf(p.seed))).size < (lead.kind === 'senior' ? 2 : 4);
    const peer = kids ? null : (varied ? pool.take((k, seed) => k === lead.kind && !alike(seed)) : null) ?? pool.take((k) => k === lead.kind);
    const next = peer ?? pool.take((k) => (k === 'child' ? children && kids < adults * 2 : true));
    if (!next) break;
    members.push(next);
  }
  return members;
}

/** dvojice dospělých, které jdou ruku v ruce (odhad); dítě vede dospělý vždy, když jde vedle něj */
export const COUPLE_SHARE = 0.2;
/** Stojí dva tak blízko a natočení tak stejně, že se mohou držet za ruce? Kdo už se drží, pustí se až o kus dál. */
export function canHold(dx: number, dz: number, turn: number, holding: boolean): boolean {
  const d = Math.hypot(dx, dz);
  return d > 0.42 && d < (holding ? 1.05 : 0.85) && Math.cos(turn) > (holding ? 0.8 : 0.93);
}

/** pauza mezi zastávkami skupiny a délka hovoru na místě (s) */
export const STOP_SECONDS = [9, 20] as const;
export const STOP_CHANCE = { open: 0.022, sidewalk: 0.007 } as const;

/** Dítě si hraje nejdál `PLAY_RADIUS` od dospělého. */
export const PLAY_RADIUS = 3.6;
export function playTarget(x: number, z: number, u: number, v: number): { x: number; z: number } {
  const r = 1.1 + (PLAY_RADIUS - 1.1) * Math.sqrt(v), a = u * Math.PI * 2;
  return { x: x + Math.sin(a) * r, z: z + Math.cos(a) * r };
}

/** Vede úsečka A–B všude dál než `r` od úsečky vozovky nebo koleje? */
export function clearOfBand(ax: number, az: number, bx: number, bz: number,
  band: { ax: number; az: number; bx: number; bz: number }, r: number): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6));
  const ex = band.bx - band.ax, ez = band.bz - band.az, l2 = ex * ex + ez * ez || 1;
  for (let i = 0; i <= steps; i++) {
    const x = ax + ((bx - ax) * i) / steps, z = az + ((bz - az) * i) / steps;
    const t = Math.max(0, Math.min(1, ((x - band.ax) * ex + (z - band.az) * ez) / l2));
    if (Math.hypot(band.ax + ex * t - x, band.az + ez * t - z) < r) return false;
  }
  return true;
}
