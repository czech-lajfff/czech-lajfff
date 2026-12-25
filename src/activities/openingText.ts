import { fmtDate, t } from '../i18n';
import { DAY_SECONDS } from './openingHours';
import type { ShopStatus } from './groceryHours';

/** Hodnota je pražské datum a čas jako civilní údaj, proto ji formátování už neposouvá. */
const clock = (when: number): string => fmtDate(new Date(when * 1000), { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });

/** „otevřeno do 21:00“, „zavřeno, otevírá zítra v 8:00“, u odhadu „obvykle“, bez údaje o svátku „ve svátek může být zavřeno“; stejně u dveří i na mapě. `now` jako `closesAt`. */
export function openingText({ status, estimated, holidayGuess }: ShopStatus, now: number): string {
  if (status.open) {
    const { closesAt } = status;
    if (closesAt === null || closesAt - now > DAY_SECONDS) return t('hours.nonstop');
    if (holidayGuess) return t('hours.holidayMaybe');
    const time = closesAt % DAY_SECONDS ? clock(closesAt) : '24:00';
    return t(estimated ? 'hours.usuallyUntil' : 'hours.until', { time });
  }
  const { nextOpen } = status;
  if (nextOpen === null) return t('hours.closed');
  const time = clock(nextOpen), days = Math.floor(nextOpen / DAY_SECONDS) - Math.floor(now / DAY_SECONDS);
  const when = days === 0 ? t('attr.when.today', { time }) : days === 1 ? t('attr.when.tomorrow', { time })
    : t('attr.when.day', { day: fmtDate(new Date(nextOpen * 1000), { day: 'numeric', month: 'short', timeZone: 'UTC' }), time });
  return t(holidayGuess ? 'hours.holidayOpens' : estimated ? 'hours.usuallyOpens' : 'hours.opens', { when });
}
