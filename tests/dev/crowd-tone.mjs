// Jas téhož člověka v Ultra ve třech podobách: podrobná postava, jednoduchá živá a bližší model ze statického davu (attractions/crowd.ts).
// Šest lidí s různými vlasy stojí vedle sebe na Staroměstském náměstí; hlava i kabát se smí mezi podobami lišit nejvýš o 15 %.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/crowd-tone.mjs [výstup]
import { mkdirSync } from 'node:fs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/crowd-tone', LIMIT = 0.15;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = []; let failed = false;
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const check = (label, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${label}${info ? ` – ${info}` : ''}`); failed ||= !ok; };
const t0 = Date.now(), step = (m) => console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s ${m}`);
const url = gameUrl(); url.searchParams.set('lang', 'cs'); url.searchParams.set('quality', 'ultra');
console.log(`prohlížeč: ${describe(browser)}`);
await page.goto(url.href); await checkRenderer(page); await startGame(page);
await page.waitForFunction(() => window.game?.started, null, { timeout: 180_000 * T });
step('spuštěno');
await page.addStyleTag({ content: '#hud, #hud *, #dialog, #minimap { visibility: hidden !important }' });

await page.evaluate(async () => {
  const g = window.game;
  const { generatePerson } = await import('/src/people/generator.ts'), { Crowd } = await import('/src/attractions/crowd.ts'), { PART } = await import('/src/people/rig.ts'), { BODIES } = await import('/src/people/archetypes.ts');
  g.time.setDate(2026, 12, 15); g.time.paused = true; g.city.weather.force('clear', 999, true);
  const light = (c) => 0.3 * (c >> 16 & 255) + 0.59 * (c >> 8 & 255) + 0.11 * (c & 255);
  // dlouhé vlasy by zezadu kryly kabát
  const tied = (l) => BODIES[l.body].hair !== 'long';
  // světlé, šedé i tmavé vlasy, světlý i tmavý kabát, bez čepice
  const looks = [], want = [(h, t) => h > 150 && t > 130, (h, t) => h > 150 && t < 90, (h) => h > 110 && h <= 150, (h, t) => h < 60 && t > 130, (h, t) => h < 60 && t < 90, (h) => h > 60 && h < 110];
  for (const ok of want) for (let s = 1; s < 4000; s++) { const l = generatePerson(s * 31, { temp: 4 }, 'adult'), p = l.palette; if (l.wear?.head || l.wear?.bag || l.wear?.scarf || p[PART.HAIR] === p[PART.SKIN] || !tied(l) || looks.some((q) => q.palette[PART.TOP] === p[PART.TOP])) continue; if (ok(light(p[PART.HAIR]), light(p[PART.TOP]))) { looks.push(l); break; } }
  const st = window.tone = { looks, heights: looks.map((l) => BODIES[l.body].height * l.scale), ids: [], crowds: [], scene: g.scene, clear() { for (const id of this.ids) g.people.remove(id); for (const c of this.crowds) { c.removeFromParent(); c.dispose(); } this.ids = []; this.crowds = []; } };
  const all = [...looks, ...looks];
  st.spots = (x, z, a) => all.map((l, i) => { const k = (i - (all.length - 1) / 2) * 0.8, sx = x + Math.cos(a) * k, sz = z - Math.sin(a) * k; return [sx, (g.world.collision ?? g.collision).groundAt(sx, sz, 400).y, sz, i < looks.length ? a : a + Math.PI]; });
  st.show = (mode, x, z, a) => {
    st.clear();
    const s = st.at = st.spots(x, z, a);
    if (mode === 'dav') st.crowds = all.map((l, i) => { const c = new Crowd([s[i]], () => 0.5, { person: () => l }); g.scene.add(c); return c; });
    else st.ids = all.map((l, i) => g.people.add(l, ...s[i], 0));
    const crowd = g.people.crowd; if (crowd) { st.limit ??= crowd.limit; crowd.limit = mode === 'podrobna' ? st.limit : { max: 0, enter: 0, leave: 0 }; }
  };
  g.rig.update = () => { const c = window.shotCam; if (c) { g.camera.position.set(...c[0]); g.camera.lookAt(...c[1]); g.camera.updateMatrixWorld(true); } };
});
step('lidé vybraní');
const frames = (n) => page.evaluate(async (n) => { const r = window.game.renderer.info.render, f = r.frame; for (let i = 0; i < 400 && r.frame < f + n; i++) await new Promise(requestAnimationFrame); }, n);

/** průměrný jas hlavy a kabátu každého z řady */
async function measure(png, boxes) {
  return page.evaluate(async ([data, boxes]) => {
    const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    return boxes.map((b) => b.map(([l, t, w, h]) => { const d = x.getImageData(l, t, Math.max(1, w), Math.max(1, h)).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return s / (d.length / 4); }));
  }, [png.toString('base64'), boxes]);
}

