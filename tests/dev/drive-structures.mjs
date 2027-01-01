// Cílený průjezd Strahovského tunelu, Nuselského mostu a jižních mostů vlastním autem.
// Oba směry a oba pruhy; hlídá propad, náraz do neviditelné stěny, auto pod vozovkou a chyby v konzoli.
// GAME_URL=http://localhost:5173/ node tests/dev/drive-structures.mjs [výstup] [--only=nazev]
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { launchBrowser, scenarioUrl, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2]?.startsWith('--') ? 'test-results/drive-structures' : process.argv[2] ?? 'test-results/drive-structures';
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7)?.split(',').filter(Boolean);
mkdirSync(out, { recursive: true });

/** Konce staveb v místních metrech (x východ, z jih). Trasu dopočítá silniční graf. */
const STRUCTURES = [
  { id: 'strahov', name: 'Strahovský tunel', a: [-2889.4, 99.0], b: [-1674.0, 1621.0], ar: [-1655.4, 1620.0], br: [-2876.3, 96.3], tunnel: true },
  { id: 'mrazovka', name: 'Tunel Mrázovka', a: [-1661.2, 1818.8], b: [-1096.1, 2864.8], ar: [-1086.9, 2854.6], br: [-1640.2, 1822.4], tunnel: true },
  { id: 'nusle', name: 'Nuselský most', a: [637.0, 2142.0], b: [655.0, 2727.0], ar: [665.0, 2727.0], br: [653.0, 2141.0] },
  { id: 'palackeho', name: 'Palackého most', a: [-789.0, 1654.0], b: [-549.0, 1619.0], ar: [-536.0, 1604.0], br: [-791.0, 1646.0] },
  { id: 'jiraskuv', name: 'Jiráskův most', a: [-874.2, 1369.5], b: [-535.0, 1287.3] },
  { id: 'barrandov', name: 'Barrandovský most', a: [-1082.0, 5245.0], b: [-950.0, 5784.0], ar: [-936.0, 5773.0], br: [-1053.0, 5302.0] },
  { id: 'dvorecky', name: 'Dvorecký most', a: [-833, 4134], b: [-392, 4105] },
  // Konce mostů nad zářezem: `kraj` je bod 6 m za volným koncem [x, z, konec x, konec z, výška desky].
  { id: 'sporilov', name: 'Jižní spojka u Spořilovské', a: [4117.6, 4016.5], b: [3959, 4208], ar: [4012.4, 4183.7], br: [4127.5, 4031],
    kraj: [[4092.2, 4064.1, 4089, 4069.2, 42.02], [4043.1, 4132.3, 4046.1, 4127.6, 42.52], [4050.4, 4145.3, 4054.5, 4140.9, 43.09], [4101.2, 4078.1, 4098, 4083.2, 42.15]] },
  { id: 'jizni', name: 'Jižní spojka, konec 25923937', a: [2773.6, 5544.1], b: [2654.8, 5527.3], kraj: [[2708.2, 5535.8, 2714.1, 5536.7, 46.13]] },
  { id: 'vedlejsi', name: 'Silnice II. třídy, konec 863800710', a: [2460, -1756.5], b: [2648.5, -1753.8], kraj: [[2582.5, -1752.5, 2588.5, -1752.4, 3.81]] },
].filter((s) => !only?.length || only.includes(s.id) || only.some((id) => s.name.includes(id)));

const LANES = [-1.6, 1.6];

const browser = await launchBrowser({ longRun: true });
let page;
const errors = [];
const runs = [];
try {
page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
page.setDefaultTimeout(120_000 * T);
const waitSim = (s) => waitForSim(page, s, Math.max(10_000, s * 3_000) * T);
const note = (m) => { errors.push(m); console.log('CHYBA', m); };
page.on('pageerror', (e) => note(`${e.message}\n${e.stack?.split('\n').slice(0, 6).join('\n')}`));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID/.test(m.text())) note(m.text().slice(0, 400)); });
await page.goto(scenarioUrl(`${process.env.GAME_URL ?? 'http://localhost:5173/'}?quality=low`).href);
await startGame(page, { timeout: 600_000, buttonTimeout: 600_000 });
await waitGameProgress(page, { timeout: 300_000 });

