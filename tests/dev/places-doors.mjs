// Hromadná kontrola dostupnosti Places v dlaždicích Prahy 1.
//
// Revize R06: 47 dveří na 42 budovách bez bezpečné pozice do 2,18 m (POI uvnitř obrysu). Na main zapsat
// základ, na větvi porovnat (posun dosud funkčních dveří, nové nedosažitelné, vypadlé POI):
//   PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//     node tests/dev/places-doors.mjs test-results/places-doors/main
//   PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//     node tests/dev/places-doors.mjs test-results/places-doors/vetev \
//       --baseline=test-results/places-doors/main/doors.json
//
// PLACES_DOORS_ENTRIES=0 vypne delší vzorek vstupu/návratu (výchozí je 20).
import { startGame } from '../lib/start-game.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchBrowser, checkRenderer, describe, gameUrl, T } from '../lib/browser.mjs';
import { fixClock, clearWeather, estimatedOpenings } from '../lib/fixed-scene.mjs';

const args = process.argv.slice(2);
const positional = args.find(a => !a.startsWith('--'));
const outDir = path.resolve(expandHome(positional ?? process.env.PLACES_DOORS_OUT ?? 'test-results/places-doors'));
const baselinePath = valueOf('--baseline=');
const baseline = baselinePath ? JSON.parse(fs.readFileSync(path.resolve(expandHome(baselinePath)), 'utf8')) : null;
const entryLimit = Number(process.env.PLACES_DOORS_ENTRIES ?? 20);
const bounds = { minX: -5, maxX: 2, minZ: -2, maxZ: 2 };
const R06_FINDING_POIS = new Set([
  305803070, 306360429, 340039060, 340039063, 2560046107, 2560980014, 3470963804, 3530747572,
  3535207214, 3726743657, 4209668074, 4460745479, 9605936732, 9620577541, 10308561358, 11690755469,
  296629818, 678025754, 1135014010, 2288230818, 3138559580, 3470944143, 4197680667, 4460745480,
  4464427158, 5669211224, 9714380794, 9726184636, 10553924720, 12748164207, 13947785073,
  3780928023, 4192553545, 4192553548, 4197633728, 4197633738, 9714385578, 12102802630, 12997894211,
  13251932275, 331960292, 3726736984, 3726736985, 5174858621, 5264485761, 1255951468, 6440700394,
]);

fs.mkdirSync(outDir, { recursive: true });

function expandHome(value) {
  return value === '~' ? os.homedir() : value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value;
}
function valueOf(prefix) {
  const arg = args.find(a => a.startsWith(prefix));
  return arg?.slice(prefix.length);
}
function percentile(values, q) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))];
}

const errors = [];
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, locale: 'cs-CZ' });
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => {
  if (message.type() === 'error' && !/\.bin.*404|ipr-3d.*404/i.test(message.text())) errors.push(message.text());
});

