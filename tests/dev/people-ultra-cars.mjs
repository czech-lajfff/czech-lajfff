// Řidiči a cestující zblízka: tatáž zastavená scéna ve vysoké úrovni a v Ultra. Vozy stojí v řadě na volné ploše letiště
// Letná (jako vehicle-occupants.mjs), tramvaj v zastávce Národní divadlo. Hlídá, že mimo Ultra se nic nestáhne a po
// návratu jsou počty stejné. --only-high vyfotí jen vysokou úroveň a běží i na starší verzi hry.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/people-ultra-cars.mjs [--shots=složka] [--only=hatchback,…] [--only-high]
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/people-ultra-cars', only = arg('only')?.split(','), onlyHigh = process.argv.includes('--only-high');
mkdirSync(out, { recursive: true });
// kamera vůči sedadlu řidiče: [vlevo, nahoru nad sedák, dopředu], cíl stejně
const SIDE = { eye: [1.75, 0.62, 0.75], aim: [-0.1, 0.35, 0.1], fov: 40 }, FRONT = { eye: [0.25, 0.75, 3.1], aim: [-0.25, 0.4, 0], fov: 30 }, REAR = { eye: [1.8, 0.8, -1.3], aim: [-0.1, 0.35, 0.25], fov: 40 };
const CARS = [['car', 'hatchback'], ['car', 'estate'], ['police', 'police'], ['fire', 'fire'], ['van', 'wasteTruck'], ['ambulance', 'ambulance'], ['car', 'suv'], ['taxi', 'taxi']];
const SHOTS = {
  'hatchback-bok': { car: 0, cam: SIDE }, 'hatchback-celo': { car: 0, cam: FRONT }, 'hatchback-zezadu': { car: 0, cam: REAR },
  'kombi-celo': { car: 1, cam: FRONT }, 'policie-bok': { car: 2, cam: SIDE }, 'policie-celo': { car: 2, cam: FRONT },
  'hasici-bok': { car: 3, cam: SIDE }, 'svoz-bok': { car: 4, cam: SIDE }, 'sanitka-bok': { car: 5, cam: SIDE }, 'sanitka-celo': { car: 5, cam: FRONT },
  'suv-bok': { car: 6, cam: SIDE }, 'taxi-bok': { car: 7, cam: SIDE }, 'suv-noc': { car: 6, cam: SIDE, hour: 21 },
  'tramvaj': { tram: true, hour: 13 },
};
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], fetched = [], report = {};
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /Ultra se nenačet/.test(m.text())) errors.push(m.text().slice(0, 800)); });
page.on('request', (r) => { if (/people-ultra\/|UltraCrowd|UltraFigure/.test(r.url())) fetched.push(r.url()); });
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'high');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await page.addStyleTag({ content: '#hud, #minimap, #hud-prompt, #hud-notify, #first-start, .hud { visibility: hidden !important; }' });
const frame = async (file) => {
  const r = await page.evaluate(() => {
    const g = window.game;
    g.view.render(g.scene, g.camera);
    return { png: g.renderer.domElement.toDataURL('image/png'), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, shadow: { ...g.shadowRender }, crowd: g.people.crowd?.size ?? 0 };
  });
  const png = Buffer.from(r.png.split(',')[1], 'base64');
  if (file) writeFileSync(`${out}/${file}.png`, png);
  return { ...r, png: createHash('sha256').update(png).digest('hex').slice(0, 16) };
};
const quality = (q) => page.evaluate(async (q) => { const g = window.game; g.setSettings({ ...g.settings, quality: q, ultraEffects: q === 'ultra' }); await g.view.ready; g.people.update(1e-4, g.camera); }, q);
// scéna stojí, takže karoserie a posádky je po změně kvality potřeba srovnat zvlášť
const refresh = (ultra) => page.evaluate(async (ultra) => {
  const g = window.game; g.vehiclePeople.clearCrews(); // stejné oblečení i po změně hodiny
  const step = () => { g.vehicles.update(1e-4, 100); g.vehiclePeople.update(g.vehicles.vehicles, g.roads.traffic.cars, g.camera.position, g.peds.dress, g.vehicles.current); };
  for (let i = 0; i < (ultra ? 1200 : 3); i++) {
    step();
    // `ultra` = načtená místa podrobných posádek, starší verze hry je nemá
    if (ultra && i > 5 && g.scene.getObjectByName('ultra-cars') && g.vehiclePeople.ultra !== null) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  for (let i = 0; i < 3; i++) step();
  const c = window.__cam; g.camera.position.set(...c.eye); g.camera.lookAt(...c.aim); g.camera.fov = c.fov; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld(true);
  g.people.update(1e-4, g.camera);
}, ultra);
const loaded = () => page.waitForFunction(() => { const g = window.game, p = g.player.pos; return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending; }, null, { timeout: 240_000 * T });
await page.evaluate(async (cars) => {
  const g = window.game, vm = g.vehicles, V = vm.vehicles[0].constructor, plane = vm.vehicles.find((v) => v.kind === 'plane');
  const o = window.__origin = { x: plane.home.x - 280, z: plane.home.z + 370 };
  g.time.setDate(2026, 5, 14); g.time.seconds = 12 * 3600; g.time.paused = true; g.city.weather.force('clear', 999, true); g.city.weather.snowCover = g.city.weather.wet = 0;
  g.roads.traffic.emergencyAt = Infinity;
  g.player.spawn(o.x, o.z, 0); g.player.setVisible(false);
  window.__cars = cars.map(([kind, body], i) => {
    const v = new V(kind, o.x + (i - cars.length / 2) * 4.2, o.z, 0, ['#2a6fb0', '#8a8f94', '#fff', '#fff', '#fff', '#fff', '#6b2430', '#fff'][i], true, body);
    vm.addVehicle(v); v.parked = false;
    return v;
  });
}, CARS);
await loaded();
for (const [name, s] of Object.entries(SHOTS)) {
  if (only && !only.includes(name)) continue;
  await page.evaluate(async (s) => {
    const g = window.game;
    g.renderer.setAnimationLoop((t) => g.frame(t));
    g.time.seconds = (s.hour ?? 12) * 3600;
    if (s.tram) {
      const car = g.transitSys.cars.filter((c) => c.line.route.short === '9' && c.line.variant.dir === 0)[0], i = car.line.variant.stops.findIndex((p) => p.name === 'Národní divadlo');
      car.temp = true; car.s = car.line.stopS[i]; car.speed = 0; car.dwell = 99999; car.stoppedAt = i; car.next = i + 1;
      const [x, z, h] = car.line.track.sample(car.s - 4);
      g.player.spawn(x, z);
      const y = g.terrain.heightAt(x, z);
      window.__cam = { eye: [x + Math.sin(h) - 4.2 * Math.cos(h), y + 1.9, z + Math.cos(h) + 4.2 * Math.sin(h)], aim: [x, y + 1.75, z], fov: 50 };
    } else {
      const v = window.__cars[s.car], c = v.carSpec, sn = Math.sin(v.heading), cs = Math.cos(v.heading);
      const at = ([l, u, f]) => { const a = c.cockpit.driverX + l * (l > 0.5 ? (c.width / 2 + 0.95) / 1.75 : 1), b = c.cockpit.seatZ + f; return [v.pos.x + cs * a + sn * b, v.pos.y + c.seatY + u, v.pos.z - sn * a + cs * b]; };
      g.player.spawn(window.__origin.x, window.__origin.z + 6, 0);
      window.__cam = { eye: at(s.cam.eye), aim: at(s.cam.aim), fov: s.cam.fov };
    }
    g.rig.update = () => { const c = window.__cam; g.camera.position.set(...c.eye); g.camera.lookAt(...c.aim); };
    g.player.setVisible(false);
  }, s);
  await loaded();
  await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000));
  const crew = await page.evaluate(() => {
    const g = window.game, c = window.__cam;
    g.renderer.setAnimationLoop(null); g.player.avatar.root.visible = false;
    g.camera.position.set(...c.eye); g.camera.lookAt(...c.aim); g.camera.fov = c.fov; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld(true);
    g.people.update(1e-4, g.camera);
    return g.people.count;
  });
  if (!onlyHigh) await quality('high');
  await refresh(false);
  await frame();
  const high = await frame(`${name}-dnes`);
  report[name] = { high };
  if (onlyHigh) { console.log(name, JSON.stringify(high)); continue; }
  if (Object.keys(report).length === 1) check(fetched.length === 0, 'mimo Ultra se nestáhl kód ani data podrobných postav');
  await quality('ultra');
  await refresh(true);
  const seen = await page.evaluate(async () => {
    const g = window.game;
    let calm = 0;
    for (let i = 0; i < 1500 && calm < 12; i++) {
      const c = g.people.crowd, before = c?.size ?? -1;
      g.people.update(1e-4, g.camera);
      for (const p of c?.people.values() ?? []) if (p.figure) p.fade = 1;
      calm = c && c.building === 0 && c.size === before ? calm + 1 : 0;
      await new Promise((r) => setTimeout(r, 30));
    }
    for (let i = 0; i < 40; i++) g.people.update(1 / 30, g.camera);
    return g.people.crowd.size;
  });
  const ultra = await frame(`${name}-ultra`);
  await quality('high');
  await refresh(false);
  await frame();
  const again = await frame();
  Object.assign(report[name], { ultra });
  console.log(name, JSON.stringify({ postav: crew, vysoka: [high.calls, high.tris, high.shadow], ultra: [ultra.calls, ultra.tris, ultra.shadow], podrobnych: seen }));
  check(seen > 0, `${name}: podrobná posádka`);
  check(again.calls === high.calls && again.tris === high.tris && again.crowd === 0, `${name}: po návratu stejné počty (${again.calls}/${again.tris})`);
}
writeFileSync(`${out}/pocty.json`, JSON.stringify(report, null, 1));
check(errors.length === 0, `bez chyb (${errors.join(' | ')})`);
await browser.close();
process.exit(failed ? 1 : 0);
