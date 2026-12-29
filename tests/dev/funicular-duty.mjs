// Celá směna petřínské lanovky: datum DPP, dveře, signalizace, Nebozízek, míjení a obě jízdy.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.env.FUNICULAR_SHOTS ?? 'test-results/funicular-duty';
mkdirSync(out, { recursive: true });
const touch = process.env.FUNICULAR_TOUCH === '1';
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: Number(process.env.FUNICULAR_WIDTH ?? 1280), height: Number(process.env.FUNICULAR_HEIGHT ?? 720) },
    hasTouch: touch, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const shot = name => page.screenshot({ path: `${out}/${name}.png`, style: touch ? undefined : '#hud { visibility: hidden }' });
  const sequence = async name => {
    if (process.env.FUNICULAR_SERIES !== '1') return;
    for (let frame = 0; frame < 5; frame++) {
      if (frame) await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
      await shot(`${name}-${frame}`);
    }
  };
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const url = gameUrl(); url.searchParams.set('quality', 'medium');
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await startGame(page, { buttonTimeout: 30_000, ready: false });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240_000 });
  await clearWeather(page);

  const stops = await page.evaluate(() => {
    const g = window.game;
    const up = g.transitSys.lines.find(l => l.route.mode === 'funicular' && l.variant.stops[0]?.name === 'Újezd'
      && l.variant.stops.some(s => s.name === 'Nebozízek'));
    const down = g.transitSys.lines.find(l => l.route.mode === 'funicular' && l.variant.stops[0]?.name === 'Petřín');
    if (!up || !down) throw new Error('V GTFS chybí obě varianty lanovky.');
    return { lower: up.variant.stops[0], middle: up.variant.stops.find(s => s.name === 'Nebozízek'), upper: down.variant.stops[0] };
  });
  const waitTiles = async (x, z) => page.waitForFunction(([x, z]) => window.game.world.missingAround(x, z).missing === 0, [x, z], { timeout: 90_000 * T });
  const placeAtLower = async () => {
    const pos = { x: stops.lower.x + 14, z: stops.lower.z - 10, sx: stops.lower.x, sz: stops.lower.z };
    await page.evaluate(({ x, z, sx, sz }) => {
      const g = window.game;
      g.player.spawn(x, z);
      g.rig.firstPerson = false;
      g.rig.follow = false;
      g.rig.setMode(17, 3.2, false);
      g.rig.yaw = Math.atan2(sx - x, sz - z);
      g.rig.pitch = 0.14;
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, pos);
    await waitTiles(pos.x, pos.z);
    await page.waitForTimeout(500);
  };
  await placeAtLower();

  // Ohlášená březnová výluka zablokuje směnu a cestující dostane informaci místo nabídky práce.
  const closure = await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2027, 3, 14); g.time.seconds = 12 * 3600;
    await g.waitSim(0.7);
    const up = g.transitSys.lines.find(l => l.route.mode === 'funicular' && l.variant.stops.some(s => s.name === 'Nebozízek'));
    return { active: g.transitSys.lineActive(up), status: g.funicularDuty.active };
  });
  assert.deepEqual(closure, { active: false, status: false }, 'na plánované odstávce se linka ani směna nenabízí');
  await page.waitForFunction(() => window.game.offers.some(o => o.key === 'KeyE' && o.label.includes('provozní informace')));
  await page.evaluate(() => window.game.offers.find(o => o.key === 'KeyE' && o.label.includes('provozní informace')).action());
  await page.evaluate(() => { const g = window.game; g.hud.closeDialog(); g.time.setDate(2026, 12, 18); g.time.seconds = 9 * 3600 + 60; });
  await placeAtLower();
  await page.waitForTimeout(7000);
  await page.waitForFunction(() => window.game.offers.some(o => o.key === 'KeyF' && o.label.includes('Obsluha lanovky')));

  const ordinaryTurnaround = await page.evaluate(() => {
    const g = window.game, transit = g.transitSys;
    const car = transit.cars.find(car => car.kind === 'funicular' && car.line.variant.stops[0]?.name === 'Újezd');
    if (!car) throw new Error('Běžný vůz na újezdské straně chybí.');
    const saved = { line: car.line, s: car.s, next: car.next, speed: car.speed, dwell: car.dwell, stoppedAt: car.stoppedAt };
    const position = g.player.pos;
    car.s = car.line.track.length;
    transit.place(car, position);
    const before = car.mesh.rotation.y;
    const lampBefore = car.mesh.userData.funicularLights[0].material.color.getHex();
    transit.turnAround(car);
    transit.place(car, position);
    const after = car.mesh.rotation.y;
    const lampAfter = car.mesh.userData.funicularLights[0].material.color.getHex();
    Object.assign(car, saved);
    transit.place(car, position);
    return { difference: Math.atan2(Math.sin(after - before), Math.cos(after - before)), lampBefore, lampAfter };
  });
  assert.ok(Math.abs(ordinaryTurnaround.difference) < 0.25, 'běžný vůz se na konečné neotočí');
  assert.notEqual(ordinaryTurnaround.lampAfter, ordinaryTurnaround.lampBefore, 'při obratu se přepnou čelní svítilny');

  // Skutečná interakce F zahájí službu od dolní stanice. Vůz je ve sklonu trati a cestující jsou na podlaze.
  const pressAction = key => touch ? page.locator(`[data-touch="${key}"]`).tap() : page.keyboard.press(key);
  await pressAction('f');
  await page.waitForFunction(() => window.game.funicularDuty.active && window.game.funicularDuty.shift.phase === 'doors', null, { timeout: 20_000 * T });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const g = window.game, sh = g.funicularDuty.shift;
    g.rig.firstPerson = false; g.rig.follow = false; g.rig.setMode(18, 3.2, false);
    g.rig.yaw = sh.car.mesh.rotation.y + Math.PI / 2; g.rig.pitch = 0.12;
    g.rig.target.copy(sh.car.mesh.position); g.rig.snap();
  });
  await page.waitForTimeout(300);
  await shot('po-stanice');
  const start = await page.evaluate(() => {
    const g = window.game, sh = g.funicularDuty.shift;
    const cabin = g.cabinPeople.cabins.get(sh.car.mesh);
    const slots = g.cabinPeople.people.slots;
    const floorError = (cabin?.riders ?? []).map(({ id }, index) =>
      { const p = sh.car.mesh.worldToLocal(g.player.pos.clone().set(slots.x[id], slots.y[id], slots.z[id])); return Math.abs(p.y - (0.46 + 0.78 * Math.floor(index / 6))); });
    return { station: sh.station, direction: sh.direction, passengers: sh.passengers,
      visiblePeople: cabin?.riders.length ?? 0, pitch: sh.car.mesh.rotation.x, maxFloorError: Math.max(...floorError),
      chassisPitch: sh.car.mesh.rotation.x + sh.car.mesh.getObjectByName('funicular-chassis').rotation.x,
      stationPeople: g.stopPeople.group.size,
      transparentWindows: sh.car.mesh.getObjectByName('funicular-windows')?.visible ?? false };
  });
  assert.equal(start.station, 'Újezd');
  assert.equal(start.direction, 'up');
  assert.ok(start.passengers > 0);
  assert.ok(start.visiblePeople > 0, 'cestující jsou zobrazeni v kabině');
  assert.ok(start.stationPeople > 0, 'čekající cestující dojdou k otevřeným dveřím');
  assert.ok(Math.abs(start.pitch) < 0.2, `vůz se nakloní jen o odchylku od průměrného sklonu: ${start.pitch}`);
  assert.ok(Math.abs(start.chassisPitch) > 0.08, `podvozek drží sklon koleje: ${start.chassisPitch}`);
  assert.ok(start.maxFloorError <= 0.03, `chodidla leží na podlaze: ${start.maxFloorError} m`);
  assert.equal(start.transparentWindows, true);
  await page.evaluate(() => {
    const g = window.game, sh = g.funicularDuty.shift;
    g.rig.firstPerson = false; g.rig.follow = false; g.rig.setMode(10, 2.2, false); g.rig.pitch = 0.05;
    g.rig.yaw = sh.car.mesh.rotation.y + Math.PI / 2;
    g.rig.target.copy(sh.car.mesh.position); g.rig.snap();
  });
  await page.waitForTimeout(400);
  await shot('po-z-vozu');
  await sequence('nastup');

  const waitExchange = async () => {
    await page.evaluate(() => { window.game.funicularDuty.shift.doorSeconds = 4.1; });
    await page.waitForFunction(() => window.game.offers.some(o => o.key === 'KeyE' && o.label.includes('Zavřít dveře')));
  };
  const closeAndSignal = async () => {
    console.log('Čekám na konec výměny cestujících…');
    await waitExchange();
    console.log('Dveře lze zavřít.');
    await pressAction('e');
    await page.waitForFunction(() => ['signal', 'moving'].includes(window.game.funicularDuty.shift?.phase));
    if (await page.evaluate(() => window.game.funicularDuty.shift.phase === 'signal')) {
      console.log('Signalizuji protistanici.');
      await pressAction('e');
      await page.waitForFunction(() => window.game.funicularDuty.shift?.phase === 'ready');
    }
  };
  const departAtPlannedTime = async () => {
    await page.evaluate(() => {
      const g = window.game, sh = g.funicularDuty.shift;
      if (sh.plannedDeparture == null) throw new Error('Po signalizaci není další odjezd.');
      g.input.setVirtual('KeyW', 1);
      g.time.seconds = sh.plannedDeparture;
      g.funicularDuty.update(0.05);
      g.time.seconds += 0.05;
    });
    await page.waitForFunction(() => window.game.funicularDuty.shift?.phase === 'moving', null, { timeout: 10_000 * T });
  };
  const driveToCurrentStop = async () => page.evaluate(() => {
    const g = window.game, d = g.funicularDuty, sh = d.shift;
    if (!sh) throw new Error('Směna skončila během jízdy.');
    for (let i = 0; i < 1800; i++) {
      if (sh.phase === 'doors') break;
      const remaining = sh.stopTarget - sh.progress;
      const braking = sh.speed * sh.speed / (2 * 0.75) + 0.2;
      const brake = remaining <= braking;
      g.input.setVirtual('KeyW', brake ? 0 : 1);
      g.input.setVirtual('KeyS', brake ? 1 : 0);
      d.update(0.1);
      g.stopPeople.group.update(0.1);
      g.time.seconds += 0.1;
    }
    g.input.setVirtual('KeyW', 0); g.input.setVirtual('KeyS', 0);
    g.transitSys['syncBodies']();
    g.stopPeople.group.update(0.1);
    g.cabinPeople.update(g.transitSys.cars, g.camera.position, g.time.hours, g.peds.dress, g.stopPeople.cabinLoad, false);
    if (sh.phase !== 'doors') throw new Error(`Vůz nedojel k zastávce: ${sh.phase} ${sh.station} ${sh.progress}/${sh.stopTarget}`);
    return { station: sh.station, direction: sh.direction, progress: sh.progress, target: sh.stopTarget,
      yaw: sh.car.mesh.rotation.y, passengers: sh.passengers, completed: sh.completedLegs, figures: g.stopPeople.group.size };
  });

  await closeAndSignal();
  await departAtPlannedTime();
  await sequence('rozjezd');
  // Snímek v otevřené výhybně: oba vozy jedou opačným směrem a mají shodnou rychlost.
  await page.evaluate(() => {
    const g = window.game, d = g.funicularDuty, car = d.shift.car;
    g.rig.firstPerson = false; g.rig.follow = false; g.rig.setMode(24, 4.2, false);
    g.rig.yaw = car.mesh.rotation.y + 0.85; g.rig.pitch = 0.18;
    g.rig.target.copy(car.mesh.position); g.rig.snap();
    g.input.setVirtual('KeyW', 1);
    const sh = d.shift;
    for (let i = 0; i < 1000 && sh.progress < 250; i++) {
      d.update(0.1); g.stopPeople.group.update(0.1); g.time.seconds += 0.1;
    }
    g.transitSys['syncBodies']();
    g.cabinPeople.update(g.transitSys.cars, g.camera.position, g.time.hours, g.peds.dress, g.stopPeople.cabinLoad, false);
  });
  await page.waitForFunction(() => {
    const s = window.game.funicularDuty.shift;
    return s && s.direction === 'up' && s.progress >= 250 && s.speed > 1;
  }, null, { timeout: 10_000 * T });
  const crossing = await page.evaluate(() => {
    const g = window.game, sh = g.funicularDuty.shift;
    return { progress: sh.progress, speed: sh.speed, otherSpeed: sh.counter.speed,
      spacing: Math.hypot(sh.car.mesh.position.x - sh.counter.mesh.position.x, sh.car.mesh.position.z - sh.counter.mesh.position.z),
      track: (() => {
        const line = g.transitSys.lines.find(l => l.route.mode === 'funicular' && l.variant.stops.some(s => s.name === 'Nebozízek'));
        const scale = 509 / line.track.length, len = 509, primaryS = 6 + sh.progress, counterS = len - primaryS;
        const [px, pz] = line.track.sample(primaryS / scale), [cx, cz] = line.track.sample(counterS / scale);
        return { primaryOffset: Math.hypot(sh.car.mesh.position.x - px, sh.car.mesh.position.z - pz),
          counterOffset: Math.hypot(sh.counter.mesh.position.x - cx, sh.counter.mesh.position.z - cz) };
      })(),
      headingDifference: Math.abs(Math.atan2(Math.sin(sh.car.mesh.rotation.y - sh.counter.mesh.rotation.y), Math.cos(sh.car.mesh.rotation.y - sh.counter.mesh.rotation.y))) };
  });
  assert.ok(Math.abs(crossing.speed - crossing.otherSpeed) < 0.001, 'druhý vůz jede stejnou rychlostí');
  assert.ok(crossing.track.primaryOffset < 0.2 && crossing.track.counterOffset > 3.3 && crossing.track.counterOffset < 3.9,
    `druhý vůz jede po oddělené koleji: ${JSON.stringify(crossing.track)}`);
  assert.ok(crossing.spacing > 3.5 && crossing.spacing < 6, `vozy se míjejí na výhybně: ${crossing.spacing}`);
  assert.ok(crossing.headingDifference < 0.25, 'obě vozové skříně jsou natočené z kopce');
  await page.waitForTimeout(250);
  await shot('po-vyhybna');
  await sequence('vyhybna');
  const middle = await driveToCurrentStop();
  assert.equal(middle.station, 'Nebozízek');
  assert.equal(middle.direction, 'up');
  assert.ok(middle.passengers > 0);
  assert.ok(middle.figures > 0, 'u dveří jsou vidět cestující, kteří vystupují a nastupují');
  const exchangeLabel = await page.evaluate(() => {
    const g = window.game, sh = g.funicularDuty.shift;
    const before = { alighted: sh.alighted, boarded: sh.boarded, passengers: sh.passengers, doorSeconds: sh.doorSeconds };
    Object.assign(sh, { alighted: 2, boarded: 3, passengers: 17, doorSeconds: 5 });
    g.offers.length = 0;
    g.funicularDuty.update(0.01);
    const label = g.offers.find(o => o.key === 'KeyE')?.label;
    Object.assign(sh, before);
    return label;
  });
  assert.match(exchangeLabel ?? '', /vystupuje 2, nastupuje 3 \(0 s\)/,
    `nabídka rozlišuje výměnu od obsazenosti a neukazuje záporný čas: ${exchangeLabel}`);
  await shot('po-nebozizek');
  const doorCrossing = await page.evaluate(() => {
    const g = window.game, d = g.funicularDuty, sh = d.shift, mesh = sh.car.mesh;
    const probe = mesh.position.clone();
    const figures = [...d.passengerFigures];
    const previous = new Map();
    const crossings = [];
    for (let frame = 0; frame < 80; frame++) {
      d.update(0.05);
      g.stopPeople.group.update(0.05);
      for (const person of figures) {
        if (!d.passengerFigures.has(person)) continue;
        mesh.worldToLocal(probe.set(person.x, person.y, person.z));
        const x = Math.abs(probe.x), before = previous.get(person);
        if (before !== undefined && (x >= 1.25) !== (before >= 1.25)) {
          const compartment = Math.max(0, Math.min(3, Math.round((4.5 - probe.z) / 3)));
          crossings.push({
            open: mesh.userData.doorFraction,
            offset: Math.abs(probe.z - (4.5 - 3 * compartment)),
            floorError: Math.abs(probe.y - (0.46 + 0.78 * compartment)),
          });
        }
        previous.set(person, x);
      }
    }
    return crossings;
  });
  assert.ok(doorCrossing.length > 0, 'cestující projdou dveřním otvorem');
  for (const crossing of doorCrossing) {
    assert.ok(crossing.open > 0.99 && crossing.offset <= 0.46 && crossing.floorError <= 0.03,
      `otevřený průchod podél podlahy: ${JSON.stringify(crossing)}`);
  }

  // Nebozízek je jen ve směru nahoru; vůz pak pokračuje na Petřín.
  await closeAndSignal();
  const top = await driveToCurrentStop();
  assert.equal(top.station, 'Petřín');
  assert.equal(top.completed, 1);
  const cabinEye = await page.evaluate(() => {
    const g = window.game, d = g.funicularDuty, sh = d.shift, { rig } = g;
    const before = { firstPerson: rig.firstPerson, height: rig.height };
    rig.firstPerson = true; d.follow(sh); rig.snap(); rig.update(0.016);
    const eye = sh.car.mesh.worldToLocal(g.camera.position.clone()).y;
    rig.firstPerson = false; d.follow(sh); const outside = rig.height;
    Object.assign(rig, before); rig.snap();
    return { eye, outside };
  });
  assert.ok(Math.abs(cabinEye.eye - (0.46 + 1.6)) < 0.1, `pohled V je uvnitř kabiny: ${cabinEye.eye}`);
  assert.equal(cabinEye.outside, 4.2, 'vnější kamera si drží původní výšku');
  await shot('po-petrin');
  await sequence('petrin');

  // Protistanice potvrdí další odjezd; stejný vůz se vrací dolů bez zastavení v Nebozízku.
  await closeAndSignal();
  await departAtPlannedTime();
  const headingDown = await page.evaluate(() => window.game.funicularDuty.shift.car.mesh.rotation.y);
  assert.ok(Math.abs(Math.atan2(Math.sin(top.yaw - headingDown), Math.cos(top.yaw - headingDown))) < 0.12,
    'na Petříně zůstává natočení při změně směru stejné');
  const lower = await driveToCurrentStop();
  assert.equal(lower.station, 'Újezd');
  assert.equal(lower.direction, 'down');
  assert.equal(lower.completed, 2);
  await shot('po-ujezd');
  await sequence('ujezd');
  await waitExchange();
  if (touch) {
    await page.locator('[data-touch="gas"]').waitFor({ state: 'visible' });
    await page.locator('[data-touch="brake"]').waitFor({ state: 'visible' });
    await pressAction('f');
    await page.waitForFunction(() => !window.game.funicularDuty.active);
  }
  const result = await page.evaluate(() => {
    const g = window.game, shift = g.funicularDuty.shift;
    const end = g.offers.find(o => o.key === 'KeyF' && o.label.includes('Ukončit směnu'));
    if (g.funicularDuty.active) {
      if (!end) throw new Error('Na Újezdě není bezpečné ukončení směny.');
      end.action();
    }
    return { last: g.funicularDuty.last, active: g.funicularDuty.active, mode: g.player.mode,
      message: document.querySelector('#dialog')?.textContent ?? '', shift: !!shift };
  });
  assert.equal(result.active, false);
  assert.equal(result.mode, 'foot');
  assert.equal(result.last.legs, 2);
  assert.equal(result.last.interval, 100);
  await page.waitForTimeout(200);
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log(`Směna dokončena: 2 jízdy, interval ${result.last.interval} %, plynulost ${result.last.smoothness} %; bez chyb v konzoli.`);
} finally {
  await browser.close();
}
