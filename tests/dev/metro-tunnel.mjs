// Jízda metrem: sdílený tunel, interiér vozu, cestující, návaznost úseků a osvětlení stanice.
// Použití: GAME_URL=http://localhost:5190/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/metro-tunnel.mjs [adresář snímků]
import { checkQuality, startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { gameUrl, launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
const url = gameUrl();
url.searchParams.set('quality', 'medium');

function centerLuminance(png) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(png.subarray(0, 8).equals(signature), 'snímek není PNG');
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const chunks = [];
  for (let offset = 8; offset < png.length;) {
    const size = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + size);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (type === 'IDAT') chunks.push(data);
    offset += size + 12;
  }
  assert.equal(bitDepth, 8, 'testní dekodér očekává osmibitový snímek');
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  assert.ok(bpp, `nepodporovaný barevný typ PNG: ${colorType}`);
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], source = y * (stride + 1) + 1, row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pixels[row + x - bpp] : 0;
      const b = y ? pixels[row + x - stride] : 0;
      const c = y && x >= bpp ? pixels[row + x - stride - bpp] : 0;
      let value = raw[source + x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += Math.floor((a + b) / 2);
      else if (filter === 4) value += paeth(a, b, c);
      else assert.equal(filter, 0, `neznámý filtr PNG: ${filter}`);
      pixels[row + x] = value & 255;
    }
  }
  let sum = 0, count = 0;
  for (let y = Math.floor(height * 0.25); y < Math.ceil(height * 0.75); y++) {
    for (let x = Math.floor(width * 0.25); x < Math.ceil(width * 0.75); x++) {
      const i = (y * width + x) * bpp;
      sum += (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
      count++;
    }
  }
  return sum / count;
}

async function capture(name) {
  await page.waitForTimeout(25);
  const png = await page.screenshot({ path: `${out}/${name}.png` });
  return centerLuminance(png);
}

async function sceneState() {
  return page.evaluate(() => {
    const game = window.game;
    const scene = game.metro.scene;
    const carriage = scene.getObjectByName('metro-carriage');
    const frame = scene.getObjectByName('metro-carriage-window-frame');
    scene.updateMatrixWorld(true);
    const frameWorld = frame.matrixWorld.elements.slice(12, 15);
    const stats = game.renderer.info.render;
    return {
      names: scene.children.map((o) => o.name),
      carriageParts: ['metro-carriage-floor', 'metro-carriage-seats', 'metro-carriage-handrails',
        'metro-carriage-window-frame', 'metro-carriage-window-glass', 'metro-carriage-line-stripe']
        .filter((name) => carriage.getObjectByName(name)),
      duration: game.metro.ride.dur,
      elapsed: game.metro.ride.t,
      distance: game.metro.ride.distance,
      camera: game.metro.camera.position.toArray(),
      carriage: carriage.position.toArray(),
      frame: frameWorld,
      passengers: game.metro.passengerPeople.count,
      line: scene.userData.metroSections.line,
      sections: scene.userData.metroSections,
      calls: stats.calls,
      triangles: stats.triangles,
    };
  });
}

async function checkBudget(state) {
  assert.ok(state.calls <= 60, `scéna metra překročila 60 draw callů: ${state.calls}`);
  assert.ok(state.triangles <= 120_000, `scéna metra překročila 120 000 trojúhelníků: ${state.triangles}`);
}

