// Plynulé objevení a zmizení jedné postavy (`PeopleRenderer.appear`, `vanish`) a vzdálený dav (`setDistant`): plnost, počet draw
// callů, uvolnění až po doběhnutí a obraz v půlce. Použití: GAME_URL=http://localhost:5174/ node tests/dev/people-appear.mjs [--quality=ultra] [--shots=složka]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/people-appear', quality = arg('quality') ?? 'medium';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)); });
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'low'); url.searchParams.set('mode', 'god');
await page.goto(url.href);
await page.waitForFunction(() => !!window.game, null, { timeout: 180_000 * T });
await page.waitForFunction(() => window.game.started || document.querySelector('#start-btn:not(.hidden)'), null, { timeout: 180_000 * T });
if (!await page.evaluate(() => window.game.started)) await startGame(page);
const r = await page.evaluate(async (q) => {
  const g = window.game, draw = g.view.render.bind(g.view);
  g.renderer.setAnimationLoop(null);
  g.view.render = () => {};
  g.setSettings({ ...g.settings, quality: q, shadows: true, ultraEffects: q === 'ultra' }); await g.view.ready;
  g.time.setDate(2026, 5, 20); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 24, true);
  // snímky hry s pevným krokem; čeká se, až je postava v Ultra podrobná
  let now = performance.now();
  const step = async (n) => { for (let i = 0; i < n; i++) { g.frame(now += 1000 / 60); await new Promise((f) => setTimeout(f, 0)); } };
  await step(20);
  const p = g.people, S = p.slots, cam = g.camera, f = cam.getWorldDirection(cam.position.clone()); f.y = 0; f.normalize();
  const ids = [-1.2, 1.2].map((side) => { const palette = [0x2f4a73, 0x2f4a73, 0x33333a, 0x33333a, 0x7a4a2a, 0xd9a988, 0x3a2a1a, 0xffffff, 0x222222, 0x222222, 0x2f4a73, 0x33333a]; const x = cam.position.x + f.x * 6 - f.z * side, z = cam.position.z + f.z * 6 + f.x * side; return p.add({ arch: 0, palette, scale: 1 }, x, g.collision.groundAt(x, z, cam.position.y).y, z, Math.atan2(-f.x, -f.z)); });
  const [id, other] = ids, shot = () => { g.renderer.shadowMap.needsUpdate = true; draw(g.scene, cam); return { png: g.renderer.domElement.toDataURL('image/jpeg', 0.9), calls: g.renderer.info.render.calls, shadow: g.shadowRender.calls }; };
  const settle = async () => { for (let i = 0; i < 400 && q === 'ultra' && !(p.crowd?.covers(id) && p.crowd?.covers(other)); i++) await step(1); await step(20); };
  await settle();
  const whole = shot(); let ended = 0;
  p.vanish(id, () => { ended++; });
  while (S.show[id] > 0.55) await step(1);
  const half = { ...shot(), show: S.show[id], active: S.active[id], ended };
  // týž okamžik bez prolnutí: rozdíl draw callů nesmí být
  S.show[id] = 1; p.update(0, cam); const solid = shot(); S.show[id] = half.show; p.update(0, cam); delete solid.png;
  await step(60);
  const after = { ...shot(), active: S.active[id], ended };
  p.setDistant(other, true); await step(30);
  const far = { lod: S.lod[S.slot[other]], caster: S.caster[S.slot[other]], ultra: !!p.crowd?.covers(other) };
  p.setDistant(other, false); p.appear(other); while (S.show[other] < 0.45) await step(1);
  const back = S.show[other]; await step(60);
  return { whole, solid, half, after, far, back, full: S.show[other] };
}, quality);
for (const k of ['whole', 'half', 'after']) { writeFileSync(`${out}/${quality}-${k}.jpg`, Buffer.from(r[k].png.split(',')[1], 'base64')); delete r[k].png; }
console.log(JSON.stringify(r));
check(r.half.show > 0.3 && r.half.show < 0.7 && r.half.active === 1 && r.half.ended === 0, `v půlce mizení zbývá ${r.half.show.toFixed(2)} postavy a místo je stále její`);
check(r.half.calls <= r.solid.calls && r.half.shadow > 0, `mizení nepřidá draw call (bez něj ${r.solid.calls}, stíny ${r.solid.shadow}; s ním ${r.half.calls}, stíny ${r.half.shadow})`);
check(r.after.active === 0 && r.after.ended === 1, 'po doběhnutí se místo uvolní a volající se to dozví jednou');
check(r.far.lod === 2 && r.far.caster === 0 && !r.far.ultra, `vzdálená postava má nejhrubší model bez stínu (${JSON.stringify(r.far)})`);
check(r.back > 0.3 && r.back < 0.7 && r.full === 1, 'objevení doběhne do celé postavy');
check(errors.length === 0, `bez chyb (${errors.join(' | ')})`);
await browser.close();
process.exit(failed ? 1 : 0);
