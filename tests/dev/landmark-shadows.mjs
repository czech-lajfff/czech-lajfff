// Stín památek z hrubší úrovně proti stínu z plného modelu: stejný snímek dvakrát, rozdíl v bodech obrazu a počty stínového
// průchodu. Beze změny scény, takže rozdíl dělá jen stín. Bez GPU stačí PW_GL=mesa.
// GAME_URL=http://localhost:5174/ node tests/dev/landmark-shadows.mjs [složka] [--quality=medium] [--only=kinsky,hus]
import { mkdirSync, writeFileSync } from 'node:fs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'test-results/landmark-shadows';
const only = arg('only', '').split(',').filter(Boolean);
mkdirSync(out, { recursive: true });
/** [památka, odkud od jejího středu: východ, výška nad zemí, jih, měsíc, hodina] */
const views = [
  ['hus', 14, 4, 22, 12, 12], ['hus', -20, 3, 8, 6, 9], ['kinsky', -34, 5, 22, 6, 17], ['kinsky', -30, 5, 24, 12, 13],
  ['orloj', 4, 3, 20, 12, 12], ['orloj', -10, 4, 22, 6, 14], ['townHall', 36, 6, 4, 6, 10], ['townHall', 34, 6, -24, 6, 17], ['townHall', -2, 5, -48, 12, 12], ['marianColumn', 10, 3, 14, 6, 11], ['marianColumn', -12, 4, 10, 6, 16],
  ['mikulasOldTown', 18, 6, 40, 12, 14], ['tynNorth', -70, 8, 20, 6, 18], ['stoneBell', -30, 5, 24, 6, 16],
  ['vitusMain', 30, 10, 60, 12, 12], ['vitusMain', -10, 6, 48, 6, 14], ['betlemskaKaple', 0, 6, 30, 6, 11], ['nationalTheatre', 40, 8, 50, 6, 10],
  ['oldTownBridge', 30, 6, 24, 6, 9], ['staronovaSynagogue', 14, 4, 22, 6, 13], ['loreta', -45, 8, 30, 6, 16],
].filter(([key]) => !only.length || only.includes(key));

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
for (const [k, v] of [['quality', arg('quality', 'medium')], ['title', '0'], ['mode', 'real-life']]) url.searchParams.set(k, v);
const browser = await launchBrowser({ longRun: true }), page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await fixClock(page, [2026, 12, 10]);
await page.goto(url.href);
await checkRenderer(page);
await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
const result = [];
for (const [i, [key, dx, up, dz, month, hour]] of views.entries()) {
  const found = await page.evaluate(async ({ key, dx, up, dz, month, hour }) => {
    const g = window.game, { TOWERS } = await import('/src/world/landmarkRules.ts'), site = TOWERS.find((t) => t.key === key);
    if (!site) return false;
    const [x, z] = site.c;
    g.time.setDate(2026, month, month === 12 ? 10 : 15); g.time.seconds = hour * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.player.fallEmergencyProtected = true;
    g.player.spawn(x + dx, z + dz, 0); g.player.avatar.root.visible = false;
    g.rig.update = () => {
      const y = g.collision.groundAt(x + dx, z + dz).y;
      g.camera.position.set(x + dx, y + up, z + dz); g.camera.lookAt(x, y + Math.max(4, Math.hypot(dx, dz) * 0.2), z);
    };
    return true;
  }, { key, dx, up, dz, month, hour });
  if (!found) { errors.push(`chybí památka ${key}`); continue; }
  await waitForBudgetTiles(page);
  await waitForSim(page, 1.2, Math.max(30_000, (1.2) * 6000));
  const r = await page.evaluate(async (key) => {
    const g = window.game, { renderer: r, landmarks: { batches } } = g, gl = r.getContext(), { width: w, height: h } = r.domElement;
    const shot = (full) => {
      batches.fullDetail = full;
      r.shadowMap.needsUpdate = true;
      r.render(g.scene, g.camera);
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return { px, tris: g.shadowRender.triangles };
    };
    const old = batches.fullDetail, a = shot(true), b = shot(false), c = shot(true);
    batches.fullDetail = old;
    let some = 0, seen = 0, noise = 0, max = 0;
    const picture = (px, scale) => {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const im = new ImageData(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const s = ((h - 1 - y) * w + x) * 4, d = (y * w + x) * 4;
        for (let q = 0; q < 3; q++) im.data[d + q] = scale ? Math.min(255, Math.abs(px[s + q] - a.px[s + q]) * scale) : px[s + q];
        im.data[d + 3] = 255;
      }
      cv.getContext('2d').putImageData(im, 0, 0);
      return cv.toDataURL('image/jpeg', 0.92).split(',')[1];
    };
    for (let q = 0; q < a.px.length; q += 4) {
      const d = Math.max(Math.abs(a.px[q] - b.px[q]), Math.abs(a.px[q + 1] - b.px[q + 1]), Math.abs(a.px[q + 2] - b.px[q + 2]));
      if (d > 4) some++; if (d > 24) seen++; if (d > max) max = d;
      if (Math.abs(a.px[q] - c.px[q]) > 4) noise++;
    }
    const e = g.landmarks.towerEntry?.(key);
    return { full: a.tris, coarse: b.tris, some: +(some / w / h * 100).toFixed(2), seen: +(seen / w / h * 100).toFixed(2), max, noise, level: e?.level, sun: g.sky.lightDir.toArray().map((v) => +v.toFixed(2)),
      images: { pred: picture(a.px, 0), po: picture(b.px, 0), rozdil: picture(b.px, 4) } };
  }, key);
  const name = `${String(i + 1).padStart(2, '0')}-${key}-${month}-${hour}`;
  for (const [k, data] of Object.entries(r.images)) writeFileSync(`${out}/${name}-${k}.jpg`, Buffer.from(data, 'base64'));
  delete r.images;
  result.push({ name, ...r });
  console.log(`${name}: stín ${r.full} → ${r.coarse} tr., změněno ${r.some} % bodů, zřetelně ${r.seen} %, nejvíc o ${r.max}/255, šum ${r.noise}`);
}
writeFileSync(`${out}/vysledky.json`, JSON.stringify(result, null, 1));
console.log(errors.length ? '✗ ' + errors.slice(0, 5).join(' | ') : '✓ bez chyb v konzoli');
await browser.close();
if (errors.length) process.exit(1);
