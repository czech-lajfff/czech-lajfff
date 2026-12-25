// Mokrá Praha: párové záběry z výšky očí, jednotlivé kaluže, noční odlesky a osychání.
// Použití: A=http://localhost:5191/ B=http://localhost:5190/ PW_GL=mesa xvfb-run -a -s '-screen 0 1400x900x24' node tests/dev/wet-surfaces.mjs [adresář]
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/wet-surfaces';
mkdirSync(out, { recursive: true });
const timeoutScale = soft ? 5 : 1;
const variants = [
  { name: 'main', url: process.env.A },
  { name: 'veter', url: process.env.B ?? process.env.GAME_URL },
].filter((v) => v.url);
if (!variants.length) variants.push({ name: 'veter', url: 'http://localhost:5190/' });
const browser = await launchBrowser({ longRun: true });
const errors = [], failures = [], pages = new Map();
const check = (name, ok, info = '') => {
  console.log(`${ok ? '✔' : '✘'} ${name}${info ? `: ${info}` : ''}`);
  if (!ok) failures.push(name);
};

const views = [
  ['staromestske', 50.08725, 14.42075, 50.0876, 14.4226, 0.12],
  ['karlova', 50.08603, 14.41749, 50.08614, 14.41793, 0.08],
  ['vinohradska', 50.0770486, 14.4452587, 50.07716, 14.4489, 0.12],
  ['karluv-most', 50.08642, 14.412, 50.08642, 14.408, 0.08],
];

const openVariant = async (variant) => {
  const dir = `${out}/${variant.name}`;
  mkdirSync(dir, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', (error) => errors.push(`${variant.name}: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`${variant.name}: ${message.text()}`); });
  await fixClock(page, [2026, 5, 15]);
  await page.goto(variant.url);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * timeoutScale });
  await startGame(page, { input: 'mouse', buttonTimeout: 30_000, timeout: 120_000 * timeoutScale });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach((el) => { el.style.visibility = 'hidden'; });
    g.time.paused = true;
  });
  pages.set(variant.name, { page, dir });
};

const configure = async (variant, view, hour, wet) => {
  const { page } = pages.get(variant);
  await page.bringToFront();
  const [, lat, lon, tLat, tLon, pitch] = view;
  const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(tLat, tLon);
  const yaw = Math.atan2(tx - x, tz - z);
  await page.evaluate(({ x, z, yaw, pitch, hour, wet }) => {
    const g = window.game, w = g.city.weather;
    g.time.setDate(2026, 5, 15);
    g.time.seconds = hour * 3600;
    g.city.realWeather = false;
    w.force('rain', 999, true);
    w.wet = wet; w.groundUniforms.uWet.value = wet;
    w.snowCover = 0; w.groundUniforms.uSnowCover.value = 0;
    g.city.lamps.wet.value = wet;
    const beamWet = g.beams.mesh.material.uniforms.uWet;
    if (beamWet) beamWet.value = wet;
    g.player.spawn(x, z, yaw);
    g.rig.setRemoteView({ x, z, y: g.collision.groundAt(x, z).y + 1.65, yaw, pitch });
    g.player.avatar.root.visible = false;
    g.city.weather.group.visible = false;
  }, { x, z, yaw, pitch, hour, wet });
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.world.missingAround(p.x, p.z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading;
  }, null, { timeout: 60_000 * timeoutScale }).catch(() => {});
  if (view[0] === 'vinohradska') {
    await page.waitForFunction(() => !!window.game?.roads.graph, null, { timeout: 60_000 * timeoutScale }).catch(() => {});
    const traffic = await page.evaluate(({ x, z, yaw }) => {
      const g = window.game, graph = g.roads.graph;
      if (!graph) return { spawned: 0, reason: 'silniční graf není načten' };
      const fx = Math.sin(yaw), fz = Math.cos(yaw), spawned = [];
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      for (const distance of [25, 43]) {
        const tx = x + fx * distance, tz = z + fz * distance;
        const candidates = graph.edgesNear(tx, tz, 24, (e) => {
          const flags = graph.d.edges.flags[e], cls = graph.className(e);
          return (flags & 3) !== 0 && ['trunk', 'primary', 'secondary', 'tertiary'].includes(cls);
        });
        let best = null, bestScore = Infinity;
        for (const edge of candidates) {
          const len = graph.d.edges.len[edge];
          for (let s = 5; s <= len - 5; s += Math.max(3, len / 12)) {
            const p = graph.pointAt(edge, s), dx = p.x - x, dz = p.z - z;
            const along = dx * fx + dz * fz, lateral = Math.abs(dx * fz - dz * fx);
            if (along < 8 || lateral > 12 || Math.abs(along - distance) > 14) continue;
            for (const forward of [true, false]) {
              const heading = p.h + (forward ? 0 : Math.PI), angle = Math.abs(wrap(heading - yaw));
              const score = Math.abs(along - distance) + lateral * 1.5 + angle * 9;
              if (score < bestScore) { bestScore = score; best = { edge, forward, s, angle }; }
            }
          }
        }
        if (best) {
          const car = g.roads.traffic.spawnAt(best.edge, best.forward, best.s, 9, 0, 'car');
          if (car) spawned.push({ edge: best.edge, headingError: best.angle });
        }
      }
      return { spawned: spawned.length, total: g.roads.traffic.cars.length, details: spawned };
    }, { x, z, yaw });
    console.log(`${variant} Vinohradská — vložena běžná doprava: ${JSON.stringify(traffic)}`);
  }
  // Provoz na Vinohradské se ustálí v záběru; datum a herní čas zůstanou stejné.
  await page.waitForTimeout(view[0] === 'vinohradska' ? 5000 : 1200);
  await page.evaluate(({ hour, wet }) => {
    const g = window.game;
    g.time.seconds = hour * 3600; g.time.paused = true;
    g.city.weather.wet = wet; g.city.weather.groundUniforms.uWet.value = wet;
    g.city.lamps.wet.value = wet;
    const beamWet = g.beams.mesh.material.uniforms.uWet;
    if (beamWet) beamWet.value = wet;
  }, { hour, wet });
  await page.waitForTimeout(300);
  await page.evaluate((wet) => {
    const g = window.game;
    g.city.weather.wet = wet; g.city.weather.groundUniforms.uWet.value = wet;
    g.city.lamps.wet.value = wet;
    const beamWet = g.beams.mesh.material.uniforms.uWet;
    if (beamWet) beamWet.value = wet;
    g.city.lamps.updateLight(g.renderer, g.camera.position, true, 0);
    g.renderer.render(g.scene, g.camera);
  }, wet);
  return { yaw, pitch };
};

