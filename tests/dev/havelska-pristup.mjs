// #550, #703: oba směry po chodníku, E, návrat přímo i přes Pokračovat.
// --pred vyžaduje reprodukci vady před #700; --vypadek vrací 404 jen pro D4.
import assert from 'node:assert/strict';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// Pouze dva původní hřebeny D4, společné historickým A/B i rozšířené dlaždici.
const d4 = [[-41.1, 29.5, 376], [-33.7, 29.6, 367.6]];

const before = process.argv.includes('--pred'), missing = process.argv.includes('--vypadek');
const shop = 9993301860, house = 585128463, file = '/ipr-3d/t_-1_0.bin';
const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser), { before, missing });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [], statuses = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(missing && m.location().url.endsWith(file) && m.text().includes('404'))) errors.push(m.text());
  });
  page.on('response', r => { if (r.url().endsWith(file)) statuses.push(r.status()); });
  if (missing) await page.route('**' + file, route => route.fulfill({ status: 404 }));
  const until = fn => page.waitForFunction(fn, null, { timeout: 45_000 * T });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);

  async function start(resume) {
    const button = page.locator('#start-btn:not(.hidden)');
    await button.waitFor({ timeout: 60_000 * T });
    if (resume) assert.equal(await button.getAttribute('data-i18n'), 'ui.continue');
    await startGame(page, { input: 'mouse', buttonTimeout: 30_000, ready: false });
    await until(() => {
      const g = window.game;
      return g?.started && g.canTravel && g.roads.graph && g.world.measurementStatus(60, 276, 500).ready;
    });
    await clearWeather(page);
    const marker = await page.evaluate(async ({ shop, house }) => {
      const g = window.game, c = g.collision, data = g.world.tiles.get('0,0').data;
      g.time.seconds = 13 * 3600;
      g.time.paused = true;
      const { hash01, pointInRing } = await import('/src/core/util.ts');
      const seedOf = id => 1 + Math.floor(hash01(id) * 1e6);
      const pois = data.pois.filter(p => seedOf(p.id) === seedOf(shop));
      const doors = g.places.doors.filter(d => d.tile === '0,0' && d.seed === seedOf(shop));
      if (pois.length !== 1 || pois[0].id !== shop || pois[0].k !== 'shop' || doors.length !== 1 || doors[0].type !== 'shop')
        throw Error('Nejednoznačný obchod');
      const [door] = doors, ring = data.buildings.find(b => b.id === house).p;
      // Hrana podél Rytířské, kladná normála k chodníku.
      const [, , ax, az, bx, bz] = ring, len = Math.hypot(bx - ax, bz - az);
      const nx = (az - bz) / len, nz = (bx - ax) / len;
      window.measure = ({ x, z, y = c.groundAt(x, z).y }) => ({
        x, y, z, ground: c.groundAt(x, z).y, side: (x - ax) * nx + (z - az) * nz,
        distance: Math.hypot(x - door.x, z - door.z), inHouse: pointInRing(x, z, ring),
        inside: c.inside(x, z, y + .5), hit: c.resolve(x, z, .35, y).hit, free: !!c.freeSpot(x, z, .35, 0),
      });
      window.outside = () => {
        if (!g.canTravel || !g.player.onGround || g.player.collision !== c) throw Error('Chybí pěší režim s venkovní kolizí');
        return { ...window.measure(g.player.pos), heading: g.player.heading };
      };
      // Pouze odečet v okamžiku skutečného potvrzení, nikoli volání akce místo E.
      const enter = g.interiors.enter.bind(g.interiors);
      g.interiors.enter = (...args) => {
        if (args[0] !== door.type || args[2] !== door.x || args[3] !== door.z || args[4] !== door.seed)
          throw Error('Jiný vstup');
        window.confirmed = window.outside();
        return enter(...args);
      };
      return window.measure(door);
    }, { shop, house });
    assert.ok(Math.hypot(marker.x - 60.367, marker.z - 276.255) < .001 && Math.abs(marker.side + .9) < .001);
    assert.ok(marker.inHouse && marker.inside && !marker.free);
    console.log('Značka', marker);

    // D4 leží v sousední dlaždici. Nestačí stav HTTP; kontrolujeme obě skutečné geometrie.
    const result = await page.waitForFunction(({ points, missing }) => {
      const b = window.game.buildings, key = '-1,0', near = b.tiles.get(key).meshes;
      const { mesh, range } = window.iprLodBlock(key);
      const hits = points.map(([x, y, z]) => {
        function has(raw, start = 0, count = raw.count) {
          const p = window.iprLodView(raw);
          for (let i = start; i < start + count; i++) {
            if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < .18 && Math.abs(p.getY(i) - y) < .08) return true;
          }
          return false;
        }
        return [near.some(m => has(m.geometry.attributes.position)),
          has(mesh.geometry.attributes.position, range.vertexStart, range.vertexCount)];
      });
      return missing || hits.every(([near, far]) => near && far) ? hits : false;
    }, { points: d4, missing }, { timeout: 45_000 * T });
    const roofs = await result.jsonValue();
    await result.dispose();
    assert.deepEqual(roofs, [[!missing, !missing], [!missing, !missing]]);
    return marker;
  }

  const marker = await start(false);
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  function checkFree(p) {
    assert.ok(p.free && !p.hit && !p.inside && !p.inHouse && p.side >= .35 && Math.abs(p.y - p.ground) < .001, JSON.stringify(p));
  }

  // Virtuální W přes Input, každý snímek běžné Player.update včetně kolizí.
  async function walk(target, blocked = false) {
    const at = await page.evaluate(async ({ target, blocked }) => {
      const g = window.game, p = g.player.pos, end = g.simTime + (blocked ? 1.5 : Math.hypot(target.x - p.x, target.z - p.z) / 2 + 2);
      g.input.setVirtual('KeyW', 1);
      try {
        while (g.simTime < end && Math.hypot(target.x - p.x, target.z - p.z) > .23) {
          const { x, z } = p;
          g.rig.yaw = Math.atan2(target.x - x, target.z - z);
          await g.waitSim(0);
          const s = window.outside();
          if (Math.hypot(p.x - x, p.z - z) > .121 || s.inHouse !== blocked || s.inside !== blocked)
            throw Error('Skok nebo špatná strana zdi: ' + JSON.stringify(s));
        }
      } finally {
        g.input.setVirtual('KeyW', 0);
      }
      await g.waitSim(.85);
      return window.outside();
    }, { target, blocked });
    console.log('W', at);
    if (blocked) {
      assert.ok(at.inside && at.inHouse && !at.free && Math.abs(at.side + .35) < .01 && distance(at, target) > 2);
    } else {
      checkFree(at);
      assert.ok(distance(at, target) < .2);
    }
    return at;
  }

  async function save(expected) {
    const saved = await page.evaluate(async () => {
      const { SAVE_VERSION } = await import('/src/save/Save.ts');
      if (!window.game.save()) throw Error('Neuloženo');
      const { v, pos: [x, z], height: y, heading } = JSON.parse(localStorage.getItem('prague-life-save'));
      if (!Number.isInteger(SAVE_VERSION) || v !== SAVE_VERSION) throw Error('Nesprávná verze uložené hry');
      return { x, y, z, heading };
    });
    console.log('Uloženo', saved);
    assert.deepEqual(saved, { x: expected.x, y: expected.y, z: expected.z, heading: expected.heading });
  }

  for (const [x, z, resume] of [[56, 285.4, false], [88, 251.5, true]]) {
    const route = await page.evaluate(({ x, z, marker }) => {
      const g = window.game, graph = g.roads.graph;
      const r = graph.routeXZ(x, z, marker.x, marker.z, 'foot', 3.2);
      const edges = r.steps.filter(s => Math.abs(s.s1 - s.s0) > .01).map(({ edge, forward }) =>
        [graph.className(edge), graph.d.ways.id[graph.d.edges.way[edge]], forward]);
      const points = r.cum.map((_, i) => ({ x: r.points[2 * i], z: r.points[2 * i + 1] }));
      // Jediné umístění v každé trase: výchozí křižovatka, nikoli freeSpot u cíle.
      g.player.spawn(x, z);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      window.confirmed = null;
      return { points, edges, length: r.length };
    }, { x, z, marker });
    console.log('Trasa', route);
    assert.deepEqual(route.edges, resume ? [['crossing', 1353677178, false], ['footway', 1353677177, false]]
      : [['footway', 1353677177, true]]);
    assert.ok(distance(route.points[0], { x, z }) < .01);
    await waitForSim(page, .4, Math.max(30_000, (.4) * 6000));
    checkFree(await page.evaluate(() => window.outside()));
    for (const p of route.points.slice(1)) await walk(p);
    const axis = route.points.at(-1);
    assert.ok(Math.abs(distance(axis, marker) - 3.105) < .01);
    // Odbočka z osy chodníku kolmo k průčelí, cíl 1,70 m od značky.
    const scale = 1.7 / distance(axis, marker);
    await walk({ x: marker.x + (axis.x - marker.x) * scale, z: marker.z + (axis.z - marker.z) * scale });
    // Nechat zcela doznít rychlost i mezi potvrzením a posledním venkovním snímkem.
    await waitForSim(page, 2.2, Math.max(30_000, (2.2) * 6000));
    await until(() => {
      const best = window.game.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0];
      return best?.label.startsWith('Vstoupit') && Math.abs(best.dist - window.outside().distance) < .001;
    });
    await page.keyboard.press('KeyE');
    await until(() => {
      const g = window.game;
      return g.interiors.current?.type === 'shop' && !g.fading && g.offers.some(o => o.label === 'Odejít ven');
    });
    const from = await page.evaluate(() => window.confirmed);
    checkFree(from);
    assert.ok(from.distance < 2.2);
    console.log('E dovnitř', from);
    await save(from);
    await page.keyboard.press('KeyE');
    await until(() => window.game.canTravel && window.game.player.onGround && !window.game.interiors.scene);
    async function checkExit(label) {
      await waitForSim(page, .4, Math.max(30_000, (.4) * 6000));
      const at = await page.evaluate(() => window.outside());
      console.log(label, at, 'Odchylka od E', distance(at, from));
      assert.ok(Math.abs(at.y - at.ground) < .001 && at.heading === from.heading + Math.PI);
      if (before) assert.ok(at.inHouse && at.inside && !at.free && distance(at, marker) < .001);
      else {
        checkFree(at);
        assert.ok(distance(at, from) < .001 && Math.abs(at.y - from.y) < .001);
      }
      return at;
    }
    await save(await checkExit('E ven'));
    if (resume) {
      await page.reload();
      assert.deepEqual(await start(true), marker);
      await checkExit('Pokračovat');
    }
    await walk(axis, before);
    if (!before) for (const p of route.points.slice(0, -1).reverse()) await walk(p);
  }
  // Firefox při reloadu ověřuje platnost první odpovědi. Hřebeny musí být i po 304 v obou LOD.
  if (missing) assert.deepEqual(statuses, [404, 404]);
  else assert.ok(statuses.length === 2 && statuses[0] === 200 && [200, 304].includes(statuses[1]), JSON.stringify(statuses));
  assert.deepEqual(errors, []);
  console.log('✓ Oba směry', { before, statuses });
} finally {
  await browser.close();
}
