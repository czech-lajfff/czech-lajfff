// Klárov po vydání D5. --bez-strech pro základ, --vypadek a --chybny-hash pro náhradu.
import { startGame } from '../lib/start-game.mjs';
import { parts } from '../lib/ipr-catalog.mjs';
import { iprCatalogFiles } from '../../src/data/iprCatalogParts.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const before = process.argv.includes('--pred'), missing = process.argv.includes('--vypadek');
const badHash = process.argv.includes('--chybny-hash');
const roofs = !before && !missing && !badHash && !process.argv.includes('--bez-strech');
const out = process.env.KLAROV_OUT;
const date = [2026, 6, 16], key = '-2,-1';
const sites = [
  { id: 316726314, street: [-762, -399], approach: [-756.65, -397.85], old: [-754.02, -398.63], price: 2360 },
  { id: 534882294, street: [-768.8, -407.6], approach: [-763.45, -407.05], old: [-763.75, -420.09], price: 1430 },
  { id: 310452644, street: [-781.9, -424.3], approach: [-778.65, -427.15], old: [-777.4, -428.2] },
];
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  let blocked = 0, loaded = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(missing && m.text().includes('404'))) errors.push(m.text());
  });
  const tile = '/ipr-3d/t_-2_-1.bin';
  page.on('response', r => { if (r.url().endsWith(tile) && r.ok()) loaded++; });
  if (missing) await page.route('**' + tile, route => { blocked++; return route.fulfill({ status: 404 }); });
  if (badHash) await page.route('**/ipr-3d/' + iprCatalogFiles(parts['t_-2_-1.bin'])[0], async route => {
    const response = await route.fetch();
    const json = await response.json();
    const record = json.tiles.find(({ file }) => tile.endsWith('/' + file));
    assert.ok(record, 'Scénář chybného otisku vyžaduje záznam D5.');
    record.sha256 = '0'.repeat(64);
    blocked++;
    await route.fulfill({ response, json });
  });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 * T });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await until(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 16 * 3600;
    g.time.paused = true;
    g.economy.money = 20000;
  }, date);

  // Počátek trasy v ose ulice; další spawn až mimo čtvrť při zkoušce streamingu.
  const spawn = (x, z) => page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, [x, z]);
  const start = async () => {
    await spawn(-753, -387.55);
    await until(() => {
      const w = window.game.world;
      return w.isAreaLoaded(-762, -399, 600) && !w.pendingApply && w.lodDone;
    });
    const data = await page.evaluate(async ({ key, sites }) => {
      const { hash01, pointInRing } = await import('/src/core/util.ts');
      const g = window.game, t = g.world.tiles.get(key);
      const positions = g.buildings.tiles.get(key).meshes.map(m => m.geometry.attributes.position);
      const ridges = [[-744, 29.6, -395.2], [-755.97, 29.5, -410.59]].map(([x, y, z]) => positions.some(p => {
        for (let i = 0; i < p.count; i++) {
          if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < .18 && Math.abs(p.getY(i) - y) < .08) return true;
        }
        return false;
      }));
      const doors = sites.map(({ id, price }) => {
        const seed = 1 + Math.floor(hash01(id) * 1e6);
        const matches = g.places.doors.filter(d => d.tile === key && d.seed === seed);
        const [d] = matches, poi = t.data.pois.find(p => p.id === id);
        if (!d || matches.length !== 1 || d.type !== poi.k || (price && (d.lodging?.id !== id ||
          d.lodging.kind !== poi.k || d.name !== null || g.places.doors.filter(o => o.lodging?.id === id).length !== 1))) {
          throw Error('Nesouhlasí identita POI ' + id);
        }
        const { x, z } = d;
        let free = 0;
        for (const r of [.5, 1, 1.5, 2, 2.15]) for (let i = 0; i < 32; i++) {
          const a = i * Math.PI / 16;
          if (g.collision.freeSpot(x + r * Math.cos(a), z + r * Math.sin(a), .35, 0)) free++;
        }
        const ground = g.collision.groundAt(x, z);
        const hit = g.collision.resolve(x, z, .35, ground.y).hit;
        const inside = t.data.buildings.filter(b => pointInRing(x, z, b.p)).map(b => b.id);
        return { id, x, z, seed, free, hit, inside, footprint: d.footprint };
      });
      return { doors, ridges };
    }, { key, sites });
    console.log(JSON.stringify(data));
    assert.deepEqual(data.ridges, [roofs, roofs]);
    for (const [i, d] of data.doors.entries()) {
      const { old, price } = sites[i];
      if (before || !price) assert.ok(Math.hypot(d.x - old[0], d.z - old[1]) < .01);
      if (before && price) assert.equal(d.free, 0);
      else assert.ok(d.free > 0);
      if (!before && price) {
        assert.equal(d.hit, false);
        assert.deepEqual(d.inside, []);
      }
    }
    return data;
  };
  const initial = await start();
  if (out) {
    await page.evaluate(() => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.set(-767, 8.5, -396); g.camera.lookAt(-759, 7.4, -403); };
    });
    await waitForSim(page, .4, Math.max(30_000, (.4) * 6000));
    await page.screenshot({ path: out + '/ulice.jpg', quality: 92 });
    await page.evaluate(() => { delete window.game.rig.update; });
  }

  await page.setViewportSize({ width: 800, height: 480 });
  const walk = async ([x, z], alongStreet = false) => {
    const steer = ([x, z]) => {
      const g = window.game, p = g.player.pos;
      g.rig.yaw = Math.atan2(x - p.x, z - p.z);
      return Math.hypot(x - p.x, z - p.z) < .32 && g.player.onGround;
    };
    await page.evaluate(steer, [x, z]);
    if (alongStreet) await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(steer, [x, z], { timeout: 20_000 * T });
    } catch (cause) {
      const state = await page.evaluate(([x, z]) => {
        const { player, collision, input, canTravel } = window.game;
        const p = player.pos;
        const step = .12 / Math.hypot(x - p.x, z - p.z);
        const nextX = p.x + (x - p.x) * step, nextZ = p.z + (z - p.z) * step;
        return {
          position: p.toArray(), velocity: player.vel.toArray(), onGround: player.onGround,
          mode: player.mode, canTravel, focused: document.hasFocus(), uiOpen: input.uiOpen, forward: input.isDown('KeyW'),
          next: collision.resolve(nextX, nextZ, .35, p.y),
          nextGround: collision.groundAt(nextX, nextZ, p.y),
          nearby: collision.segmentsNear(p.x, p.z, 1).filter(s => Math.min(s.ax, s.bx) < p.x + 1 &&
            Math.max(s.ax, s.bx) > p.x - 1 && Math.min(s.az, s.bz) < p.z + 1 && Math.max(s.az, s.bz) > p.z - 1),
        };
      }, [x, z]);
      throw Error(`Nelze dojít na ${x}/${z}. Stav: ${JSON.stringify(state)}.`, { cause });
    } finally {
      await page.keyboard.up('KeyW');
      if (alongStreet) await page.keyboard.up('ShiftLeft');
    }
    await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
  };

  let balance = 20000;
  for (const [i, { id, street, approach, price }] of sites.entries()) {
    const { x, z } = initial.doors[i];
    if (price) {
      await page.evaluate(() => window.game.togglePhone(true));
      await page.locator('[data-a="lodging"]').click();
      for (const action of ['map', 'book']) {
        // Při vzdálenosti pod 15 m hra v příštím snímku cíl označí za dosažený.
        const target = await page.locator(`[data-a="lodging-${action}"][data-v="${id}"]`).evaluate(button => {
          window.game.maps.waypoint = null;
          button.click();
          return window.game.maps.waypoint;
        });
        assert.deepEqual([target?.x, target?.z], [x, z]);
      }
      const stay = await page.evaluate(() => { window.game.togglePhone(false); return window.game.lodging.serialize(); });
      assert.equal(stay.id, id);
      assert.equal(stay.paid, false);
      assert.deepEqual(stay.entrance, { x, z });
    }
    await walk(street, true);
    await walk(approach);
    // Na chodníku může na okamžik vyhrát bližší nabídka kolemjdoucího.
    if (!before || !price) await until(hotel => {
      const first = window.game.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0];
      return hotel ? first?.label === 'Recepce' : first?.label.startsWith('Vstoupit');
    }, !!price);
    const prompt = await page.evaluate(() => {
      const g = window.game, { x, z } = g.player.pos;
      return { x, z, labels: g.offers.filter(o => o.key === 'KeyE').map(o => o.label) };
    });
    console.log(id, prompt);
    await page.keyboard.press('KeyE');
    if (before && price) {
      await waitForSim(page, .4, Math.max(30_000, (.4) * 6000));
      assert.ok(!prompt.labels.includes('Recepce'));
      assert.ok(await page.evaluate(() => window.game.outdoors && !window.game.hud.dialogOpen));
    } else {
      if (price) {
        assert.ok(prompt.labels.includes('Recepce'));
        await page.locator('#dialog button').first().click();
        balance -= price;
      }
      await until(type => window.game.interiors.current?.type === type && !window.game.fading, price ? 'hotel' : 'restaurant');
      assert.equal(await page.evaluate(() => window.game.economy.money), balance);
      if (price) {
        const paid = await page.evaluate(() => window.game.lodging.serialize());
        assert.ok(paid.id === id && paid.inside && paid.paid);
        assert.deepEqual(paid.entrance, { x, z });
      }
      await until(() => window.game.offers.some(o => o.label === 'Odejít ven'));
      await page.keyboard.press('KeyE');
      await until(([x, z]) => {
        const g = window.game, p = g.player.pos;
        return g.outdoors && g.canTravel && Math.hypot(p.x - x, p.z - z) < .5;
      }, price || before ? [x, z] : [prompt.x, prompt.z]);
      console.log('✓ E, interiér a návrat', id, balance);
    }
    if (price) await page.evaluate(() => window.game.lodging.load(undefined)); // nezávislý pobyt
    // Na historickém základu zůstávala postava po odchodu z restaurace za zdí.
    if (price || !before || process.argv.includes('--odchod-restaurace')) await walk(street);
  }

  await spawn(2400, 800);
  await until(key => !window.game.world.tiles.has(key) && !window.game.places.doors.some(d => d.tile === key), key);
  assert.deepEqual(await start(), initial);
  assert.equal(loaded > 0, roofs || badHash);
  assert.equal(blocked > 0, missing || badHash);
  assert.deepEqual(errors, []);
  console.log('✓ Opakované načtení, požadavky IPR:', { loaded, blocked });
} finally {
  await browser.close();
}
