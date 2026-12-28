// Plošná kontrola návratu z interiérů (#1129): každé dveře z Places, atrakcí a zvláštních vstupů
// musí po vstupu a odchodu vrátit hráče ven do 3 m od dveří na volné místo (kolize, terén, voda).
// Dávky po čtvrtích: `node tests/dev/doors-return.mjs --quarter=josefov` (výchozí `all`),
// `--tile=x,z` omezí běh na vybrané dlaždice (lze opakovat). Pro noční sadu lze práci rozdělit na n dílů:
// `--batch=1/4` … `--batch=4/4` (dlaždice v pořadí manifestu po souvislých úsecích, atrakce
// a MallVisit podle stabilního hashe; každá dávka zapíše <čtvrť>-b<i>of<n>.json/.tsv).
// Výsledek se vypíše po dveřích a uloží do test-results/doors-return/<čtvrť>.json/.tsv.
//
// Skript kontroluje stav hry (kolize, terén, přechody interiérů), ne vykreslené pixely, proto hned po
// vytvoření hry vypne kreslení scény: bez toho software WebGL (Mesa/llvmpipe) brzdí smyčku na sekundy
// za snímek a tisíce dveří by neproběhly v rozumném čase.
// Od dveří se navíc musí dát odejít pěšky aspoň 200 m (prohledání volných míst, v těsných místech po 0,15 m); dveře v uzavřeném
// dvoře nebo za překážkou selžou s dosahem v poli `walk`.
// Výchozí čas je úterý 13. 6. 2028 16:00 (obecní dveře a většina atrakcí), Obecní dům zvlášť 22. 12. 2026
// 10:00 a venue (Anežský klášter, Muzeum MHD) v sobotu 17. 6. 2028 16:00. Dveře v areálu Zoo dostanou
// platnou vstupenku, protože bez ní ostraha hráče vyvede k pokladně ještě před interakcí.
import { checkRenderer, describe, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock, estimatedOpenings } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { waitGameProgress } from '../lib/start-game.mjs';

import { QUARTERS, nearestQuarter } from './lib/doorQuarters.mjs';

