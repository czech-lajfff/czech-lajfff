// Přechody v prohlížeči (#50): hráč stojí postupně na pěti místech v centru (mimo vozovku) a hra běží (výchozí
// 5 min, na každém místě od 9:00 za jasna). Měří střety chodců s auty a tramvajemi (vlastní detekce stejná pro main i větev), čekání aut, průměrnou
// rychlost aut, chodce na zebře mimo přecházení, počet přejití a chyby v konzoli; na konci snímek přechodu.
// Důvod čekání auta (Traffic HOLD, i ve frontě za vozem): 1 obsazený přechod, 2 červená, 3 přednost v křižovatce,
// 4 hráč, 5 vůz MHD, 6 slepá ulice, 7 zip, 8 fronta za vozem stojícím u okraje (A2b; do čekání mimo přechod a červenou
// se nepočítá, stání trvá 10–40 s), 0 jiné.
// Střet (#109): vypíše okolnosti (místo, přechod a jeho semafor, rychlosti, doba snímku, kde chodec byl a zda
// přecházel, směr a stav vozu MHD) a uloží snímek shora (hra je po dobu snímku zastavená, nejvýš --hitShots).
// Vůz MHD se počítá po koleji (body soupravy po 1 m, jako zakřivený pás), ne obdélníkem přes tětivu oblouku,
// který by v zatáčce zasáhl i chodník vedle koleje; při střetu se vypíše i výsledek obdélníku (rect).
// Simulovaná zátěž: --stall=MS (každý snímek s pravděpodobností --stallP, výchozí 0,15, zdrží hlavní vlákno
// o 0–MS ms; hra omezuje dt na 50 ms), --spots=1,2 (jen vybraná místa, číslováno od 1).
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/crossings.mjs [--minutes=5] [--stall=60] [--shots=test-results/crossings]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const MINUTES = Number(arg('minutes', 5));
const STALL = Number(arg('stall', 0));
const STALL_P = Number(arg('stallP', 0.15));
const HIT_SHOTS = Number(arg('hitShots', 4));
const shots = arg('shots', 'test-results/crossings');
mkdirSync(shots, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 120_000 });
await page.evaluate(() => { const g = window.game; g.roads.nav.voice = false; });

const ALL_SPOTS = [
  { name: 'Václavské nám. (dolní)', lat: 50.08390, lon: 14.42440 },
  { name: 'Národní třída', lat: 50.08155, lon: 14.41850 },
  { name: 'Karlovo nám.', lat: 50.07640, lon: 14.41870 },
  { name: 'nám. Republiky', lat: 50.08800, lon: 14.42800 },
  { name: 'I. P. Pavlova', lat: 50.07500, lon: 14.43050 },
];
const pick = arg('spots', '');
const SPOTS = pick ? pick.split(',').map((i) => ALL_SPOTS[Number(i) - 1]).filter(Boolean) : ALL_SPOTS;
const perSpot = (MINUTES * 60) / ALL_SPOTS.length;
const total = { frames: 0, vSum: 0, vN: 0, pedHits: 0, tramHits: 0, busHits: 0, wait20: 0, wait20free: 0, zebra: 0, zebraMax: 0, crossed: 0, gaveUp: 0, peds: 0, cars: 0, rectOnly: 0, longFrames: 0 };
let shotN = 0;

