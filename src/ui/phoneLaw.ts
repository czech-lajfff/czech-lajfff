import { formatKc } from '../core/util';
import { fmtDate, t } from '../i18n';
import type { PoliceCustody } from '../law/PoliceCustody';
import type { PhoneApp } from './Phone';

const day = (at: number): string => fmtDate(new Date(at), { day: 'numeric', month: 'long', year: 'numeric' });

/** Výpis vyřízených věcí, běžící podmínky a uložených prací. */
export function phoneLaw(custody: PoliceCustody): PhoneApp {
  return {
    id: 'law', icon: '📄', get label() { return t('law.record.title'); },
    open() {
      const { entries = [], probationUntil, communityServiceDue, recordUntil } = custody.currentState;
      const rows = entries.slice().reverse().map(e =>
        `<div class="row"><span>${t(`law.offence.${e.offence}`)}<br><small>${day(e.at)}</small></span><span>${t(`law.outcome.${e.outcome}`)}${e.amount ? `<br><small>${formatKc(e.amount)}</small>` : ''}</span></div>`).join('');
      const notes = [
        custody.record.clean ? t('law.record.clean') : recordUntil !== null ? t('law.record.until', { date: day(recordUntil) }) : '',
        probationUntil !== undefined ? t('law.record.probation', { date: day(probationUntil) }) : '',
        communityServiceDue ? t('law.record.service') : '',
      ].filter(Boolean).map(text => `<p>${text}</p>`).join('');
      return [this.label, notes + rows];
    },
  };
}
