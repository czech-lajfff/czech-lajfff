// Hlášení samotného Firefoxu (od verze v Playwrightu 1.65), že přeřadil mikroúlohy; hra ho nevyvolává chybou a jinde se
// neobjeví. https://firefox-source-docs.mozilla.org/dom/promise/safe-promise-resolve.html
const firefoxMicrotasks = /^\[JavaScript Warning: "The execution of microtasks on this page was reordered to avoid unsafe execution\." \{file: "[^"\n]*" line: \d+\}\]$/;

// Poslouchá od navigace přes reload až do konce scénáře.
export function collectDiagnostics(page, errors, { smokeBrowser } = {}) {
  const report = (message) => { errors.push(message); console.error(message); };
  // Skutečný prohlížeč stránky, ne volba volajícího; když ho nelze zjistit, varování se hlásí.
  const engine = page.context?.().browser?.()?.browserType().name();
  page.on('pageerror', e => report('pageerror: ' + e.message));
  page.on('console', m => {
    if (smokeBrowser === 'webkit' && m.type() === 'error'
      && m.text() === 'Viewport argument key "interactive-widget" not recognized and ignored.') return;
    if (engine === 'firefox' && m.type() === 'warning' && firefoxMicrotasks.test(m.text())) return;
    if (m.type() === 'error' || m.type() === 'warning') report(m.type() + ': ' + m.text());
  });
}
