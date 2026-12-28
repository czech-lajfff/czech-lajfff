import { describe, expect, it, vi } from 'vitest';
import { galleryDesk, MuseumDesk } from '../../src/activities/museumDesk';
import { formatKc } from '../../src/core/util';
import type { GameCtx } from '../../src/core/ctx';
import { t } from '../../src/i18n';
import { MUSEUM_PRICE, MUSEUM_TICKET_SECONDS } from '../../src/activities/purchaseLogic';

interface DialogOption { label: string; action: () => void }

function setup(overrides: { today?: { y: number; m: number; d: number; wd: number }; hours?: number; abs?: number; mode?: string; spendResult?: boolean } = {}) {
  const dialog = vi.fn(), notify = vi.fn(), coin = vi.fn();
  const spend = vi.fn((_amount: number, _label: string) => overrides.spendResult ?? true);
  const raw = {
    gameMode: overrides.mode ?? 'real-life',
    canTravel: true,
    time: {
      today: overrides.today ?? { y: 2026, m: 12, d: 10, wd: 4 },
      hours: overrides.hours ?? 12,
      abs: overrides.abs ?? 100000,
    },
    economy: { spend, canSpend: () => overrides.spendResult ?? true },
    hud: { dialog, notify },
    audio: { coin },
  };
  const ctx = raw as unknown as GameCtx;
  const near = vi.fn(() => true);
  const enter = vi.fn((afterEnter?: () => void) => afterEnter?.());
  const options = (): DialogOption[] => dialog.mock.calls[dialog.mock.calls.length - 1][2];
  const body = (): string => dialog.mock.calls[dialog.mock.calls.length - 1][1];
  return { raw, ctx, dialog, notify, coin, spend, near, enter, options, body };
}

const validPass = (abs: number) => ({ from: abs - 10, until: abs - 10 + MUSEUM_TICKET_SECONDS });

