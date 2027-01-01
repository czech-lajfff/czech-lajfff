// Ptačí perspektiva (#1806) ve městě: ?mode=bird-view, volba ptáka, let, pohled očima, usednutí a vzlet, delší let
// po městě bez chyb v konzoli. Snímky do BIRD_SHOT_DIR; BIRD_MINUTES určí délku dlouhého letu (simulované minuty).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const shots = process.env.BIRD_SHOT_DIR;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', process.env.BIRD_QUALITY ?? 'medium');
  // vstup kartou z úvodní nabídky
  const title = new URL(url.href);
  title.searchParams.set('title', '1');
  url.searchParams.set('mode', 'bird-view');
  await page.goto(title.href);
  await checkRenderer(page);
  const card = page.locator('#title-modes [data-mode="bird-view"]');
  await card.waitFor({ timeout: 420_000 * T });
  if (shots) await page.screenshot({ path: join(shots, '0-nabidka.png') });
  await card.click();
  assert.equal(page.url(), title.href, 'výběr karty ještě nespustí režim');
  await page.locator('#title-launch-selected').click();
  await page.waitForURL(u => u.searchParams.get('mode') === 'bird-view' && !u.searchParams.has('title'), { timeout: 120_000 * T, waitUntil: 'commit' });
  console.log('režim spustilo hlavní tlačítko po výběru karty');
  const entered = p => p.waitForFunction(() => window.game?.started && window.game.bird, null, { timeout: 420_000 * T });
  await entered(page).catch(e => { throw new Error(`režim se nespustil: ${errors.join(' | ') || e.message}`); });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
  const wait = s => ev(seconds => window.game.waitSim(seconds), s);
  const state = () => ev(() => { const m = window.game.bird, b = m.bird; return { x: b.pos.x, y: b.pos.y, z: b.pos.z, speed: b.airspeed, perched: m.perched, species: m.species }; });
  await page.locator('#dialog .opts button', { hasText: 'Poštolka' }).click({ timeout: 60_000 * T });
  await wait(4);
  assert.equal((await state()).species, 'kestrel');
  await page.locator('#bird-hud').waitFor();
  await shot('1-let');
  await page.keyboard.down('Space'); await page.keyboard.down('KeyD'); await wait(3); await page.keyboard.up('KeyD'); await page.keyboard.up('Space');
  await page.keyboard.press('KeyV'); await wait(1); await shot('2-ocima'); await page.keyboard.press('KeyV');

  // usednutí: pták nízko a pomalu nad zemí u místa startu
  await ev(() => { const g = window.game, b = g.bird.bird, p = g.player.pos; b.pos = { x: p.x, y: p.y + 2.5, z: p.z + 4 }; b.vel = { x: 0, y: 0, z: 5 }; });
  await page.keyboard.press('KeyE'); await wait(1);
  assert.equal((await state()).perched, true, 'poštolka nízko a pomalu usedne');
  await shot('3-sedi');
  await page.keyboard.press('Space'); await page.keyboard.down('Space'); await wait(3); await page.keyboard.up('Space');
  assert.equal((await state()).perched, false, 'po mezerníku vzlétne');

  // delší let po městě: zatáčky, střemhlav a zase vzhůru; nesmí uvíznout ani se propadnout
  const minutes = Number(process.env.BIRD_MINUTES ?? 10), start = await ev(() => window.game.simTime);
  let last = await state(), stuck = 0, far = 0, n = 0;
  await ev(() => { window.game.bird.species = 'peregrine'; const m = window.game.bird; m.spawn(m.focus.clone().setY(m.focus.y + 80)); });
  while (await ev(() => window.game.simTime) - start < minutes * 60) {
    const keys = [['Space'], ['Space', 'KeyA'], ['KeyW', 'ShiftLeft'], ['Space', 'KeyS'], ['Space'], ['Space', 'KeyD']][n++ % 6];
    for (const k of keys) await page.keyboard.down(k);
    await wait(keys.includes('KeyW') ? 2 : 6);
    for (const k of keys) await page.keyboard.up(k);
    const now = await state();
    const moved = Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z);
    stuck = moved < 2 ? stuck + 1 : 0; far = Math.max(far, moved); last = now;
    assert.ok(Number.isFinite(now.x + now.y + now.z), 'poloha je číslo');
    assert.ok(stuck < 3, `pták uvízl na ${now.x.toFixed(0)}, ${now.y.toFixed(0)}, ${now.z.toFixed(0)}`);
    assert.ok(await ev(() => { const g = window.game, b = g.bird.bird; return b.pos.y > g.terrain.heightAt(b.pos.x, b.pos.z) - 0.5; }), 'pod terénem');
    if (n % 6 === 0) await shot(`4-mesto-${n / 6}`);
  }
  const at = () => ev(() => { const g = window.game, p = g.bird.bird.pos; return { x: p.x, y: p.y, z: p.z, ground: g.terrain.heightAt(p.x, p.z), inside: g.collision.inside(p.x, p.z, p.y) }; });
  const put = (pos, vel) => ev(([p, v]) => { const m = window.game.bird; m.bird.pos = { x: p[0], y: p[1], z: p[2] }; m.bird.vel = { x: v[0], y: v[1], z: v[2] }; m.perched = false; m.wanted.set(NaN, 0, 0); }, [pos, vel]);
  const spawn = await ev(() => { const p = window.game.player.pos; return [p.x, p.y, p.z]; });

  // střemhlav nad částí města, která ještě není načtená
  const gh = await ev(() => window.game.terrain.heightAt(2500, 1500));
  await put([2500, gh + 350, 1500], [20, 0, 0]);
  await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); await wait(3);
  const dive = await state(); await shot('5-strmhlav'); await wait(5);
  await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  let p = await at();
  console.log('střemhlav', (dive.speed * 3.6).toFixed(0), 'km/h, potom', (p.y - p.ground).toFixed(1), 'm nad terénem');
  assert.ok(Number.isFinite(p.y) && p.y > p.ground - 0.5, 'po střemhlavém letu pod terénem');

  // střecha: dosednutí a náraz do zdi bez průchodu
  await put([spawn[0], spawn[1] + 60, spawn[2]], [0, 0, 8]); await wait(6);
  const roof = await ev(([x, , z]) => window.game.collision.buildingSupportNear(x, z, 80) ?? null, spawn);
  assert.ok(roof, 'u startu je střecha');
  await ev(() => { const m = window.game.bird; m.species = 'kestrel'; m.spawn(m.focus.clone()); });
  await put([roof.x, roof.y + 2, roof.z], [0, 0, 4]);
  await page.keyboard.press('KeyE'); await wait(1);
  p = await at();
  assert.equal((await state()).perched, true, 'usednutí na střechu');
  assert.ok(Math.abs(p.y - roof.y) < 1.5, `sedí ve výšce ${p.y}, střecha ${roof.y}`);
  await shot('6-strecha');
  let walls = 0;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    await put([roof.x + dx * 40, Math.max(p.ground + 4, roof.y - 4), roof.z + dz * 40], [-dx * 30, 0, -dz * 30]);
    for (let i = 0; i < 8; i++) { await wait(0.25); const q = await at(); assert.equal(q.inside, false, `pták uvnitř domu na ${q.x}, ${q.y}, ${q.z}`); }
    walls++;
  }
  console.log('nárazy do domů bez průchodu:', walls);

  // uložení ptáka se nedotkne slotu Real life
  await ev(() => { localStorage.setItem('prague-life-save', 'značka'); window.game.save(); });
  assert.equal(await ev(() => localStorage.getItem('prague-life-save')), 'značka', 'Real life beze změny');
  assert.ok(await ev(() => localStorage.getItem('prague-life-bird-view-save')), 'pták má vlastní slot');

  // údaje postavy se v ptačím režimu neukazují a rorýs je vidět i přiblížený ve výšce
  for (const id of ['hud-vitals', 'mini-frame']) assert.equal(await ev(i => getComputedStyle(document.getElementById(i)).display, id), 'none', `${id} skrytý`);
  await ev(() => { const g = window.game, m = g.bird; m.species = 'swift'; m.zoom = 0.45; m.spawn(m.focus.clone().set(g.player.pos.x, g.player.pos.y + 90, g.player.pos.z)); });
  await wait(2);
  const near = () => ev(() => { const g = window.game, m = g.bird; return { near: g.camera.near, free: g.camera.position.distanceTo(m.focus) - m.model.mesh.boundingSphere.radius, far: m.farNear }; });
  const close = await near();
  assert.ok(close.near <= close.free + 0.01, `rorýs není uříznutý (ořez ${close.near}, volno ${close.free})`);
  console.log('ořez u přiblíženého rorýse', close.near.toFixed(2), 'm, bez ptáka by byl', close.far);
  await shot('7-rorys');

  // dosednutí na skutečné zábradlí mostu poblíž Karlova mostu: pták sedá na korunu, tedy na střed zdi z dat mostů
  // (`deckGuards`, z nich je kolize); `parapets` jsou vnější líce pro úchop rukama, o 0,3 m vedle
  await ev(() => { const g = window.game, m = g.bird; m.species = 'peregrine'; m.zoom = 0.35; });
  const rail = await ev(() => {
    const g = window.game, at = { x: -709, z: 111 };
    const mid = s => ({ x: (s.ax + s.bx) / 2, z: (s.az + s.bz) / 2, top: (s.top + (s.topB ?? s.top)) / 2, ax: s.ax, az: s.az, bx: s.bx, bz: s.bz });
    const near = g.bridges.deckGuards.filter(s => !s.slopedGuard && Math.hypot(s.bx - s.ax, s.bz - s.az) > 2)
      .map(mid).sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z));
    const p = near[0];
    return p ? { ...p, away: Math.hypot(p.x - at.x, p.z - at.z) } : null;
  });
  assert.ok(rail && rail.away < 200, 'u Karlova mostu je zábradlí');
  await ev(r => { const m = window.game.bird; m.spawn(m.focus.clone().set(r.x, r.top + 8, r.z)); }, rail);
  await wait(8);
  // pomalý let podél zábradlí, ať do stisku E pták neodletí stranou
  const length = Math.hypot(rail.bx - rail.ax, rail.bz - rail.az), ux = (rail.bx - rail.ax) / length, uz = (rail.bz - rail.az) / length;
  await put([rail.x, rail.top + 0.8, rail.z], [ux * 3, 0, uz * 3]);
  await page.keyboard.press('KeyE'); await wait(2);
  const seat = await at();
  assert.equal((await state()).perched, true, 'usednutí na zábradlí mostu');
  // nejnižší bod nohou nakresleného ptáka proti horní hraně parapetu
  const feet = await ev(() => {
    const m = window.game.bird, mesh = m.model.mesh, v = m.focus.clone(), bone = mesh.geometry.getAttribute('skinIndex');
    mesh.updateWorldMatrix(true, true); mesh.skeleton.update();
    let low = Infinity;
    for (let i = 0; i < bone.count; i++) if (bone.getX(i) >= 9) low = Math.min(low, mesh.localToWorld(mesh.getVertexPosition(i, v)).y);
    return low;
  });
  console.log('zábradlí mostu:', rail.top.toFixed(2), 'm, sedí', seat.y.toFixed(2), 'm, prsty', feet.toFixed(3), 'm, odchylka', (feet - rail.top).toFixed(3));
  const aside = Math.abs((seat.x - rail.ax) * uz - (seat.z - rail.az) * ux), along = (seat.x - rail.ax) * ux + (seat.z - rail.az) * uz;
  console.log('dosed od osy zdi', aside.toFixed(3), 'm, podél', along.toFixed(2), 'z', length.toFixed(2), 'm');
  assert.ok(aside < 0.05 && along > -0.05 && along < length + 0.05, `sedí mimo zeď: ${aside} stranou, ${along} podél`);
  assert.ok(Math.abs(seat.y - rail.top - 0.15) < 0.2, `sedí ve výšce ${seat.y}, hrana ${rail.top}`);
  assert.ok(Math.abs(feet - rail.top) < 0.12, `prsty ${feet}, hrana ${rail.top}`);
  assert.equal(await ev(() => window.game.player.avatar.root.visible), false, 'postava na zemi se neukazuje');
  await shot('7-zabradli');

  // pauza, úvodní nabídka a návrat: pták zůstane, kde byl
  await ev(() => window.game.setPaused(true));
  const before = await state();
  await ev(() => { const u = new URL(location.href); u.searchParams.set('title', '1'); window.game.onReturnToTitle(u.href); });
  await page.waitForFunction(() => window.game.atTitle, null, { timeout: 60_000 * T });
  assert.equal(await ev(() => document.getElementById('bird-hud').hidden), true);
  assert.equal(await ev(() => window.game.bird.farNear === null || window.game.camera.near === window.game.bird.farNear), true, 'po odchodu z letu je ořez jako bez ptáka');
  if (shots) await shot('7-nabidka');
  await page.locator('.title-parked #start-btn').click({ timeout: 120_000 * T });
  await page.waitForFunction(() => window.game && !window.game.atTitle, null, { timeout: 60_000 * T });
  const after = await state();
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z) < 5 && after.species === before.species, 'po návratu stejný pták na stejném místě');
  await wait(2);
  assert.equal(await ev(() => document.getElementById('bird-hud').hidden), false);
  console.log('pauza, nabídka a návrat: v pořádku');

  const info = await ev(() => ({ calls: window.game.renderer.info.render.calls, triangles: window.game.renderer.info.render.triangles }));
  console.log('let', minutes, 'min, nejdelší úsek', far.toFixed(0), 'm, draw calls', info.calls, 'trojúhelníky', info.triangles);
  // první stránka by na softwarovém WebGL telefonu ubírala procesor
  await page.close();

  // dotyk na 320 × 640
  const phone = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true, locale: 'cs-CZ' });
  const small = await phone.newPage();
  small.on('pageerror', e => errors.push(e.message));
  await small.goto(url.href);
  await entered(small);
  await small.locator('#dialog .opts button', { hasText: 'Sokol' }).tap({ timeout: 60_000 * T });
  await small.locator('#bird-hud').waitFor();
  await small.evaluate(() => window.game.waitSim(2));
  assert.equal(await small.locator('#touch button', { hasText: 'Na místě' }).isVisible(), false, 'sokol se na místě nedrží');
  for (const name of ['Mávat', 'Střemhlav', 'Usednout', 'Pták']) {
    const box = await small.locator('#touch button', { hasText: name }).boundingBox();
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 640, `tlačítko ${name} je celé vidět`);
  }
  if (shots) await small.screenshot({ path: join(shots, '8-dotyk-320.png') });
  await small.setViewportSize({ width: 640, height: 320 });
  await small.evaluate(() => window.game.waitSim(2));
  if (shots) await small.screenshot({ path: join(shots, '8-dotyk-640.png') });
  await small.setViewportSize({ width: 320, height: 640 });
  // písmo 200 %: panel nezakryje horní ani spodní tlačítka
  await small.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  for (const [w, h] of [[640, 320], [320, 640]]) {
    await small.setViewportSize({ width: w, height: h });
    await small.evaluate(() => window.game.waitSim(1));
    if (shots) await small.screenshot({ path: join(shots, `8-dotyk-${w}-200.png`) });
    assert.equal(await small.evaluate(() => {
      const panel = document.getElementById('bird-hud').getBoundingClientRect();
      return [...document.querySelectorAll('#touch button')].filter(b => b.checkVisibility()).filter(b => { const r = b.getBoundingClientRect(); return r.right > panel.left && r.left < panel.right && r.bottom > panel.top && r.top < panel.bottom; }).map(b => b.textContent.trim()).join(', ');
    }), '', `panel ${w}×${h} nezakrývá tlačítka`);
  }
  await small.evaluate(() => { document.documentElement.style.fontSize = ''; });
  // Nová hra z odložené nabídky zůstane v Ptačí perspektivě
  await small.evaluate(() => { const u = new URL(location.href); u.searchParams.set('title', '1'); window.game.onReturnToTitle(u.href); });
  small.once('dialog', d => d.accept());
  await small.locator('.title-parked #new-btn').tap({ timeout: 120_000 * T });
  await small.waitForURL(u => u.searchParams.get('mode') === 'bird-view' && !u.searchParams.has('title'), { timeout: 120_000 * T, waitUntil: 'commit' });
  console.log('nová hra z ptačí nabídky: zůstává Ptačí perspektiva');
  await phone.close();

  assert.deepEqual(errors, []);
  console.log('OK');
} finally {
  await browser.close();
}
