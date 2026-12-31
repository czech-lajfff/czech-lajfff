// Snímky novoročního ohňostroje: Karlův most k Hradu, z výšky nad Vltavou, Staroměstské náměstí přes střechy a Čechův
// most, v čase 0:01 a ve finále. Ke každému vypíše volání kreslení s ohňostrojem a bez něj. Čas stojí, obraz je dán časem.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/fireworks-shots.mjs --out=test-results/fireworks [--quality=ultra] [--only=charles]
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { T, checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { checkQuality, startGame } from '../lib/start-game.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const mode = arg('quality') ?? 'medium';
const quality = mode === 'auto' ? 'medium' : mode;
const city = process.argv.includes('--city');
const out = arg('out') ?? 'test-results/fireworks';
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);

/** kamera: [lat, lon, výška nad zemí či hladinou] → cíl [lat, lon, výška nad hladinou] */
const VIEWS = {
  charles: { bridge: 'Karlův most', eye: [50.08655, 14.41125, 2.4], look: [50.0928, 14.4054, 120], fov: 62 },
  river: { eye: [50.0862, 14.4128, 110], look: [50.0930, 14.4058, 75], fov: 60 },
  square: { eye: [50.0871, 14.4215, 1.8], look: [50.0942, 14.4128, 150], fov: 65 },
  // z náměstí u Čechova mostu: mezi kamerou a hladinou je dlažba a nábřežní zeď, odlesk na nich nesmí svítit
  nabrezi: { eye: [50.0901, 14.41455, 12], look: [50.0924, 14.4108, 20], fov: 75 },
  cechuv: { bridge: 'Čechův most', eye: [50.09185, 14.41665, 2], look: [50.0945, 14.4141, 120], fov: 80 },
};
if (city) Object.assign(VIEWS, {
  panorama: { eye: [50.0872, 14.3879, 315], look: [50.0850, 14.4375, 150], fov: 68 },
  vysehrad: { eye: [50.06450, 14.41385, 2.4], look: [50.0805, 14.4050, 115], fov: 82 },
  ulice: { eye: [50.07920, 14.43465, 1.9], look: [50.0809, 14.4406, 125], fov: 80 },
});
const TIMES = city ? (process.argv.includes('--opening') ? { start: 3.1, finale: 577.85 } : { finale: 577.85 }) : { start: 1.1, finale: 576 };

/** pět snímků jednoho velkého výbuchu po 0,4 s: nejosamocenější koule z vln, pohled z výšky přiblížený na ni */
async function sequence(page) {
  const shot = await page.evaluate(() => {
    const g = window.game, shells = g.attractions.newYear.runner.shells;
    const alone = (s) => shells.filter((o) => o !== s && o.burst < s.burst + 2 && o.end > s.burst).length;
    const s = shells.filter((o) => o.type === 0 && o.radius > 85 && o.burst > 3 && o.burst < 540).sort((a, b) => alone(a) - alone(b) || b.radius - a.radius)[0];
    const water = g.terrain.waterLevelAt(s.at[0], -550), p = g.camera.position.clone();
    g.rig.update = () => {
      g.camera.position.copy(p);
      g.camera.lookAt(s.at[0], water + s.at[1] - 15, s.at[2]);
      g.camera.zoom = 3; g.camera.updateProjectionMatrix();
    };
    return { burst: s.burst, radius: Math.round(s.radius), others: alone(s) };
  });
  console.log('sekvence', JSON.stringify(shot));
  for (let i = 0; i < 5; i++) {
    await page.evaluate((t) => { window.game.time.seconds = t; }, shot.burst + 0.1 + i * 0.4);
    await page.evaluate(() => window.game.waitSim(0.6));
    await page.screenshot({ path: `${out}/burst-${i}-${mode}.png`, timeout: 120_000 * T });
  }
}

