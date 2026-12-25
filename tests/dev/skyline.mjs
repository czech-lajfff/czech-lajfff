// Věže na obzoru (zástupci věží na dálku, world/Landmarks.ts farProxy): katedrála sv. Víta nad Hradem z Novotného
// lávky a z nábřeží pod Letnou, než se načtou dlaždice Hradčan (streaming do 850 m). Kontroluje, že zástupci věží
// katedrály existují a jsou vidět (vykreslení se zástupci a bez nich se v okolí hlavní věže liší), a že je po
// příchodu na Hrad nahradí přesné modely (místa `placed`, zástupci skrytí). Bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/skyline.mjs [adresář pro snímky]
//          (PW_SWIFTSHADER=1 = softwarový WebGL)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/skyline';
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 1;
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
await waitGameProgress(page, { timeout: 60000 * T });
const ev = (fn, arg) => page.evaluate(fn, arg);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
await ev(() => { const g = window.game; g.hud.notify = () => {}; g.city.weather.force('clear', 48, true); g.time.seconds = 12.5 * 3600; });

const VITUS = ['vitusMain', 'vitusSouth', 'vitusNorth'];
/** pohled: hráč v (x, z), kamera k bodu (tx, tz) */
const look = (x, z, tx, tz, pitch, dist) => ev(([x, z, tx, tz, pitch, dist]) => {
  const g = window.game, yaw = Math.atan2(tx - x, tz - z);
  g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
  g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
}, [x, z, tx, tz, pitch, dist]);
const settle = async () => {
  await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 60000 * T });
  await page.waitForTimeout(2500 * T);
};
const state = () => ev((keys) => {
  const l = window.game.landmarks, vit = l.sites.filter((s) => s.name.startsWith('Katedrála svatého Víta'));
  return { proxies: keys.map((k) => { const e = l.farProxies.get(k); return e ? (e.hidden ? 'skrytý' : 'vidět') : 'chybí'; }), placed: vit.map((s) => s.placed) };
}, VITUS);
/**
 * Pixely výřezu kolem hlavní věže katedrály, které se změní skrytím zástupců (kreslí se dvakrát v tomtéž snímku,
 * jas a pohyb scény se mezi tím nemění)
 */
const proxyPixels = (keys = VITUS, target) => ev(([keys, target]) => {
  const g = window.game, l = window.game.landmarks, e = l.farProxies.get(keys[0]);
  const p = e.center.clone(); p.y += e.radius * 0.5;
  if (target) p.set(...target);
  const q = p.project(g.camera);
  const c = g.renderer.domElement, w = c.width, h = c.height;
  const cx = Math.round((q.x * 0.5 + 0.5) * w), cy = Math.round((q.y * 0.5 + 0.5) * h);
  const bw = Math.round(w * 0.04), bh = Math.round(h * 0.12);
  const x0 = Math.max(0, cx - bw), y0 = Math.max(0, cy - bh), pw = Math.min(w - x0, bw * 2), ph = Math.min(h - y0, bh * 2);
  const gl = g.renderer.getContext();
  const read = () => { g.renderer.render(g.scene, g.camera); const buf = new Uint8Array(pw * ph * 4); gl.readPixels(x0, y0, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, buf); return buf; };
  const on = read();
  for (const k of keys) l.batches.setVisible(l.farProxies.get(k), false);
  const off = read();
  for (const k of keys) l.batches.setVisible(l.farProxies.get(k), true);
  let n = 0;
  for (let i = 0; i < on.length; i += 4) if (Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2]) > 40) n++;
  return { n, inView: Math.abs(q.x) < 0.9 && Math.abs(q.y) < 0.9 && q.z < 1 };
}, [keys, target]);

check('oba paláce mají vzdáleného zástupce', await ev(() =>
  ['nationalMuseum', 'rudolfinum'].every(key => window.game.landmarks.farProxies.has(key))));
check('Klementinum: věž má vzdáleného zástupce', await ev(() => window.game.landmarks.farProxies.has('klementinum')));
const s0 = await state();
check('sv. Jiří před načtením Hradu má viditelnou siluetu', await ev(() => {
  const entry = window.game.landmarks.farProxies.get('stGeorge');
  return entry && !entry.hidden;
}));
check('sv. Ludmila: před načtením Vinohrad je vidět zástupce', await ev(() => {
  const entry = window.game.landmarks.farProxies.get('ludmila');
  return entry && !entry.hidden;
}));
check('zástupce kopule sv. Mikuláše po startu', await ev(() => {
  const entry = window.game.landmarks.farProxies.get('mikulas');
  return !!entry && !entry.hidden;
}));
check('zástupci věží katedrály po startu', s0.proxies.every((p) => p === 'vidět'), s0.proxies.join(', '));

// Novotného lávka a nábřeží pod Letnou: katedrála přes řeku 1 000–1 100 m, Hradčany ještě nenačtené
const target = await ev(() => { const e = window.game.landmarks.farProxies.get('vitusMain'); return [e.center.x, e.center.z]; });
for (const [n, x, z] of [['lavka', -640, 230], ['quay', -600, -200]]) {
  await look(x, z, target[0], target[1], -0.08, 4);
  await settle();
  await page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 85 });
  const s = await state();
  const px = await proxyPixels();
  check(`${n}: katedrála nad Hradem vidět (zástupci)`, s.proxies.every((p) => p === 'vidět') && px.inView && px.n > 150, `${px.n} px, zástupci ${s.proxies.join(', ')}`);
}

