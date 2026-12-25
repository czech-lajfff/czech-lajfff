// Ověří nabídku vyhlídkového taxi po Královské cestě a ponechá srovnávací snímek nabídky.
import { startGame } from '../lib/start-game.mjs';
import { giveTaxiPermit } from '../lib/taxi-permit.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const baseline = !!process.env.TAXI_ROUTE_BASELINE;
const out = 'test-results/taxi-routes';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started && window.game.vehicles.vehicles.some(v => v.kind === 'taxi'));
  await giveTaxiPermit(page);
  await page.evaluate(async ({ baseline }) => {
    const g = window.game;
    await g.roads.ready;
    const [{ toLocal }, { LANDMARKS }] = await Promise.all([
      import('/src/geo/proj.ts'), import('/src/data/landmarks.ts'),
    ]);
    g.time.setDate(2026, 12, 18);
    g.time.seconds = 12 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    const sight = LANDMARKS.find(lm => lm.id === 'orloj');
    const [x, z] = toLocal(sight.lat, sight.lon);
    const edge = g.roads.graph.nearest(x + 220, z, 'car', 300);
    if (!edge) throw new Error('Nedal se najít sjízdný bod u Staroměstského náměstí.');
    const taxi = g.vehicles.vehicles.find(v => v.kind === 'taxi' && !v.queueOnly);
    taxi.pos.set(edge.x, g.collision.groundAt(edge.x, edge.z).y, edge.z);
    taxi.heading = 0;
    g.vehicles.randomRoadPoint = () => ({ x: edge.x, z: edge.z });
    if (!baseline) g.taxi.rnd = () => 0.75;
    g.vehicles.enter(taxi);
  }, { baseline });

  await page.waitForFunction(() => window.game.taxi.offer && document.querySelector('#hud-mission')?.textContent);
  const offer = await page.evaluate(() => ({
    kind: window.game.taxi.offer.kind,
    stops: window.game.taxi.offer.stops.map(stop => stop.lm.id),
    panel: window.game.taxi.offerPanel(),
  }));
  await page.screenshot({ path: `${out}/${baseline ? 'before' : 'after'}.png` });
  if (!baseline) {
    assert.equal(offer.kind, 'tour');
    assert.deepEqual(offer.stops, ['orloj', 'karluv-most']);
    assert.match(offer.panel, /Vyhlídková jízda/);
    assert.match(offer.panel, /Staroměstský orloj.*Karlův most/);
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.taxi.customer?.state === 4 && window.game.taxi.dest);
    const firstStop = await page.evaluate(() => window.game.taxi.dest.lm.id);
    assert.equal(firstStop, 'orloj');
    const ride = await page.evaluate(() => {
      const g = window.game;
      g.vehicles.current.pos.x += 100;
      g.missions.update(1800);
      return {
        kind: g.missions.current?.kind,
        state: g.missions.current?.state,
        clock: g.missions.current?.clock,
        target: g.taxi.dest?.lm.id,
        stops: g.missions.current?.objectives.length,
        passenger: g.taxi.customer?.state,
      };
    });
    assert.equal(ride.kind, 'taxi');
    assert.equal(ride.state, 'active');
    assert.ok(ride.clock >= 1800, `Vyhlídková jízda se ukončila předčasně (${ride.clock} s).`);
    assert.equal(ride.target, 'orloj');
    assert.equal(ride.stops, 3);
    assert.equal(ride.passenger, 4);
  }
  assert.deepEqual(errors, []);
  console.log(`${baseline ? 'Main' : 'Vyhlídková zakázka'}:`, offer);
} finally {
  await browser.close();
}