const args = process.argv.slice(2);
const arg = prefix => args.find(a => a.startsWith(prefix))?.slice(prefix.length);
const quarter = arg('--quarter=') ?? 'all';
const tileFilter = new Set(args.filter(a => a.startsWith('--tile=')).map(a => a.slice(7)));
const includeTile = (x, z) => !tileFilter.size || tileFilter.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`);
const batchArg = arg('--batch=');
const batchMatch = batchArg ? /^(\d+)\/(\d+)$/.exec(batchArg) : null;
const out = path.resolve(arg('--out=') ?? 'test-results/doors-return');
const chunkSize = Math.max(1, Number(arg('--chunk=') ?? 24));
const batchSlot = (key, count) => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % count) + 1;
};
if (args.includes('--list')) {
  for (const q of QUARTERS) console.log(q.name);
  process.exit(0);
}
if (quarter !== 'all' && !QUARTERS.some(q => q.name === quarter)) {
  console.error(`Neznámá čtvrť: ${quarter}. Použij --list.`);
  process.exit(2);
}
if (batchArg && (!batchMatch || +batchMatch[1] < 1 || +batchMatch[2] < 1 || +batchMatch[1] > +batchMatch[2])) {
  console.error(`Neplatná dávka: ${batchArg}. Použij --batch=<i>/<n>, například --batch=1/4.`);
  process.exit(2);
}
const batch = batchMatch ? { index: +batchMatch[1], count: +batchMatch[2] } : null;
const selected = quarter === 'all' ? null : quarter;
fs.mkdirSync(out, { recursive: true });

const errors = [];
const browser = await launchBrowser({ longRun: true });
let results = [];
let browserInfo = null;
try {
  const page = await browser.newPage({
    viewport: { width: 900, height: 540 }, locale: 'cs-CZ', reducedMotion: 'reduce',
  });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    window.addEventListener('unhandledrejection', e => console.error('unhandledrejection:', e.reason?.stack ?? String(e.reason)));
    let game;
    Object.defineProperty(window, 'game', {
      configurable: true,
      get: () => game,
      set: value => {
        game = value;
        if (value?.renderer) {
          const info = value.renderer.info;
          value.renderer.render = () => { info.render.frame++; };
        }
      },
    });
  });
  await fixClock(page, [2028, 6, 13]);
  await estimatedOpenings(page);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'low');
  // Režim sports nemá vázané termíny prohlídek, takže planetárium lze otevřít stejně jako ostatní dveře.
  // Externě zvolený režim spouští hru přímo bez úvodní obrazovky.
  url.searchParams.set('mode', 'sports');
  await page.goto(url.href);
  console.log('prohlížeč:', describe(browser));
  console.log('vykreslovač:', await checkRenderer(page));
  await waitGameProgress(page, { timeout: 240_000 * T, minFrames: 5 });
  await clearWeather(page);
  browserInfo = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return { renderer: gl ? gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : null, userAgent: navigator.userAgent };
  });
  await page.evaluate(installDoorHelpers);

  const tiles = await page.evaluate(() => window.game.world.manifest.list.map(([x, z]) => ({ key: `${x},${z}`, cx: x * 500 + 250, cz: z * 500 + 250 })));
  const tileBatch = i => batch ? Math.min(batch.count, Math.floor((i * batch.count) / tiles.length) + 1) : 1;
  const selectedTiles = tiles.filter((t, i) =>
    (!selected || nearestQuarter(t.cx, t.cz) === selected) &&
    includeTile(t.cx, t.cz) &&
    (!batch || tileBatch(i) === batch.index));
  if (tileFilter.size && !selectedTiles.length) throw Error('Výběru neodpovídá žádná dlaždice.');
  const attractions = await page.evaluate(() => window.game.attractions.doors.map(d => ({
    venue: d.venue, interior: d.interior ?? null, lat: d.lat, lon: d.lon, x: d.x, z: d.z,
  })));

  const runBatch = async (label, from, to) => {
    for (let i = from; i < to; i += chunkSize) {
      const part = await page.evaluate(([a, b]) => window.__doorReturn.runQueue(a, b), [i, Math.min(to, i + chunkSize)]);
      results.push(...part);
      for (const r of part) {
        if (r.status === 'fail') console.log(`  SELHALO ${r.key}: ${r.reason}`);
      }
    }
    const batchResults = results.slice(results.length - (to - from));
    if (label) console.log(`${label}: ${batchResults.length} dveří, ${batchResults.filter(r => r.status === 'pass').length} prošlo, ${batchResults.filter(r => r.status === 'fail').length} selhalo, ${batchResults.filter(r => r.status === 'excluded').length} vyřazeno`);
  };

  // Sousední řádky v opačném směru, ať se při každém obratu nezahazuje načtené okolí.
  selectedTiles.sort((a, b) => a.cz - b.cz || (Math.floor(a.cz / 500) % 2 ? b.cx - a.cx : a.cx - b.cx));
  for (const tile of selectedTiles) {
    await page.evaluate(({ cx, cz }) => {
      const g = window.game;
      g.player.spawn(cx, cz, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, tile);
    await page.waitForFunction(({ key, cx, cz }) => {
      const g = window.game;
      // Bez vykreslování lze mezi snímky zpracovat více kroků stejné fronty.
      g.world.update(cx, cz, 30);
      const until = performance.now() + 30;
      g.places.checkRadius = Infinity;
      while (g.places.pendingDoorChecks && performance.now() < until) g.places.processChecks();
      return g.world.tiles.has(key) && g.world.isAreaLoaded(cx, cz, 600) && g.world.pendingApply === 0 &&
        g.world.lodDone && g.buildings.tiles.has(key) && !g.terrain.uploading && !g.places.pendingDoorChecks;
    }, tile, { timeout: 120_000 * T, polling: 100 });
    const count = await page.evaluate(tileKey => window.__doorReturn.makePlacesQueue(tileKey), tile.key);
    if (!count) continue;
    const before = results.length;
    await runBatch(null, 0, count);
    const done = results.slice(before);
    fs.appendFileSync(path.join(out, `progress-${process.pid}.jsonl`), JSON.stringify({ tile: tile.key, done }) + '\n');
    console.log(`${tile.key} (${nearestQuarter(tile.cx, tile.cz)}): ${done.length} dveří, ${done.filter(r => r.status === 'pass').length} prošlo, ${done.filter(r => r.status === 'fail').length} selhalo`);
  }

  const attractionList = [];
  for (const d of attractions) {
    const [x, z] = toLocal(d.lat, d.lon);
    if (!includeTile(x, z)) continue;
    const q = nearestQuarter(x, z);
    if (selected && q !== selected) continue;
    if (batch && batchSlot(`attractions:${d.venue}`, batch.count) !== batch.index) continue;
    if (!d.interior && d.venue !== 'casemates') {
      attractionList.push({ venue: d.venue, skip: 'vstupenkový pult bez interiéru' });
      continue;
    }
    attractionList.push({ venue: d.venue, quarter: q });
  }
  const lateLoads = new Set(['maze', 'observatory', 'ntm', 'strahov', 'vitkov', 'troja', 'fatamorgana', 'planetarium', 'hydropolis', 'zlata', 'florenc', 'veletrzni', 'vit-cathedral', 'vit-tower']);
  for (const item of attractionList) {
    const meta = { key: `attractions:${item.venue}`, source: 'attractions', kind: 'attraction', type: item.venue, name: item.venue, quarter: item.quarter };
    if (item.skip) {
      results.push({ ...meta, status: 'excluded', reason: item.skip });
      continue;
    }
    const resolved = await page.evaluate(async venue => {
      const g = window.game, door = g.attractions.doors.find(d => d.venue === venue);
      if (!door) return { ok: false, reason: 'dveře nejsou v Attractions.doors' };
      g.player.spawn(door.x, door.z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      return { ok: true, x: door.x, z: door.z };
    }, item.venue);
    if (!resolved.ok) { results.push({ ...meta, status: 'fail', reason: resolved.reason }); console.log(`  SELHALO ${meta.key}: ${resolved.reason}`); continue; }
    const attrKey = `${Math.floor(resolved.x / 500)},${Math.floor(resolved.z / 500)}`;
    await page.waitForFunction(([x, z, key]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key) && !g.terrain.uploading && !g.places.pendingDoorChecks;
    }, [resolved.x, resolved.z, attrKey], { timeout: 120_000 * T, polling: 100 }).catch(() => {});
    if (lateLoads.has(item.venue)) {
      await page.evaluate(venue => window.game.attractions.prepareInterior(window.game.attractions.doors.find(d => d.venue === venue).interior), item.venue).catch(() => {});
    }
    await page.evaluate(() => { const g = window.game; g.attractions.doorTimer = 0; g.attractions.update(0); });
    await page.waitForFunction(venue => window.game.attractions.doors.find(d => d.venue === venue)?.resolved, item.venue, { timeout: 30_000 * T }).catch(() => {});
    const result = await page.evaluate(venue => window.__doorReturn.runAttraction(venue), item.venue);
    results.push(result);
    console.log(`  ${result.status === 'pass' ? '✓' : result.status === 'fail' ? 'SELHALO' : 'vyřazeno'} ${result.key}${result.reason ? `: ${result.reason}` : ''}`);
  }

  const [mallX, mallZ] = toLocal(50.072114, 14.4026545);
  const mallQuarter = nearestQuarter(mallX, mallZ);
  if (includeTile(mallX, mallZ) && (!selected || selected === mallQuarter) && (!batch || batchSlot('mall:shopping-centre', batch.count) === batch.index)) {
    const mallKey = `${Math.floor(mallX / 500)},${Math.floor(mallZ / 500)}`;
    await page.evaluate(({ x, z }) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, { x: mallX, z: mallZ });
    await page.waitForFunction(({ key, x, z }) => {
      const g = window.game;
      // Bez vykreslování lze mezi snímky zpracovat více kroků stejné fronty.
      g.world.update(x, z, 30);
      const until = performance.now() + 30;
      g.places.checkRadius = Infinity;
      while (g.places.pendingDoorChecks && performance.now() < until) g.places.processChecks();
      return g.world.tiles.has(key) && g.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 &&
        g.world.lodDone && g.buildings.tiles.has(key) && !g.terrain.uploading && !g.places.pendingDoorChecks;
    }, { key: mallKey, x: mallX, z: mallZ }, { timeout: 120_000 * T, polling: 100 });
    const result = await page.evaluate(() => window.__doorReturn.runMall());
    results.push(result);
    console.log(`  ${result.status === 'pass' ? '✓' : result.status === 'fail' ? 'SELHALO' : 'vyřazeno'} ${result.key}${result.reason ? `: ${result.reason}` : ''}`);
  }
} finally {
  await browser.close();
}

const summary = {
  quarter,
  batch,
  browser: browserInfo,
  total: results.length,
  passed: results.filter(r => r.status === 'pass').length,
  failed: results.filter(r => r.status === 'fail').length,
  excluded: results.filter(r => r.status === 'excluded').length,
  bySource: Object.fromEntries([...new Set(results.map(r => r.source))].map(source => {
    const rows = results.filter(r => r.source === source);
    return [source, { total: rows.length, passed: rows.filter(r => r.status === 'pass').length, failed: rows.filter(r => r.status === 'fail').length, excluded: rows.filter(r => r.status === 'excluded').length }];
  })),
  failures: results.filter(r => r.status === 'fail'),
  exclusions: results.filter(r => r.status === 'excluded'),
  errors,
};
const stem = `${quarter === 'all' ? 'all' : quarter}${batch ? `-b${batch.index}of${batch.count}` : ''}`;
fs.writeFileSync(path.join(out, `${stem}.json`), JSON.stringify({ summary, results }, null, 2) + '\n');
const columns = ['key', 'source', 'kind', 'type', 'name', 'quarter', 'status', 'reason', 'distance', 'offset', 'walk'];
fs.writeFileSync(path.join(out, `${stem}.tsv`), [
  columns.join('\t'),
  ...results.map(r => columns.map(c => r[c] ?? '').join('\t')),
].join('\n') + '\n');
console.log('SOUHRN', JSON.stringify(summary));
if (summary.failed || errors.length) process.exitCode = 1;

async function installDoorHelpers() {
  const g = window.game;
  const H = window.__doorReturn = {};
  let dialog = null;
  const tick = () => new Promise(r => setTimeout(r, 0));
  const frame = () => new Promise(r => requestAnimationFrame(() => r()));
  const waitFor = async (fn, ms = 8000) => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      if (fn()) return true;
      await tick();
    }
    return fn();
  };
  const { outsideRoad } = await import('/src/city/rainCover.ts');
  const { groceries, loadGroceries } = await import('/src/data/groceries.ts');
  const { groceryStatus } = await import('/src/activities/groceryHours.ts');
  await loadGroceries();
  H.lodging = await import('/src/activities/lodgingLogic.ts');
  H.mallLayout = await import('/src/interiors/mallLayout.ts');
  H.toLocal = (await import('/src/geo/proj.ts')).toLocal;
  // Bez renderování se ani nepředkompilují shadery pro každou návštěvu.
  if (g.interiors.crowd) g.interiors.crowd.warmup = async () => {};
  H.tick = tick;
  H.frame = frame;
  H.waitFor = waitFor;
  let notifications = [];
  g.hud.notify = (label, kind) => { notifications.push([String(label), kind ?? null]); };
  g.hud.dialog = (title, body, opts = []) => { dialog = { title, body, opts }; };
  g.hud.closeDialog = () => { dialog = null; };
  g.audio.muted = true;

  H.reset = () => {
    dialog = null;
    notifications = [];
    g.hud.closeDialog();
    g.input.uiOpen = false;
    g.offers.length = 0;
    g.economy.money = 100000;
    g.attractions.tickets.clear();
    // Mezi dvěma testy může proběhnout kontrola vstupenek ještě na místě předchozího výstupu.
    g.attractions.tickets.set('zoo', g.attractions.today);
    g.places.museumDesk.pass = null;
    if (g.lodging) g.lodging.stay = undefined;
    if (g.interiors.municipal) g.interiors.municipal.ticket = undefined;
  };
  H.setTime = kind => {
    if (kind === 'municipal') {
      g.time.setDate(2026, 12, 22);
      g.time.seconds = 10 * 3600;
    } else if (kind === 'venue') {
      // Muzeum MHD má otevřeno jen o víkendech; sobotní odpoledne je otevřené i Anežský klášter.
      g.time.setDate(2028, 6, 17);
      g.time.seconds = 16 * 3600;
    } else {
      g.time.setDate(2028, 6, 13);
      g.time.seconds = 16 * 3600;
    }
    g.time.paused = true;
    // Dveře uvnitř areálu Zoo vyžadují platnou vstupenku, jinak stráž vyvede hráče k pokladně.
    g.attractions.tickets.set('zoo', g.attractions.today);
  };
  const groundOk = (x, z) => {
    const c = g.collision, ground = c.groundAt(x, z);
    return !ground.water && !c.inside(x, z, ground.y + 0.5) && !c.resolve(x, z, 0.35, ground.y).hit;
  };
  H.findApproach = (x, z, maxDist) => {
    const c = g.collision;
    // Stejný práh jako thresholdAt a canReachPlaceDoor: terén u dveří, pod mostem terén pod hráčem.
    const doorThreshold = feetY => {
      const street = c.groundAt(x, z);
      return street.bridge && street.y > feetY + 1.35 ? c.groundAt(x, z, feetY).y : street.y;
    };
    const reachable = (px, pz, s = { x: px, z: pz }) => {
      if (Math.hypot(s.x - x, s.z - z) >= maxDist) return null;
      if (!groundOk(s.x, s.z)) return null;
      const y = c.groundAt(s.x, s.z).y;
      return Math.abs(y - doorThreshold(y)) <= 1.35 ? s : null;
    };
    // První volné místo může být mezi truhlíky nebo v obrysu auta; hráč přijde z ulice, přednost má tedy místo s cestou ven.
    let closed = null, tries = 0;
    const direct = c.freeSpot(x, z, 0.35, 0);
    if (direct) { const ok = reachable(x, z, direct); if (ok) { if (H.walkOut(ok.x, ok.z) >= WALK) return ok; closed = ok; tries++; } }
    // Husté vzorkování okolí dveří (úzký průchod nebo roh může volné místo mít až těsně pod hranicí dosahu).
    const step = 0.18;
    const candidates = [], seen = [];
    for (let dx = -maxDist; dx <= maxDist; dx += step) for (let dz = -maxDist; dz <= maxDist; dz += step) {
      const d = Math.hypot(dx, dz);
      if (d > 0 && d < maxDist) candidates.push([d, dx, dz]);
    }
    candidates.sort((a, b) => a[0] - b[0]);
    for (const [, dx, dz] of candidates) {
      const px = x + dx, pz = z + dz;
      const s = c.freeSpot(px, pz, 0.35, 0);
      if (!s) continue;
      const ok = reachable(px, pz, s);
      if (!ok || seen.some(q => Math.hypot(q.x - ok.x, q.z - ok.z) < 0.5)) continue;
      if (H.walkOut(ok.x, ok.z) >= WALK) return ok;
      closed ??= ok;
      seen.push(ok);
      if (++tries > 24) break;
    }
    return closed;
  };
  // Záměrně víc než WALK_OUT v placesDoor.ts, stejná mez by přehlédla dvůr, který přehlédne simulace.
  const WALK = 200;
  // Kam nejdál od dveří se dá dojít: šíření po mřížce přes volná místa, krok nejvýš 0,6 m vysoký (schod, obrubník).
  // Mezera mezi stoly předzahrádky bývá užší než hrubá mřížka, proto se neúspěch ověří jemnou.
  H.walkOut = (x, z, limit = WALK) => {
    const coarse = H.spread(x, z, limit, 0.5);
    return coarse >= limit ? coarse : Math.max(coarse, H.spread(x, z, limit, 0.15));
  };
  // Od nejvzdálenějších míst: volnou ulicí dojde na mez po pár stovkách kroků, dvůr prohledá celý.
  H.spread = (x, z, limit, step) => {
    const c = g.collision, seen = new Set(['0,0']), rings = [[[0, 0, c.groundAt(x, z).y]]];
    let far = 0;
    for (let ring = 0; ring >= 0;) {
      const cell = rings[ring]?.pop();
      if (!cell) { ring--; continue; }
      const [i, j, y] = cell;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj, key = `${a},${b}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const px = x + a * step, pz = z + b * step, ground = c.groundAt(px, pz, y + 0.6);
        if (ground.water || Math.abs(ground.y - y) > 0.6 || c.resolve(px, pz, 0.35, ground.y).hit) continue;
        const d = Math.hypot(a, b) * step, r = Math.floor(d);
        far = Math.max(far, d);
        if (far >= limit) return far;
        (rings[r] ??= []).push([a, b, ground.y]);
        ring = Math.max(ring, r);
      }
    }
    return far;
  };
  H.placesKind = d => {
    if (d.type === 'municipal-house') return 'municipal';
    if (d.type === 'fanta-hall') return 'fanta';
    if (d.landmark?.id === 'klementinum') return 'klementinum';
    if (d.lodging) return d.lodging.kind === 'camp_site' ? 'camp' : 'lodging';
    if (d.venue) return 'venue';
    if (d.type === 'museum') return d.landmark?.id === 'nm' || d.gallery ? 'museumDesk' : 'museumInfo';
    return 'ordinary';
  };
  H.makePlacesQueue = tileKey => {
    window.__queue = g.places.doors.filter(d => d.tile === tileKey).map(d => {
      const kind = H.placesKind(d);
      const meta = {
        key: `places:${d.tile}:${d.seed}:${d.type}${d.landmark ? `:${d.landmark.id}` : ''}${d.venue ? ':venue' : ''}`,
        source: 'places', kind, type: d.type, name: d.name ?? '', quarter: null, tile: d.tile, seed: d.seed,
      };
      if (kind === 'camp') return { door: d, source: 'places', kind, meta, skip: 'camp_site bez interiéru (stanoviště)' };
      if (kind === 'museumInfo') return { door: d, source: 'places', kind, meta, skip: 'obecná muzejní značka bez vlastního interiéru' };
      return { door: d, source: 'places', kind, meta };
    });
    return window.__queue.length;
  };
  H.runDoor = async entry => {
    const meta = { ...entry.meta };
    let error = null, inside = null, start = null;
    const dialogTrail = [];
    try {
      H.reset();
      H.setTime(entry.kind);
      const shop = entry.door?.type === 'shop' && groceries()?.get(entry.door.poi);
      if (shop) {
        const { status } = groceryStatus(shop, g.time.today, g.time.seconds);
        if (!status.open && status.nextOpen !== null) {
          const day = new Date(status.nextOpen * 1000);
          g.time.setDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate());
          g.time.seconds = status.nextOpen % 86400;
          g.attractions.tickets.set('zoo', g.attractions.today);
        }
      }
      const door = entry.door;
      const dx = door ? door.x : entry.doorX;
      const dz = door ? door.z : entry.doorZ;
      if (!Number.isFinite(dx) || !Number.isFinite(dz)) return { ...meta, status: 'fail', reason: 'neplatné souřadnice dveří' };
      const maxApproach = entry.source === 'attractions' ? 2.39 : entry.kind === 'mall' ? 3.59 : 2.19;
      const approach = H.findApproach(dx, dz, maxApproach);
      if (!approach) return { ...meta, status: 'fail', reason: `bez volného přístupu do ${maxApproach} m`, doorX: dx, doorZ: dz };
      g.player.spawn(approach.x, approach.z, Math.atan2(dx - approach.x, dz - approach.z));
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      await H.frame();
      const from = { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z, heading: g.player.heading };
      start = { approach: { x: approach.x, z: approach.z }, from, door: { x: dx, z: dz } };
      if (entry.kind === 'lodging' && door?.lodging) {
        const p = door.lodging, t = g.time.today, day = H.lodging.calendarDay(t.y, t.m, t.d);
        g.lodging.stay = {
          id: p.id, kind: p.kind, entrance: { x: door.x, z: door.z }, day, nights: 1, paid: true,
          ...(p.kind === 'hotel' ? { hotelStars: p.stars ?? H.lodging.stars(p.id) } : {}),
        };
      }
      const pre = {
        canTravel: g.canTravel, fading: g.fading, outdoors: g.outdoors, mode: g.player.mode,
        timePaused: g.time.paused, live: g.time.live, date: g.time.today, seconds: g.time.seconds,
        position: { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z },
      };
      if (entry.source === 'places') {
        // Při izolaci nabídky necháme frontě kontrol celý grid. Během čekání na snímek
        // mohou přibýt další dveře, jejichž přesun vyžaduje původní buňku.
        const near = g.places.nearDoors;
        const process = g.places.processChecks;
        g.places.nearDoors = () => [door];
        g.places.processChecks = () => {};
        try {
          g.offers.length = 0;
          g.places.update(0);
        } finally {
          g.places.nearDoors = near;
          g.places.processChecks = process;
        }
        const targetDist = Math.hypot(g.player.pos.x - dx, g.player.pos.z - dz);
        const offer = g.offers.filter(o => o.key === 'KeyE' && Math.abs(o.dist - targetDist) < 0.03).sort((a, b) => a.dist - b.dist)[0];
        if (!offer) return { ...meta, status: 'fail', reason: 'žádná interakce KeyE u dveří', start, pre, offers: g.offers.map(o => [o.key, o.dist, o.label]) };
        const res = offer.action();
        if (res && typeof res.then === 'function') await res;
      } else if (entry.source === 'attractions') {
        if (!door?.resolved) return { ...meta, status: 'fail', reason: 'dveře atrakce nejsou usazené', start };
        g.attractions.openDoor(door);
      } else if (entry.source === 'mall') {
        g.offers.length = 0;
        g.mall.update(0);
        const offer = g.offers.find(o => o.key === 'KeyE');
        if (!offer) return { ...meta, status: 'fail', reason: 'žádná interakce KeyE u vchodu', start };
        const res = offer.action();
        if (res && typeof res.then === 'function') await res;
      }
      const deadline = performance.now() + 15000;
      while (!g.interiors.current && performance.now() < deadline) {
        if (dialog) {
          const opts = dialog.opts ?? [];
          dialogTrail.push({ title: dialog.title, options: opts.map(o => String(o.label)) });
          if (!opts.length) { error = `dialog bez vstupní volby: ${dialog.title}`; break; }
          let opt = opts[0];
          if (entry.kind === 'lodging' && door?.lodging?.kind === 'apartment') {
            const pin = String(H.lodging.apartmentCodes(g.lodging.stay)[0]);
            opt = opts.find(o => String(o.label) === pin) ?? opts[0];
          } else if (entry.kind === 'municipal') {
            opt = opts.find(o => /Koupit vstupenku|Buy a ticket/i.test(String(o.label))) ?? opts[0];
          }
          dialog = null;
          const res = opt.action();
          if (res && typeof res.then === 'function') await res;
          await H.tick();
          continue;
        }
        if (entry.kind === 'municipal') {
          const ticket = g.interiors.municipal.serialize?.();
          if (ticket && !ticket.admitted) {
            g.time.seconds = ticket.minute * 60;
            g.input.uiOpen = false;
            g.interiors.municipal.update(false);
            await H.tick();
            continue;
          }
        }
        await H.tick();
      }
      if (!g.interiors.current) return { ...meta, status: 'fail', reason: error ?? 'interiér se neotevřel', start, pre, dialogTrail,
        notifications, post: { canTravel: g.canTravel, fading: g.fading, offers: g.offers.map(o => [o.key, o.dist, o.label]) } };
      await H.waitFor(() => !g.fading, 5000);
      if (!g.interiors.current) return { ...meta, status: 'fail', reason: 'přechod do interiéru se nedokončil', start, dialogTrail };
      inside = {
        type: g.interiors.current.type, name: g.interiors.current.name,
        canTravel: g.canTravel, outdoors: g.outdoors,
        cityPos: { x: g.cityPos.x, z: g.cityPos.z },
      };
      const exitResult = g.interiors.exit();
      if (exitResult && typeof exitResult.then === 'function') await exitResult;
      await H.waitFor(() => !g.fading && !g.interiors.scene && g.outdoors && g.player.mode === 'foot', 8000);
      const exited = !g.fading && !g.interiors.scene && g.outdoors && g.player.mode === 'foot';
      const pos = g.player.pos;
      const ground = g.collision.groundAt(pos.x, pos.z, pos.y);
      const distance = Math.hypot(pos.x - dx, pos.z - dz);
      const inBuilding = g.collision.inside(pos.x, pos.z, ground.y + 0.4);
      const hit = g.collision.resolve(pos.x, pos.z, 0.35, ground.y).hit;
      const free = g.collision.freeSpot(pos.x, pos.z, 0.35, 0) !== null;
      // Stejné druhy vozovek a šířky jako při usazování dveří v Places, včetně sousední dlaždice.
      const tiles = [...g.world.tiles.values()].filter(({ rect: r }) =>
        pos.x > r.minX - 20 && pos.x < r.maxX + 20 && pos.z > r.minZ - 20 && pos.z < r.maxZ + 20);
      const road = g.places.roadsNear(tiles, pos, 0).find(r => !outsideRoad(pos, r.p, r.w / 2));
      const walk = H.walkOut(pos.x, pos.z);
      const checks = {
        entered: true,
        exited,
        canTravel: g.canTravel === true,
        cityPos: Math.hypot(g.cityPos.x - pos.x, g.cityPos.z - pos.z) < 0.05,
        distance3m: distance <= 3.0001,
        notWater: !ground.water,
        outsideRoad: !road,
        notInside: !inBuilding && !hit,
        free,
        walkOut: walk >= WALK,
        terrain: Math.abs(pos.y - (ground.y + 0.05)) <= 0.12 && g.player.onGround && !g.player.swimming,
        insideCityPos: Math.hypot(inside.cityPos.x - from.x, inside.cityPos.z - from.z) <= 3.0001,
        insideCannotTravel: inside.canTravel === false,
      };
      const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
      return {
        ...meta, status: failed.length ? 'fail' : 'pass', start, inside,
        exit: { x: pos.x, y: pos.y, z: pos.z }, distance, walk, offset: Math.hypot(pos.x - from.x, pos.z - from.z),
        road: road && { id: road.id, type: road.t, width: road.w },
        checks, failed, reason: failed.join(','), dialogTrail,
      };
    } catch (err) {
      return { ...meta, status: 'fail', reason: `výjimka: ${err?.message ?? String(err)}`, start, inside, dialogTrail };
    } finally {
      H.reset();
      if (g.mall) { try { g.mall.update(0); } catch {} }
      await H.waitFor(() => !g.fading, 3000);
      if (g.interiors.scene) { try { await g.interiors.exit(); } catch {} }
      await H.waitFor(() => !g.fading, 3000);
      await H.tick();
    }
  };
  H.runQueue = async (from, to) => {
    const out = [];
    for (let i = from; i < to; i++) {
      const entry = window.__queue[i];
      if (entry.skip) out.push({ ...entry.meta, status: 'excluded', reason: entry.skip });
      else out.push(await H.runDoor(entry));
    }
    return out;
  };
  H.runAttraction = venue => {
    const d = g.attractions.doors.find(x => x.venue === venue);
    if (!d) return { key: `attractions:${venue}`, source: 'attractions', kind: 'attraction', type: venue, name: venue, status: 'fail', reason: 'dveře chybí' };
    return H.runDoor({
      source: 'attractions', door: d, kind: 'attraction',
      meta: { key: `attractions:${d.venue}${d.interior ? `:${d.interior}` : ''}`, source: 'attractions', kind: 'attraction', type: d.interior ?? d.venue, name: d.venue },
    });
  };
  H.runMall = () => {
    const [doorX, doorZ] = H.toLocal(...H.mallLayout.MALL_ENTRANCE);
    return H.runDoor({
      source: 'mall', kind: 'mall', doorX, doorZ,
      meta: { key: 'mall:shopping-centre', source: 'mall', kind: 'mall', type: 'mall', name: 'OC Nový Smíchov' },
    });
  };
}
