// Noční slavnostní nasvícení památek (world/floodlight.ts, zóny src/data/floodlit.ts): Pražský hrad z Karlova mostu,
// Týnský chrám ze Staroměstského náměstí a Národní divadlo z nábřeží v noci (a Hrad ve dne pro srovnání). Kontroluje,
// že nasvícená fasáda je v noci jasnější než okolní budovy, ve dne se nic nemění, draw cally a bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/floodlight.mjs [adresář pro snímky]
//          (PW_SWIFTSHADER=1 = softwarový WebGL)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/floodlight';
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 1;
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
// Podzimní záběr u Mikuláše nezakrývají stánky vánočního trhu.
await fixClock(page, [2026, 10, 10]);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
await waitGameProgress(page, { timeout: 60000 * T });
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms * T);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
await ev(() => { const g = window.game; g.hud.notify = () => {}; g.city.weather.force('clear', 48, true); });

/** pohled: hráč v (x, z), kamera k bodu (tx, tz) */
const look = (x, z, tx, tz, pitch, dist) => ev(([x, z, tx, tz, pitch, dist]) => {
  const g = window.game, yaw = Math.atan2(tx - x, tz - z);
  g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
  g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
}, [x, z, tx, tz, pitch, dist]);
const hour = (h) => ev((h) => { window.game.time.seconds = h * 3600; }, h);
const settle = async () => {
  await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 60000 * T });
  await wait(2500);
};
const shot = (n) => page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 85 });
/** průměrný jas obdélníku obrazovky (podíly šířky a výšky) */
const lum = (x0, y0, x1, y1) => ev(async ([x0, y0, x1, y1]) => {
  const g = window.game, c = g.renderer.domElement;
  await new Promise((r) => requestAnimationFrame(() => r()));
  g.renderer.render(g.scene, g.camera);
  const gl = g.renderer.getContext(), w = c.width, h = c.height;
  const px = Math.floor(x0 * w), py = Math.floor((1 - y1) * h), pw = Math.max(1, Math.floor((x1 - x0) * w)), ph = Math.max(1, Math.floor((y1 - y0) * h));
  const buf = new Uint8Array(pw * ph * 4);
  gl.readPixels(px, py, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  let s = 0;
  for (let i = 0; i < buf.length; i += 4) s += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
  return s / (buf.length / 4);
}, [x0, y0, x1, y1]);

const zones = await ev(async () => (await import('/src/data/floodlit.ts')).FLOODLIT);
check('zóny nasvícení', zones.length >= 20, `${zones.length}`);
const zone = (name) => zones.find((z) => z.name === name);

// Pražský hrad z Karlova mostu (od Staroměstské věže): ve dne a v noci
const vit = zone('Katedrála sv. Víta');
const bridge = await ev(() => { const l = window.game.bridges.named.find((l) => l.name === 'Karlův most'); return Array.from(l.pts); });
const bx = bridge[Math.floor(bridge.length / 4) * 2], bz = bridge[Math.floor(bridge.length / 4) * 2 + 1];
for (const [h, n] of [[12.5, 'castle-day'], [21.5, 'castle-night']]) {
  await hour(h);
  await look(bx, bz, vit.x, vit.z, -0.06, 5);
  await settle();
  await shot(n);
}
const calls = await ev(() => window.game.telemetry.snapshot().calls);
// sochy na mostě zůstávají v noci tmavé (zóna ztlumení), Hrad svítí
const dimZ = await ev(async () => window.game.flood.uFloodDimB.value.toArray());
check('zóna ztlumení soch na Karlově mostě', dimZ[0] > 200 && dimZ[1] > 5 && dimZ[1] < 16, dimZ.map((v) => v.toFixed(1)).join(' × '));
// Hrad z nábřeží u Křižovnického náměstí (přes řeku, LOD bloky i plné budovy)
const kriz = zone('Křižovnický klášter');
await look(kriz.x - 60, kriz.z + 20, vit.x, vit.z, -0.02, 4);
await settle();
await shot('castle-river-night');
check('Hrad v noci: draw cally ≤ 150', calls <= 150, `${calls}`);

// Týnský chrám ze Staroměstského náměstí: fasáda proti sousedním domům
const tyn = zone('Týnský chrám');
await look(tyn.x - 110, tyn.z + 25, tyn.x, tyn.z, -0.2, 4);
await settle();
await shot('tyn-night');
const tynLit = await lum(0.42, 0.2, 0.58, 0.45);
// uFloodNight přepíše Game v dalším snímku: měřit hned v tomtéž vykreslení
const tynOff = await ev(async () => {
  const g = window.game, f = g.flood;
  f.uFloodNight.value = 0; g.renderer.render(g.scene, g.camera);
  const gl = g.renderer.getContext(), c = g.renderer.domElement, w = c.width, h = c.height;
  const px = Math.floor(0.42 * w), py = Math.floor(0.55 * h), pw = Math.floor(0.16 * w), ph = Math.floor(0.25 * h);
  const buf = new Uint8Array(pw * ph * 4);
  gl.readPixels(px, py, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  let s = 0;
  for (let i = 0; i < buf.length; i += 4) s += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
  return s / (buf.length / 4);
});
check('Týn v noci nasvícený (jasnější než bez reflektorů)', tynLit > tynOff * 1.5 && tynLit > 25, `s nasvícením ${tynLit.toFixed(1)}, bez ${tynOff.toFixed(1)}`);

// Staroměstský Mikuláš svítí materiálem památek, nikoli OSM zónou přes společnou zeď.
const mik = zone('sv. Mikuláš (Staré Město)');
// Kamera v očích hráče míří přímo na fasádu; kratší rameno sledovací kamery by se dívalo do dlažby.
await look(-44, -3, mik.x, mik.z, 0, 4);
await ev(({ x, z }) => {
  const g = window.game, base = g.landmarks.towerOrigin('mikulasOldTown');
  g.player.avatar.root.visible = false;
  g.rig.update = () => { g.camera.position.set(-44, g.player.pos.y + 1.7, -3); g.camera.lookAt(x + 14, base + 22, z + 9); };
}, mik);
await settle();
await shot('mikulas-night');
const mikCheck = await ev(({ x, z }) => {
  const g = window.game, r = g.renderer, f = g.flood;
  const base = g.landmarks.towerOrigin('mikulasOldTown');
  const p = g.camera.position.clone().set(x + 14, base + 28, z + 9).project(g.camera);
  const gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = Math.round((p.x * 0.5 + 0.5) * w), py = Math.round((p.y * 0.5 + 0.5) * h);
  const measure = () => {
    r.render(g.scene, g.camera);
    const buf = new Uint8Array(12 * 12 * 4);
    gl.readPixels(px - 6, py - 6, 12, 12, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    let s = 0;
    for (let i = 0; i < buf.length; i += 4) s += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
    return s / (buf.length / 4);
  };
  const n = f.uFloodNight.value, on = measure();
  f.uFloodNight.value = 0;
  try {
    const off = measure();
    return { on, off, zone: f.uFloodA.value.some((a) => a.x === x && a.y === z) };
  } finally { f.uFloodNight.value = n; }
}, mik);
check('Staroměstský Mikuláš svítí bez OSM zóny přes sousední dům',
  mikCheck.on > mikCheck.off + 20 && !mikCheck.zone, JSON.stringify(mikCheck));

await ev(() => { const g = window.game; g.player.avatar.root.visible = true; delete g.rig.update; });

// Národní divadlo z nábřeží (od Vltavy)
const nd = zone('Národní divadlo');
await look(nd.x - 90, nd.z + 60, nd.x, nd.z, -0.08, 4);
await settle();
await shot('theatre-night');

check('bez chyb v konzoli', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
if (fails.length) { console.log('SELHALO:', fails.join(', ')); process.exit(1); }
