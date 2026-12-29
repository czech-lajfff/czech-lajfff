// Detail střech IPR (#886): snímky A/B všech tří úrovní ze stejných pevných záběrů,
// trojúhelníky budov LOD0 a bloků LOD1 a přepnutí za běhu tam i zpět (bez nového načtení).
// Střední a vysoký detail kreslí totéž (stav před volbou), nízký méně. Kontroluje, že vyšší
// úroveň nekreslí méně než nižší, výměny IPR se nezdaří ani jednou a konzole je bez chyb.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/roof-detail.mjs --out=test-results/roof-detail [--only=petrin]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const out = arg('out') ?? 'test-results/roof-detail';
mkdirSync(out, { recursive: true });
const LEVELS = ['high', 'medium', 'low'];
// [jméno, lat, lon, yaw, pitch, výška oka nad terénem nebo letadla nad hladinou, letadlo]
const VIEWS = [
  // Malá Strana a Staré Město z Petřína: LOD0 blízko, LOD1 za řekou
  ['petrin', 50.0838, 14.3953, 2.14, 0.13, 18, false],
  // střechy Starého Města z Letné
  ['letna', 50.09393, 14.41625, 0.30, 0.14, 34, false],
  // střechy těsně kolem hráče: všechny tři úrovně stejné
  ['strechy-stare', 50.08760, 14.42280, 1.15, 0.42, 30, false],
  // průlet 250 m nad centrem
  ['let-250', 50.0975, 14.42, Math.PI, 0.35, 250, true],
];

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], failed = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
  if (m.type() === 'warning' && /IPR/.test(m.text())) failed.push(m.text());
});
await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await checkRenderer(page);
await startGame(page);
await page.waitForTimeout(1500);
await page.evaluate(() => {
  const g = window.game;
  g.time.paused = true; g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true);
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
});
await page.waitForFunction(() => window.game.world.stats.farMs > 0 && !window.game.world.lodPending, null, { timeout: 180_000 });

/** trojúhelníky viditelných budov: LOD0 dlaždice podle rozsahu kreslení, LOD1 podle viditelných instancí */
const buildingTris = () => page.evaluate(() => {
  const b = window.game.buildings;
  let lod0 = 0, lod1 = 0;
  for (const m of b.group.children) {
    if (!m.visible || !m.name.startsWith('btile:') || !m.geometry?.index) continue;
    lod0 += Math.min(m.geometry.index.count, m.geometry.drawRange.count) / 3;
  }
  const batch = b.lodGroup.children[0];
  if (batch?.visible) {
    for (let i = 0; i < batch.instanceCount; i++) {
      if (!batch.getVisibleAt(i)) continue;
      lod1 += batch.getGeometryRangeAt(batch.getGeometryIdAt(i)).count / 3;
    }
  }
  return { lod0: Math.round(lod0), lod1: Math.round(lod1) };
});

/** Výměny podle detailu běží po dlaždicích: čekat, až fronta i počty budov stojí. */
async function settle() {
  let last = '', stable = 0;
  for (let i = 0; i < 120 && stable < 4; i++) {
    await page.waitForTimeout(500);
    const ready = await page.evaluate(() => {
      const w = window.game.world;
      return !w.iprQueue.size && !w.lodPending && !w.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing;
    });
    const now = JSON.stringify(await buildingTris());
    stable = ready && now === last ? stable + 1 : 0;
    last = now;
  }
}