/** měřicí smyčka v prohlížeči; vrací se po uplynutí času, nebo dřív při střetu, ze kterého se má udělat snímek */
const measure = (opts) => page.evaluate(async ({ x0, z0, seconds, stall, stallP, wantShot, fresh }) => {
  const g = window.game, gr = g.roads.graph, xi = g.roads.traffic.crossings;
  if (fresh) {
    // místo mimo vozovku: nejbližší bod do 60 m, který je ≥ 12 m od silnice pro auta
    let px = x0, pz = z0;
    outer: for (let rr = 0; rr <= 60; rr += 4) for (let a = 0; a < 16; a++) {
      const x = x0 + Math.cos(a / 16 * Math.PI * 2) * rr, z = z0 + Math.sin(a / 16 * Math.PI * 2) * rr;
      const n = gr.nearest(x, z, 'car', 40);
      if (!n || n.dist > 12) { px = x; pz = z; break outer; }
    }
    // stejné podmínky na každém místě: 9:00, jasno (hustota chodců i aut závisí na hodině a počasí)
    g.time.seconds = 9 * 3600; g.city.weather.force('clear', 24, true);
    g.player.spawn(px, pz, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    for (let k = 0; k < 200 && !g.world.isAreaLoaded(px, pz, 500); k++) await new Promise((res) => setTimeout(res, 100));
    await new Promise((res) => setTimeout(res, 4000)); // provoz a chodci se rozjedou
    window.__xs = {
      st0: { ...(g.peds.stats ?? {}) }, elapsed: 0,
      acc: { frames: 0, vSum: 0, vN: 0, pedHits: 0, tramHits: 0, busHits: 0, zebra: 0, zebraMax: 0, peds: 0, cars: 0, rectOnly: 0, longFrames: 0 },
      cd: new Map(), rcd: new Map(), hits: [], rects: [], waited: new Set(), waitedFree: new Set(), why: {}, reason: new Map(),
    };
  }
  const S = window.__xs, acc = S.acc;
  const peds = () => g.peds.peds ?? [];
  const cars = g.roads.traffic.cars;
  const road = (k) => k === 'tram' || k === 'bus' || k === 'trolleybus';
  const r1 = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v);
  // semafor (kopie src/roads/signals.ts: PHASE, ctrlOffset, signalColor, greenLeft)
  const GREEN = 17, AMBER = 3, HALF = 22, CYCLE = 44;
  const offset = (ctrl) => { let x = (ctrl * 2654435761) >>> 0; x ^= x >>> 15; return (x % 1000) / 1000 * CYCLE; };
  const local = (ctrl, group) => { let p = (g.roads.traffic.t + offset(ctrl)) % CYCLE; if (p < 0) p += CYCLE; return group === 0 ? p : (p + HALF) % CYCLE; };
  const color = (ctrl, group) => { const l = local(ctrl, group); return l < GREEN ? 'green' : l < GREEN + AMBER ? 'amber' : 'red'; };
  // vozy MHD: obdélník přes tětivu soupravy (roadBodies) a body na koleji po 1 m (skutečný tvar v oblouku)
  const transitBodies = () => {
    const out = [];
    for (const c of g.transitSys.cars) {
      if (!road(c.kind) || c.kind === 'funicular' || !(c.mesh.visible || c.extra?.some((m) => m.visible))) continue;
      const tr = c.line.track, L = tr.length;
      const f = Math.min(L, Math.max(0, c.s)), b = Math.min(L, Math.max(0, c.s - c.length));
      const [fx, fz] = tr.sample(f), [bx, bz] = tr.sample(b), [mx, mz, mh] = tr.sample(Math.min(L, Math.max(0, c.s - c.length / 2)));
      out.push({ car: c, kind: c.kind, x: mx, z: mz, h: fx === bx && fz === bz ? mh : Math.atan2(fx - bx, fz - bz), length: c.length, fx, fz, bx, bz });
    }
    return out;
  };
  // nejbližší bod koleje soupravy k bodu: vzdálenost od osy a poloha od čela (m)
  const trackNear = (t, x, z) => {
    const tr = t.car.line.track, L = tr.length;
    let best = Infinity, at = 0;
    for (let k = 0; k <= t.length; k += 1) {
      const s = t.car.s - k;
      if (s < 0 || s > L) continue;
      const [px, pz] = tr.sample(s);
      const d = Math.hypot(px - x, pz - z);
      if (d < best) { best = d; at = k; }
    }
    return { d: best, fromFront: at };
  };
  const rectHit = (t, x, z) => {
    const dx = x - t.x, dz = z - t.z, fx = Math.sin(t.h), fz = Math.cos(t.h);
    return Math.abs(dx * fx + dz * fz) < t.length / 2 + 0.2 && Math.abs(dx * fz - dz * fx) < 1.5;
  };
  // okolnosti střetu
  const describe = (p, kind, obj, frameMs) => {
    const near = xi ? xi.near(p.x, p.z, 30) : [];
    let xc = null, bd = Infinity;
    for (const c of near) { const d = Math.hypot(p.x - c.x, p.z - c.z); if (d < bd) { bd = d; xc = c; } }
    const x = p.xing;
    const own = x?.c ?? null;
    const cr = own ?? xc;
    let where = 'mimo přechod';
    const crossing = cr && (() => {
      const dx = p.x - cr.x, dz = p.z - cr.z;
      const across = dx * cr.ax + dz * cr.az, along = dx * cr.az - dz * cr.ax;
      if (Math.abs(along) < 2.5 && Math.abs(across) < cr.hw) where = 'na přechodu (vozovka)';
      else if (Math.abs(along) < 2.5 && Math.abs(across) < cr.half + 0.5) where = 'na přechodu (u obrubníku)';
      return {
        id: cr.id, own: !!own, dist: r1(Math.hypot(dx, dz)), across: r1(across), along: r1(along), hw: r1(cr.hw), half: r1(cr.half),
        ctrl: cr.ctrl, tram: cr.tram, ai: cr.ai,
        pedLight: cr.ctrl >= 0 ? color(cr.ctrl, cr.group === 0 ? 1 : 0) : null, carLight: cr.ctrl >= 0 ? color(cr.ctrl, cr.group) : null,
        danger: cr.carStamp === xi.carFrame && cr.danger, pedsOn: cr.pedStamp === xi.pedFrame ? cr.peds.length : 0,
        carWait: cr.carStamp === xi.carFrame ? r1(cr.carWait) : 0,
      };
    })();
    const rn = gr.nearest(p.x, p.z, 'car', 30);
    const roadW = rn ? gr.d.ways.w[gr.d.edges.way[rn.edge]] / 2 : 0;
    if (where === 'mimo přechod' && rn && rn.dist < roadW) where = 'na vozovce mimo přechod';
    const ped = {
      x: Math.round(p.x), z: Math.round(p.z), v: r1(Math.hypot(p.vx, p.vz)), state: p.state,
      xing: x ? { walking: x.walking, wait: r1(x.wait), q: r1(x.q), len: r1(x.len), seg: x.q < x.cum[1] ? 'k obrubníku' : x.q < x.cum[2] ? 'přes vozovku' : 'od obrubníku' } : null,
      roadDist: rn ? r1(rn.dist) : null, roadHalf: r1(roadW), path: p.path?.key,
    };
    const out = { kind, where, frameMs: r1(frameMs), gameT: r1(g.roads.traffic.t), ped, crossing };
    if (kind === 'car') {
      const c = obj, fx = Math.sin(c.h), fz = Math.cos(c.h), dx = p.x - c.x, dz = p.z - c.z;
      out.car = { kind: c.spec.kind, v: r1(c.v), hold: c.hold, wait: r1(c.wait), lane: c.lane, laneT: r1(c.laneT), izs: !!c.izs, park: c.park, edge: c.edge, forward: c.forward, x: Math.round(c.x), z: Math.round(c.z), along: r1(dx * fx + dz * fz), side: r1(dx * fz - dz * fx) };
      if (cr) {
        // směr auta vůči přechodu: čelem k přechodu (vzdálenost) nebo už za ním
        const ex = cr.x - c.x, ez = cr.z - c.z;
        out.car.toCrossing = r1(ex * fx + ez * fz);
      }
    } else {
      const t = obj, tc = t.car, fx = Math.sin(t.h), fz = Math.cos(t.h), dx = p.x - t.x, dz = p.z - t.z;
      const tn = trackNear(t, p.x, p.z);
      out.transit = {
        kind: t.kind, line: tc.line?.route?.short, v: r1(tc.speed), dwell: r1(tc.dwell), length: r1(t.length), along: r1(dx * fx + dz * fz), side: r1(dx * fz - dz * fx),
        trackDist: r1(tn.d), fromFront: tn.fromFront, rect: rectHit(t, p.x, p.z),
      };
      if (cr) {
        // tramvaj vůči přechodu: zleva / zprava podle osy přechodu (konec 0 → 1) a vzdálenost čela od přechodu
        const fcx = cr.x - t.fx, fcz = cr.z - t.fz;
        out.transit.fromSide = (fx * cr.az - fz * cr.ax) > 0 ? 'A' : 'B';
        out.transit.frontToCrossing = r1(fcx * fx + fcz * fz);
      }
    }
    return out;
  };
  let lastNow = performance.now();
  return await new Promise((res) => {
    const f = () => {
      const now = performance.now();
      const frameMs = now - lastNow; lastNow = now;
      if (frameMs > 40) acc.longFrames++;
      S.elapsed += frameMs / 1000; // skutečný čas; pauza pro snímek střetu se nepočítá (lastNow se po ní nastaví znovu)
      acc.frames++;
      g.rig.yaw += 0.002;
      for (const c of cars) {
        acc.vSum += c.v; acc.vN++;
        // důvod čekání: poslední nenulový (v snímku rozjezdu už je 0)
        if (c.hold) S.reason.set(c.id, c.hold);
        if (c.wait > 20) { S.waited.add(c.id); const r = S.reason.get(c.id) ?? c.hold ?? -1; if (r !== 1 && r !== 2 && r !== 8) { S.waitedFree.add(c.id); S.why[c.id] = r; } }
      }
      // střety: kapsle auta a vůz MHD po koleji (pás 1,25 m + 0,25 m od osy po délce soupravy)
      const transit = transitBodies();
      let shot = null;
      for (const p of peds()) {
        if ((S.cd.get(p) ?? 0) > now) continue;
        let hit = null, obj = null;
        for (const c of cars) {
          const dx = p.x - c.x, dz = p.z - c.z;
          if (dx * dx + dz * dz > 25 || Math.abs(p.y - c.y) > 2.5) continue;
          const fx = Math.sin(c.h), fz = Math.cos(c.h);
          const t = Math.max(-c.spec.capsuleHalf, Math.min(c.spec.capsuleHalf, dx * fx + dz * fz));
          if (Math.hypot(dx - fx * t, dz - fz * t) < c.spec.capsuleRadius + 0.25) { hit = 'car'; obj = c; break; }
        }
        if (!hit) for (const t of transit) {
          if (Math.abs(p.x - t.x) > t.length || Math.abs(p.z - t.z) > t.length) continue;
          const rect = rectHit(t, p.x, p.z);
          if (trackNear(t, p.x, p.z).d < 1.5) { hit = t.kind === 'tram' ? 'tram' : 'bus'; obj = t; break; }
          if (rect && (S.rcd.get(p) ?? 0) <= now) { acc.rectOnly++; S.rcd.set(p, now + 3000); if (S.rects.length < 6) S.rects.push(describe(p, t.kind, t, frameMs)); }
        }
        if (hit) {
          S.cd.set(p, now + 3000); acc[hit === 'car' ? 'pedHits' : hit === 'tram' ? 'tramHits' : 'busHits']++;
          const d = describe(p, hit, obj, frameMs);
          if (S.hits.length < 12) S.hits.push(d);
          if (wantShot && !shot) shot = { x: p.x, y: p.y, z: p.z, n: S.hits.length };
        }
      }
      if (acc.frames % 30 === 0) {
        const z = g.peds.pedsOnZebra ? g.peds.pedsOnZebra() : 0;
        acc.zebra += z; acc.zebraMax = Math.max(acc.zebraMax, z);
        acc.peds += peds().length; acc.cars += cars.length;
      }
      // simulovaná zátěž: dlouhý snímek (hra omezuje dt na 50 ms)
      if (stall > 0 && Math.random() < stallP) { const until = performance.now() + Math.random() * stall; while (performance.now() < until) { /* zdržení */ } }
      if (shot) {
        // zastavit hru (pauza bez menu) a kameru nad místo střetu, snímek pořídí node
        g.pauseMenu.open = true;
        g.camera.position.set(shot.x + 9, shot.y + 14, shot.z + 9); g.camera.lookAt(shot.x, shot.y, shot.z); g.camera.updateMatrixWorld();
        res({ shot });
        return;
      }
      if (S.elapsed < seconds) requestAnimationFrame(f);
      else {
        const st = g.peds.stats ?? {};
        const whyN = {}; for (const k of Object.values(S.why)) whyN[k] = (whyN[k] ?? 0) + 1;
        res({ done: { ...acc, hits: S.hits, rects: S.rects, why: whyN, wait20: S.waited.size, wait20free: S.waitedFree.size, crossed: (st.crossed ?? 0) - (S.st0.crossed ?? 0), gaveUp: (st.gaveUp ?? 0) - (S.st0.gaveUp ?? 0), samples: Math.floor(acc.frames / 30), gameHits: { car: (st.pedHits ?? 0) - (S.st0.pedHits ?? 0), tram: (st.tramHits ?? 0) - (S.st0.tramHits ?? 0), bus: (st.busHits ?? 0) - (S.st0.busHits ?? 0) } } });
      }
    };
    requestAnimationFrame(f);
  });
}, opts);

