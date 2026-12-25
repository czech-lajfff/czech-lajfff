// Hratelný průchod od OSM lokality: vysoká stěna s lanem, boulder, únava a dopad na žíněnku.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchBrowser, checkRenderer, gameUrl, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/climbing';
await mkdir(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { input: 'mouse', buttonTimeout: 60_000 * T, ready: false });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 180_000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.city.realWeather = false;
    g.city.weather.force('clear', 999, true);
    g.time.seconds = 15 * 3600;
  });

  const sites = await page.evaluate(async () => {
    const { STRAHOV_CLIMBING_WALL, SMICHOV_BOULDER_SITE } = await import('/src/data/climbingSites.ts');
    return { wall: STRAHOV_CLIMBING_WALL, boulder: SMICHOV_BOULDER_SITE };
  });
  const waitArea = async (point) => page.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 80),
    [point.x, point.z], { timeout: 60_000 * T });
  const key = async code => page.keyboard.press(code);
  const chooseFirstRoute = async () => {
    await page.waitForSelector('#dialog:not(.hidden) .opts button', { timeout: 15_000 * T });
    await page.locator('#dialog:not(.hidden) .opts button').first().click();
    await page.waitForFunction(() => window.game.climbing.active, null, { timeout: 10_000 * T });
  };
  const step = async (count) => page.evaluate((count) => {
    const g = window.game;
    for (let i = 0; i < count && g.climbing.active; i++) {
      g.input.setVirtual('KeyW', 1);
      g.climbing.update(1 / 60);
      g.input.setVirtual('KeyW', 0);
      g.input.endFrame();
      g.climbing.update(0.5);
      g.climbing.update(0.5);
      g.climbing.update(0.5);
      g.climbing.update(0.1);
      const session = g.climbing.current;
      if (session?.phase === 'climbing' && session.attempt.currentMove === -1 && session.route.restAfter.includes(session.attempt.moveIndex)) {
        g.input.setVirtual('KeyS', 1);
        for (let rest = 0; rest < 10; rest++) g.climbing.update(0.5);
        g.input.setVirtual('KeyS', 0);
        g.input.endFrame();
      }
      if (g.climbing.current?.phase !== 'climbing') break;
    }
  }, count);

  // Venkovní stěna: skutečný přístup, nabídka E, výběr UIAA cesty a viditelné horní jištění.
  await page.evaluate(({ x, z }) => window.game.player.spawn(x, z, Math.PI), sites.wall);
  await waitArea(sites.wall);
  await page.waitForFunction(() => !!window.game.scene.getObjectByName('climbing-wall-holds'), null, { timeout: 30_000 * T });
  const wall = await page.evaluate(() => {
    const g = window.game, holds = g.scene.getObjectByName('climbing-wall-holds');
    return { holds: holds?.count ?? 0, wall: !!g.scene.getObjectByName('climbing-wall'), visible: holds?.visible ?? false };
  });
  assert.ok(wall.wall && wall.visible && wall.holds >= 300, JSON.stringify(wall));
  await page.evaluate(({ x, z }) => {
    const g = window.game, y = g.terrain.heightAt(x, z), hud = document.getElementById('hud'), mini = document.getElementById('minimap');
    g.player.avatar.root.visible = false;
    if (hud) hud.style.visibility = 'hidden';
    if (mini) mini.style.visibility = 'hidden';
    const stream = document.getElementById('stream-status');
    if (stream) stream.hidden = true;
    document.getElementById('hud-notify')?.replaceChildren();
    g.hud.notify = () => {};
    g.rig.update = () => { g.camera.position.set(x + 8, y + 7, z + 15); g.camera.lookAt(x, y + 5, z); };
  }, { x: sites.wall.x, z: sites.wall.z });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/strahov-overview.png` });
  await page.evaluate(() => {
    const g = window.game, hud = document.getElementById('hud'), mini = document.getElementById('minimap');
    delete g.rig.update;
    g.player.avatar.root.visible = true;
    if (hud) hud.style.visibility = '';
    if (mini) mini.style.visibility = '';
    g.rig.setMode(6, 1.7, false);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await page.screenshot({ path: `${out}/strahov-outdoor.png` });
  await page.waitForFunction(() => window.game.offers?.some(o => o.key === 'KeyE' && o.label.includes('stěnu')), null, { timeout: 20_000 * T });
  await key('KeyE');
  await chooseFirstRoute();
  const start = await page.evaluate(() => {
    const g = window.game, rope = g.scene.getObjectByName('climbing-wall-rope');
    return { kind: g.climbing.current.kind, moves: g.climbing.current.route.moves.length, rope: !!rope?.visible,
      grade: g.climbing.current.route.grade, mode: g.player.mode };
  });
  assert.equal(start.kind, 'wall');
  assert.equal(start.mode, 'climbing');
  assert.ok(start.rope, 'lano musí být vidět už při lezení');
  await page.screenshot({ path: `${out}/strahov-climbing.png` });
  await step(start.moves);
  const reached = await page.evaluate(() => ({
    result: window.game.climbing.current?.result,
    phase: window.game.climbing.current?.phase,
    success: window.game.climbing.current?.attempt.succeeded,
  }));
  assert.equal(reached.result, 'success', JSON.stringify(reached));
  assert.equal(reached.phase, 'falling', JSON.stringify(reached));
  await page.evaluate(() => {
    const g = window.game;
    for (let i = 0; i < 30 && g.climbing.active; i++) g.climbing.update(0.5);
  });
  await page.waitForFunction(() => !window.game.climbing.active, null, { timeout: 15_000 * T });
  await page.screenshot({ path: `${out}/strahov-after.png` });

  // Boulder venue: the mapped point is inside a building, so enter from its nearest mapped footway.
  await page.evaluate(({ x, z }) => window.game.player.spawn(x, z, Math.PI), sites.boulder);
  await waitArea(sites.boulder);
  await page.evaluate(({ x, z }) => window.game.player.spawn(x, z, Math.PI), { x: sites.boulder.entryX, z: sites.boulder.entryZ });
  await page.waitForFunction(() => window.game.offers?.some(o => o.key === 'KeyE' && o.label.includes('boulderingové')), null, { timeout: 20_000 * T });
  await key('KeyE');
  await page.waitForFunction(() => window.game.interiors.current?.type === 'climbing-boulder' && !window.game.fading, null, { timeout: 30_000 * T });
  assert.ok(await page.evaluate(() => !!window.game.interiors.scene.getObjectByName('climbing-boulder-mat')));
  await page.waitForFunction(() => window.game.offers?.some(o => o.key === 'KeyE' && o.label.includes('boulderovou cestu')), null, { timeout: 15_000 * T });
  await key('KeyE');
  await chooseFirstRoute();
  await step(8);
  await page.screenshot({ path: `${out}/boulder-climbing.png` });
  await page.evaluate(() => {
    const g = window.game, s = g.climbing.current;
    if (!s) throw Error('boulderový pokus nezačal');
    // Simulovat vyčerpání po čtyřech skutečných přehmatech a ověřit řízený dopad na podložku.
    s.attempt = { ...s.attempt, reserve: 0.12 };
    g.input.setVirtual('KeyW', 1); g.climbing.update(1 / 60); g.input.setVirtual('KeyW', 0); g.input.endFrame();
    g.climbing.update(0.5);
    for (let i = 0; i < 6 && g.climbing.active; i++) g.climbing.update(0.5);
  });
  await page.waitForFunction(() => !window.game.climbing.active && window.game.player.mode === 'foot', null, { timeout: 15_000 * T });
  const landing = await page.evaluate(() => ({ y: window.game.player.pos.y, inside: !!window.game.interiors.scene,
    mat: !!window.game.interiors.scene?.getObjectByName('climbing-boulder-mat') }));
  assert.ok(landing.inside && landing.mat && landing.y >= 0 && landing.y < 0.2, JSON.stringify(landing));
  await page.screenshot({ path: `${out}/boulder-landing.png` });
  await page.evaluate(() => window.game.interiors.exit());
  await page.waitForFunction(() => !window.game.interiors.scene && !window.game.fading, null, { timeout: 15_000 * T });
  assert.equal(await page.evaluate(() => window.game.player.mode), 'foot');
  assert.deepEqual(errors, []);
  console.log(`✓ UIAA ${start.grade} na laně (${start.moves} kroků), boulder na podložku, ${wall.holds} instancovaných chytů; bez chyb v konzoli`);
} finally {
  await browser.close();
}
