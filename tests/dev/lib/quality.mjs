import assert from 'node:assert/strict';
import { waitForUltra } from './ultra-ready.mjs';

/** Skutečná úroveň, se kterou simulace běží; při neshodě skript skončí chybou. */
export async function assertQuality(page, quality) {
  const got = await page.evaluate(() => ({ quality: window.game.settings.quality, shadows: window.game.renderer.shadowMap.enabled }));
  assert.deepEqual(got, { quality, shadows: quality !== 'low' }, `Simulace neběží v úrovni ${quality}: ${JSON.stringify(got)}`);
  console.log('Úroveň', quality, 'ověřena.');
}

/**
 * Přepne grafiku v nastavení a ověří ji. Přepíná se vždy: výchozí úroveň automatického prohlížeče závisí na GPU
 * a na softwarovém vykreslovači (Mesa, SwiftShader) je to nízká, ne střední.
 */
export async function setQuality(page, quality) {
  await page.evaluate(() => window.game.openSettings());
  await page.locator(`[data-quality="${quality}"]`).click();
  if (quality === 'ultra') console.log('Chybí v Ultra:', await waitForUltra(page));
  await page.keyboard.press('Escape');
  await page.evaluate(() => { if (window.game.paused) window.game.setPaused(false); });
  await assertQuality(page, quality);
}
