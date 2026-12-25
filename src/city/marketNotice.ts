// Zavřený stánek vánočního trhu ukáže po přiblížení otevírací dobu. Hodiny bere jen z kalendáře (attractions/calendar.ts).
import { addDays, christmasMarketHours, hhmm, isOpenAt, type Day } from '../attractions/calendar';
import type { GameCtx } from '../core/ctx';
import { t } from '../i18n';
import type { MarketSite } from '../world/Landmarks';

/** od středu stánku; před pultem stojí hráč asi 1,5 m od něj (m) */
const REACH = 3;

/** nápis na zavřeném stánku, v otevírací době a mimo sezónu nic */
export function marketNotice(day: Day, hour: number): string | null {
  const today = christmasMarketHours(day), next = christmasMarketHours(addDays(day, 1));
  if (!today || isOpenAt(today, hour)) return null;
  const from = hhmm(today.open), to = hhmm(today.close);
  if (hour < today.open) return t('xmas.closedToday', { from, to });
  return next ? t('xmas.closedNext', { from, to, nextFrom: hhmm(next.open), nextTo: hhmm(next.close) }) : t('xmas.closedSeason', { from, to });
}

/** nápis u nejbližšího zavřeného pultu, jinde nic; je to jen text, žádná nabídka na klávesu ani tlačítko */
export function nearbyMarketNotice(ctx: Pick<GameCtx, 'outdoors' | 'player' | 'time'>, site: MarketSite | null): string | null {
  if (!site?.shown() || !ctx.outdoors || ctx.player.mode !== 'foot') return null;
  const { x, y, z } = ctx.player.pos;
  const near = (s: { x: number; y: number; z: number }) => Math.abs(s.y - y) < 3 && Math.hypot(s.x - x, s.z - z) < REACH;
  return site.stalls.some(near) || site.counters?.some(near) ? marketNotice(ctx.time.today, ctx.time.hours) : null;
}
