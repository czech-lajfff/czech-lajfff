// Jízda MHD skutečným během: nástup, pohled ven (V), výstup, konec trasy, uložení a načtení.
// GAME_URL=http://localhost:5173/ node tests/dev/transit-ride.mjs [výstup]
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { launchBrowser, scenarioUrl, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
import { waitForTerminus } from '../lib/transit-terminus.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv[2]?.startsWith('--') ? 'test-results/transit-ride' : process.argv[2] ?? 'test-results/transit-ride';
mkdirSync(out, { recursive: true });

const PLACES = [
  { id: 'staromestska', at: toLocal(50.0870, 14.4130) },
  { id: 'andel', at: toLocal(50.0710, 14.4040) },
  { id: 'pavlova', at: toLocal(50.0755, 14.4305) },
  { id: 'hlavni', at: toLocal(50.0830, 14.4355) },
  { id: 'nusle', at: toLocal(50.0640, 14.4300) },
];

const browser = await launchBrowser({ longRun: true });
let page;
const errors = [];
const findings = [];
try {
page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
page.setDefaultTimeout(120_000 * T);
const waitSim = (s) => waitForSim(page, s, Math.max(10_000, s * 3_000) * T);
const note = (m) => { errors.push(m); console.log('CHYBA', m); };
page.on('pageerror', (e) => note(`${e.message}\n${e.stack?.split('\n').slice(0, 6).join('\n')}`));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID/.test(m.text())) note(m.text().slice(0, 400)); });
await page.goto(scenarioUrl(`${process.env.GAME_URL ?? 'http://localhost:5173/'}?quality=low`).href);
await startGame(page, { timeout: 600_000, buttonTimeout: 600_000 });
await waitGameProgress(page, { timeout: 300_000 });
await page.evaluate(() => {
  const g = window.game;
  g.onboarding.skip?.(); g.time.setDate(2026, 12, 15); g.time.seconds = 10 * 3600;
  g.city.weather.force('clear', 999, true); g.economy.money = 1e6;
});