for (const sp of SPOTS) {
  const [x0, z0] = toLocal(sp.lat, sp.lon);
  let r, fresh = true;
  for (;;) {
    const out = await measure({ x0, z0, seconds: perSpot, stall: STALL, stallP: STALL_P, wantShot: shotN < HIT_SHOTS, fresh });
    fresh = false;
    if (out.done) { r = out.done; break; }
    // snímek střetu (hra stojí), pak pokračovat
    await page.waitForTimeout(120);
    const file = `${shots}/hit-${++shotN}.png`;
    await page.screenshot({ path: file });
    console.log(`  snímek střetu ${file}`);
    await page.evaluate(() => { const g = window.game; g.pauseMenu.open = false; g.clock.getDelta(); });
  }
  for (const h of r.hits) console.log('  střet', JSON.stringify(h));
  // falešný střet obdélníkem přes tětivu (chodec mimo kolej), nepočítá se
  for (const h of r.rects) console.log('  jen obdélník', JSON.stringify(h));
  for (const k of ['frames', 'vSum', 'vN', 'pedHits', 'tramHits', 'busHits', 'wait20', 'wait20free', 'zebra', 'crossed', 'gaveUp', 'rectOnly', 'longFrames']) total[k] += r[k];
  total.zebraMax = Math.max(total.zebraMax, r.zebraMax);
  total.peds += r.peds / Math.max(1, r.samples) / SPOTS.length; total.cars += r.cars / Math.max(1, r.samples) / SPOTS.length;
  const gh = r.gameHits;
  console.log(`${sp.name.padEnd(24)} v̄ ${(r.vSum / Math.max(1, r.vN) * 3.6).toFixed(1).padStart(5)} km/h  střety auto/tram/bus ${r.pedHits}/${r.tramHits}/${r.busHits} (hra ${gh.car}/${gh.tram}/${gh.bus}, jen obdélník MHD ${r.rectOnly})  auta wait>20 s ${r.wait20} (mimo přechod a červenou ${r.wait20free}${r.wait20free ? ' ' + JSON.stringify(r.why) : ''})  na zebře ⌀ ${(r.zebra / Math.max(1, r.samples)).toFixed(2)} max ${r.zebraMax}  přejití ${r.crossed} vzdali ${r.gaveUp}  chodců ⌀ ${Math.round(r.peds / Math.max(1, r.samples))} aut ⌀ ${Math.round(r.cars / Math.max(1, r.samples))}  snímků ${r.frames} (> 40 ms ${r.longFrames})`);
}
console.log(`CELKEM v̄ ${(total.vSum / Math.max(1, total.vN) * 3.6).toFixed(2)} km/h  pedHits ${total.pedHits}  tramHits ${total.tramHits}  busHits ${total.busHits}  wait>20 s ${total.wait20} (mimo přechod a červenou ${total.wait20free})  na zebře max ${total.zebraMax}  přejití ${total.crossed} vzdali ${total.gaveUp}  chodců ⌀ ${Math.round(total.peds)} aut ⌀ ${Math.round(total.cars)}  jen obdélník MHD ${total.rectOnly}  snímků > 40 ms ${total.longFrames}/${total.frames}${STALL ? `  (zátěž ${STALL} ms, p ${STALL_P})` : ''}`);

