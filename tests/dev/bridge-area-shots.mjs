// Kontrolní snímky okolí Karlova mostu (Malá Strana, Kampa) a Starého Města (filtr sm-): A/B záběry pro doladění
// věrnosti proti fotografiím (docs/VISUALS.md).
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/bridge-area-shots.mjs [výstupní složka] [filtr]
//   PW_SWIFTSHADER=1 → softwarové WebGL (cloud); jinak Chrome s GPU
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/bridge-area';
const only = process.argv[3];
mkdirSync(out, { recursive: true });
const T = soft ? 4 : 1;
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', (e) => errs.push(e.message));
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
await page.evaluate(() => { const g = window.game; g.hud.notify = () => {}; g.time.setDate(2026, 6, 15); g.time.paused = true; const w = g.city.weather; w.force('clear', 48, true); w.snowCover = 0; w.wet = 0; });
await page.waitForTimeout(1500 * T);
const ev = (fn, arg) => page.evaluate(fn, arg);

// [název, hodina, kamera x, z, cíl x, z, pitch, vzdálenost kamery]; lokální souřadnice (x = východ, z = jih)
// ulice Na Kampě pod mostem (-923, 66), Novotného lávka (-600, 241)
// věže: Malostranská mostecká (-1034, 21), Juditina (-1034, 40), Staroměstská mostecká (-551, 148), zvonice sv. Mikuláše (-1265, -38)
const VIEWS = [
  ['bridge-west', 13, -850, 86, -1034, 30, -0.06, 8],
  ['bridge-west-far', 13, -700, 115, -1034, 30, -0.03, 8],
  ['mostecka-towers', 13, -1140, 4, -1034, 28, -0.22, 6],
  ['mostecka-west', 13, -1062, 24, -1200, -5, -0.1, 6],
  ['malostranske-nam', 13, -1225, -25, -1293, -52, -0.3, 6],
  ['na-kampe', 13, -916, 100, -923, 60, -0.12, 6],
  ['na-kampe-lipy', 13, -916, 84, -903, 160, -0.12, 6],
  ['novotneho-lavka', 13, -600, 241, -1034, 21, -0.02, 5],
  ['aerial-kampa', 13, -760, 140, -1050, 20, 0.45, 220],
  ['night-bridge-west', 21.5, -850, 86, -1034, 30, -0.06, 8],
  ['night-novotneho-lavka', 21.5, -600, 241, -1034, 21, -0.02, 5],
  ['night-na-kampe', 21.5, -916, 100, -923, 60, -0.12, 6],
  // Staré Město: orloj (-37, 56), Týn (104, -31), Hus (-12, -26), sv. Mikuláš (-120, -85), Prašná brána (444, 44),
  // Klementinum (-349, 128), Křižovnické náměstí (plocha OSM 27589421, střed -510, 145), jižní strana náměstí se štíty (55, 50)
  ['sm-namesti-tyn', 13, -25, 45, 104, -31, -0.08, 6],
  ['sm-namesti-jih', 13, -12, -20, 30, 75, -0.1, 6],
  ['sm-celetna', 13, 250, 40, 444, 44, -0.08, 6],
  ['sm-stity', 13, 25, 10, 55, 50, 0.05, 6],
  ['sm-stity-shora', 13, 15, 5, 50, 55, 0.35, 45],
  ['sm-krizovnicke', 13, -497, 152, -551, 148, -0.12, 6],
  ['sm-aerial', 13, -20, 30, 100, -30, 0.5, 160],
  ['night-sm-namesti-tyn', 21.5, -25, 45, 104, -31, -0.08, 6],
  // podloubí: Týnská škola a U Bílého jednorožce (cesta 45, -21 → 57, 15), jižní strana pod radnicí (-14, 68 → -43, 110), fasády k západu
  ['sm-podloubi-tyn', 13, 25, 0, 52, -3, -0.05, 5],
  ['sm-podloubi-jih', 13, -62, 78, -26, 92, -0.05, 6],
  ['sm-podloubi-uvnitr', 13, -38, 102, -16, 71, 0.05, 2.5],
  ['night-sm-podloubi-tyn', 21.5, 25, 0, 52, -3, -0.05, 5],
  // fasády zblízka: jižní strana náměstí (Štorchův dům 56, 31), U Minuty (-98, 74), Mostecká, Celetná, Nerudova
  ['fas-storch', 13, 30, 22, 56, 40, -0.25, 4],
  ['fas-jih', 13, 14, 32, 34, 66, -0.25, 4],
  ['fas-minuta', 13, -62, 70, -90, 84, -0.25, 4],
  ['fas-sgrafito', 13, -78, 80, -92, 84, -0.35, 2.5],
  ['fas-malby', 13, 48, 17, 52, 32, -0.35, 2.5],
  ['fas-schwarzenberg', 13, -1775, -215, -1800, -185, -0.3, 4],
  ['fas-mostecka', 13, -1110, 14, -1150, -14, -0.25, 4],
  ['fas-celetna', 13, 200, 36, 240, 22, -0.2, 4],
  ['fas-nerudova', 13, -1440, -118, -1500, -119, -0.2, 4],
  ['night-fas-jih', 21.5, 14, 32, 34, 66, -0.25, 4],
];

