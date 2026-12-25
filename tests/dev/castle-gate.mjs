// Vstup do I. nádvoří Hradu, Matyášova brána a průchody Hradem: průchod pěšky oběma směry a krajními poli, mříže a kouty u pilířů hráče zastaví,
// ale nezaseknou, a chodci ani strážní nestojí v kolizích. Použití: GAME_URL=http://localhost:5174/ node tests/dev/castle-gate.mjs
// --cast=nadvori|pruchody|chodci spustí jen jednu část, --cast=pruchody:0/2 jen každý druhý průchod (části na sobě nezávisí a mohou běžet souběžně).
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const [part, share] = (process.argv.find((a) => a.startsWith('--cast='))?.slice(7) ?? '').split(':'), [turn, of] = (share ?? '0/1').split('/').map(Number), runs = (name) => !part || part === name;
if ((part && !['nadvori', 'pruchody', 'chodci'].includes(part)) || !(of >= 1 && turn >= 0 && turn < of)) { console.error(`neplatné --cast=${part}:${share}`); process.exit(2); }
const T = soft ? 5 : 2, browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 320, height: 180 }, locale: 'cs-CZ' });
await fixClock(page);
const errs = [], fails = [];
collectDiagnostics(page, errs);
const ev = (fn, arg) => page.evaluate(fn, arg), waitSim = (s) => waitForSim(page, s, Math.max(20000, s * 6000) * T);
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
for (const [k, v] of [['title', '0'], ['quality', 'low']]) url.searchParams.set(k, v);
await page.goto(url.href);
await startGame(page, { buttonTimeout: 240000 * T });
await waitGameProgress(page, { timeout: 90000 * T });
await clearWeather(page);
await ev(async () => {
  const g = window.game, { GATE } = await import('/src/world/castle/courtyardModels.ts'), { FRAME } = await import('/src/world/castle/castlePlan.ts'), C = Math.cos(FRAME.a), S = Math.sin(FRAME.a);
  g.time.setDate(2026, 6, 20); g.time.seconds = 12 * 3600 + 300; g.city.weather.force('clear', 48, true);
  window.__gate = { GATE, world: ([u, v]) => [FRAME.x + u * C - v * S, FRAME.z + u * S + v * C], local: (x, z) => [(x - FRAME.x) * C + (z - FRAME.z) * S, (z - FRAME.z) * C - (x - FRAME.x) * S] };
});
const piers = await ev(() => window.__gate.GATE.piers.map((p) => p.p)), spans = await ev(() => window.__gate.GATE.spans);
/** bod ve středu pole i: t podél (0 a 1 = středy pilířů), d metrů do nádvoří (záporně na náměstí) */
const at = (i, t, d) => { const [a, b] = [piers[i], piers[i + 1]], x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y); return [a[0] + x * t + (y / l) * d, a[1] + y * t - (x / l) * d]; };
const spawn = async (p) => {
  await ev((p) => { const g = window.game, [x, z] = window.__gate.world(p); g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap(); }, p);
  await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 120000 * T });
  await waitSim(0.4);
};
/** chůze klávesou W k bodům v rámci Hradu, vrací konec a zda hráč došel */
const walk = async (pts, reach = 0.9) => {
  await page.keyboard.down('KeyW');
  let p, ok = true;
  for (const target of pts) {
    let best = Infinity, still = 0;
    for (;;) {
      p = await ev((t) => { const g = window.game, p = g.player.pos, [x, z] = window.__gate.world(t); g.rig.yaw = Math.atan2(x - p.x, z - p.z); return { at: window.__gate.local(p.x, p.z), d: Math.hypot(x - p.x, z - p.z) }; }, target);
      if (p.d < reach) break;
      if (p.d < best - 0.1) { best = p.d; still = 0; } else if (++still > 5) { ok = false; break; }
      await waitSim(0.3);
    }
    if (!ok) break;
  }
  await page.keyboard.up('KeyW');
  return { ok, info: p.at.map((v) => v.toFixed(1)).join(' ') };
};
const local = (x, z) => ev(([x, z]) => window.__gate.local(x, z), [x, z]);

