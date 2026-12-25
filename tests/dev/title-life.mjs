// Živá doprava a ptáci v úvodním panoramatu: jízdní řády, provoz na mostech a obě denní strany.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { gameUrl, launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('lang', 'cs');
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await clearWeather(page);
  await page.waitForFunction(async () => {
    const g = window.game;
    return !!g.roads.graph && g.world.missingAround(-720, 0, 500).missing === 0;
  }, null, { timeout: 180000 * T });

  const result = await page.evaluate(async () => {
    const g = window.game;
    const { renderTitleFrame } = await import('/src/ui/TitleScreen.ts');
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 12 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.city.weather.wet = 0;
    g.city.weather.snowCover = 0;

    let bridgeCarSeen = false;
    // Půl minuty simulovaného času; silniční graf i trasy MHD jsou stejné jako při běžné hře.
    for (let i = 0; i < 600; i++) {
      g.updateTitleLife(0.05);
      if (g.roads.traffic.cars.some(c => g.collision.bridges.deckAt(c.x, c.z) !== null)) bridgeCarSeen = true;
    }
    const before = new Map(g.transitSys.cars.filter(c => c.kind === 'tram' && c.mesh.visible)
      .map(c => [c, [c.mesh.position.x, c.mesh.position.z]]));
    for (let i = 0; i < 40; i++) g.updateTitleLife(0.05);
    const after = g.transitSys.cars.filter(c => c.kind === 'tram' && c.mesh.visible);
    const movedTram = after.some(c => {
      const old = before.get(c);
      return old && Math.hypot(c.mesh.position.x - old[0], c.mesh.position.z - old[1]) > 0.1;
    });

    // Východní strana okruhu vidí skutečné stanoviště vlaštovek u Kampy.
    renderTitleFrame(g, 112.5, 0.1);
    const dayBirds = g.city.skyBirds.birds;
    const tramCount = g.transitSys.cars.filter(c => c.kind === 'tram' && c.mesh.visible).length;
    const ferryCount = g.transitSys.cars.filter(c => c.kind === 'ferry' && c.mesh.visible).length;
    const cruises = g.transitSys.cruises;
    const cruiseVisible = cruises.models.some(m => cruises.batch.mesh.getVisibleAt(m.hull));
    const roadCars = g.roads.traffic.view.cars.count;

    // Teplá červencová noc: stejný sezónní profil zapne siluety netopýrů.
    g.time.setDate(2026, 7, 15);
    g.time.seconds = 22 * 3600;
    for (let i = 0; i < 4; i++) renderTitleFrame(g, 75, 0.2);
    const nightBirds = g.city.skyBirds.birds;
    let calls = 0, triangles = 0;
    for (let seconds = 0; seconds < 150; seconds += 5) {
      renderTitleFrame(g, seconds, 0);
      calls = Math.max(calls, g.renderer.info.render.calls);
      triangles = Math.max(triangles, g.renderer.info.render.triangles);
    }
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 12 * 3600;
    renderTitleFrame(g, 112.5, 0);
    return { bridgeCarSeen, movedTram, tramCount, ferryCount, cruiseVisible, roadCars,
      dayBirds, nightBirds, calls, triangles };
  });
  console.log('Živé panorama:', result);
  assert.ok(result.bridgeCarSeen, 'AI provoz skutečně projel po mostě');
  assert.ok(result.roadCars > 0, 'dávka aut je viditelná v panoramatu');
  assert.ok(result.tramCount > 0 && result.movedTram, 'tramvaje z PID GTFS se zobrazují a jedou');
  assert.ok(result.ferryCount > 0 || result.cruiseVisible, 'na Vltavě je vidět přívoz nebo výletní loď');
  assert.ok(result.dayBirds > 0, 've dne jsou viditelné siluety ptáků');
  assert.ok(result.nightBirds > 0, 'v teplé letní noci jsou viditelní netopýři');
  assert.ok(result.calls <= 150 && result.triangles > 0 && result.triangles <= 400000,
    'panorama dodržuje rozpočet 150 draw callů a 400 tisíc trojúhelníků');

  mkdirSync(process.env.TITLE_SHOTS ?? 'test-results/title-life', { recursive: true });
  await page.screenshot({ path: `${process.env.TITLE_SHOTS ?? 'test-results/title-life'}/po.jpg` });
  assert.deepEqual(errors, [], 'prohlížeč nesmí hlásit chyby');
} finally {
  await browser.close();
}
