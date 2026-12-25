// Prodej na vánočním trhu: otevřený stánek nabídne to, co má na pultu. Účinky položek drží player/energy.ts a alcohol.ts.
import type { GameCtx } from '../core/ctx';
import { t, type TKey } from '../i18n';
import { formatKc } from '../core/util';
import { christmasMarketHours, isOpenAt } from '../attractions/calendar';
import type { MarketSite } from '../world/Landmarks';
import { hutVariant } from './ultra/marketLayout';

export interface SaleItem { key: TKey; price: number }
/**
 * Ceny organizátora na Staroměstském náměstí v sezóně 2026: Pražský deník 25. 11. 2026
 * (prazsky.denik.cz/zpravy-region/svarak-za-stovku-trdelnik-za-120-kolik-letos-stoji-dobroty-na-prazskych-trzich/).
 */
const WINE: SaleItem = { key: 'item.mulledWine', price: 100 }, CAKE: SaleItem = { key: 'item.trdelnik', price: 120 };
const SAUSAGE: SaleItem = { key: 'item.sausage', price: 180 }, TEA: SaleItem = { key: 'item.tea', price: 70 }, SOFT: SaleItem = { key: 'item.lemonade', price: 70 };
/** Odhad: punč ceník 2026 neuvádí. Na stejném trhu stál v prosinci 2025 stejně jako svařák 100 Kč (Novinky 20. 12. 2025), a cena svařáku zůstala. */
const PUNCH: SaleItem = { key: 'item.punch', price: 100 };
/** podle druhu zboží na pultu (pořadí `HUT_GOODS`): svařák, pečivo, ozdoby, uzeniny; limonáda je i v zimě v ceníku, ale až poslední */
const GOODS: readonly (readonly SaleItem[])[] = [[WINE, PUNCH, TEA], [CAKE], [], [SAUSAGE, TEA, SOFT]];
/** kruhové občerstvení úrovně Ultra */
const ROUND: readonly SaleItem[] = [WINE, PUNCH, TEA, SAUSAGE, SOFT];

/** zákazník stojí před pultem: vzdálenost od čela stánku a do stran (m) */
const FRONT = 2.4, SIDE = 1.6, ROUND_REACH = 3;

export type SaleCtx = Pick<GameCtx, 'outdoors' | 'player' | 'time' | 'economy' | 'hud' | 'audio' | 'canTravel' | 'offerInteraction'>;
interface Counter { items: readonly SaleItem[]; dist: number }

/** pult, u kterého hráč stojí a kde se prodává; ozdoby se koupit nedají, a tak nic nenabízejí */
export function saleCounter(site: Pick<MarketSite, 'stalls' | 'counters'>, p: { x: number; y: number; z: number }): Counter | null {
  let best: Counter | null = null;
  const offer = (items: readonly SaleItem[], dist: number) => { if (items.length && (!best || dist < best.dist)) best = { items, dist }; };
  // v nízké úrovni stojí jen začátek seznamu a některé boudy jsou otočené jinak, druh zboží podle pořadí platí i tam
  site.stalls.forEach((s, i) => {
    if (Math.abs(s.y - p.y) > 3) return;
    const dx = p.x - s.x, dz = p.z - s.z, sn = Math.sin(s.heading), cs = Math.cos(s.heading);
    const ahead = dx * sn + dz * cs, side = Math.abs(dx * cs - dz * sn);
    if (ahead > 1 && ahead < 1 + FRONT && side < SIDE) offer(GOODS[hutVariant(i)[0]], Math.hypot(ahead - 1, side));
  });
  for (const c of site.counters ?? []) {
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    if (Math.abs(c.y - p.y) < 3 && d < ROUND_REACH) offer(ROUND, d);
  }
  return best;
}

export interface SaleDeps { refuse(key: TKey): TKey | null; onBuy(key: TKey): void }

/** jednou za snímek: u otevřeného pultu nabídne nákup */
export function offerMarketSale(ctx: SaleCtx, site: MarketSite | null, deps: SaleDeps): void {
  const counter = () => (site?.shown() && ctx.outdoors && ctx.player.mode === 'foot' && ctx.canTravel
    && isOpenAt(christmasMarketHours(ctx.time.today), ctx.time.hours) ? saleCounter(site, ctx.player.pos) : null);
  const here = counter();
  if (!here) return;
  const buy = ({ key, price }: SaleItem) => () => {
    // mezi otevřením nabídky a volbou mohl hráč odejít nebo trh zavřít
    if (!counter()?.items.some((i) => i.key === key)) return;
    const refused = deps.refuse(key), label = t(key);
    if (refused) { ctx.hud.notify(t(refused), 'bad'); return; }
    if (!ctx.economy.spend(price, label)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
    ctx.audio.coin();
    ctx.hud.notify(t('interior.bought', { label, price: formatKc(price) }), 'good');
    deps.onBuy(key);
  };
  ctx.offerInteraction({
    key: 'KeyE', dist: here.dist, label: t('xmas.stall'),
    action: () => ctx.hud.dialog(t('xmas.stall'), `<p>${t(here.items.length > 1 ? 'xmas.offer' : 'market.offer.snacks')}</p>`,
      here.items.map((i) => ({ label: t('interior.item', { label: t(i.key), price: formatKc(i.price) }), action: buy(i) }))),
  });
}
