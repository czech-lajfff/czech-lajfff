// Poslouchá od navigace přes reload až do konce scénáře.
export function collectDiagnostics(page, errors, { smokeBrowser } = {}) {
  const report = (message) => { errors.push(message); console.error(message); };
  page.on('pageerror', e => report('pageerror: ' + e.message));
  page.on('console', m => {
    if (smokeBrowser === 'webkit' && m.type() === 'error'
      && m.text() === 'Viewport argument key "interactive-widget" not recognized and ignored.') return;
    if (m.type() === 'error' || m.type() === 'warning') report(m.type() + ': ' + m.text());
  });
}
