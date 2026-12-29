// Snímky pěti typů psů vedle páníčků: `node tests/dev/dog-shots.mjs SLOŽKA [ultra|medium|plna] [záběry]`; `plna` = celá úroveň Ultra, `ultra` jen postavy.
// Záběry: bok, zepredu, hlavy (dva velcí), mali (dva malí), krok, sed, cichani, dalka. Bez kontroly vzhledu, chyby v konzoli skript ukončí.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const [out = 'test-results/dogs', mode = 'ultra', only = 'bok,zepredu,hlavy,mali,krok,sed,cichani,dalka'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 1120, height: 600 }, locale: 'cs-CZ' }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-05-15T09:00:00Z'));
  await page.goto(new URL(mode === 'plna' ? '?quality=ultra' : `?quality=medium${mode === 'ultra' ? '&postavy=ultra' : ''}`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await page.evaluate(() => { const g = window.game; g.time.setDate(2026, 5, 15); g.time.seconds = 11 * 3600; g.city.weather.force('clear', 999, true); g.player.spawn(10.2, 15); g.player.avatar.root.visible = false; });
  await page.waitForFunction(() => window.game.peds.list.filter((p) => !p.group && p.kind !== 'child').length >= 5 && !window.game.world.missingAround(10, 8).missing, null, { timeout: 150000 });
  await page.evaluate(() => { for (let e = window.game.renderer.domElement; e.parentElement && e !== document.body; e = e.parentElement) for (const o of e.parentElement.children) if (o !== e) o.style.setProperty('visibility', 'hidden', 'important'); });
  // `row` = vedle sebe po směru pohledu z boku, jinak vedle sebe čelem ke kameře
  const pose = (what) => page.evaluate(async (w) => {
    const g = window.game, { dogProfile } = await import('/src/city/dogLogic.ts'), { DOG_TYPES } = await import('/src/city/dogRig.ts');
    const five = window.five ??= g.peds.list.filter((p) => !p.group && p.kind !== 'child').slice(0, 5);
    g.peds.spawnTick = () => {}; g.peds.retainPeds((p) => five.includes(p));
    const x0 = 6, z0 = 6, y = g.terrain.heightAt(x0, z0), near = w === 'hlavy' || w === 'mali', front = near || w === 'zepredu';
    five.forEach((p, i) => {
      const x = front ? x0 : x0 + (i - 2) * 1.35, z = front ? z0 + (i - 2) * 1.2 : z0;
      p.path = { ...p.path, pts: [x + 30, z, x - 30, z], cum: [0, 60], len: 60, loop: true, dead: false, xs: [] };
      Object.assign(p, { x, z, s: 30, dir: 1, xing: null, lat: 0, pause: w === 'krok' ? 0 : 120, side: 0, speed: 1.25, phone: false });
      p.dog = dogProfile(11 + i, 1); Object.assign(p.dog, { shape: DOG_TYPES[i], coat: i === 2 ? 0 : i === 1 ? 1 : 0, timer: 120, sits: w === 'sed', walkLeft: 999 });
      if (w === 'cichani') Object.assign(p.dog, { sniff: 60 });
    });
    const side = { hlavy: 2.5, mali: -1 }[w] ?? 0.8, dist = w === 'dalka' ? 17 : near ? 3.4 : 5.6;
    g.rig.update = () => {
      const c = g.camera, m = w === 'krok' ? five[2].x - x0 : 0;
      if (front) { c.position.set(x0 - 0.7 - dist, y + (near ? 0.7 : 1.2), z0 + side - 0.5); c.lookAt(x0 - 0.5, y + ({ hlavy: 0.42, mali: 0.2 }[w] ?? 0.7), z0 + side + (near ? 0.1 : 0)); } else { c.position.set(x0 + m - 0.5, y + 1.1, z0 + 0.8 + dist); c.lookAt(x0 + m - 0.5, y + 0.75, z0); }
      // zorný úhel si hra nastavuje sama, přiblížení ne
      c.zoom = { hlavy: 2.4, mali: 3.2, dalka: 3.2 }[w] ?? 1.5; c.updateProjectionMatrix();
    };
    if (w === 'cichani') for (const p of five) { await g.waitSim(0.05); p.dog.targetX = p.dog.x; p.dog.targetZ = p.dog.z; }
    await g.waitSim(w === 'sed' ? 2.8 : w === 'krok' ? 0.9 : 0.4);
    return { dogs: five.map((p) => [p.dog.shape, +p.dog.y.toFixed(3), +p.y.toFixed(3), +p.dog.motion.go.toFixed(2)]), detailed: g.peds.dogs.ultra?.size ?? 0 };
  }, what);
  let first = true;
  for (const w of only.split(',')) {
    let info = await pose(w);
    if (first && mode !== 'medium') { await page.waitForFunction(() => window.game.peds.dogs.ultra?.size > 0, null, { timeout: 60000 }); await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000)); info = await pose(w); }
    first = false;
    await page.screenshot({ path: `${out}/psi-${w}-${mode}.png` });
    console.log(w, JSON.stringify(info));
    if (mode !== 'medium' && w !== 'dalka') assert.ok(info.detailed >= 5, 'podrobní psi blízko kamery');
  }
  const cost = await page.evaluate(() => { const g = window.game, d = g.peds.dogs, r = () => { g.renderer.info.reset(); g.renderer.render(g.scene, g.camera); const { calls, triangles } = g.renderer.info.render; return [calls, triangles]; }; const a = r(), was = d.batch.mesh.visible; d.batch.mesh.visible = false; if (d.ultra) d.ultra.group.visible = false; const c = r(); d.batch.mesh.visible = was; if (d.ultra) d.ultra.group.visible = true; return { calls: a[0] - c[0], triangles: a[1] - c[1], parts: d.batch.mesh.count }; });
  console.log('Cena psů:', JSON.stringify(cost));
  assert.deepEqual(errors, []);
} finally { await b.close(); }
