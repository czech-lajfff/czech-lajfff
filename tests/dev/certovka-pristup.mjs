// #550 · pouze vstup do skutečné smyčky hry, čistý profil.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { checkRenderer, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(readFileSync('public/data/world/pipeline.json')));
const out = 'test-results/573';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  const errors = [];
  let d5 = 0;
  page.on('response', r => { if (r.url().endsWith('/ipr-3d/t_-2_-1.bin') && r.ok()) d5++; });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
    if (m.text().startsWith('573')) console.log(m.text());
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  async function play() {
    await startGame(page, { buttonTimeout: 60000 * T });
    await page.waitForFunction(() => window.game?.started);
    await clearWeather(page);
  }
  await play();
  // Jediný počátek měření: veřejná pěší cesta OSM 963908577.
  await page.evaluate(() => {
    const { player, rig } = window.game;
    player.spawn(-557, 309.3);
    rig.target.copy(player.pos);
    rig.snap();
  });
  await page.waitForFunction(() => {
    const { world, terrain } = window.game;
    return world.measurementStatus(-557, 309, 810).ready && !terrain.uploading;
  }, null, { timeout: 60000 * T });
  const result = await page.evaluate(async () => {
    const g = window.game, { player, input, vehicles, collision, economy, terrain } = g;
    const fleet = vehicles.vehicles.filter(v => v.spec.water);
    const fixed = fleet.map(v => ({
      kind: v.kind, fee: v.spec.fee, pos: v.pos.toArray(), pool: terrain.water.pool(v.pos.x, v.pos.z),
    }));
    const boat = fleet.find(v => v.kind === 'boat' && v.pos.x < -700);
    const start = boat.pos.clone(), p = player.pos;
    const distance = () => Math.hypot(p.x - start.x, p.z - start.z);
    const sample = () => ({
      pos: p.toArray(), mode: player.mode, swimming: player.swimming, ground: player.onGround,
      water: collision.groundAt(p.x, p.z, p.y).water, pool: terrain.water.pool(p.x, p.z),
      money: economy.money, speed: boat.speed, heading: boat.heading, distance: distance(),
      stamina: player.stamina, fitness: player.skills.fitness,
      flow: riverFlow(p.x, p.z).slice(1).map(v => v * RIVER_CURRENT_SPEED),
      f: g.offers.filter(o => o.key === 'KeyF').map(o => o.label)
    });
    const check = (ok, msg) => { if (!ok) throw Error(msg + ' ' + JSON.stringify(sample())); };
    // Průsečík vnitřku hrany detailního člunu s trojúhelníkem
    // šikmého přepadu (aFoam 1 → 2), nikoli s rovinou hladiny.
    const { Ray, Vector3 } = await import('/node_modules/.vite/deps/three.js');
    const { sanitizeSkills, swimSpeed, fitnessLevel } = await import('/src/player/skills.ts');
    const { RIVER_CURRENT_SPEED } = await import('/src/player/swim.ts');
    const { riverFlow } = await import('/src/world/waterDetail.ts');
    function spillwayHit() {
      const water = g.water.mesh;
      // Průnik se počítá z aktuálních transformací i při vynechaném renderu.
      water.updateWorldMatrix(true, false);
      boat.model.root.updateWorldMatrix(true, true);
      const vertex = (mesh, i) => new Vector3()
        .fromBufferAttribute(mesh.geometry.attributes.position, mesh.geometry.index.getX(i))
        .applyMatrix4(mesh.matrixWorld);
      const spill = [];
      const { index, attributes: { aFoam } } = water.geometry;
      for (let i = 0; i < index.count; i += 3) {
        const tags = [0, 1, 2].map(j => aFoam.getX(index.getX(i + j)));
        if (!tags.includes(1) || !tags.includes(2)) continue;
        const a = vertex(water, i);
        if (a.distanceTo(boat.pos) < 12) spill.push([a, vertex(water, i + 1), vertex(water, i + 2)]);
      }
      const hit = new Vector3();
      for (const mesh of boat.model.root.children) {
        if (!mesh.visible || !mesh.isMesh) continue;
        for (let i = 0; i < mesh.geometry.index.count; i += 3) {
          const points = [0, 1, 2].map(j => vertex(mesh, i + j));
          for (const [j, a] of points.entries()) {
            const delta = points[(j + 1) % 3].clone().sub(a);
            const length = delta.length(), ray = new Ray(a, delta.normalize());
            for (const face of spill) {
              if (ray.intersectTriangle(...face, false, hit) &&
                  a.distanceTo(hit) > .001 && a.distanceTo(hit) < length - .001) return hit.toArray();
            }
          }
        }
      }
      return null;
    }

    const steps = [];
    async function move(name, keys, done, limit, steer) {
      const t = g.simTime;
      const before = sample();
      const driving = vehicles.current === boat;
      let length = 0, frames = 0;
      const held = keys.split(' ').filter(Boolean);
      for (const k of held) input.setVirtual(k, 1);
      // Simulace, vstupy i kolize běží dál; během pohybu zde nevzniká snímek.
      const render = g.renderer.render;
      g.renderer.render = () => {};
      try {
        while (!done()) {
          check(g.simTime - t < limit, name);
          if (steer) steer();
          const {x,z} = p;
          await new Promise(requestAnimationFrame);
          length += Math.hypot(p.x - x, p.z - z);
          if (++frames % 400 === 0) console.log('573', name, p.toArray().join(','));
          if (driving) check(vehicles.current === boat && terrain.water.pool(p.x, p.z) === 2, 'Změna člunu či zdrže');
        }
      } finally {
        g.renderer.render = render;
        for (const k of held) input.setVirtual(k, 0);
      }
      const after = sample();
      console.log('573', name, JSON.stringify(after));
      steps.push({ name, keys, before, after, length, frames, seconds: g.simTime - t });
    }
    const shore = sample();
    console.log('573', JSON.stringify(shore));
    check(!shore.water && shore.ground && !shore.swimming && shore.money === 1500 && !boat.paid, 'Výchozí stav');
    async function faceBoat() {
      const angle = Math.atan2(start.x - p.x, start.z - p.z);
      input.look((g.rig.yaw - angle) / (.0025 * g.rig.sensitivity), 0);
      await g.waitSim(.15);
    }
    // Stejná sanitizace jako při načtení uložené kondice; rychlost ani proud neměníme.
    player.skills = sanitizeSkills({ ...player.skills, fitness: 405_000 });
    player.stamina = 1;
    check(fitnessLevel(player.skills.fitness) === 10 && player.stamina === 1, 'Kondice plavce');
    await faceBoat();
    await move('Pěšky', 'KeyW', () => collision.groundAt(p.x, p.z, p.y).water, 20);
    await move('Do vody', 'KeyW', () => player.swimming, 3);
    // Kompenzuj příčný proud tak, aby výsledný pohyb mířil přímo k člunu.
    // Směr přepočítáváme při každém herním snímku podle polohy a únavy.
    const steerToBoat = () => {
      const dx = start.x - p.x, dz = start.z - p.z, d = Math.hypot(dx, dz);
      const ux = dx / d, uz = dz / d;
      const [, fx, fz] = riverFlow(p.x, p.z), cx = fx * RIVER_CURRENT_SPEED, cz = fz * RIVER_CURRENT_SPEED;
      const speed = swimSpeed(player.skills.fitness, player.stamina);
      const dot = ux * cx + uz * cz, cross = ux * cz - uz * cx;
      const forward = dot + Math.sqrt(Math.max(0, speed * speed - cross * cross));
      const angle = Math.atan2(forward * ux - cx, forward * uz - cz);
      const diff = Math.atan2(Math.sin(g.rig.yaw - angle), Math.cos(g.rig.yaw - angle));
      input.look(diff / (.0025 * g.rig.sensitivity), 0);
    };
    await faceBoat();
    await move('Plavání', 'KeyW', () => distance() < 4, 240, steerToBoat);
    await g.waitSim(.5);
    const board = sample();
    check(board.swimming && board.f.length && board.distance < 4.3 && Math.abs(p.y - boat.pos.y) < 3, 'Není F');
    input.press('KeyF');
    await g.waitSim(.3);
    check(vehicles.current === boat && boat.paid && economy.money === 1200, 'Nástup/platba');
    check(!spillwayHit(), 'Přepad už na startu');
    const note = vehicles.weirNoteAt;
    // Hra upozorňuje na jez už předem; vyčkej také na skutečný kontakt přepadu.
    await move('Jez', 'KeyW', () => vehicles.weirNoteAt > note && p.z > 290 && p.z < 291 && boat.speed < 0 && !!spillwayHit(), 8);
    const at = sample();
    const hit = spillwayHit();
    console.log('573 přepad', JSON.stringify(hit));
    check(hit, 'Nenalezen průnik s přepadem');
    const ahead = collision.groundAt(p.x, p.z - .5, -Infinity);
    check(ahead.water && ahead.level === 0 && at.pool === 2, 'Hladiny u jezu');
    const t = g.simTime;
    await move('Držení W', 'KeyW', () => g.simTime - t >= 1, 2);
    check(boat.pos.z > 290 && boat.pos.z < 291 && at.speed < 0, 'Chybí odraz');
    check(g.save(), 'Uložení');
    const { pos, height, money } = g.constructor.loadSave();
    const saved = { pos, height, money };
    check(money === 1200 && Math.hypot(pos[0] - board.pos[0], pos[1] - board.pos[2]) < .02, 'Uložení v člunu');
    await move('Zpět', 'KeyS', () => p.z > start.z - 1, 8);
    await move('Brzda', 'Space', () => Math.abs(boat.speed) < .02, 3);
    check(distance() < 1, 'Návrat');
    await move('Obrat', 'KeyW Space KeyD', () => boat.heading < 1.31, 16);
    await move('Ke břehu', 'KeyW', () => p.x > -574, 22);
    await move('Zastavení', 'Space', () => Math.abs(boat.speed) < .1, 4);
    input.press('KeyF');
    await g.waitSim(1);
    const end = sample();
    console.log('573 konec', JSON.stringify(end));
    check(player.mode === 'foot' && !vehicles.current && !end.water && !end.swimming && end.ground, 'Výstup');
    check(g.save(), 'Uložení na břehu');
    return { fixed, shore, board, steps, hit, ahead, saved, end };
  });
  // Novější volné půjčovny rozšiřují flotilu; původních osm pevných lodí ověřuj beze změny.
  const legacy = result.fixed.filter(v => v.kind === 'boat' || v.kind === 'paddle');
  assert.deepEqual(legacy.map(v => v.pool), [1, 0, 2, 2, 2, 2, 2, 2]);
  assert.equal(legacy[1].pos[1], 0);
  assert.ok(d5 > 0, 'Bez odpovědi D5');
  await page.reload();
  await play();
  const restored = await page.evaluate(async () => {
    const g = window.game;
    await g.waitSim(1);
    const v = g.vehicles.vehicles.find(v => v.kind === 'boat' && v.pos.x < -700);
    return {
      player: g.player.pos.toArray(), mode: g.player.mode, swimming: g.player.swimming,
      money: g.economy.money, boat: v.pos.toArray(), paid: v.paid,
    };
  });
  assert.equal(restored.money, 1200);
  assert.equal(restored.mode, 'foot');
  assert.ok(!restored.swimming && !restored.paid);
  assert.deepEqual(restored.boat, legacy[2].pos);
  assert.ok(Math.hypot(restored.player[0] - result.end.pos[0], restored.player[2] - result.end.pos[2]) < .1);
  console.log({ restored, d5, errors });
  writeFileSync(out + '/' + engine + '.json', JSON.stringify({ pipeline, d5, ...result, restored }, null, 2));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