try {
  await fixClock(page, [2026, 6, 15, 10]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page);
  await checkQuality(page);
  await page.waitForFunction(() => window.game?.transit?.metroStations?.length > 5, null, { timeout: 60_000 });
  await page.evaluate(() => {
    const game = window.game;
    game.time.setDate(2026, 6, 15);
    game.time.seconds = 12 * 3600;
    game.time.paused = true;
    game.economy.buyTicket('24h');
    game.metro.openMenu(game.transit.metroStations.find((station) => station.name === 'Můstek'));
  });
  await page.locator('#dialog .opts button:not(.secondary)').first().click();
  await page.waitForFunction(() => !!window.game.metro.scene, null, { timeout: 30_000 });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const scene = window.game.metro.scene;
    window.__metroTunnelGeometryDisposed = false;
    window.__metroPeopleGeometryDisposed = false;
    scene.getObjectByName('metro-tunnel-lining').geometry.addEventListener('dispose', () => { window.__metroTunnelGeometryDisposed = true; });
    window.game.metro.passengerPeople.mesh.geometry.addEventListener('dispose', () => { window.__metroPeopleGeometryDisposed = true; });
  });

  const start = await sceneState();
  for (const name of [
    'metro-tunnel-lining', 'metro-cut-cover-sections', 'metro-station-platform',
    'metro-track-bed', 'metro-track-rails', 'metro-track-sleepers', 'metro-third-rail-insulators',
    'metro-service-cables', 'metro-tunnel-lights', 'metro-carriage', 'metro-carriage-floor',
    'metro-carriage-seats', 'metro-carriage-handrails', 'metro-carriage-window-frame',
    'metro-carriage-window-glass', 'metro-carriage-line-stripe', 'people-metro',
  ]) assert.ok(start.names.includes(name) || await page.evaluate((n) => !!window.game.metro.scene.getObjectByName(n), name), `ve scéně chybí ${name}`);
  assert.equal(start.line, 'A', 'první jízda z Můstku má ukázat vůz linky A');
  assert.ok(start.passengers >= 6, `v poledne cestuje příliš málo lidí: ${start.passengers}`);
  assert.equal(start.carriageParts.length, 6, 'část vozu není ve společné pohyblivé skupině');
  assert.ok(start.distance > 0 && start.duration > 0);
  assert.ok(Math.abs(start.camera[0] - start.carriage[0] + 0.2) < 0.03, 'kamera není uvnitř skupiny vozu');
  assert.ok(Math.abs(start.camera[1] - start.carriage[1] - 1.62) < 0.03, 'kamera není nad podlahou vozu');
  assert.ok(Math.abs(start.camera[2] - start.carriage[2] - 0.4) < 0.03, 'kamera není uvnitř skupiny vozu');
  assert.equal(start.sections.line, 'A');
  await checkBudget(start);
  await capture('metro-odjezd');
  await capture('metro-linka-A');

  await page.evaluate(async ({ seconds }) => window.game.waitSim(seconds), { seconds: Math.max(0.1, start.duration * 0.4 - start.elapsed - 0.15) });
  const middle = await sceneState();
  assert.ok(middle.camera[2] < start.camera[2] - start.distance * 0.35, `kamera neprojela tunelem: ${start.camera[2]} → ${middle.camera[2]}`);
  assert.ok(Math.abs((middle.carriage[2] - start.carriage[2]) - (middle.camera[2] - start.camera[2])) < 0.03, 'skupina vozu se neposouvá spolu s kamerou');
  assert.ok(Math.abs((middle.frame[2] - start.frame[2]) - (middle.camera[2] - start.camera[2])) < 0.03, 'rám okna zůstal na začátku tratě');
  await checkBudget(middle);
  await capture('metro-tunel-z-okna');

  const stationProgress = start.duration * 0.86;
  await page.evaluate(async (seconds) => window.game.waitSim(seconds), Math.max(0.1, stationProgress - middle.elapsed - 0.2));
  const approach = await sceneState();
  await checkBudget(approach);
  const stationLuma = await capture('metro-vjezd-do-stanice');
  assert.ok(stationLuma > 0.08, `nástupiště je před zatmívačkou příliš tmavé (jas ${stationLuma.toFixed(3)})`);

  const wallRanges = [
    ['nástupiště 1', ...approach.sections.stations[0]],
    ['přechod 1', ...approach.sections.transitions[0]],
    ['tubus', ...approach.sections.tube],
    ['přechod 2', ...approach.sections.transitions[1]],
    ['nástupiště 2', ...approach.sections.stations[1]],
  ];
  for (let i = 0; i < wallRanges.length; i++) for (let j = i + 1; j < wallRanges.length; j++) {
    const overlap = Math.min(wallRanges[i][2], wallRanges[j][2]) - Math.max(wallRanges[i][1], wallRanges[j][1]);
    assert.ok(overlap <= 0.001, `stěny ${wallRanges[i][0]} a ${wallRanges[j][0]} se překrývají o ${overlap.toFixed(3)} m`);
  }
  assert.ok(approach.sections.columns.every(({ x, z }) =>
    approach.sections.stations.some(([a, b]) => z >= a && z <= b) && Math.abs(x) < 5.06),
  'sloup stojí za stěnou nebo mimo nástupiště');
  await page.evaluate(async (seconds) => window.game.waitSim(seconds), Math.max(0.1, start.duration - approach.elapsed + 0.2));
  await page.waitForFunction(() => window.game.player.mode === 'foot' && !window.game.metro.scene, null, { timeout: 60_000 });
  assert.equal(await page.evaluate(() => window.game.metro.passengerPeople.count), 0, 'po jízdě zůstali cestující v dávce');
  assert.equal(await page.evaluate(() => window.__metroTunnelGeometryDisposed), true, 'geometrie tubusu se po jízdě neuvolnila');
  assert.equal(await page.evaluate(() => window.__metroPeopleGeometryDisposed), false, 'společná geometrie postav se omylem uvolnila');

  for (const line of ['B', 'C']) {
    await page.evaluate((wantedLine) => {
      const game = window.game;
      const stations = game.transit.metroStations;
      const from = stations.find((station) => station.lines[0] === wantedLine);
      if (!from) throw new Error(`ve fixture metra chybí zdrojová stanice linky ${wantedLine}`);
      const targets = stations.filter((station) => station !== from && station.lines.includes(wantedLine))
        .sort((a, b) => Math.abs(a.order[wantedLine] - from.order[wantedLine]) - Math.abs(b.order[wantedLine] - from.order[wantedLine]));
      if (!targets.length) throw new Error(`ve fixture metra chybí cílová stanice linky ${wantedLine}`);
      const to = targets[0];
      game.metro.start(from, to, game.metro.route(from, to));
    }, line);
    await page.waitForFunction(() => !!window.game.metro.scene, null, { timeout: 30_000 });
    await page.waitForTimeout(300);
    const state = await sceneState();
    assert.equal(state.line, line, `scéna neodpovídá lince ${line}`);
    assert.ok(state.passengers >= 6, `ve voze linky ${line} chybí cestující`);
    await checkBudget(state);
    await capture(`metro-linka-${line}`);
    await page.evaluate(async (seconds) => window.game.waitSim(seconds), state.duration + 0.2);
    await page.waitForFunction(() => window.game.player.mode === 'foot' && !window.game.metro.scene, null, { timeout: 60_000 });
  }

  assert.deepEqual(errors, [], errors.join('\n'));
  console.log(`✓ metro: vůz se pohybuje s kamerou, sdílené cestující (${start.passengers}), nepřekrývající se úseky a osvětlené nástupiště (jas ${stationLuma.toFixed(3)})`);
  console.log(`✓ rozpočet: nejvýše ${Math.max(start.calls, middle.calls, approach.calls)} draw callů / ${Math.max(start.triangles, middle.triangles, approach.triangles).toLocaleString('cs-CZ')} trojúhelníků; linky A, B i C; ${start.duration.toFixed(1)} s cutscény`);
  console.log('✓ bez chyb v konzoli');
} finally {
  await browser.close();
}
