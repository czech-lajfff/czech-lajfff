// Léto u Vltavy ze stejných kamer v červenci, květnu a říjnu: náplavka a Žluté lázně, plavky jen v létě a jen u vody.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/river-bathers.mjs [--shots=složka] [--only=cervenec,…] [--place=naplavka,lazne] [--quality=ultra]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { checkQuality } from '../lib/quality.mjs';
import { startGame } from '../lib/start-game.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = arg('shots') ?? 'test-results/river-bathers', only = arg('only')?.split(','), places = arg('place')?.split(',') ?? ['naplavka', 'lazne'], quality = arg('quality') ?? 'ultra';
mkdirSync(out, { recursive: true });
const SEASONS = { cervenec: [2026, 7, 15], kveten: [2026, 5, 13], rijen: [2026, 10, 14] };
/** hráč stojí stranou a dívá se na něj jen kamera */
const PLACES = { naplavka: [-470, 2115], lazne: [-556, 4262] };
const SMALL = { width: 480, height: 270 }, FULL = { width: 1440, height: 810 };
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: SMALL });
const errors = [];
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.text().startsWith('kamera')) console.log(m.text()); if (m.type() === 'error' || /Ultra se nenačet/.test(m.text())) errors.push(m.text().slice(0, 600)); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'high');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await checkQuality(page, 'high');
for (const place of places) for (const [name, date] of Object.entries(SEASONS)) {
  if (only && !only.includes(name)) continue;
  const [X, Z] = PLACES[place];
  await page.setViewportSize(SMALL);
  await page.evaluate(async ({ date, X, Z }) => {
    const g = window.game;
    g.renderer.setAnimationLoop((t) => g.frame(t));
    g.view.render = () => {}; // při čekání se nekreslí
    g.setSettings({ ...g.settings, quality: 'high', ultraEffects: false }); await g.view.ready;
    g.time.setDate(...date); g.time.seconds = 15 * 3600; g.city.weather.force('clear', 48, true);
    g.city.weather.snowCover = g.city.weather.wet = 0; // sníh z data načtení po skoku nezůstává
    for (const s of g.city.weather.segs) s.dt = date[1] === 7 ? 4 : 0; // horký červencový den, jinde průměr měsíce
    g.player.spawn(X + 1500, Z - 900, 0); g.rig.snap(); await g.waitSim(1);
    g.player.spawn(X, Z, 0); g.rig.snap();
  }, { date, X, Z });
  await page.waitForFunction(({ X, Z }) => !window.game.world.missingAround(X, Z).missing && !window.game.world.lodPending, { X, Z }, { timeout: 180_000 * T });
  const r = await page.evaluate(async (place) => {
    const g = window.game; await g.waitSim(6);
    g.renderer.setAnimationLoop(null); delete g.view.render;
    let eye, at;
    if (place === 'naplavka') {
      // u hrany nábřeží podél řeky: vlevo dlažba s ručníky, vpravo voda s plavci
      const seats = [];
      g.embankments.life.forEachSeat(-470, 2115, 100, (s) => seats.push({ ...s.seat, y: s.y }));
      // volná voda před hranou, nejblíž plavcům
      const swim = [...g.bathers.swimming()].filter((w) => w.z > 1880), free = seats.filter((s) => !g.embankments.life.boatNear(s.x + Math.cos(s.heading) * 10, s.z - Math.sin(s.heading) * 10, 24) && [3, 7, 12].every((d) => [-8, 0, 10, 18].every((u) => {
        const x = s.x + Math.cos(s.heading) * u + Math.sin(s.heading) * d, z = s.z - Math.sin(s.heading) * u + Math.cos(s.heading) * d;
        return g.terrain.isWater(x, z) && !g.collision.inside(x, z, s.y + 0.5);
      })));
      const near = (s) => swim.filter((w) => Math.hypot(w.x - s.x - Math.cos(s.heading) * 8, w.z - s.z + Math.sin(s.heading) * 8) < 11).length;
      const s = window.quayCam ??= free.sort((a, b) => near(b) - near(a))[0];
      console.log('kamera u', s.x.toFixed(), s.z.toFixed(), 'volných míst', free.length, 'plavců', swim.length);
      const fx = Math.sin(s.heading), fz = Math.cos(s.heading), ax = fz, az = -fx, p = (u, v, y) => [s.x + ax * u + fx * v, s.y + y, s.z + az * u + fz * v];
      eye = p(3, -4.4, 2); at = p(14, 1.4, -0.3);
    } else {
      const y = g.terrain.heightAt(-566, 4283);
      eye = [-560, y + 3, 4272]; at = [-585, y - 1.4, 4299];
    }
    g.camera.position.set(...eye); g.camera.lookAt(...at); g.camera.updateMatrixWorld(true);
    g.player.avatar.root.visible = false;
    const S = g.people.slots, count = { lide: 0, vPlavkach: 0, lezi: 0, plave: 0 };
    for (let i = 0; i < S.n; i++) {
      const id = S.ids[i], w = g.people.wear.get(id);
      if (Math.hypot(S.x[id] - eye[0], S.z[id] - eye[2]) > 60) continue;
      count.lide++; if (w?.swim) count.vPlavkach++; if (S.state[id] === 30) count.lezi++; if (S.state[id] === 31) count.plave++;
    }
    return { ...count, temp: +g.city.weather.temp.toFixed(1), share: +g.bathers.share.toFixed(2), rucniky: g.bathers.shown.size };
  }, place);
  await page.setViewportSize(FULL);
  const shot = await page.evaluate(async (q) => {
    const g = window.game;
    dispatchEvent(new Event('resize')); g.camera.aspect = innerWidth / innerHeight; g.camera.fov = 45; g.camera.updateProjectionMatrix();
    g.setSettings({ ...g.settings, quality: q, ultraEffects: q === 'ultra' }); await g.view.ready;
    for (let i = 0, calm = 0; i < 900 && calm < 12; i++) {
      const c = g.people.crowd, before = c?.size ?? 0;
      g.people.update(1e-4, g.camera);
      for (const p of c?.people.values() ?? []) if (p.figure) p.fade = 1;
      calm = q !== 'ultra' || c && c.building === 0 && c.size === before ? calm + 1 : 0;
      await new Promise((r) => setTimeout(r, 30));
    }
    // dotaz na viditelnost řeky odpoví až o snímek později, zrcadlo a vlny by jinak chyběly
    for (let i = 0; i < 5; i++) { g.view.render(g.scene, g.camera); await new Promise((r) => setTimeout(r, 50)); }
    g.view.render(g.scene, g.camera);
    return { png: g.renderer.domElement.toDataURL('image/png'), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, detailed: g.people.crowd?.size ?? 0 };
  }, quality);
  await checkQuality(page, quality);
  writeFileSync(`${out}/${place}-${name}-${quality}.png`, Buffer.from(shot.png.split(',')[1], 'base64'));
  console.log(place, name, JSON.stringify({ ...r, calls: shot.calls, tris: shot.tris, detailed: shot.detailed }));
  if (name === 'cervenec') check(r.plave > 0 && r.lezi + r.vPlavkach > 0, `${place} v červenci: někdo plave a někdo se sluní`);
  else check(r.plave === 0 && r.vPlavkach === 0, `${place} ${name}: nikdo v plavkách`);
}
check(!errors.length, `bez chyb v konzoli ${errors.join(' | ')}`);
await browser.close();
process.exit(failed ? 1 : 0);
