// Sochařská výzdoba a osvětlení Čechova, Mánesova mostu a mostu Legií (#215).
// OSM polohy, LandmarkBatches/LOD, paty sloupů, noční světla a konzole.
// Použití: GAME_URL=http://localhost:5190/ node tests/dev/bridges-215.mjs
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const T = soft ? 5 : 1;
const browser = await launchBrowser();
console.log('prohlížeč:', browser.version());
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5190/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 * T });
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = ms => page.waitForTimeout(ms * T);
const checks = [];
const check = (name, ok, info = '') => {
  console.log(`${ok ? '✔' : '✘'} ${name}${info ? `: ${info}` : ''}`);
  checks.push({ name, ok });
};

await ev(() => {
  const g = window.game;
  g.hud.notify = () => {};
  g.city.weather.force('clear', 48, true);
  g.time.setDate(2026, 6, 15);
  g.time.seconds = 13 * 3600;
  g.time.paused = true;
});

const counts = await ev(() => {
  const g = window.game, d = g.landmarks.bridgeLampDecorations, entries = g.landmarks.bridgeLampEntries;
  const count = design => d.filter(p => p.design === design).length;
  return {
    cech: count('cech'), legii: count('legii'), manes: count('manes'),
    models: entries.length, lods: entries.map(e => e.levels),
    sharedBatch: entries.every(e => e.slots.flatMap(s => s.inst).filter(Boolean).every(li => li.batch === g.bridges.landmarkBatch)),
  };
});
// Identity matrices are checked separately via Three.js to avoid coupling the page's global namespace.
const matrices = await ev(async () => {
  const { Matrix4 } = await import('/node_modules/three/build/three.module.js');
  return window.game.landmarks.bridgeLampEntries.every(e => e.slots.flatMap(s => s.inst).filter(Boolean).every(li =>
    li.batch.mesh.getMatrixAt(li.id, new Matrix4()).equals(new Matrix4())));
});
check('lampy převzaté z mostních poloh OSM', counts.cech === 6 && counts.legii === 16 && counts.manes === 10,
  `Čechův ${counts.cech}, Legií ${counts.legii}, Mánesův ${counts.manes}`);
check('kandelábry v existující dávce památek se třemi LOD', counts.models === 22 && counts.lods.every(n => n === 3), `${counts.models} modelů`);
check('geometrie sdílí existující dávku mostů', counts.sharedBatch);
check('statické díly mají jednotkovou matici', matrices);

const collision = await ev(() => {
  const g = window.game, lamps = g.landmarks.bridgeLampDecorations;
  return lamps.map(p => {
    // Legií stojí na 1,24m kamenné patce; ostatní kotví přímo u chodníku/parapetu.
    const y = p.design === 'legii' ? p.y - 0.9 : p.y + 0.12;
    return { design: p.design, hit: g.collision.resolve(p.x, p.z, 0.35, y, 1.4).hit };
  });
});
check('pata každého sloupu překáží chodci, nikoli celý stožár', collision.length === 32 && collision.every(p => p.hit),
  `${collision.filter(p => p.hit).length}/${collision.length}`);

// Vynucený LOD ověřuje, že všechny úrovně skutečně existují v LandmarkBatches.
const lod = await ev(() => {
  const g = window.game, l = g.landmarks;
  const counts = [];
  for (let level = 0; level < 3; level++) {
    l.forceLod = level;
    l.updateLod(g.camera.position, 1);
    counts.push(l.bridgeLampEntries.filter(e => e.level === level).length);
  }
  l.forceLod = null;
  return counts;
});
check('přepínání LOD0/LOD1/LOD2', lod.every(n => n === 22), lod.join('/'));

const nightViews = [
  ['Čechův', 50.0930, 14.4169],
  ['Mánesův', 50.0895, 14.4128],
  ['Legií', 50.0813, 14.4101],
];
for (const [name, lat, lon] of nightViews) {
  const lamp = await ev(async ({ lat, lon }) => {
    const { toLocal } = await import('/src/geo/proj.ts');
    const g = window.game, [x, z] = toLocal(lat, lon), p = g.player;
    p.spawn(x, z, 0);
    g.rig.target.copy(p.pos); g.rig.snap();
    g.time.seconds = 23 * 3600;
    return true;
  }, { lat, lon });
  await page.waitForFunction(() => window.game.city.lamps.on.value > 0.5, null, { timeout: 30_000 * T });
  await wait(1400);
  const state = await ev(() => {
    const g = window.game, p = g.player.pos, nearby = g.city.lamps.index.query(p.x, p.z, 80);
    return { on: g.city.lamps.on.value, glow: g.city.lamps.stats.glow,
      fixed: nearby.filter(l => l.bridge && l.head !== undefined),
      lit: nearby.filter(l => l.bridge && l.head !== undefined && l.light.fan).length };
  });
  check(`${name}: lampLight v noci`, lamp && state.on > 0.5 && state.glow > 0 && state.fixed.length > 0 && state.lit > 0,
    `${state.fixed.length} pevných lamp, ${state.lit} s vějířem světla`);
}

check('bez chyb v konzoli', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
if (checks.some(c => !c.ok)) process.exit(1);