await page.evaluate(() => {
  const g = window.game;
  g.onboarding.skip?.(); g.time.setDate(2026, 12, 15); g.city.weather.force('clear', 999, true); g.economy.money = 1e6;
  // Zkušební průjezd ignoruje přestupky, aby zákaz řízení po 12 bodech nezastavil další jízdy.
  g.roads.offences.update = () => {};
  g.vehicles.licenseBanActive = () => false;
});

await page.evaluate(async () => {
  const { routeProgress } = await import('/tests/lib/route-progress.mjs');
  const g = window.game, clamp = (v) => Math.max(-1, Math.min(1, v));
  const P = window.__pilot = {
    events: [], route: null, i: 0, lane: 0, slow: 0, prev: null, t: 0, below: 0, hit: 0, done: false, name: '',
    log(type, extra = {}) {
      const v = g.vehicles.current, p = v?.pos ?? g.player.pos;
      this.events.push({ type, name: this.name, t: +this.t.toFixed(1), at: [+p.x.toFixed(1), +p.y.toFixed(2), +p.z.toFixed(1)], ...extra });
    },
  };
  const release = () => { for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) g.input.setVirtual(k, 0); };
  P.release = release;
  function at(r, s) {
    let i = 0;
    while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++;
    const t = Math.max(0, Math.min(1, (s - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1))), a = 2 * i;
    return { x: r.points[a] + (r.points[a + 2] - r.points[a]) * t, z: r.points[a + 1] + (r.points[a + 3] - r.points[a + 1]) * t };
  }
  function drive(dt) {
    const v = g.vehicles.current;
    if (!v || !P.route || P.done) return release();
    P.t += dt;
    const r = P.route, speed = Math.abs(v.speed);
    const { s, off, index } = routeProgress(r, P.i, v.pos);
    P.i = index;
    if (P.prev) {
      const step = Math.hypot(v.pos.x - P.prev.x, v.pos.z - P.prev.z);
      const dy = v.pos.y - P.prev.y;
      P.minDy = Math.min(P.minDy, dy);
      P.maxDy = Math.max(P.maxDy, dy);
      if (step > Math.max(4, speed * dt * 3)) P.log('skok', { m: +step.toFixed(1) });
      if (Math.abs(dy) > 0.8 + step) P.log('skok-vysky', { m: +dy.toFixed(2) });
    }
    P.prev = { x: v.pos.x, y: v.pos.y, z: v.pos.z };
    const ground = g.collision.groundAt(v.pos.x, v.pos.z, v.pos.y, undefined, v.bore);
    const under = !!v.bore || !!r.underground?.has(P.i);
    const below = !under && ground.y - v.pos.y > 0.5;
    P.below = below || v.pos.y < -15 ? P.below + dt : 0;
    if (P.below > 0.4) { P.log('pod-zemi', { zem: +ground.y.toFixed(2), most: !!ground.bridge }); P.below = -20; }
    if (s > r.length - 10 || off > 28) { P.done = true; if (off > 28 && !P.offLogged) { P.offLogged = true; P.log('mimo-trasu', { m: +off.toFixed(0) }); } return release(); }

    const look = 5 + speed * 0.7, a = at(r, s + look), far = at(r, s + look + 18);
    const dirx = a.x - v.pos.x, dirz = a.z - v.pos.z, len = Math.hypot(dirx, dirz) || 1;
    const nx = dirz / len, nz = -dirx / len;
    const heading = Math.atan2(a.x + nx * P.lane - v.pos.x, a.z + nz * P.lane - v.pos.z);
    let err = Math.atan2(Math.sin(heading - v.heading), Math.cos(heading - v.heading));
    const bend = Math.atan2(far.x - a.x, far.z - a.z) - heading;
    const want = Math.max(3, 12 * (1 - Math.min(0.75, Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend))) + Math.abs(err) * 0.7)));
    g.input.setVirtual('KeyW', v.speed < want ? 1 : 0);
    g.input.setVirtual('KeyS', v.speed > want + 2 ? 0.7 : 0);
    g.input.setVirtual('KeyA', Math.max(0, clamp(err * 2))); g.input.setVirtual('KeyD', Math.max(0, clamp(-err * 2)));
    P.slow = speed < 0.5 ? P.slow + dt : 0;
    if (P.slow > 5) {
      const profil = [];
      for (let k = -2; k <= 10; k += 1) {
        const x = v.pos.x + Math.sin(v.heading) * k, z = v.pos.z + Math.cos(v.heading) * k;
        const atg = g.collision.groundAt(x, z, v.pos.y, undefined, v.bore), top = g.collision.groundAt(x, z, 1e9);
        profil.push([k, +atg.y.toFixed(2), +top.y.toFixed(2), atg.bridge ? 'm' : '', v.bore ? 't' : ''].join(' ').trim());
      }
      const wall = g.collision.resolve(v.pos.x + Math.sin(v.heading) * 2.2, v.pos.z + Math.cos(v.heading) * 2.2, 1.1, v.pos.y, 1.6);
      P.log(wall.hit ? 'stena' : 'zaseknuti', { pokus: ++P.hit, smer: +v.heading.toFixed(2), trasa: +off.toFixed(1), profil, naraz: !!wall.hit });
      P.slow = 0;
      if (P.hit >= 3) {
        const n = at(r, Math.min(r.length - 8, s + 25)), h = Math.atan2(at(r, Math.min(r.length - 4, s + 30)).x - n.x, at(r, Math.min(r.length - 4, s + 30)).z - n.z);
        v.pos.set(n.x, g.collision.groundAt(n.x, n.z, v.pos.y + 3, undefined, v.bore).y, n.z); v.heading = h; v.speed = 0;
        P.prev = null; P.log('presun'); P.hit = 0;
      } else {
        v.speed = -3;
      }
    }
  }
  const update = g.vehicles.update.bind(g.vehicles);
  g.vehicles.update = (dt, energy) => { if (P.route) drive(dt); return update(dt, energy); };
});

