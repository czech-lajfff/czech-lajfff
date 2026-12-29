// Skutečný svět Rapieru a kontextové vstupy. --shot=cesta.jpg: kontrolní pohled zblízka;
// --view=x,z,h pro stejnou kameru i na main, kde vozík ještě není.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const opt = k => process.argv.find(a => a.startsWith('--' + k + '='))?.split('=')[1];
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await startGame(page, { buttonTimeout: 180000 });
  // --posun: počátek fyziky se každých 20 snímků přesune o kilometry, výsledek musí být stejný
  if (process.argv.includes('--posun')) await page.evaluate(() => {
    const c = window.game.physics.core; let n = 0, moves = 0;
    c.follow = () => { if (n++ % 20 === 0) { moves++; c.recenter(moves % 3 * 3200, moves % 2 * -6400); } };
  });
  await page.waitForFunction(() => window.game.physics.ready);
  if (opt('shot')) {
    const view = await page.evaluate(async fixed => {
      const g = window.game;
      const cart = g.physics.props.find(q => q.kind === 'cart');
      const [x,z,h] = fixed ?? [cart.x, cart.z, 0.6];
      g.time.seconds = 13 * 3600; g.time.paused = true; g.city.weather.force('clear', 999, true);
      g.player.spawn(x + 2.8 * Math.sin(h), z + 2.8 * Math.cos(h));
      const y = g.collision.groundAt(x,z,1e9).y;
      g.rig.update = () => {
        g.camera.position.set(x + 2.8 * Math.sin(h), y + 1.5, z + 2.8 * Math.cos(h));
        g.camera.lookAt(x,y + 0.43,z);
      };
      g.player.avatar.root.visible = false;
      await g.waitSim(1);
      return [x,z,h];
    }, opt('view')?.split(',').map(Number));
    console.log('Pohled:', view.join(','));
    await page.locator('canvas').first().screenshot({ path: opt('shot') });
  }
  if (!opt('view')) {
    const setup = async kind => {
      await page.evaluate(async kind => {
        // Nejbližší předmět na úrovni ulice s volným místem pro hráče; pořadí `props` závisí na načítání dlaždic
        // a některé předměty leží na střechách, kam hráč ze země nedosáhne.
        const g = window.game, col = g.collision, near = (a) => Math.hypot(a.x, a.z);
        const q = g.physics.props.filter(q => {
          const y = col.groundAt(q.x, q.z).y, at = col.groundAt(q.x, q.z - 0.85);
          return q.kind === kind && Math.abs(q.pos.y - y) < 1 && !at.water && Math.abs(at.y - y) < 0.3
            && !col.resolve(q.x, q.z - 0.85, 0.35, at.y).hit && !col.resolve(q.x, q.z + 1, 0.35, y).hit;
        }).sort((a, b) => near(a) - near(b))[0];
        if (!q) throw new Error('V načtených dlaždicích chybí ' + kind);
        window.testProp = q;
        g.player.spawn(q.x, q.z - 0.85, 0); g.rig.yaw = 0;
        await g.waitSim(0.15);
      }, kind);
    };
    const press = async key => {
      await page.keyboard.press(key);
      await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
    };
    await setup('ball');
    await press('KeyE');
    assert(await page.evaluate(() => game.physics.held === testProp && !testProp.body), 'E nezvedlo míč');
    const carried = await page.evaluate(async () => {
      const before = testProp.pos.clone();
      game.player.heading += Math.PI / 2;
      await game.waitSim(0.1);
      return testProp.pos.distanceTo(before);
    });
    assert(carried > 0.2, 'míč nesleduje hráče');
    await press('KeyF');
    assert(await page.evaluate(() => !game.physics.held && testProp.body && !testProp.body.isSleeping()), 'hod');
    await setup('parcel'); await press('KeyE'); await press('KeyE');
    assert(await page.evaluate(() => !game.physics.held && !!testProp.body), 'položení');
    const fallen = await page.evaluate(async () => {
      const from = testProp.pos.y;
      for (let i = 0; i < 30 && !testProp.body.isSleeping(); i++) await game.waitSim(0.1);
      return { by: from - testProp.pos.y, above: testProp.pos.y - game.collision.groundAt(testProp.x, testProp.z).y };
    });
    assert(fallen.by > 0.3 && fallen.above < 0.5, 'položený předmět nedopadl na zem: ' + JSON.stringify(fallen));
    // Přeskočíme čekání před hranicí 30 s; několik dalších pevných kroků musí tělo
    // skutečně odstranit, aniž by ho samotná blízkost znovu aktivovala.
    await page.evaluate(async () => {
      testProp.body.sleep(); testProp.idle = 29.99;
      await game.waitSim(0.25);
    });
    assert(await page.evaluate(() => !testProp.body && !testProp.active), 'uvolnění v klidu');
    await press('KeyF');
    assert(await page.evaluate(() => testProp.body && !testProp.body.isSleeping()), 'kopnutí');
    await setup('cart'); await press('KeyF');
    assert(await page.evaluate(() => testProp.body && !testProp.body.isSleeping()), 'strčení');
    await page.evaluate(() => {
      const g = window.game, sys = g.physics, size = g.world.manifest.tileSize;
      // Výchozí tělo postavíme těsně před hranu; přes ni už se dostane volným pohybem Rapieru.
      const q = sys.props.find(p => {
        const [tx,tz] = p.tile.split(',').map(Number);
        return p.kind === 'ball' && sys.byTile.has((tx + 1) + ',' + tz);
      });
      if (!q) throw Error('Chybí míč v sousedních načtených dlaždicích.');
      const home = g.world.tiles.get(q.tile), x = (home.tx + 1) * size - 0.02, z = (home.tz + 0.5) * size;
      const dest = (home.tx + 1) + ',' + home.tz;
      g.player.spawn(x - 2, z);
      const y = g.player.pos.y + 12;
      q.pos.set(x,y,z); q.x = x; q.z = z;
      sys.activate(q, sys.R, sys.world);
      q.body.setTranslation(sys.core.toPhysics(q.pos), true); q.body.setLinvel({x: 6, y: 0, z: 0}, true);
      sys.update(1/30);
      if (q.tile !== dest || !sys.byTile.get(dest).includes(q)) throw Error('Volný míč nepřešel do sousední dlaždice.');
      sys.removeTile(home); sys.addTile(home);
      if (!sys.props.includes(q) || sys.props.filter(p => p.spawnId === q.spawnId).length !== 1)
        throw Error('Po novém načtení původu míč chybí nebo má dvojníka.');
    });
    console.log('Míč, krabice a vozík: interakce prošly.');
  }
  assert.deepEqual(errors, []);
} finally { await b.close(); }
