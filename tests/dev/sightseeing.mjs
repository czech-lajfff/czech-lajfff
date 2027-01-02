// Skutečný nákup přes E, vyplutí, chůze a fotopas na palubě, návrat, save/load u mola.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
let reloading = false;
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => {
  if (m.type() === 'error' && !(reloading && /Failed to fetch|NetworkError|aborted/i.test(m.text()))) errors.push(m.text());
});
const url = gameUrl();
url.searchParams.set('lang', 'cs');
const ev = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 30000 * T });
const waitSim = s => ev(s => window.game.waitSim(s), s);
const read = () => ev(() => {
  const g = window.game, sys = g.transitSys.cruises.sightseeing;
  return { mode: g.player.mode, phase: sys.voyage?.phase ?? null, pos: g.player.pos.toArray(),
    eye: g.camera.position.toArray(), first: g.rig.firstPerson, money: g.economy.money,
    travel: g.canTravel, vehicle: !!g.vehicles.current, map: g.maps.bigOpen, swimming: g.player.swimming,
    elapsed: sys.voyage?.elapsed ?? 0, pitch: g.rig.pitch, deck: [sys.deckX, sys.deckZ] };
});
async function boot() {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await until(() => window.game?.started);
}
try {
  await fixClock(page, [2026, 12, 11]);
  url.searchParams.set('keepbridges', '1');
  await page.goto(url.href);
  await checkRenderer(page);
  await boot();

  await page.keyboard.press('KeyP');
  await page.click('#phone:not(.hidden) [data-a="attractions"]');
  await page.click('#phone [data-a="cruise-pier"]');
  const waypoint = await ev(() => { const { x, z, label } = window.game.maps.waypoint; return { x, z, label }; });
  assert.equal(waypoint.label, 'Molo u Čechova mostu');
  await page.keyboard.press('KeyP');
  await until(() => !window.game.input.uiOpen);

  const course = await ev(async () => {
    const { sightseeingRoute, sightseeingPose, SIGHTSEEING_PIER: pier } = await import('/src/transit/Sightseeing.ts');
    const { cruiseOutline } = await import('/src/transit/cruiseCollision.ts');
    const { CRUISE_SIZE } = await import('/src/transit/cruiseModels.ts');
    const { SMICHOV_APPROACH } = await import('/src/world/lockSites.ts');
    const { Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
    const g = window.game;
    g.time.setDate(2026, 12, 11);
    g.time.seconds = 9 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.transitSys.cruises.update(0);
    const start = sightseeingPose(0), pool = g.terrain.water.pool(start[0], start[1]);
    if (!pool || g.terrain.isWater(pier.x, pier.z)) throw new Error('Nástupiště musí být na souši u řeky.');
    const footprint = [...cruiseOutline(CRUISE_SIZE.modern), ...[-9, 0, 9].flatMap(v => [-3, 0, 3].map(u => [u, v]))];
    // Obálky celých tras (včetně otočeného trupu a rezervy mezi vzorky).
    // Kontrolují i současnou letní plavbu, ačkoliv test nástupu běží v prosinci.
    const swept = (length, pose, hull) => {
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      const count = Math.max(1, Math.ceil(length));
      for (let i = 0; i <= count; i++) {
        const [x, z, h] = pose(i * length / count), c = Math.cos(h), s = Math.sin(h);
        for (const [u, v] of hull) {
          const px = x + c * u + s * v, pz = z - s * u + c * v;
          box[0] = Math.min(box[0], px - 2); box[1] = Math.min(box[1], pz - 2);
          box[2] = Math.max(box[2], px + 2); box[3] = Math.max(box[3], pz + 2);
        }
      }
      return box;
    };
    const cruises = g.transitSys.cruises;
    const routes = cruises.models.map(({ kind, outline }) =>
      [kind, swept(cruises.paths[kind]?.length ?? 0, s => cruises.pose(kind, s), outline)]);
    routes.push(['vyhlídková plavba', swept(sightseeingRoute.length, s => sightseeingPose(s / sightseeingRoute.length), footprint)]);
    const xs = SMICHOV_APPROACH.filter((_, i) => i % 2 === 0), zs = SMICHOV_APPROACH.filter((_, i) => i % 2 === 1);
    // Smíchovská loď používá dvojnásobně dlouhý trup přívozu (poloměr < 10 m).
    routes.push(['smíchovská loď', [Math.min(...xs) - 10, Math.min(...zs) - 10, Math.max(...xs) + 10, Math.max(...zs) + 10]]);
    const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
    for (const [i, [name, box]] of routes.entries()) {
      for (const [other, otherBox] of routes.slice(i + 1)) {
        // Moderní loď a hratelná plavba používají stejnou instanci a nikdy neplují zároveň.
        if (name === 'modern' && other === 'vyhlídková plavba') continue;
        if (overlaps(box, otherBox)) throw new Error(`Překryv plaveb: ${name} / ${other}`);
      }
      for (const site of g.locks.sites) {
        if (name === 'smíchovská loď' && site.kind === 'smichov') continue;
        if ([site, ...site.approaches].some(part => overlaps(box, part.box)))
          throw new Error(`Plavba ${name} zasahuje do komory nebo rejdy ${site.kind}`);
      }
    }
    const overhead = new Raycaster(new Vector3(), new Vector3(0, 1, 0), 0, 5.15);
    for (let s = 0; s < sightseeingRoute.length; s += 1.5) {
      const [x, z, h] = sightseeingPose(s / sightseeingRoute.length);
      const level = g.terrain.waterLevelAt(x, z);
      for (const u of [-2.65, 0, 2.65]) {
        const px = x + Math.cos(h) * u, pz = z - Math.sin(h) * u;
        if (g.bridges.deckAt(px, pz) === null) continue;
        overhead.ray.origin.set(px, level, pz);
        if (overhead.intersectObject(g.bridges.group, true).length)
          throw new Error(`Nízká překážka nad otevřenou palubou u ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
      for (const [u, v] of footprint) {
        const px = x + Math.cos(h) * u + Math.sin(h) * v, pz = z - Math.sin(h) * u + Math.cos(h) * v;
        if (g.terrain.water.pool(px, pz) !== pool || g.collision.resolve(px, pz, .7, level).hit)
          throw new Error(`Trup mimo plavební profil u ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    }
    g.player.spawn(pier.x, pier.z, 1);
    g.economy.money = 200;
    return pier;
  });
  assert.deepEqual({ x: waypoint.x, z: waypoint.z }, course);
  await until(({ x, z }) => window.game.world.isAreaLoaded(x, z, 200), course);
  await page.waitForSelector('#hud-prompt.show', { timeout: 30000 * T });
  await page.keyboard.press('KeyE');
  await waitSim(.2);
  assert.equal((await read()).phase, null);
  assert.equal((await read()).money, 200, 'prodej nezačal dvě hodiny před odjezdem');
  await ev(() => { window.game.time.seconds = 11 * 3600 - 1; });
  await page.waitForFunction(() => document.querySelector('#hud-prompt')?.textContent?.includes('koupit lístek'));
  await page.keyboard.press('KeyE');
  await waitSim(.2);
  assert.equal((await read()).phase, null);
  assert.equal((await read()).money, 200, 'nedostatek peněz');
  await ev(() => { window.game.economy.money = 2000; window.game.player.godMode = true; });
  await page.keyboard.press('KeyE');
  await waitSim(.2);
  assert.equal((await read()).money, 2000, 'jen Real life mode');
  const shorePitch = .27;
  // Dvě skutečné nabídky v témže snímku: půjčení vozidla vedle nástupu na loď.
  await ev(async ({ x, z, shorePitch }) => {
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const g = window.game;
    g.player.godMode = false;
    g.rig.pitch = shorePitch;
    window.testCruiseBike = new Vehicle('ebike', x + 1, z, 0, '#12546f', true);
    g.vehicles.addVehicle(window.testCruiseBike);
  }, { ...course, shorePitch });
  await until(() => window.game.offerKeys.e && window.game.offerKeys.f);
  await ev(() => {
    window.game.input.press('KeyE');
    window.game.input.press('KeyF');
  });
  await until(() => window.game.transitSys.cruises.sightseeing.voyage?.phase === 'boarding');
  const aboard = await read();
  assert.equal(aboard.money, 1550);
  assert.equal(aboard.first, true);
  assert.equal(aboard.travel, false);
  assert.equal(aboard.vehicle, false, 'F ze stejného snímku nesmí po nástupu spustit druhou jízdu');
  await ev(() => window.game.vehicles.removeVehicle(window.testCruiseBike));
  await waitSim(.25);
  assert.equal((await read()).phase, 'boarding', 'loď stojí do odjezdu');

  await ev(() => { window.game.time.paused = false; });
  await until(() => window.game.transitSys.cruises.sightseeing.voyage?.phase === 'sailing');
  await waitSim(1.3);
  assert.ok(Math.hypot((await read()).pos[0] - aboard.pos[0], (await read()).pos[2] - aboard.pos[2]) > .3);
  await page.keyboard.down('KeyW');
  await waitSim(.75);
  await page.keyboard.up('KeyW');
  const walking = await read();
  assert.ok(Math.hypot(...walking.deck) > 1, 'volný pohyb po palubě');
  assert.ok(Math.abs(walking.eye[1] - walking.pos[1] - 1.7) < .02);
  await page.keyboard.press('KeyE');
  await waitSim(.1);
  assert.equal((await read()).money, 1550, 'za plavby nelze znovu koupit lístek');

  // Do vody se na uzavřené palubě neskáče. Směr kolmo k boku v souřadnicích lodi.
  await ev(() => {
    const g = window.game;
    g.rig.yaw = g.transitSys.cruises.sightseeing.shipHeading + Math.PI / 2;
  });
  await page.keyboard.down('KeyW');
  await page.keyboard.press('Space');
  await waitSim(2.5);
  await page.keyboard.up('KeyW');
  const edge = await read();
  assert.ok(Math.abs(edge.deck[0] - 2.65) < .02, 'zábradlí zastaví chůzi');
  assert.equal(edge.swimming, false);
  assert.equal(edge.pos[1], aboard.pos[1], 'skok na palubě nezvedne hráče');

  await page.keyboard.press('KeyM');
  await until(() => window.game.maps.bigOpen);
  const mapped = await read();
  await page.keyboard.press('KeyW');
  await waitSim(.25);
  const mapLater = await read();
  assert.deepEqual(mapLater.deck, mapped.deck);
  assert.ok(mapLater.elapsed > mapped.elapsed, 'mapa plavbu nezastaví');
  await page.keyboard.press('Escape');
  await until(() => !window.game.input.uiOpen);

  await page.keyboard.press('KeyP');
  await page.click('#phone:not(.hidden) [data-a="taxi"]');
  await page.locator('#phone [data-a="ride"]').first().click();
  await until(() => !window.game.input.uiOpen);
  const afterTaxi = await read();
  assert.equal(afterTaxi.travel, false);
  assert.equal(afterTaxi.money, 1550, 'taxi z paluby nelze koupit');
  assert.equal(afterTaxi.phase, 'sailing');

  // Hodinu nečekáme; posuneme pražské hodiny, ne vnitřní stav plavby.
  await ev(() => { window.game.time.seconds = 11 * 3600 + 750; });
  await waitSim(.3);
  await ev(async () => {
    const { toLocal } = await import('/src/geo/proj.ts');
    const g = window.game, [x, z] = toLocal(50.08645, 14.41140);
    g.rig.yaw = Math.atan2(x - g.player.pos.x, z - g.player.pos.z);
    g.rig.pitch = Math.atan2(g.camera.position.y - g.collision.groundAt(x, z).y - 12,
      Math.hypot(x - g.player.pos.x, z - g.player.pos.z));
  });
  await waitSim(.2);
  await page.keyboard.press('KeyC');
  await waitSim(.15);
  await page.keyboard.press('KeyC');
  await until(() => window.game.photo.taken.has('karluv-most'));
  const paidPhoto = (await read()).money;
  assert.ok(paidPhoto > 1550, 'první snímek Karlova mostu byl odměněn');
  await page.keyboard.press('KeyC');
  await waitSim(.1);
  assert.equal((await read()).money, paidPhoto, 'opakovaná fotka Karlova mostu je bez odměny');
  await ev(() => { window.game.photo.toggle(); });

  await ev(() => { window.game.time.seconds = 11 * 3600 + 2999.5; });
  await waitSim(.8);
  const shore = await read();
  assert.equal(shore.mode, 'foot');
  assert.equal(shore.first, false);
  assert.equal(shore.pitch, shorePitch);
  assert.equal(shore.travel, true);
  assert.ok(Math.hypot(shore.pos[0] - course.x, shore.pos[2] - course.z) < .2);

  await ev(() => {
    const g = window.game;
    g.time.setDate(2026, 12, 12);
    g.time.seconds = 15.5 * 3600 - 1;
    g.time.paused = true;
  });
  await page.waitForFunction(() => document.querySelector('#hud-prompt')?.textContent?.includes('Adventní'));
  const beforeAdvent = await read();
  await page.keyboard.press('KeyE');
  await until(() => window.game.transitSys.cruises.sightseeing.voyage?.phase === 'boarding');
  await ev(() => { window.game.time.paused = false; });
  await until(() => window.game.transitSys.cruises.sightseeing.voyage?.phase === 'sailing');
  const advent = await read();
  assert.equal(advent.money, beforeAdvent.money - 650);
  assert.equal(await ev(() => window.game.transitSys.cruises.sightseeing.voyage.duration), 3600);
  await ev(() => { window.game.time.seconds = 16 * 3600; });
  await waitSim(.5);
  assert.ok(await ev(() => window.game.save()));
  reloading = true;
  await page.reload();
  await boot();
  reloading = false;
  const restored = await read();
  assert.equal(restored.money, advent.money);
  assert.equal(restored.phase, null);
  assert.equal(restored.mode, 'foot');
  assert.ok(Math.hypot(restored.pos[0] - course.x, restored.pos[2] - course.z) < .2);
  assert.deepEqual(errors, [], 'bez chyb v konzoli');
  console.log('✓ Trasa, nástup E+F, jízdní řád, zábradlí, mapa, blokování taxi, fotopas, návrat i načtení.');
} finally {
  await browser.close();
}