const area = (x, z) => page.evaluate(async ([x, z]) => {
  const g = window.game;
  for (let i = 0; i < 1500 && !g.world.isAreaLoaded(x, z, 220); i++) await new Promise((r) => setTimeout(r, 200));
  return g.world.isAreaLoaded(x, z, 220);
}, [x, z]);

const enterCar = async () => {
  await page.evaluate(() => { const g = window.game; if (!g.ownCar.car) { g.ownCar.act('ownBuy', 'estate'); g.ownCar.act('ownConfirm'); } });
  await page.waitForFunction(() => !!window.game.ownCar.car, null, { timeout: 60_000 * T });
  await page.evaluate(() => {
    const g = window.game, v = g.ownCar.car;
    const s = g.collision.freeSpot(v.pos.x + Math.cos(v.heading) * 2, v.pos.z - Math.sin(v.heading) * 2, 0.4, 6);
    if (s) g.player.spawn(s.x, s.z);
    g.vehicles.enter(v);
  });
};

const place = (from, to, lane, tunnel = false) => page.evaluate(([from, to, lane, tunnel]) => {
  const g = window.game, v = g.ownCar.car;
  const r = g.roads.graph.routeXZ(from[0], from[1], to[0], to[1], 'car', 500);
  if (!r || r.length < 40) return { ok: false, duvod: 'bez-trasy', delka: r?.length ?? 0 };
  const x0 = r.points[0], z0 = r.points[1], x1 = r.points[2], z1 = r.points[3];
  const heading = Math.atan2(x1 - x0, z1 - z0), nx = Math.cos(heading), nz = -Math.sin(heading);
  const x = x0 + nx * lane, z = z0 + nz * lane;
  // Start uvnitř zářezu nebo portálu musí mít nastavený v.bore, jinak vůz vyskočí nad terén.
  const bore = tunnel ? g.vehicles.bores?.find((b) => { const c = b.contact(x, z, 0.5); return c && !c.hit; }) : undefined;
  const boreContact = bore?.contact(x, z, 0.5);
  const y = boreContact ? boreContact.y : g.collision.groundAt(x, z, 1e9).y;
  v.pos.set(x, y, z); v.heading = heading; v.speed = 0; v.pitch = v.lean = 0; v.bore = bore;
  g.player.pos.set(x, y, z); g.player.bore = bore;
  const P = window.__pilot;
  P.minDy = P.maxDy = 0;
  P.route = r; P.i = 0; P.lane = lane; P.prev = null; P.t = 0; P.slow = 0; P.hit = 0; P.done = false; P.below = 0; P.offLogged = false;
  P.name = `${from[0]},${from[1]}→${to[0]},${to[1]} pruh ${lane}`;
  return { ok: true, delka: +r.length.toFixed(0), start: [+x.toFixed(1), +y.toFixed(2), +z.toFixed(1)], tunel: !!r.underground, bore: bore?.id ?? null };
}, [from, to, lane, tunnel]);

