// Vlastní auto a kolo na hranách: obrubník, rampa, zaparkování u stěny, výstup na volné místo.
// GAME_URL=http://localhost:5173/ node tests/dev/vehicle-edges.mjs [výstup]
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { launchBrowser, scenarioUrl, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv[2]?.startsWith('--') ? 'test-results/vehicle-edges' : process.argv[2] ?? 'test-results/vehicle-edges';
mkdirSync(out, { recursive: true });

const PLACES = [
  { id: 'obrubnik-parizska', at: toLocal(50.0896, 14.4190), kind: 'obrubnik' },
  { id: 'rampa-narodni', at: toLocal(50.0816, 14.4180), kind: 'rampa' },
  { id: 'stena-mala-strana', at: toLocal(50.0878, 14.4045), kind: 'stena' },
  { id: 'most-manesuv', at: [-680, -250], kind: 'most' },
  { id: 'tunel-letna', at: toLocal(50.0965, 14.4240), kind: 'tunel' },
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
  g.onboarding.skip?.(); g.time.setDate(2026, 12, 15); g.city.weather.force('clear', 999, true); g.economy.money = 1e6;
});

const area = async (x, z) => {
  const loaded = await page.evaluate(async ([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    for (let i = 0; i < 1500 && !g.world.isAreaLoaded(x, z, 180); i++) await new Promise((r) => setTimeout(r, 200));
    return g.world.isAreaLoaded(x, z, 180);
  }, [x, z]);
  await waitSim(3);
  return loaded;
};

async function enterOwn() {
  await page.evaluate(() => {
    const g = window.game;
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    if (g.vehicles.current) { g.vehicles.current = null; g.player.mode = 'foot'; g.player.setVisible(true); }
    if (!g.ownCar.car) { g.ownCar.act('ownBuy', 'estate'); g.ownCar.act('ownConfirm'); }
  });
  await page.waitForFunction(() => !!window.game.ownCar.car, null, { timeout: 60_000 * T });
  await page.evaluate(() => {
    const g = window.game, v = g.ownCar.car, p = g.player.pos;
    v.pos.set(p.x, g.collision.groundAt(p.x, p.z, 1e9).y, p.z); v.speed = 0;
    const s = g.collision.freeSpot(v.pos.x + 2, v.pos.z, 0.4, 8); if (s) g.player.spawn(s.x, s.z);
    g.vehicles.enter(v);
  });
  await page.waitForFunction(() => window.game.vehicles.current === window.game.ownCar.car, null, { timeout: 15_000 * T });
}

  for (const place of PLACES) {
    console.log('MISTO', place.id, place.kind);
    if (!await area(...place.at)) { findings.push({ place: place.id, chyba: 'dlazdice' }); continue; }
    await enterOwn();

    await page.evaluate(() => {
      const g = window.game, v = g.vehicles.current;
      const h = v.heading, nx = Math.cos(h), nz = -Math.sin(h);
      const samples = [];
      for (let d = 0; d <= 8; d += 0.5) {
        const x = v.pos.x + nx * d, z = v.pos.z + nz * d;
        const road = g.collision.groundAt(x, z, v.pos.y + 0.8), walk = g.collision.groundAt(x, z, 1e9);
        samples.push({ d, y: +road.y.toFixed(2), top: +walk.y.toFixed(2) });
      }
      window.__curbSamples = samples;
      g.input.setVirtual('KeyW', 1); g.input.setVirtual('KeyA', 0.6);
    });
    await waitSim(4);
    const curb = await page.evaluate(() => {
      const g = window.game, v = g.vehicles.current;
      g.input.setVirtual('KeyW', 0); g.input.setVirtual('KeyA', 0);
      const p = v.pos, ground = g.collision.groundAt(p.x, p.z, p.y + 0.8);
      return { samples: window.__curbSamples, at: [+p.x.toFixed(1), +p.y.toFixed(2), +p.z.toFixed(1)], dy: +(p.y - ground.y).toFixed(2), speed: +v.speed.toFixed(2) };
    });
    console.log('  najeti', JSON.stringify({ dy: curb.dy, at: curb.at, speed: curb.speed }));
    await page.screenshot({ path: `${out}/${place.id}-najeti.png` });
    if (Math.abs(curb.dy) > 0.6) findings.push({ place: place.id, chyba: 'vyska-po-najeti', curb: { dy: curb.dy, at: curb.at } });

    const beforeExit = await page.evaluate(() => {
      const g = window.game, v = g.vehicles.current;
      v.speed = 0;
      const before = { x: v.pos.x, y: v.pos.y, z: v.pos.z, h: v.heading };
      g.vehicles.tryExit();
      return before;
    });
    await waitSim(0.5);
    const exit = await page.evaluate((before) => {
      const g = window.game, v = g.vehicles.current ?? g.ownCar.car;
      if (g.vehicles.current) return { used: 'zustal', current: true, mode: g.player.mode, at: [+v.pos.x.toFixed(1), +v.pos.y.toFixed(2), +v.pos.z.toFixed(1)] };
      const p = g.player.pos, ground = g.collision.groundAt(p.x, p.z, p.y + 0.8);
      return {
        used: 'exit', mode: g.player.mode, current: !!g.vehicles.current,
        dy: +(p.y - ground.y).toFixed(2), inside: g.collision.inside(p.x, p.z, p.y + 0.5),
        dist: +Math.hypot(p.x - before.x, p.z - before.z).toFixed(2),
        at: [+p.x.toFixed(1), +p.y.toFixed(2), +p.z.toFixed(1)],
      };
    }, beforeExit);
    console.log('  vystup', JSON.stringify(exit));
    await page.screenshot({ path: `${out}/${place.id}-vystup.png` });
    if (exit.mode && exit.mode !== 'foot') findings.push({ place: place.id, chyba: 'vystup-rezim', exit });
    if (exit.inside) findings.push({ place: place.id, chyba: 'vystup-ve-zdi', exit });
    if (exit.dy !== undefined && (exit.dy < -0.5 || exit.dy > 1.5)) findings.push({ place: place.id, chyba: 'vystup-vyska', exit });

    // kolo: najít nejbližší a zkusit totéž kratčeji
    await page.evaluate(() => { const g = window.game; if (g.vehicles.current) { g.vehicles.current.speed = 0; g.player.spawn(g.vehicles.current.pos.x + 3, g.vehicles.current.pos.z); g.vehicles.current = null; g.player.mode = 'foot'; g.player.setVisible(true); } });
    const bikeOn = await page.evaluate(() => {
      const g = window.game, p = g.player.pos;
      const list = g.vehicles.vehicles.filter((v) => ['bike', 'ebike'].includes(v.kind));
      if (!list.length) return { chyba: 'zadne-kolo' };
      const v = list.sort((a, c) => Math.hypot(a.pos.x - p.x, a.pos.z - p.z) - Math.hypot(c.pos.x - p.x, c.pos.z - p.z))[0];
      const s = g.collision.freeSpot(v.pos.x + 1.5, v.pos.z, 0.4, 6); if (s) g.player.spawn(s.x, s.z);
      g.vehicles.enter(v);
      g.input.setVirtual('KeyW', 1); g.input.setVirtual('KeyD', 0.5);
      return { ok: true };
    });
    if (bikeOn.ok) await waitSim(3);
    const bike = bikeOn.chyba ? bikeOn : await page.evaluate(() => {
      const g = window.game, v = g.vehicles.current;
      g.input.setVirtual('KeyW', 0); g.input.setVirtual('KeyD', 0);
      if (!v) return { chyba: 'kolo-vystoupilo' };
      v.speed = 0;
      const ground = g.collision.groundAt(v.pos.x, v.pos.z, v.pos.y + 0.8);
      return { at: [+v.pos.x.toFixed(1), +v.pos.y.toFixed(2), +v.pos.z.toFixed(1)], dy: +(v.pos.y - ground.y).toFixed(2) };
    });
    console.log('  kolo', JSON.stringify(bike));
    if (bike.dy !== undefined && Math.abs(bike.dy) > 0.6) findings.push({ place: place.id, chyba: 'kolo-vyska', bike });
    await page.evaluate(() => {
      const g = window.game;
      if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
      if (g.vehicles.current) { g.vehicles.current = null; g.player.mode = 'foot'; g.player.setVisible(true); }
    });
  }

  // zaparkování u stěny: přisuň auto ke kolizi a zkus vystoupit
  await area(...toLocal(50.0878, 14.4045));
  await enterOwn();
  const parked = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    let best = null;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      for (let d = 2; d <= 18; d += 1) {
        const x = v.pos.x + Math.sin(a) * d, z = v.pos.z + Math.cos(a) * d;
        const hit = g.collision.resolve(x, z, 0.5, v.pos.y, 1.6);
        if (hit.hit) { best = { x, z, a, d }; break; }
      }
      if (best) break;
    }
    if (!best) return { chyba: 'zadna-stena' };
    v.pos.x = best.x - Math.sin(best.a) * 1.4;
    v.pos.z = best.z - Math.cos(best.a) * 1.4;
    v.pos.y = g.collision.groundAt(v.pos.x, v.pos.z, v.pos.y + 0.8).y;
    v.heading = best.a; v.speed = 0;
    return { best };
  });
  if (!parked.chyba) {
    await waitSim(1);
    await page.evaluate(() => window.game.vehicles.tryExit());
    await waitSim(0.4);
  }
  const wall = parked.chyba ? parked : await page.evaluate((best) => {
    const g = window.game, v = g.ownCar.car, p = g.player.pos, ground = g.collision.groundAt(p.x, p.z, p.y + 0.8);
    return {
      best, left: g.player.mode === 'foot',
      inside: g.collision.inside(p.x, p.z, p.y + 0.5),
      dy: +(p.y - ground.y).toFixed(2),
      at: [+v.pos.x.toFixed(1), +v.pos.y.toFixed(2), +v.pos.z.toFixed(1)],
      player: [+p.x.toFixed(1), +p.y.toFixed(2), +p.z.toFixed(1)],
    };
  }, parked.best);
  console.log('STENA', JSON.stringify(wall));
  await page.screenshot({ path: `${out}/stena.png` });
  if (wall.chyba) findings.push({ stena: wall });
  else if (!wall.left) findings.push({ chyba: 'vystup-u-steny-nenalezen', wall });
} catch (e) {
  errors.push(`skript: ${e.message}`);
  await page?.screenshot({ path: `${out}/chyba.png` }).catch(() => {});
} finally {
  writeFileSync(`${out}/report.json`, JSON.stringify({ findings, errors }, null, 1));
  console.log('SOUHRN', JSON.stringify({ nalezy: findings.length, chybVKonzoli: errors.length, findings }));
  await browser.close();
  if (errors.length) process.exitCode = 1;
}
