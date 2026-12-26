import { t, type TKey } from '../i18n';

export function showMobileRecovery(start: HTMLElement, lower: () => void, keep: () => void): void {
  const box = document.createElement('section');
  box.id = 'mobile-recovery';
  box.setAttribute('aria-labelledby', 'recovery-question');
  const label = (tag: 'button' | 'p', key: TKey) => {
    const el = document.createElement(tag);
    el.dataset.i18n = key;
    el.textContent = t(key);
    box.append(el);
    return el;
  };
  const question = label('p', 'ui.recovery.question');
  question.id = 'recovery-question';
  question.setAttribute('role', 'status');
  for (const [key, choose] of [['ui.recovery.lower', lower], ['ui.recovery.keep', keep]] as const) {
    const button = label('button', key);
    button.setAttribute('aria-describedby', 'recovery-question recovery-hint');
    button.onclick = () => { box.remove(); choose(); start.focus(); };
  }
  label('p', 'ui.recovery.hint').id = 'recovery-hint';
  (document.getElementById('new-btn') ?? start).after(box);
}
