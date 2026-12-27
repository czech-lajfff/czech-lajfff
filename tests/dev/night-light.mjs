// Světlo ulice v noci (#207, world/lampLight.ts): lampa svítí na zem po celé Nerudově (svah), za zdmi je tma, ve dne se nic
// nemění, výlohy po zavíračce zhasnou, jedoucí auta mají kužely a vozy MHD rozsvícený vnitřek. Na konci snímky auta, vozu
// MHD a mokré dlažby.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/night-light.mjs [adresář pro snímky]
//          (PW_SWIFTSHADER=1 = softwarový WebGL)
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/night-light';
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 1;
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errs = [], fails = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
const ev = (fn, a) => page.evaluate(fn, a);
await ev(() => { const g = window.game; g.hud.notify = () => {}; g.time.setDate(2026, 10, 10); });

const go = async (lat, lon, tLat, tLon, hour, { pitch = 0.05, dist = 7, wet = 0 } = {}) => {
  const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(tLat, tLon), yaw = Math.atan2(tx - x, tz - z);
  await ev(([x, z, yaw, pitch, dist, hour, wet]) => {
    const g = window.game;
    g.time.seconds = hour * 3600; g.city.weather.force('clear', 999, true); g.city.weather.wet = wet;
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch; g.rig.targetDistance = g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [x, z, yaw, pitch, dist, hour, wet]);
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.missingAround(p.x, p.z).missing === 0 && !g.terrain.uploading; }, null, { timeout: 60000 * T }).catch(() => {});
  await ev((s) => window.game.waitSim(s), 1.5);
};
const shot = (n) => page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 85 });
const K = () => ev(() => window.game.city.lamps.light.uniforms.uLampK.value.toArray());
const NERUDOVA = [50.08851, 14.3993, 50.0885, 14.3968];

await go(...NERUDOVA, 12);
check('ve dne lampy nesvítí', (await K()).every((v) => v < 0.01));

await go(...NERUDOVA, 20.5);
// všechny lampy v okolí mají spočítaný dosah
await page.waitForFunction(() => { const g = window.game, p = g.camera.position; return g.city.lamps.index.query(p.x, p.z, 150).every((l) => l.light.fan); }, null, { timeout: 30000 * T }).catch(() => {});
await ev(() => window.game.waitSim(0.3));
const light = await ev(async () => {
  const { Polyline } = await import('/src/core/util.ts');
  const g = window.game, level = g.city.lamps.light.levels[0];
  const half = (h) => { const e = (h >> 10) & 31, f = h & 1023; return e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024); };
  const buf = new Uint16Array(4);
  const at = (x, z) => {
    const r = level.rect.value, u = (x - r.x) * r.z, v = (z - r.y) * r.z;
    g.renderer.readRenderTargetPixels(level.rt, Math.floor(u * level.px), Math.floor(v * level.px), 1, 1, buf);
    return half(buf[1]);
  };
  const p = g.player.pos, lamps = g.city.lamps.index.query(p.x, p.z, 110);
  const foot = lamps.map((l) => at(l.light.x, l.light.z));
  // Přímka podle natočení kamery po 70 m protíná domy na severní straně zatáčky.
  const road = g.world.tiles.get('-4,-1').data.roads.find(r => r.id === 7649443);
  const axis = new Polyline(road.p), start = axis.project(p.x, p.z).s;
  if (start + 100 > axis.length) throw Error('Chybí úsek Nerudovy pro měření');
  const street = [], inside = [];
  for (let s = 0; s < 100; s += 2) {
    const [x, z] = axis.sample(start + s);
    street.push(at(x, z));
  }
  const [x0, z0] = axis.sample(start), [x1, z1] = axis.sample(start + 100);
  for (const l of lamps) for (let a = 0; a < 6.28; a += 0.39) for (const r of [12, 16]) {
    const x = l.x + Math.sin(a) * r, z = l.z + Math.cos(a) * r;
    if ([[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dz]) => g.collision.inside(x + dx, z + dz, g.terrain.heightAt(x + dx, z + dz) + 1))) inside.push(at(x, z));
  }
  const min = (a) => Math.min(...a), mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  return { lamps: lamps.length, foot: min(foot), street: [min(street), mean(street)], inside: inside.length ? mean(inside) : null, n: inside.length, slope: g.terrain.heightAt(x1, z1) - g.terrain.heightAt(x0, z0), stats: g.city.lamps.light.stats };
});
console.log(JSON.stringify(light));
check('pod každou lampou je světlo', light.lamps > 3 && light.foot > 0.3, `${light.lamps} lamp, nejméně ${light.foot.toFixed(2)}`);
check('100 m Nerudovy je osvětlených i ve svahu', light.slope > 3 && light.street[0] > 0.03, `stoupání ${light.slope.toFixed(1)} m, nejméně ${light.street[0].toFixed(2)}, průměr ${light.street[1].toFixed(2)}`);
if (light.n) check('za zdmi je tma', light.inside < light.street[1] * 0.35, light.inside.toFixed(3));
// uLampK.y je jas jedné otevřené výlohy. Otevírací doba mění úseky
// v alfa kanálu mapy, proto porovnáme jejich světlo na stejném území.
const shopLight = () => ev(() => {
  const g = window.game, map = g.city.lamps.light, level = map.levels[0];
  const size = level.px / 2, offset = (level.px - size) / 2;
  const pixels = new Uint16Array(size * size * 4);
  g.renderer.readRenderTargetPixels(level.rt, offset, offset, size, size, pixels);
  let sum = 0;
  for (let i = 3; i < pixels.length; i += 4) {
    const h = pixels[i], e = h >> 10, f = h & 1023;
    sum += e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024);
  }
  return { sum: sum * map.uniforms.uLampK.value.y, rect: level.rect.value.toArray() };
});
const evening = await shopLight();
await go(...NERUDOVA, 23.5);
const late = await shopLight();
check('stejná oblast výloh', evening.rect.every((v, i) => v === late.rect[i]));
check('po zavíračce výlohy svítí méně, lampy svítí dál', late.sum < evening.sum * 0.5 && (await K())[0] > 0.9, `${evening.sum.toFixed(2)} → ${late.sum.toFixed(2)}`);

