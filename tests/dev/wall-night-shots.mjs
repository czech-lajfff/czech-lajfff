// Světlé zdi v noci: stejná kamera, hodina a počasí před změnou a po ní, z auta (světlomety jen v Ultra) i pěšky.
// Varianty vypínají jednotlivá světla (světlomety, lampy, výlohy, zvýraznění kuželů v Ultra), aby šlo doložit,
// které z nich zeď přepaluje. U každého snímku vypíše střední jas a podíl skoro bílých pixelů v oblasti zdi.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/wall-night-shots.mjs [výstup] [filtr míst]
//   [--variants-car] [--views=soubor.json] [--quality=ultra|medium] [--variants=vse,bez-svetlometu,bez-lamp,bez-vyloh,bez-kuzelu] [--date=2026-10-10] [--hour=20.5]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkQuality } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, soft } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const pos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const out = pos[0] ?? 'test-results/wall-night', only = pos[1]?.split(',');
const quality = arg('quality', 'ultra'), date = arg('date', '2026-10-10'), hour = +arg('hour', 20.5);
const variants = arg('variants', 'vse').split(',');
const T = soft ? 4 : 1;

/** název, odkud (lat, lon), kam (lat, lon), auto (kamera řidiče, auto na nejbližší vozovce) nebo výška očí, oblast zdi [x0, y0, x1, y1] v podílech obrazu */
const views = (arg('views') ? JSON.parse(readFileSync(arg('views'), 'utf8')) : [
  // U Radnice podél podloubí k náměstí Franze Kafky a do Maiselovy.
  ['maiselova-auto', 50.08730, 14.419148, 50.08786, 14.419148, 'car', [0.72, 0.0, 1.0, 0.75]],
  ['maiselova-pesky', 50.08730, 14.419148, 50.08786, 14.419148, 1.7, [0.72, 0.0, 1.0, 0.75]],
  ['karlova-pesky', 50.08608, 14.41766, 50.08598, 14.41598, 1.7, [0.6, 0.0, 1.0, 0.75]],
  ['staromestske-pesky', 50.08725, 14.42075, 50.0876, 14.4226, 1.7, [0.3, 0.2, 0.9, 0.7]],
]);

const off = {
  vse: {}, 'bez-svetlometu': { head: 0 }, 'bez-lamp': { lamp: 0 }, 'bez-vyloh': { shop: 0 }, 'bez-kuzelu': { cone: 0 },
  'jen-svetlomety': { lamp: 0, shop: 0 },
};

mkdirSync(out, { recursive: true });
const b = await launchBrowser({ longRun: true });
const small = { width: 320, height: 180 };
const page = await b.newPage({ viewport: small, locale: 'cs-CZ' });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.addInitScript((start) => {
  const Real = Date, o = start - Real.now();
  window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + o); } static now() { return Real.now() + o; } };
}, Date.parse(`${date}T12:00:00`));
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page, { buttonTimeout: 60000 * T });
await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
await checkQuality(page, quality);
// přepínání světel těsně před kreslením: uniformy jinak každý snímek nastaví lampy a světlomety
await page.evaluate(async () => {
  const g = window.game, { lampUniforms } = await import('/src/world/lampLight.ts'), { headUniforms } = await import('/src/vehicles/headlights.ts');
  g.hud.notify = () => {}; g.time.paused = true;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  window.__lightOff = {};
  const render = g.renderer.render.bind(g.renderer);
  g.renderer.render = (s, c) => {
    const o = window.__lightOff, K = lampUniforms.uLampK.value, P = headUniforms.uHeadPos.value;
    const keep = [K.x, K.y, K.z, P.w];
    if (o.lamp === 0) K.x = 0; if (o.shop === 0) K.y = 0; if (o.cone === 0) K.z = 0; if (o.head === 0) P.w = 0;
    render(s, c);
    [K.x, K.y, K.z, P.w] = keep;
  };
});

const stats = async (png, [x0, y0, x1, y1]) => {
  return page.evaluate(async ([src, box]) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const X0 = Math.floor(box[0] * c.width), Y0 = Math.floor(box[1] * c.height), w = Math.floor((box[2] - box[0]) * c.width), h = Math.floor((box[3] - box[1]) * c.height);
    const d = x.getImageData(X0, Y0, w, h).data;
    let sum = 0, white = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += l; if (l >= 235) white++; n++; }
    return { mean: sum / n, white: white / n };
  }, [`data:image/png;base64,${png.toString('base64')}`, [x0, y0, x1, y1]]);
};

