// Pruhy a světla aut v prohlížeči (F5 A2a): hráč stojí postupně na místech s vícepruhovými silnicemi (Magistrála,
// nábřeží, centrum) mimo vozovku a hra běží (výchozí 1 min na místě, 8:00, jasno). Měří překrytí aut provozu
// (kapsle, vlastní detekce stejná pro main i větev), přejetí pruhu (nejkratší odstup a počet aut se dvěma
// přejetími do 8 s), pruh při odbočení z vícepruhové hrany (vpravo z pravého, vlevo z levého), čekání aut,
// průměrnou rychlost, střety chodců (pedHits, tramHits) a chyby v konzoli. Na konci noční snímky světel a blinkrů
// a denní snímek brzdových světel. Na main (bez trasy aut) se měří jen to, co jde.
// A2b: předjíždění (MOBIL), zastavení taxi a dodávek u okraje a nejdelší čekání auta za vozem stojícím u okraje
// na silnici s víc pruhy ve směru (trvalá kolona = čekání přes 15 s). Čekání za stojícím vozem (HOLD 8) se do
// „wait > 20 s“ nepočítá stejně jako přechod a červená.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/traffic-lanes.mjs [--seconds=60] [--shots=test-results/traffic-lanes]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const SECONDS = Number(arg('seconds', 60));
const shots = arg('shots', 'test-results/traffic-lanes');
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
await page.evaluate(() => { const g = window.game; g.roads.nav.voice = false; g.roads.traffic.maxCars = 34; });

const SPOTS = [
  { name: 'Magistrála (Hlavní nádraží)', lat: 50.08300, lon: 14.43420 },
  { name: 'Magistrála (Muzeum)', lat: 50.07930, lon: 14.43200 },
  { name: 'Masarykovo nábřeží', lat: 50.07800, lon: 14.41380 },
  { name: 'Rašínovo nábřeží', lat: 50.07150, lon: 14.41420 },
  { name: 'Národní třída', lat: 50.08155, lon: 14.41850 },
];