const browser = await launchBrowser();
const errors = [], results = [];
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await checkRenderer(page);
  await startGame(page, { timeout: 300_000 * T });
  await checkQuality(page, quality);
  if (mode === 'auto') await page.evaluate(() => {
    const g = window.game; g.settings.autoQuality = true; g.applySettings();
  });
  for (const [name, view] of Object.entries(VIEWS)) {
    if (arg('only') && !arg('only').split(',').includes(name)) continue;
    const [ex, ez] = toLocal(view.eye[0], view.eye[1]), [lx, lz] = toLocal(view.look[0], view.look[1]);
    await page.evaluate(({ ex, ez, lx, lz, view }) => {
      const g = window.game;
      g.time.setDate(2027, 1, 1); g.time.seconds = 1.1; g.time.paused = true;
      g.hud.notify = () => {};
      g.city.weather.force('clear', 999, true); g.city.weather.snowCover = 0; g.city.weather.wet = 0;
      g.player.avatar.root.visible = false; g.player.fallEmergencyProtected = true;
      document.querySelectorAll('#hud,#minimap,.hud,#stream-status').forEach((e) => { e.style.visibility = 'hidden'; });
      g.player.pos.set(ex, g.collision.groundAt(ex, ez, Infinity).y, ez);
      const water = g.terrain.waterLevelAt(lx, -550);
      // na mostě stojí kamera na mostovce: nejbližší bod osy, posunutý k severnímu zábradlí
      let deck;
      const bridge = view.bridge && g.attractions.deps.bridges.named.find((b) => b.name === view.bridge);
      if (bridge) {
        let best = Infinity;
        for (let i = 0; i + 1 < bridge.pts.length / 2; i++) for (let k = 0; k <= 20; k++) {
          const x = bridge.pts[i * 2] + (bridge.pts[i * 2 + 2] - bridge.pts[i * 2]) * k / 20, z = bridge.pts[i * 2 + 1] + (bridge.pts[i * 2 + 3] - bridge.pts[i * 2 + 1]) * k / 20;
          const d = Math.hypot(x - ex, z - ez);
          if (d < best) { best = d; deck = { x, z, y: bridge.heights[i] + (bridge.heights[i + 1] - bridge.heights[i]) * k / 20 }; }
        }
        const dx = lx - deck.x, dz = lz - deck.z, l = Math.hypot(dx, dz);
        ex = deck.x + dx / l * 3; ez = deck.z + dz / l * 3;
        g.player.pos.set(ex, deck.y, ez);
      }
      g.rig.update = () => {
        const base = deck ? deck.y : view.eye[2] > 50 ? water : g.collision.groundAt(ex, ez, Infinity).y;
        g.camera.position.set(ex, base + view.eye[2], ez);
        g.camera.lookAt(lx, water + view.look[2], lz);
        g.camera.fov = view.fov; g.camera.updateProjectionMatrix();
      };
    }, { ex, ez, lx, lz, view });
    await page.waitForFunction(() => { const g = window.game, p = g.camera.position; return !g.world.missingAround(p.x, p.z, 400).missing && g.world.lodPending === 0; }, null, { timeout: 120_000 * T }).catch(() => console.log(`${name}: okolí se nedonačetlo`));
    await page.evaluate((seconds) => window.game.waitSim(seconds), city ? 1 : 3);
    for (const [when, t] of Object.entries(TIMES)) {
      const measure = async (on) => {
        await page.evaluate(({ t, on, city }) => {
          const g = window.game; g.time.seconds = t;
          const show = g.attractions.newYear.show;
          if (city && show?.city) show.city.group.visible = on;
          else if (show) show.group.visible = on;
        }, { t, on, city });
        await page.evaluate(() => window.game.waitSim(0.6));
        return page.evaluate(() => ({ calls: window.game.renderer.info.render.calls, triangles: window.game.renderer.info.render.triangles, live: window.game.attractions.newYear.show?.live ?? 0, city: window.game.attractions.newYear.show?.city?.live ?? 0, quality: window.game.settings.quality }));
      };
      const off = await measure(false), on = await measure(true);
      await page.screenshot({ path: `${out}/${name}-${when}-${mode}.png`, timeout: 120_000 * T });
      results.push({ name, when, mode, quality: on.quality, city: on.city, calls: on.calls, without: off.calls, triangles: on.triangles, trianglesWithout: off.triangles, live: on.live });
      console.log(`${name} ${when} ${quality}: draw ${on.calls} (bez ohňostroje ${off.calls}), trojúhelníky ${on.triangles} (${off.triangles}), pum ${on.live}`);
    }
    if (!city && name === 'river') await sequence(page);
  }
} finally {
  writeFileSync(`${out}/result-${mode}.json`, JSON.stringify({ results, errors }, null, 1));
  await browser.close();
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
