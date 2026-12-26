import { t, type TKey } from '../i18n';
import { overlay } from './Menus';

/** Hra nemůže pokračovat (opakovaná chyba ve snímku, pád workeru světa, ztráta grafiky): vysvětlení a obnovení stránky.
 * `saved` null = simulace ještě nezačala nebo je relace dočasná. */
export function showCrash(kind: 'error' | 'gpu', saved: boolean | null, report: () => void): void {
  const el = overlay('crash');
  const text: TKey = kind === 'gpu' ? 'crash.gpu' : 'crash.error';
  el.innerHTML = `<div class="menu-panel"><h2>${t('crash.title')}</h2><p>${t(text)}</p>${saved === null ? '' : `<p>${t(saved ? 'crash.saved' : 'crash.notSaved')}</p>`}<div class="menu-buttons"><button id="crash-reload">${t('crash.reload')}</button><button class="secondary" id="crash-report">${t('report.button')}</button></div></div>`;
  // i nad úvodní obrazovkou
  el.style.zIndex = '100';
  el.classList.remove('hidden');
  el.querySelector<HTMLButtonElement>('#crash-reload')!.onclick = () => location.reload();
  el.querySelector<HTMLButtonElement>('#crash-report')!.onclick = report;
}
