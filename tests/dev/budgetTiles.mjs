// #582: skutečné HTTP chyby, kontrola bodu rozpočtu a návrat geometrie bez reloadu.
// GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a node tests/dev/budgetTiles.mjs
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { capsFor, checkScene } from '../e2e/sceneBudget.mjs';
import { prepareBudget } from '../lib/budgetTiles.mjs';

const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.clock.install({ time: new Date('2026-12-10T11:00:00Z') });
  const errors = [], failures = new Set();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    if (failures.has(m.location().url) && /Failed to load resource.*(503|404)/.test(m.text())) return;
    errors.push(m.text());
  });

  // Staroměstské náměstí: 0,0 je 25 m od hráče, 1,1 je 721 m (stále v dosahu streamingu).
  const down = new Set(['0,0', '1,1']);
  const attempts = { '0,0': 0, '1,1': 0 };
  const failedRequests = { '0,0': 0, '1,1': 0 };
  const allowedRequests = { '0,0': 0, '1,1': 0 };
  for (const key of down) {
    await page.route('**/world/t_' + key.replace(',', '_') + '.bin', route => {
      attempts[key]++;
      if (!down.has(key)) { allowedRequests[key]++; return route.continue(); }
      failedRequests[key]++;
      failures.add(route.request().url());
      return route.fulfill({ status: 503 });
    });
  }
  let optional = 0;
  await page.route('**/ipr-3d/t_-2_0.bin', route => {
    optional++;
    failures.add(route.request().url());
    return route.fulfill({ status: 404 });
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await page.evaluate(([x, z]) => {
    const g = window.game;
    window.__originalGame = g;
    g.time.setDate(2026, 12, 10); g.time.seconds = 12 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(x, z, 0);
    g.rig.yaw = Math.PI / 2; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, toLocal(50.08745, 14.42095));

  // Falešné hodiny posouvají prodlevy retry bez čekání na sekundy skutečného času.
  // Každý krok spustí i snímky hry, takže se normálně zpracují worker i fronta dlaždic.
  // Přečíst a zastavit hodiny ve stejném kroku, bez cesty mezi procesy.
  await page.evaluate(() => globalThis.__pwClock.controller.pauseAt(Date.now()));
  const advanceUntil = async (predicate, label, maxMs = 60_000, stepMs = 100, arg) => {
    for (let elapsed = 0; elapsed <= maxMs; elapsed += stepMs) {
      const value = await page.evaluate(predicate, arg);
      if (value) return value;
      await page.clock.runFor(stepMs);
      await new Promise(resolve => setImmediate(resolve));
    }
    throw new Error(`Vypršel falešný čas při čekání na ${label}`);
  };
  const withClock = async (promise, label, maxMs = 60_000, stepMs = 50) => {
    let state = 'pending', value, error;
    Promise.resolve(promise).then(v => { state = 'done'; value = v; }, e => { state = 'error'; error = e; });
    for (let elapsed = 0; state === 'pending' && elapsed <= maxMs; elapsed += stepMs) {
      await page.clock.runFor(stepMs);
      await new Promise(resolve => setImmediate(resolve));
    }
    if (state === 'pending') throw new Error(`Vypršel falešný čas při ${label}`);
    if (state === 'error') throw error;
    return value;
  };
  const placeholderReady = (keys) => page.evaluate(required => {
    const { world: w, player: { pos } } = window.game;
    return w.lodDone && !w.pendingApply && w.isAreaLoaded(pos.x, pos.z, w.loadRadius)
      && required.every(key => w.placeholders.has(key));
  }, keys);
  const waitScene = async (required = []) => {
    for (let elapsed = 0; elapsed <= 120_000; elapsed += 100) {
      if (await placeholderReady(required)) return;
      await page.clock.runFor(100);
      await new Promise(resolve => setImmediate(resolve));
    }
    throw new Error('Vypršel falešný čas při čekání na scénu');
  };
  const recover = async key => {
    down.delete(key);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await advanceUntil(key => {
      const w = window.game.world;
      return w.tiles.has(key) && !w.placeholders.has(key) && !w.pendingApply;
    }, `${key} po obnově`, 60_000, 100, key);
    await waitScene();
  };
  const camera = () => page.evaluate(() => window.game.camera.matrixWorld.toArray());
  await waitScene([...down]);
  const failedBeforeRecovery = { ...failedRequests };
  for (const key of down) assert.ok(failedBeforeRecovery[key] >= 9,
    `${key}: očekávány alespoň tři skupiny po třech pokusech HTTP; dostáno ${failedBeforeRecovery[key]}`);
  const sample = await prepareBudget(page);
  const shot = await camera();
  await assert.rejects(withClock(sample(1), 'odmítnutí náhradní dlaždice'), /prázdné náhrady \[0,0\]/);
  console.log('Odmítnuto: 0,0 uvnitř okruhu, 1,1 mimo něj', attempts, 'kamera', shot);

  for (const key of ['0,0', '1,1']) {
    await recover(key);
    const measured = await withClock(sample(1), `měření po obnově ${key}`);
    const { tiles, ipr } = measured;
    assert.ok(checkScene(measured, capsFor('center', 'center:old-town')).ok);
    assert.ok(tiles.includes('0,0') && !tiles.includes('1,1'));
    const result = await page.evaluate(key => {
      const g = window.game, p = g.player.pos;
      return {
        sameGame: window.__originalGame === g,
        empty: g.world.measurementStatus(p.x, p.z, g.world.loadRadius).placeholders,
        buildings: g.world.tiles.get(key).data.buildings.length,
        indices: g.buildings.tiles.get(key).meshes.reduce((n, m) => n + m.geometry.index.count, 0),
      };
    }, key);
    assert.deepEqual(result.empty, [...down]);
    assert.ok(result.sameGame && result.buildings && result.indices && measured.calls && measured.tris);
    const current = await camera();
    assert.ok(shot.every((v, i) => Math.abs(v - current[i]) < 1e-6), 'Změnila se kamera');
    assert.equal(optional, 1);
    assert.deepEqual(ipr.roofs['-2,0'], { near: false, lod: false });
    assert.ok(tiles.includes('-2,0') && (!tiles.includes('-3,0') || ipr.roofs['-3,0'].lod));
    assert.deepEqual(ipr.roofs['-1,0'], { near: true, lod: true }, 'Chyba staršího doplňku nevyřadila D4.');
    assert.deepEqual(ipr.roofs['-2,-1'], { near: true, lod: true }, 'Chyba staršího doplňku nevyřadila D5.');
    if (tiles.includes('-5,0')) assert.ok(ipr.roofs['-5,0'].lod, 'Ze Staroměstského náměstí kontrolujeme vzdálený hřeben D6.');
    console.log('Změřeno po obnově', key, JSON.stringify({ ...result, ...measured }));
    assert.equal(allowedRequests[key], 1, `${key}: po prvním úspěchu nesmí přijít další požadavek`);
  }
  for (const key of ['0,0', '1,1']) {
    assert.ok(failedRequests[key] >= 9, `${key}: počet chyb ${failedRequests[key]} je pod požadovaným minimem`);
    assert.equal(allowedRequests[key], 1, `${key}: přesně jeden požadavek po obnově, potom žádný navíc`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
