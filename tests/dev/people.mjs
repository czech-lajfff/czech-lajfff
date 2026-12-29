import { crowdSettled, reportWaitFailure } from '../lib/wait-diagnostics.mjs';
import { captureScreenshot } from '../lib/screenshot.mjs';
// Snímky a čísla postav (F5 C6, kostra pro C1–C3 v docs/PLAN-F5.md): chodci (zblízka, sekvence chůze, řada
// vzdáleností pro přechody LOD, deštníky), diváci (dav Silvestra), hráč ve všech stavech a NPC ve variantách.
// Vedle snímků vypíše počty a trojúhelníky na postavu a klouzání chodidel (tests/dev/gait.mjs: 0 = chodidlo
// v opoře stojí, 1 = jede s tělem). Hráč a NPC jsou od C3a (#67) postavy C1a s kostrou (`Avatar.footPoint` = bříško
// chodidla), chodci od C2a (#64) postavy z `game.people` (sonda chodidla = CPU póza shodná se shaderem,
// `PeopleRenderer.posePoint`); diváci zatím bez animace (C2b).
// Řada vzdáleností drží velikost postavy na snímku (FOV podle vzdálenosti), LOD se ale volí podle skutečné
// vzdálenosti kamery, takže snímky ukazují, kterou úroveň hra v té vzdálenosti kreslí.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/people.mjs [--shots=test-results/people]
//          [--only=peds,lod,walk,umbrellas,crowd,player,ride,fp,npc,taxi]
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { waitInSim } from '../lib/sim-wait.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal, toLatLon } from '../../tools/lib/proj.mjs';
import { footSlide } from './gait.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const dir = arg('shots') ?? 'test-results/people';
const only = arg('only')?.split(',');
const want = (k) => !only || only.includes(k);
mkdirSync(dir, { recursive: true });

/** pevné datum a místo (sezóna trhů jako v budget.mjs; náměstí je rovné a plné chodců) */
const DAY = [2026, 12, 10];
const OLD_TOWN = [50.08745, 14.42095];
/** střed Karlova mostu (dav Silvestra na mostě, jako v tests/e2e/budget.mjs) */
const CHARLES_BRIDGE = [50.08648, 14.41135];
/** Křižíkova fontána (tribuna se sedícími diváky během show) */
const FOUNTAIN = [50.10739, 14.42954];
/** vzdálenosti pro přechody LOD (detail LOD0 do 12 m, síť LOD1 do 60 m; hystereze 2 m) */
const LOD_DIST = [5, 10, 12, 13, 14, 15, 58, 60, 62, 63, 100, 150];
/** kloub holeně (JOINT.L_SHIN, R_SHIN v src/people/rig.ts) a bod pod kotníkem na zemi (sonda chodidla chodce) */
const PED_FOOT = [[6, [0.1, 0, 0.02]], [8, [-0.1, 0, 0.02]]];
/** stavy hráče na zemi: Avatar.animate(dt, rychlost, stav) */
const PLAYER_STATES = [
  ['idle', 0, 'ground'], ['walk', 2.4, 'ground'], ['run', 6.2, 'ground'], ['air', 0, 'air'], ['swim', 0, 'swim'], ['swim-move', 1.6, 'swim'],
];
/** jízda: druh vozidla, vynucená rychlost (kadence šlapání) */
const RIDE_STATES = [['bike', 'ebike', 5], ['scooter', 'escooter', 4], ['pedalo', 'paddle', 1.8]];

