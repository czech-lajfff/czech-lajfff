// Verify the seasonal lido dive, its scoring, and a river race persisted through SportSession.
// Usage: GAME_URL=http://localhost:5173/ node tests/dev/water-sports.mjs [screenshot directory]
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const before = process.argv.includes('--before');
const out = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? 'test-results/water-sports';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message + '\n' + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page, { buttonTimeout: 30_000, ready: false });
  await page.waitForFunction(() => window.game?.waterSports, null, { timeout: 120_000 });
  const check = (name, ok, info = '') => {
    console.log(`${ok ? '✔' : '✘'} ${name}${info ? `: ${info}` : ''}`);
    if (!ok) failures.push(name);
  };
  const failures = [];
  const wait = (ms) => page.waitForTimeout(ms);
  const loaded = async (x, z) => page.waitForFunction(([x, z]) => window.game.world.missingAround(x, z).missing === 0, [x, z], { timeout: 120_000 });
  const place = async (x, z, yaw, distance = 28) => {
    await page.evaluate(([x, z, yaw, distance]) => {
      const g = window.game;
      g.player.spawn(x, z, yaw);
      g.rig.yaw = yaw; g.rig.pitch = 0.27; g.rig.targetDistance = distance; g.rig.distance = distance;
      g.rig.target.copy(g.player.pos); g.rig.snap();
    }, [x, z, yaw, distance]);
    await loaded(x, z);
    await wait(700);
  };
  const board = await page.evaluate(() => window.game.waterSports.boardPoint);
  const raceStart = await page.evaluate(() => window.game.waterSports.raceStartPoint);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 7, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 24, true);
    g.economy.money = 10_000;
  });

  const camera = async (position, target) => {
    await page.evaluate(([position, target]) => {
      const g = window.game;
      g.originalWaterCameraUpdate ??= g.rig.update;
      g.rig.update = () => {};
      g.camera.position.set(...position);
      g.camera.lookAt(...target);
    }, [position, target]);
  };
  const shot = async (name) => {
    await page.evaluate(() => { window.game.pauseMenu.open = true; });
    try {
      await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88, timeout: 30_000 * T });
    } finally {
      await page.evaluate(() => { window.game.pauseMenu.open = false; });
    }
  };
  const step = (dt) => waitForSim(page, dt, Math.max(30_000, dt * 6000));

  await place(board.x, board.z + (before ? 0 : 5.48), Math.PI, 22);
  const boardState = await page.evaluate(async (before) => {
    const g = window.game, q = g.waterSports.boardPoint;
    const { Vector3, Raycaster } = await import('/node_modules/three/build/three.module.js');
    const z = q.z + (before ? 0 : 1.65);
    const surface = g.collision.groundAt(q.x, z);
    g.player.spawn(q.x, q.z + (before ? 0 : 5.48), Math.PI);
    const entry = g.collision.groundAt(q.x, q.z - (before ? 3.5 : 5.7), -Infinity);
    const site = g.waterSports['site']?.obj;
    const pier = site?.getObjectByName('public-lido-pier');
    const springboard = site?.getObjectByName('public-lido-diving-board');
    const samples = [];
    if (pier && springboard) {
      site.updateMatrixWorld(true);
      const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
      for (const x of [-0.69, 0, 0.69]) for (const dz of [-3.1, -2.5, 0.1, 0.55, 1.2, 2.2, 3.8, 5.17]) {
        ray.ray.origin.set(q.x + x, surface.y + 3, q.z + dz);
        const model = ray.intersectObjects(dz < 0.5 ? [springboard] : [pier], false)[0]?.point.y;
        const collision = g.waterSports.boardSurface(q.x + x, q.z + dz);
        samples.push(model !== undefined && collision !== undefined && Math.abs(model - collision) < 0.09);
      }
    }
    return { water: surface.water, y: surface.y, level: entry.level, depth: entry.level - entry.y,
      entryWater: entry.water, visual: !!site, open: g.waterSports['openNow'], samples,
      profile: Array.from({ length: 15 }, (_, i) => {
        const z = q.z + i - 8;
        return [i - 8, g.terrain.heightAt(q.x, z), g.collision.groundAt(q.x, z, -Infinity).water];
      }),
    };
  }, before);
  check('letní provoz a viditelné molo', !boardState.water && boardState.open && boardState.visual, JSON.stringify(boardState));
  if (!before) {
    check('prkno a nájezd lícují s kolizí', boardState.samples.length === 24 && boardState.samples.every(Boolean));
    check('místo dopadu je v řece a má ve hře alespoň 2,5 m', boardState.entryWater && boardState.depth >= 2.5);
  }
  await camera([board.x + 8.5, boardState.y + 1.6, board.z - 1.9], [board.x, boardState.y + 0.25, board.z - 1.9]);
  await shot('skok-00');
  if (!before) {
    await page.evaluate(() => { window.game.rig.yaw = Math.PI; });
    await page.keyboard.down('w');
    await page.waitForFunction(() => window.game.player.pos.z <= window.game.waterSports.boardPoint.z + 1.97,
      null, { timeout: 15_000 * T });
    await page.keyboard.up('w');
    await step(0.14);
  }
  await step(0.1);
  console.log('Před přípravou', await page.evaluate(() => {
    const g = window.game, p = g.player;
    return { pos: p.pos.toArray(), onGround: p.onGround, swim: p.swimming, mode: p.mode, travel: g.canTravel,
      ui: g.input.uiOpen, sport: g.sport.current?.state, prompt: document.querySelector('#hud-prompt')?.textContent };
  }));
  if (before) await page.evaluate(() => window.game.waterSports.startDive());
  else await page.keyboard.press('e');
  if (!before) {
    await page.waitForFunction(() => window.game.waterSports.diveReady, null, { timeout: 30_000 * T });
    await page.evaluate(() => { window.game.rig.yaw = Math.PI; });
    await page.keyboard.down('w');
    for (let i = 1; i <= 3; i++) {
      await step(0.39);
      await shot(`skok-0${i}`);
    }
    await page.waitForFunction(() => window.game.player.pos.z <= window.game.waterSports.boardPoint.z - 2.37, null, { timeout: 5000 * T });
    await page.keyboard.down('Space');
  } else {
    await page.keyboard.down('w');
    await page.keyboard.down('Space');
  }
  await page.waitForFunction(() => window.game.waterSports.isDiving, null, { timeout: 5000 * T });
  check('odraz zahájí skok přes SportSession', await page.evaluate(() => window.game.sport.active || !!window.game.waterSports.lastDiveAssessment));
  for (let i = 4; i <= 13; i++) {
    await step(0.11);
    if (i === 8) { await page.keyboard.up('w'); await page.keyboard.up('Space'); }
    await shot(`skok-${String(i).padStart(2, '0')}`);
  }
  await page.keyboard.up('w'); await page.keyboard.up('Space');
  await page.waitForFunction(() => !window.game.waterSports.isDiving, null, { timeout: 20_000 * T });
  const dive = await page.evaluate(() => ({ assessment: window.game.waterSports.lastDiveAssessment, record: window.game.sport.serialize().disciplineScores.dive,
    seconds: window.game.sport.serialize().routeTimes['stvanice-dive'] }));
  check('energie vstupu určí šplouchnutí a známka se zapíše', !!dive.assessment && dive.assessment.splashEnergy > 0 && dive.record === dive.assessment.score && dive.seconds > 0, JSON.stringify(dive));

  // Start the race through the normal water interaction, then deterministically step the same
  // SportSession route to verify timing, buoy crossings, and the teleport limit.
  await place(raceStart.x, raceStart.z, Math.PI / 2, 24);
  const startWater = await page.evaluate(() => window.game.player.swimming);
  check('startovní bóje leží v řece a hráč na ní plave', startWater);
  await step(0.1);
  if (before) await page.evaluate(() => window.game.waterSports.startRace());
  else await page.keyboard.press('e');
  await page.waitForFunction(() => window.game.waterSports.isRacing, null, { timeout: 5000 });
  await wait(400);
  await page.evaluate(() => { const n = document.getElementById('hud-notify'); if (n) n.innerHTML = ''; });
  for (let i = 0; i < 6; i++) {
    const look = await page.evaluate(() => {
      const { waterSports: sport, player } = window.game;
      const x = sport.raceStartPoint.x + 2 + sport.race.opponents[0].distance;
      return { x, z: sport.raceStartPoint.z, y: player.waterLevel };
    });
    await camera([look.x + 1.9, look.y + 0.69, look.z + 5.3], [look.x, look.y + 0.28, look.z]);
    await step(0.18);
    await shot(`zavod-0${i + 1}`);
  }
  const raceResult = await page.evaluate(() => {
    const g = window.game, state = g.sport.current;
    g.paused = true;
    if (!state || state.state !== 'active') return { state: state?.state, records: g.sport.serialize() };
    const route = state.route, finalGate = route.gates.at(-1), finishX = (finalGate.a.x + finalGate.b.x) / 2;
    const p = g.player, level = p.waterLevel, z = g.waterSports.raceStartPoint.z;
    let x = p.pos.x;
    for (let step = 0; step < 100 && g.sport.active; step++) {
      x = Math.min(finishX + 1, x + 2);
      p.pos.set(x, level - 1.15, z); p.swimming = true; p.onGround = false;
      g.simTime += 2.5;
      g.waterSports.update(2.5); g.sport.update();
    }
    g.waterSports.update(0.02);
    return { state: g.sport.current?.state, result: g.sport.current?.state === 'done' ? g.sport.current.result : null, records: g.sport.serialize() };
  });
  check('hráč projede bójemi a čas i umístění se uloží', raceResult.state === 'done' && raceResult.records.routeTimes['stvanice-swim'] > 0 && raceResult.records.disciplineScores.swim > 0, JSON.stringify(raceResult));

  // The saved SportRecords entry is visible again in the phone app.
  await page.evaluate(() => { window.game.phone.toggle(true); });
  await page.waitForSelector('#phone [data-a="water-sports-records"]');
  await page.click('#phone [data-a="water-sports-records"]');
  const phone = await page.locator('#phone').innerText();
  check('telefon zobrazuje nejlepší čas a známku', phone.includes('Nejlepší čas mezi bójemi') && phone.includes('Nejlepší známka za skok'));
  check('prohlížeč bez chyb v konzoli', errors.length === 0, errors.join(' | '));
  if (failures.length) process.exitCode = 1;
} finally {
  await browser.close();
}
