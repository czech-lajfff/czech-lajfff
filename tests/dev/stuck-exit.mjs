// Zaseknutí po jízdě a přechodech (#1214): pevné semínko, 200 pokusů o výstup z vozidla
// (auto, kolo, motorka/koloběžka, loď, tramvaj, autobus a letadlo) v úzké ulici, na mostě,
// na nábřeží, v tunelu a u zdi. Po výstupu musí být hráč pěšky mimo zeď, budovu, pod terénem
// a ve vodě musí být dosažitelný břeh; aspoň jedním ze čtyř světových směrů se musí pohnout.
// Stejné kontroly následují po probuzení, odchodu z interiéru, převozu sanitkou a načtení savu.
// Použití: GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/stuck-exit.mjs [--json=test-results/stuck-exit.json]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkRenderer, describe, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';

const SEED = 1214;
const jsonArg = process.argv.find(a => a.startsWith('--json='));
const reportPath = jsonArg ? jsonArg.slice('--json='.length) : 'test-results/stuck-exit.json';
const onlyArg = process.argv.find(a => a.startsWith('--only='));
const only = onlyArg ? onlyArg.slice('--only='.length) : 'all';

const browser = await launchBrowser({ longRun: true });
try {
  console.log('prohlížeč:', describe(browser));
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(0);
  await fixClock(page, [2026, 6, 15, 10]);
  const errors = [];
  let reloading = false;
  const staleReloadError = (m) => reloading && /Failed to fetch|NetworkError|aborted|Load failed|access control/i.test(m);
  page.on('pageerror', e => { if (!staleReloadError(e.message)) errors.push(`pageerror: ${e.message}`); });
  page.on('console', m => {
    if (m.type() === 'error') { if (!staleReloadError(m.text())) errors.push(`console.error: ${m.text()}`); }
    else if (m.text().startsWith('[audit]')) console.log(m.text());
  });
  const base = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  base.searchParams.set('quality', 'low');
  await page.goto(base.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page, { buttonTimeout: 180_000, timeout: 180_000 });
  await waitGameProgress(page, { timeout: 120_000 });

  const t0 = Date.now();
  const result = await page.evaluate(async ({ seed, only }) => {
    const g = window.game;
    g.city.realWeather = false;
    g.city.weather.force('clear', 48, true);
    g.time.seconds = 12 * 3600;
    g.renderer.render = () => {};
    g.renderer.setAnimationLoop(null);
    g.input.uiOpen = false;
    if (g.onboarding?.active) g.onboarding.toggle();
    g.roads.traffic.enabled = false;
    const p = g.player, col = g.collision, terrain = g.terrain, input = g.input, hud = g.hud;
    const log = (...a) => console.log('[audit]', ...a);
    const dt = 1 / 60;
    const STUCK_SECONDS = 3;
    const STUCK_DISTANCE = 0.5;

    // --- pevný generátor (stejný algoritmus jako mulberry32 v src/core/util.ts) ---
    let rngState = seed >>> 0;
    const rand = () => {
      rngState = (rngState + 0x6d2b79f5) >>> 0;
      let t = rngState;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const range = (a, b) => a + rand() * (b - a);
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const r3 = n => Math.round(n * 1000) / 1000;
    const dirName = yaw => Math.round(yaw * 180 / Math.PI);

    // --- načtení dlaždic okolo zóny ---
    async function loadZone(center, radius) {
      const started = performance.now();
      while (performance.now() - started < 180_000) {
        g.world.update(center.x, center.z, 150);
        if (g.world.travelReady(center.x, center.z, radius) && g.world.pendingApply === 0) return true;
        await new Promise(r => setTimeout(r, 20));
      }
      return false;
    }

    const groundInfo = (x, z, y) => {
      const g0 = col.groundAt(x, z, Number.isFinite(y) ? y + 0.1 : -Infinity);
      const th = terrain.heightAt(x, z);
      const pool = terrain.water.pool(x, z);
      const wl = pool ? terrain.water.levelAt(x, z, pool) : undefined;
      return { ground: r3(g0.y), water: g0.water, bridge: g0.bridge, level: r3(g0.level), terrain: r3(th), pool, waterLevel: wl === undefined ? null : r3(wl) };
    };

    // --- kontrola stavu hráče po přechodu ---
    function waterExitNear(x, z, level) {
      const gridStep = 4, radius = 240;
      const waterNode = (gx, gz) => {
        const px = gx * gridStep, pz = gz * gridStep;
        const g0 = col.groundAt(px, pz, level + 0.1);
        return g0.water && !col.resolve(px, pz, 0.35, level - 1.15, 1.8).hit ? { x: px, z: pz } : null;
      };
      const bankNear = (px, pz) => {
        for (const [dx, dz] of [[1,0],[0,1],[-1,0],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
          const len = Math.hypot(dx, dz), tx = px + dx / len * 1.25, tz = pz + dz / len * 1.25;
          const g0 = col.groundAt(tx, tz, level + 0.1);
          if (g0.water || g0.y > level + 1.3) continue;
          let blocked = false;
          for (let k = 0; k <= 5 && !blocked; k++) {
            const f = k / 5, mx = px + (tx - px) * f, mz = pz + (tz - pz) * f;
            if (col.resolve(mx, mz, 0.35, level - 1.15, 1.8).hit) blocked = true;
          }
          if (!blocked && !col.inside(tx, tz, g0.y + 0.5)) return { x: r3(tx), z: r3(tz), y: r3(g0.y) };
        }
        return null;
      };
      const queue = [], seen = new Set(), cx = Math.round(x / gridStep), cz = Math.round(z / gridStep);
      const seedNode = (gx, gz) => {
        const key = gx + ',' + gz;
        if (seen.has(key)) return;
        const node = waterNode(gx, gz);
        if (!node || Math.hypot(node.x - x, node.z - z) > 5) return;
        seen.add(key); queue.push([gx, gz]);
      };
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) seedNode(cx + dx, cz + dz);
      for (let qi = 0; qi < queue.length && qi < 30000; qi++) {
        const [gx, gz] = queue[qi];
        const node = waterNode(gx, gz);
        if (!node) continue;
        if (Math.hypot(node.x - x, node.z - z) > radius) continue;
        const bank = bankNear(node.x, node.z);
        if (bank) return bank;
        for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const nx = gx + dx, nz = gz + dz, key = nx + ',' + nz;
          if (seen.has(key)) continue;
          seen.add(key);
          const next = waterNode(nx, nz);
          if (next && Math.hypot(next.x - x, next.z - z) <= radius + gridStep) queue.push([nx, nz]);
        }
      }
      return null;
    }

    function movementProbe() {
      const sx = p.pos.x, sy = p.pos.y, sz = p.pos.z, sh = p.heading, bore = p.bore;
      const probes = [];
      let moved = false, bestYaw = 0;
      const oldUi = input.uiOpen;
      input.uiOpen = false;
      input.setVirtual('KeyW', 1);
      input.setVirtual('KeyS', 0);
      input.setVirtual('ShiftLeft', 0);
      input.setVirtual('Space', 0);
      try {
        for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          p.spawn(sx, sz, sh, sy, bore);
          p.mode = 'foot'; p.stamina = 1; p.injuryLeft = 0; p.drunk = 0; p.godMode = false; p.heroTrial = false;
          p.ragdollActive = false; p.fallVelocity = null; p.exercisePose = null;
          let maxD = 0;
          const steps = STUCK_SECONDS * 60;
          for (let i = 0; i < steps; i++) {
            p.step(dt, yaw, false, 100, 6);
            const d = Math.hypot(p.pos.x - sx, p.pos.z - sz);
            if (d > maxD) maxD = d;
            if (d > STUCK_DISTANCE) break;
          }
          probes.push({ yaw: dirName(yaw), moved: +maxD.toFixed(2) });
          if (maxD > STUCK_DISTANCE) { moved = true; bestYaw = yaw; break; }
        }
      } finally {
        input.setVirtual('KeyW', 0);
        input.uiOpen = oldUi;
      }
      p.spawn(sx, sz, sh, Number.isFinite(sy) ? sy : Infinity, bore);
      p.mode = 'foot'; p.stamina = 1; p.injuryLeft = 0; p.drunk = 0;
      return { moved, bestYaw: dirName(bestYaw), probes };
    }

    function checkPlayer(meta, expectedY) {
      const x = p.pos.x, y = p.pos.y, z = p.pos.z;
      const findings = [];
      const base = { ...meta, x: r3(x), y: r3(y), z: r3(z), ground: groundInfo(x, z, y) };
      if (p.mode !== 'foot') findings.push({ ...base, kind: 'mode', cause: 'hráč není pěšky', mode: p.mode });
      if (![x, y, z].every(Number.isFinite)) { findings.push({ ...base, kind: 'nan', cause: 'nekončená poloha hráče' }); return { findings, waterExit: null }; }
      const g0 = col.groundAt(x, z, p.swimming ? p.waterLevel + 0.1 : y, undefined, p.bore);
      if (!g0.water && !g0.bridge && !p.swimming && !p.bore && !terrain.isWater(x, z) && y < terrain.heightAt(x, z) - 0.75)
        findings.push({ ...base, kind: 'propad', cause: 'hráč pod terénem', groundInfo: groundInfo(x, z, y) });
      if (g0.water && y < g0.y - 0.75)
        findings.push({ ...base, kind: 'propad', cause: 'hráč pod dnem vody', groundInfo: groundInfo(x, z, y) });
      if (col.inside(x, z, y + 0.5))
        findings.push({ ...base, kind: 'uvnitr', cause: 'hráč uvnitř budovy/konstrukce' });
      if (col.resolve(x, z, 0.35, y, 1.8).hit)
        findings.push({ ...base, kind: 'kolize', cause: 'hráč v kolizi se stěnou nebo překážkou' });
      if (expectedY !== undefined && Number.isFinite(expectedY) && Math.abs(y - expectedY) > 2.5 && !p.swimming)
        findings.push({ ...base, kind: 'vrstva', cause: 'hráč skončil na jiné výškové vrstvě', expectedY: r3(expectedY) });
      let waterExit = null;
      if (g0.water || p.swimming) {
        waterExit = waterExitNear(x, z, g0.water ? g0.level : p.waterLevel);
        if (!waterExit) findings.push({ ...base, kind: 'voda', cause: 've vodě do 240 m není dosažitelný břeh' });
      }
      const move = movementProbe();
      if (!move.moved) findings.push({ ...base, kind: 'zaseknuti', cause: 'žádný ze čtyř směrů neposune hráče o 0,5 m', probes: move.probes });
      return { findings, waterExit, move };
    }

    // --- kandidáti míst podle druhu ---
    const zoneDefs = {
      narrow: { name: 'úzká ulice', x: 0, z: 0, r: 260 },
      wall: { name: 'u zdi', x: 0, z: 0, r: 260 },
      embankment: { name: 'nábřeží', x: -650, z: 850, r: 220 },
      bridge: null,
      tunnel: null,
    };
    const bridgeCandidates = (g.bridges?.named ?? []).filter(b => b.pts?.length >= 4 && b.hw >= 4).map(b => {
      let len = 0, mx = 0, mz = 0;
      for (let i = 2; i < b.pts.length; i += 2) {
        const ax = b.pts[i - 2], az = b.pts[i - 1], bx = b.pts[i], bz = b.pts[i + 1];
        const l = Math.hypot(bx - ax, bz - az);
        len += l; mx += ((ax + bx) / 2) * l; mz += ((az + bz) / 2) * l;
      }
      return { ...b, len, cx: len ? mx / len : b.pts[0], cz: len ? mz / len : b.pts[1], centerDist: Math.hypot(len ? mx / len : b.pts[0], len ? mz / len : b.pts[1]) };
    }).filter(b => b.len > 20 && b.centerDist < 1100).sort((a, b) => b.hw - a.hw || a.name.localeCompare(b.name) || a.centerDist - b.centerDist);
    const chosenBridge = bridgeCandidates[0] ?? null;
    if (chosenBridge) zoneDefs.bridge = { name: `most (${chosenBridge.name})`, x: chosenBridge.cx, z: chosenBridge.cz, r: Math.min(500, chosenBridge.len / 2 + 30), bridge: chosenBridge };
    else zoneDefs.bridge = { name: 'most', x: -650, z: 120, r: 260 };

    const mainBore = (g.vehicles.bores ?? []).slice().sort((a, b) => b.axis.length - a.axis.length)[0] ?? null;
    if (mainBore) {
      const a = mainBore.axis[Math.floor(mainBore.axis.length / 2)];
      zoneDefs.tunnel = { name: `tunel (${mainBore.name})`, x: a.x, z: a.z, r: 420, bore: mainBore };
    } else {
      zoneDefs.tunnel = { name: 'tunel', x: 235, z: -1045, r: 260 };
    }
    const zones = {};
    for (const [key, zone] of Object.entries(zoneDefs)) {
      zones[key] = { ...zone, loaded: false };
    }

    const loaded = async (key) => {
      const z = zones[key];
      const ok = await loadZone(z, z.r + 300);
      z.loaded = ok;
      return ok;
    };

    function inZone(zone, x, z) { return Math.hypot(x - zone.x, z - zone.z) <= zone.r; }
    function nearestWall(x, z, y, maxD = 2.5) {
      let best = Infinity;
      for (const s of col.segmentsNear(x, z, maxD)) {
        if (y > Math.max(s.top, s.topB ?? s.top) - 0.2 || y + 1.6 < Math.min(s.base, s.endBase ?? s.base)) continue;
        const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
        const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
        if (d < best) best = d;
      }
      return best;
    }

    const roadCache = new Map();
    function getRoadSegs(zoneKey) {
      if (roadCache.has(zoneKey)) return roadCache.get(zoneKey);
      const zone = zones[zoneKey];
      const segs = [];
      for (const tile of g.world.tiles.values()) for (const road of tile.data.roads ?? []) {
        if (road.bridge || road.tunnel || !(road.w >= 2.2 && road.w <= 7)) continue;
        const pts = road.p;
        for (let i = 0; i + 3 < pts.length; i += 2) {
          const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
          const mx = (ax + bx) / 2, mz = (az + bz) / 2;
          if (Math.hypot(mx - zone.x, mz - zone.z) > zone.r) continue;
          const l = Math.hypot(bx - ax, bz - az);
          if (l < 2) continue;
          segs.push({ ax, az, bx, bz, l, w: road.w, t: road.t });
        }
      }
      roadCache.set(zoneKey, segs);
      return segs;
    }

    function groundCandidate(zoneKey) {
      const zone = zones[zoneKey];
      if (zoneKey === 'tunnel') {
        const bore = zone.bore;
        if (!bore) return null;
        let total = 0;
        for (let i = 1; i < bore.axis.length; i++) total += Math.hypot(bore.axis[i].x - bore.axis[i - 1].x, bore.axis[i].z - bore.axis[i - 1].z);
        let target = range(0.18, 0.82) * total;
        for (let i = 1; i < bore.axis.length; i++) {
          const a = bore.axis[i - 1], b = bore.axis[i];
          const l = Math.hypot(b.x - a.x, b.z - a.z);
          if (target > l && i < bore.axis.length - 1) { target -= l; continue; }
          const f = l > 0 ? Math.min(1, target / l) : 0;
          const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
          const c = bore.contact(x, z, 0.4);
          if (!c || c.hit) return null;
          return { x: c.x, z: c.z, y: c.y, heading: Math.atan2(b.x - a.x, b.z - a.z), bore };
        }
        return null;
      }
      if (zoneKey === 'bridge' && zone.bridge) {
        const b = zone.bridge;
        const segs = [];
        let total = 0;
        for (let i = 2; i < b.pts.length; i += 2) {
          const ax = b.pts[i - 2], az = b.pts[i - 1], bx = b.pts[i], bz = b.pts[i + 1];
          const l = Math.hypot(bx - ax, bz - az);
          if (l < 4) continue;
          segs.push({ ax, az, bx, bz, l, total });
          total += l;
        }
        if (!segs.length) return null;
        for (let tries = 0; tries < 200; tries++) {
          let t = range(0.08, 0.92) * total, seg = segs[0];
          for (const s of segs) if (t >= s.total && t <= s.total + s.l) { seg = s; break; }
          const f = (t - seg.total) / seg.l;
          const x = seg.ax + (seg.bx - seg.ax) * f, z = seg.az + (seg.bz - seg.az) * f;
          const g0 = col.groundAt(x, z, 1e9);
          if (!g0.bridge || g0.water || col.inside(x, z, g0.y + 0.5)) continue;
          if (col.resolve(x, z, 0.35, g0.y, 1.8).hit) continue;
          if (!col.freeSpot(x, z, 0.35, 0)) continue;
          return { x, z, y: g0.y, heading: Math.atan2(seg.bx - seg.ax, seg.bz - seg.az), bore: undefined };
        }
        return null;
      }
      if (zoneKey === 'narrow') {
        let segs = getRoadSegs(zoneKey);
        if (!segs.length) return groundCandidate('wall');
        for (let tries = 0; tries < 500; tries++) {
          const s = pick(segs);
          const f = rand();
          const x = s.ax + (s.bx - s.ax) * f, z = s.az + (s.bz - s.az) * f;
          if (!inZone(zone, x, z)) continue;
          const g0 = col.groundAt(x, z);
          if (g0.water || g0.bridge || col.inside(x, z, g0.y + 0.5)) continue;
          if (col.resolve(x, z, 0.35, g0.y, 1.8).hit) continue;
          if (!col.freeSpot(x, z, 0.35, 0)) continue;
          return { x, z, y: g0.y, heading: Math.atan2(s.bx - s.ax, s.bz - s.az) + (rand() < 0.5 ? Math.PI : 0), bore: undefined };
        }
        return null;
      }
      if (zoneKey === 'wall') {
        for (let tries = 0; tries < 4000; tries++) {
          const ang = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * zone.r;
          const x = zone.x + Math.cos(ang) * rr, z = zone.z + Math.sin(ang) * rr;
          const g0 = col.groundAt(x, z);
          if (g0.water || g0.bridge || col.inside(x, z, g0.y + 0.5)) continue;
          if (col.resolve(x, z, 0.35, g0.y, 1.8).hit || !col.freeSpot(x, z, 0.35, 0)) continue;
          const d = nearestWall(x, z, g0.y, 2.2);
          if (!(d >= 0.4 && d <= 1.45)) continue;
          return { x, z, y: g0.y, heading: rand() * Math.PI * 2, bore: undefined };
        }
        return null;
      }
      if (zoneKey === 'embankment') {
        for (let tries = 0; tries < 4000; tries++) {
          const ang = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * zone.r;
          const x = zone.x + Math.cos(ang) * rr, z = zone.z + Math.sin(ang) * rr;
          const g0 = col.groundAt(x, z);
          if (g0.water || g0.bridge || col.inside(x, z, g0.y + 0.5)) continue;
          if (col.resolve(x, z, 0.35, g0.y, 1.8).hit || !col.freeSpot(x, z, 0.35, 0)) continue;
          let waterNear = false;
          for (const d of [4, 8, 12, 16, 22]) for (let k = 0; k < 8 && !waterNear; k++) {
            const a = k * Math.PI / 4;
            if (terrain.isWater(x + Math.cos(a) * d, z + Math.sin(a) * d)) waterNear = true;
          }
          if (!waterNear) continue;
          return { x, z, y: g0.y, heading: rand() * Math.PI * 2, bore: undefined };
        }
        return null;
      }
      return null;
    }

    function waterCandidate(zoneKey) {
      let zone = zones[zoneKey];
      if (!['embankment', 'bridge', 'narrow', 'wall'].includes(zoneKey)) return null;
      // Pro kategorii mimo řeku použij nábřežní zónu; vody je tam vždy dost.
      if (zoneKey === 'narrow' || zoneKey === 'wall') zone = zones.embankment;
      if (zoneKey === 'bridge' && zone.bridge) {
        // Vodní bod podél mostu: hledej v okolí mostu vodu.
      }
      const tryPoint = (x, z) => {
        const g0 = col.groundAt(x, z, -Infinity);
        if (!g0.water) return null;
        if (col.inside(x, z, g0.level - 0.5)) return null;
        if (col.resolve(x, z, 1.8, g0.level - 0.5, 2.2).hit) return null;
        return { x, z, y: g0.level, heading: rand() * Math.PI * 2, bore: undefined };
      };
      for (let tries = 0; tries < 4000; tries++) {
        const ang = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * zone.r;
        let x = zone.x + Math.cos(ang) * rr, z = zone.z + Math.sin(ang) * rr;
        if (zoneKey === 'bridge' && zone.bridge) {
          // Většina bodů má být v dosahu mostu (pod ním nebo vedle něj).
          const b = zone.bridge;
          const bx = b.pts[Math.floor(rand() * (b.pts.length / 2)) * 2];
          const bz = b.pts[Math.floor(rand() * (b.pts.length / 2)) * 2 + 1];
          const a = rand() * Math.PI * 2, d = range(3, 35);
          x = bx + Math.cos(a) * d; z = bz + Math.sin(a) * d;
        }
        const spot = tryPoint(x, z);
        if (!spot) continue;
        // Ať je loď u břehu / mostu, ne uprostřed široké vody daleko od překážky.
        const near = zoneKey === 'bridge' ? true : (() => {
          for (const d of [4, 8, 12, 18, 26]) for (let k = 0; k < 8; k++) {
            const a = k * Math.PI / 4;
            if (!terrain.isWater(x + Math.cos(a) * d, z + Math.sin(a) * d)) return true;
          }
          return false;
        })();
        if (!near) continue;
        return spot;
      }
      return null;
    }

    function candidateFor(kind, zoneKey) {
      if (kind === 'boat') return waterCandidate(zoneKey);
      return groundCandidate(zoneKey);
    }

    // --- plán 200 pokusů: každá lokalita 40, každý druh vozidla zastoupený ---
    const categories = ['narrow', 'bridge', 'embankment', 'tunnel', 'wall'];
    const allKinds = ['car', 'ebike', 'escooter', 'boat', 'tram', 'bus', 'plane'];
    const perCategory = {};
    for (const cat of categories) {
      const kinds = cat === 'tunnel' ? allKinds.filter(k => k !== 'boat') : [...allKinds];
      const counts = new Array(kinds.length).fill(Math.floor(40 / kinds.length));
      let rem = 40 - counts.reduce((a, b) => a + b, 0);
      // Semínko rozhodne, které druhy dostanou o jeden pokus navíc (deterministic shuffle indexů).
      const order = counts.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      for (const i of order) { if (!rem) break; counts[i]++; rem--; }
      const list = [];
      kinds.forEach((k, i) => { for (let n = 0; n < counts[i]; n++) list.push(k); });
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      perCategory[cat] = list;
    }

    // --- vytvoření / obsluha vozidel ---
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const vehiclePool = {};
    const getVehicle = (kind) => {
      if (vehiclePool[kind]) return vehiclePool[kind];
      const v = new Vehicle(kind, 0, 0, 0, '#748598');
      v.paid = true; v.persistent = true; v.rentalSite = undefined;
      g.vehicles.vehicles.push(v);
      g.vehicles.group.add(v.model.root);
      vehiclePool[kind] = v;
      return v;
    };
    const styleFor = (kind, cat, index) => {
      if (kind === 'bus' && index % 2 === 1) return 'bus-driver';
      return kind;
    };
    const resetVehicleState = () => {
      if (g.vehicles.current) {
        const v = g.vehicles.current;
        try { g.vehicles.tryExit(); } catch {}
        if (g.vehicles.current) {
          g.vehicles.current.occupied = false; g.vehicles.current = null;
        }
        if (v) v.occupied = false;
      }
      g.player.mode = 'foot';
      g.player.setVisible(true);
      if (g.interiors?.scene) {} // v této části hráč není v interiéru
      g.hud.closeDialog();
    };

    const getTransitCar = (kind) => {
      let car = g.transitSys.cars.find(c => c.kind === kind && !c.temp && !c.historic);
      if (!car) {
        const line = g.transitSys.lines.find(l => (kind === 'tram' ? l.route.mode === 'tram' : (l.route.mode === 'bus' || l.route.mode === 'trolleybus')) && !l.historic)
          ?? g.transitSys.lines.find(l => l.route.mode === kind);
        if (!line) return null;
        const made = g.transitSys.makeMesh(kind, line);
        car = { line, s: 0, speed: 0, dwell: 1, next: 0, mesh: made.mesh, stoppedAt: 0, kind, length: made.length, partLen: made.partLen, gap: made.gap, y: 0, extra: made.extra, temp: false };
        g.transitSys.cars.push(car);
      }
      return car;
    };

    const exitFindings = [];
    const exitSummaries = [];
    const attempted = [];
    const kindTotals = {}, catTotals = {}, styleTotals = {};
    let attemptCounter = 0;

    async function runExits() {
      for (const cat of categories) {
        if (!(await loaded(cat))) {
          exitFindings.push({ phase: 'exit', category: cat, kind: 'spawn', cause: 'nenačetly se dlaždice zóny' });
          continue;
        }
        const list = perCategory[cat];
        let catOk = 0;
        for (let idx = 0; idx < list.length; idx++) {
          const kind = list[idx];
          attemptCounter++;
          kindTotals[kind] = (kindTotals[kind] ?? 0) + 1;
          catTotals[cat] = (catTotals[cat] ?? 0) + 1;
          const style = styleFor(kind, cat, idx);
          styleTotals[style] = (styleTotals[style] ?? 0) + 1;
          resetVehicleState();
          const cand = candidateFor(kind, cat);
          if (!cand) {
            exitFindings.push({ phase: 'exit', category: cat, kind, style, attempt: attemptCounter, cause: 'nepodařilo se najít výchozí místo v zóně' });
            continue;
          }
          const meta = {
            phase: 'exit', category: cat, kind, style, attempt: attemptCounter,
            zone: zones[cat].name,
            from: { x: r3(cand.x), y: r3(cand.y), z: r3(cand.z), heading: r3(cand.heading), bore: cand.bore?.name ?? null },
          };
          let exited = false;
          if (kind === 'tram' || kind === 'bus') {
            if (style === 'bus-driver') {
              const oldShift = g.busDriver.shift;
              g.player.mode = 'transit';
              g.busDriver.shift = {
                car: { mesh: { position: { x: cand.x, y: cand.y, z: cand.z }, rotation: { y: cand.heading } } },
                run: { line: null, kind: 'bus' }, elapsed: 0, legStart: 0, credited: 0, served: 0, points: 0,
                previous: 0, legClock: 0, request: false, doorTime: 0, arrivalScore: 0, full: false,
              };
              let ended = false;
              try { g.busDriver.end(false); ended = !g.busDriver.shift; }
              catch (e) { exitFindings.push({ ...meta, kind: 'exception', cause: 'busDriver.end: ' + e.message }); }
              g.busDriver.shift = oldShift;
              g.hud.closeDialog();
              exited = ended;
            } else {
              const car = getTransitCar(kind);
              if (!car) { exitFindings.push({ ...meta, cause: 'veřejná doprava nemá vůz ' + kind }); continue; }
              car.mesh.position.set(cand.x, cand.y, cand.z);
              car.mesh.rotation.set(0, cand.heading, 0);
              g.transitSys.riding = car;
              g.player.mode = 'transit';
              g.transitSys.exit(car);
              exited = !g.transitSys.riding && p.mode === 'foot';
            }
          } else {
            const v = getVehicle(kind);
            v.pos.set(cand.x, cand.y, cand.z);
            v.heading = cand.heading;
            v.bore = cand.bore;
            v.speed = 0;
            v.airborne = false;
            v.occupied = false;
            v.currentAt = undefined;
            v.paid = true;
            if (kind === 'plane') {
              v.quat.set(0, Math.sin(cand.heading / 2), 0, Math.cos(cand.heading / 2));
            }
            g.player.mode = 'foot';
            g.player.spawn(cand.x, cand.z, cand.heading, cand.y, cand.bore);
            g.vehicles.enter(v);
            const wasCurrent = g.vehicles.current === v;
            try { g.vehicles.tryExit(); } catch (e) { exitFindings.push({ ...meta, kind: 'exception', cause: 'tryExit: ' + e.message }); }
            exited = wasCurrent && !g.vehicles.current && p.mode === 'foot';
            if (!exited && g.vehicles.current === v) exitFindings.push({ ...meta, kind: 'noExit', cause: 'výstup z vozidla se nepodařil (veh.noExit)' });
          }
          if (!exited) {
            if (!exitFindings.some(f => f.attempt === attemptCounter))
              exitFindings.push({ ...meta, kind: 'noExit', cause: kind === 'tram' || kind === 'bus' ? 'výstup z MHD se nepodařil' : 'hráč po výstupu není pěšky' });
            resetVehicleState();
            continue;
          }
          const expectedY = cand.y;
          const checked = checkPlayer(meta, expectedY);
          if (checked.findings.length) {
            for (const f of checked.findings) exitFindings.push(f);
          } else catOk++;
          attempted.push({ attempt: attemptCounter, category: cat, kind, style, ok: checked.findings.length === 0, x: r3(p.pos.x), y: r3(p.pos.y), z: r3(p.pos.z) });
        }
        exitSummaries.push({ category: cat, zone: zones[cat].name, attempts: list.length, ok: catOk, findings: exitFindings.filter(f => f.category === cat).length, loaded: zones[cat].loaded });
        console.log(`výstup ${cat}: ${catOk}/${list.length} ok, nálezů ${exitFindings.filter(f => f.category === cat).length}`);
      }
    }

    await runExits();

    // --- doplňkově: výstup z přívozu na přístavišti (P5) ---
    const extraFindings = [];
    const extraSummaries = [];
    if (only === 'all' || only === 'ferry') {
      try {
        log('ferry lines', g.transitSys.lines.filter(l => l.route.mode === 'ferry').map(l => l.route.short + ':' + l.variant.dir).join(','), 'cars', g.transitSys.cars.filter(c => c.kind === 'ferry').length);
        const ferryLine = g.transitSys.lines.find(l => l.route.mode === 'ferry' && l.route.short === 'P5')
          ?? g.transitSys.lines.find(l => l.route.mode === 'ferry');
        if (!ferryLine) extraSummaries.push({ phase: 'ferry', line: null, cause: 'žádná linka přívozu v datech' });
        if (ferryLine) {
          const zone = { x: -560, z: 2400, r: 500 };
          const ok = await loadZone(zone, 820);
          extraSummaries.push({ phase: 'ferry', line: ferryLine.route.short, zone: zone, loaded: ok });
          if (ok) {
            const car = g.transitSys.cars.find(c => c.kind === 'ferry' && c.line === ferryLine)
              ?? g.transitSys.cars.find(c => c.kind === 'ferry');
            if (car) {
              const oldLine = car.line;
              for (let i = 0; i < ferryLine.variant.stops.length; i++) {
                const st = ferryLine.variant.stops[i];
                const meta = { phase: 'ferry', kind: 'ferry', attempt: i + 1, line: ferryLine.route.short,
                  from: { x: r3(st.x), z: r3(st.z), name: st.name } };
                resetVehicleState();
                car.line = ferryLine; car.stoppedAt = i;
                car.mesh.position.set(st.x, terrain.waterLevelAt(st.x, st.z), st.z);
                car.mesh.rotation.set(0, 0, 0);
                g.transitSys.riding = car; g.player.mode = 'transit';
                try { g.transitSys.exit(car); } catch (e) { extraFindings.push({ ...meta, kind: 'exception', cause: 'Transit.exit: ' + e.message }); continue; }
                if (g.transitSys.riding || p.mode !== 'foot') { extraFindings.push({ ...meta, kind: 'noExit', cause: 'hráč po výstupu z přívozu není pěšky' }); continue; }
                const checked = checkPlayer(meta);
                extraFindings.push(...checked.findings);
                extraSummaries.push({ phase: 'ferry', stop: st.name, running: checked.findings.length === 0, findings: checked.findings.length });
              }
              car.line = oldLine;
            } else log('ferry car missing');
          }
        }
      } catch (e) { extraFindings.push({ phase: 'ferry', kind: 'exception', cause: e.message }); log('ferry exception', e.message); }
    }

    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const waitFor = async (fn, timeout = 60_000) => {
      const start = performance.now();
      while (performance.now() - start < timeout) {
        if (fn()) return true;
        await sleep(30);
      }
      return false;
    };
    async function leaveInterior() {
      if (g.interiors.scene) { await g.interiors.exit(); await waitFor(() => !g.fading && !g.interiors.scene); }
    }
    async function ensureFootOutdoors(x, z, heading, y, bore) {
      await leaveInterior();
      resetVehicleState();
      p.mode = 'foot';
      p.spawn(x, z, heading, y, bore);
      await waitFor(() => !g.fading, 2000);
    }

    // --- doplňkově: pád letadla (crashPlane) na stejných typech míst ---
    const crashFindings = [], crashSummaries = [];
    if (only === 'all' || only === 'crash') {
      const v = getVehicle('plane');
      for (const cat of categories) {
        if (!zones[cat].loaded || !(await loaded(cat))) continue;
        let ok = 0, n = 0;
        for (let i = 0; i < 2; i++) {
          const cand = groundCandidate(cat);
          if (!cand) continue;
          n++;
          resetVehicleState();
          await leaveInterior();
          v.pos.set(cand.x, cand.y, cand.z); v.heading = cand.heading; v.bore = cand.bore; v.speed = 0; v.airborne = false;
          v.paid = true; v.occupied = false;
          g.player.mode = 'foot'; g.player.spawn(cand.x, cand.z, cand.heading, cand.y, cand.bore);
          g.vehicles.enter(v);
          const meta = { phase: 'plane-crash', category: cat, kind: 'plane', attempt: i + 1, owner: 'Vehicles.ts:crashPlane',
            from: { x: r3(cand.x), y: r3(cand.y), z: r3(cand.z), heading: r3(cand.heading) } };
          try { g.vehicles.crashPlane(v, 'audit'); } catch (e) { crashFindings.push({ ...meta, kind: 'exception', cause: e.message }); continue; }
          const checked = checkPlayer(meta);
          crashFindings.push(...checked.findings);
          if (!checked.findings.length) ok++;
        }
        crashSummaries.push({ category: cat, attempts: n, ok });
        log(`pád letadla ${cat}: ${ok}/${n}`);
      }
    }

    // --- odchod z interiéru: skutečné dveře + zablokovaný práh ---
    const interiorFindings = [], interiorSummaries = [];
    if (only === 'all' || only === 'interior') {
      await leaveInterior(); resetVehicleState();
      await loaded('narrow');
      log('doors total', g.places.doors.length, 'pending', g.places.pendingDoorChecks, 'tiles', g.world.tiles.size, 'type sample', [...new Set((g.places.doors ?? []).slice(0, 200).map(d => d.type))].join(','));
      const simpleTypes = new Set(['shop', 'pub', 'cafe', 'restaurant', 'pharmacy', 'fast_food']);
      const loadedZones = Object.values(zones).filter(z => z.loaded);
      const doors = [];
      for (const d of g.places.doors ?? []) {
        if (!d || !simpleTypes.has(d.type)) continue;
        if (!loadedZones.some(z => Math.hypot(d.x - z.x, d.z - z.z) <= z.r + 180)) continue;
        const free = col.freeSpot(d.x, d.z, 0.45, 2.18);
        if (!free) continue;
        doors.push({ d, free });
      }
      // deterministický výběr podle hashe id, bez závislosti na pořadí mapy
      const hash = (v) => { let h = 2166136261; for (const c of String(v)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
      doors.sort((a, b) => hash(`${a.d.id}:${a.d.type}:${a.d.seed}`) - hash(`${b.d.id}:${b.d.type}:${b.d.seed}`));
      const chosen = doors.slice(0, 12);
      let n = 0;
      for (const { d, free } of chosen) {
        const stress = n % 2 === 1;
        const freeY = col.groundAt(free.x, free.z).y;
        const meta = { phase: 'interior', kind: 'interior-exit', subtype: stress ? 'blocked' : 'plain', attempt: ++n,
          door: { id: d.id, type: d.type, x: r3(d.x), z: r3(d.z) }, from: { x: r3(free.x), y: r3(freeY), z: r3(free.z) } };
        await ensureFootOutdoors(free.x, free.z, 0, freeY);
        const startY = p.pos.y;
        try {
          // Skutečná cesta obecných dveří (openingDoors) předává místo potvrzení E jako cíl návratu.
          g.interiors.enter(d.type, 'Audit ' + d.type, d.x, d.z, d.seed, d.footprint, {
            visit: { from: { x: free.x, z: free.z, heading: p.heading + Math.PI, heightHint: startY } },
          });
        } catch (e) { interiorFindings.push({ ...meta, kind: 'exception', cause: 'interiors.enter: ' + e.message }); continue; }
        const entered = await waitFor(() => !!g.interiors.scene && !g.fading, 20_000);
        if (!entered) { interiorFindings.push({ ...meta, kind: 'spawn', cause: 'interiér se neotevřel' }); continue; }
        if (stress) {
          // Během návštěvy přibyla překážka přesně na místě, kam se má hráč vrátit (např. zahrádka).
          col.addSegs('audit:interior-block', [
            { ax: free.x - 0.25, az: free.z - 3, bx: free.x - 0.25, bz: free.z + 3, base: startY - 1, top: startY + 3, id: -1 },
            { ax: free.x + 0.25, az: free.z - 3, bx: free.x + 0.25, bz: free.z + 3, base: startY - 1, top: startY + 3, id: -1 },
          ]);
        }
        try {
          await g.interiors.exit();
          await waitFor(() => !g.fading && !g.interiors.scene, 10_000);
          const checked = checkPlayer(meta, stress ? undefined : startY);
          interiorFindings.push(...checked.findings);
          interiorSummaries.push({ ...meta, ok: checked.findings.length === 0, findings: checked.findings.length });
        } finally {
          col.removeTile('audit:interior-block');
          await leaveInterior();
        }
      }
      log(`interiér: ${doors.length} kandidátů, ${chosen.length} vybráno, ${n} scénářů, ${interiorFindings.length} nálezů`);
    }

    // --- probuzení: spánek v pokoji, normální probuzení i vypršení pobytu ---
    const wakeFindings = [], wakeSummaries = [];
    if (only === 'all' || only === 'wake') {
      await leaveInterior(); resetVehicleState();
      await loaded('narrow');
      const loadedZones = Object.values(zones).filter(z => z.loaded);
      const lodgingDoors = (g.places.doors ?? []).filter(d => d.lodging && ['hotel', 'guest_house', 'hostel', 'botel'].includes(d.lodging.kind)
        && loadedZones.some(z => Math.hypot(d.x - z.x, d.z - z.z) <= z.r + 180)
        && col.freeSpot(d.x, d.z, 0.45, 2.18));
      const hash = (v) => { let h = 2166136261; for (const c of String(v)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
      lodgingDoors.sort((a, b) => hash(`${a.lodging.id}:${a.type}`) - hash(`${b.lodging.id}:${b.type}`));
      let n = 0;
      for (const d of lodgingDoors.slice(0, 6)) {
        n++;
        const expiry = n % 2 === 0;
        const free = col.freeSpot(d.x, d.z, 0.45, 2.18);
        if (!free) continue;
        const meta = { phase: 'wake', kind: 'wake', subtype: expiry ? 'expiry-exit' : 'wake-exit', attempt: n,
          door: { id: d.id, type: d.type, lodging: d.lodging.kind, x: r3(d.x), z: r3(d.z) } };
        await ensureFootOutdoors(free.x, free.z, 0, col.groundAt(free.x, free.z).y);
        const startY = p.pos.y;
        const calDay = Math.floor(Date.UTC(g.time.today.y, g.time.today.m - 1, g.time.today.d) / 86400000);
        g.lodging.load({ id: d.lodging.id, paid: true, day: calDay, nights: 2, kind: d.lodging.kind,
          entrance: { x: d.x, z: d.z }, hotelStars: d.lodging.kind === 'hotel' ? d.lodging.stars : undefined });
        g.interiors.enter('hotel', 'Audit hotel', d.x, d.z, d.seed, d.footprint, {
          visit: { from: { x: free.x, z: free.z, heading: p.heading + Math.PI, heightHint: startY } },
        });
        const entered = await waitFor(() => !!g.interiors.scene && !g.fading, 20_000);
        if (!entered) { wakeFindings.push({ ...meta, kind: 'spawn', cause: 'pokoj se neotevřel' }); continue; }
        g.interiors.onSleep?.();
        if (!g.sleeping) { wakeFindings.push({ ...meta, kind: 'wake', cause: 'onSleep nenastavil spánek' }); await leaveInterior(); continue; }
        if (expiry) {
          // Pobyt vyprší; Game.frame zavře dialog, probudí hráče a sám zavolá Interiors.exit().
          g.lodging.load({ id: d.lodging.id, paid: true, day: calDay - 5, nights: 1, kind: d.lodging.kind,
            entrance: { x: d.x, z: d.z }, hotelStars: d.lodging.kind === 'hotel' ? d.lodging.stars : undefined });
          g.energy.at = Date.now() - 1000;
          try { g.frame(performance.now(), 1 / 60); } catch (e) { wakeFindings.push({ ...meta, kind: 'exception', cause: 'game.frame: ' + e.message }); }
          await waitFor(() => !g.fading && !g.interiors.scene && !g.sleeping, 10_000);
        } else {
          g.hud.closeDialog();
          if (g.sleeping) wakeFindings.push({ ...meta, kind: 'wake', cause: 'zavření dialogu neukončilo spánek' });
          await g.interiors.exit();
          await waitFor(() => !g.fading && !g.interiors.scene, 10_000);
        }
        const checked = checkPlayer(meta, startY);
        wakeFindings.push(...checked.findings);
        wakeSummaries.push({ ...meta, ok: checked.findings.length === 0, findings: checked.findings.length });
        await leaveInterior();
      }
      // spánek ve stanu venku (bez interiéru): probuzení nesmí změnit polohu ani zablokovat pohyb
      for (let i = 0; i < 2; i++) {
        const cand = groundCandidate('narrow');
        if (!cand) continue;
        await ensureFootOutdoors(cand.x, cand.z, cand.heading, cand.y);
        const meta = { phase: 'wake', kind: 'wake', subtype: 'tent', attempt: n + i + 1,
          from: { x: r3(cand.x), y: r3(cand.y), z: r3(cand.z) } };
        const tentDay = Math.floor(Date.UTC(g.time.today.y, g.time.today.m - 1, g.time.today.d) / 86400000);
        g.lodging.load({ id: 1, paid: true, day: tentDay, nights: 2, kind: 'camp_site', entrance: { x: cand.x, z: cand.z } });
        g.interiors.onSleep?.();
        if (!g.sleeping) wakeFindings.push({ ...meta, kind: 'wake', cause: 'onSleep ve stanu nenastavil spánek' });
        g.hud.closeDialog();
        if (g.sleeping) wakeFindings.push({ ...meta, kind: 'wake', cause: 'probuzení ve stanu neukončilo spánek' });
        const checked = checkPlayer(meta, cand.y);
        wakeFindings.push(...checked.findings);
        wakeSummaries.push({ ...meta, ok: checked.findings.length === 0, findings: checked.findings.length });
      }
      log(`probuzení: ${wakeSummaries.length} scénářů, ${wakeFindings.length} nálezů`);
    }

    // --- převoz sanitkou po těžkém pádu ---
    const rescueFindings = [], rescueSummaries = [];
    if (only === 'all' || only === 'ambulance') {
      await leaveInterior(); resetVehicleState();
      const sources = [];
      for (const cat of ['narrow', 'embankment', 'bridge', 'wall']) {
        await loaded(cat);
        for (let i = 0; i < 2; i++) {
          const cand = groundCandidate(cat);
          if (cand) sources.push({ cat, cand });
        }
      }
      let n = 0;
      for (const { cat, cand } of sources) {
        n++;
        const meta = { phase: 'ambulance', kind: 'ambulance-transport', attempt: n, category: cat,
          from: { x: r3(cand.x), y: r3(cand.y), z: r3(cand.z) } };
        await ensureFootOutdoors(cand.x, cand.z, cand.heading, cand.y);
        const sx = p.pos.x, sz = p.pos.z;
        try {
          g.fallRescue.request();
          g.fallRescue.update(1); g.fallRescue.update(1); g.fallRescue.update(1);
        } catch (e) { rescueFindings.push({ ...meta, kind: 'exception', cause: 'fallRescue: ' + e.message }); continue; }
        const done = await waitFor(() => !g.fading && g.fallRescue.travelling === false && Math.hypot(p.pos.x - sx, p.pos.z - sz) > 5, 60_000);
        if (!done) {
          const stillSame = Math.hypot(p.pos.x - sx, p.pos.z - sz) <= 5;
          if (stillSame) rescueFindings.push({ ...meta, kind: 'prevoz', cause: 'převoz sanitkou se nedokončil' });
        }
        const checked = checkPlayer(meta);
        rescueFindings.push(...checked.findings);
        rescueSummaries.push({ ...meta, ok: checked.findings.length === 0 && done, findings: checked.findings.length });
      }
      log(`sanitka: ${n} scénářů, ${rescueFindings.length} nálezů`);
    }

    // --- snapshoty pro načtení uložené hry (obnovu prověří Node po reloadu) ---
    const saveSnapshots = [];
    if (only === 'all' || only === 'save') {
      await leaveInterior(); resetVehicleState();
      const specs = [
        { name: 'narrow', category: 'narrow', mode: 'ground' },
        { name: 'bridge', category: 'bridge', mode: 'ground' },
        { name: 'embankment', category: 'embankment', mode: 'ground' },
        { name: 'wall', category: 'wall', mode: 'ground' },
        { name: 'tunnel', category: 'tunnel', mode: 'ground' },
        { name: 'water', category: 'embankment', mode: 'water' },
      ];
      for (const spec of specs) {
        if (!(await loaded(spec.category))) continue;
        const cand = spec.mode === 'water' ? waterCandidate('embankment') : groundCandidate(spec.category);
        if (!cand) continue;
        resetVehicleState();
        await leaveInterior();
        p.mode = 'foot';
        p.godMode = false; p.drunk = 0; p.injuryLeft = 0; p.stamina = 1;
        p.spawn(cand.x, cand.z, cand.heading, cand.y, cand.bore);
        const saved = g.save(true);
        const raw = localStorage.getItem('prague-life-save');
        if (!saved || !raw) { log('snapshot se neuložil:', spec.name); continue; }
        saveSnapshots.push({ ...spec, expected: { x: r3(p.pos.x), y: r3(p.pos.y), z: r3(p.pos.z), heading: r3(p.heading), bore: cand.bore?.name ?? null }, raw });
        log(`snapshot ${spec.name}: ${r3(p.pos.x)}, ${r3(p.pos.y)}, ${r3(p.pos.z)}${cand.bore ? ' bore=' + cand.bore.name : ''}`);
      }
    }
    // Diagnostický starý/poškozený save uvnitř budovy: Game.start ho bez kontroly použije.
    let staleSave = null;
    if (saveSnapshots.length) {
      for (const tile of g.world.tiles.values()) {
        for (const info of tile.infos) {
          const rec = info.rec;
          if (!rec.p || rec.p.length < 8 || rec.holes?.length || info.passage || info.arcades?.length || rec.h < 5) continue;
          let sx = 0, sz = 0;
          for (let i = 0; i < rec.p.length; i += 2) { sx += rec.p[i]; sz += rec.p[i + 1]; }
          sx /= rec.p.length / 2; sz /= rec.p.length / 2;
          const y0 = col.groundAt(sx, sz).y;
          if (!col.inside(sx, sz, y0 + 0.5)) continue;
          try {
            const raw = JSON.parse(saveSnapshots[0].raw);
            raw.pos = [sx, sz]; raw.height = y0; raw.heading = 0; delete raw.tunnel;
            staleSave = { raw: JSON.stringify(raw), x: r3(sx), y: r3(y0), z: r3(sz), buildingId: rec.id, tile: tile.key };
            log('stale save uvnitř budovy', rec.id, r3(sx), r3(sz), r3(y0));
            break;
          } catch {}
        }
        if (staleSave) break;
      }
    }

    return {
      seed, exitAttempts: attemptCounter, exitFindings, exitSummaries, kindTotals, catTotals, styleTotals,
      extraFindings, extraSummaries,
      crashFindings, crashSummaries,
      interiorFindings, interiorSummaries,
      wakeFindings, wakeSummaries,
      rescueFindings, rescueSummaries,
      saveSnapshots, staleSave,
      zones: Object.fromEntries(Object.entries(zones).map(([k, z]) => [k, { name: z.name, x: r3(z.x), z: r3(z.z), r: r3(z.r), loaded: z.loaded }])),
    };
  }, { seed: SEED, only });

  // --- načtení uložené hry: skutečný reload pro každý zachycený snapshot ---
  const saveFindings = [], saveSummaries = [];
  const verifyLoaded = async (snap, label, owner) => {
    await page.evaluate((raw) => {
      try { if (window.game?.started) window.game.autoSaveOff = true; } catch {}
      localStorage.setItem('prague-life-save', raw);
    }, snap.raw);
    reloading = true;
    try {
      await page.reload();
      await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
      await startGame(page, { buttonTimeout: 180_000, timeout: 180_000 });
      await waitGameProgress(page, { timeout: 120_000 });
    } finally {
      reloading = false;
    }
    return await page.evaluate(async ({ snap, label, owner }) => {
      const g = window.game, p = g.player, col = g.collision, terrain = g.terrain, input = g.input, dt = 1 / 60;
      g.renderer.render = () => {};
      g.renderer.setAnimationLoop(null);
      g.input.uiOpen = false;
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const waitFor = async (fn, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (fn()) return true; await sleep(25); } return false; };
      if (snap.expected?.bore) await waitFor(() => p.bore?.name === snap.expected.bore, 8000);
      const findings = [];
      const r3 = n => Math.round(n * 1000) / 1000;
      const x = p.pos.x, y = p.pos.y, z = p.pos.z;
      const base = { phase: 'save-load', kind: 'save-load', attempt: label, owner, x: r3(x), y: r3(y), z: r3(z),
        expected: snap.expected ?? null, bore: p.bore?.name ?? null };
      if (![x, y, z].every(Number.isFinite)) { findings.push({ ...base, cause: 'nekončená poloha po načtení' }); return { findings, summary: { ...base, ok: false, findings: 1 } }; }
      if (p.mode !== 'foot') findings.push({ ...base, cause: 'hráč po načtení není pěšky: ' + p.mode });
      if (snap.expected) {
        if (Math.hypot(x - snap.expected.x, z - snap.expected.z) > 0.75)
          findings.push({ ...base, cause: 'poloha po načtení se liší od uložené' });
        if (Math.abs(y - snap.expected.y) > 1.5 && !p.swimming)
          findings.push({ ...base, cause: 'výška po načtení se liší od uložené' });
        if (snap.expected.bore && p.bore?.name !== snap.expected.bore)
          findings.push({ ...base, cause: 'po načtení chybí tunelový bore ' + snap.expected.bore });
      }
      const g0 = col.groundAt(x, z, p.swimming ? p.waterLevel + 0.1 : y, undefined, p.bore);
      if (!g0.water && !g0.bridge && !p.swimming && !p.bore && !terrain.isWater(x, z) && y < terrain.heightAt(x, z) - 0.75)
        findings.push({ ...base, kind: 'propad', cause: 'hráč po načtení pod terénem' });
      if (g0.water && y < g0.y - 0.75) findings.push({ ...base, kind: 'propad', cause: 'hráč po načtení pod dnem vody' });
      if (col.inside(x, z, y + 0.5)) findings.push({ ...base, kind: 'uvnitr', cause: 'hráč po načtení uvnitř budovy/konstrukce' });
      if (col.resolve(x, z, 0.35, y, 1.8).hit) findings.push({ ...base, kind: 'kolize', cause: 'hráč po načtení v kolizi' });
      let waterExit = null;
      if (g0.water || p.swimming) {
        const level = g0.water ? g0.level : p.waterLevel, gridStep = 4, radius = 240;
        const waterNode = (gx, gz) => {
          const px = gx * gridStep, pz = gz * gridStep, q = col.groundAt(px, pz, level + 0.1);
          return q.water && !col.resolve(px, pz, 0.35, level - 1.15, 1.8).hit ? { x: px, z: pz } : null;
        };
        const bankNear = (px, pz) => {
          for (const [dx, dz] of [[1,0],[0,1],[-1,0],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
            const len = Math.hypot(dx, dz), tx = px + dx / len * 1.25, tz = pz + dz / len * 1.25;
            const q = col.groundAt(tx, tz, level + 0.1);
            if (q.water || q.y > level + 1.3) continue;
            let blocked = false;
            for (let k = 0; k <= 5 && !blocked; k++) {
              const f = k / 5, mx = px + (tx - px) * f, mz = pz + (tz - pz) * f;
              if (col.resolve(mx, mz, 0.35, level - 1.15, 1.8).hit) blocked = true;
            }
            if (!blocked && !col.inside(tx, tz, q.y + 0.5)) return { x: r3(tx), z: r3(tz), y: r3(q.y) };
          }
          return null;
        };
        const queue = [], seen = new Set(), cx = Math.round(x / gridStep), cz = Math.round(z / gridStep);
        const seedNode = (gx, gz) => {
          const key = gx + ',' + gz;
          if (seen.has(key)) return;
          const node = waterNode(gx, gz);
          if (!node || Math.hypot(node.x - x, node.z - z) > 5) return;
          seen.add(key); queue.push([gx, gz]);
        };
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) seedNode(cx + dx, cz + dz);
        for (let qi = 0; qi < queue.length && qi < 30000 && !waterExit; qi++) {
          const [gx, gz] = queue[qi], node = waterNode(gx, gz);
          if (!node || Math.hypot(node.x - x, node.z - z) > radius) continue;
          waterExit = bankNear(node.x, node.z);
          if (waterExit) break;
          for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
            const nx = gx + dx, nz = gz + dz, key = nx + ',' + nz;
            if (seen.has(key)) continue;
            seen.add(key);
            const next = waterNode(nx, nz);
            if (next && Math.hypot(next.x - x, next.z - z) <= radius + gridStep) queue.push([nx, nz]);
          }
        }
        if (!waterExit) findings.push({ ...base, kind: 'voda', cause: 'po načtení ve vodě bez dosažitelného břehu' });
      }
      // pohyb aspoň jedním ze čtyř světových směrů
      const sx = p.pos.x, sy = p.pos.y, sz = p.pos.z, sh = p.heading, bore = p.bore;
      let moved = false, probes = [];
      input.uiOpen = false; input.setVirtual('KeyW', 1); input.setVirtual('KeyS', 0); input.setVirtual('ShiftLeft', 0); input.setVirtual('Space', 0);
      try {
        for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
          p.spawn(sx, sz, sh, sy, bore);
          p.mode = 'foot'; p.stamina = 1; p.injuryLeft = 0; p.drunk = 0; p.godMode = false; p.heroTrial = false;
          p.ragdollActive = false; p.fallVelocity = null; p.exercisePose = null;
          let maxD = 0;
          for (let i = 0; i < 180; i++) {
            p.step(dt, yaw, false, 100, 6);
            const d = Math.hypot(p.pos.x - sx, p.pos.z - sz);
            if (d > maxD) maxD = d;
            if (d > 0.5) break;
          }
          probes.push({ yaw: Math.round(yaw * 180 / Math.PI), moved: +maxD.toFixed(2) });
          if (maxD > 0.5) { moved = true; break; }
        }
      } finally { input.setVirtual('KeyW', 0); }
      if (!moved) findings.push({ ...base, kind: 'zaseknuti', cause: 'po načtení se hráč nepohne v žádném ze čtyř směrů', probes });
      p.spawn(sx, sz, sh, Number.isFinite(sy) ? sy : Infinity, bore);
      return { findings, summary: { ...base, ok: findings.length === 0, findings: findings.length, waterExit, moved } };
    }, { snap, label, owner });
  };
  for (const snap of result.saveSnapshots ?? []) {
    const r = await verifyLoaded(snap, snap.name, snap.mode === 'water' ? 'save-load-voda' : snap.category);
    saveFindings.push(...r.findings);
    saveSummaries.push({ ...r.summary, name: snap.name });
    console.log(`  načtení ${snap.name}: ${r.findings.length ? 'NÁLEZ ' + r.findings.length : 'ok'}`);
  }
  if (result.staleSave) {
    const r = await verifyLoaded(result.staleSave, 'stale-inside-building', 'Game.ts:start');
    saveFindings.push(...r.findings);
    saveSummaries.push({ ...r.summary, name: 'stale-inside-building', stale: true });
    console.log(`  načtení staré polohy uvnitř budovy: ${r.findings.length ? 'NÁLEZ ' + r.findings.length : 'ok'}`);
  }

  const runtimeSec = Math.round((Date.now() - t0) / 1000);
  result.saveSnapshots = (result.saveSnapshots ?? []).map(({ raw, ...rest }) => rest);
  const report = { seed: SEED, runtimeSec, browser: describe(browser), ...result, saveFindings, saveSummaries, errors };
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  const allFindings = [...result.exitFindings, ...result.extraFindings, ...result.crashFindings,
    ...result.interiorFindings, ...result.wakeFindings, ...result.rescueFindings, ...saveFindings];
  console.log(`pokusů o výstup: ${result.exitAttempts}, nálezů: ${allFindings.length} (výstup ${result.exitFindings.length}, mimo ${result.extraFindings.length}, pád letadla ${result.crashFindings.length}, interiér ${result.interiorFindings.length}, probuzení ${result.wakeFindings.length}, sanitka ${result.rescueFindings.length}, načtení ${saveFindings.length}), čas ${runtimeSec} s`);
  console.log('druhy:', JSON.stringify(result.kindTotals));
  console.log('styly:', JSON.stringify(result.styleTotals));
  console.log('zóny:', JSON.stringify(result.zones));
  for (const s of result.exitSummaries) console.log(`  ${s.category}: ${s.ok}/${s.attempts} ok (${s.zone})`);
  console.log('snapshoty:', result.saveSnapshots?.map(s => s.name).join(', ') || 'žádné');
  const samples = [...result.exitFindings, ...result.extraFindings, ...result.crashFindings, ...result.interiorFindings,
    ...result.wakeFindings, ...result.rescueFindings, ...saveFindings];
  const seen = new Set();
  for (const f of samples) {
    const key = `${f.phase}|${f.kind}|${f.style ?? f.subtype ?? ''}|${f.cause}`;
    if (seen.has(key)) continue; seen.add(key);
    console.log('  NÁLEZ', JSON.stringify(f));
  }
  console.log('report:', reportPath);
  if (errors.length) { console.error('chyby v konzoli:\n  ' + errors.join('\n  ')); process.exitCode = 1; }
  if (allFindings.length) process.exitCode = 1;
} finally {
  await browser.close();
}