const probe = () => page.evaluate(() => {
  const g = window.game, r = window.__pilot.route, samples = [];
  if (!r) return samples;
  for (let s = 0; s <= r.length; s += 4) {
    let i = 0;
    while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++;
    const t = Math.max(0, Math.min(1, (s - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1))), a = 2 * i;
    const x = r.points[a] + (r.points[a + 2] - r.points[a]) * t, z = r.points[a + 1] + (r.points[a + 3] - r.points[a + 1]) * t;
    const top = g.collision.groundAt(x, z, 1e9), mid = g.collision.groundAt(x, z, top.y);
    samples.push({ s: +s.toFixed(0), x: +x.toFixed(1), z: +z.toFixed(1), y: +mid.y.toFixed(2), top: +top.y.toFixed(2), most: !!mid.bridge });
  }
  const drops = [];
  for (let i = 1; i < samples.length; i++) {
    const dy = samples[i].y - samples[i - 1].y;
    if (Math.abs(dy) > 0.7) drops.push({ ...samples[i], dy: +dy.toFixed(2), pred: samples[i - 1] });
  }
  return { samples: samples.length, drops };
});

  await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), STRUCTURES[0].a);
  await area(...STRUCTURES[0].a);
  await enterCar();

  for (const st of STRUCTURES) {
    for (const [i, [x, z, ex, ez, deck]] of (st.kraj ?? []).entries()) {
      await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), [x, z]);
      if (!await area(x, z)) continue;
      if (!await page.evaluate(() => !!window.game.vehicles.current)) await enterCar();
      const at = await page.evaluate(([x, z, ex, ez, deck]) => {
        const g = window.game, v = g.ownCar.car;
        const y = g.collision.groundAt(x, z, deck + 1.5).y;
        v.pos.set(x, y, z); v.heading = Math.atan2(ex - x, ez - z); v.speed = 0; g.player.pos.set(x, y, z);
        return { y: +y.toFixed(2), teren: +g.terrain.heightAt(x, z).toFixed(2) };
      }, [x, z, ex, ez, deck]);
      await waitSim(1.5);
      await page.screenshot({ path: `${out}/${st.id}-kraj-${i + 1}.png` });
      console.log('KRAJ', st.id, i + 1, JSON.stringify(at));
      runs.push({ tag: `${st.id}-kraj-${i + 1}`, ...at, vysledek: at.teren - at.y > 0.5 ? 'pod-terenem' : 'ok' });
    }
    for (const dir of [0, 1]) {
      const from = dir ? (st.ar ?? st.b) : st.a, to = dir ? (st.br ?? st.a) : st.b;
      for (const lane of LANES) {
        const tag = `${st.id}-${dir ? 'zpet' : 'tam'}-pruh${lane > 0 ? 'P' : 'L'}`;
        console.log('JIZDA', tag, st.name);
        await page.evaluate(([x, z]) => { const g = window.game; g.player.spawn(x, z, 0); if (g.ownCar.car) { g.ownCar.car.pos.set(x, g.collision.groundAt(x, z, 1e9).y, z); } }, from);
        if (!await area(...from)) { runs.push({ tag, vysledek: 'dlazdice-nenacteny' }); continue; }
        await waitSim(2);
        if (!await page.evaluate(() => !!window.game.vehicles.current)) await enterCar();
        const placed = await place(from, to, lane, !!st.tunnel);
        if (!placed.ok) { console.log('  ', JSON.stringify(placed)); runs.push({ tag, ...placed, vysledek: 'bez-trasy' }); continue; }
        const primka = Math.hypot(to[0] - from[0], to[1] - from[1]);
        if (placed.delka > Math.max(800, primka * 2.5)) {
          console.log('  OBJIZDKA', JSON.stringify({ delka: placed.delka, primka: +primka.toFixed(0) }));
          runs.push({ tag, name: st.name, ...placed, primka: +primka.toFixed(0), vysledek: 'objizdka' });
          continue;
        }
        const sondy = await probe();
        if (sondy.drops?.length) console.log('  propady-osy', JSON.stringify(sondy.drops.slice(0, 8)));
        await page.evaluate(() => { window.__pilot.events = []; });
        const t0 = Date.now();
        let last = 0, shots = 0;
        while (Date.now() - t0 < 240_000) {
          await waitSim(8);
          const now = await page.evaluate(() => {
            const g = window.game, P = window.__pilot, v = g.vehicles.current;
            return { done: P.done, t: +P.t.toFixed(0), events: P.events.length, current: !!v, at: v ? [Math.round(v.pos.x), +v.pos.y.toFixed(1), Math.round(v.pos.z)] : null };
          });
          if (now.events > last) {
            const fresh = await page.evaluate((n) => window.__pilot.events.slice(n), last);
            for (const e of fresh) console.log('  událost', JSON.stringify(e));
            if (fresh.some((e) => ['pod-zemi', 'zaseknuti', 'stena', 'skok-vysky', 'mimo-trasu'].includes(e.type)) && shots++ < 4)
              await page.screenshot({ path: `${out}/${tag}-${shots}.png` });
            last = now.events;
          }
          if (now.done || !now.current) break;
        }
        await page.evaluate(() => { window.__pilot.release(); window.__pilot.route = null; });
        await page.screenshot({ path: `${out}/${tag}-konec.png` });
        const end = await page.evaluate(() => {
          const { events, done, t, minDy, maxDy } = window.__pilot;
          return { events, done, t, minDy, maxDy };
        });
        const bad = end.events.filter((e) => !['presun', 'zastaveni'].includes(e.type));
        const vysledek = !end.done ? 'nedojel' : bad.length ? 'nalezy' : 'ok';
        console.log('  KONEC', tag, vysledek, JSON.stringify({ t: +end.t.toFixed(0), nalezy: bad.length, delka: placed.delka }));
        runs.push({ tag, name: st.name, dir: dir ? 'zpet' : 'tam', lane, ...placed, sondy, minDy: end.minDy, maxDy: end.maxDy, events: end.events, vysledek, t: +end.t.toFixed(1) });
      }
    }
  }
} catch (e) {
  errors.push(`skript: ${e.message}`);
  await page?.screenshot({ path: `${out}/chyba.png` }).catch(() => {});
} finally {
  writeFileSync(`${out}/report.json`, JSON.stringify({ runs, errors }, null, 1));
  const souhrn = {};
  for (const r of runs) souhrn[r.vysledek] = (souhrn[r.vysledek] ?? 0) + 1;
  console.log('SOUHRN', JSON.stringify({ souhrn, chybVKonzoli: errors.length, jizd: runs.length }));
  await browser.close();
  if (errors.length) process.exitCode = 1;
}
