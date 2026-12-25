// Jedna dávka u skutečných střech Starého Města, v průletu žádné instance.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.evaluate(([x,z]) => window.game.player.spawn(x,z,0), toLocal(50.08715, 14.4212));
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return !g.world.missingAround(p.x,p.z).missing && !g.world.lodPending;
  }, null, { timeout: 120000 });
  const counts = await page.evaluate(() => {
    const g = window.game, b = g.buildings, p = g.player.pos.clone();
    const counts = [25, 600, 25].map(h => {
      p.y = g.terrain.heightAt(p.x,p.z) + h;
      b.updateLod(p);
      return b.group.getObjectByName('stresni-detaily').count;
    });
    const m = b.group.getObjectByName('stresni-detaily');
    return { counts, shadow: m.castShadow, instanced: m.isInstancedMesh };
  });
  assert.equal(counts.shadow, false);
  assert.equal(counts.instanced, true);
  assert.ok(counts.counts[0] > 0);
  assert.deepEqual(counts.counts, [counts.counts[0], 0, counts.counts[0]]);
  assert.deepEqual(errors, []);
  console.log('Počty instancí ve výšce 25 / 600 / 25 m:', counts.counts, '– bez stínu a chyb v konzoli.');
} finally { await browser.close(); }
