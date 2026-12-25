import { describe, expect, it, vi } from 'vitest';
import { exchangeDesk, walletBalance } from '../../src/activities/exchangeDesk';
import type { GameCtx } from '../../src/core/ctx';
import { fmtDate, fmtNum, t } from '../../src/i18n';

interface DialogOption { label: string; action: () => void }

function deskSetup(offer: unknown, exchangeResult = true) {
  const dialog = vi.fn(), notify = vi.fn(), coin = vi.fn();
  const exchange = vi.fn((_direction: 'buy' | 'sell') => exchangeResult);
  const economy = { money: 1234.5, euroCents: 250, exchangeOffer: offer, exchange };
  const player = { mode: 'foot' as string };
  const raw = {
    economy, hud: { dialog, notify }, audio: { coin }, player,
    outdoors: false,
    time: { date: new Date(Date.UTC(2026, 11, 10, 12)) },
  };
  const available = vi.fn(() => true);
  const ctx = raw as unknown as GameCtx;
  const open = () => exchangeDesk(ctx, available);
  const options = (call = -1): DialogOption[] =>
    (call < 0 ? dialog.mock.calls[dialog.mock.calls.length - 1] : dialog.mock.calls[call])![2];
  return { raw, economy, player, dialog, notify, coin, exchange, available, ctx, open, options };
}

const gameOffer = (buyEuro = 25001, sellEuro = 24999) => ({ kind: 'game' as const, rates: { buyEuro, sellEuro } });

describe('směnárenská přepážka', () => {
  it('walletBalance převádí eurocenty na eura a formátuje obě částky', () => {
    const { economy } = deskSetup(gameOffer());
    const text = walletBalance(economy as unknown as GameCtx['economy']);
    expect(text).toContain(fmtNum(1234.5, 2, 2));
    expect(text).toContain(fmtNum(2.5, 2, 2));
    const cent = walletBalance({ ...economy, money: 0, euroCents: 1 } as unknown as GameCtx['economy']);
    expect(cent).toContain(fmtNum(0, 2, 2));
    expect(cent).toContain(fmtNum(0.01, 2, 2));
  });

  it('bez nabídky ukáže jen referenční kurz ČNB a žádnou směnu nenabídne', () => {
    const s = deskSetup(null);
    s.open();
    expect(s.dialog).toHaveBeenCalledTimes(1);
    expect(s.options()).toEqual([]);
    const body = s.dialog.mock.calls[0][1] as string;
    expect(body).toContain(fmtNum(24.245, 3, 3));
    expect(body).toContain(fmtNum(1234.5, 2, 2));
    expect(s.exchange).not.toHaveBeenCalled();
    expect(s.notify).not.toHaveBeenCalled();
  });

  it('s herní nabídkou nacení nákup nahoru a prodej dolů z kurzu nabídky', () => {
    const s = deskSetup(gameOffer());
    s.open();
    const opts = s.options();
    expect(opts).toHaveLength(2);
    // 10 EUR: buy ceil(10*25001/10)/100 = 250,01 Kč, sell floor(10*24999/10)/100 = 249,99 Kč
    expect(opts[0].label).toContain(fmtNum(250.01, 2, 2));
    expect(opts[1].label).toContain(fmtNum(249.99, 2, 2));
    const body = s.dialog.mock.calls[0][1] as string;
    expect(body).toContain(t('exchange.gameRate'));
    expect(body).toContain(fmtNum(2.5, 2, 2));

    const documented = deskSetup({ kind: 'documented' as const, rates: { date: 20261210, buyEuro: 24500, sellEuro: 24245, source: 'test' } });
    documented.open();
    const documentedBody = documented.dialog.mock.calls[0][1] as string;
    expect(documentedBody).toContain(t('exchange.documentedRate', {
      date: fmtDate(documented.raw.time.date, { dateStyle: 'medium' }),
    }));
  });

  it('úspěšný nákup eur směnu provede, zazvoní mincí, pochválí a přepážku znovu otevře', () => {
    const s = deskSetup(gameOffer(), true);
    s.open();
    s.options()[0].action();
    expect(s.exchange).toHaveBeenCalledTimes(1);
    expect(s.exchange).toHaveBeenCalledWith('buy');
    expect(s.coin).toHaveBeenCalledTimes(1);
    expect(s.notify).toHaveBeenCalledWith(t('exchange.done'), 'good');
    expect(s.dialog).toHaveBeenCalledTimes(2);
  });

  it('nákup bez dostatku korun nahlásí noCzk, mincí nezazvoní a znovu otevře přepážku', () => {
    const s = deskSetup(gameOffer(), false);
    s.open();
    s.options()[0].action();
    expect(s.exchange).toHaveBeenCalledWith('buy');
    expect(s.coin).not.toHaveBeenCalled();
    expect(s.notify).toHaveBeenCalledWith(t('exchange.noCzk'), 'bad');
    expect(s.dialog).toHaveBeenCalledTimes(2);
  });

  it('prodej bez dostatku eur nahlásí noEur, mincí nezazvoní a znovu otevře přepážku', () => {
    const s = deskSetup(gameOffer(), false);
    s.open();
    s.options()[1].action();
    expect(s.exchange).toHaveBeenCalledWith('sell');
    expect(s.coin).not.toHaveBeenCalled();
    expect(s.notify).toHaveBeenCalledWith(t('exchange.noEur'), 'bad');
    expect(s.dialog).toHaveBeenCalledTimes(2);
  });

  it('venku se směna už neprovede: žádný pohyb peněz, upozornění ani nové otevření', () => {
    const s = deskSetup(gameOffer());
    s.open();
    s.raw.outdoors = true;
    s.options()[0].action();
    expect(s.exchange).not.toHaveBeenCalled();
    expect(s.coin).not.toHaveBeenCalled();
    expect(s.notify).not.toHaveBeenCalled();
    expect(s.dialog).toHaveBeenCalledTimes(1);
  });

  it('ve vozidle se směna neprovede, i když přepážka zůstává otevřená', () => {
    const s = deskSetup(gameOffer());
    s.open();
    s.player.mode = 'vehicle';
    s.options()[1].action();
    expect(s.exchange).not.toHaveBeenCalled();
    expect(s.notify).not.toHaveBeenCalled();
    expect(s.dialog).toHaveBeenCalledTimes(1);
  });

  it('když hráč od přepážky odejde, potvrzení směnu zamítne', () => {
    const s = deskSetup(gameOffer());
    s.open();
    s.available.mockReturnValue(false);
    s.options()[0].action();
    expect(s.exchange).not.toHaveBeenCalled();
    expect(s.coin).not.toHaveBeenCalled();
    expect(s.dialog).toHaveBeenCalledTimes(1);
  });

  it('změněný kurz nabídky směnu zastaví a znovu otevře přepážku s novými cenami', () => {
    const s = deskSetup(gameOffer());
    s.open();
    s.economy.exchangeOffer = gameOffer(26000, 25000);
    s.options()[0].action();
    expect(s.exchange).not.toHaveBeenCalled();
    expect(s.coin).not.toHaveBeenCalled();
    expect(s.notify).not.toHaveBeenCalled();
    expect(s.dialog).toHaveBeenCalledTimes(2);
    const reopened = s.options();
    expect(reopened[0].label).toContain(fmtNum(260, 2, 2));
    expect(reopened[1].label).toContain(fmtNum(250, 2, 2));
  });
});
