// Připravenost úrovně Ultra na skutečné hře: řetězec efektů a doplňky, které se stahují až po zapnutí (docs/ULTRA.md).

/** chybějící části Ultra; prázdné pole = obraz je kompletní */
export const missingUltra = (page) => page.evaluate(() => {
  const g = window.game, missing = [];
  if (!g.view.ultra) missing.push('efekty');
  if (!g.scene.getObjectByName('ultra-cars')) missing.push('auta');
  if (!g.player.avatar.ultra) missing.push('postavy');
  if (g.landmarks.market && !g.landmarks.market.ultra) missing.push('vánoční trh');
  return missing;
});

/**
 * Počká na doplňky Ultra. `step` posouvá hru, když nejede vlastní smyčkou (záznam po snímcích).
 * Bez řetězce efektů skončí chybou, chybějící doplněk jen vrátí v seznamu.
 */
export async function waitForUltra(page, { step, timeoutMs = 120000 } = {}) {
  const end = Date.now() + timeoutMs;
  let missing = await missingUltra(page);
  while (missing.length && Date.now() < end) {
    await step?.();
    await page.waitForTimeout(100);
    missing = await missingUltra(page);
  }
  if (missing.includes('efekty')) throw new Error(`Ultra se nezapnula do ${timeoutMs / 1000} s (chybí ${missing.join(', ')})`);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  return missing;
}
