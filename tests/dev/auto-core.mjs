// Prohlížečový kontrakt jádra #259: Vite modul musí být použitelný v běžícím klientovi, bez chyby konzole.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/auto-core.mjs [adresář pro snímky]
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, gameUrl, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/auto-core';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
try {
  await page.goto(gameUrl().href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await waitGameProgress(page, { timeout: 60_000 * T });
  await page.screenshot({ path: `${out}/auto-before.png` });

  const result = await page.evaluate(async () => {
    const { advanceAutoLife } = await import('/src/auto/autoLife.ts');
    const at = 1_800_000_000_000;
    const checkpoint = {
      atMs: at, energy: { level: 70, at, rest: 'awake' }, fitnessPoints: 0,
      moneyCents: 10_000, spentCents: 0, seed: 51, decision: 0, usedOpportunityIds: [], active: null,
    };
    const opportunities = [{ id: 'walk-test', kind: 'walk', effort: 'walk', availableFromMs: at,
      availableUntilMs: at + 2 * 3_600_000, durationMs: 3_600_000, priority: 1,
      costCents: 250, incomeCents: 700, distanceMeters: 1_200 }];
    const limits = { allowedKinds: ['walk'], maxTransactionCents: 1_000, maxSpendCents: 2_000, protectedBalanceCents: 1_000 };
    const advanced = advanceAutoLife(checkpoint, at + 2 * 3_600_000, opportunities, limits);
    return { atMs: advanced.checkpoint.atMs, energy: advanced.checkpoint.energy.level,
      money: advanced.checkpoint.moneyCents, spent: advanced.checkpoint.spentCents,
      events: advanced.events.map(event => [event.kind, event.deltaMoneyCents]),
      activities: advanced.blocks.map(block => block.kind), limited: advanced.limited };
  });
  assert.deepEqual(result, { atMs: 1_800_000_000_000 + 2 * 3_600_000, energy: 53.75,
    money: 10_450, spent: 250, events: [['started', -250], ['completed', 700]], activities: ['walk', 'wait'], limited: false });
  await page.screenshot({ path: `${out}/auto-after.png` });
  assert.deepEqual(errors, [], `Chyby prohlížeče: ${errors.join(' | ')}`);
  console.log('✓ auto-life jádro se načte přes Vite a zachová energii, peníze a události v Chromium');
  console.log('✓ bez chyb v konzoli');
} finally {
  await browser.close();
}
