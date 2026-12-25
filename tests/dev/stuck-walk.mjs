// Náhodné trasy hráče (#1214): 200 tras po centru, Kampě, nábřežích, Petříně a Vyšehradě,
// chůze, běh, skok a plavání po 60 s simulovaného času. Pevné semínko, bez renderování:
// pohyb jde přes Player.step pevným krokem 1/60 s nad skutečným terénem a kolizí načtených dlaždic.
// Zaseknutí = při drženém pohybu se hráč 5 s neposune o 0,5 m a nepomůže ani změna směru na
// všechny čtyři strany. Zapisují se i propady pod terén, uvíznutí uvnitř budovy a plavání bez
// cesty ven.
// Použití: GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/stuck-walk.mjs [--json=test-results/stuck-walk.json]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkRenderer, describe, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';

const SEED = 1214;
const ROUTE_SECONDS = 60;
const STUCK_SECONDS = 5;
const STUCK_DISTANCE = 0.5;

// Každá zóna se před simulací načte v okruhu 820 m; trasy začínají v zóně a zůstávají v dosahu dlaždic.
const ZONES = [
  { name: 'centrum', region: 'centrum', x: 0, z: 0, r: 280,
    modes: { walk: 14, run: 13, jump: 13 } },
  { name: 'Kampa', region: 'Kampa', x: -850, z: 300, r: 240,
    modes: { walk: 8, run: 8, jump: 8, swim: 16 } },
  { name: 'Smetanovo/Masarykovo nábřeží', region: 'nábřeží', x: -650, z: 850, r: 210,
    modes: { walk: 1, run: 1, swim: 8 } },
  { name: 'Rašínovo nábřeží', region: 'nábřeží', x: -560, z: 1550, r: 220,
    modes: { walk: 1, run: 1, swim: 8 } },
  { name: 'Janáčkovo nábřeží', region: 'nábřeží', x: -880, z: 1100, r: 200,
    modes: { walk: 1, run: 2, jump: 3, swim: 4 } },
  { name: 'Podolské nábřeží', region: 'nábřeží', x: -540, z: 2200, r: 220,
    modes: { walk: 2, run: 1, jump: 3, swim: 4 } },
  { name: 'Petřín', region: 'Petřín', x: -1600, z: 550, r: 340,
    modes: { walk: 14, run: 13, jump: 13 } },
  { name: 'Vyšehrad', region: 'Vyšehrad', x: -380, z: 2380, r: 420,
    modes: { walk: 9, run: 11, jump: 10, swim: 10 } },
];

const jsonArg = process.argv.find(a => a.startsWith('--json='));
const reportPath = jsonArg ? jsonArg.slice('--json='.length) : 'test-results/stuck-walk.json';