const capture = async (variant, path) => {
  const { page } = pages.get(variant);
  const pixels = await page.evaluate(() => {
    const g = window.game, gl = g.renderer.getContext();
    g.renderer.render(g.scene, g.camera);
    const width = g.renderer.domElement.width, height = g.renderer.domElement.height;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return { width, height, pixels };
  });
  await page.screenshot({ path, type: 'jpeg', quality: 92 });
  return pixels;
};

const inspectPuddleSeam = async (page, yaw) => page.evaluate((yaw) => {
  const g = window.game, renderer = g.renderer, material = g.roads.meshes.material;
  const forwardX = Math.sin(yaw), forwardZ = Math.cos(yaw);
  const x = g.camera.position.x + forwardX * 14, z = g.camera.position.z + forwardZ * 14;
  const ground = g.collision.groundAt(x, z).y, camera = g.camera.clone();
  camera.position.set(x, ground + 11, z);
  camera.up.set(forwardX, 0, forwardZ);
  camera.lookAt(x, ground, z);
  const originalCompile = material.onBeforeCompile, originalKey = material.customProgramCacheKey;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    originalCompile.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
      int kindForSeam = int(vRoad.w + 0.5) >> 8;
      if (kindForSeam == 0 || kindForSeam == 6) gl_FragColor = vec4(kindForSeam == 0 ? 0.25 : 0.75, roadBasin, 1.0, 1.0);`);
  };
  material.customProgramCacheKey = () => key + '|wet-seam';
  material.needsUpdate = true;
  const gl = renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
  const pixels = new Uint8Array(width * height * 4);
  try {
    renderer.render(g.scene, camera);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  } finally {
    material.onBeforeCompile = originalCompile;
    material.customProgramCacheKey = originalKey;
    material.needsUpdate = true;
    renderer.render(g.scene, g.camera);
  }
  const kindAt = (offset) => {
    if (pixels[offset + 2] < 254) return 0;
    if (Math.abs(pixels[offset] - 64) <= 1) return 1;
    if (Math.abs(pixels[offset] - 191) <= 1) return 2;
    return 0;
  };
  let edges = 0, samples = 0, jumps = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width - 1; x++) {
    const a = (y * width + x) * 4, b = a + 4;
    const left = kindAt(a), right = kindAt(b);
    if (!left || !right || left === right) continue;
    edges++;
    if (Math.max(pixels[a + 1], pixels[b + 1]) < 8) continue;
    samples++;
    if (Math.abs(pixels[a + 1] - pixels[b + 1]) > 89) jumps++;
  }
  return { edges, samples, jumps };
}, yaw);

const captureBridgeWalk = async (variant) => {
  const { page, dir } = pages.get(variant);
  const view = views.find(([name]) => name === 'karluv-most');
  const pose = await configure(variant, view, 21, 1);
  await page.evaluate((yaw) => {
    const g = window.game;
    g.input.onLockLost = null;
    g.hud.closeDialog();
    if (g.paused) g.setPaused(false);
    g.rig.yaw = yaw;
    g.input.setVirtual('KeyW', 1);
  }, pose.yaw);
  const positions = [];
  try {
    for (let frame = 0; frame < 6; frame++) {
      positions.push(await page.evaluate(({ frame, yaw, pitch }) => {
        const g = window.game;
        if (frame) for (let step = 0; step < 10; step++) g.stepFrame(50);
        const { x, y, z } = g.player.pos;
        g.rig.setRemoteView({ x, z, y: y + 1.65, yaw, pitch });
        g.rig.update(0);
        g.renderer.render(g.scene, g.camera);
        return { x, z };
      }, { frame, ...pose }));
      await page.screenshot({ path: `${dir}/chuze-most-${frame}.jpg`, type: 'jpeg', quality: 92 });
    }
  } finally {
    await page.evaluate(() => window.game.input.setVirtual('KeyW', 0));
  }
  const first = positions[0], last = positions.at(-1);
  const distance = Math.hypot(last.x - first.x, last.z - first.z);
  check(`${variant}: chůze podél lamp na Karlově mostě`, distance > 1, `${distance.toFixed(2)} m za 2,5 s`);
};

const images = {};
const drying = {};
for (const variant of variants) {
  await openVariant(variant);
  const { dir, page } = pages.get(variant.name);
  for (const view of views) for (const [label, hour] of [['den', 14], ['noc', 21]]) {
    const pose = await configure(variant.name, view, hour, 1);
    const file = `${view[0]}-${label}.jpg`;
    const pixels = await capture(variant.name, `${dir}/${file}`);
    if (view[0] === 'staromestske' && label === 'noc') images[`${variant.name}-night-wet`] = pixels;
    if (variant.name === 'veter' && view[0] === 'staromestske' && label === 'noc') {
      const state = await page.evaluate(() => ({
        lamp: window.game.city.lamps.on.value,
        lampMap: window.game.city.lamps.light.uniforms.uLampK.value.toArray(),
        wetNight: window.game.city.weather.groundUniforms.uWetNight.value,
      }));
      check('noc: odlesk používá existující mapu lamp', state.lamp > 0.02 && state.lampMap[0] + state.lampMap[1] > 0.02,
        `světla ${state.lamp.toFixed(2)}, mapa ${state.lampMap.map((v) => v.toFixed(2)).join('/')}, noc ${state.wetNight.toFixed(2)}`);
    }
    if (variant.name === 'veter' && view[0] === 'vinohradska' && label === 'noc') {
      const traffic = await page.evaluate(() => ({
        cars: window.game.roads.traffic.cars.length,
        beamInstances: window.game.beams.mesh.geometry.instanceCount,
        beamsLit: window.game.beams.lit,
      }));
      check('noc: Vinohradská obsahuje pohybující se dopravu i odlesky vozidel', traffic.cars > 0 && traffic.beamInstances > 0 && traffic.beamsLit,
        `${traffic.cars} aut, ${traffic.beamInstances} dávek světel`);
    }
    if (variant.name === 'veter' && view[0] === 'vinohradska' && label === 'den') {
      const seam = await inspectPuddleSeam(page, pose.yaw);
      check('Vinohradská: obrys kaluže navazuje mezi vozovkou a kolejemi', seam.samples >= 4 && seam.jumps / seam.samples <= 0.05,
        `${seam.jumps} skoků mezi ${seam.samples} vzorky kaluže na ${seam.edges} pixelech hranice`);
    }
    console.log(`${variant.name}/${file}`);
  }
  if (variant.name === 'veter') {
    for (const [label, wet] of [['osychani-plne', 1], ['osychani-polovina', 0.5], ['osychani-sucho', 0]]) {
      await configure(variant.name, views[0], 14, wet);
      drying[label] = await capture(variant.name, `${dir}/${label}.jpg`);
    }
  }
  await captureBridgeWalk(variant.name);
  await page.close();
  pages.delete(variant.name);
}

const luminanceDelta = (a, b, lowY = 0, highY = 0.62, threshold = 0) => {
  let sum = 0, count = 0, brighter = 0, darker = 0;
  for (let y = Math.floor(a.height * lowY); y < Math.floor(a.height * highY); y += 2) {
    for (let x = 0; x < a.width; x += 2) {
      const i = (y * a.width + x) * 4;
      const la = 0.2126 * a.pixels[i] + 0.7152 * a.pixels[i + 1] + 0.0722 * a.pixels[i + 2];
      const lb = 0.2126 * b.pixels[i] + 0.7152 * b.pixels[i + 1] + 0.0722 * b.pixels[i + 2];
      const d = lb - la;
      sum += d; count++;
      if (d > threshold) brighter++;
      if (d < -threshold) darker++;
    }
  }
  return { mean: sum / count, brighter: brighter / count, darker: darker / count };
};

// Invariant: wet pavement is darker overall, though a few puddle pixels reflect the pale sky.
if (drying['osychani-sucho'] && drying['osychani-plne']) {
  const full = luminanceDelta(drying['osychani-sucho'], drying['osychani-plne'], 0, 0.62, 3);
  const half = luminanceDelta(drying['osychani-plne'], drying['osychani-polovina'], 0, 0.62, 2);
  check('den: mokrý povrch je v průměru tmavší než suchý', full.mean < -0.2, `rozdíl jasu ${full.mean.toFixed(2)}/255`);
  check('den: mokré plochy jsou viditelné jako odraz i ztmavení', full.brighter > 0.002 && full.darker > 0.08,
    `světlejší ${(full.brighter * 100).toFixed(1)} %, tmavší ${(full.darker * 100).toFixed(1)} % bodů`);
  check('osychání: poloviční stav zesvětluje okolní film, kaluže zůstávají', half.mean > 0.2,
    `poloviční stav proti plnému mokru +${half.mean.toFixed(2)}/255`);
}

let nightHighlights;
if (images['main-night-wet'] && images['veter-night-wet']) {
  const comparison = luminanceDelta(images['main-night-wet'], images['veter-night-wet'], 0, 0.62, 8);
  // Jasnější větevní body jsou odlesky; průměr mimo ně nesmí být vyšší než na mainu.
  const outside = (() => {
    const a = images['main-night-wet'], b = images['veter-night-wet'];
    const width = Math.ceil(a.width / 2), height = Math.ceil(Math.floor(a.height * 0.62) / 2);
    const bright = new Uint8Array(width * height);
    let sum = 0, count = 0, streaks = 0;
    for (let y = 0; y < Math.floor(a.height * 0.62); y += 2) for (let x = 0; x < a.width; x += 2) {
      const i = (y * a.width + x) * 4;
      const la = 0.2126 * a.pixels[i] + 0.7152 * a.pixels[i + 1] + 0.0722 * a.pixels[i + 2];
      const lb = 0.2126 * b.pixels[i] + 0.7152 * b.pixels[i + 1] + 0.0722 * b.pixels[i + 2];
      if (lb - la > 8) {
        bright[(y / 2) * width + x / 2] = 1;
        streaks++;
      }
      else { sum += lb - la; count++; }
    }
    const areas = [];
    for (let start = 0; start < bright.length; start++) {
      if (!bright[start]) continue;
      const queue = [start];
      bright[start] = 0;
      for (let i = 0; i < queue.length; i++) {
        const index = queue[i], column = index % width;
        const neighbours = [index - width, index + width];
        if (column > 0) neighbours.push(index - 1);
        if (column < width - 1) neighbours.push(index + 1);
        for (const next of neighbours) {
          if (!bright[next]) continue;
          bright[next] = 0;
          queue.push(next);
        }
      }
      areas.push(queue.length * 4);
    }
    areas.sort((a, b) => b - a);
    return { mean: sum / count, streaks, areas };
  })();
  nightHighlights = { count: outside.areas.length, largestPixels: outside.areas[0] ?? 0, totalPixels: outside.streaks * 4 };
  console.log('noc: odhad velikosti jasnějších souvislých ploch', nightHighlights);
  check('noc: plocha mimo odlesků není proti mainu světlejší', outside.mean <= 0.2,
    `průměr mimo jasné body ${outside.mean.toFixed(2)}/255`);
  check('noc: odlesky jsou místní, ne rovnoměrné zesvětlení', outside.streaks > 10,
    `${outside.streaks} jasnějších vzorků, celkový rozdíl ${comparison.mean.toFixed(2)}/255`);
}

check('bez chyb v konzoli', errors.length === 0, errors.slice(0, 3).join(' | '));
const diagnostics = { errors, failures, nightHighlights };
writeFileSync(`${out}/overeni.json`, `${JSON.stringify(diagnostics, null, 2)}\n`);
await browser.close();
console.log(failures.length ? `✘ ${failures.length} kontrol selhalo` : '✔ mokré povrchy, noční odlesky a osychání ověřeny');
process.exit(failures.length ? 1 : 0);
