// Referenční průjezdy nezměněnou scénou. Proti vývojovému serveru (Polyline).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeBase } from '../../src/data/worldCodec.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const base = decodeBase(readFileSync(new URL('../../public/data/world/base.bin', import.meta.url)));
const routes = [[905486584, 905531150, 905531149], [144075033, 128721101, 941507322]].map(ids => {
  const path = [];
  for (const id of ids) {
    const { p } = base.bridges.find(w => w.id === id && w.name === 'Štefánikův most');
    if (path.length) assert.deepEqual(path.slice(-2), Array.from(p.slice(0, 2)));
    path.push(...p.slice(path.length ? 2 : 0));
  }
  // Kontrola napojení i za kolizními půlkruhy konců větví.
  const extend = (x, z, a, b) => {
    const k = 12 / Math.hypot(x - a, z - b);
    return [x + k * (x - a), z + k * (z - b)];
  };
  return [...extend(...path.slice(0, 4)), ...path, ...extend(...path.slice(-2), ...path.slice(-4, -2))];
});

const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 45_000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(410, -750, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(410, -750, 500) && g.world.pendingApply === 0;
  }, null, { timeout: 45_000 * T });

  const result = await page.evaluate(async routes => {
    const { Polyline } = await import('/src/core/util.ts');
    const g = window.game, col = g.collision, vehicles = g.vehicles;
    const axis = new Polyline([427.7, -611.3, 390, -859.8]);
    const at = (s, u) => {
      const [x, z, a] = axis.sample(0);
      return [x + Math.sin(a) * s - Math.cos(a) * u, z + Math.cos(a) * s + Math.sin(a) * u];
    };
    const drive = (kind, path, start = 0, end = path.length) => {
      const v = vehicles.vehicles.find(v => v.kind === kind);
      const [x, z] = path.sample(start), boat = kind === 'boat';
      const floor = (x, z) => col.groundAt(x, z, boat ? -Infinity : v.pos.y);
      let below = null, jump = 0, last = col.groundAt(x, z).y;
      v.pos.set(x, col.groundAt(x, z, boat ? -Infinity : Infinity).level, z);
      v.speed = 7; v.steerAngle = 0;
      let s = start, deviation = 0, step = 0, onDeck = 0, under = 0, wrong = 0, stall = 0;
      for (let k = 0; k < 1500 && s < end - .5 && stall < 40; k++) {
        const [tx, tz] = path.sample(s + 2.5);
        v.heading = Math.atan2(tx - v.pos.x, tz - v.pos.z);
        v.speed = Math.min(v.speed, 9);
        const y = v.pos.y;
        vehicles.drive(v, .05);
        const p = v.pos, next = path.project(p.x, p.z), ground = floor(p.x, p.z);
        if (!vehicles.vehicles.includes(v)) return { sank: true, distance: s - start, x: p.x, z: p.z, step, below, jump };
        if (ground.water !== boat) wrong++;
        if (!boat) {
          const top = col.groundAt(p.x, p.z);
          if (!ground.bridge && top.bridge && !below) below = { x: p.x, z: p.z, gap: top.y - ground.y };
          jump = Math.max(jump, Math.abs(top.y - last));
          last = top.y;
        }
        if (ground.bridge) onDeck++;
        if (boat && ground.water && col.bridges.deckAt(p.x, p.z) !== null) under++;
        step = Math.max(step, Math.abs(p.y - y));
        deviation = Math.max(deviation, next.d);
        stall = next.s - s < .01 ? stall + 1 : 0;
        s = next.s;
      }
      return { distance: s - start, missing: end - s, onDeck, under, wrong, deviation, step, below, jump,
        x: v.pos.x, z: v.pos.z };
    };
    // Vše v jediném kroku JS bez souběžného snímku. Po kontrole se stránka zahodí.
    g.input.axis = (neg, pos) => Number(neg === 'KeyS' && pos === 'KeyW');
    vehicles.grip = 1;
    vehicles.wind.set(0, 0, 0);
    const roads = routes.map(p => new Polyline(p));
    const spans = roads.map((path, i) => {
      const station = s => path.project(...at(s, 0)).s;
      return drive('car', path, station(i ? 240 : 55), station(i ? 55 : 240));
    });
    const southExit = drive('car', roads[1], roads[1].project(...at(55, 0)).s);
    const full = roads.map(path => drive('car', path));
    const boats = [66, 140, 147.85, 207].map(s => ({
      s, ...drive('boat', new Polyline([...at(s, -25), ...at(s, 25)])),
    }));
    // Aproximace stopy sledované vodní cesty DI podle pěti řezů reportu (s, u), oběma směry.
    const fairway = [[148.28, -20], [148, -14], [147.85, 0], [147.82, 2], [147.18, 20]];
    for (const points of [fairway, [...fairway].reverse()]) {
      boats.push({ startU: points[0][1], ...drive('boat', new Polyline(points.flatMap(p => at(...p)))) });
    }
    const bpv = [47, 48, 251, 252].map(s => {
      const h = col.bridges.deckAt(...at(s, -6));
      return h === null ? null : h + g.terrain.waterLevelAsl;
    });
    return { bpv, spans, boats, southExit, full };
  }, routes);
  console.log(JSON.stringify(result, (_, n) => typeof n === 'number' ? +n.toFixed(3) : n, 2));
  assert.deepEqual(errors, []);
  for (const r of result.spans) {
    assert.ok(r.missing < .5 && r.distance > 184 && r.onDeck > 390 && !r.below && !r.wrong);
    assert.ok(r.deviation < .05 && r.step < .1 && r.jump < .12);
  }
  for (const r of result.boats) {
    assert.ok(r.missing < .5 && r.under >= 50 && !r.onDeck && !r.wrong && r.deviation < .05);
  }
  // Zachycení vad main, ne akceptace budoucí opravy. Obě celé trasy musí zůstat ve výstupu.
  for (const [i, expected] of [186.92, 191.75, 191.75, 189.32].entries()) {
    assert.ok(Math.abs(result.bpv[i] - expected) < .01, 'Kóta západní vozovky');
  }
  assert.ok(result.southExit.missing < .5 && result.southExit.jump > 4.8 && result.southExit.jump < 4.9);
  const [north, south] = result.full;
  assert.ok(north.distance > 280 && north.missing > 5 && north.missing < 6);
  assert.ok(south.sank && south.distance > 26 && south.distance < 28 && south.below);
  console.log('Reprodukováno: na sever nedojezd, na jih pád pod most. Celý průjezd NEPROŠEL.');
} finally {
  await browser.close();
}
