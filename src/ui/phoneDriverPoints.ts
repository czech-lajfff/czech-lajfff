import { nextDriverPointDeduction, type DriverPointsAccount } from '../roads/driverPoints';
import { fmtDate, t } from '../i18n';
import type { PhoneApp } from './Phone';

const date = (seconds: number): string => fmtDate(new Date(seconds * 1000), { day: 'numeric', month: 'long', year: 'numeric' });

/** Přehled v telefonu; aplikace se ukazuje jen v Real life mode při dopravních pokutách. */
export function phoneDriverPoints(account: DriverPointsAccount, enabled: () => boolean, now: () => number): PhoneApp {
  const page = (): [string, string] => {
    const instant = now();
    const state = account.update(instant).state;
    const banned = state.banUntil !== null && instant < state.banUntil;
    const total = t('driverPoints.total', { points: state.points });
    const segments = Array.from({ length: 12 }, (_, i) => `<span class="${i < state.points ? 'filled' : ''}" aria-hidden="true"></span>`).join('');
    const nextDeduction = banned ? null : nextDriverPointDeduction(state, instant);
    const status = banned
      ? `<p class="driver-points-status warning">${t('driverPoints.active', { date: date(state.banUntil!) })}</p>`
      : state.points === 0
        ? `<p class="driver-points-status">${t('driverPoints.clear')}</p>`
        : '';
    const nextHtml = nextDeduction
      ? `<p>${t('driverPoints.next', { count: nextDeduction.points, points: nextDeduction.points, date: date(nextDeduction.at) })}</p>`
      : banned ? `<p>${t('driverPoints.banInfo')}</p>` : '';

    return [t('driverPoints.title'), `<div class="driver-points">
      <strong class="driver-points-count">${total}</strong>
      <div class="driver-points-meter" role="meter" aria-label="${t('driverPoints.meter')}" aria-valuemin="0" aria-valuemax="12" aria-valuenow="${state.points}" aria-valuetext="${total}">${segments}</div>
      ${status}${nextHtml}
      <details class="driver-points-details"><summary>${t('driverPoints.lawTitle')}</summary>
        <p>${t('driverPoints.pointRules')}</p><p>${t('driverPoints.decayRule')}</p><p>${t('driverPoints.banRule')}</p>
      </details>
    </div>`];
  };

  return {
    id: 'driver-points', icon: '🚦',
    get label() { return t('driverPoints.app'); },
    visible: enabled,
    open: page,
    refresh: page,
  };
}