// auta: Karlovo náměstí, počkat na provoz
await go(50.07665, 14.41935, 50.0742, 14.4187, 20.5);
const cars = await ev(async () => {
  const g = window.game;
  for (let i = 0; i < 12; i++) { if (g.beams.mesh.geometry.instanceCount > 2) break; await g.waitSim(1); }
  return { beams: g.beams.mesh.geometry.instanceCount, visible: g.beams.mesh.visible };
});
check('jedoucí vozidla mají světla', cars.visible && cars.beams > 0, `${cars.beams}`);
const beside = (what) => ev(async (what) => {
  const g = window.game, p = g.player.pos, d = (x, z) => Math.hypot(x - p.x, z - p.z);
  const list = what === 'auto' ? g.roads.traffic.cars.map((c) => ({ x: c.x, y: c.y, z: c.z, h: c.h })) : g.transitSys.cars.filter((c) => c.kind === what).map((c) => ({ x: c.mesh.position.x, y: c.mesh.position.y, z: c.mesh.position.z, h: c.mesh.rotation.y }));
  const c = list.sort((a, b) => d(a.x, a.z) - d(b.x, b.z))[0];
  if (!c || d(c.x, c.z) > 250) return false;
  const side = what === 'auto' ? 5 : 11, f = what === 'auto' ? 7 : 12;
  const cam = g.camera;
  cam.position.set(c.x + Math.sin(c.h) * f + Math.cos(c.h) * side, c.y + 2.2, c.z + Math.cos(c.h) * f - Math.sin(c.h) * side);
  cam.lookAt(c.x + Math.sin(c.h) * 3, c.y + 1, c.z + Math.cos(c.h) * 3);
  cam.updateMatrixWorld();
  g.renderer.render(g.scene, cam);
  const url = g.renderer.domElement.toDataURL('image/jpeg', 0.9);
  return url;
}, what);
const { writeFileSync } = await import('node:fs');
for (const what of ['auto', 'tram', 'bus']) {
  const url = await beside(what);
  if (url) writeFileSync(`${out}/${what}.jpg`, Buffer.from(url.split(',')[1], 'base64')); else console.log(`(${what}: v okolí žádný vůz)`);
}
await go(50.08725, 14.42075, 50.0876, 14.4226, 20.5, { wet: 0.9, pitch: 0 });
await shot('mokra-dlazba');
check('bez chyb v konzoli', !errs.length, errs.slice(0, 3).join(' | '));
await b.close();
console.log(fails.length ? `✘ ${fails.length} chyb` : '✔ hotovo');
process.exit(fails.length ? 1 : 0);