// hlavní brána, I. nádvoří a Matyášova brána až na II. nádvoří, a zpět (pěšiny 26936954 a 26426943 z OSM)
const main = spans.indexOf('brana'), route = [at(main, 0.5, 3), await local(-1625, -258.8), await local(-1613.6, -266.2), await local(-1604, -271.4)];
if (runs('nadvori')) {
  await spawn(at(main, 0.5, -7));
  const there = await walk(route); check('hlavní a Matyášova brána dovnitř', there.ok, there.info);
  const back = await walk([...route.slice(0, 3).reverse(), at(main, 0.5, -7)]); check('hlavní a Matyášova brána ven', back.ok, back.info);
  for (const [i, kind] of spans.entries()) if (kind === 'vrata') { await spawn(at(i, 0.5, -4)); const r = await walk([at(i, 0.5, 3.5), at(i, 0.5, -4)]); check(`krajní vrata ${i}`, r.ok, r.info); }
  // mříže a kouty: naproti se nedojde, ale zpátky ano
  for (const [i, kind] of spans.entries()) for (const t of kind === 'mriz' ? [0.24, 0.5, 0.76] : [0.2, 0.8]) for (const side of kind === 'mriz' ? [-1, 1] : [1]) {
    const start = at(i, t, side * 3), goal = kind === 'mriz' ? at(i, t, -side * 3) : at(i, t < 0.5 ? 0 : 1, 0.6);
    await spawn(start);
    // cíl leží v pilíři nebo za mříží: hráč do kouta tlačí, dokud se nezastaví
    const into = await walk([goal], 0.3), out = await walk([start]);
    check(`${kind} ${i} v ${t} ze strany ${side}`, !into.ok && out.ok, `zastavení ${into.info}, návrat ${out.info}`);
  }
}
// všechny průchody Hradem oběma směry s kamerou za zády; uprostřed boční stěna hráče zastaví a pustí zpět
const halls = await ev(async () => { const { palaceHalls } = await import('/src/world/castle/castleMesh.ts'); const { hallHalf } = await import('/src/world/castle/castlePassages.ts'); return palaceHalls().flatMap((h) => [{ way: h.way, a: h.ends[0].at, b: h.ends[1].at, half: hallHalf(h) }, ...h.doors.map(([p, q], i) => ({ way: `${h.way}, vchod ${i + 1}`, a: p.at, b: q.at, door: true }))]); });
for (const { way, a, b, half: room, door } of runs('pruchody') ? halls.filter((_, i) => i % of === turn) : []) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], on = (t, off = 0) => [a[0] + d[0] * t - d[1] * off, a[1] + d[1] * t + d[0] * off];
  await spawn(on(0));
  // obraz začíná až blízkou rovinou před kamerou (cameraArmLimit): ta musí zůstat uvnitř chodby, sama kamera smí být až 0,18 m za zdí
  await ev(([a, d, l, room]) => { const g = window.game, G = window.__gate; G.bad = []; clearInterval(G.timer); G.timer = setInterval(() => {
    const e = g.camera.matrixWorld.elements, near = g.camera.near, [u, v] = G.local(g.camera.position.x - e[8] * near, g.camera.position.z - e[10] * near), t = (u - a[0]) * d[0] + (v - a[1]) * d[1], off = (v - a[1]) * d[0] - (u - a[0]) * d[1];
    if (t > 0.5 && t < l - 0.5 && Math.abs(off) > room) G.bad.push(`${t.toFixed(1)}/${off.toFixed(2)}`);
  }, 40); }, [a, d, l, room ?? 20]);
  // vchody vedle oblouku ústí do téže prostory, boční stěny ověřuje průchod středem
  if (door) { const go = await walk([on(l)]), home = await walk([on(0)]); await ev(() => clearInterval(window.__gate.timer)); check(`průchod ${way}`, go.ok && home.ok, `tam ${go.info}, zpět ${home.info}`); continue; }
  const go = await walk([on(l)]), half = await walk([on(l / 2)]), side = await walk([on(l / 2, room + 1.6)], 1.4), other = await walk([on(l / 2, -room - 1.6)], 1.4), home = await walk([on(l / 2), on(0)]);
  const bad = await ev(() => { clearInterval(window.__gate.timer); return window.__gate.bad; });
  check(`průchod ${way}`, go.ok && half.ok && !side.ok && !other.ok && home.ok, `tam ${go.info}, boky ${side.info} | ${other.info}, zpět ${home.info}`);
  check(`kamera v průchodu ${way}`, !bad.length, bad.slice(0, 4).join(' '));
}
if (runs('chodci')) {
  // chodci a strážní: minuta provozu, nikdo v zábraně ani dlouhodobě na místě u ní
  await spawn(at(main, 0.5, -9));
  const seen = await ev(async () => {
    const g = window.game, G = window.__gate, [cx, cz] = G.world([-174, 51]), last = new Map(), stuck = new Set(), inside = new Set(); let n = 0;
    for (let s = 0; s < 20; s++) {
      await g.waitSim(3);
      for (const q of g.city.peds.list) {
        if (Math.hypot(q.x - cx, q.z - cz) > 32) continue;
        n++;
        const hit = g.collision.resolve(q.x, q.z, 0.12, q.y, 1.4).hit, near = g.collision.resolve(q.x, q.z, 0.6, q.y, 1.4).hit;
        if (hit) inside.add(q);
        const l = last.get(q); if (l && near && Math.hypot(q.x - l.x, q.z - l.z) < 0.3) { if (s - l.s >= 7) stuck.add(q); } else last.set(q, { x: q.x, z: q.z, s });
      }
    }
    const list = (set) => [...set].map((q) => G.local(q.x, q.z).map((v) => v.toFixed(1)).join(' '));
    return { n: n / 20, inside: list(inside), stuck: list(stuck) };
  });
  check('chodci u brány', seen.n > 0 && !seen.inside.length && !seen.stuck.length, `průměrně ${seen.n.toFixed(1)}, v zábraně [${seen.inside}], bez pohybu [${seen.stuck}]`);
}
check('bez chyb v konzoli', !errs.length, errs.slice(0, 5).join(' | '));
await browser.close();
if (fails.length) { console.log('selhalo:', fails.join(', ')); process.exit(1); }
