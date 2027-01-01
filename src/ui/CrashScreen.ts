import { reloadPage } from '../core/reloadPage';
import { t, type TKey } from '../i18n';
import type { bugReport } from '../core/diagnostics';
import type { Quality } from '../settings/Settings';
import { overlay } from './Menus';

/** Text hlavního tlačítka: po ztrátě grafiky nabídne pokračování v nižší úrovni, u Ultra ve Vysoké. */
export function crashPrimaryText(lowerTo: Quality | null): string {
  if (lowerTo === 'high') return t('crash.high');
  if (lowerTo) return t('crash.continue', { to: t(`set.q.${lowerTo}`) });
  return t('crash.reload');
}

/** Hra nemůže pokračovat (opakovaná chyba ve snímku, pád workeru světa, ztráta grafiky): vysvětlení a obnovení stránky.
 * `saved` null = simulace ještě nezačala nebo je relace dočasná. `lowerTo` = úroveň příštího startu, jinak jen obnovení. */
export function showCrash(kind: 'error' | 'gpu', saved: boolean | null, report: () => void, data: ReturnType<typeof bugReport>, lowerTo: Quality | null = null) {
  // Nativní dialog v horní vrstvě by překryl ovládání obnovy.
  document.querySelectorAll('#loading dialog.title-info-dialog').forEach(dialog => dialog.remove());
  const el = overlay('crash');
  const text: TKey = kind === 'gpu' ? 'crash.gpu' : 'crash.error';
  const mayLower = !!lowerTo;
  el.innerHTML = `<div class="menu-panel" role="dialog" aria-modal="true" aria-labelledby="crash-title"><h2 id="crash-title">${t('crash.title')}</h2><p>${t(text)}${mayLower ? ' ' + t('crash.lower') : ''}</p>${saved === null ? '' : `<p>${t(saved ? 'crash.saved' : 'crash.notSaved')}</p>`}<div class="menu-buttons"><button id="crash-reload">${crashPrimaryText(lowerTo)}</button><button class="secondary" id="crash-report">${t('report.button')}</button></div>
    <a id="crash-github" target="_blank" rel="noopener">${t('crash.github')}</a>
    <p class="menu-hint" role="status"></p>
    ${data.release ? `<p class="menu-hint" id="crash-release">${t('report.release')}: ${data.release}</p>` : ''}</div>`;
  const link = el.querySelector<HTMLAnchorElement>('#crash-github')!;
  const updateLink = (next: ReturnType<typeof bugReport>) => {
    const hint = el.querySelector<HTMLElement>('[role="status"]')!;
    link.href = next.github.url;
    hint.textContent = t(next.github.filled ? 'crash.prefill' : 'crash.paste');
    link.onclick = next.github.filled ? null : async () => {
      try {
        await navigator.clipboard.writeText(next.text);
        hint.textContent = t('report.github.paste');
      } catch { hint.textContent = t('crash.copyFailed'); }
    };
  };
  updateLink(data);
  // i nad úvodní obrazovkou
  el.style.zIndex = '100';
  el.classList.remove('hidden');
  const reload = el.querySelector<HTMLButtonElement>('#crash-reload')!;
  reload.onclick = () => reloadPage();
  el.querySelector<HTMLButtonElement>('#crash-report')!.onclick = report;
  reload.focus();
  return updateLink;
}
