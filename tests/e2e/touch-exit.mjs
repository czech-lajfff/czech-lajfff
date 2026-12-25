// Samostatná regrese #581: po jediném výstupu zůstane hráč pěšky i po
// přepnutí rozložení dotykových tlačítek. Spuštění a [outDir] jako u touch.mjs.
import assert from 'node:assert/strict';
import { runTouch } from './touch.mjs';

await runTouch(async page => {
  const end = await page.evaluate(() => window.game.simTime + 0.5);
  await page.waitForFunction(end => window.game.simTime >= end, end, { timeout: 10_000 });
  assert.ok(await page.evaluate(() => {
    const g = window.game;
    return g.player.mode === 'foot' && !g.vehicles.current && document.querySelector('#touch').dataset.ctx === 'foot'
      && !document.querySelector('[data-touch="camera"]').classList.contains('hidden')
      && document.querySelector('[data-touch="gas"]').classList.contains('hidden');
  }), 'Po výstupu chybí pěší ovládání s foťákem místo plynu.');
  console.log('✓ po výstupu zůstává pěší ovládání s foťákem místo plynu');
});
