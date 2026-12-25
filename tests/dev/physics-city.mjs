// Cena kolizí města pro fyziku (#1347): průjezd 72 km/h přes Vltavu a centrum, krok po 1/60 s bez kreslení, takže výsledek
// nezávisí na GPU. Měří se jen `physics.update` (stavba koliderů, krok Rapieru, přepis poloh), adresy se střídají.
// node tests/dev/physics-city.mjs [--runs=5] [--quality=medium] [--json=soubor] nazev=http://localhost:5174/ nazev2=http://localhost:5173/
// Bez adres porovná části a původní okno (`?physchunks=0`) na GAME_URL. U částí ověří i výšky a úklid koliderů.
import { writeFileSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const base = process.env.GAME_URL ?? 'http://localhost:5174/';
let targets = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]);
if (!targets.length) targets = [['casti', base], ['okno', base + '?physchunks=0']];
const RUNS = Number(arg('runs') ?? 5), quality = arg('quality') ?? 'medium';
const browser = await launchBrowser(), errors = [], pages = {};
for (const [name, href] of targets) {
  const page = pages[name] = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.setDefaultTimeout(0);
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(name + ': ' + m.text()); });
  const url = new URL(href); url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 300_000 });
  await page.waitForFunction(() => window.game.physics.ready);
  // smyčku hry zastavíme, dál krokujeme jen svět a fyziku
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
}
const drive = (page, route) => page.evaluate(async ([[x0, z0], [x1, z1]]) => {
  const g = window.game, p = g.player, ph = g.physics, times = [], modes = {}, dist = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(dist / 20 * 60);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const place = (x, z) => { p.pos.set(x, g.collision.groundAt(x, z).y, z); };
  place(x0, z0);
  for (let i = 0; i < 150; i++) { g.world.update(x0, z0, 50); await wait(10); }
  const off = [], spots = []; let most = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    place(x, z); g.world.update(x, z, 4);
    const a = performance.now(); ph.update(1 / 60, 2); times.push(performance.now() - a);
    const mode = ph.city?.stats.mode ?? 'main'; modes[mode] = (modes[mode] ?? 0) + 1;
    most = Math.max(most, ph.world.colliders.len());
    // jen zem: paprsek proti výškovým polím; město mezi body 3 m se liší i u původního okna, proto se srovnává s ním
    if (i % 20 === 0) {
      const hit = ph.world.castRay(new ph.R.Ray({ x, y: p.pos.y + 30, z }, { x: 0, y: -1, z: 0 }), 60, true, undefined, undefined, undefined, undefined, (c) => c.shapeType() === ph.R.ShapeType.HeightField);
      const e = hit ? Math.abs(30 - hit.timeOfImpact) : 99;
      off.push(e); if (e > 0.5) spots.push(`${mode} ${x.toFixed(0)};${z.toFixed(0)} ${e.toFixed(2)}`);
    }
    if (i % 4 === 0) await wait(0);
  }
  return { times, modes, off, spots, most, bodies: ph.stats.active };
}, route);
const ROUTES = { 'přes Vltavu': [[1090, -330], [-1275, 1450]], 'Staré a Nové Město': [[-250, -350], [750, 900]] };
const q = (a, k) => +(a[Math.min(a.length - 1, Math.floor(a.length * k))]).toFixed(3), out = {};
for (const [rname, route] of Object.entries(ROUTES)) {
  const all = Object.fromEntries(targets.map(([n]) => [n, []]));
  for (let r = 0; r <= RUNS; r++) for (const [name] of r % 2 ? [...targets].reverse() : targets) {
    const res = await drive(pages[name], route);
    if (r) all[name].push(res); // první průjezd zahřívá
  }
  out[rname] = Object.fromEntries(targets.map(([name]) => {
    const t = all[name].flatMap((x) => x.times).sort((a, b) => a - b), last = all[name].at(-1);
    return [name, { prumer: +(t.reduce((a, b) => a + b, 0) / t.length).toFixed(3), p50: q(t, 0.5), p95: q(t, 0.95), p99: q(t, 0.99), max: q(t, 1), pres_4ms: t.filter((x) => x > 4).length, snimku: t.length, rezimy: JSON.stringify(last.modes), kolideru: Math.max(...all[name].map((x) => x.most)), zem_p95_m: q(last.off.sort((a, b) => a - b), 0.95), zem_max_m: q(last.off, 1) }];
  }));
  console.log(`\n${rname} (ms na snímek)`); console.table(out[rname]);
  for (const [n] of targets) if (all[n].at(-1).spots.length) console.log('zem mimo o víc než 0,5 m', n, all[n].at(-1).spots.join(', '));
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(out, null, 1));
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
