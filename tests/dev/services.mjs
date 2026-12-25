// Vrstva se načte jen na požádání z window.game; chybějící snímek nezastaví hru.
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
const b = await launchBrowser();
try {
  const p = await b.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(process.env.GAME_URL);
  await p.waitForFunction(() => window.game?.loadServices, null, {timeout: 180000});
  const data = await p.evaluate(() => window.game.loadServices());
  assert.equal(data.version, 1);
  assert.deepEqual([...new Set(data.sites.map(s => s.kind))].sort(), ['ambulance','fire','hospital','police']);
  await p.route('**/data/services.json', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  assert.equal(await p.evaluate(() => window.game.loadServices()), null);
  assert.deepEqual(errors, []);
} finally { await b.close(); }
