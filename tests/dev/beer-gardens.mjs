// Otevření a zavření obou pivních zahrádek ve stejné hře (bez znovunačtení stránky).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { fixClock } from '../lib/fixed-scene.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  const reportError = (error) => { errors.push(error); console.error(error); };
  page.on('pageerror', (e) => reportError(e.message));
  page.on('console', (m) => { if (m.type() === 'error') reportError(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30_000 * T });
  await page.evaluate(() => {
    const g = window.game;
    // force() přepíná srážky, ne náhodnou teplotu. Hranici počtu hostů ověřujeme za teplého večera.
    g.city.weather.climateTemp = () => 21;
    window.gardenCheck = (id) => {
      const sys = g.beerGardens, garden = sys.places.find((g) => g.id === id);
      const keys = new Set(garden.tables.flatMap((t) => t.seats.map((s) => s.key)));
      const seated = g.seated.list.filter((p) => keys.has(p.seed)).length;
      let drawn = 0;
      sys.collect(garden.stall.x, garden.stall.z, 0, () => drawn++);
      const collision = g.collision.tileSegs.get(`garden:beer:${id}`)?.length ?? 0;
      const terrace = [];
      if (id === 'riegrovy') {
        g.furniture.forEachNear(garden.stall.x, garden.stall.z, 80, (kind, x, z) => {
          if (kind === 'cafe_table' && sys.terraceOccupancy(x, z) !== undefined) terrace.push({ x, z });
        });
      }
      const duplicate = terrace.some(a => garden.tables.some(b => Math.hypot(a.x - b.x, a.z - b.z) < 2.4));
      return { seated, drawn, collision, duplicate, terrace: terrace.length, state: garden.state, probability: garden.p, tables: garden.tables.length };
    };
  });

  async function scene(month, weather) {
    await page.evaluate(({ month, weather }) => {
      const g = window.game;
      g.time.setDate(2026, month, 15);
      g.time.seconds = 19 * 3600;
      g.time.paused = true;
      g.city.weather.force(weather, 999, true);
    }, { month, weather });
  }
  async function wait(id, state, minSeats) {
    await page.waitForFunction(({ id, state, minSeats }) => {
      const r = window.gardenCheck(id);
      return r.state === state && (minSeats ? r.seated >= minSeats : r.seated === 0);
    }, { id, state, minSeats }, { timeout: 30_000 * T }).catch(async error => {
      console.error('Nedosažený stav', id, state, await page.evaluate(id => window.gardenCheck(id), id));
      throw error;
    });
    const data = await page.evaluate(id => window.gardenCheck(id), id);
    console.log(id, data);
    assert.equal(data.drawn, state === 'season' ? 0 : data.tables + 1);
    assert.equal(data.collision, data.drawn * 4);
    if (state === 'open') assert(data.probability > 0.75);
    if (id === 'riegrovy') {
      assert(!data.duplicate, 'nové stoly nesmějí překrývat původní terasu');
      if (state === 'season') assert.equal(data.terrace, 0);
      else assert(data.terrace > 0, 'původní terasa musí zůstat v sezóně');
    }
  }

  for (const id of ['letna', 'riegrovy']) {
    await scene(6, 'clear');
    await page.evaluate((id) => {
      const g = window.game;
      const { x, z, h } = g.beerGardens.places.find((p) => p.id === id).stall;
      g.player.spawn(x + 3 * Math.sin(h), z + 3 * Math.cos(h), h + Math.PI);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, id);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.isAreaLoaded(p.x, p.z, 140) && !g.world.pendingApply;
    }, null, { timeout: 60_000 * T });
    await wait(id, 'open', 40);
    const interaction = await page.evaluate(async () => {
      const { getLanguage, setLanguage } = await import('/src/i18n/index.ts');
      const g = window.game, oldLanguage = getLanguage(), out = [];
      try {
        for (const [lang, prefix] of [['cs', 'Informace: Pivní zahrádka'], ['en', 'Information: Beer garden']]) {
          setLanguage(lang);
          await g.waitSim(0.1);
          const money = g.economy.money, notify = g.hud.notify;
          let message;
          g.hud.notify = text => { message = text; };
          try { g.offers.find(o => o.label.startsWith(prefix))?.action(); }
          finally { g.hud.notify = notify; }
          out.push({ message, charged: g.economy.money !== money });
        }
        return out;
      } finally { setLanguage(oldLanguage); }
    });
    assert.match(interaction[0].message ?? '', /nelze nakupovat/);
    assert.match(interaction[1].message ?? '', /can’t buy anything/);
    assert(interaction.every(({ charged }) => !charged));
    await scene(6, 'rain');
    await wait(id, 'weather', 0);
    if (id === 'riegrovy') {
      assert.equal(await page.evaluate(() => {
        const g = window.game, p = g.beerGardens.places.find((p) => p.id === 'riegrovy').stall;
        return g.beerGardens.terraceOccupancy(p.x - 30, p.z - 34);
      }), 0, 'původní terasa v dešti nesmí nabírat sedící');
    }
    await scene(6, 'clear');
    await wait(id, 'open', 40);
    await scene(12, 'clear');
    await wait(id, 'season', 0);
    assert(!await page.evaluate(() => window.game.offers.some(o => o.label.startsWith('Informace: Pivní zahrádka'))),
      'mimo sezónu není u neviditelného stánku interakce');
  }
  assert.deepEqual(errors, [], 'bez chyb v konzoli');
} finally {
  await browser.close();
}
