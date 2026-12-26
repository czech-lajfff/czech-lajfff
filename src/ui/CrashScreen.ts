import { t, type TKey } from '../i18n';
import type { bugReport } from '../core/diagnostics';
import { overlay } from './Menus';

/** Hra nemůže pokračovat (opakovaná chyba ve snímku, pád workeru světa, ztráta grafiky): vysvětlení a obnovení stránky.
 * `saved` null = simulace ještě nezačala nebo je relace dočasná. */
export function showCrash(kind: 'error' | 'gpu', saved: boolean | null, report: () => void, data: ReturnType<typeof bugReport>, mayLower = false): void {
  const el = overlay('crash');
  const text: TKey = kind === 'gpu' ? 'crash.gpu' : 'crash.error';
  el.innerHTML = `<div class="menu-panel"><h2>${t('crash.title')}</h2><p>${t(text)}${mayLower ? ' ' + t('crash.lower') : ''}</p>${saved === null ? '' : `<p>${t(saved ? 'crash.saved' : 'crash.notSaved')}</p>`}<div class="menu-buttons"><button id="crash-reload">${t('crash.reload')}</button><button class="secondary" id="crash-report">${t('report.button')}</button></div>
    <a id="crash-github" target="_blank" rel="noopener">${t('crash.github')}</a>
    <p class="menu-hint" role="status">${t(data.github.filled ? 'crash.prefill' : 'crash.paste')}</p>
    ${data.release ? `<p class="menu-hint" id="crash-release">${t('report.release')}: ${data.release}</p>` : ''}</div>`;
  const link = el.querySelector<HTMLAnchorElement>('#crash-github')!;
  link.href = data.github.url;
  if (!data.github.filled) link.onclick = async () => {
    const hint = el.querySelector<HTMLElement>('[role="status"]')!;
    try {
      await navigator.clipboard.writeText(data.text);
      hint.textContent = t('report.github.paste');
    } catch { hint.textContent = t('crash.copyFailed'); }
  };
  // i nad úvodní obrazovkou
  el.style.zIndex = '100';
  el.classList.remove('hidden');
  el.querySelector<HTMLButtonElement>('#crash-reload')!.onclick = () => location.reload();
  el.querySelector<HTMLButtonElement>('#crash-report')!.onclick = report;
}
