// Náhled hlášení chyby (#1218) z pauzy a z obrazovky pádu. Souhlas je součástí tlačítka, takže hlášení je na dvě klepnutí.
import { t, type TKey } from '../i18n';
import { links } from '../core/links';
import { overlay } from './Menus';

export const REPORT_FILE = 'czech-lajfff-report.txt';

function download(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = REPORT_FILE;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

let close: (() => void) | null = null;

/** Zavře otevřený náhled; false = žádný otevřený není. Volá i pauza, když Esc přijde z ovladače nebo dotykového tlačítka. */
export function closeReport(): boolean {
  if (!close) return false;
  close();
  return true;
}

// Na okně, ne na panelu: po klepnutí na text je fokus na <body> a Esc by jinak pustil simulaci pod náhledem.
const onKey = (e: KeyboardEvent): void => {
  if (e.key !== 'Escape') return;
  e.stopPropagation();
  e.preventDefault();
  closeReport();
};

/** od téhle značky je v hlášení strojová část; na obrazovce je sbalená, v textu zůstává celá */
export const REPORT_FOLD = '<details>';

/** Ukáže přesně ten text, který se zkopíruje nebo stáhne. `onClose` vrátí obrazovku, ze které hráč přišel. */
export function showReport(text: string, onClose: () => void, github?: { url: string; filled: boolean }, title: TKey = 'report.title'): void {
  const el = overlay('report');
  // dokud formulář otevřou jen členové projektu, je hlavní tlačítko kopírování
  const form = github ? `<button data-act="github"${links.reportPrivate ? ' class="secondary"' : ''}>${t('report.github')}</button>` : '';
  const copy = `<button data-act="copy"${github && !links.reportPrivate ? ' class="secondary"' : ''}>${t('report.copy')}</button>`;
  el.innerHTML = `<div class="menu-panel report-panel" role="dialog" aria-modal="true" aria-labelledby="report-title">
    <h2 id="report-title">${t(title)}</h2>
    <p>${t('report.intro')}</p>
    <div id="report-text" tabindex="0" role="group" aria-label="${t('report.preview')}"><pre></pre><details><summary>${t('report.technical')}</summary><pre></pre></details></div>
    ${github ? `<p class="menu-hint">${t(links.reportPrivate ? 'report.github.private' : 'report.github.note')}</p>` : ''}
    <p class="menu-hint" role="status"></p>
    <div class="menu-buttons">
      ${links.reportPrivate ? copy + form : form + copy}
      <button class="secondary" data-act="download">${t('report.download')}</button>
      <button class="secondary" data-act="close">${t('report.close')}</button>
    </div>
  </div>`;
  const preview = el.querySelector<HTMLElement>('#report-text')!;
  const cut = text.indexOf(REPORT_FOLD), [plain, technical] = preview.querySelectorAll('pre'), fold = preview.querySelector('details')!;
  plain.textContent = cut < 0 ? text : text.slice(0, cut).trimEnd();
  if (cut >= 0) technical.textContent = text.slice(cut); else fold.remove();
  const say = (key: TKey) => { el.querySelector('[role="status"]')!.textContent = t(key); };
  const on = (act: string, run: () => void) => { el.querySelector<HTMLElement>(`[data-act="${act}"]`)!.onclick = run; };
  close = () => {
    close = null;
    window.removeEventListener('keydown', onKey, true);
    el.classList.add('hidden');
    onClose();
  };
  on('copy', async () => {
    try {
      await navigator.clipboard.writeText(text);
      say('report.copied');
    } catch {
      // bez oprávnění ke schránce aspoň označit, ať stačí Ctrl+C
      fold.open = true;
      getSelection()?.selectAllChildren(preview);
      say('report.copyFailed');
    }
  });
  on('download', () => { download(text); say('report.downloaded'); });
  if (github) on('github', () => {
    // dlouhý text se do adresy nevejde: jde do schránky; okno se musí otevřít hned, jinak ho prohlížeč zablokuje
    if (!github.filled) navigator.clipboard?.writeText(text).then(() => say('report.github.paste'), () => say('report.copyFailed'));
    window.open(github.url, '_blank', 'noopener');
  });
  on('close', closeReport);
  window.addEventListener('keydown', onKey, true);
  el.classList.remove('hidden');
  el.querySelector<HTMLElement>('[data-act="copy"]')!.focus();
}
