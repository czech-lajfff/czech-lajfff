import { startGame } from '../../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../../lib/browser.mjs';

/** Přelom října a listopadu v telefonu a první fotka místa. */
export async function checkParkVisit(id, winterClose) {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ locale: 'cs-CZ' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 180000 });
    const result = await page.evaluate(async ({ id, winterClose }) => {
      const g = window.game;
      const { LANDMARKS } = await import('/src/data/landmarks.ts');
      const { toLocal } = await import('/src/geo/proj.ts');
      const lm = LANDMARKS.find(l => l.id === id);
      const row = month => {
        g.time.setDate(2026, month, 15);
        g.time.seconds = winterClose * 3600;
        const doc = new DOMParser().parseFromString(g.phone.extraApps.find(a => a.id === 'attractions').open()[1], 'text/html');
        return [...doc.querySelectorAll('.row')].find(r => r.firstElementChild.textContent === lm.name)?.lastElementChild.textContent;
      };
      const summer = row(10), winter = row(11);
      const [x,z] = toLocal(lm.lat, lm.lon), y = g.collision.groundAt(x,z).y + 12;
      g.camera.position.set(x, y, z + 25); g.camera.lookAt(x,y,z);
      g.photo.shoot();
      return { summer, winter, taken: g.photo.taken.has(lm.id) };
    }, { id, winterClose });
    assert.match(result.summer, /otevřeno/i);
    assert.match(result.winter, /otevře.*6:00/i);
    assert.match(result.summer, /Zdarma/);
    assert.ok(result.taken);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