/** hráč mimo vozovku poblíž bodu (nejbližší místo ≥ 12 m od silnice pro auta) */
const placeNear = (x0, z0, hour) => page.evaluate(async ({ x0, z0, hour }) => {
  const g = window.game, gr = g.roads.graph;
  let px = x0, pz = z0;
  outer: for (let rr = 0; rr <= 60; rr += 4) for (let a = 0; a < 16; a++) {
    const x = x0 + Math.cos(a / 16 * Math.PI * 2) * rr, z = z0 + Math.sin(a / 16 * Math.PI * 2) * rr;
    const n = gr.nearest(x, z, 'car', 40);
    if (!n || n.dist > 12) { px = x; pz = z; break outer; }
  }
  g.time.seconds = hour * 3600; g.city.weather.force('clear', 24, true);
  g.player.spawn(px, pz, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
  for (let k = 0; k < 200 && !g.world.isAreaLoaded(px, pz, 500); k++) await new Promise((res) => setTimeout(res, 100));
  await new Promise((res) => setTimeout(res, 4000));
  return { px, pz };
}, { x0, z0, hour });

const total = { overlaps: 0, turns: 0, turnsOk: 0, turnsBad: [], fastChanges: 0, changes: 0, minGap: Infinity, vSum: 0, vN: 0, pedHits: 0, tramHits: 0, wait20: 0, leftYields: 0, repicks: 0, upd: 0, updN: 0, overtakes: 0, parks: 0, queueMax: 0, queue1Max: 0 };
for (const sp of SPOTS) {
  const [x0, z0] = toLocal(sp.lat, sp.lon);
  await placeNear(x0, z0, 8);
  const r = await page.evaluate(async ({ seconds }) => {
    const g = window.game, gr = g.roads.graph, d = gr.d, tr = g.roads.traffic;
    const cars = tr.cars;
    const lanesOf = (e) => {
      const f = d.edges.flags[e], oneway = (f & 3) !== 3, l = d.ways.lanes[d.edges.way[e]];
      return oneway ? Math.max(1, l) : Math.max(1, Math.floor(Math.max(1, l) / 2));
    };
    const st0 = { ...(g.peds.stats ?? {}) }, ts0 = { ...tr.stats };
    const acc = { overlapInfo: [], overlaps: 0, turns: 0, turnsOk: 0, turnsBad: [], fastChanges: 0, changes: 0, minGap: Infinity, vSum: 0, vN: 0, upd: 0, updN: 0, queueMax: 0, queue1Max: 0 };
    const pairCd = new Map(), prev = new Map(), lastChange = new Map(), waited = new Set(), whyW = {};
    const caps = (c, t) => [c.x + Math.sin(c.h) * t * c.spec.capsuleHalf, c.z + Math.cos(c.h) * t * c.spec.capsuleHalf];
    const t0 = performance.now();
    await new Promise((res) => {
      const f = () => {
        const now = performance.now();
        g.rig.yaw += 0.002;
        acc.upd += g.roads.perf.avgMs; acc.updN++;
        for (const c of cars) {
          acc.vSum += c.v; acc.vN++;
          if (c.wait > 20 && c.hold !== 1 && c.hold !== 2 && c.hold !== 8 && !waited.has(c.id)) { waited.add(c.id); whyW[c.hold] = (whyW[c.hold] ?? 0) + 1; }
          // fronta za vozem stojícím u okraje (víc pruhů ve směru / jeden pruh)
          if (c.hold === 8 && c.park === 0 && c.v < 0.3) {
            if (lanesOf(c.edge) >= 2) acc.queueMax = Math.max(acc.queueMax, c.wait); else acc.queue1Max = Math.max(acc.queue1Max, c.wait);
          }
          // přejetí pruhu
          if (c.laneChanges !== undefined) {
            const p = prev.get(c.id);
            if (p && c.laneChanges > p.changes) {
              acc.changes++;
              const lc = lastChange.get(c.id);
              if (lc !== undefined) { acc.minGap = Math.min(acc.minGap, (now - lc) / 1000); if (now - lc < 8000) acc.fastChanges++; }
              lastChange.set(c.id, now);
            }
            // odbočka z vícepruhové hrany: pruh před křižovatkou
            if (p && p.edge !== c.edge && p.lanes >= 2 && p.junction && p.side !== 0 && p.laneT >= 1) {
              acc.turns++;
              const ok = p.side < 0 ? p.lane === 0 : p.lane === p.lanes - 1;
              if (ok) acc.turnsOk++; else if (acc.turnsBad.length < 6) acc.turnsBad.push({ id: c.id, side: p.side, lane: p.lane, lanes: p.lanes, x: Math.round(c.x), z: Math.round(c.z) });
            }
            const nx = c.route?.[0];
            const turn = nx?.turn ?? 0;
            prev.set(c.id, { changes: c.laneChanges, edge: c.edge, lane: c.lane, laneT: c.laneT, lanes: lanesOf(c.edge), junction: !!nx?.junction, side: turn < -0.5 ? -1 : turn > 0.5 ? 1 : 0 });
          }
        }
        // překrytí aut provozu (kapsle), jedna událost na dvojici za 3 s
        for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
          const a = cars[i], b = cars[j];
          if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 64 || Math.abs(a.y - b.y) > 2.5) continue;
          let best = Infinity;
          for (const ta of [-1, -0.5, 0, 0.5, 1]) for (const tb of [-1, -0.5, 0, 0.5, 1]) {
            const [ax, az] = caps(a, ta), [bx, bz] = caps(b, tb);
            best = Math.min(best, Math.hypot(ax - bx, az - bz));
          }
          if (best >= a.spec.capsuleRadius + b.spec.capsuleRadius - 0.3) continue;
          const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
          if ((pairCd.get(key) ?? 0) > now) continue;
          pairCd.set(key, now + 3000);
          acc.overlaps++;
          const desc = (c) => ({ e: c.edge, f: c.forward, s: +c.s.toFixed(1), v: +c.v.toFixed(1), lane: c.lane, from: c.fromLane, t: c.laneT === undefined ? undefined : +c.laneT.toFixed(2), hold: c.hold, nx: c.route?.[0]?.edge ?? c.next?.edge, turn: +(c.route?.[0]?.turn ?? c.next?.turn ?? 0).toFixed(2), stun: c.stunned > 0, park: c.park, off: c.latOffset === undefined ? undefined : +c.latOffset.toFixed(2) });
          if (acc.overlapInfo.length < 8) acc.overlapInfo.push({ d: +best.toFixed(2), a: desc(a), b: desc(b) });
        }
        if (now - t0 < seconds * 1000) requestAnimationFrame(f); else res();
      };
      requestAnimationFrame(f);
    });
    const st = g.peds.stats ?? {};
    return { ...acc, overtakes: (tr.stats.overtakes ?? 0) - (ts0.overtakes ?? 0), parks: (tr.stats.parks ?? 0) - (ts0.parks ?? 0), wait20: waited.size, whyW, pedHits: (st.pedHits ?? 0) - (st0.pedHits ?? 0), tramHits: (st.tramHits ?? 0) - (st0.tramHits ?? 0), leftYields: (tr.stats.leftYields ?? 0) - (ts0.leftYields ?? 0), repicks: (tr.stats.repicks ?? 0) - (ts0.repicks ?? 0), cars: cars.length };
  }, { seconds: SECONDS });
  for (const k of ['overlaps', 'turns', 'turnsOk', 'fastChanges', 'changes', 'vSum', 'vN', 'pedHits', 'tramHits', 'wait20', 'leftYields', 'repicks', 'upd', 'updN', 'overtakes', 'parks']) total[k] += r[k];
  total.queueMax = Math.max(total.queueMax, r.queueMax); total.queue1Max = Math.max(total.queue1Max, r.queue1Max);
  total.minGap = Math.min(total.minGap, r.minGap);
  total.turnsBad.push(...r.turnsBad);
  if (process.argv.includes('--debug')) for (const o of r.overlapInfo) console.log('  překrytí', JSON.stringify(o));
  console.log(`${sp.name.padEnd(28)} v̄ ${(r.vSum / Math.max(1, r.vN) * 3.6).toFixed(1).padStart(5)} km/h  překrytí ${r.overlaps}  přejetí ${r.changes} (do 8 s ${r.fastChanges}, min ${Number.isFinite(r.minGap) ? r.minGap.toFixed(1) : '–'} s)  odbočky z víceproudé ${r.turnsOk}/${r.turns} ve správném pruhu  vlevo přednost ${r.leftYields}  jiná odbočka ${r.repicks}  pedHits ${r.pedHits} tramHits ${r.tramHits}  wait>20 s ${r.wait20}${r.wait20 ? ' ' + JSON.stringify(r.whyW) : ''}  předjetí ${r.overtakes}  zastavení ${r.parks} (fronta za ním max ${r.queueMax.toFixed(1)} s, 1 pruh ${r.queue1Max.toFixed(1)} s)  update ⌀ ${(r.upd / Math.max(1, r.updN)).toFixed(2)} ms  aut ${r.cars}`);
}
console.log(`CELKEM v̄ ${(total.vSum / Math.max(1, total.vN) * 3.6).toFixed(2)} km/h  překrytí ${total.overlaps}  přejetí ${total.changes} (do 8 s ${total.fastChanges})  odbočky ${total.turnsOk}/${total.turns} ve správném pruhu  pedHits ${total.pedHits}  tramHits ${total.tramHits}  wait>20 s ${total.wait20}  předjetí ${total.overtakes}  zastavení ${total.parks} (fronta za stojícím vozem max ${total.queueMax.toFixed(1)} s, na 1 pruhu ${total.queue1Max.toFixed(1)} s)  update ⌀ ${(total.upd / Math.max(1, total.updN)).toFixed(2)} ms`);
if (total.turnsBad.length) console.log('odbočky ze špatného pruhu:', JSON.stringify(total.turnsBad.slice(0, 6)));

