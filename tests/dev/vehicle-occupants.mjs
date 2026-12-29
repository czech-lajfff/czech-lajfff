// Posádky v blízkých autech, průhledná okna a kabina v první osobě. Snímky: --out=adresář.
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
if (out) mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${info ? ` — ${info}` : ''}`); if (!ok) failed++; };

await page.goto(url.href);
await checkRenderer(page);
await startGame(page, { buttonTimeout: 300_000 * T });
await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 120_000 * T });
await page.evaluate(() => {
  const g = window.game;
  g.time.seconds = 12 * 3600;
  g.city.weather.force('clear', 48, true);
  g.economy.money = 100000;
  g.roads.traffic.emergencyAt = Infinity;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
});

const setup = await page.evaluate(async () => {
  const g = window.game, vm = g.vehicles, V = vm.vehicles[0].constructor;
  const plane = vm.vehicles.find((v) => v.kind === 'plane');
  const x = plane.home.x - 280, z = plane.home.z + 370;
  g.__cockpitOrigin = { x, z };
  g.player.spawn(x, z, 0);
  for (let k = 0; k < 300 && !g.world.isAreaLoaded(x, z, 300); k++) await new Promise((r) => setTimeout(r, 100));
  g.__vehicleRows = [
    ['car', 'hatchback'], ['car', 'estate'], ['police', 'police'], ['fire', 'fire'], ['van', 'wasteTruck'],
  ].map(([kind, body], i) => {
    const v = new V(kind, x + (i - 2) * 3.2, z, 0, '#2a6fb0', true, body);
    vm.addVehicle(v);
    v.parked = false; // provozní vůz bez hráče: musí mít NPC posádku
    return v;
  });
  g.__parkedCar = new V('car', x + 7, z - 7, 0, '#a63b32', true, 'sedan');
  vm.addVehicle(g.__parkedCar); // zaparkované auto vedle hráče musí zůstat prázdné
  g.player.spawn(x, z, 0);
  g.player.setVisible(false);
  g.rig.setMode(18, 1.1, false);
  g.rig.yaw = Math.PI + 0.55; g.rig.pitch = 0.18; g.rig.snap();
  return { bodies: g.__vehicleRows.map((v) => v.carSpec.body) };
});
await page.waitForFunction(() => window.game.vehiclePeople.count >= 4, null, { timeout: 15_000 * T });
await page.waitForTimeout(1400 * T);
const outside = await page.evaluate(() => {
  const g = window.game, b = g.vehicles.parkedCars;
  return { bodies: g.__vehicleRows.map((v) => v.carSpec.body), cars: g.vehiclePeople.count, occupants: g.vehiclePeople.peopleCount,
    sharedPeople: g.people.count, parkedEmpty: !g.vehiclePeople.records.has(g.__parkedCar),
    glass: b.glassMesh.visible, glassMaterial: { transparent: b.glassMesh.material.transparent, opacity: b.glassMesh.material.opacity },
    glassSorted: b.glassMesh.sortObjects };
});
check('řidiči a spolujezdci vznikají jen u nejbližších vozů', outside.cars >= 4 && outside.occupants >= 7 && outside.cars <= 20, JSON.stringify(outside));
check('zaparkované auto vedle hráče zůstává prázdné', outside.parkedEmpty);
check('okna se kreslí průhlednou seřazenou instanční dávkou', outside.glass && outside.glassSorted && outside.glassMaterial.transparent && outside.glassMaterial.opacity < 0.5, JSON.stringify(outside.glassMaterial));
check('běžné, služební i svozové karoserie', setup.bodies.includes('hatchback') && setup.bodies.includes('fire') && setup.bodies.includes('wasteTruck'), setup.bodies.join(', '));
if (out) await page.screenshot({ path: `${out}/po-vozy.png` });
const cull = await page.evaluate(() => {
  const g = window.game, v = g.__vehicleRows[1], hadCrew = g.vehiclePeople.records.has(v);
  v.pos.x += 80; g.vehicles.place(v);
  return hadCrew;
});
await page.waitForFunction(() => !window.game.vehiclePeople.records.has(window.game.__vehicleRows[1]), null, { timeout: 10_000 * T });
check('posádka se uvolní, když vůz odjede za 64 m', cull);
await page.evaluate(() => {
  const g = window.game, v = g.__vehicleRows[3];
  g.player.spawn(v.pos.x, v.pos.z, 0); g.player.setVisible(false);
  g.rig.setMode(7, 1.8, false); g.rig.yaw = Math.PI + 0.28; g.rig.pitch = 0.08; g.rig.snap();
});
await page.waitForTimeout(500 * T);
if (out) await page.screenshot({ path: `${out}/po-vozy-zblizka.png` });

await page.evaluate(() => {
  const g = window.game, vm = g.vehicles, V = g.__vehicleRows[0].constructor;
  for (const v of [...g.__vehicleRows, g.__parkedCar]) vm.removeVehicle(v);
  g.__parkedCar = new V('car', g.__cockpitOrigin.x, g.__cockpitOrigin.z, 0, '#64778a', true, 'sedan');
  vm.addVehicle(g.__parkedCar);
});

const firstPerson = await page.evaluate(() => {
  const g = window.game, vm = g.vehicles, v = g.__parkedCar;
  g.player.setVisible(true);
  g.player.spawn(v.pos.x - 2.5, v.pos.z, 0);
  vm.enter(v);
  return { body: v.carSpec.body, offset: [...v.carSpec.cockpit.camera], detailed: v.isDetailed };
});
await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000));
const exteriorDriver = await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current;
  const head = g.player.avatar.bones[3].getWorldPosition(g.camera.position.clone());
  return { visible: g.player.avatar.root.visible, foreignCrew: g.vehiclePeople.records.has(v), body: v.carSpec.body,
    headY: head.y, roofY: v.pos.y + v.carSpec.shape.roof };
});
check('zvenku je vidět hráčův řidič bez duplicitní posádky a bez průniku střechou',
  exteriorDriver.visible && !exteriorDriver.foreignCrew && exteriorDriver.headY < exteriorDriver.roofY, JSON.stringify(exteriorDriver));
if (out) await page.screenshot({ path: `${out}/po-hrac-v-aute.png` });
await page.keyboard.press('v');
await page.waitForFunction(() => window.game.rig.firstPerson && window.game.vehicles.current?.cockpit?.visible, null, { timeout: 5000 * T });
await page.waitForTimeout(500 * T);
const cabin = await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current, camera = g.camera.position;
  const c = v.carSpec.cockpit, h = v.heading, co = Math.cos(h), si = Math.sin(h);
  const expected = { x: v.pos.x + c.camera[0] * co + c.camera[2] * si,
    y: v.pos.y + c.camera[1], z: v.pos.z - c.camera[0] * si + c.camera[2] * co };
  return { mode: g.player.mode, firstPerson: g.rig.firstPerson, cockpit: v.cockpit.visible,
    foreignCrew: g.vehiclePeople.records.has(v), playerVisible: g.player.avatar.root.visible,
    glass: v.model.root.getObjectByName('car-glass')?.material?.transparent ?? false,
    error: Math.hypot(camera.x - expected.x, camera.y - expected.y, camera.z - expected.z), drawCalls: g.renderer.info.render.calls };
});
check('V přepíná první osobu za volant', cabin.mode === 'vehicle' && cabin.firstPerson && cabin.cockpit, JSON.stringify(cabin));
check('hráčův Avatar je viditelný a nahrazuje cizí posádku', cabin.playerVisible && !cabin.foreignCrew);
check('kamera sedí na souřadnicích z CarSpec', cabin.error < 0.08, `odchylka ${cabin.error.toFixed(3)} m`);
check('kabina má samostatná průhledná skla', cabin.glass, 'glass material transparent');
if (out) await page.screenshot({ path: `${out}/po-kabina.png` });
await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current;
  g.player.spawn(v.pos.x, v.pos.z, v.heading);
});
await page.waitForFunction(() => !window.game.rig.firstPerson && !window.game.rig.firstPersonSeat &&
  window.game.player.avatar.root.visible && !window.game.vehicles.current?.cockpit?.visible, null, { timeout: 5000 * T });
check('přesun hráče vypne kokpit a znovu ukáže postavu', true);

const parkedAfterExit = await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current;
  if (!v) return false;
  g.vehicles.tryExit();
  g.__exitCar = v;
  return true;
});
await page.waitForFunction(() => !window.game.vehicles.current, null, { timeout: 5000 * T });
await page.waitForTimeout(350 * T);
const exitState = await page.evaluate(() => {
  const g = window.game, v = g.__exitCar;
  return { sameCar: !!v && v.parked, empty: !!v && !g.vehiclePeople.records.has(v),
    firstPerson: g.rig.firstPerson, seat: g.rig.firstPersonSeat, visible: g.player.avatar.root.visible };
});
check('po vystoupení je auto prázdné a pohled z kabiny vypnutý', exitState.sameCar && exitState.empty &&
  !exitState.firstPerson && !exitState.seat && exitState.visible, JSON.stringify(exitState));

await page.evaluate(() => {
  const g = window.game;
  g.vehicles.removeVehicle(g.__exitCar);
  g.player.spawn(g.__cockpitOrigin.x, g.__cockpitOrigin.z, 0);
  g.rig.setMode(8, 1.8, false); g.rig.yaw = 0; g.rig.pitch = 0; g.rig.snap();
});
await page.waitForTimeout(500 * T);

await page.evaluate(() => {
  const g = window.game, vm = g.vehicles, V = g.__vehicleRows[0].constructor, p = g.__cockpitOrigin;
  g.__queueCars = [new V('car', p.x, p.z + 7, 0, '#64778a', true, 'hatchback'),
    new V('car', p.x, p.z + 17, 0, '#b34534', true, 'estate')];
  for (const v of g.__queueCars) { vm.addVehicle(v); v.parked = false; }
  g.player.spawn(p.x, p.z + 4.5, 0);
  vm.enter(g.__queueCars[0]);
});
await page.keyboard.press('v');
await page.waitForFunction(() => window.game.rig.firstPerson && window.game.vehicles.current === window.game.__queueCars[0], null,
  { timeout: 5000 * T });
await page.waitForTimeout(550 * T);
const queue = await page.evaluate(() => {
  const g = window.game, [near, far] = g.__queueCars, batch = g.vehicles.parkedCars;
  return { currentCrew: g.vehiclePeople.records.has(near), frontCrew: g.vehiclePeople.records.has(far),
    glass: batch.glassMesh.visible, sorted: batch.glassMesh.sortObjects };
});
check('pohled z auta prochází přes skla dvou vozů ve frontě', !queue.currentCrew && queue.frontCrew && queue.glass && queue.sorted, JSON.stringify(queue));
if (out) await page.screenshot({ path: `${out}/po-fronta-sklem.png` });
await page.evaluate(() => window.game.vehicles.tryExit());
await page.waitForFunction(() => !window.game.vehicles.current, null, { timeout: 5000 * T });
await page.evaluate(() => { for (const v of window.game.__queueCars) window.game.vehicles.removeVehicle(v); });
await page.evaluate(() => window.game.player.spawn(window.game.__cockpitOrigin.x, window.game.__cockpitOrigin.z, 0));
await page.waitForTimeout(350 * T);

// Kontrola a screenshoty čelního pohledu, obou boků pod úhlem 60° a zadního pohledu všech CarSpec.
const cockpitBodies = process.argv.includes('--quick') ? ['sedan']
  : ['mpv', 'liftback', 'coupe', 'hatchback', 'sedan', 'estate', 'suv', 'van', 'responseVan', 'taxi',
    'police', 'ambulance', 'fire', 'wasteTruck'];
for (const body of cockpitBodies) {
  await page.evaluate((body) => {
    const g = window.game, vm = g.vehicles;
    const kind = body === 'taxi' ? 'taxi' : ['police', 'ambulance', 'fire', 'responseVan', 'wasteTruck', 'van'].includes(body) ? 'van' : 'car';
    const car = new g.vehicles.vehicles[0].constructor(kind, g.player.pos.x, g.player.pos.z, 0, '#64778a', true, body);
    vm.addVehicle(car);
    vm.enter(car);
    g.__cockpitTestCar = car;
    return true;
  }, body);
  await page.keyboard.press('v');
  await page.waitForFunction(() => window.game.rig.firstPerson && window.game.vehicles.current?.cockpit?.visible, null, { timeout: 5000 * T });
  for (const [view, angle] of [['dopredu', 0], ['vlevo-60', Math.PI / 3], ['vpravo-60', -Math.PI / 3], ['dozadu', Math.PI]]) {
    await page.evaluate((yaw) => { const r = window.game.rig; r.follow = false; r.yaw = yaw; r.pitch = 0; }, angle);
    await page.waitForTimeout(130 * T);
    if (out) await page.screenshot({ path: `${out}/kabina-${body}-${view}.png` });
  }
  await page.evaluate(() => window.game.vehicles.tryExit());
  await page.waitForFunction(() => !window.game.vehicles.current, null, { timeout: 5000 * T });
  await page.evaluate(() => window.game.vehicles.removeVehicle(window.game.__cockpitTestCar));
  await page.waitForTimeout(100 * T);
}

if (errors.length) { console.log('chyby konzole:\n  ' + errors.join('\n  ')); failed++; }
else console.log('bez chyb v konzoli');
await browser.close();
process.exit(failed ? 1 : 0);
