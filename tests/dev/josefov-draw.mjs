// A/B příspěvek hřbitova v témže snímku. --before měří původní revizi PR #507.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser(), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await page.waitForFunction(() => window.game.landmarks.towerOrigin('staronovaSynagogue') !== undefined
    && window.game.landmarks.group.getObjectByName('josefov:nahrobky'), null, { timeout: 60000 });

  const counts = await page.evaluate(async () => {
    const g = window.game, r = g.renderer, l = g.landmarks;
    const { CEMETERY_CENTER: [hx, hz] } = await import('/src/world/josefovCemeteryLayout.ts');
    const wall = l.batches.withLod.find((e) => Math.hypot(e.center.x - hx, e.center.z - hz) < 25 && e.radius > 90);
    if (!wall) throw new Error('Dávka nemá ohradu hřbitova');
    const stones = l.group.getObjectByName('josefov:nahrobky');
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    const auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    const measure = (x, z, height, yaw, pitch) => {
      const y = g.collision.groundAt(x, z).y + height;
      g.camera.position.set(x, y, z);
      g.camera.lookAt(x + Math.sin(yaw) * 10, y - Math.tan(pitch) * 10, z + Math.cos(yaw) * 10);
      l.updateLod(g.camera.position, 1);
      const wallVisible = !wall.hidden, stonesVisible = stones.visible;
      const render = () => {
        r.render(g.scene, g.camera);
        const { calls, triangles } = r.info.render;
        return { calls, triangles };
      };
      // Na opravené revizi je skrytá celá ohrada i skupina, netřeba kreslit dvakrát.
      if (!wallVisible && !stonesVisible) return { calls: 0, tris: 0, culled: true };
      const full = render();
      l.batches.setVisible(wall, false);
      stones.visible = false;
      const base = render();
      l.batches.setVisible(wall, wallVisible);
      stones.visible = stonesVisible;
      return { calls: full.calls - base.calls, tris: full.triangles - base.triangles, culled: false };
    };
    const street = (x, z, tx, tz) => measure(x, z, 1.65, Math.atan2(tx - x, tz - z), 0);
    const out = {
      siroka: street(-276, -167.1, -270.5, -183.5),
      zidovska: street(-294.7, -292.4, -307.5, -305.5),
      klausova: street(-297.5, -276.3, -313, -280),
      pesina: street(-279.2, -200.9, -255.3, -219.5),
      namesti: Array.from({ length: 36 }, (_, i) => measure(0, 0, 2, i * Math.PI / 18, 0.2)),
      nadHrbitovem: measure(hx, hz, 150, 0, Math.PI / 2),
    };
    r.shadowMap.autoUpdate = auto;
    return out;
  });
  const { namesti, ...spots } = counts;
  const square = { calls: Math.max(...namesti.map((s) => s.calls)), tris: Math.max(...namesti.map((s) => s.tris)), culled: namesti.every((s) => s.culled) };
  console.table({ ...spots, namesti: square });
  if (!process.argv.includes('--before')) {
    for (const k of ['siroka', 'zidovska', 'klausova', 'pesina']) assert.ok(spots[k].tris > 0 && spots[k].tris <= 30_000, k);
    assert.ok(square.culled && square.tris === 0, 'Staroměstské náměstí');
    assert.ok(spots.nadHrbitovem.culled && spots.nadHrbitovem.tris === 0, 'nad hřbitovem');
  }
  assert.deepEqual(errors, []);
  console.log('✓ Hlavní průchod bez chyb v konzoli');
} finally {
  await browser.close();
}