describe('MuseumDesk', () => {
  it('otevření odmítne, když hráč nemůže cestovat, nebo když není u dveří', () => {
    const far = setup();
    far.raw.canTravel = false;
    new MuseumDesk(far.ctx).open(far.near, far.enter);
    expect(far.dialog).not.toHaveBeenCalled();

    const away = setup();
    away.near.mockReturnValue(false);
    new MuseumDesk(away.ctx).open(away.near, away.enter);
    expect(away.dialog).not.toHaveBeenCalled();
  });

  it('ve všední den v otevírací době nabídne nákup a po zaplacení vydá vstupenku a znovu otevře se vstupem', () => {
    const s = setup();
    const desk = new MuseumDesk(s.ctx);
    desk.open(s.near, s.enter);
    expect(s.options()).toHaveLength(1);
    expect(s.options()[0].label).toBe(t('museum.buy', { price: formatKc(MUSEUM_PRICE) }));
    expect(s.body()).toContain(t('museum.open'));
    expect(s.body()).toContain(t('museum.offer', { price: formatKc(MUSEUM_PRICE) }));

    s.options()[0].action();
    expect(s.spend).toHaveBeenCalledWith(MUSEUM_PRICE, t('museum.ticket'));
    expect(s.coin).toHaveBeenCalledTimes(1);
    expect(desk.pass).toEqual({ from: s.raw.time.abs, until: s.raw.time.abs + MUSEUM_TICKET_SECONDS });
    expect(s.dialog).toHaveBeenCalledTimes(2);
    expect(s.options()).toHaveLength(1);
    expect(s.options()[0].label).toBe(t('museum.enter'));
    expect(s.body()).toContain(t('museum.owned'));
  });

  it('když platba vstupenky selže, žádnou vstupenku nevydá a přepážku znovu neotevře', () => {
    const s = setup({ spendResult: false });
    const desk = new MuseumDesk(s.ctx);
    desk.open(s.near, s.enter);
    s.options()[0].action();
    expect(s.spend).toHaveBeenCalledTimes(1);
    expect(s.notify).toHaveBeenCalledWith(t('places.noMoney'), 'bad');
    expect(s.coin).not.toHaveBeenCalled();
    expect(desk.pass).toBeNull();
    expect(s.dialog).toHaveBeenCalledTimes(1);
    expect(s.enter).not.toHaveBeenCalled();
  });

  it('nákup znovu ověří přítomnost i volný den: odejítí platbu zastaví, volný den přepážku přepíše na vstup zdarma', () => {
    const left = setup();
    const leftDesk = new MuseumDesk(left.ctx);
    leftDesk.open(left.near, left.enter);
    left.near.mockReturnValue(false);
    left.options()[0].action();
    expect(left.spend).not.toHaveBeenCalled();
    expect(leftDesk.pass).toBeNull();
    expect(left.dialog).toHaveBeenCalledTimes(1);

    const free = setup();
    const freeDesk = new MuseumDesk(free.ctx);
    freeDesk.open(free.near, free.enter);
    free.raw.time.today = { y: 2026, m: 12, d: 6, wd: 0 };
    free.options()[0].action();
    expect(free.spend).not.toHaveBeenCalled();
    expect(freeDesk.pass).toBeNull();
    expect(free.dialog).toHaveBeenCalledTimes(2);
    expect(free.options()[0].label).toBe(t('museum.enter'));
    expect(free.body()).toContain(t('museum.freeDay'));
  });

  it('platná vstupenka pustí dovnitř a při vstupu se spotřebuje, takže podruhé už nepustí', () => {
    const s = setup();
    const desk = new MuseumDesk(s.ctx);
    desk.pass = validPass(s.raw.time.abs);
    desk.open(s.near, s.enter);
    // S platnou vstupenkou se už nová nekupuje.
    expect(s.options()).toHaveLength(1);
    expect(s.options()[0].label).toBe(t('museum.enter'));
    expect(s.body()).toContain(t('museum.owned'));
    s.options()[0].action();
    expect(s.enter).toHaveBeenCalledTimes(1);
    expect(desk.pass).toBeNull();
    expect(s.spend).not.toHaveBeenCalled();
  });

  it('vstupenka, která mezitím vypršela, vstupem neprojde a přepážka se otevře znovu', () => {
    const s = setup();
    const desk = new MuseumDesk(s.ctx);
    desk.pass = validPass(s.raw.time.abs);
    desk.open(s.near, s.enter);
    desk.pass.until = s.raw.time.abs;
    s.options()[0].action();
    expect(s.enter).not.toHaveBeenCalled();
    expect(s.dialog).toHaveBeenCalledTimes(2);
    // Po vypršení už vstupenka neplatí, takže nová nabídka je nákup.
    expect(s.options()[0].label).toBe(t('museum.buy', { price: formatKc(MUSEUM_PRICE) }));
  });

  it('volný den platí jen v dokumentovaném režimu; ve sportovním režimu se dál platí', () => {
    const freeDay = { y: 2026, m: 12, d: 6, wd: 0 };
    const documented = setup({ today: freeDay, mode: 'real-life' });
    new MuseumDesk(documented.ctx).open(documented.near, documented.enter);
    expect(documented.options()).toHaveLength(1);
    expect(documented.options()[0].label).toBe(t('museum.enter'));
    expect(documented.body()).toContain(t('museum.freeDay'));
    documented.options()[0].action();
    expect(documented.enter).toHaveBeenCalledTimes(1);
    expect(documented.spend).not.toHaveBeenCalled();

    const sports = setup({ today: freeDay, mode: 'sports' });
    new MuseumDesk(sports.ctx).open(sports.near, sports.enter);
    expect(sports.options()[0].label).toBe(t('museum.buy', { price: formatKc(MUSEUM_PRICE) }));
    expect(sports.body()).toContain(t('museum.offer', { price: formatKc(MUSEUM_PRICE) }));
    expect(sports.body()).not.toContain(t('museum.freeDay'));
  });

  it('před otevřením a po zavření lze vstupenku koupit, ale projít kontrolou ještě ne; o svátku to řekne dialog', () => {
    for (const hours of [9, 18]) {
      const s = setup({ hours });
      const desk = new MuseumDesk(s.ctx);
      desk.open(s.near, s.enter);
      expect(s.body()).toContain(t('museum.closed'));
      expect(s.options()).toHaveLength(1);
      expect(s.options()[0].label).toBe(t('museum.buy', { price: formatKc(MUSEUM_PRICE) }));
      s.options()[0].action();
      expect(desk.pass).not.toBeNull();
      expect(s.dialog).toHaveBeenCalledTimes(2);
      // Koupená vstupenka pořád neprojde zavřenou kontrolou: znovu otevřená přepážka už nic nenabízí.
      expect(s.options()).toEqual([]);
    }

    const atOpen = setup({ hours: 10 });
    new MuseumDesk(atOpen.ctx).open(atOpen.near, atOpen.enter);
    expect(atOpen.body()).toContain(t('museum.open'));
    expect(atOpen.body()).not.toContain(t('museum.closed'));

    const holiday = setup({ today: { y: 2026, m: 12, d: 24, wd: 4 } });
    new MuseumDesk(holiday.ctx).open(holiday.near, holiday.enter);
    expect(holiday.body()).toContain(t('museum.holiday'));
    expect(holiday.options()).toHaveLength(1);
  });

  it('galerijní pokladna ve všední den prodá vstupenku a hned pustí dovnitř, v neděli prvního týdne zdarma', () => {
    const paid = setup();
    galleryDesk(paid.ctx, paid.near, paid.enter);
    expect(paid.body()).toContain(t('museum.galleryOffer', { price: formatKc(250) }));
    expect(paid.options()).toHaveLength(1);
    paid.options()[0].action();
    expect(paid.spend).toHaveBeenCalledTimes(1);
    expect(paid.spend.mock.calls[0][0]).toBe(250);
    expect(paid.coin).toHaveBeenCalledTimes(1);
    expect(paid.enter).toHaveBeenCalledTimes(1);

    const free = setup({ today: { y: 2026, m: 12, d: 6, wd: 0 } });
    galleryDesk(free.ctx, free.near, free.enter);
    expect(free.body()).toContain(t('museum.galleryFree', { price: formatKc(0) }));
    free.options()[0].action();
    expect(free.spend).not.toHaveBeenCalled();
    expect(free.coin).not.toHaveBeenCalled();
    expect(free.enter).toHaveBeenCalledTimes(1);
  });

  it('po nezdařeném vstupu galerie nic nestrhne a vstupenka do muzea zůstane', () => {
    const gallery = setup();
    gallery.enter.mockImplementation(() => {});
    galleryDesk(gallery.ctx, gallery.near, gallery.enter);
    gallery.options()[0].action();
    expect(gallery.enter).toHaveBeenCalledTimes(1);
    expect(gallery.spend).not.toHaveBeenCalled();
    expect(gallery.coin).not.toHaveBeenCalled();

    const museum = setup();
    museum.enter.mockImplementation(() => {});
    const desk = new MuseumDesk(museum.ctx);
    desk.pass = validPass(museum.raw.time.abs);
    desk.open(museum.near, museum.enter);
    museum.options()[0].action();
    expect(desk.pass).not.toBeNull();
  });

  it('galerie v pondělí a po zavírací době nenabídne vstup; neúspěšná platba a změna ceny vstup zastaví', () => {
    const monday = setup({ today: { y: 2026, m: 12, d: 7, wd: 1 } });
    galleryDesk(monday.ctx, monday.near, monday.enter);
    expect(monday.dialog).toHaveBeenCalledTimes(1);
    expect(monday.options()).toEqual([]);
    expect(monday.body()).toContain(t('museum.galleryClosed', { price: formatKc(0) }));

    const evening = setup({ hours: 18 });
    galleryDesk(evening.ctx, evening.near, evening.enter);
    expect(evening.options()).toEqual([]);
    expect(evening.body()).toContain(t('museum.galleryClosed', { price: formatKc(0) }));

    const denied = setup({ spendResult: false });
    galleryDesk(denied.ctx, denied.near, denied.enter);
    denied.options()[0].action();
    expect(denied.enter).not.toHaveBeenCalled();
    expect(denied.coin).not.toHaveBeenCalled();
    expect(denied.notify).toHaveBeenCalledWith(t('places.noMoney'), 'bad');

    const changed = setup();
    galleryDesk(changed.ctx, changed.near, changed.enter);
    changed.raw.time.today = { y: 2026, m: 12, d: 6, wd: 0 };
    changed.options()[0].action();
    expect(changed.spend).not.toHaveBeenCalled();
    expect(changed.enter).not.toHaveBeenCalled();
    expect(changed.dialog).toHaveBeenCalledTimes(2);
    expect(changed.body()).toContain(t('museum.galleryFree', { price: formatKc(0) }));

    const blocked = setup();
    blocked.raw.canTravel = false;
    galleryDesk(blocked.ctx, blocked.near, blocked.enter);
    expect(blocked.dialog).not.toHaveBeenCalled();
  });
});
