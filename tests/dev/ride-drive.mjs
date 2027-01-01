// Režim Jízda (#1809), jízdní zkoušky: každý prostředek se vybere nabídkou a ujede se skutečnými klávesami.
// Vozy a kola 200 m po ulicích se zatáčkou, zabrzdí a couvnou; plavidla 60 m; letadlo vzlétne, zatočí a přistane.
// GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a node tests/dev/ride-drive.mjs [VÝSTUP] [--only=id,id]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/ride-drive';
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
mkdirSync(out, { recursive: true });
const WATER = ['boat', 'paddle', 'kayak', 'paddleboard', 'rowboat'];
const BOARDS = ['scooter', 'skateboard'];
const ALL = ['escooter', 'taxi', 'van', 'ambulance', 'police', 'responseVan', 'boat', 'paddle', 'kayak', 'fire', 'paddleboard', 'rowboat',
  'ebike', 'cargoBike', 'scooter', 'skateboard', 'hatchback', 'estate', 'sedan', 'liftback', 'coupe', 'mpv', 'suv', 'plane'];

const browser = await launchBrowser({ longRun: false });
console.log(describe(browser));
const page = await (await browser.newContext({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' })).newPage();
page.setDefaultTimeout(300000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('rideTrial', '1');
url.searchParams.set('quality', 'low');
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#ride-picker[open]', { timeout: 420000 });

/** Řidič v okně: drží klávesy podle stavu a vrací naměřené hodnoty. */
await page.evaluate(() => {
  const held = new Set();
  const key = (code, down) => {
    if (held.has(code) === down) return;
    if (down) held.add(code); else held.delete(code);
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code.replace(/^Key/, '').toLowerCase(), bubbles: true }));
  };
  const release = () => { for (const code of [...held]) key(code, false); };
  const frame = () => new Promise(requestAnimationFrame);
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const g = () => window.game;
  const body = () => g().vehicles.current ?? g().skateboard.motion ?? null;
  const read = () => {
    const v = g().vehicles.current;
    if (v) return { x: v.pos.x, y: v.pos.y, z: v.pos.z, h: v.heading, speed: v.speed };
    const m = g().skateboard.motion, p = g().player;
    return m ? { x: m.x, y: m.y, z: m.z, h: p.heading, speed: p.speed } : null;
  };

  /** Lomená čára po načtených ulicích od vozidla ve směru jízdy, s přechody do navazujících ulic. */
  function route(length) {
    const s = read();
    const lines = [];
    for (const tile of g().world.tiles.values()) for (const r of tile.data.roads) {
      if (r.bridge || r.tunnel || !['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'cycleway', 'pedestrian'].includes(r.t)) continue;
      const pts = [];
      for (let i = 0; i < r.p.length; i += 2) pts.push([r.p[i], r.p[i + 1]]);
      if (pts.length > 1) lines.push(pts);
    }
    const f = [Math.sin(s.h), Math.cos(s.h)];
    let best = null;
    for (const line of lines) for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i], [bx, bz] = line[i + 1], dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
      const k = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / (len * len)));
      const d = Math.hypot(s.x - ax - dx * k, s.z - az - dz * k), along = (dx * f[0] + dz * f[1]) / len;
      const score = d + (1 - Math.abs(along)) * 20;
      if (!best || score < best.score) best = { score, line, i, forward: along >= 0 };
    }
    if (!best) return null;
    let { line, i, forward } = best;
    const path = [[s.x, s.z]];
    let total = 0;
    const used = new Set([line]);
    for (;;) {
      const rest = forward ? line.slice(i + 1) : line.slice(0, i + 1).reverse();
      for (const p of rest) { const last = path[path.length - 1]; total += Math.hypot(p[0] - last[0], p[1] - last[1]); path.push(p); }
      if (total >= length) return path;
      const end = path[path.length - 1], prev = path[path.length - 2], dir = Math.atan2(end[0] - prev[0], end[1] - prev[1]);
      let next = null;
      for (const other of lines) {
        if (used.has(other)) continue;
        for (let j = 0; j < other.length; j++) {
          if (Math.hypot(other[j][0] - end[0], other[j][1] - end[1]) > 4) continue;
          for (const fw of [true, false]) {
            const q = other[fw ? j + 1 : j - 1];
            if (!q) continue;
            const turn = Math.abs(wrap(Math.atan2(q[0] - end[0], q[1] - end[1]) - dir));
            if (turn < 2 && (!next || turn < next.turn)) next = { turn, line: other, i: fw ? j : j - 1, forward: fw };
          }
        }
      }
      if (!next) return path;
      ({ line, i, forward } = next);
      used.add(line);
    }
  }

  function free(s, h, length, radius) {
    const col = g().collision;
    for (let d = 2; d <= length; d += 0.7) {
      const x = s.x + Math.sin(h) * d, z = s.z + Math.cos(h) * d;
      if (col.resolve(x, z, radius, col.groundAt(x, z, s.y + 1).y + 0.3, 1.4).hit) return false;
    }
    return true;
  }
  function steerClear(s, want, length, radius) {
    for (const d of [0, 0.2, -0.2, 0.4, -0.4, 0.65, -0.65, 0.9, -0.9]) if (free(s, want + d, length, radius)) return want + d;
    return want;
  }

  async function follow(target, cruise, seconds) {
    let path = route(target + 60), again = 0;
    if (!path) return { driven: 0, reason: 'žádná ulice' };
    let s = read(), prev = s, driven = 0, i = 1, turned = 0, top = 0, lastProgress = performance.now(), mark = 0;
    const start = performance.now();
    while (driven < target) {
      await frame();
      s = read();
      if (!s) { release(); return { driven, reason: 'řidič vypadl' }; }
      driven += Math.hypot(s.x - prev.x, s.z - prev.z);
      turned += Math.abs(wrap(s.h - prev.h));
      top = Math.max(top, Math.abs(s.speed));
      prev = s;
      while (i < path.length - 1 && Math.hypot(path[i][0] - s.x, path[i][1] - s.z) < 6) i++;
      // jako řidič: sloupek či zaparkovaný vůz v cestě objede nejbližším volným směrem
      const want = steerClear(s, Math.atan2(path[i][0] - s.x, path[i][1] - s.z), 6, 1.1), err = wrap(want - s.h);
      const sharp = Math.abs(err) > 0.5;
      key('KeyA', err > 0.07);
      key('KeyD', err < -0.07);
      key('KeyW', Math.abs(s.speed) < (sharp ? 3 : cruise));
      key('KeyS', sharp && s.speed > 5);
      if (driven - mark > 3) { mark = driven; lastProgress = performance.now(); }
      if (performance.now() - lastProgress > 25000) { release(); return { driven, turned, top, reason: 'uvízl', at: [s.x, s.z] }; }
      if (performance.now() - start > seconds * 1000) { release(); return { driven, turned, top, reason: 'čas' }; }
      if (i === path.length - 1 && Math.hypot(path[i][0] - s.x, path[i][1] - s.z) < 6) {
        // slepá ulice: navaž novou trasu od místa, kde vůz stojí
        const end = path[path.length - 1];
        path = route(target - driven + 60);
        // trasa nevede dál (podjezd je v datech most): pokračuj rovně, překážky objede řízení
        if (!path || Math.hypot(path[path.length - 1][0] - end[0], path[path.length - 1][1] - end[1]) < 10) {
          if (again++ > 5) break;
          path = [[s.x, s.z], [s.x + Math.sin(s.h) * 60, s.z + Math.cos(s.h) * 60]];
        }
        i = 1;
      }
    }
    release();
    return { driven, turned, top };
  }

  /** Plavidlo drží příď ve volné vodě: když vpředu do 25 m voda není, zatáčí ke straně, kde je. */
  async function sail(target, seconds) {
    let s = read(), prev = s, driven = 0, turned = 0, top = 0;
    const start = performance.now(), wet = (h, d) => {
      const x = s.x + Math.sin(h) * d, z = s.z + Math.cos(h) * d;
      const col = g().collision, under = col.groundAt(x, z, -Infinity);
      return under.water && !col.resolve(x, z, 2, under.level - 0.5, 3).hit && !col.hitsBridgeNavigation(x, z, 2, under.level, 3);
    };
    const clear = h => [4, 8, 11, 15, 20, 25].every(d => wet(h, d));
    while (driven < target || turned < 0.6) {
      const wantTurn = driven > target / 4 && turned < 0.6;
      await frame();
      s = read();
      if (!s) { release(); return { driven, reason: 'řidič vypadl' }; }
      driven += Math.hypot(s.x - prev.x, s.z - prev.z);
      turned += Math.abs(wrap(s.h - prev.h));
      top = Math.max(top, Math.abs(s.speed));
      prev = s;
      const want = wantTurn ? (clear(s.h + 0.7) ? 1 : -1) : clear(s.h) ? 0 : clear(s.h + 0.7) ? 1 : -1;
      key('KeyA', want > 0);
      key('KeyD', want < 0);
      key('KeyW', true);
      if (performance.now() - start > seconds * 1000) { release(); return { driven, turned, top, reason: 'čas', at: [s.x, s.z] }; }
    }
    release();
    return { driven, turned, top };
  }

  async function brakeAndReverse(canReverse) {
    release();
    const before = read().speed, t0 = performance.now();
    while (Math.abs(read().speed) > 0.3 && performance.now() - t0 < 30000) { key('KeyS', read().speed > 0.3); await frame(); }
    release();
    const stopped = Math.abs(read().speed) <= 0.6;
    let back = 0;
    if (canReverse) {
      const a = read(), t1 = performance.now();
      while (performance.now() - t1 < 20000 && back < 2) {
        key('KeyS', true);
        await frame();
        const b = read();
        back = -((b.x - a.x) * Math.sin(a.h) + (b.z - a.z) * Math.cos(a.h));
      }
      release();
    }
    return { before, stopped, back };
  }

  /** Vzlet z dráhy, mírná zatáčka tam a zpět ve 20 m a přistání s ubraným plynem. */
  async function flight() {
    const v = () => g().vehicles.current;
    const height = () => v().pos.y - g().collision.groundAt(v().pos.x, v().pos.z, v().pos.y).y;
    const h0 = v().heading, start = performance.now();
    let phase = 'vzlet', since = 0, maxHeight = 0, turned = 0, prevH = h0, air = false, last = null;
    while (performance.now() - start < 300000) {
      await frame();
      if (!v() || v().kind !== 'plane') { release(); return { reason: `havárie ve fázi ${phase}`, maxHeight, turned, last }; }
      const p = v(), h = height(), heading = window.__yaw(p.quat), bank = window.__bank(p.quat), pitch = window.__pitch(p.quat);
      const speed = p.vel.length();
      maxHeight = Math.max(maxHeight, h);
      turned += Math.abs(wrap(heading - prevH));
      prevH = heading;
      air ||= p.airborne;
      if (p.airborne) last = { h: +h.toFixed(1), vy: +p.vel.y.toFixed(2), speed: +speed.toFixed(1), bank: +bank.toFixed(2), pitch: +pitch.toFixed(2) };
      let nose = 0, roll = 0, cruise = 34;
      if (phase === 'vzlet') { nose = speed > 25 ? 0.1 : 0; if (p.airborne && h > 18) { phase = 'zatáčka'; since = performance.now(); } }
      else if (phase === 'zatáčka') {
        const t = (performance.now() - since) / 1000;
        nose = Math.max(-0.08, Math.min(0.1, (20 - h) * 0.012));
        roll = t < 4 ? 0.2 : t < 10 ? -0.2 : 0;
        if (t > 14) phase = 'přistání';
      } else {
        cruise = h > 4 ? 31 : 0;
        nose = h > 6 ? -0.05 : h > 2 ? -0.02 : 0.02;
        if (!p.airborne) {
          for (const code of ['ShiftLeft', 'KeyS', 'KeyW', 'KeyA', 'KeyD']) key(code, false);
          key('KeyX', p.throttle > 0.02); key('Space', true);
          if (speed < 0.5) { release(); return { landed: true, maxHeight, turned, air }; }
          continue;
        }
      }
      const throttle = phase === 'přistání' ? (cruise === 0 ? 0 : speed > cruise ? 0.25 : 0.55) : 1;
      key('ShiftLeft', p.throttle < throttle - 0.04);
      key('KeyX', p.throttle > throttle + 0.04);
      key('KeyS', pitch < nose - 0.015);
      key('KeyW', pitch > nose + 0.015);
      key('KeyD', bank < roll - 0.05);
      key('KeyA', bank > roll + 0.05);
    }
    release();
    return { reason: `čas ve fázi ${phase}`, maxHeight, turned, last };
  }
  window.__ride = { follow, sail, brakeAndReverse, flight, read, release, body };
});
// pomocné úhly z kvaternionu (bez three.js ve stránce): yaw kolem Y, náklon kolem osy trupu
await page.evaluate(() => {
  window.__yaw = q => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  window.__pitch = q => Math.asin(Math.max(-1, Math.min(1, 2 * (q.y * q.z - q.w * q.x))));
  window.__bank = q => Math.atan2(2 * (q.x * q.y + q.w * q.z), 1 - 2 * (q.x * q.x + q.z * q.z));
});

