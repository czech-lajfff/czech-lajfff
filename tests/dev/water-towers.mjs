// Stejné kamery na main (--baseline) a na větvi. První pohled je z Petřína ještě před návštěvou jižních věží.
// Na větvi navíc ověří přechod od zástupce k přesnému modelu a zachování pěších tras mimo půdorysy.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const night = process.argv.includes('--night');
const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/water-towers';
mkdirSync(out, { recursive: true });

const towers = {
  sitkovWater: [-542.60, 1143.07],
  oldTownWater: [-559.80, 229.70],
  petrzilkaWater: [-859.50, 1265.95],
};
// x, z, výška očí (null = pochozí povrch, 'boat' = nad místní hladinou), výška cíle
const views = [
  ['01-petrin', null, -1700, 560, 175, 39],
  ['02-sitkov-nabrezi', 'sitkovWater', -507, 1197, null, 29],
  ['03-sitkov-reka', 'sitkovWater', -550, 1198, 'boat', 25],
  ['04-staromestska-most', 'oldTownWater', -648, 125, null, 27],
  ['05-staromestska-reka', 'oldTownWater', -632, 267, 'boat', 28],
  ['06-petrzilka-most', 'petrzilkaWater', -821, 1341, null, 19],
  ['07-petrzilka-reka', 'petrzilkaWater', -811, 1232, 'boat', 21],
];

// Střednice pěších cest z dlaždic (way 138244926, 30619189, 128732506).
const routes = {
  sitkovWater: ['Novoměstská náplavka', [[-518.9, 1190.7], [-510.4, 1143.5]]],
  oldTownWater: ['Novotného lávka', [[-568.6, 236.6], [-531.4, 238.8]]],
  petrzilkaWater: ['Janáčkovo nábřeží', [[-904.7, 1236.2], [-897.3, 1253.1]]],
};