for (const [name, h, x, z, tx, tz, pitch, dist] of VIEWS) {
  if (only === 'underdeck') continue;
  if (only && !name.includes(only)) continue;
  await ev(([h, x, z, yaw, pitch, dist]) => {
    const g = window.game;
    g.time.seconds = h * 3600;
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
    g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [h, x, z, Math.atan2(tx - x, tz - z), pitch, dist]);
  await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 120000 }).catch(() => {});
  await ev((s) => window.game.waitSim(s), 2);
  await ev(() => { document.getElementById('hud-notify').innerHTML = ''; });
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 85 });
  console.log('✓', name, JSON.stringify(await ev(() => window.game.player.pos.toArray().map((v) => Math.round(v * 10) / 10))));
}

// Podhledy pražských mostů: stejný výběr konstrukčního pole pro A/B, z hladiny,
// z dolní hrany břehu a z úrovně očí na břehu. Pozice se odvozují od skutečné osy
// vykreslené mostovky, nikoli od kamery hráče nebo pevných souřadnic v kódu.
const UNDERDECK_BRIDGES = [
  'Hlávkův most', 'Štefánikův most', 'Čechův most', 'Mánesův most',
  'most Legií', 'Jiráskův most', 'Palackého most',
];
const underdeckViews = await ev((names) => {
  const g = window.game, T = g.terrain, br = g.collision.bridges;
  const result = [];
  for (const bridge of names) {
    let span = null;
    for (const line of br.named.filter((q) => q.name === bridge)) {
      for (let i = 0; i + 3 < line.pts.length; i += 2) {
        const ax = line.pts[i], az = line.pts[i + 1], bx = line.pts[i + 2], bz = line.pts[i + 3];
        const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz), x = (ax + bx) / 2, z = (az + bz) / 2;
        if (length < 4 || !T.isWater(x, z) || !br.deckAt(x, z)) continue;
        if (!span || length > span.length) span = { x, z, ux: dx / length, uz: dz / length, length };
      }
    }
    if (!span) throw new Error(`Chybí pojmenovaná mostovka nad vodou: ${bridge}`);
    const level = T.waterLevelAt(span.x, span.z), deck = br.deckAt(span.x, span.z);
    const banks = [];
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 12) {
      const dx = Math.cos(angle), dz = Math.sin(angle);
      for (let distance = 8; distance <= 340; distance += 1) {
        const x = span.x + dx * distance, z = span.z + dz * distance;
        const ground = T.heightAt(x, z);
        if (!T.isWater(x, z) && ground > level + 0.15 && ground < deck - 0.8) {
          banks.push({ x, z, ground, distance, dx, dz });
          break;
        }
      }
    }
    banks.sort((a, b) => a.distance - b.distance);
    if (!banks.length) {
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 12) for (let distance = 8; distance <= 340; distance += 1) {
        const dx = Math.cos(angle), dz = Math.sin(angle), x = span.x + dx * distance, z = span.z + dz * distance;
        const ground = T.heightAt(x, z);
        if (!T.isWater(x, z) && ground > level + 0.15 && ground < deck - 0.8)
          banks.push({ x, z, ground, distance, dx, dz });
        if (banks.length) break;
      }
      banks.sort((a, b) => a.distance - b.distance);
    }
    if (!banks.length) throw new Error(`Chybí břehová kamera pro most: ${bridge}`);
    const bank = banks[0];
    const target = { x: span.x, z: span.z, y: Math.min(deck - 1.8, level + 7.1) };
    const acrossX = -span.uz, acrossZ = span.ux;
    const waterCamera = { x: span.x + acrossX * 18, z: span.z + acrossZ * 18, y: level + 1.8 };
    // Dolní kamera je u okraje břehu, horní o čtyři metry dál po ose na bezpečné zemi.
    const quay = { x: bank.x, z: bank.z, y: bank.ground + 0.85 };
    let eye = { x: bank.x + bank.dx * 8, z: bank.z + bank.dz * 8 };
    eye.y = T.heightAt(eye.x, eye.z) + 1.65;
    for (const [kind, camera] of [['hladina', waterCamera], ['naplavka', quay], ['nabrezni', eye]]) {
      result.push({ bridge, kind, camera, target, center: { x: span.x, z: span.z }, axis: { x: span.ux, z: span.uz },
        spanLength: span.length, bankDistance: bank.distance });
    }
  }
  return result;
}, UNDERDECK_BRIDGES);

