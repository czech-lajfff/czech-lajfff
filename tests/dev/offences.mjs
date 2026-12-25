// Skutečný vůz, graf a HUD; pevné vzorky dráhy přes RoadSystem.update nezávisí na FPS.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await page.waitForFunction(() => window.game?.roads.graph && window.game.vehicles.vehicles.some(v => v.kind === 'car'), null, { timeout: 120_000 });
  const result = await page.evaluate(() => {
    const g = window.game, roads = g.roads, graph = roads.graph, tr = roads.traffic;
    const { edges, ways } = graph.d;
    const v = g.vehicles.vehicles.find(v => v.kind === 'car');
    g.vehicles.enter(v);
    const money = g.economy.money;
    const drive = (p, speed) => {
      v.pos.y = g.collision.groundAt(p.x, p.z).y; v.pos.x = p.x; v.pos.z = p.z; v.speed = speed;
      roads.update(0.1);
    };
    // Úsek padesátky s jedním povoleným směrem, mimo křižovatku.
    let edge = -1;
    for (let e = 0; e < graph.edgeCount; e++) {
      if (edges.len[e] > 45 && ways.speed[edges.way[e]] === 50 && graph.allowed(e, true, 'car') && !graph.allowed(e, false, 'car')) {
        edge = e; break;
      }
    }
    if (edge < 0) throw Error('Nenalezena jednosměrka.');
    for (const s of [24,22,20,18]) drive(graph.pointAt(edge, s), 80 / 3.6);

    const st = tr.stops.find(st => {
      if (edges.len[st.edge] < 30) return false;
      const p = graph.pointAt(st.edge, st.s - (st.forward ? 1 : -1));
      return graph.nearest(p.x, p.z, 'car', 5)?.edge === st.edge;
    });
    const fx = Math.sin(st.h), fz = Math.cos(st.h);
    const at = d => ({ x: st.x + d * fx - 0.3 * fz, z: st.z + d * fz + 0.3 * fx });
    // Najít začátek (nikoli poslední desetinu) červené fáze.
    while (tr.colorOf(st) === 'red') tr.t++;
    while (tr.colorOf(st) !== 'red') tr.t++;
    drive(at(-0.75), 15); drive(at(0.75), 15);
    return { log: roads.offences.records.map(r => r.kind), hud: [...document.querySelectorAll('.notify')].map(e => e.textContent),
      delta: g.economy.money - money };
  });
  assert.deepEqual(result.log, ['speed', 'wrongWay', 'red']);
  assert(result.hud.some(text => text.includes('80\u00a0km/h')));
  assert(result.hud.some(text => text.includes('pouze upozornění')));
  assert(result.hud.some(text => text.includes('protisměru')));
  assert(result.hud.some(text => text.includes('červenou')));
  assert.equal(result.delta, -5500);
  assert.deepEqual(errors, []);
  console.log('Rychlost, protisměr a červená: první upozornění, následné pokuty 1 000 Kč a 4 500 Kč.');
} finally { await browser.close(); }
