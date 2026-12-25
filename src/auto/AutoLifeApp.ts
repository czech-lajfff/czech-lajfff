import type { PhoneApp } from '../ui/Phone';
import { fmtMoney, t } from '../i18n';
import { DAILY_BUDGETS, DEFAULT_PREFS, NATURES, RESERVE_CENTS, type AutoPrefs } from './autoDay';
import { autoDiaryPhoneHtml } from './autoDiary';
import { readPrefs, type AutoSaveState } from './autoSave';

export class AutoLifeApp implements PhoneApp {
  readonly id = 'auto-life';
  readonly icon = '🌙';
  readonly first = true;
  get label() { return t('auto.app'); }

  constructor(private getState: () => AutoSaveState | undefined,
    private hasHome: () => boolean,
    private setEnabled: (enabled: boolean) => boolean,
    private setPrefs: (prefs: AutoPrefs) => void,
    private watch: () => void,
    private watching: () => boolean) {}

  open(): [string, string] { return this.page(); }
  refresh(): [string, string] { return this.page(); }

  act(action: string, value?: string): [string, string] | void {
    const prefs = this.getState()?.prefs ?? DEFAULT_PREFS;
    const change = (next: unknown) => { const read = readPrefs(next); if (read) this.setPrefs(read); };
    if (action === 'auto-toggle') this.setEnabled(this.getState()?.enabled !== true);
    else if (action === 'auto-nature') change({ ...prefs, nature: value });
    else if (action === 'auto-budget') change({ ...prefs, dailyCents: Number(value) });
    else if (action === 'auto-renew') change({ ...prefs, renew: value === 'yes' });
    else if (action === 'auto-watch') { this.watch(); return; }
    else return;
    return this.page();
  }

  private page(): [string, string] {
    const state = this.getState(), enabled = state?.enabled === true, prefs = state?.prefs ?? DEFAULT_PREFS;
    const choice = (action: string, label: string, options: [value: string, text: string, on: boolean][], note = '') => `<div class="auto-choice" role="group" aria-label="${label}">
      <h4>${label}</h4>${options.map(([value, text, on]) => `<button data-a="${action}" data-v="${value}" aria-pressed="${on}">${text}</button>`).join('')}${note ? `<p>${note}</p>` : ''}</div>`;
    return [t('auto.title'), `<section class="auto-card auto-setting">
      <div class="auto-status" data-enabled="${enabled}"><span aria-hidden="true">${enabled ? '●' : '○'}</span><strong>${t(enabled ? 'auto.enabled' : 'auto.disabled')}</strong></div>
      <p>${t('auto.intro')}</p>
      <p>${t('auto.limits', { reserve: fmtMoney(RESERVE_CENTS / 100) })}</p>
      ${this.hasHome() ? '' : `<p>${t('auto.homeless')}</p>`}
      <button data-a="auto-toggle" aria-pressed="${enabled}">${t(enabled ? 'auto.disable' : 'auto.enable')}</button>
      <button data-a="auto-watch">${t(this.watching() ? 'auto.watch.take' : 'auto.watch.start')}</button>
      ${choice('auto-nature', t('auto.nature'), NATURES.map((n) => [n, t(`auto.nature.${n}`), n === prefs.nature]))}
      ${choice('auto-budget', t('auto.budget'), DAILY_BUDGETS.map((c) => [String(c), fmtMoney(c / 100), c === prefs.dailyCents]))}
      ${choice('auto-renew', t('auto.renew'), [['no', t('auto.no'), !prefs.renew], ['yes', t('auto.yes'), prefs.renew]], t('auto.renewNote'))}
    </section>
    <h3 class="auto-subtitle">${t('auto.diary.title')}</h3>
    <div class="auto-diary">${autoDiaryPhoneHtml(state?.diary ?? [])}</div>`];
  }
}
