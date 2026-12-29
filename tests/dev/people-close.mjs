// Detailní postavy z produkční dávky: fixní kamera 3,7 m od chodců, letní i zimní výbava.
// Počítá LOD/geometrii, kontakt s terénem a volný průhled; snímek je volitelný přes --shots=adresář.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const arg = (key) => process.argv.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const out = arg('shots') ?? 'test-results/people-close';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const [x, z] = toLocal(50.08745, 14.42095);
try {
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120000 * T });
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.time.setDate(2026, 12, 10); g.time.seconds = 12 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    g.hud.notify = () => {};
    for (const id of ['hud', 'minimap', 'hud-prompt', 'hud-notify']) {
      const e = document.getElementById(id); if (e) e.style.visibility = 'hidden';
    }
    g.player.avatar.root.visible = false;
    g.city.peds.setVisible(false);
    g.city.peds.update = () => {};
  }, { x, z });
  await page.waitForFunction(({ x, z }) => {
    const g = window.game;
    return !g.world.missingAround(x, z).missing && !g.world.lodPending && !g.terrain.uploading;
  }, { x, z }, { timeout: 120000 * T });

  const setup = await page.evaluate(async ({ x, z }) => {
    const g = window.game;
    const [{ generatePerson }, { ARCHETYPES }, { LEVEL, buildFigure, triangles }, { STATE, PALETTE_SIZE, PART }] = await Promise.all([
      import('/src/people/generator.ts'), import('/src/people/archetypes.ts'), import('/src/people/figure.ts'), import('/src/people/rig.ts'),
    ]);
    for (let id = 0; id < g.people.slots.cap; id++) if (g.people.slots.active[id]) g.people.setTransform(id, -10000 - id, 0, -10000, 0);
    const ground = (px, pz) => g.collision.groundAt(px, pz, g.terrain.heightAt(px, pz) + 1).y;
    const specs = [
      { label: 'kraťasy', look: generatePerson(1, { temp: 29, month: 7 }), dx: -0.78, dz: 0 },
      { label: 'sukně', look: generatePerson(4, { temp: 29, month: 7 }), dx: 0.78, dz: 0 },
      { label: 'zimní kabát', look: generatePerson(5, { temp: -4, snow: 1, month: 1 }), dx: 0, dz: 0.28 },
    ];
    const people = specs.map(({ label, look, dx, dz }) => {
      const px = x + dx, pz = z + dz, y = ground(px, pz);
      const id = g.people.add(look, px, y, pz, Math.PI, STATE.STAND);
      g.people.setGait(id, 0, 0);
      const geometry = buildFigure(look.arch, LEVEL.LOD0), tris = triangles(geometry);
      const rig = geometry.attributes.aRig, parts = new Set(Array.from({ length: rig.count }, (_, i) => Math.round(rig.getY(i))));
      geometry.dispose();
      const collision = g.collision.resolve(px, pz, 0.26, y);
      const groundGap = Math.abs(y - g.collision.groundAt(px, pz, y + 0.5).y);
      return { id, label, outfit: look.outfit, body: ARCHETYPES[look.arch].id, tris, palette: look.palette.length,
        parts: [PART.FACE, PART.DETAIL, PART.SOLE].map((p) => parts.has(p)), groundGap, blocked: collision.hit };
    });
    let cameraDistance = 3.7;
    g.rig.update = () => {
      const y = ground(x, z);
      g.camera.position.set(x, y + 1.55, z - cameraDistance);
      g.camera.lookAt(x, y + 0.95, z);
    };
    g.settings.fov = 50;
    const update = () => { g.rig.update(); g.camera.updateMatrixWorld(true); g.people.update(0, g.camera); };
    update();
    for (const p of people) {
      const dx = g.camera.position.x - g.people.slots.x[p.id], dz = g.camera.position.z - g.people.slots.z[p.id];
      const distance = Math.hypot(dx, dz), hit = g.collision.rayDistance(g.camera.position.x, g.camera.position.z,
        g.people.slots.x[p.id], g.people.slots.z[p.id], g.people.slots.y[p.id] + 1);
      p.lineClear = hit + 0.05 >= distance;
    }
    const moveCamera = (distance) => { cameraDistance = distance; update(); };
    window.__peopleClose = { people, moveCamera };
    const avatarGeo = g.player.avatar.mesh.geometry, avatarPart = avatarGeo.getAttribute('aPart');
    const avatarParts = new Set(Array.from({ length: avatarPart.count }, (_, i) => Math.round(avatarPart.getX(i))));
    return { people, mesh: { name: g.people.mesh.name, batched: g.people.mesh.isBatchedMesh }, paletteSize: PALETTE_SIZE,
      avatar: { tris: triangles(avatarGeo), details: [PART.FACE, PART.DETAIL, PART.SOLE].map((p) => avatarParts.has(p)), detailed: !!g.player.avatar.detailed, arch: g.player.avatar.arch },
      positions: people.map((p) => [g.people.slots.x[p.id], g.people.slots.y[p.id], g.people.slots.z[p.id]]),
      summerShorts: specs[0].look.outfit.bottom, summerSkirt: specs[1].look.outfit.bottom, winter: specs[2].look.outfit.winter };
  }, { x, z });
  const checkGeometry = (data) => {
    assert.equal(data.paletteSize, 12, 'paleta 12 barev pro postavy i hráče');
    assert.equal(data.mesh.batched, true, 'chodci zůstávají v jediném BatchedMesh');
    // Strop 800 platí pro síť bez rukou (avatar.test.ts). Hráč má prsty: simpleHand.test.ts dovolí nejvýš 60 trojúhelníků na ruku, tedy 920.
    // 28. 12. 2026 na S15: low, medium i high daly stejných 839 (výchozí man/coat-winter, podrobný hráč vypnutý). Chodci LOD0 zůstávají na 800.
    assert.equal(data.avatar.detailed, false, 'podrobný hráč zůstává na medium vypnutý');
    assert.ok(data.avatar.tris <= 920 && data.avatar.details.every(Boolean), `hráč používá tutéž geometrii detailů (${data.avatar.tris} trojúhelníků)`);
    assert.deepEqual(data.people.map((p) => p.palette), [12, 12, 12]);
    assert.deepEqual(data.people.map((p) => p.parts), [[true, true, true], [true, true, true], [true, true, true]]);
    assert.ok(data.people.every((p) => p.tris <= 800), 'LOD0 pod stropem 800 trojúhelníků');
    assert.ok(data.people.every((p) => p.groundGap < 0.01 && !p.blocked && p.lineClear), 'chodci stojí na zemi, nekříží překážku a jsou vidět');
    assert.equal(data.summerShorts, 'shorts'); assert.equal(data.summerSkirt, 'skirt'); assert.equal(data.winter, true);
  };
  checkGeometry(setup);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/people-close.png` });
  const stable = await page.evaluate(() => {
    const g = window.game, q = window.__peopleClose;
    return { lod: q.people.map((p) => g.people.slots.lodOf(p.id)),
      positions: q.people.map((p) => [g.people.slots.x[p.id], g.people.slots.y[p.id], g.people.slots.z[p.id]]) };
  });
  assert.deepEqual(stable.lod, [0, 0, 0], 'LOD0 nebliká při stabilní kameře ve vzdálenosti 3,7 m');
  assert.deepEqual(stable.positions, setup.positions, 'stojící postavy neplavou ani se samy neposouvají');

  const lod = await page.evaluate(() => {
    const g = window.game, q = window.__peopleClose;
    const sample = (distance) => { q.moveCamera(distance); return q.people.map(p => g.people.slots.lodOf(p.id)); };
    const near = sample(3.7), far = sample(15), returnNear = sample(3.7);
    return { near, far, returnNear };
  });
  assert.deepEqual(lod, { near: [0, 0, 0], far: [1, 1, 1], returnNear: [0, 0, 0] }, 'LOD0 do 12 m, LOD1 dál a návrat bez záměny geometrie');
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log(`✓ obličej, ruce, lemování a podrážky: hráč ${setup.avatar.tris} trojúhelníků, ${JSON.stringify(setup.people.map(({ label, outfit, tris, parts }) => ({ label, outfit, tris, parts })))}; LOD ${JSON.stringify(lod)}; bez chyb v konzoli`);
} finally {
  await browser.close();
}