try {
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await fixClock(page, [2026, 6, 16]);
  await estimatedOpenings(page);
  await page.goto(url.href);
  console.log('prohlížeč:', describe(browser));
  console.log('vykreslovač:', await checkRenderer(page));
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 60_000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 16);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.hud.notify = () => {};
    // Změř jen samotný synchronní listener Places, nikoli worker, vykreslování či přidání jiné vrstvy.
    const places = g.places;
    const addTile = places.addTile;
    window.__placesDoorAddTileMs = [];
    places.addTile = function (tile) {
      const started = performance.now();
      const before = this.doors.length;
      const result = addTile.call(this, tile);
      window.__placesDoorAddTileMs.push({ tile: tile.key, ms: performance.now() - started, doors: this.doors.length - before });
      return result;
    };
    // Ověřování přístupu po snímcích (větev s opravou): doba jednoho snímku fronty.
    places.checkRadius = Infinity; // celé dlaždice, nejen okolí hráče
    const processChecks = places.processChecks;
    window.__placesDoorCheckMs = [];
    if (processChecks) places.processChecks = function () {
      const pending = this.pendingDoorChecks;
      const started = performance.now();
      const result = processChecks.call(this);
      if (pending) window.__placesDoorCheckMs.push(performance.now() - started);
      return result;
    };
  });

  const tiles = await page.evaluate(({ bounds }) => window.game.world.manifest.list
    .filter(([x, z]) => x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ)
    .map(([x, z]) => ({ x, z, key: `${x},${z}`, center: [x * 500 + 250, z * 500 + 250] }))
    .sort((a, b) => a.z - b.z || a.x - b.x), { bounds });
  const result = [];
  const tileSummaries = [];
  const entryTests = [];
  const entryCandidates = [];
  const baselineApproachByKey = new Map();
  let entryAttempts = 0;
  let screenshotSaved = false;
  let scanError = null;

  for (const tile of tiles) {
    await page.evaluate(({ center }) => {
      const g = window.game;
      g.player.spawn(center[0], center[1], 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, tile);
    try {
      await page.waitForFunction(({ key, center }) => {
        const g = window.game;
        return g.world.tiles.has(key) && g.world.isAreaLoaded(center[0], center[1], 600) && g.world.pendingApply === 0 &&
          g.world.lodDone && g.buildings.tiles.has(key) && !g.terrain.uploading && !g.places.pendingDoorChecks;
      }, tile, { timeout: 120_000 * T, polling: 100 });
    } catch (error) {
      scanError ??= `${tile.key}: načtení dlaždice: ${error.message}`;
      tileSummaries.push({ tile: tile.key, doors: 0, error: 'timeout loading target tile' });
      console.error('timeout:', tile.key);
      continue;
    }

    const tileResult = await page.evaluate(({ key, findingIds, baselineRows }) => {
      const g = window.game;
      const hash = n => {
        let x = n | 0;
        x = Math.imul((x >>> 16) ^ x, 0x45d9f3b);
        x = Math.imul((x >>> 16) ^ x, 0x45d9f3b);
        return (((x >>> 16) ^ x) >>> 0) / 4294967296;
      };
      const doorKey = d => [d.tile, d.seed, d.type, d.landmark?.id ?? '', d.name ?? ''].join('|');
      const tile = g.world.tiles.get(key);
      const poiIdBySeed = new Map(tile.data.pois.map(p => [1 + Math.floor(hash(p.id) * 1e6), p.id]));
      const doors = g.places.doors.filter(d => d.tile === key);
      const oldByKey = new Map(baselineRows.map(d => [d.key, d]));
      // u dveří s nabídkou je značka schovaná, vchod ale zůstává v jejím výběru
      const markerVisible = d => g.places.doorMarkers.wanted.some(m => Math.hypot(m.x - d.x, m.z - d.z) < .05);
      const findApproach = d => {
        const nearest = g.collision.freeSpot(d.x, d.z, .45, 2.18);
        if (nearest && Math.hypot(nearest.x - d.x, nearest.z - d.z) < 2.2) return { point: nearest, ring: 'freeSpot', angle: null };
        for (const radius of [.5, 1, 1.5, 2.05]) for (let i = 0; i < 16; i++) {
          const angle = i * Math.PI / 8;
          const safe = g.collision.freeSpot(d.x + Math.cos(angle) * radius, d.z + Math.sin(angle) * radius, .45, 0);
          if (safe) return { point: safe, ring: radius, angle: i };
        }
        return null;
      };
      const out = [];
      for (const d of doors) {
        const poiId = d.poiId ?? poiIdBySeed.get(d.seed) ?? null;
        const safeResult = findApproach(d), safe = safeResult?.point ?? null;
        const approachDistance = safe ? Math.hypot(safe.x - d.x, safe.z - d.z) : null;
        let marker = false, offer = false, visiblePrompt = false;
        if (safe && approachDistance < 2.2) {
          g.player.spawn(safe.x, safe.z, Math.atan2(d.x - safe.x, d.z - safe.z));
          g.rig.target.copy(g.player.pos);
          g.hud.closeDialog();
          g.input.uiOpen = false;
          g.offers.length = 0;
          g.places.update(0);
          g.resolveInteractions();
          marker = markerVisible(d);
          offer = g.offers.some(o => o.key === 'KeyE' && o.dist < 2.2);
          visiblePrompt = document.getElementById('hud-prompt')?.classList.contains('show') ?? false;
        }
        const record = {
          key: doorKey(d), tile: d.tile, poiId, seed: d.seed, type: d.type,
          poiX: d.poiX ?? null, poiZ: d.poiZ ?? null,
          buildingId: d.buildingId ?? null, landmarkId: d.landmark?.id ?? null,
          name: d.name ?? null, x: d.x, z: d.z, approachDistance,
          accessible: safe !== null && approachDistance < 2.2,
          marker, offer, visiblePrompt,
          venue: !!d.venue, lodging: d.lodging?.kind ?? null,
          source: d.landmark ? 'landmark' : d.venue ? 'venue' : d.lodging ? 'lodging' : 'poi',
          r06Finding: poiId !== null && findingIds.includes(poiId),
          safeX: safe?.x ?? null, safeZ: safe?.z ?? null,
        };
        const old = oldByKey.get(record.key);
        const oldSafe = old ? findApproach(old) : null;
        const oldPoint = oldSafe?.point;
        record.wasAccessible = !!oldPoint && Math.hypot(oldPoint.x - old.x, oldPoint.z - old.z) < 2.2;
        record.wasApproachDistance = oldPoint ? Math.hypot(oldPoint.x - old.x, oldPoint.z - old.z) : null;
        record.wasApproachRing = oldSafe?.ring ?? null;
        record.wasApproachAngle = oldSafe?.angle ?? null;
        const oldGround = old && g.collision.groundAt(old.x, old.z);
        record.wasInside = !!old && g.collision.inside(old.x, old.z, oldGround.y + .5);
        out.push(record);
      }
      const afterKeys = new Set(out.map(d => d.key));
      const missingOldAccess = baselineRows.filter(d => !afterKeys.has(d.key)).map(old => {
        const safe = findApproach(old);
        return { key: old.key, accessible: !!safe?.point && Math.hypot(safe.point.x - old.x, safe.point.z - old.z) < 2.2 };
      });
      // Neregistrované POI bez dosažitelných dveří (jen větev s opravou, na main chybí).
      const unreachable = g.places.unreachable?.get(key) ?? null;
      return { rows: out, diagnostic: unreachable && { dropped: unreachable }, missingOldAccess };
    }, {
      key: tile.key, center: tile.center, findingIds: [...R06_FINDING_POIS],
      baselineRows: (baseline?.doors ?? []).filter(d => d.tile === tile.key),
    });
    const rows = tileResult.rows;
    for (const old of tileResult.missingOldAccess) baselineApproachByKey.set(old.key, old.accessible);
    result.push(...rows);
    const safeRows = rows.filter(r => r.accessible);
    tileSummaries.push({
      tile: tile.key, doors: rows.length, accessible: safeRows.length,
      marker: rows.filter(r => r.accessible && r.marker).length,
      offers: rows.filter(r => r.accessible && r.offer && r.visiblePrompt).length,
      diagnostics: tileResult.diagnostic,
    });
    console.log(`${tile.key}: dveře ${rows.length}, volné ${safeRows.length}, značka ${rows.filter(r => r.marker).length}, nabídka ${rows.filter(r => r.offer && r.visiblePrompt).length}`);

    if (!screenshotSaved) {
      const shot = rows.find(r => r.accessible && (!baseline || r.r06Finding));
      if (shot) {
        const ready = await page.waitForFunction(() => document.getElementById('hud-prompt')?.classList.contains('show'), null, { timeout: 5_000 * T }).then(() => true, () => false);
        if (ready) {
          await page.screenshot({ path: path.join(outDir, 'door-marker-prompt.png') });
          screenshotSaved = true;
        }
      }
    }

    entryCandidates.push(...rows.filter(candidate => candidate.accessible && !candidate.venue && !candidate.lodging &&
      ['shop', 'pub', 'cafe', 'restaurant', 'fast_food'].includes(candidate.type)));
  }

  const scanTimingCount = await page.evaluate(() => window.__placesDoorAddTileMs?.length ?? 0);
  for (const candidate of entryCandidates) {
    if (entryTests.filter(e => e.entered && e.returned).length >= entryLimit) break;
    if (entryAttempts >= entryLimit * 3) break;
    entryAttempts++;
    const [tx, tz] = candidate.tile.split(',').map(Number);
    const center = [tx * 500 + 250, tz * 500 + 250];
    await page.evaluate(center => {
      const g = window.game;
      g.player.spawn(center[0], center[1], 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, center);
    try {
      await page.waitForFunction(({ key, center }) => {
        const g = window.game;
        return g.world.tiles.has(key) && g.world.isAreaLoaded(center[0], center[1], 600) && g.world.pendingApply === 0 &&
          g.buildings.tiles.has(key) && !g.places.pendingDoorChecks;
      }, { key: candidate.tile, center }, { timeout: 90_000 * T, polling: 100 });
      const current = await page.evaluate(candidate => {
        const g = window.game;
        const d = g.places.doors.find(row => row.tile === candidate.tile && row.seed === candidate.seed && row.type === candidate.type);
        if (!d) return null;
        let safe = g.collision.freeSpot(d.x, d.z, .45, 2.18);
        if (!safe || Math.hypot(safe.x - d.x, safe.z - d.z) >= 2.2) {
          safe = null;
          for (const radius of [.5, 1, 1.5, 2.05]) {
            for (let i = 0; i < 16 && !safe; i++) {
              const angle = i * Math.PI / 8;
              safe = g.collision.freeSpot(d.x + Math.cos(angle) * radius, d.z + Math.sin(angle) * radius, .45, 0);
            }
            if (safe) break;
          }
        }
        return safe ? { ...candidate, type: d.type, buildingId: d.buildingId, x: d.x, z: d.z, safeX: safe.x, safeZ: safe.z } : null;
      }, candidate);
      if (!current) {
        entryTests.push({ key: candidate.key, poiId: candidate.poiId, entered: false, returned: false, error: 'po opětovném načtení dlaždice není volný přístup' });
        continue;
      }
      const test = await enterAndReturn(page, current, T);
      entryTests.push(test);
      console.log(`  vstup ${candidate.poiId ?? candidate.seed}: ${test.entered ? 'ano' : 'ne'}, návrat ${test.returned ? 'ano' : 'ne'}${test.error ? ` (${test.error})` : ''}`);
    } catch (error) {
      entryTests.push({ key: candidate.key, poiId: candidate.poiId, entered: false, returned: false, error: error.message });
    }
  }

  const timings = await page.evaluate(() => window.__placesDoorAddTileMs ?? []);
  const checkMs = await page.evaluate(() => window.__placesDoorCheckMs ?? []);
  const timingRows = timings.slice(0, scanTimingCount).filter(t => tiles.some(tile => tile.key === t.tile));
  const beforeByKey = new Map((baseline?.doors ?? []).map(d => [d.key, d]));
  const afterByKey = new Map(result.map(d => [d.key, d]));
  const moved = [];
  const dropped = [];
  if (baseline) {
    for (const before of baseline.doors) {
      const after = afterByKey.get(before.key);
      if (!after) {
        dropped.push({ key: before.key, poiId: before.poiId, tile: before.tile, x: before.x, z: before.z,
          wasAccessible: baselineApproachByKey.get(before.key) ?? before.accessible, r06Finding: before.r06Finding });
        continue;
      }
      const delta = Math.hypot(after.x - before.x, after.z - before.z);
      if (delta > .001) moved.push({ key: before.key, poiId: before.poiId, tile: before.tile, distance: delta, before: [before.x, before.z], after: [after.x, after.z], wasAccessible: after.wasAccessible ?? before.accessible, r06Finding: before.r06Finding });
    }
  }
  const findingRows = result.filter(d => d.r06Finding);
  const summary = {
    range: bounds,
    tilesInManifest: tiles.length,
    doors: result.length,
    accessible: result.filter(d => d.accessible).length,
    inaccessibleRegistered: result.filter(d => !d.accessible).length,
    accessibleShare: result.length ? result.filter(d => d.accessible).length / result.length : 0,
    markerVisible: result.filter(d => d.accessible && d.marker).length,
    interactionOfferVisible: result.filter(d => d.accessible && d.offer && d.visiblePrompt).length,
    r06FindingsBefore: baseline ? baseline.summary.r06Findings : 47,
    r06Findings: 47,
    r06FindingsFound: findingRows.length,
    r06FindingsFixed: findingRows.filter(d => d.accessible).length,
    r06FindingsStillInaccessible: findingRows.filter(d => !d.accessible).length,
    r06FindingsDropped: dropped.filter(d => d.r06Finding).length,
    diagnosticsDropped: tileSummaries.reduce((n, t) => n + (t.diagnostics?.dropped?.length ?? 0), 0),
    newUnreachable: baseline ? dropped.filter(d => d.wasAccessible).length + result.filter(d => d.wasAccessible && !d.accessible).length : null,
    doorsMoved: moved.length,
    movedPreviouslyAccessible: moved.filter(d => d.wasAccessible).length,
    meanDoorMoveM: moved.length ? moved.reduce((n, d) => n + d.distance, 0) / moved.length : 0,
    medianDoorMoveM: moved.length ? percentile(moved.map(d => d.distance), .5) : 0,
    maxDoorMoveM: moved.length ? Math.max(...moved.map(d => d.distance)) : 0,
    meanAddTileMs: timingRows.length ? timingRows.reduce((n, t) => n + t.ms, 0) / timingRows.length : null,
    p95AddTileMs: timingRows.length ? percentile(timingRows.map(t => t.ms), .95) : null,
    doorCheckFrames: checkMs.length,
    p95DoorCheckMs: checkMs.length ? percentile(checkMs, .95) : null,
    maxDoorCheckMs: checkMs.length ? Math.max(...checkMs) : null,
    addTileMeasurements: timingRows.length,
    interiorSamplesRequested: entryLimit,
    interiorEntries: entryTests.filter(e => e.entered).length,
    interiorReturns: entryTests.filter(e => e.returned).length,
    errors,
    scanError,
  };
  if (baseline) {
    summary.poiCountBefore = baseline.summary.doors;
    summary.poiCountAfter = result.length;
    summary.poiRemoved = dropped.length;
    summary.poiAdded = [...afterByKey.keys()].filter(key => !beforeByKey.has(key)).length;
    summary.functionalDoorMoves = moved.filter(d => d.wasAccessible).length;
  }

  if (entryLimit && (summary.interiorEntries < entryLimit || summary.interiorReturns < entryLimit)) scanError ??= `vstupy/návraty ${summary.interiorEntries}/${summary.interiorReturns}, požadováno ${entryLimit}`;
  if (errors.length) scanError ??= `${errors.length} chyba/chyby prohlížeče`;
  if (summary.inaccessibleRegistered) scanError ??= `${summary.inaccessibleRegistered} registrovaných dveří bez dosažitelné pozice`;
  if (baseline && summary.functionalDoorMoves) scanError ??= `${summary.functionalDoorMoves} dříve dosažitelných dveří se posunulo`;
  if (baseline && summary.newUnreachable) scanError ??= `${summary.newUnreachable} dříve dosažitelných dveří přestalo být dosažitelných`;
  summary.scanError = scanError;
  const output = { browser: describe(browser), renderer: await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  }), summary, tiles: tileSummaries, doors: result, moved, dropped, entryTests, addTileTimings: timingRows, baseline: baseline ? { path: baselinePath, summary: baseline.summary } : null };
  fs.writeFileSync(path.join(outDir, 'doors.json'), `${JSON.stringify(output, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, 'doors.tsv'), toTsv(result));
  fs.writeFileSync(path.join(outDir, 'addTile-timing.tsv'), [
    'tile\taddTile_ms\tnew_doors\tunreachable',
    ...timingRows.map(t => `${t.tile}\t${t.ms.toFixed(3)}\t${t.doors}\t${tileSummaries.find(row => row.tile === t.tile)?.diagnostics?.dropped.length ?? 0}`),
    `MEAN\t${summary.meanAddTileMs?.toFixed(3) ?? ''}`,
    `P95\t${summary.p95AddTileMs?.toFixed(3) ?? ''}`,
  ].join('\n') + '\n');
  console.log('Souhrn:', JSON.stringify(summary));
  if (scanError) {
    console.error('NEÚSPĚCH:', scanError);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}

function toTsv(rows) {
  const cols = ['tile', 'poiId', 'seed', 'type', 'buildingId', 'x', 'z', 'approachDistance', 'accessible', 'marker', 'offer', 'visiblePrompt', 'r06Finding'];
  return [cols.join('\t'), ...rows.map(row => cols.map(k => row[k] ?? '').join('\t'))].join('\n') + '\n';
}

async function enterAndReturn(page, candidate, timeoutFactor) {
  const result = { key: candidate.key, poiId: candidate.poiId, type: candidate.type, entered: false, returned: false, error: null };
  try {
    const offer = await page.evaluate(({ candidate }) => {
      const g = window.game;
      const d = g.places.doors.find(row => row.tile === candidate.tile && row.seed === candidate.seed && row.type === candidate.type && row.buildingId === candidate.buildingId);
      if (!d || !candidate.safeX && candidate.safeX !== 0 || candidate.safeZ === null) return { reason: 'door/approach missing' };
      g.player.spawn(candidate.safeX, candidate.safeZ, Math.atan2(d.x - candidate.safeX, d.z - candidate.safeZ));
      g.rig.target.copy(g.player.pos);
      g.offers.length = 0;
      g.places.update(0);
      g.resolveInteractions();
      const targetDist = Math.hypot(g.player.pos.x - d.x, g.player.pos.z - d.z);
      const interactions = g.offers.filter(o => o.key === 'KeyE' && o.dist < 2.2 && Math.abs(o.dist - targetDist) < .01);
      if (!interactions.length) return { reason: 'target KeyE offer missing' };
      for (const interaction of interactions) {
        if (/zavřeno|closed/i.test(interaction.label)) continue;
        interaction.action();
        if (g.fading || g.interiors.scene) return { reason: null, offer: interaction.label };
      }
      return { reason: 'target offer closed or rejected' };
    }, { candidate });
    if (offer.reason) { result.error = offer.reason; return result; }
    result.offer = offer.offer;
    await page.waitForFunction(() => !!window.game?.interiors.scene, null, { timeout: 4_000 * timeoutFactor, polling: 100 });
    result.entered = true;
    await page.evaluate(async () => { await window.game.interiors.exit(); });
    await page.waitForFunction(() => !window.game?.interiors.scene && window.game.player.mode === 'foot', null, { timeout: 4_000 * timeoutFactor, polling: 100 });
    result.returned = true;
    await page.evaluate(() => { const g = window.game; g.hud.closeDialog(); g.input.uiOpen = false; });
  } catch (error) {
    result.error = `${result.offer ? `${result.offer}: ` : ''}${error.message}`;
  }
  return result;
}

// Funkce předaná do page.evaluate musí být soběstačná.
