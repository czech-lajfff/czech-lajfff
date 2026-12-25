// Basketbal 1 na 1 na veřejném OSM hřišti: vstup, dotykové nabíjení, fyzické odrazy a zápis sportRun.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, gameUrl, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/basketball';
mkdirSync(out, { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'medium');
url.searchParams.set('touch', '1');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  await fixClock(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 30_000 * T });

  const [courtX, courtZ] = toLocal(50.099697, 14.450633); // OSM way/433244966, Praha 7, access=yes.
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { x: courtX, z: courtZ });
  await page.waitForFunction(({ x, z }) => window.game.world.isAreaLoaded(x, z, 80),
    { x: courtX, z: courtZ }, { timeout: 30_000 * T });
  await page.waitForFunction(({ x, z }) => {
    const g = window.game;
    return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && !g.terrain.uploading;
  }, { x: courtX, z: courtZ }, { timeout: 120_000 * T, polling: 100 });
  const spawn = await page.evaluate(async ({ x, z }) => {
    const g = window.game;
    let pitch;
    for (const tile of g.world.tilesNear(x, z, 100)) {
      const area = tile.data.areas.find(a => a.id === 433244966 && a.pitch?.sport === 'basketball');
      if (area) { pitch = area.pitch; break; }
    }
    const { hasPublicBasketballAccess } = await import('/src/data/basketballCourts.ts');
    if (!pitch || !hasPublicBasketballAccess(433244966)) throw new Error('Basketbalové hřiště není označeno jako veřejně přístupné.');
    const { pitchEquipment } = await import('/src/world/pitchLayout.ts');
    const { fromCourt, rimLocalZ } = await import('/src/sports/basketballRules.ts');
    const equipment = pitchEquipment(pitch).filter(e => e.kind === 'hoop');
    if (equipment.length !== 2) throw new Error(`Očekávány dva zakreslené koše, nalezeno ${equipment.length}.`);
    const e = equipment[0], side = Math.cos(e.h - pitch.h) >= 0 ? -1 : 1;
    const rimX = e.x + Math.sin(e.h) * e.reach, rimZ = e.z + Math.cos(e.h) * e.reach;
    const shooter = fromCourt(pitch, 0.35, rimLocalZ(pitch, side) - side * 5.8);
    const yaw = Math.atan2(rimX - shooter.x, rimZ - shooter.z);
    g.player.spawn(shooter.x, shooter.z, yaw);
    g.rig.follow = false; g.rig.yaw = yaw; g.rig.pitch = 0.08;
    g.rig.targetDistance = g.rig.distance = 6; g.rig.target.copy(g.player.pos); g.rig.snap();
    return { id: 433244966, x: shooter.x, z: shooter.z, yaw, heading: e.h, reach: e.reach,
      baseX: e.x, baseY: g.terrain.heightAt(e.x, e.z), baseZ: e.z, pitch };
  }, { x: courtX, z: courtZ });
  await page.waitForFunction(({ x, z }) => {
    const g = window.game;
    return g.world.isAreaLoaded(x, z, 80) && [...g.pitchFurniture.basketballCourts.values()].flat().some(c => c.id === 433244966);
  }, { x: spawn.x, z: spawn.z }, { timeout: 30_000 * T });
  await page.waitForFunction(() => window.game.offers.some(o => o.key === 'KeyE' && /basketbal/i.test(o.label)), null,
    { timeout: 15_000 * T });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.basketball.active && !document.getElementById('hud-basketball').hidden,
    null, { timeout: 10_000 * T });
  await page.waitForFunction(() => {
    const button = document.querySelector('#touch [data-touch="shoot"]');
    return button && !button.classList.contains('hidden');
  }, null, { timeout: 10_000 * T });

  const opening = await page.evaluate(() => {
    const g = window.game, s = g.basketball.snapshot();
    return { s, ballVisible: g.scene.getObjectByName('basketball-match-ball')?.visible,
      opponentVisible: g.scene.getObjectByName('basketball-opponent')?.visible,
      shootVisible: !!document.querySelector('#touch [data-touch="shoot"]:not(.hidden)') };
  });
  assert.equal(opening.s.courtId, 433244966);
  assert.deepEqual([opening.ballVisible, opening.opponentVisible, opening.shootVisible], [true, true, true]);
  await page.evaluate(() => {
    const g = window.game; g.hud.notify = () => {};
    document.querySelectorAll('#hud-notify .notify').forEach(el => el.remove());
  });
  await page.screenshot({ path: `${out}/basketball-1v1.png` });

  // Zasáhneme skutečné kolidery obroučky a desky stejným fyzikálním tělesem jako míč utkání.
  const rebounds = await page.evaluate(async () => {
    const g = window.game, hoop = g.basketball.snapshot().target;
    const {
      BASKETBALL_BACKBOARD_FROM_RIM, BASKETBALL_BACKBOARD_Y, BASKETBALL_BALL_RADIUS,
      BASKETBALL_BALL_MASS, BASKETBALL_BALL_RESTITUTION,
      BASKETBALL_RIM_CENTER_RADIUS, BASKETBALL_RIM_HEIGHT, BASKETBALL_RIM_TUBE_RADIUS,
    } = await import('/src/sports/basketballRules.ts');
    const normal = { x: Math.sin(hoop.heading), z: Math.cos(hoop.heading) };
    const localX = { x: Math.cos(hoop.heading), z: -Math.sin(hoop.heading) };
    const base = (u, v) => ({ x: hoop.x + normal.x * v + localX.x * u,
      y: hoop.y + BASKETBALL_BACKBOARD_Y, z: hoop.z + normal.z * v + localX.z * u });
    const go = async (start, velocity, duration) => {
      const body = g.physics.createBasketballBall(start, BASKETBALL_BALL_RADIUS, BASKETBALL_BALL_MASS, BASKETBALL_BALL_RESTITUTION);
      if (!body) throw new Error('Rapier nepřipravil testovací míč.');
      body.place(start, velocity);
      await g.waitSim(duration);
      const p = { set(x, y, z) { Object.assign(this, { x, y, z }); } };
      const v = { set(x, y, z) { Object.assign(this, { x, y, z }); } };
      const q = { set(x, y, z, w) { Object.assign(this, { x, y, z, w }); } };
      body.read(p, v, q); body.dispose();
      return { p, v };
    };
    const boardZ = hoop.reach - BASKETBALL_BACKBOARD_FROM_RIM;
    const boardStart = { ...base(0, boardZ + 0.55), y: hoop.y + BASKETBALL_BACKBOARD_Y };
    const board = await go(boardStart, { x: -normal.x * 4, y: 0, z: -normal.z * 4 }, 0.18);
    const boardNormalSpeed = board.v.x * normal.x + board.v.z * normal.z;
    const ringLocalX = BASKETBALL_RIM_CENTER_RADIUS + BASKETBALL_RIM_TUBE_RADIUS + BASKETBALL_BALL_RADIUS + 0.06;
    const ringStart = { ...base(ringLocalX, hoop.reach), y: hoop.y + BASKETBALL_RIM_HEIGHT };
    const ring = await go(ringStart, { x: -localX.x * 3, y: 0, z: -localX.z * 3 }, 0.12);
    const ringNormalSpeed = ring.v.x * localX.x + ring.v.z * localX.z;
    return { boardNormalSpeed, ringNormalSpeed };
  });
  assert.ok(rebounds.boardNormalSpeed > 0.5, `míč se od desky neodrazil: ${JSON.stringify(rebounds)}`);
  assert.ok(rebounds.ringNormalSpeed > 0.4, `míč se od obroučky neodrazil: ${JSON.stringify(rebounds)}`);

  // Na dotykovém tlačítku se nabíjí skutečná střela; test poté dorovná sílu na přesný balistický pokus.
  const shoot = page.locator('#touch [data-touch="shoot"]');
  const box = await shoot.boundingBox();
  assert.ok(box, 'Chybí dotykové tlačítko střely.');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => {
    const g = window.game, s = g.basketball.snapshot();
    return s?.charging && s.charge > 0.28 && s.ball.y > g.player.pos.y + 1.8;
  }, null, { timeout: 10_000 * T });
  const shotSetup = await page.evaluate(async () => {
    const g = window.game, s = g.basketball.snapshot();
    const { ballisticVelocity, playerShotVelocity } = await import('/src/sports/basketballRules.ts');
    const from = { x: s.ball.x, y: s.ball.y, z: s.ball.z };
    const to = { x: s.target.rimX, y: s.target.rimY, z: s.target.rimZ };
    const aimYaw = Math.atan2(to.x - from.x, to.z - from.z);
    g.rig.yaw = aimYaw; g.rig.pitch = 0.08;
    const velocity = ballisticVelocity(from, to, 0.82);
    if (!velocity) throw new Error('Z testovací pozice nevede balistický hod.');
    const charge = (Math.hypot(velocity.x, velocity.y, velocity.z) - 6.8) / 3.9;
    g.basketball.charge = charge;
    const button = document.querySelector('#touch [data-touch="shoot"]');
    button.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', bubbles: true }));
    // Jeden řízený simulační vstup spotřebuje uvolnění ve stejném kroku, aby test nebyl závislý na FPS.
    g.basketball.updateBeforePlayer(0);
    return { charge, range: Math.hypot(to.x - from.x, to.z - from.z), aimYaw, rigYaw: g.rig.yaw, pitch: g.rig.pitch,
      expected: playerShotVelocity(g.rig.yaw, g.rig.pitch, charge), from, to };
  });
  assert.ok(shotSetup.charge >= 0 && shotSetup.charge <= 1, JSON.stringify(shotSetup));
  await page.mouse.up();
  await page.waitForFunction(() => window.game.basketball.snapshot()?.shotBy === 'player', null,
    { timeout: 8_000 * T });
  const released = await page.evaluate(() => window.game.basketball.snapshot());
  assert.ok(Math.hypot(released.ball.vx, released.ball.vy, released.ball.vz) > 6, 'Stisk střelu nevypustil jako dynamický míč.');
  // Řízený sestup středem obroučky ověří bodování i napojení na sportRun nezávisle na FPS hráčského hodu.
  await page.evaluate(() => {
    const g = window.game, b = g.basketball, s = b.snapshot(), m = b.match;
    const start = { x: s.target.rimX, y: s.target.rimY + 0.34, z: s.target.rimZ };
    b.ball.place(start, { x: 0, y: -1.4, z: 0 });
    b.ballPosition.set(start.x, start.y, start.z);
    b.ballPrevious.set(start.x, start.y, start.z);
    m.possession = 'loose'; m.shotBy = m.lastShotBy = 'player';
    m.shotOrigin = { x: g.player.pos.x, z: g.player.pos.z };
    m.flightSeconds = 0;
  });
  await page.waitForFunction(() => window.game.basketball.snapshot()?.playerScore > 0, null,
    { timeout: 8_000 * T, polling: 100 });
  const scored = await page.evaluate(() => ({ match: window.game.basketball.snapshot(), run: window.game.sport.current }));
  // míč propadne síťkou až k zemi a teprve pak ho rozehrává soupeř
  assert.equal(scored.match.possession, 'loose');
  await page.waitForFunction(() => { const s = window.game.basketball.snapshot(); return s && s.possession === 'loose' && s.ball.y < s.target.y + 0.4; }, null, { timeout: 8_000 * T, polling: 20 });
  await page.waitForFunction(() => window.game.basketball.snapshot()?.possession === 'opponent', null, { timeout: 8_000 * T, polling: 50 });
  assert.equal(scored.run.score, scored.match.playerScore);
  assert.ok(scored.match.playerScore === 1 || scored.match.playerScore === 2);
  // Dráha první střely soupeře pro rozbor, kdyby nepropadla.
  await page.evaluate(() => {
    const g = window.game, path = window.shotPath = [], update = g.basketball.updateAfterPhysics;
    g.basketball.updateAfterPhysics = function (dt, ...rest) {
      const result = update.call(this, dt, ...rest), s = this.snapshot(), r = v => Math.round(v * 100) / 100;
      if (s?.shotBy === 'opponent' && path.length < 80) path.push([r(dt), r(s.ball.x - s.target.rimX), r(s.ball.y - s.target.rimY), r(s.ball.z - s.target.rimZ),
        r(s.ball.vx), r(s.ball.vy), r(s.ball.vz), r(g.player.pos.x - s.target.rimX), r(g.player.pos.z - s.target.rimZ)]);
      return result;
    };
  });
  await page.waitForFunction(() => window.game.basketball.snapshot()?.shotBy === 'opponent', null,
    { timeout: 10_000 * T, polling: 100 });
  const ai = await page.evaluate(() => window.game.basketball.snapshot());
  assert.equal(ai.shotBy, 'opponent', 'AI musí dojít k míči a zahájit vlastní střelu.');
  // Míč vylétá z rukou před soupeřem, tedy blíž ke koši než on sám.
  const reach = (p) => Math.hypot(ai.target.rimX - p.x, ai.target.rimZ - p.z);
  assert.ok(reach(ai.ball) < reach(ai.opponent), `Střela soupeře začíná za jeho zády: ${JSON.stringify(ai)}`);
  // První střela soupeře míří 4 cm od středu: bez zásahu do míče musí opravdu propadnout obroučkou.
  try {
    await page.waitForFunction(() => window.game.basketball.snapshot()?.opponentScore > 0, null,
      { timeout: 8_000 * T, polling: 100 });
  } catch (error) {
    console.log(`střela soupeře: ${JSON.stringify(ai)}\ndráha: ${JSON.stringify(await page.evaluate(() => window.shotPath))}`);
    throw error;
  }
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => !window.game.basketball.active, null, { timeout: 5_000 * T });
  const after = await page.evaluate(() => ({ run: window.game.sport.current, records: window.game.sport.serialize(), panel: document.getElementById('hud-basketball').hidden }));
  assert.deepEqual(after.run, { state: 'failed', reason: 'cancelled' });
  assert.deepEqual(after.records, { routeTimes: {}, disciplineScores: {}, routeGhosts: {} });
  assert.equal(after.panel, true);
  assert.deepEqual(errors, []);
  console.log(`✓ hřiště OSM ${spawn.id}: dotyková střela ${scored.match.playerScore} bodů, soupeř zahájil střelu, obroučka i deska fyzicky odrážejí, zrušení bez rekordu; bez chyb v konzoli`);
} finally {
  await browser.close();
}
