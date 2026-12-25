// Světlo během dne (#206): řada snímků ze stejného místa po půl hodině, přehled na jednom obrázku a měření:
// směr a síla hlavního světla, jas a barva dlažby na slunci a ve stínu. Jasno, pevné datum, simulace stojí.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/light-shots.mjs --out=test-results/light
//          [--date=2026-06-15] [--place=manesova,wenceslas,river,old-town,car] [--from=4.5] [--to=22.5] [--step=0.5] [--weather=clear]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality', 'medium'));
const out = arg('out', 'test-results/light'), date = arg('date', '2026-06-15').split('-').map(Number);
const from = +arg('from', 4.5), to = +arg('to', 22.5), step = +arg('step', 0.5);
mkdirSync(out, { recursive: true });
// [lat, lon, yaw, pitch, vzdálenost kamery]
const PLACES = {
  manesova: [50.07715, 14.43905, -1.15, 0.12],
  wenceslas: [50.08105, 14.42795, Math.PI * 0.8, 0.15],
  river: [50.0842, 14.4133, 2.4, 0.1],
  'old-town': [50.08745, 14.42095, Math.PI / 2, 0.15],
  car: [50.08105, 14.42795, Math.PI * 0.8, 0.3],
};
const places = arg('place', 'wenceslas').split(',');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
await page.evaluate(({ date, weather }) => {
  const g = window.game;
  g.time.setDate(...date);
  g.time.paused = true;
  g.city.weather.force(weather, 999, true);
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
}, { date, weather: arg('weather', 'clear') });

const sheet = [];
for (const place of places) {
  const [lat, lon, yaw, pitch] = PLACES[place];
  const [x, z] = toLocal(lat, lon);
  await page.evaluate(({ x, z, yaw, pitch, car }) => {
    const g = window.game;
    g.time.seconds = 12 * 3600;
    g.player.spawn(x, z, yaw);
    g.rig.target.copy(g.player.pos); g.rig.yaw = yaw; g.rig.pitch = pitch; g.rig.snap();
    if (car) {
      const v = g.vehicles.vehicles.find((v) => v.kind === 'car');
      const s = Math.sin(yaw), c = Math.cos(yaw);
      if (v) { v.pos.set(x + s * 5 + c * 3, g.collision.groundAt(x, z, 1e3).y, z + c * 5 - s * 3); v.heading = yaw + 1; }
    }
  }, { x, z, yaw, pitch, car: place === 'car' });
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 600) && g.world.lodPending === 0; }, null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(3000);
  for (let h = from; h <= to + 1e-6; h += step) {
    await page.evaluate((h) => { const g = window.game, w = g.city.weather; g.time.seconds = h * 3600; w.snowCover = 0; w.wet = 0; }, h);
    await page.waitForTimeout(700);
    const label = `${String(Math.floor(h)).padStart(2, '0')}${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
    const file = `${out}/${place}-${label}.png`;
    const png = await page.screenshot({ path: file });
    // dlažba kolem hráče: stejné body s přímým světlem a bez něj (poměr jasu slunce : stín na obrazovce)
    const m = await page.evaluate(() => {
      const g = window.game, s = g.sky.sun, d = s.position.clone().sub(s.target.position).normalize(), gl = g.renderer.getContext();
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, pts = [];
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2, px = g.player.pos.x + Math.sin(a) * 3, pz = g.player.pos.z + Math.cos(a) * 3;
        const v = g.player.pos.clone().set(px, g.collision.groundAt(px, pz, g.player.pos.y + 1).y + 0.02, pz).project(g.camera);
        if (Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95) pts.push([Math.round((v.x * 0.5 + 0.5) * w) - 4, Math.round((v.y * 0.5 + 0.5) * h) - 4]);
      }
      const read = () => {
        g.renderer.render(g.scene, g.camera);
        return pts.map(([x, y]) => { const b = new Uint8Array(9 * 9 * 4), c = [0, 0, 0]; gl.readPixels(x, y, 9, 9, gl.RGBA, gl.UNSIGNED_BYTE, b); for (let i = 0; i < b.length; i += 4) for (let k = 0; k < 3; k++) c[k] += b[i + k] / 81; return c; });
      };
      const int = s.intensity, full = read();
      s.intensity = 0;
      const shade = read();
      s.intensity = int;
      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
      let best = 0;
      const ratio = full.map((c, i) => lum(c) / lum(shade[i]));
      ratio.forEach((r, i) => { if (r > ratio[best]) best = i; });
      return { dir: d.toArray(), int, col: s.color.getHexString(), hemi: g.sky.hemi.intensity, night: g.sky.night, ratio: ratio[best], lit: full[best].map(Math.round), shade: shade[best].map(Math.round) };
    });
    sheet.push({ place, label, png: png.toString('base64') });
    const el = (Math.asin(m.dir[1]) * 180) / Math.PI, az = ((Math.atan2(m.dir[0], -m.dir[2]) * 180) / Math.PI + 360) % 360;
    console.log(`${place} ${label} světlo výška ${el.toFixed(1)}° azimut ${az.toFixed(0)}° síla ${m.int.toFixed(2)} #${m.col} okolí ${m.hemi.toFixed(2)} noc ${m.night.toFixed(2)}`
      + ` | dlažba na slunci ${m.lit} ve stínu ${m.shade} poměr ${m.ratio.toFixed(2)}`);
  }
}
// přehled: všechny snímky v mřížce
const view = await browser.newPage({ viewport: { width: 1640, height: 900 } });
await view.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(5,1fr);align-content:start;gap:4px;font:13px sans-serif;color:#fff}div{position:relative}img{width:100%;display:block}b{position:absolute;left:6px;top:4px;text-shadow:0 0 4px #000}</style>`
  + sheet.map((s) => `<div><img src="data:image/png;base64,${s.png}"><b>${s.place} ${s.label.slice(0, 2)}:${s.label.slice(2)}</b></div>`).join(''));
await view.screenshot({ path: `${out}/prehled.jpg`, type: 'jpeg', quality: 85, fullPage: true });
if (errors.length) console.log('chyby:\n  ' + errors.join('\n  '));
await browser.close();
process.exit(errors.length ? 1 : 0);
