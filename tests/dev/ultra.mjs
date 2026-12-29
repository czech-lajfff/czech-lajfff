// Úroveň Ultra (docs/ULTRA.md): modul s efekty se stáhne až v Ultra, obraz se změní, renderer.info má stejný význam
// a po návratu na vysokou úroveň je zastavený snímek bod po bodu stejný jako předtím. Totéž platí pro podrobného hráče:
// jeho kód a data se stáhnou až v Ultra a po návratu se kreslí zase jednoduchá postava.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra.mjs   (bez GPU PW_GL=mesa pod xvfb-run)
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
const errors = [], modules = [], people = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
page.on('request', (r) => { if (/UltraPipeline|UnrealBloom/.test(r.url())) modules.push(r.url()); if (/people-ultra\/|UltraFigure/.test(r.url())) people.push(r.url()); });
// mimo advent: vánoční trh má v Ultra vlastní geometrii a lidi, scéna by se nelišila jen způsobem kreslení
await fixClock(page, [2026, 11, 10]);
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'high');
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page, { buttonTimeout: 60_000 * T });
await page.evaluate(() => { window.game.city.weather.force('clear', 999, true); });
await waitForSim(page, 1, 60_000 * T);
await page.evaluate(() => { window.game.renderer.setAnimationLoop(null); });
// každý snímek bez smyčky: scéna stojí, mění se jen způsob kreslení
const frame = () => page.evaluate(() => {
  const g = window.game, gl = g.renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
  g.view.render(g.scene, g.camera);
  const info = { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles, shadow: { ...g.shadowRender } };
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const last = window.__px;
  let changed = 0, sum = 0;
  if (last?.length === px.length) for (let i = 0; i < px.length; i++) { const d = Math.abs(px[i] - last[i]); if (d) changed++; sum += d; }
  window.__px = px;
  return { ...info, w, h, changed: changed / px.length, mean: sum / px.length, error: gl.getError(), ultra: g.view.ultra, passes: g.view.info?.passes ?? 0, targets: g.view.info?.targets ?? [] };
});
// úroveň 'ultra' tu dostane dohled a stíny vysoké, aby se snímky lišily jen způsobem kreslení
const quality = (patch) => page.evaluate(async (patch) => {
  const g = window.game;
  g.setSettings({ ...g.settings, ...patch });
  await g.view.ready;
}, patch);

// počty scény se porovnávají bez hráče, jeho podrobná podoba má v Ultra víc draw callů
const player = (visible) => page.evaluate((v) => { window.game.player.avatar.root.visible = v; }, visible);
const figure = () => page.evaluate(() => { const a = window.game.player.avatar; return { detailed: !!a.ultra, simple: a.mesh.layers.isEnabled(0), parts: a.root.getObjectByName('avatar-ultra')?.children.length ?? 0 }; });

