import { formatKc } from '../core/util';
import { t } from '../i18n';
import type { Attractions } from './Attractions';
import { hhmm, venueStatus } from './calendar';
import { CASEMATES_PRICE, casematesTour } from './casematesSchedule';
import { loadLate } from '../core/loadLate';

export function openCasemates(a: Attractions, x: number, z: number): void {
  const { ctx } = a, today = a.today;
  const near = () => ctx.canTravel && Math.hypot(x - ctx.player.pos.x, z - ctx.player.pos.z) < 2.4;
  const status = venueStatus('casemates', a.day, a.hour);
  const tour = casematesTour(a.day, a.hour);
  const note = tour.start == null ? t('cas.last') : t('cas.tour', { time: hhmm(tour.start) });
  ctx.hud.dialog(t('cas.name'), `<p>${status.text}</p><p>${note}</p>`, tour.boarding ? [{
    label: t('cas.join', { price: formatKc(CASEMATES_PRICE) }), action: async () => {
      if (!near()) return;
      try {
        await loadLate(() => import('./casemates'));
      } catch {
        ctx.hud.notify(t('ui.lateLoadFailed'), 'bad');
        return;
      }
      const now = casematesTour(a.day, a.hour);
      if (!near() || today !== a.today || !now.boarding || now.start !== tour.start) return;
      if (!ctx.economy.canSpend(CASEMATES_PRICE)) { ctx.hud.notify(t('attr.noMoney'), 'bad'); return; }
      // Vstupné až uvnitř: po nezdařené přípravě prostor hráč neplatí.
      a.deps.interiors.enter('casemates', t('cas.name'), x, z, 1, undefined, { afterEnter: () => {
        ctx.economy.spend(CASEMATES_PRICE, t('cas.name'), true);
        ctx.audio.coin();
      } });
    },
  }] : []);
}
