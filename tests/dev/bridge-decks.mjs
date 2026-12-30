// Silniční mosty přes Vltavu: příčný řez deskou (díry a schody mezi souběžnými cestami z OSM) a snímky z mostovky
// a z výšky. Použití: GAME_URL=… node tests/dev/bridge-decks.mjs [výstupní složka] [filtr] [--bez-ipr]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const out = process.argv[2] ?? 'test-results/bridge-decks', only = process.argv[3];
mkdirSync(out, { recursive: true });
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errs = [];
const missingTile = process.argv.includes('--bez-ipr');
let intercepted = false;
if (missingTile) await page.route('**/ipr-3d/t_2_-3.bin', route => {
  intercepted = true;
  return route.fulfill({ status: 404 });
});
page.on('console', m => { if (m.type() === 'error' && !(intercepted && /404/.test(m.text()))) errs.push(m.text()); });
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300000 });
await startGame(page);
await page.evaluate(() => { const g = window.game; g.time.setDate(2026, 6, 15); g.time.paused = true; g.time.seconds = 12.5 * 3600; g.hud.notify = () => { }; g.city.weather.force('clear', 48, true); g.city.weather.snowCover = 0; });
const BRIDGES = ['Mánesův most', 'most Legií', 'Jiráskův most', 'Palackého most', 'Čechův most', 'Štefánikův most', 'Hlávkův most', 'Libeňský most', 'Karlův most'];
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ /g, '-');
for (const name of BRIDGES) {
  if (only && !slug(name).startsWith(only)) continue;
  const target = ['Hlávkův most', 'Libeňský most'].includes(name);
  if (process.env.BRIDGE_PAIR && !target) continue;
  if (target) {
    // Pevné řezy nezávislé na členění OSM. Ve větvi musí být po celé šířce pochozí
    // deska bez schodů, a to i pro groundAt s výškovou nápovědou jedoucího vozidla.
    const sections = name === 'Hlávkův most'
      ? [[1134, -725, 1121.8, -836, 14], [1124, -901, 1131, -1109, 13.8]]
      : [[2588.5, -1758, 2916, -1765.6, 9.5]];
    const stats = await page.evaluate(async sections => {
      const { Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
      const col = window.game.collision;
      let holes = 0, step = 0, railErrors = 0, surfaceError = 0;
      for (const [ax, az, bx, bz, hw] of sections) {
        const l = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / l, uz = (bz - az) / l;
        for (let s = 4; s < l - 4; s += 3) {
          const x = ax + ux * s, z = az + uz * s, h = col.bridges.deckAt(x, z);
          for (let o = -hw; o <= hw; o += 0.5) {
            const g = col.groundAt(x + uz * o, z - ux * o, h ?? 0);
            if (!g.bridge || h === null) holes++; else step = Math.max(step, Math.abs(g.y - h));
          }
        }
        // Paprsek v úrovni pasu narazí z obou stran jen na vnější parapet.
        const br = col.bridges;
        for (const f of [0.35, 0.6, 0.8]) {
          const x = ax + ux * l * f, z = az + uz * l * f, y = br.deckAt(x, z) ?? 0;
          br.updateVisibility(new Vector3(x, y, z));
          for (const side of [-1, 1]) {
            const ray = new Raycaster(new Vector3(x, y + 0.65, z), new Vector3(side * uz, 0, -side * ux), 0, hw + 3);
            const hits = ray.intersectObject(br.group, true);
            // U libeňského schodiště vystupuje podesta až 2 m za líc mostu.
            // Její vlastní vnější zeď za parapetem není překážka uvnitř desky.
            const landing = sections.length === 1 && f === 0.8;
            if (!hits.length || hits[0].distance < hw || hits[0].distance > hw + (landing ? 3 : 1.8)) railErrors++;
          }
          for (const o of [-hw + 1, -4, 0, 4, hw - 1]) {
            const ox = x + o * uz, oz = z - o * ux, h = br.deckAt(ox, oz) ?? 0;
            const ray = new Raycaster(new Vector3(ox, h + 2, oz), new Vector3(0, -1, 0), 0, 4);
            const hit = ray.intersectObject(br.group, true)[0];
            surfaceError = Math.max(surfaceError, hit ? Math.abs(hit.point.y - h) : 99);
          }
        }
      }
      return { holes, step, railErrors, surfaceError };
    }, sections);
    console.log(name, 'příčné řezy:', stats);
    if (!process.env.BRIDGE_REFERENCE && (stats.holes || stats.step > 0.08 || stats.railErrors || stats.surfaceError > 0.12)) errs.push(name + ': nespojitá mostovka');
    // Pevné oko nad řekou, stejný pohled i na původní verzi, kde středem Libeňského mostu prosvítá voda.
    const views = name === 'Hlávkův most'
      ? [[1049, 2, -1001, 1128, 4, -1040], [1120, 9, -1086, 1121, 7, -970]]
      : [[2710, 1, -1845, 2750, 2, -1761], [2620, 6, -1761, 2700, 4, -1761]];
    for (const [i, v] of views.entries()) {
      await page.evaluate(([x, y, z, tx, ty, tz]) => {
        const g = window.game;
        g.player.spawn(x, z, 0);
        g.rig.update = () => { g.camera.position.set(x, y, z); g.camera.lookAt(tx, ty, tz); };
        g.player.avatar.root.visible = false;
        document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
      }, v);
      await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading; }, null, { timeout: 120000 });
      await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000) * T);
      await page.screenshot({ path: out + '/' + slug(name) + (i ? '-deska' : '-pole') + '.jpg', type: 'jpeg', quality: 88 });
    }
    await page.evaluate(() => { delete window.game.rig.update; window.game.player.avatar.root.visible = true; });
    continue;
  }
  const r = await page.evaluate((name) => {
    const g = window.game, br = g.collision.bridges, T = g.terrain;
    const parts = br.named.filter((q) => q.name === name);
    if (!parts.length) return null;
    // nejdelší úsek nad vodou, v jeho polovině příčný řez ± 25 m
    let best = null;
    for (const q of parts) for (let i = 0; i + 3 < q.pts.length; i += 2) {
      const [ax, az, bx, bz] = [q.pts[i], q.pts[i + 1], q.pts[i + 2], q.pts[i + 3]], l = Math.hypot(bx - ax, bz - az);
      if (T.isWater((ax + bx) / 2, (az + bz) / 2) && (!best || l > best.l)) best = { l, x: (ax + bx) / 2, z: (az + bz) / 2, ux: (bx - ax) / l, uz: (bz - az) / l };
    }
    if (!best) return null;
    const cut = [];
    for (let o = -25; o <= 25; o += 0.5) { const h = br.deckAt(best.x - best.uz * o, best.z + best.ux * o); cut.push(h === null ? null : +h.toFixed(2)); }
    return { parts: parts.length, ...best, cut };
  }, name);
  if (!r) { console.log(name, 'bez úseku nad vodou'); continue; }
  const runs = [];
  r.cut.forEach(h => { const l = runs[runs.length - 1]; if (l && l.h === h) l.n++; else runs.push({ h, n: 1 }); });
  console.log(`${name}: ${r.parts} cest · řez ${runs.map((q) => `${q.n / 2} m ${q.h ?? '–'}`).join(' | ')}`);
  const look = async (o, yawOff, pitch, dist, file) => {
    await page.evaluate(([x, z, ux, uz, o, yawOff, pitch, dist]) => {
      const g = window.game; g.player.spawn(x - uz * o, z + ux * o, 0);
      g.rig.yaw = Math.atan2(ux, uz) + yawOff; g.rig.pitch = pitch; g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
    }, [r.x, r.z, r.ux, r.uz, o, yawOff, pitch, dist]);
    await page.waitForTimeout(soft ? 12000 : 3500);
    await page.evaluate(() => { document.getElementById('hud-notify').innerHTML = ''; });
    await page.screenshot({ path: `${out}/${slug(name)}-${file}.jpg`, type: 'jpeg', quality: 82 });
  };
  await look(0, 0.25, 0.12, 7, 'deska');
  await look(0, 0.5, 0.75, 45, 'vyska');
}
if (missingTile && !intercepted) errs.push('Požadavek na chybějící dlaždici IPR3 nedorazil');
console.log(errs.length ? 'CHYBY: ' + errs.slice(0, 5).join(' | ') : 'bez chyb');
await b.close();
if (errs.length) process.exit(1);
