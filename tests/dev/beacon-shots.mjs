// Majáky služebních vozů zepředu i zezadu, ve dne, v noci a na vyžádání za soumraku (--views=soumrak-zepredu), za jízdy i po vystoupení; levý a pravý se střídají.
// GAME_URL=http://localhost:5174/ node tests/dev/beacon-shots.mjs [složka] [--quality=ultra|medium] [--kinds=ambulance,police,fire] [--views=den-zepredu,…]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { setQuality } from './lib/quality.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/majaky';
const quality = arg('quality', 'medium'), kinds = arg('kinds', 'ambulance,police,fire').split(',');
// Ultra na stroji s 8 GB zvládne jen jeden pohled na spuštění.
const views = arg('views', 'den-zepredu,den-zezadu,noc-zepredu,noc-zezadu').split(',');
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.addStyleTag({ content: '#first-start, #first-start-night, #hud, #minimap, .hud { visibility: hidden !important }' });
  await setQuality(page, quality);
  await page.waitForFunction(() => window.game.roads.graph, null, { timeout: 120000 });
  // Simulace po pevných krocích bez kreslení: v Ultra na softwarovém vykreslovači trvá snímek i sekundy.
  await page.evaluate(() => {
    const g = window.game, render = g.view.render.bind(g.view);
    // Každý dvacátý krok se kreslí: jinak se změny bloků města hromadí a jejich nahrání najednou zabere gigabajty.
    let steps = 0;
    window.sim = async s => {
      g.view.render = (...args) => { if (++steps % 20 === 0) render(...args); };
      for (let i = 0; i < s * 30; i++) { g.stepFrame(1000 / 30); if (i % 10 === 9) await new Promise(r => setTimeout(r, 0)); }
      g.view.render = render;
    };
  });
  for (const kind of kinds) {
    await page.evaluate(async ([kind, x, z]) => {
      const g = window.game, { Vehicle } = await import('/src/vehicles/Vehicles.ts');
      const road = g.roads.graph.nearest(x, z, 'car', 200);
      g.time.paused = true; g.time.seconds = 13 * 3600;
      const v = window.car = new Vehicle(kind, road.x, road.z, 0, '#ced2d3', true, kind);
      v.paid = true; g.vehicles.addVehicle(v); g.vehicles.enter(v);
      v.pos.set(road.x, g.collision.groundAt(road.x, road.z, Infinity).y, road.z); v.speed = 0; v.beacons = true;
      for (let i = 0; i < 240 && g.world.missingAround(v.pos.x, v.pos.z).missing; i++) { await window.sim(0.1); await new Promise(r => setTimeout(r, 100)); }
      await window.sim(1);
    }, [kind, ...toLocal(50.0757, 14.4405)]);
    const calls = {};
    for (const [hour, light] of [[13, 'den'], [21.25, 'soumrak'], [23, 'noc']]) for (const [side, back] of [['zepredu', false], ['zezadu', true]]) {
      if (!views.includes(`${light}-${side}`)) continue;
      calls[light + side] = await page.evaluate(async ([hour, back]) => {
        const g = window.game, v = window.car;
        g.time.seconds = hour * 3600;
        g.rig.update = () => {
          const f = back ? -1 : 1, s = Math.sin(v.heading), c = Math.cos(v.heading), a = f * 8, b = 3;
          g.camera.position.set(v.pos.x + a * s + b * c, v.pos.y + (back ? 2.6 : 1.9), v.pos.z + a * c - b * s);
          g.camera.lookAt(v.pos.x, v.pos.y + 1.6, v.pos.z);
        };
        await window.sim(1.2);
        // Na snímek se rytmus zastaví v záblesku levé strany.
        Object.defineProperty(v, 'beaconTime', { configurable: true, get: () => 0.02, set() {} });
        await window.sim(0.2);
        g.stepFrame(1000 / 60);
        return g.vehicles.beaconGlow.points.visible;
      }, [hour, back]);
      await page.screenshot({ path: `${dir}/${quality}-${kind}-${light}-${side}.jpg` });
      await page.evaluate(() => { Object.defineProperty(window.car, 'beaconTime', { configurable: true, writable: true, value: 0 }); });
      assert.ok(calls[light + side], 'Záře majáků chybí: ' + kind);
    }
    const left = await page.evaluate(async () => {
      const g = window.game, v = window.car, seen = [];
      v.siren = true; v.speed = 0; g.vehicles.tryExit(); await window.sim(0.2);
      const lights = g.vehicles.beaconGlow.lights;
      for (let i = 0; i < 60; i++) { await window.sim(1 / 30); seen.push(lights[0].w + 2 * lights[1].w); }
      const state = { foot: g.player.mode === 'foot', beacons: v.beacons, siren: v.siren, sides: [...new Set(seen)].sort() };
      v.beacons = false; await window.sim(0.1);
      state.off = !g.vehicles.beaconGlow.points.visible || lights.slice(0, 4).every(l => !l.w);
      g.vehicles.removeVehicle(v); delete g.rig.update;
      return state;
    });
    assert.deepEqual(left, { foot: true, beacons: true, siren: false, sides: [0, 1, 2], off: true }, kind);
    console.log(kind, 'majáky v pořádku');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
