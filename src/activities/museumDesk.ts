import type { GameCtx } from '../core/ctx';
import { formatKc } from '../core/util';
import { t } from '../i18n';
import { galleryAdmission, MUSEUM_PRICE, MUSEUM_TICKET_SECONDS, museumAdmission, museumFreeDay, museumHours, validMuseumPass, type MuseumPass } from './purchaseLogic';

export class MuseumDesk {
  pass: MuseumPass | null = null;

  constructor(private readonly ctx: GameCtx) {}

  open(near: () => boolean, enter: (afterEnter?: () => void) => void): void {
    const { ctx } = this;
    const hours = museumHours(ctx.time.today);
    const freeDay = () => museumFreeDay(ctx.gameMode, ctx.time.today);
    const allowed = () => ctx.canTravel && near();
    if (!allowed()) return;
    const owns = () => validMuseumPass(this.pass, ctx.time.abs);
    const admission = () => museumAdmission(ctx.gameMode, ctx.time.today, ctx.time.hours, owns());
    const current = admission();
    const price = formatKc(MUSEUM_PRICE);
    const opts = [];
    // Prodej odpovídá e-vstupence; při zavření lze nakoupit, ale nelze projít kontrolou.
    if (!freeDay() && !owns()) opts.push({ label: t('museum.buy', { price }), action: () => {
      if (!allowed() || owns()) return;
      if (freeDay()) { this.open(near, enter); return; }
      if (!ctx.economy.spend(MUSEUM_PRICE, t('museum.ticket'))) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
      const from = ctx.time.abs;
      this.pass = { from, until: from + MUSEUM_TICKET_SECONDS };
      ctx.audio.coin();
      this.open(near, enter);
    } });
    if (current === 'pass' || current === 'free') opts.push({ label: t('museum.enter'), action: () => {
      if (!allowed()) return;
      if (admission() !== current) { this.open(near, enter); return; }
      // Vstupenka se spotřebuje až uvnitř.
      enter(current === 'pass' ? () => { this.pass = null; } : undefined);
    } });
    ctx.hud.dialog(t('museum.nm'), `<p>${t(current !== 'closed' ? 'museum.open' : hours ? 'museum.closed' : 'museum.holiday')}</p>
      <p>${t(freeDay() ? 'museum.freeDay' : 'museum.offer', { price })}</p>${owns() ? `<p>${t('museum.owned')}</p>` : ''}`, opts);
  }
}

/** Jednorázová vstupenka z místní pokladny se použije hned u dveří. */
export function galleryDesk(ctx: GameCtx, near: () => boolean, enter: (afterEnter?: () => void) => void): void {
  if (!ctx.canTravel || !near()) return;
  const admission = () => {
    const a = galleryAdmission(ctx.time.today);
    return a && ctx.time.hours >= a.open && ctx.time.hours < a.close ? a : null;
  };
  const a = admission();
  const price = formatKc(a?.price ?? 0);
  ctx.hud.dialog(t('museum.gallery'), t(a ? (a.price ? 'museum.galleryOffer' : 'museum.galleryFree') : 'museum.galleryClosed', { price }),
    a ? [{ label: t(a.price ? 'museum.buyEnter' : 'museum.enter', { price }), action: () => {
      if (!ctx.canTravel || !near()) return;
      const current = admission();
      if (!current || current.price !== a.price) { galleryDesk(ctx, near, enter); return; }
      if (current.price && !ctx.economy.canSpend(current.price)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
      // Vstupné až uvnitř: po nezdařené přípravě galerie hráč neplatí.
      enter(current.price ? () => {
        ctx.economy.spend(current.price, t('museum.galleryTicket'), true);
        ctx.audio.coin();
      } : undefined);
    } }] : []);
}