const browser = await launchBrowser({ longRun: true });
const [width, height] = (process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
const page = await browser.newPage({ viewport: { width, height } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const out = { date: DAY.join('-'), shots: [] };
const ev = (fn, a) => page.evaluate(fn, a);
const waitSim = (s) => ev((s) => window.game.waitSim(s), s);
const frames = (n = 2) => ev(async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); }, n);
const shot = async (name) => {
  // Dva skutečné snímky stačí na nastavení kamery i výběr LOD před zachycením.
  await frames(2);
  await captureScreenshot(page, { path: `${dir}/${name}.png` });
  out.shots.push(name);
  console.log(`  snímek ${dir}/${name}.png`);
};

await page.goto(gameUrl().href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await waitGameProgress(page, { timeout: 60_000 });

// pomocné funkce ve stránce: volná kamera (místo CameraRig.update), zmrazení chodců, počty trojúhelníků
await ev(() => {
  const g = window.game;
  const fov0 = g.settings.fov;
  window.__pp = {
    /** kamera v `at` míří na `look`; follow = souřadnice vůči hráči (sleduje ho každý snímek) */
    cam(at, look, { fov = fov0, follow = false } = {}) {
      g.rig.update = function () {
        const p = follow ? g.player.pos : { x: 0, y: 0, z: 0 };
        this.camera.position.set(p.x + at[0], p.y + at[1], p.z + at[2]);
        this.camera.lookAt(p.x + look[0], p.y + look[1], p.z + look[2]);
      };
      g.settings.fov = fov;
    },
    camOff() { delete g.rig.update; g.settings.fov = fov0; },
    freezePeds(on) { const p = g.city.peds; if (on) p.update = () => {}; else delete p.update; },
    /**
     * jen lidé a světla (vrstva 1): řada vzdáleností bez stánků, lamp a stromů v záběru.
     * Sonda vrstvy lidí: postavy (`game.people`, všechny LOD v jednom BatchedMesh) a deštníky chodců.
     */
    isolate(on) {
      const people = [g.people.mesh, g.city.peds.view.umbrellas];
      g.scene.traverse((o) => { if (o.isLight) o.layers[on ? 'enable' : 'disable'](1); });
      for (const o of people) o.layers[on ? 'enable' : 'disable'](1);
      if (on) g.camera.layers.set(1); else g.camera.layers.set(0);
    },
    tris(geo) { return (geo.index ? geo.index.count : geo.attributes.position.count) / 3; },
    /** směr (rad) s nejdelším volným výhledem od bodu, nejvýš `want` metrů */
    freeDir(x, z, y, want) {
      let best = 0, bd = -1;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2, d = g.collision.rayDistance(x, z, x + Math.sin(a) * want, z + Math.cos(a) * want, y);
        if (d > bd + 0.5) { bd = d; best = a; }
      }
      return { yaw: best, dist: Math.min(bd, want) };
    },
  };
  g.hud.notify = () => {};
});

const setScene = (date, hour, weather) => ev(({ date, hour, weather }) => {
  const g = window.game;
  g.time.setDate(...date); g.time.seconds = hour * 3600; g.time.paused = true;
  g.city.weather.force(weather, 48, true);
}, { date, hour, weather });

// Po přesunu nepořizuj snímek s přehledovou náhradou místo detailu a minimapy.
const waitGround = (expected) => page.waitForFunction(({ x, z }) => {
  const g = window.game, p = g.player.pos, r = g.terrain.detail?.rect;
  if (g.player.mode !== 'foot') return false;
  if (Math.hypot(p.x - x, p.z - z) >= 2) {
    // u šlapadla stojí hráč ve vodě a proud ho odnáší: než se připraví okolí, vrátíme ho na místo
    if (g.player.swimming) g.player.spawn(x, z, g.player.heading);
    return false;
  }
  // Když už jsou dlaždice připravené, spusť odložené překreslení hned.
  if (g.detail.dirty && !g.detail.busy && !g.terrain.uploading &&
      g.world.isAreaLoaded(x, z, 400) && !g.world.pendingApply) {
    void g.updateDetail(x, z, true);
    return false;
  }
  return r && x - 130 >= r.minX && x + 130 <= r.maxX && z - 130 >= r.minZ && z + 130 <= r.maxZ &&
    !g.terrain.uploading && !g.detail.busy && !g.detail.dirty;
}, expected, { timeout: 60_000 * T });

const placeAt = async (lat, lon) => {
  const [x, z] = toLocal(lat, lon);
  await ev(({ x, z }) => { const g = window.game; g.player.spawn(x, z, 0); g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap(); }, { x, z });
  await page.waitForFunction(() => {
    const w = window.game.world, p = window.game.player.pos;
    return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 400) && w.lodPending === 0;
  }, null, { timeout: 60_000 }).catch(() => {});
  await frames(2);
  await waitGround({ x, z });
};

/** chodec 6–35 m od hráče s nejdelším volným výhledem před sebou: { i (index v peds.peds v tu chvíli), x, y, z, h }, sám je ve `__pp.picked` */
const pickPed = async (umbrella = false, walking = false) => {
  // chodci vznikají 18–200 m od hráče a k němu dojdou až po chvíli
  await page.waitForFunction(({ umbrella, walking }) => {
    const g = window.game, p = g.player.pos;
    return g.city.peds.peds.some((ped) => { const d = Math.hypot(ped.x - p.x, ped.z - p.z); return d > 6 && d < 35 && ped.draw?.id >= 0 && (!umbrella || ped.umbrella) && (!walking || (ped.state === 1 && !ped.xing)); });
  }, { umbrella, walking }, { timeout: 30_000 * T }).catch(() => {});
  return pickPedNow(umbrella, walking);
};
const pickPedNow = (umbrella = false, walking = false) => ev(({ umbrella, walking }) => {
  const g = window.game, peds = g.city.peds, p = g.player.pos;
  let best = null;
  for (const [i, ped] of peds.peds.entries()) {
    const d = Math.hypot(ped.x - p.x, ped.z - p.z);
    if (d < 6 || d > 35 || !(ped.draw?.id >= 0) || (umbrella && !ped.umbrella) || (walking && (ped.state !== 1 || ped.xing))) continue;
    const h = ped.draw.heading;
    const free = window.__pp.freeDir(ped.x, ped.z, ped.y + 1.5, 160).dist;
    if (!best || free > best.free) best = { i, x: ped.x, y: ped.y, z: ped.z, h, free };
  }
  // seznam chodců se během měření mění (vzdálení mizejí), index by pak ukázal jinam nebo za konec: držíme si chodce
  if (best) window.__pp.picked = peds.peds[best.i];
  return best;
}, { umbrella, walking });