const browser = await launchBrowser({ longRun: true });
try {
  console.log('prohlížeč:', describe(browser));
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(0);
  await fixClock(page, [2026, 6, 15, 10]);
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  const base = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  base.searchParams.set('quality', 'low');
  await page.goto(base.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page, { buttonTimeout: 180_000, timeout: 180_000 });
  await waitGameProgress(page, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = window.game;
    g.city.realWeather = false;
    g.city.weather.force('clear', 48, true);
    g.time.seconds = 12 * 3600;
    g.renderer.setAnimationLoop(null);
    g.input.uiOpen = false;
    if (g.onboarding?.active) g.onboarding.toggle();
  });

  const t0 = Date.now();
  const findings = [];
  const zoneSummaries = [];
  let routeCounter = 0;
  const totalRoutes = ZONES.reduce((n, zone) => n + Object.values(zone.modes).reduce((a, b) => a + b, 0), 0);
  if (totalRoutes !== 200) throw new Error(`Součet tras v zónách není 200 (${totalRoutes}).`);
  const modeTotals = {};
  for (const zone of ZONES) for (const [mode, n] of Object.entries(zone.modes)) modeTotals[mode] = (modeTotals[mode] ?? 0) + n;
  if (Object.values(modeTotals).some(n => n !== 50)) throw new Error(`Každý druh pohybu musí mít 50 tras: ${JSON.stringify(modeTotals)}.`);

  for (const [zoneIndex, zone] of ZONES.entries()) {
    const load = await page.evaluate(async (zone) => {
      const g = window.game;
      const started = performance.now();
      while (performance.now() - started < 180_000) {
        g.world.update(zone.x, zone.z, 150);
        if (g.world.travelReady(zone.x, zone.z, 820) && g.world.pendingApply === 0) {
          return { ok: true, tiles: g.world.tiles.size };
        }
        await new Promise(r => setTimeout(r, 20));
      }
      const m = g.world.missingAround(zone.x, zone.z, 820);
      return { ok: false, missing: m.missing, total: m.total, pendingApply: g.world.pendingApply, tiles: g.world.tiles.size };
    }, zone);
    if (!load.ok) throw new Error(`Nenačetly se dlaždice pro ${zone.name}: ${JSON.stringify(load)}`);
    const out = await page.evaluate(({ zone, seed, routeSeconds, stuckSeconds, stuckDistance }) => {
      const ROUTE_SECONDS = routeSeconds, STUCK_SECONDS = stuckSeconds, STUCK_DISTANCE = stuckDistance;
      const g = window.game, p = g.player, col = g.collision, terrain = g.terrain, input = g.input;
      // Stejný generátor a pevné semínko jako v src/core/util.ts.
      let a = seed >>> 0;
      const rand = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const range = (lo, hi) => lo + rand() * (hi - lo);
      const dt = 1 / 60;
      const baseSkills = JSON.parse(JSON.stringify(p.skills));
      const modes = [];
      for (const [mode, n] of Object.entries(zone.modes)) for (let i = 0; i < n; i++) modes.push(mode);
      for (let i = modes.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [modes[i], modes[j]] = [modes[j], modes[i]];
      }
      const insideZone = (x, z, pad = 0) => Math.hypot(x - zone.x, z - zone.z) <= zone.r + pad;
      const inRing = (px, pz, ring) => {
        let inside = false;
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
          if ((zi > pz) !== (zj > pz) && px < (xj - xi) * (pz - zi) / (zj - zi) + xi) inside = !inside;
        }
        return inside;
      };
      const inBuildingFootprint = (x, z) => {
        for (const tile of g.world.tiles.values()) for (const info of tile.infos) {
          if (!inRing(x, z, info.rec.p)) continue;
          if (info.rec.holes?.some(h => inRing(x, z, h))) continue;
          return true;
        }
        return false;
      };
      const waterAt = (x, z) => {
        if (!terrain.isWater(x, z)) return null;
        const g0 = col.groundAt(x, z);
        if (!g0.water || col.resolve(x, z, 0.35, g0.level - 1.15, 1.8).hit) return null;
        return g0;
      };
      const findSpawn = (mode) => {
        for (let tries = 0; tries < 3000; tries++) {
          const ang = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * zone.r;
          const x = zone.x + Math.cos(ang) * rr, z = zone.z + Math.sin(ang) * rr;
          if (mode === 'swim') {
            if (!waterAt(x, z)) continue;
            return { x, z, water: true };
          }
          if (col.groundAt(x, z).water) continue;
          const spot = col.freeSpot(x, z, 0.35, 10);
          if (!spot || !insideZone(spot.x, spot.z, 12) || inBuildingFootprint(spot.x, spot.z)) continue;
          return { x: spot.x, z: spot.z, water: false };
        }
        return null;
      };
      const groundInfo = (x, z, y) => {
        const g0 = col.groundAt(x, z, y + 0.1);
        const th = terrain.heightAt(x, z);
        const pool = terrain.water.pool(x, z);
        const wl = pool ? terrain.water.levelAt(x, z, pool) : undefined;
        return { ground: +g0.y.toFixed(3), water: g0.water, bridge: g0.bridge, level: +g0.level.toFixed(3), terrain: +th.toFixed(3), pool, waterLevel: wl === undefined ? null : +wl.toFixed(3) };
      };
      const nearby = (x, z, y) => {
        const segs = col.segmentsNear(x, z, 1.5);
        const sources = [];
        if (col.tileSegs) for (const [key, list] of col.tileSegs) {
          if (list.some(s => Math.hypot((s.ax + s.bx) / 2 - x, (s.az + s.bz) / 2 - z) < 2.5)) sources.push(key);
        }
        return {
          segments: segs.length,
          sources,
          ids: [...new Set(segs.map(s => s.id))].slice(0, 12),
          sample: segs.slice(0, 8).map(s => ({
            id: s.id, ax: +s.ax.toFixed(2), az: +s.az.toFixed(2), bx: +s.bx.toFixed(2), bz: +s.bz.toFixed(2),
            base: +s.base.toFixed(2), top: +s.top.toFixed(2),
          })),
          resolveHit: col.resolve(x, z, 0.35, y, 1.8).hit,
          inside: col.inside(x, z, y + 0.5),
        };
      };
      const direction = (yaw) => ({ yaw: +(yaw * 180 / Math.PI).toFixed(1), dx: +Math.sin(yaw).toFixed(3), dz: +Math.cos(yaw).toFixed(3) });
      const findings = [];
      let routes = 0;
      for (const mode of modes) {
        const sp = findSpawn(mode);
        if (!sp) {
          findings.push({ kind: 'spawn', region: zone.region, zone: zone.name, mode, x: zone.x, z: zone.z, cause: 'nepodařilo se najít výchozí bod v zóně' });
          continue;
        }
        routes++;
        const heading = rand() * Math.PI * 2;
        p.mode = 'foot'; p.godMode = false; p.heroTrial = false; p.skating = false; p.inlineSkating = false;
        p.exercisePose = null; p.basketballAction = null; p.drunk = 0; p.airGravity = 19.6;
        p.skills = JSON.parse(JSON.stringify(baseSkills));
        p.spawn(sp.x, sp.z, heading);
        p.stamina = 1; p.injuryLeft = 0; p.drunk = 0;
        input.uiOpen = false; input.endFrame();
        input.setVirtual('KeyW', 1);
        input.setVirtual('ShiftLeft', mode === 'run' ? 1 : 0);
        input.setVirtual('Space', 0);
        let target = null, targetAge = 0;
        const chooseTarget = () => {
          for (let tries = 0; tries < 40; tries++) {
            const ang = rand() * Math.PI * 2, dist = range(18, 70);
            const tx = p.pos.x + Math.cos(ang) * dist, tz = p.pos.z + Math.sin(ang) * dist;
            if (!insideZone(tx, tz, 5)) continue;
            if (mode !== 'swim' && col.groundAt(tx, tz).water) continue;
            target = [tx, tz]; targetAge = 0;
            return;
          }
          target = [zone.x + range(-zone.r * 0.5, zone.r * 0.5), zone.z + range(-zone.r * 0.5, zone.r * 0.5)];
          targetAge = 0;
        };
        chooseTarget();
        const start = { x: +sp.x.toFixed(3), z: +sp.z.toFixed(3), water: !!sp.water };
        let checkX = p.pos.x, checkZ = p.pos.z, checkT = 0;
        let jumpCooldown = range(0.25, 0.75);
        let ended = false;
        let lastYaw = heading;
        const trail = [];
        for (let step = 0; step < ROUTE_SECONDS * 60; step++) {
          if (!target || targetAge > 8 || Math.hypot(target[0] - p.pos.x, target[1] - p.pos.z) < 1.2) chooseTarget();
          targetAge += dt;
          const yaw = Math.atan2(target[0] - p.pos.x, target[1] - p.pos.z);
          lastYaw = yaw;
          let pressed = false;
          if (mode === 'jump') {
            jumpCooldown -= dt;
            if (jumpCooldown <= 0 && p.onGround && !p.swimming) { pressed = true; jumpCooldown = 0.9; }
          }
          p.step(dt, yaw, pressed, 100, 6);
          if (step % 6 === 5) {
            trail.push([+p.pos.x.toFixed(2), +p.pos.y.toFixed(2), +p.pos.z.toFixed(2), p.swimming ? 1 : 0]);
            if (trail.length > 12) trail.shift();
          }
          if (step % 6 === 5 || step === ROUTE_SECONDS * 60 - 1) {
            const x = p.pos.x, y = p.pos.y, z = p.pos.z;
            const g0 = col.groundAt(x, z, p.swimming ? p.waterLevel + 0.1 : y);
            if (!g0.water && !g0.bridge && !p.swimming && !p.bore && !terrain.isWater(x, z) && y < terrain.heightAt(x, z) - 0.75) {
              findings.push({ kind: 'propad', region: zone.region, zone: zone.name, mode, x: +x.toFixed(3), y: +y.toFixed(3), z: +z.toFixed(3),
                direction: direction(lastYaw), at: +(step / 60).toFixed(2), cause: 'hráč pod terénem', from: start,
                detail: { ...groundInfo(x, z, y), ...nearby(x, z, y), trail } });
              ended = true; break;
            }
            if (g0.water && y < g0.y - 0.75) {
              findings.push({ kind: 'propad', region: zone.region, zone: zone.name, mode, x: +x.toFixed(3), y: +y.toFixed(3), z: +z.toFixed(3),
                direction: direction(lastYaw), at: +(step / 60).toFixed(2), cause: 'hráč pod dnem vody', from: start,
                detail: { ...groundInfo(x, z, y), ...nearby(x, z, y), trail } });
              ended = true; break;
            }
            if (col.inside(x, z, y + 0.5)) {
              const buildings = [];
              for (const tile of g.world.tiles.values()) for (const info of tile.infos) {
                const rec = info.rec;
                const inHole = !!rec.holes?.some(h => inRing(x, z, h));
                if (!inRing(x, z, rec.p) && !inHole) continue;
                buildings.push({ id: rec.id, tile: tile.key, h: rec.h, minH: rec.minH ?? null, base: info.base, top: info.top,
                  collisionTop: info.collisionTop ?? null, inHole, holes: rec.holes?.length ?? 0,
                  arcades: info.arcades?.length ?? 0, passage: !!info.passage });
              }
              const passages = g.world.base.passages.filter(r => {
                for (let i = 0; i < r.p.length; i += 2) if (Math.hypot(r.p[i] - x, r.p[i + 1] - z) < 20) return true;
                return false;
              }).map(r => ({ id: r.id, bp: r.bp ?? 0, arc: r.arc ?? 0, w: r.w }));
              findings.push({ kind: 'uvnitr', region: zone.region, zone: zone.name, mode, x: +x.toFixed(3), y: +y.toFixed(3), z: +z.toFixed(3),
                direction: direction(lastYaw), at: +(step / 60).toFixed(2), cause: 'hráč uvnitř budovy', from: start,
                detail: { ...groundInfo(x, z, y), ...nearby(x, z, y), buildings, passages, trail } });
              ended = true; break;
            }
          }
          if (Math.hypot(p.pos.x - checkX, p.pos.z - checkZ) >= STUCK_DISTANCE) {
            checkX = p.pos.x; checkZ = p.pos.z; checkT = 0;
          } else {
            checkT += dt;
            if (checkT >= STUCK_SECONDS) {
              const sx = p.pos.x, sy = p.pos.y, sz = p.pos.z, syaw = lastYaw;
              input.setVirtual('ShiftLeft', 0);
              const probes = [];
              let escaped = false;
              for (const pyaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
                let maxD = 0;
                for (let k = 0; k < STUCK_SECONDS * 60; k++) {
                  p.step(dt, pyaw, false, 100, 6);
                  const d = Math.hypot(p.pos.x - sx, p.pos.z - sz);
                  if (d > maxD) maxD = d;
                  if (d > STUCK_DISTANCE) { escaped = true; break; }
                }
                probes.push({ turn: Math.round(pyaw * 180 / Math.PI), moved: +maxD.toFixed(2) });
                if (escaped) break;
              }
              if (escaped) {
                target = null; targetAge = 99;
                checkX = p.pos.x; checkZ = p.pos.z; checkT = 0;
                if (mode === 'run') input.setVirtual('ShiftLeft', 1);
              } else {
                const near = nearby(sx, sz, sy);
                let cause;
                if (p.swimming) cause = 'plavání – všechny čtyři směry bez pokroku (voda bez cesty ven)';
                else if (near.inside) cause = 'uvíznutí uvnitř budovy';
                else if (near.segments) cause = 'kolize se stěnou nebo překážkou';
                else cause = 'zaseknutí bez blízké kolize (terén/skok)';
                findings.push({
                  kind: p.swimming ? 'voda' : 'zaseknuti', region: zone.region, zone: zone.name, mode,
                  x: +sx.toFixed(3), y: +sy.toFixed(3), z: +sz.toFixed(3), direction: direction(syaw),
                  at: +(step / 60).toFixed(2), probes, cause, from: start,
                  detail: { ...groundInfo(sx, sz, sy), ...near, swimming: p.swimming, onGround: p.onGround, moveState: p.moveState,
                    stamina: +p.stamina.toFixed(3), trail },
                });
                ended = true; break;
              }
            }
          }
        }
        if (!ended && p.swimming) {
          // Konec ve vodě sám o sobě není chyba: zeptáme se, jestli je v dosahu vody břeh,
          // na který se hráč podle stejného pravidla jako v Player.step může dostat (do +1,3 m).
          const level = p.waterLevel;
          const gridStep = 3, radius = 360;
          const waterNode = (gx, gz) => {
            const x = gx * gridStep, z = gz * gridStep;
            const g0 = col.groundAt(x, z, level + 0.1);
            return g0.water && !col.resolve(x, z, 0.35, level - 1.15, 1.8).hit ? { x, z, g0 } : null;
          };
          const bankNear = (x, z) => {
            for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
              const len = Math.hypot(dx, dz), tx = x + dx / len * 1.25, tz = z + dz / len * 1.25;
              const g0 = col.groundAt(tx, tz, level + 0.1);
              if (g0.water || g0.y > level + 1.3) continue;
              let blocked = false;
              for (let k = 0; k <= 5 && !blocked; k++) {
                const f = k / 5, mx = x + (tx - x) * f, mz = z + (tz - z) * f;
                if (col.resolve(mx, mz, 0.35, level - 1.15, 1.8).hit) blocked = true;
              }
              if (blocked || col.inside(tx, tz, g0.y + 0.5)) continue;
              return { x: +tx.toFixed(2), z: +tz.toFixed(2), y: +g0.y.toFixed(2) };
            }
            return null;
          };
          const startX = p.pos.x, startZ = p.pos.z;
          const queue = [];
          const seen = new Set();
          const seed = (gx, gz) => {
            const key = gx + ',' + gz;
            if (seen.has(key)) return;
            const node = waterNode(gx, gz);
            if (!node || Math.hypot(node.x - startX, node.z - startZ) > 5) return;
            seen.add(key); queue.push([gx, gz]);
          };
          const cx = Math.round(startX / gridStep), cz = Math.round(startZ / gridStep);
          for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) seed(cx + dx, cz + dz);
          let exit = null;
          for (let qi = 0; qi < queue.length && qi < 40000 && !exit; qi++) {
            const [gx, gz] = queue[qi];
            const node = waterNode(gx, gz);
            if (!node) continue;
            if (Math.hypot(node.x - startX, node.z - startZ) > radius) continue;
            exit = bankNear(node.x, node.z);
            if (exit) break;
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nx = gx + dx, nz = gz + dz, key = nx + ',' + nz;
              if (seen.has(key)) continue;
              seen.add(key);
              const next = waterNode(nx, nz);
              if (next && Math.hypot(next.x - startX, next.z - startZ) <= radius + gridStep) queue.push([nx, nz]);
            }
          }
          if (!exit) {
            findings.push({
              kind: 'voda', region: zone.region, zone: zone.name, mode,
              x: +p.pos.x.toFixed(3), y: +p.pos.y.toFixed(3), z: +p.pos.z.toFixed(3), direction: direction(lastYaw),
              at: +ROUTE_SECONDS.toFixed(2), probes: [], cause: 'plavání – do 360 m není dosažitelný břeh (voda bez cesty ven)', from: start,
              detail: { ...groundInfo(p.pos.x, p.pos.z, p.pos.y), ...nearby(p.pos.x, p.pos.z, p.pos.y), swimming: true, onGround: false, moveState: p.moveState, waterExitNodes: queue.length },
            });
          }
        }
      }
      input.setVirtual('KeyW', 0); input.setVirtual('ShiftLeft', 0); input.setVirtual('Space', 0);
      return { routes, findings };
    }, { zone, seed: SEED + zoneIndex * 100003, routeSeconds: ROUTE_SECONDS, stuckSeconds: STUCK_SECONDS, stuckDistance: STUCK_DISTANCE });
    zoneSummaries.push({ name: zone.name, region: zone.region, routes: out.routes, findings: out.findings.length });
    for (const f of out.findings) findings.push({ ...f, route: ++routeCounter });
    console.log(`${zone.name}: ${out.routes} tras, ${out.findings.length} nálezů (${Math.round((Date.now() - t0) / 1000)} s)`);
  }

  // Souhrn pro audit: stejná místa (stejná příčina a zaokrouhlení na 0,5 m) sloučíme.
  const unique = new Map();
  for (const f of findings) {
    const key = `${f.kind}|${f.cause}|${Math.round(f.x * 2) / 2}|${Math.round(f.z * 2) / 2}`;
    const prev = unique.get(key);
    if (!prev) unique.set(key, { ...f, count: 1, modes: [f.mode] });
    else { prev.count++; if (!prev.modes.includes(f.mode)) prev.modes.push(f.mode); }
  }
  const uniqueFindings = [...unique.values()];
  const summary = {
    seed: SEED, routes: totalRoutes, runtimeSec: Math.round((Date.now() - t0) / 1000),
    browser: describe(browser), modeTotals, zoneSummaries,
    counts: findings.reduce((o, f) => { o[f.kind] = (o[f.kind] ?? 0) + 1; return o; }, {}),
    unique: uniqueFindings.length, findings: uniqueFindings, errors,
  };
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify(summary, null, 2) + '\n');
  console.log(`trasy: ${totalRoutes}, nálezy: ${findings.length}, unikátní místa: ${uniqueFindings.length}, čas ${summary.runtimeSec} s`);
  console.log('typy:', JSON.stringify(summary.counts));
  console.log('report:', reportPath);
  if (errors.length) { console.error('chyby v konzoli:\n  ' + errors.join('\n  ')); process.exitCode = 1; }
  // Nález znamená chybu k opravě nebo k předání DS 8; skript proto skončí nenulově.
  if (findings.length) process.exitCode = 1;
} finally {
  await browser.close();
}
