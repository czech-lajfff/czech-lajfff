// Východ a západ Slunce o slunovratech a rovnodennostech (#206): kotouč je na správném azimutu, horní okraj protne
// obzor ve stejnou minutu, jakou ukazuje telefon, a obloha od západu do noci tmavne beze skoku. Měří samotnou oblohu
// (bez terénu), snímky dělá i s městem z výšky 260 m nad Petřínem.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/sun-horizon.mjs [test-results/sun-horizon]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/sun-horizon';
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
let failed = 0;
const check = (ok, msg) => { console.log(ok ? '✓' : '✗', msg); if (!ok) failed++; };
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
const [x, z] = toLocal(50.0835, 14.395);
await page.evaluate(({ x, z }) => {
  const g = window.game;
  g.time.paused = true;
  g.time.seconds = 12 * 3600;
  g.city.weather.force('clear', 999, true);
  g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
}, { x, z });
await page.waitForFunction(() => window.game.world.lodPending === 0, null, { timeout: 120_000 }).catch(() => {});
await page.waitForTimeout(soft ? 10_000 : 3000);

const setTime = async (date, h) => {
  await page.evaluate(({ date, h }) => { const g = window.game; g.time.setDate(...date); g.time.seconds = h * 3600; g.city.weather.snowCover = 0; g.city.weather.wet = 0; }, { date, h });
  await page.waitForTimeout(soft ? 2500 : 500);
};
/** pohled k azimutu (stupně od severu) s obzorem uprostřed; skyOnly = jen kopule bez mraků */
const look = (az, fov, skyOnly, shot) => page.evaluate(({ az, fov, skyOnly, shot, x, z }) => {
  const g = window.game, k = g.camera, gl = g.renderer.getContext(), P = k.position.clone(), q = k.quaternion.clone(), f = k.fov;
  const a = (az * Math.PI) / 180, u = g.sky.skyUniforms, cover = u.uCover.value, hidden = [];
  k.position.set(x, skyOnly ? 300 : g.terrain.heightAt(x, z) + 260, z);
  k.lookAt(x + Math.sin(a), k.position.y, z - Math.cos(a));
  k.fov = fov; k.updateProjectionMatrix(); k.updateMatrixWorld();
  g.sky.dome.position.copy(k.position);
  if (skyOnly) { u.uCover.value = 2; for (const c of g.scene.children) if (c !== g.sky.dome && c.visible && !c.isLight) { c.visible = false; hidden.push(c); } }
  g.renderer.render(g.scene, k);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, half = h >> 1, b = new Uint8Array(w * half * 4);
  gl.readPixels(0, h - half, w, half, gl.RGBA, gl.UNSIGNED_BYTE, b);
  // kotouč nad obzorem a jas pásu těsně nad ním
  let disc = 0, sx = 0, sum = 0, n = 0;
  for (let y = 0; y < half; y++) {
    // kotouč: o hodně světlejší než okraj téhož řádku
    const ref = Math.max(b[y * w * 4 + 1], b[(y * w + w - 1) * 4 + 1]);
    for (let i = 0; i < w; i++) {
      const o = (y * w + i) * 4;
      if (b[o] > 245 && b[o + 1] > ref + 30) { disc++; sx += i; }
      if (y < half / 4) { sum += (b[o] + b[o + 1] + b[o + 2]) / 3; n++; }
    }
  }
  const sun = g.sky.sunDir, data = shot ? g.renderer.domElement.toDataURL('image/jpeg', 0.9) : null;
  for (const c of hidden) c.visible = true;
  u.uCover.value = cover; k.position.copy(P); k.quaternion.copy(q); k.fov = f; k.updateProjectionMatrix();
  const hfov = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * (w / h)), off = disc ? Math.atan(((sx / disc / w) * 2 - 1) * Math.tan(hfov / 2)) : NaN;
  return { disc, az: az + (off * 180) / Math.PI, low: sum / n, elev: (Math.asin(sun.y) * 180) / Math.PI, sunAz: ((Math.atan2(sun.x, -sun.z) * 180) / Math.PI + 360) % 360, data };
}, { az, fov, skyOnly, shot, x, z });
const save = (name, data) => writeFileSync(`${out}/${name}.jpg`, Buffer.from(data.split(',')[1], 'base64'));
const hm = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

// azimut východu (západ je zrcadlově podle severu)
for (const [name, date, az] of [['jaro', [2026, 3, 20], 89], ['leto', [2026, 6, 21], 50], ['podzim', [2026, 9, 23], 89], ['zima', [2026, 12, 21], 127]]) {
  await setTime(date, 12);
  const t = await page.evaluate(() => window.game.city.sunRiseSet);
  for (const [what, h, dir, want] of [['vychod', t.rise, 1, az], ['zapad', t.set, -1, 360 - az]]) {
    const at = async (min) => { await setTime(date, h + (dir * min) / 60); return look(want, 12, true, false); };
    const before = await at(-3), after = await at(3), up = await at(12);
    check(before.disc === 0 && after.disc > 0, `${name}, ${what} ${hm(h)}: kotouč nad obzorem 3 min na noční straně ${before.disc} px, na denní ${after.disc} px`);
    check(Math.abs(after.az - want) < 2 && Math.abs(up.az - up.sunAz) < 0.3, `${name}, ${what}: azimut kotouče ${after.az.toFixed(1)}° (má být ${want}°)`);
    save(`${name}-${what}`, (await look(want, 60, false, true)).data);
  }
}
// obloha po západu a v červnové noci
for (const [name, date] of [['cerven', [2026, 6, 21]], ['prosinec', [2026, 12, 21]]]) {
  await setTime(date, 12);
  const { set } = await page.evaluate(() => window.game.city.sunRiseSet);
  let prev = null, worst = 0;
  const row = [];
  for (let min = -10; min <= 150 && set + min / 60 < 23.95; min += 4) {
    await setTime(date, set + min / 60);
    const az = await page.evaluate(() => { const s = window.game.sky.sunDir; return (Math.atan2(s.x, -s.z) * 180) / Math.PI; });
    const r = await look(az, 60, true, false);
    if (prev !== null) worst = Math.max(worst, Math.abs(r.low - prev));
    prev = r.low;
    row.push(`${r.elev.toFixed(0)}°:${r.low.toFixed(0)}`);
  }
  console.log(`  ${name}, jas nad obzorem:`, row.join(' '));
  check(worst < 14, `${name}: obloha tmavne plynule (nejvíc ${worst.toFixed(1)} z 255 za 4 min)`);
}
await setTime([2026, 6, 21], 1.08);
const north = await look(0, 60, true, false), south = await look(180, 60, true, false);
save('cerven-pulnoc-sever', (await look(0, 60, false, true)).data);
check(north.low > south.low + 3, `červnová půlnoc: severní obzor světlejší než jižní (${north.low.toFixed(0)} a ${south.low.toFixed(0)})`);
await setTime([2026, 12, 21], 0.1);
const wn = await look(0, 60, true, false), ws = await look(180, 60, true, false);
check(Math.abs(wn.low - ws.low) < 3, `prosincová půlnoc: obzor všude stejný (${wn.low.toFixed(0)} a ${ws.low.toFixed(0)})`);
check(errors.length === 0, `bez chyb v konzoli ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
process.exit(failed ? 1 : 0);