// snímky: kamera za autem, které bliká (odbočka nebo přejetí), v noci; ve dne za brzdícím autem
const shotBehind = async (file, hour, pick, front = false) => {
  await page.evaluate((hour) => { const g = window.game; g.time.seconds = hour * 3600; g.time.paused = true; }, hour);
  const ok = await page.evaluate(async ({ pick, front }) => {
    const g = window.game, tr = g.roads.traffic;
    for (let k = 0; k < 160; k++) {
      const p = g.player.pos;
      const c = tr.cars.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) < 250).find((c) => (pick === 'blink' ? c.blink !== 0 && c.v > 1 : pick === 'any' ? c.v > 3 : pick === 'park' ? c.park === 2 : c.brake > 0 && c.v < 0.5));
      // taxi a dodávky zastavují náhodně: pro snímek požádat o zastavení hned
      if (pick === 'park') for (const o of tr.cars) if (o.spec.kind !== 'car' && Math.hypot(o.x - p.x, o.z - p.z) < 200) tr.requestStop?.(o);
      if (c) {
        // pěšky za autem kousek stranou, kamera k autu
        // auto se zastaví (provoz stojí, světla dál blikají), hráč kousek za ním a stranou, kamera míří k autu
        tr.enabled = false;
        const k = front ? 14 : -10;
        const bx = c.x + Math.sin(c.h) * k - Math.cos(c.h) * 3, bz = c.z + Math.cos(c.h) * k + Math.sin(c.h) * 3;
        const yaw = Math.atan2(c.x - bx, c.z - bz);
        g.player.spawn(bx, bz, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.1; g.rig.target.copy(g.player.pos); g.rig.snap();
        g.player.avatar.root.visible = false; // postava by auto zakryla
        return { id: c.id, blink: c.blink, brake: c.brake > 0, park: c.park, off: c.latOffset };
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  }, { pick, front });
  if (!ok) { console.log(`snímek ${file}: vhodné auto nenalezeno`); return; }
  await page.waitForTimeout(400);
  // blinkr: snímat, dokud není rozsvícený (počet instancí světel je nejvyšší)
  let best = -1;
  for (let k = 0; k < (pick === 'blink' || pick === 'park' ? 12 : 1); k++) {
    const n = await page.evaluate(() => window.game.roads.traffic.view?.carLights?.count ?? 0);
    if (n > best) { best = n; await page.screenshot({ path: `${shots}/${file}` }); }
    if (k && n < best) break;
    await page.waitForTimeout(110);
  }
  await page.evaluate(() => { const g = window.game; g.roads.traffic.enabled = true; g.player.avatar.root.visible = true; });
  console.log(`snímek ${file}:`, JSON.stringify(ok));
};
{
  const [x0, z0] = toLocal(SPOTS[0].lat, SPOTS[0].lon);
  await placeNear(x0, z0, 22);
  await shotBehind('night-blink.png', 22, 'blink');
  const info = await page.evaluate(() => { const g = window.game; const L = g.roads.traffic.view?.carLights; return { lights: L?.count ?? -1, visible: L?.visible ?? false, programs: g.renderer.info.programs?.length ?? -1 }; });
  console.log('světla aut v noci:', JSON.stringify(info));
  await shotBehind('night-front.png', 22, 'any', true);
  await placeNear(x0, z0, 13);
  await shotBehind('day-brake.png', 13, 'brake');
  await shotBehind('day-park.png', 13, 'park');
}
if (errors.length) console.log('chyby v konzoli:\n  ' + errors.slice(0, 10).join('\n  '));
else console.log('bez chyb v konzoli');
await browser.close();
