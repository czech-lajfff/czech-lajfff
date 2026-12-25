// Požár auta ve skutečné ulici s provozem: uzávěra, zaparkovaná auta, kolize a otevření ulice po zrušení i po zásahu.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const dir = process.env.FIRE_SHOT_DIR ?? 'test-results/mission-fire';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game.roads.graph, null, { timeout: 120000 });
  for (const seed of [1, 4]) {
    const result = await page.evaluate(async seed => {
      const g = window.game, m = g.fireCall, ai = g.roads.traffic, graph = g.roads.graph;
      const { parkedLook } = await import('/src/vehicles/StreetParking.ts');
      const { BODY_SPECS } = await import('/src/vehicles/carSpecs.ts');
      const { parkingBodiesOverlap } = await import('/src/vehicles/parkingBodies.ts');
      const car = BODY_SPECS.sedan;
      const overlap = (o, spec) => {
        const p = m.carRoot.position, h = m.carRoot.rotation.y, dx = o.x - p.x, dz = o.z - p.z;
        return parkingBodiesOverlap(dx * Math.sin(h) + dz * Math.cos(h), dx * Math.cos(h) - dz * Math.sin(h), (o.heading ?? o.h) - h,
          car.length / 2, car.width / 2, spec.length / 2, spec.width / 2);
      };
      m.seedNext(seed);
      m.act('fire:start');
      if (g.player.avatar.duty !== 'firefighter') throw Error('Hráč nemá zásahový oblek');
      const edge = m.site?.edge;
      if (!m.truck || !(edge >= 0) || ai.closedEdge !== edge) throw Error('Ulice zásahu není uzavřená');
      const { x, z, heading, street } = m.site;
      g.player.spawn(x + 6 * Math.sin(heading), z + 6 * Math.cos(heading), heading);
      for (let i = 0; i < 120 && !m.settled; i++) await g.waitSim(0.5);
      if (!m.settled || !m.carRoot.parent) throw Error('Auto se v ulici neobjevilo');
      const { default: hydrants } = await import('/src/missions/hydrants.json');
      const h = m.hydrantSpot;
      if (h && !hydrants.some(([hx, hz]) => Math.hypot(hx - h.x, hz - h.z) < 0.1)) throw Error('Hydrant nestojí na místě z OSM');
      const slots = g.parking.slotsNear(x, z, 14);
      if (slots.some(s => overlap(s, BODY_SPECS[parkedLook(s.x, s.z).body]))) throw Error('Hořící auto se kryje se zaparkovaným');
      // Kolizi tvoří obrys karoserie, proto se zkouší u jejího levého boku.
      const c = m.carRoot.position, side = car.width / 2 + 0.1;
      if (!g.collision.resolve(c.x + side * Math.cos(heading), c.z - side * Math.sin(heading), 0.3, c.y, 1.8).hit) throw Error('Hořící auto nemá kolizi');
      let seen = 0, hits = 0;
      for (let i = 0; i < 40; i++) {
        await g.waitSim(0.5);
        for (const a of ai.cars) {
          if (a.edge === edge || a.route.some(s => s.edge === edge)) throw Error('Auto jede do uzavřené ulice');
          if (Math.hypot(a.x - c.x, a.z - c.z) < 80) seen++;
          if (overlap(a, a.spec)) hits++;
        }
      }
      return { street, hydrant: h && Math.round(Math.hypot(h.x - x, h.z - z)), parked: slots.length, cars: ai.cars.length, seen, hits, edge };
    }, seed);
    console.log(JSON.stringify(result));
    assert.equal(result.hits, 0, 'Provoz projel hořícím autem');
    assert.ok(result.cars > 0, 'V okolí nejede žádné auto');
    await page.screenshot({ path: `${dir}/ulice-${seed}.jpg` });
    await page.evaluate(async done => {
      const g = window.game, m = g.fireCall, ai = g.roads.traffic, edge = m.site.edge;
      if (!done) {
        const c = m.carRoot.position.clone(), h = m.site.heading, x = c.x + Math.cos(h), z = c.z - Math.sin(h);
        m.act('fire:cancel');
        if (g.player.avatar.duty) throw Error('Po zrušení zůstal zásahový oblek');
        if (m.carRoot.parent || ai.closedEdge !== -1) throw Error('Zrušení neotevřelo ulici');
        if (g.collision.resolve(x, z, 0.3, c.y, 1.8).hit) throw Error('Po zrušení zůstala kolize auta');
        return;
      }
      m.finish(true);
      if (!m.carBurnt || ai.closedEdge !== edge) throw Error('Ohořelé auto má zůstat v uzavřené ulici');
      const p = g.player.pos;
      g.player.spawn(p.x + 160, p.z, 0);
      await g.waitSim(0.3);
      if (m.carRoot.parent || ai.closedEdge !== -1) throw Error('Po odchodu se auto neodtáhlo nebo ulice zůstala zavřená');
    }, seed === 4);
  }
  assert.deepEqual(errors, []);
  console.log('Požár auta ve skutečné ulici: provoz ji objíždí, po zásahu i zrušení se otevře.');
} finally { await browser.close(); }
