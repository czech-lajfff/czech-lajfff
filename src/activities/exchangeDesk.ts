import type { GameCtx } from '../core/ctx';
import { fmtDate, fmtNum, t } from '../i18n';
import { EXCHANGE_EUR, exchangeQuote, type ExchangeDirection } from './purchaseLogic';
import { cnbReference } from './purchaseRecords';

export function walletBalance(economy: GameCtx['economy']): string {
  return t('exchange.balance', { czk: fmtNum(economy.money, 2, 2), eur: fmtNum(economy.euroCents / 100, 2, 2) });
}

export function exchangeDesk(ctx: GameCtx, available: () => boolean): void {
  const { economy, hud, audio, player } = ctx;
  const offer = economy.exchangeOffer;
  const wallet = t('exchange.wallet', { balance: walletBalance(economy) });
  const title = t('item.exchange');
  if (!offer) {
    hud.dialog(title, `${wallet}<p>${t('exchange.referenceOnly', {
      date: fmtDate(new Date(cnbReference.date + 'T12:00:00Z'), { dateStyle: 'medium', timeZone: 'Europe/Prague' }),
      rate: fmtNum(cnbReference.rate, 3, 3),
    })}</p>`, []);
    return;
  }
  const doExchange = (direction: ExchangeDirection) => () => {
    if (ctx.outdoors || player.mode !== 'foot' || !available()) return;
    if (economy.exchangeOffer?.rates !== offer.rates) { exchangeDesk(ctx, available); return; }
    if (economy.exchange(direction)) {
      audio.coin();
      hud.notify(t('exchange.done'), 'good');
    } else hud.notify(t(direction === 'buy' ? 'exchange.noCzk' : 'exchange.noEur'), 'bad');
    exchangeDesk(ctx, available);
  };
  const date = ctx.time.date; // kalendářní datum v herních hodinách, ne hodiny prohlížeče
  const kind = offer.kind === 'game' ? t('exchange.gameRate') : t('exchange.documentedRate', { date: fmtDate(date, { dateStyle: 'medium' }) });
  hud.dialog(title, `${wallet}<p>${kind}</p>`, (['buy', 'sell'] as const).map(direction => ({
    label: t(direction === 'buy' ? 'exchange.buy' : 'exchange.sell', {
      eur: EXCHANGE_EUR, czk: fmtNum(exchangeQuote(direction, offer.rates), 2, 2),
    }),
    action: doExchange(direction),
  })));
}
