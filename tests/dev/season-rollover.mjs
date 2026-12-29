// Jedna relace: pražská půlnoc bez reloadu odstraní zahrádky včetně kolizí, jarní půlnoc je vrátí.
// --out=adresář uloží kontrolní záběry za pevného světla; --baseline je pro původní main bez onDay.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv.find((arg) => arg.startsWith('--out='))?.slice(6);
const baseline = process.argv.includes('--baseline');
if (out) mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 10, 31]);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  // Pevný pohled na stolky ze street-shots (zahradky-staromestske).
  const [x, z] = toLocal(50.088132, 14.421601);
  const [tx, tz] = toLocal(50.088228, 14.421641);
  await page.evaluate(([x, z, yaw]) => {
    const g = window.game;
    g.time.setDate(2026, 10, 31);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(x, z, yaw);
    g.rig.yaw = yaw;
    g.rig.pitch = 0.05;
    g.rig.targetDistance = g.rig.distance = 0.08;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach((el) => { el.style.visibility = 'hidden'; });
  }, [x, z, Math.atan2(tx - x, tz - z)]);
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.world.missingAround(p.x, p.z).missing === 0 && g.world.pendingApply === 0 && g.furniture.stats.gardens > 0;
  }, null, { timeout: 60_000 * T });

  // Pivní zahrádky (#490) používají vlastní zdroj geometrie a předponu garden:beer:.
  // Tady sledujeme jen dlaždicové kavárenské zahrádky, které spravuje StreetFurniture.
  const state = () => page.evaluate(() => {
    const { time, furniture, collision } = window.game;
    return { day: time.today, drawn: furniture.stats.gardens, keys: [...collision.tileSegs.keys()].filter((k) => k.startsWith('garden:') && !k.startsWith('garden:beer:')).sort() };
  });
  const shot = (name) => out && page.screenshot({ path: `${out}/${name}.jpg`, quality: 90 });
  const sim = (s) => waitForSim(page, s, Math.max(30_000, (s) * 6000));
  await sim(1);
  const autumn = await state();
  assert.ok(autumn.drawn > 0 && autumn.keys.length > 0);
  await shot('rijen');

  const midnight = (date) => page.evaluate(async (date) => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 23 * 3600 + 59 * 60 + 30;
    g.time.paused = false;
    // Přeskočíme čekání na prvních 29,75 s, samotnou půlnoc musí překročit normální snímky hry.
    g.time.advance(29.75);
    await g.waitSim(0.5);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    await g.waitSim(1);
  }, date);
  await midnight([2026, 10, 31]);
  const winter = await state();
  assert.deepEqual([winter.day.m, winter.day.d, winter.drawn, winter.keys.length], [11, 1, 0, 0]);
  console.log(`✔ 31. 10. → 1. 11.: ${autumn.drawn} → 0 kusů, ${autumn.keys.length} → 0 klíčů kolizí`);
  await shot('listopad');

  await midnight([2027, 3, 31]);
  const spring = await state();
  assert.deepEqual([spring.day.m, spring.day.d], [4, 1]);
  assert.ok(spring.drawn > 0);
  assert.deepEqual(spring.keys, autumn.keys);
  console.log(`✔ 31. 3. → 1. 4.: obnoveno ${spring.drawn} kusů a ${spring.keys.length} klíčů kolizí`);

  if (!baseline) {
    // Skryj skutečnou dávku a ověř přepnutí v obou směrech bez renderu.
    const hidden = await page.evaluate(() => {
      const g = window.game, f = g.furniture;
      const keys = () => [...g.collision.tileSegs.keys()].filter((k) => k.startsWith('garden:') && !k.startsWith('garden:beer:')).sort();
      const mesh = f.mesh, position = mesh.geometry.getAttribute('position'), version = position.version;
      f.update(false);
      g.time.setDate(2026, 10, 31);
      const grass = g.terrain.uniforms.uGrass.value, octoberGrass = grass.toArray();
      g.time.setDate(2026, 11, 1);
      const closed = keys(), novemberGrass = grass.toArray();
      g.time.setDate(2026, 10, 31);
      const opened = keys();
      f.update(false);
      return { closed, opened, octoberGrass, novemberGrass, restoredGrass: grass.toArray(), visible: mesh.visible, rebuilt: position !== mesh.geometry.getAttribute('position') || version !== position.version };
    });
    const { octoberGrass, novemberGrass, restoredGrass, ...furniture } = hidden;
    assert.deepEqual(furniture, { closed: [], opened: autumn.keys, visible: false, rebuilt: false });
    assert.notDeepEqual(novemberGrass, octoberGrass);
    assert.deepEqual(restoredGrass, octoberGrass);
    console.log('✔ setDate v pauze hodin: u skrytého mobiliáře se přepnou kolize bez přestavby dávky; terén má novou sezónu');
  }
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('✔ bez chyb v konzoli');
} finally {
  await browser.close();
}