const area = async (x, z) => {
  const loaded = await page.evaluate(async ([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    for (let i = 0; i < 1500 && !g.world.isAreaLoaded(x, z, 220); i++) await new Promise((r) => setTimeout(r, 200));
    return g.world.isAreaLoaded(x, z, 220);
  }, [x, z]);
  await waitSim(4);
  return loaded;
};

const snap = (name) => page.screenshot({ path: `${out}/${name}.png` });

async function nearestCar() {
  return page.evaluate(() => {
    const g = window.game, p = g.player.pos;
    const cars = g.transitSys.cars.filter((c) => c.mesh.visible && !c.temp && c.kind !== 'ferry')
      .map((c) => ({ kind: c.kind, line: c.line.route.short, d: g.transitSys.distToCar(c, p.x, p.z), s: c.s, next: c.next, stops: c.line.variant.stops.length }))
      .sort((a, b) => a.d - b.d);
    return cars[0] ?? null;
  });
}

  for (const place of PLACES) {
    console.log('MISTO', place.id, place.at.map((n) => Math.round(n)));
    if (!await area(...place.at)) { findings.push({ place: place.id, chyba: 'dlazdice' }); continue; }
    let car = await nearestCar();
    for (let w = 0; !car && w < 8; w++) { await waitSim(5); car = await nearestCar(); }
    if (!car) { findings.push({ place: place.id, chyba: 'zadny-vuz' }); console.log('  žádný vůz'); continue; }
    console.log('  nejbližší', JSON.stringify(car));

    const boarded = await page.evaluate(() => {
      const g = window.game, p = g.player.pos;
      const cars = g.transitSys.cars.filter((c) => c.mesh.visible && !c.temp && c.kind !== 'ferry')
        .map((c) => ({ c, d: g.transitSys.distToCar(c, p.x, p.z) })).sort((a, b) => a.d - b.d);
      if (!cars.length) return null;
      g.transitSys.board(cars[0].c);
      return { kind: cars[0].c.kind, line: cars[0].c.line.route.short, mode: g.player.mode, riding: !!g.transitSys.riding, dist: +cars[0].d.toFixed(1) };
    });
    console.log('  nástup', JSON.stringify(boarded));
    if (!boarded?.riding || boarded.mode !== 'transit') {
      findings.push({ place: place.id, chyba: 'nastup', boarded });
      await snap(`${place.id}-nastup`);
      continue;
    }

    await waitSim(6);
    const inside = await page.evaluate(() => ({ mode: window.game.player.mode, riding: !!window.game.transitSys.riding, y: +window.game.player.pos.y.toFixed(2) }));
    await page.keyboard.press('KeyV');
    await waitSim(2);
    await snap(`${place.id}-pohled`);
    await page.keyboard.press('KeyV');
    await waitSim(2);

    // počkat na zastávku a vystoupit
    let stopped = false;
    for (let i = 0; i < 20 && !stopped; i++) {
      await waitSim(4);
      stopped = await page.evaluate(() => {
        const c = window.game.transitSys.riding;
        return !!c && c.dwell > 0.3 && c.stoppedAt >= 0;
      });
    }
    const beforeExit = await page.evaluate(() => {
      const g = window.game, c = g.transitSys.riding;
      return c ? { stop: c.line.variant.stops[c.stoppedAt]?.name, dwell: +c.dwell.toFixed(2), at: [Math.round(c.mesh.position.x), +c.mesh.position.y.toFixed(1), Math.round(c.mesh.position.z)] } : null;
    });
    if (stopped) await page.evaluate(() => { const g = window.game; g.transitSys.exit(g.transitSys.riding); });
    await waitSim(2);
    const after = await page.evaluate(() => {
      const g = window.game, p = g.player.pos, ground = g.collision.groundAt(p.x, p.z, p.y + 0.8);
      return { mode: g.player.mode, riding: !!g.transitSys.riding, dy: +(p.y - ground.y).toFixed(2), water: !!ground.water,
        inside: g.collision.inside(p.x, p.z, p.y + 0.5), at: [Math.round(p.x), +p.y.toFixed(1), Math.round(p.z)] };
    });
    console.log('  výstup', JSON.stringify({ stopped, beforeExit, after, inside }));
    await snap(`${place.id}-vystup`);
    if (!stopped) findings.push({ place: place.id, chyba: 'nezastavil', beforeExit });
    if (stopped && (after.riding || after.mode !== 'foot' || after.dy < -0.5 || after.dy > 1.5 || after.inside || after.water))
      findings.push({ place: place.id, chyba: 'vystup', after });
    if (inside.mode !== 'transit') findings.push({ place: place.id, chyba: 'jizda', inside });
  }

  // konec trasy: nasednout a přeskočit k poslední zastávce
  await area(...PLACES[0].at);
  const boardedEnd = await page.evaluate(() => {
    const g = window.game, p = g.player.pos;
    const cars = g.transitSys.cars.filter((c) => c.mesh.visible && !c.temp && (c.kind === 'tram' || c.kind === 'bus'))
      .map((c) => ({ c, d: g.transitSys.distToCar(c, p.x, p.z) })).sort((a, b) => a.d - b.d);
    if (!cars.length) return { chyba: 'zadny-vuz' };
    const car = cars[0].c;
    const last = car.line.stopS.length - 1;
    if (last < 0) return { chyba: 'bez-zastavek' };
    g.transitSys.board(car);
    if (g.transitSys.riding !== car) return { chyba: 'nenastoupil' };
    car.s = Math.max(0, car.line.stopS[last] - 8);
    car.next = last; car.speed = 8; car.dwell = 0; car.stoppedAt = -1;
    return { line: car.line.route.short, last, length: +car.line.track.length.toFixed(1) };
  });
  const { arrival, result } = boardedEnd.chyba ? {} : await waitForTerminus(page, boardedEnd.last);
  const endRide = boardedEnd.chyba ? boardedEnd : await page.evaluate((meta) => {
    const g = window.game, car = g.transitSys.riding;
    const p2 = g.player.pos, ground = g.collision.groundAt(p2.x, p2.z, p2.y + 0.8);
    return {
      dwell: car?.dwell, stoppedAt: car?.stoppedAt, next: car?.next,
      line: meta.line, last: meta.last, s: car ? +car.s.toFixed(1) : null, length: meta.length,
      riding: !!car, mode: g.player.mode, dy: +(p2.y - ground.y).toFixed(2),
      at: [Math.round(p2.x), +p2.y.toFixed(1), Math.round(p2.z)],
    };
  }, boardedEnd);
  console.log('KONEC-TRASY', JSON.stringify({ ...endRide, arrival, result }));
  await snap('konec-trasy');
  if (endRide.chyba) findings.push({ konec: endRide });
  else if (!arrival) findings.push({ chyba: 'nedojel-na-posledni-zastavku', endRide });
  else if (arrival.early) findings.push({ chyba: 'vystoupil-pred-posledni-zastavkou', endRide });
  else if (result === 'novy-spoj') findings.push({ chyba: 'zustal-ve-voze-na-konci', endRide });
  else if (!result || endRide.riding) findings.push({ chyba: 'nedojel-na-konec-trati', endRide, arrival });
  else if (endRide.mode !== 'foot' || endRide.dy < -0.5 || endRide.dy > 1.5) findings.push({ chyba: 'vystup-na-konci', endRide });

  // uložení během jízdy MHD a načtení
  await area(...PLACES[1].at);
  const boardedSave = await page.evaluate(() => {
    const g = window.game, p = g.player.pos;
    const cars = g.transitSys.cars.filter((c) => c.mesh.visible && !c.temp && c.kind !== 'ferry')
      .map((c) => ({ c, d: g.transitSys.distToCar(c, p.x, p.z) })).sort((a, b) => a.d - b.d);
    if (!cars.length) return { chyba: 'zadny-vuz' };
    const boardAt = [p.x, p.z];
    g.transitSys.board(cars[0].c);
    return { boardAt, line: cars[0].c.line.route.short };
  });
  if (!boardedSave.chyba) await waitSim(8);
  const saved = boardedSave.chyba ? boardedSave : await page.evaluate((meta) => {
    const g = window.game;
    const rideAt = [g.player.pos.x, g.player.pos.y, g.player.pos.z];
    g.save(true);
    return { boardAt: meta.boardAt, rideAt, riding: !!g.transitSys.riding, line: meta.line };
  }, boardedSave);
  console.log('ULOZENI', JSON.stringify(saved));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await startGame(page, { timeout: 600_000, buttonTimeout: 600_000 });
  await waitGameProgress(page, { timeout: 300_000 });
  const loaded = await page.evaluate(() => {
    const g = window.game, p = g.player.pos, ground = g.collision.groundAt(p.x, p.z, p.y + 0.8);
    return { mode: g.player.mode, riding: !!g.transitSys.riding, at: [+p.x.toFixed(1), +p.y.toFixed(2), +p.z.toFixed(1)], dy: +(p.y - ground.y).toFixed(2) };
  });
  console.log('NACTENI', JSON.stringify(loaded));
  await snap('po-nacteni');
  if (saved.chyba) findings.push({ ulozeni: saved });
  else {
    const dBoard = Math.hypot(loaded.at[0] - saved.boardAt[0], loaded.at[2] - saved.boardAt[1]);
    const dRide = Math.hypot(loaded.at[0] - saved.rideAt[0], loaded.at[2] - saved.rideAt[2]);
    findings.push({ ulozeniMhd: { dBoard: +dBoard.toFixed(1), dRide: +dRide.toFixed(1), loaded, zamer: 'návrat na místo nástupu je záměr, pokud Integrátor neurčí jinak' } });
  }
} catch (e) {
  errors.push(`skript: ${e.message}`);
  await page?.screenshot({ path: `${out}/chyba.png` }).catch(() => {});
} finally {
  writeFileSync(`${out}/report.json`, JSON.stringify({ findings, errors }, null, 1));
  console.log('SOUHRN', JSON.stringify({ nalezy: findings.length, chybVKonzoli: errors.length }));
  await browser.close();
  if (errors.length) process.exitCode = 1;
}