const url = gameUrl();
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 60_000 * T });
  await page.evaluate(night => {
    const g = window.game;
    g.hud.notify = () => {};
    g.time.setDate(2026, 6, 15);
    g.time.seconds = (night ? 23 : 14) * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  }, night);

  if (!baseline) {
    const proxies = await page.evaluate(keys => keys.map(k => {
      const e = window.game.landmarks.farProxies.get(k);
      return e ? !e.hidden : null;
    }), Object.keys(towers));
    assert(proxies.every(v => v !== null), 'Všechny vodárenské věže mají vzdáleného zástupce.');
    assert(proxies[0] && proxies[2], 'Jižní věže se před načtením vykreslují přes farProxy.');
  }

  for (const [name, key, x, z, eye, targetY] of (night ? views.filter(v => v[4] === 'boat') : views)) {
    const [tx, tz] = key ? towers[key] : [-648, 770];
    await page.evaluate(({ x, z, eye, tx, tz, targetY }) => {
      const g = window.game;
      g.player.spawn(x, z, Math.atan2(tx - x, tz - z));
      g.rig.update = () => {
        const y = eye === 'boat' ? g.terrain.waterLevelAt(x, z) + 2.2
          : eye ?? g.collision.groundAt(x, z).y + 1.65;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(tx, targetY, tz);
      };
      g.player.avatar.root.visible = false;
    }, { x, z, eye, tx, tz, targetY });
    await page.waitForFunction(([x, z]) => {
      const g = window.game, p = g.camera.position, w = g.world;
      return p.x === x && p.z === z && w.stats.farMs > 0 && w.isAreaLoaded(x, z, 450)
        && w.lodPending === 0 && w.pendingApply === 0 && !g.terrain.uploading;
    }, [x, z], { timeout: 60_000 * T });
    if (eye === 'boat') {
      assert(await page.evaluate(([x, z]) => window.game.terrain.water.pool(x, z) > 0, [x, z]), `${name}: kamera je nad řekou`);
    }
    if (key && !baseline) {
      await page.waitForFunction(([key, x, z]) => {
        const l = window.game.landmarks;
        const exact = l.batches.withLod.find(e => Math.hypot(e.matrix.elements[12] - x, e.matrix.elements[14] - z) < 0.01);
        return l.farProxies.get(key)?.hidden && Number.isFinite(l.towerOrigin(key)) && exact?.level === 0 && !exact.hidden;
      }, [key, tx, tz], { timeout: 30_000 * T });
      const placement = await page.evaluate(key => {
        const g = window.game, l = g.landmarks, p = l.farProxies.get(key).matrix.elements;
        return { proxy: p[13], exact: l.towerOrigin(key), water: g.terrain.waterLevelAt(p[12], p[14]) };
      }, key);
      assert(Math.abs(placement.exact - placement.proxy) < 0.01, `${key}: zástupce a přesný model mají stejnou výšku`);
      if (key === 'sitkovWater') assert(Math.abs(placement.exact - placement.water) < 0.01, 'Šítkovská: viditelný sokl začíná u hladiny');
      console.log(`${name}: přesný model v LOD0, pata ${placement.exact.toFixed(2)} m`);
    }
    if (key && eye === null) {
      // Měřit hned u věže, aby čekání na další záběr mezitím neuvolnilo dlaždice cesty.
      const [route, endpoints] = routes[key];
      const problem = await page.evaluate(([[ax, az], [bx, bz]]) => {
        const g = window.game;
        for (let i = 0; i <= 20; i++) {
          const x = ax + (bx - ax) * i / 20, z = az + (bz - az) * i / 20;
          if (!g.world.isAreaLoaded(x, z, 10)) return 'nenačtená dlaždice';
          const y = g.collision.groundAt(x, z).y;
          if (g.collision.resolve(x, z, 0.34, y).hit) return `překážka u (${x.toFixed(1)}, ${z.toFixed(1)})`;
        }
        return null;
      }, endpoints);
      assert.equal(problem, null, route);
    }
    if (night) {
      await page.waitForFunction(() => window.game.flood.uFloodNight.value > 0.9);
    } else if (key === 'oldTownWater' && name === '04-staromestska-most' && !baseline) {
      // Staroměstská mostecká věž už zaměstnává obě použité dávky. A/B v jednom snímku bez změny LOD a cullingu.
      const cost = await page.evaluate(([tx, tz]) => {
        const g = window.game, b = g.landmarks.batches;
        const entry = b.withLod.find(e => Math.hypot(e.matrix.elements[12] - tx, e.matrix.elements[14] - tz) < 0.01);
        const sample = () => {
          g.renderer.render(g.scene, g.camera);
          const { calls, triangles } = g.renderer.info.render;
          return { calls, triangles };
        };
        const shadows = g.renderer.shadowMap.enabled;
        g.renderer.shadowMap.enabled = false;
        try {
          const on = sample();
          b.setVisible(entry, false);
          const off = sample();
          return { calls: on.calls - off.calls, tris: on.triangles - off.triangles, fallback: g.multiDrawFallback.active };
        } finally {
          b.setVisible(entry, true);
          g.renderer.shadowMap.enabled = shadows;
        }
      }, [tx, tz]);
      console.log('Staroměstská v obsazené dávce (A/B):', cost);
      assert.equal(cost.calls, 0, 'V obsazené dávce žádný nový draw call.');
      assert(cost.tris > 0 && cost.tris <= 3000);
      if (url.searchParams.get('multidraw') === '0') assert(cost.fallback);
    }
    await waitForSim(page, 0.7, Math.max(30_000, (0.7) * 6000));
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 89 });
  }

  assert.deepEqual(errors, [], 'Bez chyb v konzoli.');
  console.log(night ? 'Noční pohledy bez chyb v konzoli.' : 'Pěší trasy volné, bez chyb v konzoli.');
} finally {
  await browser.close();
}
