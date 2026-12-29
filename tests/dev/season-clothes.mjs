// Oblečení lidí podle teploty ve hře: chodci, sedící a fronta v 0, 10 a 25 °C, skok z června do prosince a ochlazení za běhu.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/season-clothes.mjs [výstupní složka] [--measure: jen měření bez kontrol]
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2]?.startsWith('--') ? undefined : process.argv[2], measure = process.argv.includes('--measure');
const dir = out ?? 'test-results/season-clothes';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await fixClock(page, [2026, 12, 10]);
await page.goto(new URL('/?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href, { waitUntil: 'domcontentloaded', timeout: 240000 });
await checkRenderer(page); await startGame(page, { buttonTimeout: 240000 });
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : measure ? '–' : '✗'} ${text}`); if (!ok && !measure) failed = true; };
await page.addStyleTag({ content: '#hud, #minimap, #hud-prompt, #hud-notify, #first-start, .hud { visibility: hidden !important; }' });
// Staroměstské náměstí, pohled na orloj a Týn; počasí a teplota pevné
const scene = (date, hour, temp, fresh) => page.evaluate(({ date, hour, temp, fresh }) => {
  const g = window.game, w = g.city.weather;
  g.city.realWeather = false; g.time.setDate(...date); g.time.seconds = hour * 3600; w.force('clear', 999, true); w.snowCover = w.wet = 0;
  Object.defineProperty(w, 'temp', { configurable: true, enumerable: true, get: () => temp, set() {} });
  g.peds.density = 1.6; g.peds.densityLimit = 180;
  if (!g.__placed) { g.player.spawn(-18, 14, 0.4); g.rig.yaw = 0.4; g.rig.pitch = 0.12; g.rig.snap(); g.player.avatar.root.visible = false; g.__placed = true; }
  // jako právě spuštěná hra: nikdo, kdo by si pamatoval jiné počasí
  if (fresh) { g.peds.retainPeds(() => false); g.seated.clear(); g.queues.group.clear(); g.queues.members = []; g.queues.from = undefined; }
}, { date, hour, temp, fresh });
const count = () => page.evaluate(() => {
  const g = window.game, sum = (list) => {
    const n = (f) => list.filter((p) => f(p.look.outfit)).length;
    return { lidi: list.length, bunda: n((o) => o.top === 'jacket' || o.top === 'coat'), kalhoty: n((o) => o.bottom === 'trousers'), cepice: n((o) => o.winter), kratke: n((o) => o.bottom === 'shorts' || o.bottom === 'dress') };
  };
  const vypravy = g.peds.tours.visible;
  // reserved jen snižuje cíl chodců. Skuteční lidé trhu jsou sloty u stánků, které nepatří chodcům, sedícím, frontě ani výpravám.
  const known = new Set();
  for (const p of g.peds.list) if (p.draw) known.add(p.draw.id);
  for (const p of g.seated.list) known.add(p.id);
  for (const p of g.queues.group.list) known.add(p.id);
  for (const p of vypravy) if (p.draw) known.add(p.draw.id);
  const site = g.landmarks.market, stalls = site?.shown() ? site.stalls : [];
  let trh = 0;
  const slots = g.people.slots;
  for (let id = 0; id < slots.cap; id++) {
    if (!slots.active[id] || known.has(id)) continue;
    if (stalls.some((s) => Math.hypot(slots.x[id] - s.x, slots.z[id] - s.z) < 4.5)) trh++;
  }
  return { chodci: sum(g.peds.list), sedici: sum(g.seated.list), fronta: sum(g.queues.group.list), vypravy: sum(vypravy), trh, reserved: g.peds.reserved,
    vsichni: sum([...g.peds.list, ...g.seated.list, ...g.queues.group.list, ...vypravy]) };
});
const sim = (s) => waitForSim(page, s, Math.max(30_000, (s) * 6000));
const pct = (c, k) => c.vsichni[k] / c.vsichni.lidi * 100;
const dav = (c) => c.vsichni.lidi + c.trh;
const DEC = [2026, 12, 10], OCT = [2026, 10, 10], JUN = [2026, 6, 15];
for (const [temp, date] of [[0, DEC], [10, OCT], [25, JUN]]) {
  await scene(date, 12, temp, true); await sim(14);
  const c = await count();
  console.log(`${temp} °C`, JSON.stringify(c));
  // 10. 12. v poledne: 71 chodců + 1 sedící + 2 ve frontě + výpravy 23 = 97. reserved 86 není dav.
  // Mez 97 je změřený prosincový dav ulice a výprav; říjen a červen mají víc. Chybějící trh pozná součet se skutečnými lidmi u stánků.
  check(c.vsichni.lidi >= 97, `${temp} °C: ${c.vsichni.lidi} chodců, sedících, fronty a výprav`);
  check(dav(c) >= 100, `${temp} °C: ${dav(c)} lidí (z toho trh ${c.trh}, reserved ${c.reserved})`);
  // outfit.winter znamená čepici nebo šálu, ne každou hlavu. 28. 12. 2026: generátor 92,2 % z 4000, hra bez výprav 91,9 %, s výpravami 95 %.
  // Mez 85 % je pod naměřenými 91,9 % a hlídá víc než dřívějších 75 %.
  if (temp === 0) check(pct(c, 'bunda') === 100 && pct(c, 'kratke') === 0 && pct(c, 'kalhoty') === 100 && pct(c, 'cepice') >= 85, `0 °C: bunda nebo kabát ${pct(c, 'bunda').toFixed(0)} %, čepice nebo šála ${pct(c, 'cepice').toFixed(0)} %`);
  if (temp === 10) check(pct(c, 'bunda') > 50 && pct(c, 'kratke') < 2, `10 °C: bunda nebo kabát ${pct(c, 'bunda').toFixed(0)} %`);
  if (temp === 25) check(pct(c, 'bunda') < 5, `25 °C: bunda nebo kabát ${pct(c, 'bunda').toFixed(0)} %`);
}
// skok z června do prosince: lidé z léta se převléknou hned
await scene(DEC, 12, 0, false); await sim(4);
const jump = await count();
console.log('červen → prosinec', JSON.stringify(jump));
check(pct(jump, 'bunda') === 100 && pct(jump, 'kalhoty') === 100 && pct(jump, 'cepice') >= 85, `po změně data má bundu nebo kabát ${pct(jump, 'bunda').toFixed(0)} %, čepici nebo šálu ${pct(jump, 'cepice').toFixed(0)} %`);
await page.screenshot({ path: `${dir}/prosinec-po-cervnu.png` });
// ochlazení bez skoku v čase: v záběru se nikdo nepřevlékne před očima
await scene(JUN, 12, 25, true);
const cool = await page.evaluate(async () => {
  const g = window.game, { outOfView } = await import('/src/people/wardrobe.ts').catch(() => ({ outOfView: null }));
  if (!outOfView) return null;
  const { needsRedress } = await import('/src/people/wardrobe.ts');
  const groups = () => [[g.peds.list, 'chodec'], [g.seated.list, 'sedící'], [g.queues.group.list, 'fronta']];
  const all = () => groups().flatMap(([list]) => list);
  const history = new WeakMap();
  let swapped = 0, shown = 0;
  // Od naplnění prázdné scény sleduj každý simulační snímek, i nově příchozí.
  const observe = (cooling) => {
    const outside = outOfView(g.camera), unseen = outOfView(g.camera, 0.4);
    for (const p of all()) {
      const h = history.get(p) ?? { born: g.simTime, seen: null, look: p.look };
      if (!outside(p.x, p.y, p.z)) h.seen = g.simTime;
      if (cooling && h.look !== p.look) {
        swapped++;
        if (!unseen(p.x, p.y, p.z)) shown++;
      }
      h.look = p.look;
      history.set(p, h);
    }
  };
  const wait = async (seconds, cooling = true) => {
    const end = g.simTime + seconds;
    while (g.simTime < end) { await g.waitSim(0); observe(cooling); }
  };
  observe(false);
  await wait(8, false);
  const looks = new Set(all()), start = g.simTime;
  Object.defineProperty(g.city.weather, 'temp', { configurable: true, enumerable: true, get: () => 0, set() {} });
  const unseen = outOfView(g.camera, 4);
  const leftNow = () => groups().flatMap(([list]) => list.filter((p) =>
    unseen(p.x, p.y, p.z) && ['tshirt', 'shirt'].includes(p.look.outfit.top)));
  const describe = (p) => {
    const h = history.get(p);
    return { seznam: groups().find(([list]) => list.includes(p))?.[1] ?? 'odešel', id: p.id, seed: p.seed,
      x: p.x, y: p.y, z: p.z, outfit: p.look.outfit, occasion: p.occasion, worn: p.worn,
      needsRedress: needsRedress(p.worn, g.peds.dress), missionHold: !!p.missionHold,
      favourStep: p.favourStep !== undefined, fall: !!p.fall, newSinceCooling: !looks.has(p),
      ageSeconds: g.simTime - h.born, lastSeenSinceCooling: h.seen === null ? null : h.seen - start,
      outside: unseen(p.x, p.y, p.z), nextTick: g.peds.timer };
  };
  await wait(3);
  while (leftNow().length && g.simTime - start < 8) { await g.waitSim(0); observe(true); }
  // Dalších osm sekund slouží jen k diagnostice stejných osob. Výsledek už nezměkčí.
  const pending = leftNow(), stuck = pending.map(describe);
  if (pending.length) await wait(8);
  const later = pending.map(describe);
  return { swapped, shown, left: stuck.length, stuck, later, kept: all().filter((p) => !unseen(p.x, p.y, p.z) && looks.has(p) && p.look.outfit.top === 'tshirt').length };
});
if (cool) {
  console.log('ochlazení z 25 na 0 °C', JSON.stringify(cool));
  if (cool.left) console.log('nepřevlečení mimo záběr', JSON.stringify(cool.stuck));
  check(cool.swapped > 20 && cool.shown === 0 && cool.left === 0, 'převlékli se jen lidé mimo záběr');
}
check(!errors.length, `bez chyb v konzoli (${errors.slice(0, 3).join(' | ')})`);
await browser.close();
process.exit(failed ? 1 : 0);