// nastavení znovu použít a jeden snímek zahodit: stromy a kužel pohledu se srovnají stejně jako po přepnutí
await quality({ quality: 'high' });
await player(false);
await frame();
const before = await frame();
await player(true);
await frame();
const beforePlayer = await frame();
await page.evaluate(() => { window.__high = window.__px; });
const deepSky = () => page.evaluate(() => 'ULTRA_SKY' in window.game.sky.dome.material.defines);
assert.equal(before.ultra, false);
assert.equal(await deepSky(), false);
assert.deepEqual(modules, [], 'mimo Ultra se modul s efekty nesmí stáhnout');
assert.deepEqual(people, [], 'mimo Ultra se nesmí stáhnout kód ani data podrobných postav');
assert.deepEqual(await figure(), { detailed: false, simple: true, parts: 0 });
await quality({ quality: 'ultra', ultraEffects: true });
await player(false);
const ultra = await frame();
await player(true);
await page.waitForFunction(() => window.game.player.avatar.ultra, null, { timeout: 120_000 * T });
await frame();
const ultraPlayer = await frame(), shown = await figure();
console.log('hráč: vysoká', beforePlayer.calls - before.calls, beforePlayer.triangles - before.triangles, '| Ultra', ultraPlayer.calls - ultra.calls, ultraPlayer.triangles - ultra.triangles, `(${people.length} souborů)`);
// kůže, oči, vlasy, košile a džíny; boty se u džínů kreslí v jedné síti s nohavicemi
assert.ok(shown.detailed && !shown.simple && shown.parts >= 5, 'v Ultra se kreslí jen podrobný hráč');
assert.ok(people.some((u) => /\.glb/.test(u)));
console.log('vysoká', before.calls, before.triangles, '| Ultra', ultra.calls, ultra.triangles, `(z toho ${ultra.passes} průchodů efektů), změna obrazu`, ultra.mean.toFixed(2));
console.table(ultra.targets);
assert.equal(ultra.ultra, true);
assert.equal(await deepSky(), true, 'Ultra má objemné mraky');
assert.ok(modules.length > 0);
assert.equal(ultra.calls - ultra.passes - ultra.shadow.calls, before.calls - before.shadow.calls, 'scéna se kreslí jednou a stejnými draw cally');
assert.equal(ultra.triangles - ultra.passes - ultra.shadow.triangles, before.triangles - before.shadow.triangles);
assert.ok(ultra.shadow.calls >= before.shadow.calls && ultra.shadow.triangles >= before.shadow.triangles, 'kaskády stínů se jen přidávají, průchody efektů počty nepřepíšou');
console.log('stíny', before.shadow, '→', ultra.shadow);
assert.ok(ultra.mean > 0.5 && ultra.mean < 40, 'Ultra mění obraz, ale nerozbije ho');
await quality({ quality: 'high', ultraEffects: false });
const after = await frame(), again = await frame();
assert.equal(after.ultra, false);
assert.equal(await deepSky(), false, 'mimo Ultra je shader oblohy bez objemných mraků');
assert.equal(after.calls, beforePlayer.calls);
assert.equal(after.triangles, beforePlayer.triangles);
assert.deepEqual(await figure(), { detailed: false, simple: true, parts: 0 });
assert.equal(again.changed, 0, 'zastavená scéna se kreslí stejně');
assert.equal([before, beforePlayer, ultra, ultraPlayer, after].some((f) => f.error), false, 'chyba WebGL');
const same = await page.evaluate(() => window.__px.every((v, i) => v === window.__high[i]));
assert.ok(same, 'po Ultra musí být snímek vysoké úrovně totožný se snímkem před ní');
await page.setViewportSize({ width: 800, height: 600 });
await quality({ quality: 'ultra', ultraEffects: true });
const resized = await frame();
assert.equal(resized.targets[0].width, resized.w, 'cíle se přizpůsobí oknu');
assert.equal(resized.targets[0].height, resized.h);
// jediný neplatný bod (NaN, pak Inf) nesmí rozbít přizpůsobení jasu, jinak by celý obraz zčernal; totéž neplatná hodnota z minula
const eyes = await page.evaluate(() => {
  const g = window.game, p = g.view.pipeline, { dome } = g.sky, out = {}, bad = new dome.constructor(dome.geometry, dome.material.clone()), m = bad.material;
  const run = (name) => { g.view.render(g.scene, g.camera); g.view.render(g.scene, g.camera); out[name] = p.readEye(); };
  run('bez');
  Object.assign(m, { defines: {}, uniforms: { uZero: { value: 0 }, uOne: { value: 0 } }, depthTest: false, side: 2, vertexShader: 'void main() { gl_Position = vec4(position.xy / 4500.0 * 0.04 + vec2(-0.1, -0.2), 0.0, 1.0); }',
    fragmentShader: 'uniform float uZero, uOne; void main() { gl_FragColor = vec4(vec3(uOne / uZero), 1.0); }' });
  bad.frustumCulled = false; bad.renderOrder = 99; g.scene.add(bad);
  run('NaN'); m.uniforms.uOne.value = 1; run('Inf'); g.scene.remove(bad); m.dispose();
  // ani neplatná uložená hodnota se nesmí držet: cíl 1 × 1 vyčištěný na NaN
  g.renderer.setRenderTarget(p.eye[0]); { const gl = g.renderer.getContext(); gl.clearBufferfv(gl.COLOR, 0, [NaN, NaN, 0, 1]); } g.renderer.setRenderTarget(null);
  out.vNaN = p.readEye(); run('poNaN');
  return out;
});
console.log('jas s neplatným bodem', JSON.stringify(eyes));
for (const k of ['NaN', 'Inf', 'poNaN']) assert.ok(Math.abs(eyes[k].gain - eyes.bez.gain) < 0.15 && eyes[k].mean > 0, `přizpůsobení jasu po neplatném bodu (${k}): ${JSON.stringify(eyes[k])}`);
// některé karty mají ve fragmentovém shaderu jen 16 textur, limit platí pro každý shader zvlášť; nejvíc jich potřebuje země v noci (mapy světla lamp)
await page.evaluate(() => { const g = window.game; g.time.seconds = 21 * 3600; g.renderer.setAnimationLoop((t) => g.frame(t)); });
await waitForSim(page, 1.5, 60_000 * T);
await page.evaluate(() => { window.game.renderer.setAnimationLoop(null); });
const samplersOf = () => page.evaluate(() => {
  const g = window.game, gl = g.renderer.getContext(), samplers = new Set([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_CUBE_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_3D, gl.INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_2D]);
  return g.renderer.info.programs.map(({ program }) => {
    const active = Array.from({ length: gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) }, (_, i) => gl.getActiveUniform(program, i)).filter((u) => samplers.has(u.type));
    const out = { ground: active.some((u) => u.name === 'uMaterialMask') };
    // textura patří shaderu, který ji deklaruje a ještě někde použije
    for (const shader of gl.getAttachedShaders(program)) {
      const src = gl.getShaderSource(shader).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
      out[gl.getShaderParameter(shader, gl.SHADER_TYPE) === gl.VERTEX_SHADER ? 'vertex' : 'fragment'] = active.reduce((n, u) => n + ((src.match(new RegExp(`\\b${u.name.replace(/\[0\]$/, '')}\\b`, 'g')) ?? []).length > 1 ? u.size : 0), 0);
    }
    return out;
  });
});
for (const weather of ['clear', 'snow', 'rain']) {
  await page.evaluate((w) => { const g = window.game; g.city.weather.force(w, 999, true); g.renderer.setAnimationLoop((t) => g.frame(t)); }, weather);
  await waitForSim(page, 1.5, 60_000 * T);
  await page.evaluate(() => { window.game.renderer.setAnimationLoop(null); });
  const all = await samplersOf(), units = Math.max(...all.flatMap((p) => [p.vertex, p.fragment]));
  console.log(`noc, ${weather}: nejvíc textur v jednom shaderu ${units}, země`, all.filter((p) => p.ground).map((p) => `fragment ${p.fragment} / vertex ${p.vertex}`).join(', ') || 'nenalezena');
  assert.ok(all.some((p) => p.ground), 'program země je přeložený');
  assert.ok(units <= 16, `shader potřebuje ${units} textur`);
}
assert.deepEqual(errors, []);
console.log('✓ Ultra: odložené stažení efektů i postav, počty kreslení, přepínání a změna velikosti okna');
await browser.close();