// Změřit před cestou na Hrad. Odtamtud se už načte i klášter a přesný model zůstane ve scéně.
// Pevné oko nad levým břehem: Strahov ještě není ve streamovaných dlaždicích.
// Měříme změnu pixelů v okolí zvonic, nejen existenci položky v registru.
const strahov = ['strahovMonastery'];
const skylineTarget = [-2270, 144, 110];
await ev((target) => {
  const g = window.game;
  g.rig.update = () => { g.camera.position.set(-1100, 193, 510); g.camera.lookAt(...target); };
  g.rig.update(); g.camera.updateMatrixWorld();
}, skylineTarget);
const strahovProxy = await ev(() => {
  const e = window.game.landmarks.farProxies.get('strahovMonastery');
  return e && !e.hidden;
});
const silhouette = strahovProxy && await proxyPixels(strahov, skylineTarget);
check('Strahov: věže a střechy na vzdáleném obzoru', silhouette && silhouette.inView && silhouette.n > 10, silhouette ? silhouette.n + ' px' : 'bez zástupce');
await ev(() => { delete window.game.rig.update; });

// z řeky u Mánesova mostu (500 m, dlaždice Hradčan načtené): přesné modely místo zástupců
await look(target[0] + 540, target[1], target[0], target[1], -0.1, 4);
await settle();
await page.waitForFunction(() => window.game.landmarks.sites.filter((s) => s.name.startsWith('Katedrála svatého Víta')).every((s) => s.placed !== null), null, { timeout: 60000 * T });
await page.waitForTimeout(1500 * T);
await page.screenshot({ path: `${out}/near.jpg`, type: 'jpeg', quality: 85 });
const s1 = await state();
check('sv. Jiří na Hradě: přesná bazilika místo zástupce', await ev(() => {
  const l = window.game.landmarks;
  return l.farProxies.get('stGeorge')?.hidden && Number.isFinite(l.towerOrigin('stGeorge'));
}));
check('u Malé Strany nahradil zástupce přesný chrám se zvonicí', await ev(() => {
  const l = window.game.landmarks;
  return ['mikulas', 'belfry'].every(key => l.farProxies.get(key)?.hidden && Number.isFinite(l.towerOrigin(key)));
}));
check('blízko Hradu přesné modely, zástupci skrytí', s1.placed.every((p) => p === true) && s1.proxies.every((p) => p === 'skrytý'), `placed ${s1.placed.join(', ')}, zástupci ${s1.proxies.join(', ')}`);
// Staroměstský kostel je v okolí startu: po oddálení už město používá LOD2 přesného modelu, ne zástupce.
await look(-1610, -315, -100, -45, 0.025, 4);
await settle();
check('od Hradu stojí staroměstský sv. Mikuláš v LOD2', await ev(() => {
  const l = window.game.landmarks;
  const t = l.sites.find((s) => s.name === 'Svatý Mikuláš na Starém Městě');
  const e = l.batches.withLod.find(({ matrix }) => matrix.elements[12] === t.x && matrix.elements[14] === t.z);
  return t.placed && e?.level === 2 && !e.hidden && l.farProxies.get('mikulasOldTown')?.hidden;
}));
await look(-604, 682, -555, 741, -0.2, 4);
await settle();
check('Národní divadlo: přesný model nahradil zástupce', await ev(() => {
  const l = window.game.landmarks;
  return l.sites.some(s => s.name === 'Národní divadlo' && s.placed) && l.farProxies.get('nationalTheatre')?.hidden;
}));
check('Klementinum: přesný model nahradil zástupce', await ev(() => {
  const l = window.game.landmarks;
  return l.sites.some(s => s.name === 'Astronomická věž' && s.placed) && l.farProxies.get('klementinum')?.hidden;
}));
await look(-2360, 132, -2270, 110, -0.12, 4);
await settle();
check('Strahov: po příchodu na nádvoří přesný model bez dvojí siluety', await ev(() => {
  const l = window.game.landmarks;
  return l.farProxies.get('strahovMonastery')?.hidden && Number.isFinite(l.towerOrigin('strahovMonastery'));
}));
await look(1050, 1355, 1111, 1344, -0.39, 3);
await settle();
check('sv. Ludmila: přesný model nahradil zástupce', await ev(() => {
  const l = window.game.landmarks;
  return l.sites.some(s => s.name === 'svatá Ludmila' && s.placed) && l.farProxies.get('ludmila')?.hidden;
}));
const calls = await ev(() => window.game.telemetry.snapshot().calls);
check('draw cally ≤ 150', calls <= 150, `${calls}`);
await look(579, 315, 627, 265, -0.37, 3);
await settle();
check('Jindřišská: přesná věž místo zástupce', await ev(() => {
  const l = window.game.landmarks;
  return l.farProxies.get('jindrisskaTower')?.hidden && Number.isFinite(l.towerOrigin('jindrisskaTower'));
}));
const towerCalls = await ev(() => window.game.telemetry.snapshot().calls);
check('Jindřišská: draw cally ≤ 150', towerCalls <= 150, `${towerCalls}`);

check('bez chyb v konzoli', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
if (fails.length) { console.log('SELHALO:', fails.join(', ')); process.exit(1); }
