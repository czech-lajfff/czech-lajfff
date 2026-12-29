// Přihlížející u zásahu a dvojice na chodníku: kdo dění vidí, dívá se k němu, nikdo nestojí nosítkům v cestě, pes stojí u nohou
// svého člověka a po odjezdu se lidé rozejdou. Simulace běží pevným krokem v nízké kvalitě bez kreslení, do Ultra se přepne
// až pro snímky.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/onlookers.mjs [složka] [--quality=ultra] [--only=dvojice,honicka,pozar,nositka]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { installEms } from './lib/ems-run.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const out = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'test-results/onlookers', quality = arg('quality') ?? 'ultra';
const only = (arg('only') ?? 'dvojice,honicka,pozar,nositka').split(',');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
page.setDefaultTimeout(600_000);
const errors = [], t0 = Date.now();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)); else if (m.text().startsWith('onl:')) console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s ${m.text().slice(5)}`); });
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) failed = true; };
const save = (name, url) => writeFileSync(`${out}/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
try {
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'low');
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await startGame(page, { buttonTimeout: 180_000 * T });
  await page.evaluate(async ([q, at]) => {
    const g = window.game, draw = g.view.render.bind(g.view);
    g.renderer.setAnimationLoop(null);
    g.view.render = () => {};
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 23, true);
    let now = performance.now(), run = true, idle = Promise.resolve();
    const loop = async () => { while (run) { g.frame(now += 50); await new Promise((f) => setTimeout(f, 0)); } };
    const start = () => { run = true; idle = loop(); }, stop = async () => { run = false; await idle; };
    const { sceneDistance, keepOf } = await import('/src/city/sceneWatch.ts');
    const { ultraMode } = await import('/src/render/ultraMode.ts');
    const { dogProfile } = await import('/src/city/dogLogic.ts');
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const O = window.onl = {
      async ready() {
        const p = g.player.pos, end = performance.now() + 240_000;
        while (g.world.missingAround(p.x, p.z).missing || g.world.lodPending || g.terrain.uploading) {
          if (performance.now() > end) throw Error('okolí se nenačetlo');
          await new Promise((f) => setTimeout(f, 50));
        }
      },
      /** Simulace běží v nízké kvalitě, na `quality` se přepne až s prvním snímkem scény. */
      async sharp(on) {
        if (on === (g.settings.quality === q)) return;
        g.setSettings({ ...g.settings, quality: on ? q : 'low', shadows: on, ultraEffects: on && q === 'ultra' }); await g.view.ready;
        if (on) { await O.ready(); await g.waitSim(1); for (const end = performance.now() + 90_000; ultraMode.loading && performance.now() < end;) await new Promise((f) => setTimeout(f, 100)); console.log('onl: podrobné modely ' + (ultraMode.loading ? 'chybí' : 'hotové')); await g.waitSim(1.5); }
        console.log('onl: kvalita ' + g.settings.quality);
      },
      async shot(from, to, fov = 44) {
        await O.sharp(true);
        const cam = g.camera, update = g.rig.update, f0 = cam.fov;
        g.rig.update = () => { cam.position.set(from.x, from.y, from.z); cam.lookAt(to.x, to.y, to.z); cam.fov = fov; cam.updateProjectionMatrix(); };
        await g.waitSim(1.2);
        await stop();
        g.renderer.shadowMap.needsUpdate = true; draw(g.scene, cam); draw(g.scene, cam);
        const img = g.renderer.domElement.toDataURL('image/jpeg', 0.9);
        g.rig.update = update; cam.fov = f0; cam.updateProjectionMatrix(); start();
        return img;
      },
      /** Přepnutí kvality trvá několik sekund: kdo stojí, zatím počká. */
      hold(spot) { for (const p of g.peds.peds) if (p.notice === spot && p.sceneWatch?.until > 0) p.sceneWatch.until += 25; },
      /** Prázdná ulice nic neukáže: chodce z tras kolem místa posune po jejich trase těsně za povolený odstup. */
      gather(spot, n = 14) {
        let moved = 0;
        const ring = (path) => { const spots = []; for (let s = 1; s < path.len - 1; s += 1.5) { const q = g.peds.sample(path, s), d = sceneDistance(spot, q.x, q.z); if (d > keepOf(spot) + 1.5 && d < keepOf(spot) + 11) spots.push(s); } return spots; };
        const paths = [...new Set(g.peds.peds.map((p) => p.path))].filter((path) => !path.loop && ring(path).length), taken = [];
        for (const p of [...g.peds.peds].sort((a, b) => a.seed % 3 - b.seed % 3)) {
          if (moved >= n || p.xing || (p.group && p.group.members[0] !== p)) continue;
          // kdo jde jinudy, dostane některou z tras kolem místa; nikdo se nepostaví na druhého
          const path = ring(p.path).length ? p.path : p.group || p.path.loop || !paths.length ? null : paths[moved % paths.length];
          const spots = path ? ring(path).filter((s) => { const q = g.peds.sample(path, s); return taken.every((t) => Math.hypot(t.x - q.x, t.z - q.z) > 1.4); }) : [];
          if (!spots.length) continue;
          const s = spots[(p.seed >>> 3) % spots.length], q = g.peds.sample(path, s);
          for (const m of p.group?.members ?? [p]) { m.path = path; m.s = s; m.x = q.x; m.z = q.z; m.y = g.peds.groundY(path, q.x, q.z); }
          taken.push(q); moved++;
        }
        console.log('onl: posunuto ' + moved);
      },
      /** Lidé v dosahu dění: kdo stojí a kouká jinam, kdo je moc blízko. */
      look(spot) {
        const at = spot.focus ?? spot, near = g.peds.peds.filter((p) => p.notice === spot);
        const still = near.filter((p) => Math.hypot(p.vx, p.vz) < 0.05);
        return { near: near.length, still: still.length, heads: near.filter((p) => p.gazeAt).length,
          away: still.filter((p) => Math.abs(wrap(Math.atan2(at.x - p.x, at.z - p.z) - p.h)) > 0.5).map((p) => p.id ?? p.seed),
          nearest: +Math.min(99, ...g.peds.peds.filter((p) => Math.abs(p.y - spot.y) < 2.5).map((p) => sceneDistance(spot, p.x, p.z))).toFixed(2) };
      },
      /** Kamera proti lidem: za děním, aby byly vidět obličeje i to, na co koukají. */
      facing(spot, dist = 5) {
        const at = spot.focus ?? spot, near = g.peds.peds.filter((p) => p.notice === spot).map((p) => ({ p, d: Math.hypot(p.x - at.x, p.z - at.z) + (Math.hypot(p.vx, p.vz) < 0.05 ? 0 : 6) })).sort((a, b) => a.d - b.d).slice(0, 4);
        const sx = near.reduce((s, n) => s + (n.p.x - at.x) / n.d, 0), sz = near.reduce((s, n) => s + (n.p.z - at.z) / n.d, 0);
        const base = Math.atan2(-sx, -sz), y = g.collision.groundAt(at.x, at.z).y;
        const free = (a) => g.collision.rayDistance(at.x, at.z, at.x + dist * Math.sin(a), at.z + dist * Math.cos(a), y + 1.6);
        const a = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1].map((d) => base + d).find((q) => free(q) > dist - 0.1) ?? base, d = Math.min(dist, free(a) - 0.3);
        const l = Math.hypot(sx, sz) || 1;
        return [{ x: at.x + d * Math.sin(a), y: y + 1.75, z: at.z + d * Math.cos(a) }, { x: at.x + sx / l * 3, y: y + 1.05, z: at.z + sz / l * 3 }];
      },
      /** Lidé i oheň v jednom záběru: z boku a přes rameno nejbližšího stojícího. */
      beside(spot, behind) {
        const at = spot.focus ?? spot, seen = g.peds.peds.filter((p) => p.notice === spot);
        const still = seen.filter((p) => Math.hypot(p.vx, p.vz) < 0.05), dist = (p) => Math.hypot(p.x - at.x, p.z - at.z);
        const p = (still.length ? still : seen).sort((a, b) => dist(a) - dist(b))[0], l = dist(p), ux = (at.x - p.x) / l, uz = (at.z - p.z) / l;
        const y = g.collision.groundAt(p.x, p.z, p.y + 0.5).y, spots = [];
        for (const side of behind ? [1, -1] : [3.2, -3.2, 2.4, -2.4]) for (const back of behind ? [2.6, 2] : [1.2, 0, 2.2]) {
          const x = p.x - ux * back - uz * side, z = p.z - uz * back + ux * side;
          const free = Math.min(1, g.collision.rayDistance(p.x, p.z, x, z, y + 1.6) / Math.hypot(x - p.x, z - p.z)) + Math.min(1, g.collision.rayDistance(x, z, at.x, at.z, y + 1.6) / (Math.hypot(at.x - x, at.z - z) - 1.5));
          spots.push({ x, z, free });
        }
        const c = spots.reduce((a, b) => b.free > a.free + 0.05 ? b : a), k = behind ? 0.8 : 0.35;
        return [{ x: c.x, y: y + 1.7, z: c.z }, { x: p.x + (at.x - p.x) * k, y: y + 1.25, z: p.z + (at.z - p.z) * k }, behind ? 50 : 62];
      },
      dogs(spot, n = 2) {
        const at = spot.focus ?? spot;
        return g.peds.peds.filter((p) => p.notice === spot && !p.group && Math.hypot(p.vx, p.vz) < 0.05).sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z)).slice(0, n)
          .map((p) => { p.dog = dogProfile(p.seed, 1); if (p.sceneWatch) p.sceneWatch.until += 30; return p; });
      },
    };
    start();
    g.player.spawn(at[0], at[1]); await O.ready(); console.log('onl: okolí načtené'); await g.waitSim(8); console.log('onl: lidé na místě');
  }, [quality, toLocal(50.0757, 14.4405)]);

  if (only.includes('dvojice')) {
    const r = await page.evaluate(async () => {
      const g = window.game, gaps = [];
      let img = null;
      for (let i = 0; i < 40; i++) {
        await g.waitSim(1);
        for (const p of g.peds.peds) {
          const m = p.group?.members;
          if (!m || m.length !== 2 || m[1] !== p || p.xing || m[0].xing || p.path.loop || Math.hypot(p.vx, p.vz) < 0.3 || Math.hypot(m[0].vx, m[0].vz) < 0.3) continue;
          const a = m[0], s = Math.sin(a.h), c = Math.cos(a.h), dx = p.x - a.x, dz = p.z - a.z;
          const back = Math.abs(dx * s + dz * c), side = Math.abs(dx * c - dz * s);
          gaps.push([back, side]);
          const e = { x: a.x + s * 5 + dx / 2, z: a.z + c * 5 + dz / 2 }, y = g.collision.groundAt(a.x, a.z, a.y + 0.5).y;
          if (!img && i > 3 && back < 0.35 && side > 0.5 && Math.hypot(a.x - g.player.pos.x, a.z - g.player.pos.z) < 45 && g.collision.rayDistance(a.x, a.z, e.x + 1.5 * s, e.z + 1.5 * c, y + 1.5) > 6)
            img = await window.onl.shot({ x: e.x + s * 1.6, y: y + 1.6, z: e.z + c * 1.6 }, { x: a.x + dx / 2, y: y + 0.95, z: a.z + dz / 2 });
        }
      }
      return { n: gaps.length, abreast: gaps.filter(([b, s]) => b < 0.5 && s > 0.45).length, img };
    });
    if (r.img) save('dvojice', r.img);
    check(r.n > 20 && r.abreast / r.n > 0.85 && !!r.img, `dvojice na chodníku jdou vedle sebe: ${r.abreast} z ${r.n} vzorků`);
  }

  const watch = async (name, spot, fire = false) => {
    await page.evaluate(() => window.onl.sharp(false));
    const r = await page.evaluate(async ([get, fire]) => {
      const g = window.game, O = window.onl, spot = new Function('g', `return ${get}`)(g), rows = [];
      let best = -1, shots = null, end = 30;
      O.gather(spot);
      for (let i = 0; i < end; i++) {
        await g.waitSim(1);
        const l = O.look(spot); rows.push(l);
        if (i > 0 && end === 30 && l.still + l.near / 4 > best) { best = l.still + l.near / 4; if (l.still >= 2 || i === 29) { O.hold(spot); shots = fire ? [await O.shot(...O.beside(spot, false)), await O.shot(...O.beside(spot, true))] : [await O.shot(...O.facing(spot)), await O.shot(...O.facing(spot, 8), 60)]; if (l.still >= 3) end = i + 9; } }
      }
      shots ??= [await O.shot(...(fire ? O.beside(spot, true) : O.facing(spot)))];
      return { rows, shots };
    }, [spot, fire]);
    r.shots.forEach((s, i) => save(`${name}${i ? '-sirsi' : ''}`, s));
    const last = r.rows.slice(Math.min(4, r.rows.length - 1)), away = last.filter((l) => l.away.length).length;
    console.log(name, JSON.stringify(r.rows.filter((_, i) => i % 5 === 0)));
    check(Math.max(...last.map((l) => l.near)) > 0, `${name}: dění si někdo všiml (nejvíc ${Math.max(...last.map((l) => l.near))}, stojících ${Math.max(...last.map((l) => l.still))})`);
    check(away <= last.length * 0.2, `${name}: stojící koukají k dění (${away} z ${last.length} vzorků s někým právě se otáčejícím)`);
    return last;
  };
  if (only.includes('honicka')) {
    const r = await page.evaluate(async () => {
      const g = window.game, O = window.onl; await O.sharp(false);
      // Auto honičky zastupuje pohyblivé místo: projede podél chodce rychlostí 20 m/s.
      const p = g.peds.peds.filter((q) => !q.group && !q.xing && !q.path.loop && Math.hypot(q.vx, q.vz) > 0.5).sort((a, b) => Math.hypot(a.x - g.player.pos.x, a.z - g.player.pos.z) - Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z))[0];
      const s = Math.sin(p.h), c = Math.cos(p.h), at = (d) => ({ x: p.x + s * d - c * 4, y: p.y, z: p.z + c * d + s * 4 });
      const spot = { ...at(25), radius: 0, reach: 30, passing: true }, close = g.peds.watchScene(spot);
      const moving = () => g.peds.peds.filter((q) => q.notice === spot && q.pause <= 0 && !q.group && !q.xing && Math.hypot(q.vx, q.vz) < 0.05).length;
      let stopped = 0, turned = 0, back = 0;
      for (let d = 25; d > -25; d -= 2) { Object.assign(spot, at(d)); await g.waitSim(0.1); stopped = Math.max(stopped, moving()); if (p.gazeAt) turned++; if (Math.abs(d) < 1.5) back = Math.hypot(p.vx, p.vz); }
      close(); await g.waitSim(1.5);
      return { stopped, turned, speed: +back.toFixed(2), after: !!p.gazeAt };
    });
    check(!r.stopped && r.turned > 4 && r.speed > 0.4 && !r.after, `honička: ohlédnou se a jdou dál ${JSON.stringify(r)}`);
  }
  if (only.includes('pozar')) {
    await page.evaluate(async () => {
      const g = window.game, m = g.fireCall;
      m.seedNext(4); m.act('fire:start');
      const { x, z, heading } = m.site;
      g.player.spawn(x + 9 * Math.sin(heading), z + 9 * Math.cos(heading), heading + Math.PI);
      await window.onl.ready();
      console.log('onl: požár');
      for (let i = 0; i < 120 && !m.settled; i++) await g.waitSim(0.5);
      if (!m.settled) throw Error('požár se neobjevil');
      await g.waitSim(5);
    });
    const spot = '[...g.peds.scenes.keys()][0]', rows = await watch('pozar', spot, true);
    check(Math.min(...rows.slice(-10).map((l) => l.nearest)) >= 14.7, 'požár: odstup aspoň 15 m');
    await page.evaluate(() => { window.game.fireCall.act('fire:cancel'); });
    await waitForSim(page, 5, Math.max(30_000, (5) * 6000));
    check(await page.evaluate(() => window.game.peds.peds.every((p) => !p.sceneWatch && !p.gazeAt)), 'požár: po konci se lidé rozešli');
  }
  if (only.includes('nositka')) {
    await installEms(page);
    await page.evaluate(async ([x, z]) => {
      const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'ambulance');
      const near = g.roads.graph.nearest(x, z, 'car', 120), at = g.roads.graph.pointAt(near.edge, near.s);
      g.player.spawn(x, z); await window.onl.ready();
      v.pos.set(at.x, g.collision.groundAt(at.x, at.z).y, at.z); v.heading = at.h; g.vehicles.place(v); v.speed = 0;
      window.ems.vehicle = v;
      await window.ems.accept(await window.ems.find(true));
      console.log('onl: výjezd přijat');
      await window.ems.until('push');
      console.log('onl: nosítka');
      window.ems.stopPush = true; await window.ems.advance(); window.ems.stopPush = false;
      await g.waitSim(2);
    }, toLocal(50.0757, 14.4405));
    const rows = await watch('nositka', 'g.ambulance.spot');
    check(Math.min(...rows.map((l) => l.nearest)) >= 3.7, `nosítka: cesta k sanitce je volná (nejblíž ${Math.min(...rows.map((l) => l.nearest))} m)`);
    const d = await page.evaluate(async () => {
      const g = window.game, O = window.onl, spot = g.ambulance.spot;
      let owners = O.dogs(spot);
      for (let i = 0; i < 40 && !owners.length; i++) { await g.waitSim(1); owners = O.dogs(spot); }
      if (!owners.length) return null;
      await g.waitSim(2.5);
      const wrap = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      const at = owners[0], y = g.collision.groundAt(at.x, at.z, at.y + 0.5).y, f = { x: spot.focus?.x ?? spot.x, z: spot.focus?.z ?? spot.z };
      const l = Math.hypot(f.x - at.x, f.z - at.z), ux = (f.x - at.x) / l, uz = (f.z - at.z) / l;
      const stats = owners.map((p) => ({ dist: +Math.hypot(p.dog.x - p.x, p.dog.z - p.z).toFixed(2), turn: +wrap(p.dog.h - p.h).toFixed(2) }));
      console.log(`onl: majitel ${at.seed} výška ${(at.y - y).toFixed(3)} ${JSON.stringify(at.look.wear)}`);
      const near = await O.shot({ x: at.x + ux * 3.4 - uz * 1.2, y: y + 1.35, z: at.z + uz * 3.4 + ux * 1.2 }, { x: at.x, y: y + 0.8, z: at.z });
      const feet = await O.shot({ x: at.x + ux * 1.7 - uz * 0.6, y: y + 0.9, z: at.z + uz * 1.7 + ux * 0.6 }, { x: at.x, y: y + 0.25, z: at.z });
      return { stats, near, feet, wide: await O.shot(...O.facing(spot)) };
    });
    if (d) { save('nositka-pes', d.near); save('nositka-pes-blizko', d.feet); save('nositka-pes-sirsi', d.wide); }
    check(!!d && d.stats.every((s) => s.dist < 0.75 && s.turn < 0.2), `pes stojí u nohou a kouká jako jeho člověk: ${JSON.stringify(d?.stats)}`);
    const left = await page.evaluate(async () => {
      const g = window.game, spot = g.ambulance.spot;
      g.missions.cancel(g.missions.current.id); await g.waitSim(5);
      return { open: g.peds.scenes.has(spot), stay: g.peds.peds.filter((p) => p.sceneWatch || p.gazeAt).length };
    });
    check(!left.open && !left.stay, `po odjezdu se lidé rozešli: ${JSON.stringify(left)}`);
  }
  check(!errors.length, 'bez chyb v konzoli ' + errors.join(' | '));
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
