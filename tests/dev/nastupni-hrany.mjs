// Nástupní hrany: stejné kamery pro main a větev (docs/visuals/nastupni-hrany.md).
// GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/nastupni-hrany.mjs [výstupní složka] [filtr čísel, např. 01,06]
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { pos } from './lib/fixed-views.mjs';

// Místo kamery a bod na vodorovném směru pohledu (WGS84).
const views = [
  ['01-vodickova', 50.07986, 14.42308, 50.07926, 14.42230],
  ['02-veletrzni', 50.10183, 14.43280, 50.10154, 14.43343],
  ['03-veletrzni-hrana', 50.10147, 14.43321, 50.10110, 14.43330],
  ['04-narodni-trida', 50.08124, 14.419715, 50.08167, 14.41950],
  ['05-lazarska', 50.079080, 14.420405, 50.079165, 14.421190],
];
const out = pos[0] ?? 'test-results/nastupni-hrany';
const only = pos[1]?.split(',');
const selected = views.filter(([name]) => !only || only.some(n => name.startsWith(n)));
if (!selected.length) throw new Error('Filtr nevybral žádné místo.');
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Skutečné kalendářní datum auditu; fixujeme jen vstup hodin v prohlížeči,
  // GameTime zůstane live. Simulace lidí a dopravy běží dál přes performance.now().
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('mode', 'real-life');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.city.weather.force('clear', 24);
    g.city.weather.snowCover = 0;
    g.city.weather.wet = 0;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.player.avatar.root.visible = false;
  });
  for (const [name, lat, lon, targetLat, targetLon] of selected) {
    console.log('Kamera:', name);
    const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(targetLat, targetLon);
    await page.evaluate(([x, z, tx, tz]) => {
      const g = window.game;
      g.player.spawn(x, z, Math.atan2(tx - x, tz - z));
      g.rig.update = () => {
        const y = g.collision.groundAt(x, z).y + 1.65;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(tx, y - 0.055 * Math.hypot(tx - x, tz - z), tz);
      };
    }, [x, z, tx, tz]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    const stats = await page.evaluate(async () => {
      const g = window.game, w = g.city.weather;
      await g.waitSim(2);
      if (!g.time.live || g.time.format() !== '12:00' || g.time.today.y !== 2026 || g.time.today.m !== 12 || g.time.today.d !== 11 ||
          w.kind !== 'clear' || w.snowCover > 0.001 || w.wet > 0.001) throw new Error('Jiný čas, počasí nebo stav povrchů.');
      const { calls, triangles } = g.renderer.info.render;
      return { calls, triangles };
    });
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 87 });
    console.log(name, stats.calls, stats.triangles);
  }
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Bez chyb v konzoli.');
} finally {
  await browser.close();
}
