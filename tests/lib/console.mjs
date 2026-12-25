// Poslouchá od navigace přes reload až do konce scénáře; bez výjimek pro konkrétní hlášení.
export function collectDiagnostics(page, errors) {
  const report = (message) => { errors.push(message); console.error(message); };
  page.on('pageerror', e => report('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') report(m.type() + ': ' + m.text());
  });
}