// řada dvanácti: prvních šest čelem, tíž lidé zády
for (const [time, hour] of [['noc', 23], ['den', 12]]) {
  const got = {}; let base;
  for (const mode of ['podrobna', 'ziva', 'dav']) {
    await page.evaluate(([hour, mode]) => {
      const g = window.game, t = g.landmarks.market.tree, dx = -11, dz = 9, x = t.x + dx, z = t.z + dz, a = Math.atan2(dx, dz);
      g.time.seconds = hour * 3600; if (!window.shotCam) { g.player.spawn(x + Math.sin(a) * 6, z + Math.cos(a) * 6); g.player.avatar.root.visible = false; }
      const tone = window.tone; tone.show(mode, x, z, a);
      const y = tone.at[0][1]; window.shotCam = [[x + Math.sin(a) * 7, y + 1.6, z + Math.cos(a) * 7], [x, y + 1.05, z]];
    }, [hour, mode]);
    await frames(2);
    await page.evaluate(async (mode) => {
      const g = window.game; for (const c of window.tone.crowds) for (let i = 0; i < 60; i++) c.update(g.camera, 0.25);
      if (mode === 'podrobna') await g.people.settle(g.camera, 60_000);
    }, mode);
    if (mode === 'podrobna') await page.waitForFunction(() => window.tone.ids.every((id) => window.game.people.crowd?.covers(id)), null, { timeout: 60_000 * T });
    // pára od úst by hlavy a záda zesvětlila v každém snímku jinak
    await page.evaluate(() => window.game.scene.traverse((o) => { if (o.geometry?.getAttribute('iFrom')) o.material.visible = false; }));
    await page.waitForTimeout(900); await frames(4); step(`${time} ${mode}`);
    const boxes = await page.evaluate(() => { const g = window.game, V = g.camera.position.constructor, r = new V().setFromMatrixColumn(g.camera.matrixWorld, 0), n = window.tone.looks.length;
      return window.tone.at.map(([x, y, z], i) => { const H = window.tone.heights[i % n], box = (lo, hi, w) => { const p = (yy, s) => { const v = new V(x, y + yy, z).addScaledVector(r, s).project(g.camera); return [(v.x + 1) * 640, (1 - v.y) * 360]; }; const a = p(hi, -w), b = p(lo, w); return [Math.round(a[0]), Math.round(a[1]), Math.round(b[0] - a[0]), Math.round(b[1] - a[1])]; };
        return [box(H * (i < n ? 0.895 : 0.915), H * (i < n ? 0.985 : 0.965), 0.06), box(H * 0.64, H * (i < n ? 0.75 : 0.7), 0.09)]; }); });
    const png = await page.screenshot({ path: `${out}/${time}-${mode}.png`, timeout: 120_000 });
    // automatická expozice mezi snímky doznívá: jas se vztahuje k dlažbě před řadou v témže snímku
    const m = await measure(png, [...boxes, [[300, 480, 700, 140]]]), ground = m.pop()[0]; base ??= ground;
    got[mode] = m.map((q) => q.map((v) => v * base / ground));
  }
  // zezadu jen vlasy (krátký střih a holý krk pod nimi mají obě podoby jinak vysoko) a záda nad pasem; téměř černé plochy se měří v absolutních hodnotách: rozdíl do deseti stupňů z 255 není vidět
  const near = (v, w) => Math.abs(v - w) <= Math.max(LIMIT * w, 10);
  for (const mode of ['ziva', 'dav']) for (const [part, k] of [['hlava', 0], ['kabát', 1]]) {
    const v = got[mode].map((q) => q[k]), w = got.podrobna.map((q) => q[k]);
    check(`${time}: ${mode} ${part}`, v.every((q, i) => near(q, w[i])), `${v.map((q, i) => (q / Math.max(1, w[i])).toFixed(2)).join(' ')} (podrobná ${w.map(Math.round).join(' ')})`);
  }
}
const samplers = await page.evaluate(() => {
  const g = window.game, gl = g.renderer.getContext(), p = g.renderer.info.programs.filter((q) => q.name === 'crowd-ultra').map((q) => { let n = 0; for (let i = 0; i < gl.getProgramParameter(q.program, gl.ACTIVE_UNIFORMS); i++) { const u = gl.getActiveUniform(q.program, i); if ([gl.SAMPLER_2D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_CUBE, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_2D_ARRAY].includes(u.type)) n += u.size; } return n; });
  return { samplers: p, limit: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) };
});
check('dav: nejvýš 16 map v obou shaderech dohromady', samplers.samplers.length > 0 && samplers.samplers.every((n) => n <= 16), JSON.stringify(samplers));
check('bez chyb v konzoli', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
if (failed) process.exit(1);