try {
  await setScene(DAY, 12, 'clear');
  await placeAt(...OLD_TOWN);

  // --- chodci: přehled, zblízka, řada vzdáleností (LOD), sekvence chůze ---
  if (want('peds') || want('lod') || want('walk')) {
    await waitInSim(page, () => window.game.city.peds.count > 20, { sim: 20 });
    out.peds = await ev(() => {
      const g = window.game, peds = g.city.peds, pp = window.__pp, s = g.people.slots;
      const lod = [0, 0, 0];
      let hidden = 0;
      for (let j = 0; j < s.n; j++) if (s.visible[j]) lod[s.lod[j]]++; else hidden++;
      return {
        count: peds.count, max: peds.constructor.MAX, figures: peds.view.count, lod, hidden,
        trisUmbrella: pp.tris(peds.view.umbrellas.geometry),
        drawCalls: 1, // postavy (BatchedMesh, všechny LOD) + v dešti deštníky
        animated: true,
      };
    });
    console.log('chodci:', JSON.stringify(out.peds));
    if (want('peds')) await shot('peds-overview');
  }
  if (want('peds') || want('lod')) {
    const ped = await pickPed();
    if (!ped) console.log('CHYBA: žádný chodec poblíž');
    else {
      await ev(() => window.__pp.freezePeds(true));
      // kamera před chodcem ve směru jeho volného výhledu, mírně shora
      const view = await ev(({ x, y, z }) => window.__pp.freeDir(x, z, y + 1.5, 160), ped);
      const camAt = (d) => [ped.x + Math.sin(view.yaw) * d, ped.y + 1.3 + d * 0.05, ped.z + Math.cos(view.yaw) * d];
      const look = [ped.x, ped.y + 0.95, ped.z];
      if (want('peds')) {
        await ev(({ at, look }) => window.__pp.cam(at, look, { fov: 50 }), { at: camAt(4), look });
        await shot('peds-close');
      }
      if (want('lod')) {
        // v kontextu (25 m, shora přes stánky a lampy), pak izolovaná řada: jen lidé a světla, postava ~2,4 m
        // na výšku snímku
        const ctxAt = [ped.x + Math.sin(view.yaw) * 21.7, ped.y + 12.5, ped.z + Math.cos(view.yaw) * 21.7];
        await ev(({ at, look }) => window.__pp.cam(at, look, { fov: (2 * Math.atan(1.2 / 25) * 180) / Math.PI }), { at: ctxAt, look });
        await shot('peds-lod-context-025m');
        await ev(() => window.__pp.isolate(true));
        out.lod = LOD_DIST;
        for (const d of LOD_DIST) {
          const fov = (2 * Math.atan(1.2 / d) * 180) / Math.PI;
          await ev(({ at, look, fov }) => window.__pp.cam(at, look, { fov }), { at: camAt(d), look, fov });
          await shot(`peds-lod-${String(d).padStart(3, '0')}m`);
        }
        await ev(() => window.__pp.isolate(false));
      }
      await ev(() => { window.__pp.camOff(); window.__pp.freezePeds(false); });
    }
  }
  if (want('walk')) {
    // sekvence chůze sledovaného chodce z boku (klouzání nohou) + klouzání z poloh instance
    const ped = await pickPed(false, true);
    if (ped) {
      const slide = await ev(async ({ probes }) => {
        const g = window.game, ped = window.__pp.picked;
        const body = [], feet = probes.map(() => []);
        const v = g.camera.position.clone();
        const t0 = g.simTime, render = g.renderer.render;
        // Sonda bere běžné herní kroky a CPU pózu; v této části se snímek nepořizuje.
        g.renderer.render = () => {};
        try {
          while (g.simTime - t0 < 2.5) {
            await new Promise((r) => requestAnimationFrame(r));
            if (!(ped.draw?.id >= 0)) break;
            const t = g.simTime - t0;
            // Zachovej přibližně původní hustotu sondy i bez pomalého renderu.
            if (body.length && t - body.at(-1).t < 0.045) continue;
            body.push({ t, x: ped.x, y: ped.y, z: ped.z });
            // sonda chodidla: CPU póza postavy shodná se shaderem (fáze kroku podle ujeté dráhy)
            probes.forEach(([joint, local], k) => { g.people.posePoint(ped.draw.id, joint, local, v); feet[k].push({ t, x: v.x, y: v.y, z: v.z }); });
          }
        } finally { g.renderer.render = render; }
        return { body, feet, height: ped.look.height };
      }, { probes: PED_FOOT });
      // tolerance opory úměrná výšce postavy (3 cm u 1,75 m; dítě zvedá chodidlo ve švihu méně)
      const per = slide.feet.map((f) => footSlide(f, slide.body, { tol: (0.03 * slide.height) / 1.75 }));
      out.pedSlide = { ...per[0], slide: Math.max(...per.map((r) => r.slide)) };
      console.log('klouzání chodce:', JSON.stringify(out.pedSlide));
      for (let k = 0; k < 4; k++) {
        await ev(() => {
          const ped = window.__pp.picked;
          const h = (ped.draw?.heading ?? ped.h) + Math.PI / 2; // z boku
          window.__pp.cam([ped.x + Math.sin(h) * 4, ped.y + 1.2, ped.z + Math.cos(h) * 4], [ped.x, ped.y + 0.9, ped.z], { fov: 45 });
        });
        await shot(`peds-walk-${k}`);
        await waitSim(0.18);
      }
      await ev(() => window.__pp.camOff());
    }
  }

  // --- deštníky ---
  if (want('umbrellas')) {
    await setScene(DAY, 12, 'rain');
    await waitInSim(page, () => window.game.city.peds.view.umbrellas.count > 0, { sim: 10 });
    out.umbrellas = await ev(() => window.game.city.peds.view.umbrellas.count);
    const ped = await pickPed(true);
    if (ped) {
      await ev(() => window.__pp.freezePeds(true));
      await ev((p) => window.__pp.cam([p.x + Math.sin(p.h) * 6, p.y + 2.2, p.z + Math.cos(p.h) * 6], [p.x, p.y + 1.2, p.z], { fov: 50 }), ped);
      await shot('umbrellas-close');
      await ev(() => { window.__pp.camOff(); window.__pp.freezePeds(false); });
    }
    await shot('umbrellas-overview');
    await setScene(DAY, 12, 'clear');
  }

  // --- diváci: dav Silvestra (src/attractions/NewYear.ts), postavený ve 23:30 a nasvícený v poledne ---
  if (want('crowd')) {
    await setScene([2026, 12, 31], 23.5, 'clear');
    const since = performance.now();
    let built = false;
    try {
      const settled = await page.waitForFunction(crowdSettled, 30_000, { timeout: 300_000 });
      built = await settled.jsonValue() === 'built';
      await settled.dispose();
      if (!built) await reportWaitFailure(page, 'Dav Silvestra', since, new Error('30 s nepřibylo'), true);
    } catch (error) {
      await reportWaitFailure(page, 'Dav Silvestra', since, error, true);
      if (error.name !== 'TimeoutError') throw error;
    }
    if (!built) errors.push('dav Silvestra se nepostavil');
    else {
      console.log(`dav Silvestra postavený za ${Math.round((performance.now() - since) / 1000)} s`);
      await shot('crowd-night');
      // zmrazit NewYear (jinak by dav v poledne zrušil; dav dál peče a vybírá živé diváky) a přepnout na den kvůli světlu
      await ev(() => { const ny = window.game.attractions.newYear; ny.update = (dt) => ny.a.tickCrowd(ny.crowd, dt); });
      await setScene([2026, 12, 31], 12, 'clear');
      // dav (src/attractions/crowd.ts): statická úroveň v jednom BatchedMesh, nablízku živí v game.people
      const c = await ev(() => {
        const g = window.game, crowd = g.attractions.newYear.crowd, p = g.player.pos, pos = crowd.pos;
        let bi = 0, bd = Infinity;
        for (let i = 0; i < crowd.persons; i++) {
          const d = Math.hypot(pos[i * 3] - p.x, pos[i * 3 + 2] - p.z);
          if (d < bd) { bd = d; bi = i; }
        }
        return { persons: crowd.persons, cells: crowd.cells.length, near: { x: pos[bi * 3], y: pos[bi * 3 + 1], z: pos[bi * 3 + 2] } };
      });
      /** stav davu po vykreslení z aktuální kamery: zobrazení statičtí, živí, trojúhelníky, draw cally scény */
      const crowdStats = async () => {
        // živí diváci se přepočítají po 0,2 s
        await waitSim(0.25);
        return ev(() => {
          const g = window.game, st = g.attractions.newYear.crowd.stats(), ri = g.renderer.info.render;
          return { ...st, sceneCalls: ri.calls, sceneTris: ri.triangles };
        });
      };
      const n = c.near;
      await ev((n) => window.__pp.cam([n.x + 5, n.y + 1.8, n.z + 5], [n.x, n.y + 1, n.z], { fov: 50 }), n);
      const close = await crowdStats();
      await shot('crowd-close');
      await ev((n) => window.__pp.cam([n.x + 25, n.y + 14, n.z + 25], [n.x, n.y, n.z], { fov: 55 }), n);
      const overview = await crowdStats();
      await shot('crowd-overview');
      // na mostě: kamera nad palubou Karlova mostu 40 m od bodu u jeho středu, dívá se podél paluby (dav po obou
      // okrajích; živí, mezistupeň i statická úroveň za sebou), pak náměstí z ~400 m šikmo shora
      const [bx, bz] = toLocal(...CHARLES_BRIDGE);
      const deck = await ev(({ bx, bz }) => {
        const b = window.game.attractions.deps.bridges.named.find((n) => n.name === 'Karlův most');
        if (!b) return null;
        // nejbližší úsek osy mostu k bodu CHARLES_BRIDGE
        const p = b.pts;
        let best = null;
        for (let i = 0; i < p.length / 2 - 1; i++) {
          const ax = p[i * 2], az = p[i * 2 + 1], ux = p[i * 2 + 2] - ax, uz = p[i * 2 + 3] - az, l = Math.hypot(ux, uz);
          if (l < 1) continue;
          const t = Math.max(0, Math.min(1, ((bx - ax) * ux + (bz - az) * uz) / (l * l)));
          const x = ax + ux * t, z = az + uz * t, d = Math.hypot(x - bx, z - bz);
          if (!best || d < best.d) best = { d, x, z, y: b.heights[i] + (b.heights[i + 1] - b.heights[i]) * t, ux: ux / l, uz: uz / l };
        }
        return best;
      }, { bx, bz });
      if (!deck) console.log('CHYBA: Karlův most chybí v bridges.named');
      else await ev((d) => window.__pp.cam([d.x - d.ux * 40, d.y + 4.5, d.z - d.uz * 40], [d.x + d.ux * 20, d.y + 1.2, d.z + d.uz * 20], { fov: 55 }), deck);
      const bridge = await crowdStats();
      await shot('crowd-bridge');
      await ev((n) => window.__pp.cam([n.x + 260, 180, n.z + 260], [n.x, n.y, n.z], { fov: 50 }), n);
      const high = await crowdStats();
      await shot('crowd-far-square');
      out.crowd = { persons: c.persons, cells: c.cells, close, overview, bridge, high };
      console.log('diváci:', JSON.stringify(out.crowd));
      await ev(() => { window.__pp.camOff(); delete window.game.attractions.newYear.update; });
      await setScene(DAY, 12, 'clear');
      await frames(5);
    }
    // sedící diváci: tribuna Křižíkovy fontány během show (src/attractions/Fountain.ts)
    await placeAt(...FOUNTAIN);
    await ev(() => window.game.attractions.fountain.startShow());
    const seated = await waitInSim(page, () => !!window.game.attractions.fountain.crowd?.ready, { sim: 30 });
    if (!seated) console.log('CHYBA: diváci na tribuně fontány se nepostavili');
    else {
      const f = await ev(() => {
        const c = window.game.attractions.fountain.crowd, p = c.pos, n = c.persons;
        let x = 0, y = 0, z = 0;
        for (let i = 0; i < n; i++) { x += p[i * 3]; y += p[i * 3 + 1]; z += p[i * 3 + 2]; }
        const ctr = window.game.attractions.fountain.center;
        return { n, x: x / n, y: y / n, z: z / n, cx: ctr.x, cz: ctr.z };
      });
      // z bazénu na tribunu (čelem k divákům) a zboku zblízka
      const dx = f.x - f.cx, dz = f.z - f.cz, l = Math.hypot(dx, dz);
      await ev((f) => window.__pp.cam([f.cx + (f.x - f.cx) * 0.35, f.y + 4, f.cz + (f.z - f.cz) * 0.35], [f.x, f.y + 1, f.z], { fov: 60 }), f);
      await shot('crowd-sit');
      await ev(({ f, ux, uz }) => window.__pp.cam([f.x + uz * 9 + ux * 3, f.y + 2, f.z - ux * 9 + uz * 3], [f.x, f.y + 0.8, f.z], { fov: 50 }), { f, ux: dx / l, uz: dz / l });
      await shot('crowd-sit-side');
      out.crowdSit = { persons: f.n, ...(await ev(() => window.game.attractions.fountain.crowd.stats())) };
      console.log('diváci na tribuně:', JSON.stringify(out.crowdSit));
      await ev(() => { window.__pp.camOff(); window.game.attractions.fountain.stopShow(); });
    }
  }

  // --- hráč: stavy zblízka a klouzání chodidel při chůzi a běhu ---
  if (want('player')) {
    await placeAt(...OLD_TOWN);
    out.player = await ev(() => {
      const g = window.game, av = g.player.avatar;
      let mesh = null;
      av.root.traverse((o) => { if (o.isSkinnedMesh || o.isMesh) mesh ??= o; });
      return { tris: window.__pp.tris(mesh.geometry), bones: mesh.skeleton?.bones.length ?? 0, skinned: !!mesh.isSkinnedMesh };
    });
    console.log('hráč:', JSON.stringify(out.player));
    // směr s volným prostorem pro chůzi
    const free = await ev(() => { const p = window.game.player.pos; return window.__pp.freeDir(p.x, p.z, p.y + 1, 40); });
    out.playerSlide = {};
    for (const [mode, keys] of [['walk', ['KeyW']], ['run', ['ShiftLeft', 'KeyW']]]) {
      await placeAt(...OLD_TOWN);
      await ev((yaw) => { window.game.rig.yaw = yaw; }, free.yaw);
      for (const k of keys) await page.keyboard.down(k);
      await waitSim(0.4);
      const s = await ev(async () => {
        const g = window.game, av = g.player.avatar;
        const body = [], feet = [[], []];
        const t0 = g.simTime, render = g.renderer.render;
        // Sonda čte skutečnou pózu a polohu při běžných herních krocích;
        // během samotného vzorkování nevzniká snímek, takže není třeba kreslit.
        g.renderer.render = () => {};
        try {
          while (g.simTime - t0 < 2) {
            await new Promise((r) => requestAnimationFrame(r));
            const t = g.simTime - t0, p = g.player.pos;
            if (body.length && t - body.at(-1).t < 0.045) continue;
            body.push({ t, x: p.x, y: p.y, z: p.z });
            for (const k of [0, 1]) { const v = av.footPoint(k); feet[k].push({ t, x: v.x, y: v.y, z: v.z }); }
          }
        } finally { g.renderer.render = render; }
        return { body, feet };
      });
      for (const k of [...keys].reverse()) await page.keyboard.up(k);
      const per = s.feet.map((f) => footSlide(f, s.body));
      out.playerSlide[mode] = { speed: per[0].bodySpeed, slide: Math.max(...per.map((r) => r.slide)), stanceFrac: per[0].stanceFrac };
      console.log(`klouzání hráče (${mode}):`, JSON.stringify(out.playerSlide[mode]));
    }
    // stavy: animace s vynuceným stavem, hráč stojí; kamera zepředu ze tří čtvrtin
    await placeAt(...OLD_TOWN);
    for (const [name, speed, state] of PLAYER_STATES) {
      await ev(({ speed, state }) => {
        const av = window.game.player.avatar, orig = Object.getPrototypeOf(av).animate;
        av.animate = function (dt) { return orig.call(this, dt, speed, state); };
        // Stejných 0,3 s animace před snímkem, bez čekání na chod celé hry.
        av.animate(0.3);
        const h = window.game.player.heading;
        window.__pp.cam([Math.sin(h + 0.6) * 3.2, 1.5, Math.cos(h + 0.6) * 3.2], [0, 0.95, 0], { fov: 50, follow: true });
      }, { speed, state });
      await shot(`player-${name}`);
    }
    await ev(() => { delete window.game.player.avatar.animate; window.__pp.camOff(); });
  }

  // --- hráč na kole, koloběžce a šlapadle (stojí na místě, šlape vynucenou kadencí) a v sedačce lanovky ---
  if (want('ride')) {
    for (const [name, kind, speed] of RIDE_STATES) {
      const at = await ev((kind) => {
        const g = window.game, p = g.player.pos;
        let best = null;
        for (const v of g.vehicles.vehicles) if (v.kind === kind && !v.occupied && (!best || Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < Math.hypot(best.pos.x - p.x, best.pos.z - p.z))) best = v;
        window.__ride = best;
        return best && { x: best.pos.x, z: best.pos.z };
      }, kind);
      if (!at) { console.log(`CHYBA: vozidlo ${kind} nenalezeno`); continue; }
      await placeAt(...toLatLon(at.x, at.z));
      await ev((speed) => {
        const g = window.game, v = window.__ride;
        g.player.spawn(v.pos.x + 1.5, v.pos.z);
        g.vehicles.enter(v);
        const av = g.player.avatar, orig = Object.getPrototypeOf(av).animate;
        window.__ridePoseReady = false;
        av.animate = function (dt, s, st, r) {
          // První skutečný herní krok dodá stav i rig; přeskoč pouze 0,5 s kadence.
          if (!window.__ridePoseReady) { window.__ridePoseReady = true; dt += 0.5; }
          return orig.call(this, dt, speed, st, r);
        };
        // kamera ze strany zepředu, kde je volno (kola stojí u zdí)
        const h = v.heading, y = v.pos.y + 1.4;
        const a = [1.1, -1.1, 0.5, -0.5, 1.8, -1.8].map((o) => h + o).find((a) => g.collision.rayDistance(v.pos.x, v.pos.z, v.pos.x + Math.sin(a) * 3.6, v.pos.z + Math.cos(a) * 3.6, y) >= 3.5) ?? h + 1.1;
        window.__pp.cam([Math.sin(a) * 3.4, 1.4, Math.cos(a) * 3.4], [0, 0.9, 0], { fov: 50, follow: true });
      }, speed);
      await page.waitForFunction(() => window.__ridePoseReady, null, { timeout: 30_000 * T });
      await shot(`player-${name}`);
      await ev(() => {
        const g = window.game;
        delete g.player.avatar.animate;
        g.vehicles.current.speed = 0;
        g.vehicles.tryExit();
        window.__pp.camOff();
      });
    }
    // sedačková lanovka v Zoo (jezdí podle kalendáře: sobota 5. 12., 12:00)
    await setScene([2026, 12, 5], 12, 'clear');
    const lift = await ev(async () => {
      const g = window.game, z = g.attractions.zoo, st = z.liftStations;
      const { ZOO_PRICES } = await import('/src/attractions/calendar.ts');
      g.economy.money = 100000;
      // Vstup do areálu nesmí spustit odložené vyvedení během dalšího snímku.
      if (!g.attractions.buyTicket('zoo', ZOO_PRICES.adult, 'Vstupné do zoo')) throw new Error('Vstupenka do zoo nebyla vydána');
      g.economy.money = 100000;
      g.player.spawn(st.lower.x + 3, st.lower.z, 0);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      return st.lower;
    });
    // Sedačky musí existovat a být promítnuté ve snímku, místo pevné prodlevy.
    assert(await waitInSim(page, () => !!(window.game.attractions.zoo.built && window.game.attractions.zoo.chairs), { sim: 90 }), 'lanovka v zoo se nepostavila');
    await frames(2);
    await waitGround({ x: lift.x + 3, z: lift.z });
    // jízda nahoru jako po stisku E u dolní stanice (Zoo.startRide)
    const rideStart = await ev(() => {
      const g = window.game, zoo = g.attractions.zoo;
      zoo.startRide(true);
      // Bod snímku po 6,3 s jízdy: 4 m/s po délce lanovky.
      const ride = zoo.ride, s = zoo.liftStations;
      if (ride) {
        const distance = Math.hypot(s.upper.x - s.lower.x, s.upper.z - s.lower.z);
        const step = Math.min(1, 25.2 / distance);
        ride.s = ride.up ? step : 1 - step;
      }
      return g.simTime;
    });
    // Nech hru promítnout polohu sedačky do hráče a kamery.
    await frames(2);
    const riding = await ev(() => window.game.attractions.zoo.riding);
    if (!riding) console.log('CHYBA: jízda lanovkou nezačala', JSON.stringify(lift));
    else {
      await ev(() => {
        const g = window.game, h = g.player.heading;
        window.__pp.cam([Math.sin(h + 0.9) * 3, 0.9, Math.cos(h + 0.9) * 3], [0, 0.2, 0], { fov: 50, follow: true });
      });
      await shot('player-lift');
      await ev(() => window.__pp.camOff());
    }
    // Snímek vznikl za skutečné jízdy. Zbytek dlouhé trasy přeskočíme těsně
    // před konec a necháme hru provést obvyklé dokončení i výstup hráče.
    await ev(() => {
      const ride = window.game.attractions.zoo.ride;
      if (ride) ride.s = ride.up ? 0.9999 : 0.0001;
    });
    // Lanovka urazí vzdálenost stanic rychlostí 4 m/s; rezerva 50 % na celé jízdě.
    const rideLimit = await ev(() => { const s = window.game.attractions.zoo.liftStations; return Math.hypot(s.upper.x - s.lower.x, s.upper.z - s.lower.z) / 4 * 1.5; });
    const state = () => ev(start => { const g = window.game, z = g.attractions.zoo; return { riding: z.riding, progress: z.ride?.s ?? null, sim: g.simTime - start }; }, rideStart);
    try {
      const done = await page.waitForFunction(({ start, limit }) => {
        const g = window.game, sim = g.simTime - start;
        return !g.attractions.zoo.riding ? 'done' : sim >= limit ? 'sim-timeout' : false;
      }, { start: rideStart, limit: rideLimit }, { timeout: 90_000 * T });
      const outcome = await done.jsonValue();
      await done.dispose();
      if (outcome !== 'done') throw new Error('překročen simulovaný čas jízdy');
    } catch (error) {
      throw new Error(`Lanovka nedojela: ${JSON.stringify(await state())}, limit simulace ${rideLimit.toFixed(2)} s`, { cause: error });
    }
    await setScene(DAY, 12, 'clear');
  }

  // --- pohled z první osoby (KeyV): dopředu a dolů na vlastní tělo, v chůzi ---
  if (want('fp')) {
    await placeAt(...OLD_TOWN);
    const free = await ev(() => { const p = window.game.player.pos; return window.__pp.freeDir(p.x, p.z, p.y + 1, 40); });
    await ev((yaw) => { const g = window.game; g.rig.yaw = yaw; g.rig.pitch = 0; }, free.yaw);
    await page.keyboard.press('KeyV');
    await frames(3);
    out.fp = await ev(() => ({ firstPerson: window.game.rig.firstPerson, headHidden: window.game.player.avatar.firstPerson }));
    const [fpX, fpZ] = toLocal(...OLD_TOWN);
    const fpPos = await ev(() => ({ x: window.game.player.pos.x, z: window.game.player.pos.z }));
    assert.ok(Math.hypot(fpPos.x - fpX, fpPos.z - fpZ) < 2, 'pohled první osoby není na Staroměstském náměstí');
    await shot('player-fp');
    for (const [name, pitch] of [['fp-down', 1.1], ['fp-down-steep', 1.35]]) {
      await ev((pitch) => { window.game.rig.pitch = pitch; }, pitch);
      await page.keyboard.down('KeyW');
      await waitSim(0.45);
      await shot(`player-${name}`);
      await page.keyboard.up('KeyW');
    }
    await page.keyboard.press('KeyV');
    await ev(() => { window.game.rig.pitch = 0.2; });
  }

  // --- NPC (zákazník taxi apod.): varianty vedle sebe ---
  if (want('npc')) {
    await placeAt(...OLD_TOWN);
    out.npc = await ev(async () => {
      const g = window.game, Avatar = g.player.avatar.constructor, p = g.player.pos;
      const free = window.__pp.freeDir(p.x, p.z, p.y + 1, 30);
      const fx = Math.sin(free.yaw), fz = Math.cos(free.yaw), rx = fz, rz = -fx;
      // varianty jako zákazník taxi (TaxiJob): generátor C1a v zimě (postava, věk, výška, účes, oblečení)
      const { generatePerson } = await import('/src/people/generator.ts');
      const looks = [3, 8, 21, 34, 55, 89].map((seed) => generatePerson(seed, { temp: 2, month: 12 }));
      const cx = p.x + fx * 6, cz = p.z + fz * 6;
      window.__npcs = looks.map((o, i) => {
        const av = Avatar.fromLook(o), x = cx + rx * (i - 2.5) * 0.9, z = cz + rz * (i - 2.5) * 0.9;
        av.root.position.set(x, g.collision.groundAt(x, z).y, z);
        av.root.lookAt(p.x, av.root.position.y, p.z);
        av.animate(0.35 * i, 0);
        g.scene.add(av.root);
        return av;
      });
      const y = g.collision.groundAt(cx, cz).y;
      window.__pp.cam([p.x + fx * 2, y + 1.6, p.z + fz * 2], [cx, y + 0.95, cz], { fov: 50 });
      return { variants: looks.length };
    });
    await shot('npc-variants');
    await ev(() => { for (const av of window.__npcs) av.dispose(); window.__pp.camOff(); });
  }

  // --- 20 zákazníků taxi: renderer.info.memory (geometrie, textury) se nezvýší (C3a) ---
  if (want('taxi')) {
    await placeAt(...OLD_TOWN);
    await ev(() => {
      const g = window.game, p = g.player.pos;
      const Ctor = g.vehicles.vehicles.find((v) => v.kind === 'car' || v.kind === 'taxi').constructor;
      const taxi = new Ctor('taxi', p.x, p.z, g.player.heading, '#fff');
      g.vehicles.addVehicle(taxi);
      g.vehicles.enter(taxi);
      window.__taxi = taxi;
      g.taxi.duty.permitUntil = g.time.abs + 86400 * 365; // průkaz řidiče taxi (#198)
      // Jedno blízké místo nástupu v záběru, ale mimo desetimetrový okruh mise.
      // Měníme jen zdroj souřadnic; nástup i uvolnění postavy obstará hra.
      const home = taxi.pos.clone();
      const { yaw } = window.__pp.freeDir(home.x, home.z, p.y + 1, 16);
      const x = home.x + Math.sin(yaw) * 13, z = home.z + Math.cos(yaw) * 13;
      const y = g.collision.groundAt(x, z).y;
      g.vehicles.randomRoadPoint = () => ({ x, z });
      window.__pp.cam([home.x, y + 2.2, home.z], [x, y + 1, z]);
      window.__taxiHome = home;
    });
    /** Paměť čteme ve stejné úloze jako zrušení jízdy, před vznikem dalšího zákazníka. */
    const customer = (final = false, atDoor = false) => ev(async ({ final, atDoor }) => {
      const g = window.game, tj = g.taxi, v = window.__taxi;
      const { STATE } = await import('/src/people/rig.ts');
      const pickup = g.vehicles.randomRoadPoint();
      tj.accept({ pickup, stops: [{ x: pickup.x + 450, z: pickup.z, lm: { name: 'Cíl' } }], metres: 450 }, v);
      const c = tj.customer, mission = g.missions.current;
      if (!c || mission?.kind !== 'taxi' || mission.step !== 0 || c.state !== STATE.WAVE) throw new Error('taxi: zakázka nezačala čekat na nástup');
      const mesh = g.people.mesh, after = mesh.onAfterRender;
      let drawn = false, finishDraw;
      const rendered = new Promise(resolve => { finishDraw = resolve; });
      mesh.onAfterRender = function (...args) {
        after.apply(this, args);
        if (this.getVisibleAt(c.id)) { drawn = true; finishDraw(); }
      };
      try {
        // Skonči hned po skutečném vykreslení; zachovej původní mez 0,2 s.
        await Promise.race([rendered, g.waitSim(0.2)]);
      } finally { mesh.onAfterRender = after; }
      if (!drawn) throw new Error('taxi: zákazník se nevykreslil');
      if (atDoor) {
        // Hra dál provede nástup; opakovanou chůzi ke dveřím už ověřil zahřívací zákazník.
        const co = Math.cos(v.heading), si = Math.sin(v.heading);
        v.pos.set(c.x - co * 1.1 + si * 0.6, c.y, c.z + si * 1.1 + co * 0.6);
      } else v.pos.set(c.x, c.y, c.z);
      v.speed = 0;
      let walkedToDoor = false;
      for (let until = g.simTime + 3; mission.id === g.missions.current?.id && g.missions.current.step === 0 && g.simTime < until;) {
        await new Promise(requestAnimationFrame);
        walkedToDoor ||= Boolean(c.target);
      }
      if (!atDoor && !walkedToDoor) throw new Error('taxi: zahřívací zákazník nešel ke dveřím');
      const boarded = tj.customer === c && c.state === STATE.SIT && g.missions.current?.id === mission.id && g.missions.current.step === 1;
      g.missions.cancel(mission.id);
      v.pos.copy(window.__taxiHome);
      const res = { ok: boarded && !tj.customer && !g.missions.current && !g.people.slots.active[c.id], mem: { ...g.renderer.info.memory }, leaked: null };
      if (final && window.__geoNew) {
        const owner = new Map();
        g.scene.traverse((o) => { if (o.geometry) owner.set(o.geometry, o.name || o.type); });
        res.leaked = [...window.__geoNew].map((geo) => ({ owner: owner.get(geo) ?? '?', avatar: !!geo.attributes.aPart, vertices: geo.attributes.position?.count ?? 0 }));
        Object.getPrototypeOf(g.player.avatar.mesh.geometry).addEventListener = window.__geoHook;
        window.__geoNew = null;
      }
      return res;
    }, { final, atDoor });
    // první zákazník zahřeje program a sdílené kosti; měří se od druhého, pak 20 dalších
    assert.ok((await customer()).ok, 'taxi: zahřívací nástup a zrušení');
    // geometrie, které renderer během testu poprvé nahrál a neuvolnil (k určení původu případného přírůstku)
    await ev(() => {
      const proto = Object.getPrototypeOf(window.game.player.avatar.mesh.geometry);
      const orig = proto.addEventListener;
      window.__geoNew = new Set();
      window.__geoHook = orig;
      proto.addEventListener = function (type, fn) {
        if (type === 'dispose' && window.__geoNew) {
          window.__geoNew.add(this);
          orig.call(this, 'dispose', () => window.__geoNew?.delete(this));
        }
        return orig.call(this, type, fn);
      };
    });
    const baseline = await customer(false, true);
    assert.ok(baseline.ok, 'taxi: výchozí nástup a zrušení');
    const m0 = baseline.mem;
    let ok = 0, last = null;
    for (let i = 0; i < 20; i++) { last = await customer(i === 19, true); ok += last.ok ? 1 : 0; }
    const m1 = last.mem, leaked = last.leaked ?? [];
    const avatarLeak = leaked.filter((l) => l.avatar).length;
    out.taxi = { customers: ok, before: m0, after: m1, newGeometries: leaked };
    if (leaked.length) console.log('nové neuvolněné geometrie:', JSON.stringify(leaked));
    // přírůstek mimo postavy (streaming světa, provoz) se hlásí, ale za únik postav se nepovažuje
    console.log('taxi:', JSON.stringify({ customers: ok, before: m0, after: m1 }), avatarLeak ? 'CHYBA: zůstaly geometrie postav' : m1.geometries <= m0.geometries ? 'geometrie OK' : 'geometrie postav OK, přírůstek z jiných systémů');
    if (ok < 20) errors.push(`taxi: jen ${ok} zákazníků z 20`);
    if (avatarLeak) errors.push(`taxi: ${avatarLeak} geometrií postav neuvolněno`);
    await ev(() => {
      const g = window.game;
      g.vehicles.current.speed = 0; g.vehicles.tryExit();
      delete g.vehicles.randomRoadPoint; window.__pp.camOff();
    });
  }
} catch (e) {
  errors.push('výjimka: ' + e.message);
}

writeFileSync(`${dir}/people.json`, JSON.stringify(out, null, 2));
console.log(`souhrn: ${dir}/people.json (${out.shots.length} snímků)`);
console.log(errors.length ? 'CHYBY:\n  ' + errors.slice(0, 20).join('\n  ') : 'bez chyb v konzoli');
await browser.close();
process.exit(errors.length ? 1 : 0);
