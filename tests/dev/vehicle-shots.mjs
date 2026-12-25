// Kontrolní snímky modelů vozidel (C4a): tramvaj článková a dvojice krátkých, autobus, trolejbus, lanovka, přívoz
// zblízka (LOD0) i z dálky (LOD1), vyhlídkové letadlo, člun, šlapadlo, kolo a koloběžka (zaparkované i v jízdě).
// Poledne a jasno, vůz MHD se pro snímek zastaví. Vypíše draw cally a trojúhelníky hlavního průchodu a úroveň LOD
// vozu; na konci chyby z konzole.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/vehicle-shots.mjs --out=test-results/vehicles [--only=tram,bus,plane]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const out = arg('out') ?? 'test-results/vehicles';
const only = arg('only')?.split(',');
const want = (n) => !only || only.some((o) => n.startsWith(o));
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForTimeout(1500);
await page.evaluate(() => {
  const g = window.game;
  g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true); g.economy.money = 100000;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
});

const stats = () => page.evaluate(() => { const r = window.game.renderer.info.render; return `draw ${r.calls}, tris ${(r.triangles / 1000).toFixed(0)}k`; });
const settle = async (ms = 2500) => {
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 400); }, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(ms);
  await page.evaluate(() => { const w = window.game.city.weather; w.snowCover = 0; w.wet = 0; });
};

// ---------- MHD ----------
const TRANSIT = [
  ['tram-articulated', 'tram', 'articulated'], ['tram-short', 'tram', 'short'], ['bus', 'bus'], ['trolleybus', 'trolleybus'],
  ['funicular', 'funicular'], ['ferry', 'ferry'],
];
for (const [name, kind, tram] of TRANSIT) {
  if (!want(name)) continue;
  const found = await page.evaluate(({ kind, tram }) => {
    const g = window.game, T = g.transitSys;
    // vůz aktivní linky, nejlépe v centru (blízko počátku)
    const cars = T.cars.filter((c) => c.kind === kind && (!tram || c.tram === tram) && (T.lineActive(c.line) || kind === 'funicular' || kind === 'ferry'));
    cars.sort((a, b) => Math.hypot(...a.line.track.sample(a.s).slice(0, 2)) - Math.hypot(...b.line.track.sample(b.s).slice(0, 2)));
    const car = cars[0];
    if (!car) return null;
    car.dwell = 600; car.speed = 0;
    window.__car = car;
    const [x, z] = car.line.track.sample(Math.max(0, car.s - car.partLen / 2));
    g.player.spawn(x, z, 0);
    g.player.setVisible(false);
    return { line: car.line.route.short, len: car.length };
  }, { kind, tram });
  if (!found) { console.log(`${name}: vůz nenalezen`); continue; }
  for (const [tag, dist, pitch, side] of [['near', 15, 0.15, 0.85], ['far', 230, 0.45, 0.6]]) {
    await page.evaluate(({ dist, pitch, side, tag }) => {
      // zblízka míří na místo kousek za čelem (celé čelo a bok v záběru), z dálky na střed soupravy
      const g = window.game, car = window.__car;
      const [x, z, h] = car.line.track.sample(Math.max(0, car.s - (tag === 'near' ? Math.min(6, car.partLen / 3) : car.length / 2)));
      g.player.spawn(x, z, 0);
      g.player.setVisible(false);
      g.rig.setMode(dist, 1.7, false);
      g.rig.yaw = h + Math.PI + side; g.rig.pitch = pitch; g.rig.snap();
    }, { dist, pitch, side, tag });
    await settle(tag === 'far' ? 3500 : 2500);
    await page.evaluate(({ dist }) => { const g = window.game; g.rig.distance = dist; }, { dist });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${name}-${tag}.png` });
    const lod = await page.evaluate(() => {
      const g = window.game, T = g.transitSys, car = window.__car, b = T.bodyOf.get(car.mesh);
      return b ? (b.batch.mesh.getGeometryIdAt(b.id) === b.g[0] ? 0 : 1) : '?';
    });
    console.log(`${name} ${found.line} (${found.len} m) ${tag}: LOD${lod}, ${await stats()}`);
  }
  await page.evaluate(() => { const c = window.__car; c.dwell = 1; window.game.player.setVisible(true); });
}

// ---------- vozidla hráče ----------
await page.evaluate(() => window.game.rig.setMode(6, 1.7, false));
for (const kind of ['plane', 'boat', 'paddle', 'ebike', 'escooter']) {
  if (!want(kind)) continue;
  const ok = await page.evaluate((kind) => {
    const g = window.game;
    const v = g.vehicles.vehicles.find((v) => v.kind === kind);
    if (!v) return false;
    window.__veh = v;
    g.player.setVisible(true);
    g.player.spawn(v.pos.x + 3, v.pos.z + 3, 0);
    return true;
  }, kind);
  if (!ok) { console.log(`${kind}: nenalezeno`); continue; }
  const dist = kind === 'plane' ? 14 : kind === 'boat' ? 12 : 5;
  for (const tag of ['parked', 'ride']) {
    await page.evaluate(({ tag, dist }) => {
      const g = window.game, v = window.__veh;
      if (tag === 'ride') { g.player.spawn(v.pos.x + 2, v.pos.z); g.vehicles.enter(v); }
      g.rig.setMode(dist, 1.2, false);
      g.rig.yaw = v.heading + Math.PI + 0.8; g.rig.pitch = 0.25;
      g.rig.target.set(v.pos.x, v.pos.y + 0.5, v.pos.z); g.rig.snap();
    }, { tag, dist });
    await settle(2000);
    await page.screenshot({ path: `${out}/${kind}-${tag}.png` });
    console.log(`${kind} ${tag}: ${await stats()}`);
  }
  await page.evaluate(() => { const g = window.game, v = window.__veh; v.speed = 0; g.vehicles.tryExit(); });
  await page.waitForTimeout(300);
}

// ---------- souhrn: rozložení úrovní detailu vozů MHD v okolí Staroměstského náměstí ----------
const sum = await page.evaluate(() => {
  const g = window.game, T = g.transitSys;
  g.player.spawn(0, 0, 0);
  let lod0 = 0, lod1 = 0;
  for (const [node, b] of T.bodyOf) if (node.visible) { if (b.batch.mesh.getGeometryIdAt(b.id) === b.g[0] && b.g[0] !== b.g[1]) lod0++; else lod1++; }
  return { lod0, lod1, kinds: T.cars.reduce((m, c) => ((m[c.tram ?? c.kind] = (m[c.tram ?? c.kind] ?? 0) + 1), m), {}) };
});
console.log('vozy MHD:', JSON.stringify(sum));
if (errors.length) console.log('chyby:\n  ' + errors.join('\n  '));
else console.log('bez chyb v konzoli');
await browser.close();