const underdeckChecks = await ev(async (views) => {
  const { Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
  const { bridgeUnderdeckProfile, spanIntervals } = await import('/src/world/bridgeUnderdeck.ts');
  const g = window.game, br = g.collision.bridges, ray = new Raycaster();
  // Palackého most má zaměřené pilíře, průjezd hlídá tests/unit/palackehoBridge.test.ts.
  const generated = new Set(['Štefánikův most', 'Jiráskův most']);
  const names = new Set(views.filter((view) => generated.has(view.bridge)).map((view) => view.bridge));
  return [...names].map((bridge) => {
    const profile = bridgeUnderdeckProfile(bridge);
    let best = null;
    for (const line of br.named.filter((q) => q.name === bridge)) {
      for (let i = 0; i + 3 < line.pts.length; i += 2) {
        const ax = line.pts[i], az = line.pts[i + 1], bx = line.pts[i + 2], bz = line.pts[i + 3];
        const length = Math.hypot(bx - ax, bz - az), x = (ax + bx) / 2, z = (az + bz) / 2;
        if (length > (best?.length ?? 0) && g.terrain.isWater(x, z))
          best = { ax, az, ux: (bx - ax) / length, uz: (bz - az) / length, length };
      }
    }
    if (!profile || !best) return { bridge, fields: 0, minClearance: null, boatBlocked: true };
    let minClearance = Infinity, fields = 0, boatBlocked = false;
    let lo = Infinity, hi = -Infinity;
    for (const line of br.named.filter((q) => q.name === bridge)) for (let i = 0; i + 1 < line.pts.length; i += 2) {
      const s = (line.pts[i] - best.ax) * best.ux + (line.pts[i + 1] - best.az) * best.uz;
      lo = Math.min(lo, s); hi = Math.max(hi, s);
    }
    const physicalLength = Math.min(profile.bridgeLength ?? hi - lo, hi - lo);
    const start = lo + ((hi - lo) - physicalLength) / 2;
    const spans = profile.spans ?? Array.from({ length: profile.spanCount }, () => physicalLength / profile.spanCount);
    for (const [a, b] of spanIntervals(physicalLength, spans)) {
      const station = start + (a + b) / 2;
      const x = best.ax + best.ux * station, z = best.az + best.uz * station;
      if (!g.terrain.isWater(x, z)) continue;
      const level = g.terrain.waterLevelAt(x, z), deck = br.deckAt(x, z);
      if (deck === null) { boatBlocked = true; continue; }
      br.updateVisibility(new Vector3(x, deck, z));
      ray.set(new Vector3(x, level + 0.2, z), new Vector3(0, 1, 0));
      ray.far = Math.max(20, deck - level + 3);
      const hit = ray.intersectObject(br.group, true).find((item) => item.point.y > level + 0.3 && item.point.y < deck - 0.8);
      const clearance = hit ? hit.point.y - level : 0;
      fields++;
      minClearance = Math.min(minClearance, clearance);
      if (g.collision.hitsBridgeNavigation(x, z, 1.8, level, 3.4) || clearance < 3.4) boatBlocked = true;
    }
    return { bridge, fields, minClearance: Number.isFinite(minClearance) ? minClearance : null, boatBlocked };
  });
}, underdeckViews);
if (!process.env.BRIDGE_REFERENCE) for (const check of underdeckChecks) {
  if (check.fields === 0 || check.minClearance === null || check.minClearance < 3.4 || check.boatBlocked)
    throw new Error(`Neplatný podhled či plavební průchod ${check.bridge}: ${JSON.stringify(check)}`);
}
console.log('Kontrola polí a plavebního průchodu:', underdeckChecks.map(({ bridge, fields, minClearance }) =>
  `${bridge} ${fields} polí, ${minClearance?.toFixed(2) ?? '—'} m`).join(' · '));

for (const view of underdeckViews) {
  const slug = view.bridge.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (only && only !== 'underdeck' && !slug.includes(only)) continue;
  const name = `underdeck-${slug}-${view.kind}`;
  await ev(({ camera, target }) => {
    const g = window.game;
    g.player.spawn(camera.x, camera.z, 0);
    g.rig.update = () => {
      g.camera.position.set(camera.x, camera.y, camera.z);
      g.camera.lookAt(target.x, target.y, target.z);
    };
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => { e.style.visibility = 'hidden'; });
  }, view);
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading;
  }, null, { timeout: 120000 }).catch(() => {});
  await ev((s) => window.game.waitSim(s), 0.5);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
  console.log('✓', name, 'břeh', Math.round(view.bankDistance), 'm');
}
await ev(() => { delete window.game.rig.update; window.game.player.avatar.root.visible = true; });
console.log(errs.length ? '✗ chyby:\n  ' + errs.slice(0, 5).join('\n  ') : '✓ bez chyb v konzoli');
await b.close();
if (errs.length) process.exit(1);
