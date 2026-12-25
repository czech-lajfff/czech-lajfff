// Hráč s podrobnou postavou Ultra přímo ve hře: snímky zblízka, zezadu, v chůzi, v noci u lampy a v nabídce
// vzhledu; mimo úroveň Ultra se žádná data z people-ultra nestáhnou a draw cally i trojúhelníky postavy se nezmění.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/people-ultra-game.mjs [--shots=test-results/people-ultra-game]
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv.find((a) => a.startsWith('--shots='))?.slice(8) ?? 'test-results/people-ultra-game';
mkdirSync(out, { recursive: true });
const [x, z] = toLocal(50.08745, 14.42095);
const browser = await launchBrowser();
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
for (const kind of ['dnes', 'ultra']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [], fetched = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /Postava Ultra/.test(m.text())) errors.push(m.text().slice(0, 600)); });
  page.on('request', (r) => { if (/people-ultra\/|people\/ultra\/(?!ultraFlag|ultraGearLook)/.test(r.url())) fetched.push(r.url()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', kind === 'ultra' ? 'ultra' : 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 * T });
  if (kind === 'ultra') await page.waitForFunction(() => window.game.player.avatar.ultra, null, { timeout: 120_000 });
  const view = async (name, { hour = 12, yaw = 0, dist = 3.2, h = 1.2, pitch = 0.1, keys = [], frames = 6 }) => {
    await page.evaluate(({ x, z, hour, yaw, dist, h, pitch }) => {
      const g = window.game;
      g.time.setDate(2026, 6, 10); g.time.seconds = hour * 3600; g.city.weather.force('clear', 48, true);
      g.player.spawn(x, z, 0); g.rig.follow = false; g.rig.yaw = g.player.heading + yaw; g.rig.pitch = pitch;
      g.rig.setMode(dist, h, false); g.rig.target.copy(g.player.pos); g.rig.snap();
      for (const id of ['hud', 'minimap', 'hud-prompt', 'hud-notify']) document.getElementById(id)?.style.setProperty('visibility', 'hidden');
    }, { x, z, hour, yaw, dist, h, pitch });
    await page.waitForFunction(({ x, z }) => !window.game.world.missingAround(x, z).missing && !window.game.world.lodPending, { x, z }, { timeout: 120_000 * T });
    for (const k of keys) await page.keyboard.down(k);
    await page.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (++k >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), frames);
    await page.screenshot({ path: `${out}/${name}-${kind}.png` });
    for (const k of keys) await page.keyboard.up(k);
  };
  await view('hra-zblizka', { yaw: Math.PI, dist: 1.7, h: 1.5, pitch: 0.05 });
  await view('hra-postava', { yaw: Math.PI - 0.5 });
  await view('hra-zezadu', { yaw: 0.3 });
  await view('hra-chuze', { yaw: Math.PI / 2, keys: ['KeyW'], frames: 14 });
  await view('hra-noc', { yaw: Math.PI - 0.5, hour: 23 });
  const s = await page.evaluate(() => {
    const a = window.game.player.avatar; let meshes = 0, tris = 0;
    a.root.traverse((o) => { if (o.isMesh && (o.layers.mask & 1)) { meshes++; tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; } });
    return { meshes, tris, height: a.height, simple: !!(a.mesh.layers.mask & 1), ultra: !!a.root.getObjectByName('avatar-ultra') };
  });
  check(s.simple === (kind === 'dnes') && s.ultra === (kind === 'ultra'), `kreslí se ${kind === 'dnes' ? 'jen jednoduchá' : 'jen podrobná'} postava`);
  console.log(kind, JSON.stringify(s), 'soubory', fetched.length);
  check(kind === 'dnes' ? fetched.length === 0 : fetched.length > 0, kind === 'dnes' ? 'bez Ultra se nestáhla data ani kód postav (jen přepínač a popis výstroje)' : 'Ultra stáhla data postav');
  // výstroj: jednoduchý kus se kreslí jen bez Ultra, podrobný jen v Ultra; po svlečení nezůstane nic
  for (const [name, gear] of [['provoz', 'service'], ['box', 'guard'], ['hrdina', 'work']]) {
    const set = (on) => page.evaluate(({ name, on }) => {
      const a = window.game.player.avatar;
      if (name === 'provoz') a.setTrafficUniform(on);
      if (name === 'box') { a.setBoxingGloves(on ? '#a83d36' : null); a.setBoxingHeadguard(on ? '#a83d36' : null); }
      if (name === 'hrdina') a.setHeroCostume(on);
    }, { name, on });
    const worn = () => page.evaluate(() => {
      const a = window.game.player.avatar, n = { simple: 0, ultra: 0 };
      a.root.traverse((o) => { if (o.isMesh && (o.layers.mask & 1)) { if (/^(police-cap|traffic-baton|boxing-glove)$/.test(o.name) || o === a.headguard || a.heroCostume?.headwear.includes(o)) n.simple++; if (o.name.startsWith('ultra-gear')) n.ultra++; } });
      return n;
    });
    const settled = (head) => (kind === 'dnes' ? null : page.waitForFunction((h) => window.game.player.avatar.ultra?.gear.head === h, head, { timeout: 60_000 * T }));
    await set(true); await settled(gear);
    const on = await worn();
    check(kind === 'dnes' ? on.simple > 0 && on.ultra === 0 : on.simple === 0 && on.ultra > 0, `výstroj ${name}: ${JSON.stringify(on)}`);
    await set(false); await settled(undefined);
    const off = await worn();
    check(off.simple === 0 && off.ultra === 0, `výstroj ${name} po svlečení: ${JSON.stringify(off)}`);
  }
  await page.evaluate(() => window.game.lookMenu.show());
  await page.waitForTimeout(3500 * T);
  await page.screenshot({ path: `${out}/nabidka-vzhledu-${kind}.png` });
  check(errors.length === 0, `bez chyb (${errors.join(' | ')})`);
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
