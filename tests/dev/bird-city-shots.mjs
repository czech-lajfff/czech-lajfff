// Ptačí perspektiva (#1806): snímky z kamery nad Prahou ve dne a v noci a sedící sokol zblízka z boku.
// Výstup do prvního argumentu; úroveň grafiky BIRD_QUALITY (medium).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/bird-city', quality = process.env.BIRD_QUALITY ?? 'medium';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('chyba stránky:', e.message));
  const url = gameUrl();
  url.searchParams.set('mode', 'bird-view');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started && window.game.bird, null, { timeout: 420_000 * T });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await page.locator('#dialog .opts button', { hasText: 'Sokol' }).click({ timeout: 60_000 * T });
  const shot = async name => { await page.screenshot({ path: join(out, `${name}-${quality}.png`), timeout: 120_000 * T }); console.log(name, quality); };
  for (const [when, seconds] of [['den', 13 * 3600], ['noc', 23 * 3600]]) {
    await ev(s => { const g = window.game; g.city.weather.force('clear'); g.time.seconds = s; }, seconds);
    for (const id of ['peregrine', 'swift', 'kestrel']) {
      await ev(species => { const g = window.game, m = g.bird; m.species = species; m.zoom = 0.45; m.spawn(m.focus.clone().set(g.player.pos.x, g.player.pos.y + 90, g.player.pos.z)); }, id);
      await ev(() => window.game.waitSim(2));
      await shot(`${id}-${when}`);
    }
    // střemhlavý let zezadu z herní kamery
    await ev(() => { const g = window.game, m = g.bird, p = g.player.pos; m.species = 'peregrine'; m.zoom = 1; m.spawn(m.focus.clone().set(p.x, p.y + 300, p.z)); m.bird.vel = { x: 0, y: 0, z: 25 }; });
    await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
    await ev(() => window.game.waitSim(2.5));
    console.log('střemhlav', await ev(() => (window.game.bird.bird.airspeed * 3.6).toFixed(0)), 'km/h');
    await shot(`sokol-strmhlav-${when}`);
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
    // sedící sokol: tělo se pro snímek otočí bokem ke kameře
    await ev(() => {
      const g = window.game, m = g.bird, p = g.player.pos;
      m.species = 'peregrine'; m.zoom = 0.35; m.spawn(m.focus.clone().set(p.x, p.y + 2.5, p.z + 4)); m.bird.vel = { x: 0, y: 0, z: 5 };
    });
    await page.keyboard.press('KeyE');
    await ev(() => window.game.waitSim(2));
    await ev(() => { const m = window.game.bird, update = m.update; m.update = function (...a) { update.apply(this, a); this.model.group.rotation.y += Math.PI / 2; }; m.restore = () => { m.update = update; }; });
    await ev(() => window.game.waitSim(1));
    console.log('sedí:', await ev(() => window.game.bird.perched));
    await shot(`sokol-sedi-${when}`);
    await ev(() => window.game.bird.restore());
  }
} finally {
  await browser.close();
}
