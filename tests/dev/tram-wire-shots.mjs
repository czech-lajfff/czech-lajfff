// Pevná kamera, jasno, 15. 6. 2026 13:00; do zastávky pokaždé tentýž vůz.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/tram-wire-shots.mjs [adresář]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
const out = process.argv[2] ?? 'test-results/tram-wires';
mkdirSync(out, { recursive: true });
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1100, height: 640 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.city.weather.wet = 0;
    g.city.weather.snowCover = 0;
    g.player.setVisible(false);
    document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
  });
  for (const [id, lat, lon, tLat, tLon, eye, aim] of [
    ['narodni', 50.08163, 14.41608, 50.08134, 14.41465, 1.7, 4.2],
    ['karlovo', 50.0766, 14.4194, 50.07643, 14.41932, 2.4, 4.3],
    ['jecna', 50.07562, 14.42249, 50.07564, 14.4242, 1.7, 4.0],
    ['prulet', 50.088, 14.416, 50.0765, 14.4194, 150, 0],
  ]) {
    if (process.argv[3] && process.argv[3] !== id) continue;
    const result = await page.evaluate(
      async ([id, c, t, eye, aim]) => {
        const g = window.game,
          [x, z] = c,
          [tx, tz] = t;
        g.player.spawn(x, z, 0);
        g.player.setVisible(false);
        g.rig.update = () => {
          g.camera.position.set(x, g.terrain.heightAt(x, z) + eye, z);
          g.camera.lookAt(tx, g.terrain.heightAt(tx, tz) + aim, tz);
        };
        const l = g.transitSys.lines.find((l) => l.route.short === '2' && l.variant.stops.some((s) => s.id === 'U237Z2P'));
        const car = g.transitSys.cars.find((c) => c.line === l);
        if (!car) throw Error('Chybí vůz linky 2');
        const s = l.stopS[l.variant.stops.findIndex((s) => s.id === 'U237Z2P')];
        car.s = s + car.partLen / 2;
        car.speed = 0;
        car.dwell = 999;
        await new Promise((ok, fail) => {
          const end = performance.now() + 120000;
          function poll() {
            if (!g.world.missingAround(x, z).missing && !g.world.lodPending && !g.terrain.uploading) ok();
            else if (performance.now() > end) fail(Error('Okolí nenačteno'));
            else setTimeout(poll, 150);
          }
          poll();
        });
        await g.waitSim(2);
        const oh = g.transitSys.overhead;
        if (!oh) return null;
        if (id === 'prulet' && oh.group.visible) throw Error('Vedení nezmizelo ve 150 m');
        if (id !== 'prulet' && (!oh.group.visible || !oh.wire.visible || !oh.poles.visible)) throw Error('Na trati chybí vedení');
        if (id === 'karlovo') {
          const p = car.mesh.position;
          let nearest = Infinity;
          for (const segs of oh.nearby.values())
            for (const { a, b } of segs) {
              const dx = b[0] - a[0],
                dz = b[2] - a[2],
                u = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
              nearest = Math.min(
                nearest,
                Math.hypot(p.x - a[0] - u * dx, p.y + 5.7 - a[1] - u * (b[1] - a[1]), p.z - a[2] - u * dz),
              );
            }
          if (nearest > 0.8) throw Error('Smýkadlo mimo drát: ' + nearest);
          return { odchylka: nearest };
        }
        return { vedeni: oh.group.visible };
      },
      [id, toLocal(lat, lon), toLocal(tLat, tLon), eye, aim],
    );
    await page.screenshot({ path: `${out}/${id}.jpg`, quality: 92 });
    console.log(id, result);
  }
  if (errors.length) throw Error(errors.join('\n'));
} finally {
  await b.close();
}
