// Po vyložení a skutečném návratu t_0_-2 musí zůstat týž most i hráč.
// Průjezdy, obě chodníkové trasy a člun: stefanik-profile.mjs --integrace.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' || (m.type() === 'warning' && m.text().includes('Štefánikův most'))) errors.push(m.text());
  });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(gameUrl().href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game?.started);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.player.spawn(416, -754);
  });
  const ready = () => page.waitForFunction(() => {
    const g = window.game;
    return g.world.tiles.has('0,-2') && !g.world.pendingApply && !g.world.missingAround(416, -754).missing;
  }, null, { timeout: 120000 });
  await ready();
  function check(drop) {
    const g = window.game, key = '0,-2', p = g.player.pos;
    const mesh = g.scene.getObjectByName('stefanik-surface');
    let disposed = false;
    if (drop) {
      mesh.material.map.addEventListener('dispose', () => { disposed = true; });
      g.world.unload(g.world.tiles.get(key));
    }
    const ground = g.collision.groundAt(p.x, p.z, p.y);
    const edge = g.bridges.stefanik.guards[3];
    if (!g.collision.resolve(edge.ax, edge.az, 0.3, edge.ha).hit ||
        g.collision.resolve(edge.ax, edge.az, 0.3, 0).hit) throw Error('Nesprávné patro zábradlí.');
    const overhead = g.transitSys.overhead;
    overhead.update(p);
    if (!mesh.visible || !ground.bridge || Math.abs(ground.y - p.y) > 0.2) throw Error('Chybí kryt nebo podlaha.');
    return {
      y: ground.y, covers: g.scene.getObjectsByProperty('name', 'stefanik-surface').length,
      width: mesh.material.map.image.width, disposed,
      roads: g.roads.meshes.group.children.filter(o => o.name === 'roads:' + key).length,
      wires: overhead.tiles.get(key)?.length ?? 0,
    };
  }
  const first = await page.evaluate(check, false);
  assert.ok(first.width > 2048 && first.wires > 0 && first.covers === 1 && first.roads === 4);
  const empty = await page.evaluate(check, true);
  assert.ok(empty.disposed && empty.covers === 1 && empty.width < first.width && empty.wires === 0 && empty.roads === 0);
  assert.equal(empty.y, first.y);
  await ready();
  assert.deepEqual(await page.evaluate(check, false), first);
  // Přímá 17 přes výhybky a přes hranici 0,-2 → 1,-2 po návratu.
  await page.evaluate(() => {
    const { transitSys: sys, collision, player } = window.game;
    const directions = new Set();
    for (const car of sys.cars) {
      if (car.kind !== 'tram' || car.line.route.short !== '17') continue;
      const { track } = car.line;
      const a = track.project(360, -875).s, b = track.project(540, -926).s;
      if (directions.has(Math.sign(b - a))) continue;
      directions.add(Math.sign(b - a));
      let previous;
      for (let s = Math.min(a, b); s < Math.max(a, b); s += 0.55) {
        const [x, z] = track.sample(s);
        car.s = s + car.partLen / 2;
        sys.overhead.update(player.pos.clone().set(x, 12, z));
        sys.place(car, player.pos);
        const p = car.mesh.position;
        if (!car.mesh.visible || Math.abs(p.y - collision.groundAt(p.x, p.z).y) > 0.1 ||
            (previous && (previous.distanceTo(p) > 1 || Math.abs(p.y - previous.y) > 0.1))) {
          throw Error('Nespojité vedení linky 17 v ' + [x, z]);
        }
        previous = p.clone();
      }
    }
    if (directions.size !== 2) throw Error('Chybí směr linky 17.');
  });
  assert.deepEqual(errors, []);
  console.log('Štefánikův most: kryt, výška a vedení po návratu dlaždice v pořádku.');
} finally {
  await browser.close();
}