const results = [];
for (const id of only ?? ALL) {
  const before = errors.length, t0 = Date.now();
  const row = { id };
  try {
    await page.evaluate(() => window.__ride.release());
    if (!await page.$('#ride-picker[open]')) await page.keyboard.press('Enter');
    await page.waitForSelector('#ride-picker[open]', { timeout: 30000 });
    await page.click(`#ride-picker button[data-ride="${id}"]`);
    await page.waitForFunction(() => !document.querySelector('#ride-picker[open]') || document.querySelector('#ride-picker output')?.textContent.startsWith('Vhodné'), null, { timeout: 200000 });
    if (await page.$('#ride-picker[open]')) throw new Error('výběr neuspěl');
    await page.evaluate(() => window.game.waitSim(1));
    await page.screenshot({ path: `${out}/nasednuti-${id}.png` });
    // přesně jeden vyvolaný prostředek: po výměně po starém nic nezůstalo
    row.summoned = await page.evaluate(() => window.game.vehicles.vehicles.filter(v => v.godSummoned).length);
    if (id === 'plane') row.flight = await page.evaluate(() => window.__ride.flight());
    else {
      const water = WATER.includes(id), board = BOARDS.includes(id);
      row.drive = water ? await page.evaluate(() => window.__ride.sail(60, 420))
        : await page.evaluate(cruise => window.__ride.follow(200, cruise, 240), board ? 4 : id === 'escooter' || id === 'cargoBike' || id === 'ebike' ? 5 : 9);
      row.stop = await page.evaluate(reverse => window.__ride.brakeAndReverse(reverse), !board);
    }
    await page.screenshot({ path: `${out}/po-jizde-${id}.png` });
  } catch (error) {
    row.error = String(error).slice(0, 300);
    await page.screenshot({ path: `${out}/chyba-${id}.png` }).catch(() => {});
  }
  row.errors = errors.slice(before, before + 3);
  row.seconds = Math.round((Date.now() - t0) / 1000);
  row.ok = !row.error && !row.errors.length && (id === 'plane' ? !!row.flight?.landed
    : (row.drive?.driven ?? 0) >= (WATER.includes(id) ? 60 : 200) && !!row.stop?.stopped);
  results.push(row);
  console.log(JSON.stringify(row));
  writeFileSync(`${out}/jizdy.json`, JSON.stringify(results, null, 1));
}
await browser.close();
const num = (v, d = 1) => (v ?? 0).toFixed(d).replace('.', ',');
writeFileSync(`${out}/tabulka.md`, ['| Prostředek | Ujeto (m) | Zatočení (rad) | Zabrzdil | Couval (m) | Chyby | Výsledek |', '|---|---|---|---|---|---|---|',
  ...results.map(r => r.flight
    ? `| ${r.id} | vzlet, výška ${num(r.flight.maxHeight, 0)} m | ${num(r.flight.turned)} | přistání: ${r.flight.landed ? 'ano' : r.flight.reason} | – | ${r.errors.length} | ${r.ok ? 'ano' : 'NE'} |`
    : `| ${r.id} | ${num(r.drive?.driven, 0)} | ${num(r.drive?.turned)} | ${r.stop?.stopped ? 'ano' : 'ne'} | ${BOARDS.includes(r.id) ? 'neumí' : num(r.stop?.back)} | ${r.errors.length} | ${r.ok ? 'ano' : `NE ${r.error ?? r.drive?.reason ?? ''}`} |`)].join('\n') + '\n');
const bad = results.filter(r => !r.ok).map(r => r.id);
console.log(bad.length ? `RIDE-DRIVE: CHYBY ${bad.join(', ')}` : 'RIDE-DRIVE: OK');
process.exit(bad.length ? 1 : 0);
