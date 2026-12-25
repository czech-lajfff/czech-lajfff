// Prodejní stánky na skutečných trzích: otevírací doba, druh zboží a místo prodavače. Čistá logika bez three.js.
export type MarketId = 'havelska' | 'jirak';
export type StallGoods = 'produce' | 'flowers' | 'toys';
export interface StallInfo { market: MarketId; goods: StallGoods }
/** stánek na svém místě; `h` = natočení, pult míří na místní +z */
export interface StallPlace extends StallInfo { x: number; y: number; z: number; h: number }

type Span = readonly [open: number, close: number];
/** hodiny podle dne v týdnu (neděle = 0), `null` = zavřeno; `months` = první a poslední měsíc sezóny */
const MARKETS: Record<MarketId, { days: readonly (Span | null)[]; months: Span; goods: readonly StallGoods[] }> = {
  // denně, https://prague.eu/cs/objevujte/havelske-trziste/ (ovoce, zelenina a suvenýry; květiny jsou doplněk)
  havelska: { days: [[8, 18.5], [7, 19], [7, 19], [7, 19], [7, 19], [7, 19], [7, 19]], months: [1, 12], goods: ['produce', 'toys', 'produce', 'flowers', 'toys'] },
  // únor–prosinec, st–pá a so, https://prague.eu/cs/objevujte/trhy-na-jiraku/ (zelenina a řemeslné výrobky)
  jirak: { days: [null, null, null, [8, 18], [8, 18], [8, 18], [8, 14]], months: [2, 12], goods: ['produce', 'flowers', 'toys'] },
};

export function marketOpen(market: MarketId, day: { m: number; wd: number }, hours: number): boolean {
  const { days, months } = MARKETS[market], span = days[day.wd];
  return !!span && day.m >= months[0] && day.m <= months[1] && hours >= span[0] && hours < span[1];
}

/** zboží `i`-tého stánku trhu: stejný stánek prodává vždy totéž */
export function stallInfo(market: MarketId, i: number): StallInfo {
  const { goods } = MARKETS[market];
  return { market, goods: goods[i % goods.length] };
}

/** horní plocha pultu nad zemí a jeho okraj u prodavače (m, model v propModels.ts) */
export const COUNTER_TOP = 0.945, COUNTER_BACK = -0.14;
/** prodavač stojí za volnou částí pultu (m od středu stánku) */
export const SELLER = { x: 0.2, z: -0.35 };

export function sellerSpot(s: Pick<StallPlace, 'x' | 'z' | 'h'>): { x: number; z: number } {
  const sn = Math.sin(s.h), cs = Math.cos(s.h);
  return { x: s.x + cs * SELLER.x + sn * SELLER.z, z: s.z - sn * SELLER.x + cs * SELLER.z };
}
