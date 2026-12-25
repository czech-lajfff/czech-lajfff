// Klementinum: placená prohlídka, pohled od dveří, kolize a návrat ven.
// GAME_URL=http://localhost:5174 PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/klementinum-library.mjs [adresář snímků]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitGameProgress } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/klementinum-library';
mkdirSync(out, { recursive: true });
const errors = [];
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
page.setDefaultTimeout(40_000 * T);
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 90_000 * T });
const press = async key => { await page.keyboard.press(key); await ev(() => window.game.waitSim(.2)); };

try {
  const url = gameUrl();
  url.searchParams.set('mode', 'sports');
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await waitGameProgress(page, { timeout: 90_000 * T, minFrames: 5 });
  await checkRenderer(page);
  await ev(() => {
    const g = window.game;
    g.time.setDate(2026, 12, 18);
    g.time.seconds = 7 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.economy.money = 0;
  });

  await ev(([x, z]) => window.game.player.spawn(x, z, 0), toLocal(50.08635, 14.41643));
  await wait(() => {
    const g = window.game, p = g.player.pos;
    return g.world.isAreaLoaded(p.x, p.z, 65) && g.world.pendingApply === 0;
  });
  const door = await ev(() => {
    const g = window.game;
    const d = g.places.doors.find(d => d.landmark?.id === 'klementinum');
    if (!d) throw new Error('Dveře Klementina se nenačetly');
    g.player.spawn(d.x, d.z, 0);
    return { x: d.x, z: d.z, type: d.type };
  });
  assert.equal(door.type, 'museum');
  await wait(() => window.game.offerKeys.e);

  // Zavřená ranní hodina neotevře interiér ani neodečte peníze.
  await press('KeyE');
  assert.equal(await ev(() => window.game.outdoors), true);
  assert.equal(await ev(() => window.game.economy.money), 0);

  await ev(() => { window.game.time.seconds = 12 * 3600; });
  await wait(() => window.game.offerKeys.e);
  await press('KeyE');
  assert.equal(await ev(() => window.game.outdoors), true, 'bez peněz se prohlídka nesmí zahájit');
  assert.equal(await ev(() => window.game.economy.money), 0);

  await ev(() => { window.game.economy.money = 1_000; });
  await wait(() => window.game.offerKeys.e);
  await press('KeyE');
  await wait(() => window.game.interiors.current?.type === 'klementinum-library' && !window.game.fading);
  assert.equal(await ev(() => window.game.economy.money), 620, 'plná vstupenka stojí 380 Kč');
  assert.equal(await ev(() => window.game.interiors.scene?.name), 'klementinum-library');

  const constraint = await ev(() => {
    const g = window.game, c = g.player.collision;
    const forward = c.resolve(0, 0, .35, 0);
    const side = c.resolve(8, 16, .35, 0);
    const mesh = g.interiors.scene.children.find(o => o.name === 'klementinum-library:single-batch');
    return {
      forward, side,
      calls: g.renderer.info.render.calls,
      triangles: g.renderer.info.render.triangles,
      meshCount: g.interiors.scene.children.filter(o => o.isMesh).length,
      geometryTriangles: mesh.geometry.getAttribute('position').count / 3,
      spawn: g.player.pos.toArray(),
    };
  });
  assert.equal(constraint.forward.hit, true, 'hranice pohledu blokuje vstup mezi regály');
  assert.ok(constraint.forward.z >= 15.49 && constraint.forward.z < 15.52);
  assert.equal(constraint.side.hit, true, 'vymezený prostor omezuje šířku u dveří');
  assert.ok(constraint.side.x <= 1.71);
  assert.equal(constraint.meshCount, 2, 'sál a fresková vrstva jsou každá jedna sloučená geometrie');
  assert.ok(constraint.geometryTriangles > 0 && constraint.geometryTriangles <= 400_000);
  assert.ok(constraint.calls <= 150 && constraint.triangles <= 400_000, `rozpočet ${constraint.calls} / ${constraint.triangles}`);

  await ev(() => {
    const g = window.game;
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud,#minimap,#loading').forEach(el => { el.style.visibility = 'hidden'; });
    for (const el of document.body.querySelectorAll('*')) {
      if (el.childElementCount === 0 && el.textContent?.trim().startsWith('Okolí se načítá')) el.style.display = 'none';
    }
    g.rig.update = () => {
      g.camera.position.set(0, 2.85, 19.2);
      g.camera.lookAt(0, 5.2, -13);
    };
  });
  await ev(() => window.game.waitSim(.3));
  await page.screenshot({ path: `${out}/knihovna-po.png` });

  await ev(() => window.game.interiors.exit());
  await wait(() => window.game.outdoors && !window.game.interiors.current && !window.game.fading);
  const returned = await ev(() => ({
    pos: window.game.player.pos.toArray(),
    collision: window.game.player.collision.constructor.name,
    outsideDoor: Math.hypot(window.game.player.pos.x - window.game.places.doors.find(d => d.landmark?.id === 'klementinum').x,
      window.game.player.pos.z - window.game.places.doors.find(d => d.landmark?.id === 'klementinum').z),
  }));
  assert.ok(returned.outsideDoor < 1, 'návrat skončí u vchodu');
  assert.equal(returned.collision, 'Collision', 'venkovní kolize se po návratu obnoví');
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log(`Klementinum: prohlídka, platba, kolize a návrat OK · ${constraint.calls} draw calls / ${constraint.triangles} tris`);
} finally {
  await browser.close();
}