async function place([, lat, lon, yaw, pitch, eye, plane]) {
  const [x, z] = toLocal(lat, lon);
  await page.evaluate(({ x, z, yaw, pitch, eye, plane }) => {
    const g = window.game;
    if (g.vehicles.current && !plane) { const v = g.vehicles.current; v.airborne = false; v.vel.set(0, 0, 0); g.vehicles.tryExit(); }
    g.player.spawn(x, z, yaw);
    if (plane) {
      const v = g.vehicles.current ?? g.vehicles.vehicles.find((v) => v.kind === 'plane');
      if (!g.vehicles.current) { g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
      v.pos.set(x, eye, z); v.vel.set(0, 0, 0); v.airborne = true; v.throttle = 0;
    }
    g.rig.update = () => {
      if (plane) { const v = g.vehicles.current; if (v) { v.pos.set(x, eye, z); v.vel.set(0, 0, 0); } }
      const y = plane ? eye : g.terrain.heightAt(x, z) + eye;
      g.camera.position.set(x, y, z);
      g.camera.lookAt(x + Math.sin(yaw), y - Math.tan(pitch), z + Math.cos(yaw));
    };
  }, { x, z, yaw, pitch, eye, plane });
}

const setLevel = (level) => page.evaluate((roofDetail) => {
  const g = window.game;
  g.setSettings({ ...g.settings, roofDetail });
}, level);

const rows = [];
let ok = true;
for (const view of VIEWS) {
  const name = view[0];
  if (arg('only') && !arg('only').split(',').includes(name)) continue;
  await place(view);
  const tris = {};
  for (const level of LEVELS) {
    await setLevel(level);
    await settle();
    await page.evaluate(() => { const w = window.game.city.weather; w.snowCover = 0; w.wet = 0; });
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    await page.screenshot({ path: `${out}/${name}-${level}.png` });
    const info = await page.evaluate(() => { const r = window.game.renderer.info.render; return { calls: r.calls, tris: r.triangles }; });
    tris[level] = { ...(await buildingTris()), ...info };
    rows.push({ view: name, level, ...tris[level] });
    console.log(`${name} ${level}: budovy LOD0 ${tris[level].lod0}, LOD1 ${tris[level].lod1}; draw ${info.calls}, tris ${(info.tris / 1000).toFixed(0)}k`);
  }
  // Přepnutí zpět za běhu musí vrátit stejnou geometrii jako první průchod.
  await setLevel('high');
  await settle();
  await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
  const back = await buildingTris();
  const backCalls = await page.evaluate(() => window.game.renderer.info.render.calls);
  rows.push({ view: name, level: 'high-back', ...back, calls: backCalls });
  console.log(`${name} zpět high: budovy LOD0 ${back.lod0}, LOD1 ${back.lod1}; draw ${backCalls}`);
  const equal = tris.high.lod0 === tris.medium.lod0 && tris.high.lod1 === tris.medium.lod1;
  if (!equal) { ok = false; console.error(`${name}: střední detail se liší od vysokého.`); }
  const order = tris.high.lod0 >= tris.medium.lod0 && tris.medium.lod0 >= tris.low.lod0 &&
    tris.high.lod1 >= tris.medium.lod1 && tris.medium.lod1 >= tris.low.lod1;
  const same = back.lod0 === tris.high.lod0 && back.lod1 === tris.high.lod1;
  if (!order) { ok = false; console.error(`${name}: vyšší detail kreslí méně trojúhelníků budov než nižší.`); }
  if (!same) { ok = false; console.error(`${name}: návrat na vysoký detail nevrátil geometrii (${JSON.stringify(back)} vs. ${JSON.stringify(tris.high)}).`); }
  if (tris.high.calls !== tris.medium.calls || tris.medium.calls !== tris.low.calls) {
    console.log(`${name}: počet draw callů se mezi úrovněmi liší (${tris.high.calls}/${tris.medium.calls}/${tris.low.calls}), zkontrolovat.`);
  }
}
writeFileSync(`${out}/summary.json`, JSON.stringify(rows, null, 2));
await browser.close();
if (failed.length) { ok = false; console.error('Neúspěšné výměny IPR:', failed); }
if (errors.length) { ok = false; console.error('Chyby v konzoli:', errors); }
console.log(ok ? 'OK roof-detail' : 'FAIL roof-detail');
process.exit(ok ? 0 : 1);