// snímek: nejbližší přechod s chodcem a stojícím autem
const found = await page.evaluate(async () => {
  const g = window.game, xi = g.roads.traffic.crossings;
  if (!xi) return null;
  for (let k = 0; k < 120; k++) {
    const p = g.player.pos;
    const busy = xi.near(p.x, p.z, 150).filter((c) => c.peds.length && c.pedStamp === xi.pedFrame);
    const withCar = busy.find((c) => g.roads.traffic.cars.some((a) => a.hold === 1 && Math.hypot(a.x - c.x, a.z - c.z) < 25));
    const c = withCar ?? (k > 80 ? busy[0] : null);
    if (c) {
      // hráč na chodníku kousek za koncem přechodu, kamera přes přechod podél silnice
      const ex = c.x + c.ax * (c.half + 2.5), ez = c.z + c.az * (c.half + 2.5);
      const yaw = Math.atan2(c.x - ex, c.z - ez);
      g.player.spawn(ex, ez, yaw); g.rig.yaw = yaw + 0.5; g.rig.pitch = 0.35; g.rig.target.copy(g.player.pos); g.rig.snap();
      return { car: !!withCar, x: Math.round(c.x), z: Math.round(c.z), ctrl: c.ctrl };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
});
if (found) { await page.waitForTimeout(150); await page.screenshot({ path: `${shots}/crossing.png` }); console.log('snímek přechodu:', JSON.stringify(found)); }
if (errors.length) console.log('chyby v konzoli:\n  ' + errors.slice(0, 10).join('\n  '));
else console.log('bez chyb v konzoli');
await browser.close();