const results = [];
const sceneReady = () => {
  const g = window.game, p = g.player.pos;
  return g.world.measurementStatus(p.x, p.z, g.world.loadRadius).ready && !g.terrain.uploading && !document.body.innerText.includes('Okolí se načítá');
};
async function measure([name, lat, lon, tLat, tLon, eye, box]) {
  await page.setViewportSize(small);
  const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(tLat, tLon);
  await page.evaluate(([ymd, hour, x, z, tx, tz, eye]) => {
    const g = window.game, w = g.city.weather, vm = g.vehicles;
    // auto z předchozího záběru zmizí, jinak by stálo v místě kamery pěšky
    if (vm.current) { const v = vm.current; vm.tryExit(); if (!vm.current) vm.removeVehicle(v); }
    g.time.setDate(...ymd); g.time.seconds = hour * 3600;
    w.force('clear', 999, true); w.snowCover = 0; w.wet = 0;
    g.player.fallEmergencyProtected = true;
    let yaw = Math.atan2(tx - x, tz - z);
    if (eye === 'car') {
      // auto na nejbližší vozovce, směrem k cíli
      const gr = g.roads.graph, pt = { x: 0, z: 0, h: 0 }, best = { d: 1e9, x, z };
      for (const e of gr.edgesNear(x, z, 40, (e) => gr.d.edges.flags[e] & 1)) {
        for (let s = 0; s <= gr.d.edges.len[e]; s += 1) { gr.pointAt(e, s, pt); const d = Math.hypot(pt.x - x, pt.z - z); if (d < best.d) Object.assign(best, { d, x: pt.x, z: pt.z }); }
      }
      x = best.x; z = best.z; yaw = Math.atan2(tx - x, tz - z);
      g.player.spawn(x, z, yaw);
      const V = vm.vehicles[0].constructor, v = new V('car', x, z, yaw, '#356f95', true, 'estate');
      vm.addVehicle(v); v.paid = true; vm.enter(v); v.speed = 0;
      vm.drive = () => {};
      // oko nad přední hranou střechy: dole je vidět kapota a kužel světlometů na vozovce
      const f = [Math.sin(yaw), Math.cos(yaw)];
      g.rig.update = () => {
        const p = v.pos, y = p.y + 1.65;
        g.camera.position.set(p.x + f[0] * 1.65, y, p.z + f[1] * 1.65);
        g.camera.lookAt(p.x + f[0] * 11.65, y + 0.3, p.z + f[1] * 11.65);
      };
    } else {
      g.player.spawn(x, z, yaw);
      g.rig.update = () => {
        const y = g.terrain.heightAt(x, z) + eye;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, y - Math.tan(-0.04) * 10, z + Math.cos(yaw) * 10);
      };
      g.player.avatar.root.visible = false;
    }
    window.__view = { x, z, yaw };
  }, [date.split('-').map(Number), hour, x, z, tx, tz, eye]);
  await page.waitForFunction(sceneReady, null, { timeout: 120000 * T });
  await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000) * T);
  await page.waitForFunction(() => {
    const l = window.game.city.lamps, before = l.pending;
    l.pump(5000);
    return !l.pending || (l.pending === before && !l.queue.size);
  }, null, { timeout: 1_200_000 });
  await page.waitForFunction(sceneReady, null, { timeout: 300000 });
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000) * T);
  for (const v of process.argv.includes('--variants-car') && eye !== 'car' ? ['vse'] : variants) {
    await page.setViewportSize(small);
    await page.evaluate((o) => { window.__lightOff = o; }, off[v]);
    await waitForSim(page, 0.2, 30_000);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const png = await page.screenshot({ path: `${out}/${name}-${v}.png`, type: 'png', timeout: 900000 });
    if (!await page.evaluate(sceneReady)) throw new Error(`${name} ${v}: neúplná scéna při měření`);
    const s = await stats(png, box);
    const info = await page.evaluate(() => ({ pending: window.game.city.lamps.pending, view: window.__view, eye: window.game.view.pipeline?.readEye?.() }));
    results.push({ name, variant: v, ...s, ...info });
    console.log(`${name} ${v}: jas zdi ${s.mean.toFixed(1)}, skoro bílé ${(s.white * 100).toFixed(1)} %, lampy čekají ${info.pending}${info.eye ? `, zisk oka ${info.eye.gain.toFixed(2)}` : ''}, chyb ${errs.length}`);
  }
  await page.evaluate(() => { window.__lightOff = {}; });
}
for (const view of views) {
  if (only && !only.some((o) => view[0].startsWith(o))) continue;
  try { await measure(view); } catch (e) { errs.push(`${view[0]}: ${e}`); break; }
}
writeFileSync(`${out}/vysledky-${quality}.json`, JSON.stringify({ quality, date, hour, valid: !errs.length, results: errs.length ? [] : results, errors: errs }, null, 2) + '\n');
console.log(errs.length ? '✗ chyby:\n  ' + errs.slice(0, 5).join('\n  ') : '✓ bez chyb v konzoli');
await b.close();
if (errs.length) process.exit(1);
