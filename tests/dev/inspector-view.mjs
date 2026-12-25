// Pohled revizora na cestujícího: stojící, sedící, dítě, senior a někdo v uličce mezi nimi; čelem, celý v záběru a nezakrytý.
// Snímky do SHOT_DIR; QUALITY=ultra ukáže podrobné vozy a postavy.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { fullShot, setBlind } from '../lib/blind-run.mjs';

const out = process.env.SHOT_DIR ?? 'test-results/inspector-view', quality = process.env.QUALITY ?? 'medium', blind = quality === 'ultra';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), errors = [], failed = [], seen = new Set();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, locale: 'cs-CZ' });
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15, 6]);
  await page.goto(new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await startGame(page, { buttonTimeout: 240000 });
  await checkRenderer(page);
  if (blind) await setBlind(page, true);
  await page.evaluate(() => {
    const g = window.game;
    g.city.weather.force('clear', 999, true);
    if (!g.inspector.start()) throw Error('Směna nezačala');
    const all = window.passengers = g.cabinPeople.passengers.bind(g.cabinPeople);
    g.cabinPeople.passengers = car => all(car).filter(p => !window.only || p.key === window.only);
  });
  // mimo Ultra jede ve voze málo lidí, případ „mezi“ tam nemusí nastat
  const cases = ['stojici', 'sedici', 'dite', 'senior', 'mezi'], needed = cases.filter(c => c !== 'mezi' || quality === 'ultra');
  for (let n = 0; n < 10 && seen.size < cases.length; n++) {
    const found = await page.evaluate(async (n) => {
      const g = window.game, sys = g.transitSys;
      window.only = null;
      if (sys.riding) { sys.riding.dwell = 1; sys.exit(sys.riding); }
      const car = sys.cars.filter(c => c.kind === 'tram' && !c.historic && ['9', '22', '17', '1', '12'].includes(c.line.route.short))[n];
      const i = Math.floor(car.line.stopS.length * (0.2 + 0.06 * n));
      Object.assign(car, { s: car.line.stopS[i], speed: 0, stoppedAt: i, next: i + 1, dwell: 9999 });
      const [x, z] = car.line.track.sample(car.s - car.partLen / 2);
      g.player.spawn(x, z);
      sys.place(car, g.player.pos);
      sys.board(car);
      await g.waitSim(1.5);
      const { ARCHETYPES, BODIES } = await import('/src/people/archetypes.ts'), s = g.people.slots, all = window.passengers(car);
      window.list = all.map(p => {
        const kind = BODIES[ARCHETYPES[s.arch[p.id]].body].kind, h = s.heading[p.id];
        // někdo stojí do 1,7 m tam, kam se cestující dívá
        const between = all.some(o => { const dx = s.x[o.id] - s.x[p.id], dz = s.z[o.id] - s.z[p.id], d = Math.hypot(dx, dz);
          return o.key !== p.key && o.standing && s.y[o.id] > s.y[p.id] - 9 && d > 0.6 && d < 1.7 && (dx * Math.sin(h) + dz * Math.cos(h)) / d > 0.85; });
        return { p, tags: [p.standing ? 'stojici' : 'sedici', ...kind === 'child' ? ['dite'] : kind === 'senior' ? ['senior'] : [], ...between ? ['mezi'] : []] };
      });
      return window.list.map(q => q.tags);
    }, n);
    for (const tag of cases) {
      const i = seen.has(tag) ? -1 : found.findIndex(tags => tags.includes(tag));
      if (i < 0) continue;
      const view = await page.evaluate(async (i) => {
        const g = window.game, { p } = window.list[i], job = g.inspector;
        window.only = p.key;
        job.begin(g.transitSys.riding);
        await g.waitSim(1);
        const s = g.people.slots, cam = g.camera.position, at = [s.x[p.id], s.z[p.id]];
        const dx = cam.x - at[0], dz = cam.z - at[1], d = Math.hypot(dx, dz), head = cam.clone().set(at[0], s.y[p.id] + (p.standing ? 1.5 : 1.1), at[1]).project(g.camera);
        const { blocksView } = await import('/src/transit/inspectorLogic.ts');
        window.only = null;
        const others = window.passengers(g.transitSys.riding).filter(o => o.key !== p.key && o.standing && s.y[o.id] > s.y[p.id] - 9);
        return { note: job.note, d, faces: (dx * Math.sin(s.heading[p.id]) + dz * Math.cos(s.heading[p.id])) / d, x: head.x, y: head.y,
          blocked: others.some(o => blocksView({ x: s.x[o.id], z: s.z[o.id] }, { x: cam.x, z: cam.z }, { x: at[0], z: at[1] })) };
      }, i);
      console.log(quality, tag, found[i].join('+'), JSON.stringify(view));
      await fullShot(page, `${out}/${quality}-${tag}.jpg`, blind);
      if (!(view.note && view.d > 0.8 && view.d < 1.9 && view.faces > 0.6 && Math.abs(view.x) < 0.6 && Math.abs(view.y) < 0.95)) failed.push(`${tag}: cestující není čelem v záběru`);
      if (view.blocked) failed.push(`${tag}: někdo stojí mezi revizorem a cestujícím`);
      seen.add(tag);
    }
  }
  assert.deepEqual(failed, []);
  assert.deepEqual(needed.filter(c => !seen.has(c)), [], 'chybějící případy');
  assert.deepEqual(errors, []);
  console.log('Revizor má každého cestujícího před sebou.');
} finally { await browser.close(); }
