// Hratelná ukázka Péráka: nabitý skok na skutečnou střechu, plachtění na Staroměstské náměstí a návrat.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/hero.mjs [outDir]
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer, engine } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser();
const out = process.argv.slice(2).find(arg => !/^https?:/.test(arg)) ?? 'test-results/hero';
mkdirSync(out, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', error => console.error(error.stack));
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
  const url = new URL(process.env.GAME_URL ?? process.argv.find(arg => /^https?:/.test(arg)) ?? 'http://localhost:5174/');
  url.searchParams.set('heroTrial', '1');
  url.searchParams.set('lang', 'cs');
  url.searchParams.set('quality', 'medium');
  await page.addInitScript(() => localStorage.setItem('prague-life-save', 'G66 ordinary save sentinel'));
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.heroTrial === true && window.game.player.heroTrial === true,
    null, { timeout: 300_000 });
  await waitGameProgress(page, { timeout: 300_000 });
  await clearWeather(page);
  await page.evaluate(() => {
    const rig = window.game.rig, original = rig.update;
    window.heroCameraTimes = [];
    window.heroCameraParts = { obstacles: [], clearance: [], visual: [] };
    for (const [object, key, label] of [[rig, 'cameraObstacles', 'obstacles'],
      [rig.collision, 'cameraClearFraction', 'clearance'], [rig, 'cameraVisualFraction', 'visual']]) {
      const originalPart = object[key];
      if (!originalPart) continue;
      object[key] = function (...args) {
        const start = performance.now();
        try { return originalPart.apply(this, args); }
        finally { if (rig.heroAirborne) window.heroCameraParts[label].push(performance.now() - start); }
      };
    }
    rig.update = function (...args) {
      const airborne = this.heroAirborne, start = performance.now();
      try { return original.apply(this, args); }
      finally { if (airborne) window.heroCameraTimes.push(performance.now() - start); }
    };
  });

  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  const start = await page.evaluate(() => {
    const g = window.game;
    return {
      pos: g.player.pos.toArray(), roofRise: g.player.pos.y - g.terrain.heightAt(g.player.pos.x, g.player.pos.z),
      onGround: g.player.onGround, live: g.time.live, night: g.city.sun.elevation < 0, look: g.player.look,
      costume: (() => { let n = 0; g.player.avatar.root.traverse(o => { if (o.name === 'hero-costume') n++; }); return n; })(),
      controls: document.querySelector('.hero-hud')?.textContent ?? '',
      stored: localStorage.getItem('prague-life-save'),
    };
  });
  assert.ok(start.roofRise > 10 && start.onGround && start.night && !start.live, JSON.stringify(start));
  assert.equal(start.look.body, 'woman');
  assert.equal(start.look.cut, 'coat-winter');
  assert.ok(start.costume > 1, 'C1a postava má připojené díly vlastní výstroje');
  assert.match(start.controls, /Zkouška pružin/);
  assert.equal(start.stored, 'G66 ordinary save sentinel');
  for (const [view, turn] of [['zada', 0], ['bok', Math.PI / 2], ['predek', Math.PI]]) {
    await page.evaluate(turn => {
      const g = window.game, rig = g.rig;
      rig.yaw = g.player.heading + turn;
      rig.targetDistance = rig.distance = 3.8;
      rig.pitch = 0.12;
    }, turn);
    await waitForSim(page, 0.35, Math.max(30_000, (0.35) * 6000));
    await page.screenshot({ path: `${out}/vystroj-${view}-${engine}.png` });
  }
  await page.evaluate(() => { const r = window.game.rig; r.targetDistance = r.distance = 6; r.pitch = 0.25; });

  const route = await page.evaluate(async () => {
    const g = window.game, graph = await g.roads.ready;
    const motion = await import('/src/player/heroMotion.ts');
    const candidates = [];
    for (let z = -96; z <= 96; z += 2) for (let x = -96; x <= 96; x += 2) {
      const y = g.collision.solidSurfaceAt(x, z), terrain = g.terrain.heightAt(x, z);
      if (y - terrain > 5) candidates.push({ x, z, y, terrain });
    }
    const options = [], angles = 192, distance = 15;
    for (const a of candidates) for (let i = 0; i < angles; i++) {
      const angle = i * Math.PI * 2 / angles, b = { x: a.x + Math.cos(angle) * distance, z: a.z + Math.sin(angle) * distance };
      b.y = g.collision.solidSurfaceAt(b.x, b.z); b.terrain = g.terrain.heightAt(b.x, b.z);
      if (b.y - b.terrain < 5 || Math.abs(b.y - a.y) > 0.8) continue;
      let open = true;
      for (const t of [0.2, 0.4, 0.6, 0.8]) {
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        if (g.collision.solidSurfaceAt(x, z) > Math.min(a.y, b.y) - 3.2) { open = false; break; }
      }
      if (!open) continue;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, road = graph?.nearest(mx, mz, null, 8);
      if (!road) continue;
      const plazaDistance = Math.hypot(b.x, b.z);
      if (plazaDistance > 64) continue;
      options.push({ a, b, distance, gap: 15, road: { x: road.x, z: road.z }, plazaDistance,
        score: plazaDistance + Math.abs(a.y - b.y) * 4 });
    }
    options.sort((a, b) => a.score - b.score);
    for (const option of options.slice(0, 100)) {
      const heading = Math.atan2(option.b.x - option.a.x, option.b.z - option.a.z);
      for (const factor of [0.55, 0.75, 1]) {
        const impulse = motion.springImpulse(factor * motion.HERO_CHARGE_SECONDS, heading);
        const deltaY = option.b.y - option.a.y, disc = impulse.y * impulse.y - 2 * motion.HERO_GRAVITY * deltaY;
        if (disc < 0) continue;
        const landingTime = (impulse.y + Math.sqrt(disc)) / motion.HERO_GRAVITY;
        const predicted = Math.hypot(impulse.x, impulse.z) * landingTime;
        if (Math.abs(predicted - option.distance) > 2.2) continue;
        // I při pomalejším snímkování musí předpokládané místo dopadu ležet
        // uvnitř dostatečně široké střechy, ne těsně na okapu.
        const ux = impulse.x / Math.hypot(impulse.x, impulse.z);
        const uz = impulse.z / Math.hypot(impulse.x, impulse.z);
        const landingX = option.a.x + ux * predicted, landingZ = option.a.z + uz * predicted;
        let landingRoom = true;
        for (const along of [-1, 0, 1, 2]) {
          const x = landingX + ux * along, z = landingZ + uz * along;
          const y = g.collision.solidSurfaceAt(x, z);
          if (y - g.terrain.heightAt(x, z) < 5 || Math.abs(y - option.b.y) > 0.8) {
            landingRoom = false; break;
          }
        }
        if (!landingRoom) continue;
        let clear = true;
        for (let t = 0.05; t < landingTime; t += 0.05) {
          const x = option.a.x + impulse.x * t, z = option.a.z + impulse.z * t;
          const y = option.a.y + impulse.y * t - 0.5 * motion.HERO_GRAVITY * t * t;
          if (g.collision.resolve(x, z, 0.35, y, 1.8, undefined, true).hit) { clear = false; break; }
        }
        if (clear) return { ...option, b: { x: landingX, z: landingZ,
          y: g.collision.solidSurfaceAt(landingX, landingZ), terrain: g.terrain.heightAt(landingX, landingZ) },
          distance: predicted, charge: factor, predicted };
      }
    }
    throw new Error(`Nenalezena volná trajektorie na dvojici střech; kandidátů ${candidates.length}, tras ${options.length}`);
  });
  route.plazaDistance = Math.hypot(route.b.x, route.b.z);
  assert.ok(route.plazaDistance < 64, `cílová střecha je u náměstí (${route.plazaDistance.toFixed(1)} m)`);

  const takeoff = await page.evaluate(route => {
    const g = window.game;
    const x = route.a.x, z = route.a.z;
    return { x, z, y: g.collision.solidSurfaceAt(x, z) };
  }, route);
  // Mírné protivítrné dořízení A/D kompenzuje bezpečný odstup kapsle od římsy.
  const heading = Math.atan2(route.b.x - takeoff.x - 0.3, route.b.z - takeoff.z);
  await page.evaluate(({ route, heading }) => {
    const g = window.game;
    const x = route.a.x;
    g.player.spawn(x, route.a.z, heading, route.a.y + 0.2);
    g.rig.yaw = heading; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, { route, heading });
  // Přesun je příprava scénáře, nikoli součást skoku; kamera po snapu
  // musí dostat čas vybrat volný výhled před začátkem nabíjení.
  await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000));

  const cameraFrames = [];
  const capture = async (label, count, seconds) => {
    const rows = await page.evaluate(async ({ count, seconds }) => {
      const g = window.game, frames = [], started = g.simTime;
      for (let i = 0; i < count; i++) {
        const remaining = started + (i + 1) * seconds - g.simTime;
        if (remaining > 0) await g.waitSim(remaining);
        g.renderer.render(g.scene, g.camera);
        const p = g.player.pos, camera = g.camera;
        camera.updateMatrixWorld();
        const feet = [g.player.avatar.footPoint(0).project(camera).toArray(), g.player.avatar.footPoint(1).project(camera).toArray()];
        const head = g.player.avatar.headTopPoint().project(camera).toArray();
        const rig = g.rig, focus = { x: p.x, y: p.y + 1.05, z: p.z };
        const distance = rig.heroDistance, lift = rig.heroLift;
        const arm = Math.sqrt(Math.max(0.25, distance ** 2 - (1.05 + lift) ** 2));
        const angle = rig.viewYaw + rig.heroOrbit;
        const desired = { x: p.x - Math.sin(angle) * arm, y: focus.y + lift, z: p.z - Math.cos(angle) * arm };
        frames.push({ simTime: g.simTime, wallTime: performance.now(), orbit: rig.heroOrbit, lift, desired, rawClear: g.collision.cameraClearFraction(focus, desired),
          visualClear: rig.cameraVisualFraction?.(new camera.position.constructor(focus.x, focus.y, focus.z),
            new camera.position.constructor(desired.x, desired.y, desired.z)) ?? 1, image: g.renderer.domElement.toDataURL('image/jpeg', 0.8).split(',')[1],
          clear: g.collision.cameraClearFraction({ x: p.x, y: p.y + 1.05, z: p.z }, camera.position),
          distance: camera.position.distanceTo(p), feet, head,
          camera: camera.position.toArray(), player: p.toArray(), airborne: !g.player.onGround });
      }
      return frames;
    }, { count, seconds });
    rows.forEach(({ image, ...frame }, i) => {
      const number = cameraFrames.filter(frame => frame.label === label).length + 1;
      const name = `${out}/${label}-${String(number).padStart(2, '0')}.jpg`;
      writeFileSync(name, Buffer.from(image, 'base64'));
      const series = label === 'prelet' && number <= 5 ? ['odraz', 'prelet'] : [label];
      if (series.length === 2) copyFileSync(name, `${out}/odraz-${String(number).padStart(2, '0')}.jpg`);
      cameraFrames.push({ label, series, ...frame });
    });
    writeFileSync(`${out}/camera-frames-partial.json`, JSON.stringify(cameraFrames, null, 2));
  };
  // Nabijeme délku potřebnou pro přibližně 15 m a skutečně pustíme mezerník.
  await page.keyboard.down('Space');
  await capture('nabiti', Math.round(route.charge * 1.05 / 0.2), 0.2);
  const charge = await page.evaluate(() => ({ value: window.game.player.heroCharge, onGround: window.game.player.onGround,
  }));
  assert.ok(charge.value > route.charge - 0.08 && charge.value < route.charge + 0.2 && charge.onGround, `nabité pružiny na opoře (${JSON.stringify(charge)})`);
  await page.keyboard.up('Space');
  // Celou řadu zaznamenat v jedné relaci prohlížeče: přenos a zápis
  // jednotlivých JPEGů jinak mezi záběry nechá simulaci běžet naprázdno.
  await capture('prelet', 8, 0.2);
  await page.evaluate(async () => {
    const g = window.game;
    for (let i = 0; i < 60 && !g.player.onGround; i++) await g.waitSim(0.1);
  });
  const landing = await page.evaluate(() => {
    const g = window.game, p = g.player;
    const surface = g.collision.solidSurfaceAt(p.pos.x, p.pos.z);
    const ground = g.terrain.heightAt(p.pos.x, p.pos.z);
    const focus = g.rig.target;
    const clear = g.collision.cameraClearFraction(
      { x: focus.x, y: focus.y + 1.05, z: focus.z },
      { x: g.camera.position.x, y: g.camera.position.y, z: g.camera.position.z });
    return { pos: p.pos.toArray(), onGround: p.onGround, moveState: p.moveState, surface, ground,
      injury: p.injuryLeft, fall: p.fallVelocity, clear };
  });
  // The target pair is from live roof-face/floor data and the midpoint is an actual road-graph edge.
  const result = await page.evaluate(route => {
    const p = window.game.player, g = window.game;
    const targetSurface = g.collision.solidSurfaceAt(p.pos.x, p.pos.z);
    const tile = [...g.world.tiles.values()].find(t => route.b.x >= t.rect.minX && route.b.x <= t.rect.maxX
      && route.b.z >= t.rect.minZ && route.b.z <= t.rect.maxZ);
    return { d: Math.hypot(p.pos.x - route.b.x, p.pos.z - route.b.z), roofRise: targetSurface - g.terrain.heightAt(p.pos.x, p.pos.z),
      tileCount: g.world.tiles.size,
      roofFaces: tile?.roofFaces?.length ?? 0, flatRoofs: tile?.infos?.filter(info => info.flatTop).length ?? 0 };
  }, route);
  assert.ok(result.d < 2.6, `přelet přes ulici širokou ${route.gap.toFixed(1)} m dopadl na cílovou střechu (odchylka ${result.d.toFixed(2)} m): ${JSON.stringify({ route, takeoff, landing })}`);
  assert.ok(landing.onGround, 'hráč stojí na střeše po dopadu');
  assert.ok(result.roofRise > 4, 'opora pochází z modelované střechy, ne z terénu');
  assert.notEqual(landing.moveState, 'hardLand');
  assert.equal(landing.injury, 0);
  assert.equal(landing.fall, null);
  assert.ok(landing.clear > 0.99, `kamera neprochází fasádou ani střechou (${landing.clear})`);
  assert.ok(result.roofFaces > 0 || result.flatRoofs > 0, 'cílová dlaždice má skutečné střešní trojúhelníky nebo rovnou oporu');
  await page.screenshot({ path: `${out}/hero-02-roof-${engine}.png` });

  // Druhý odraz: rozvinout kabát, řídit vítr a přeletět nad otevřenou částí Staroměstského náměstí.
  const towardSquare = Math.atan2(-route.b.x, -route.b.z);
  await page.evaluate(({ route, heading }) => {
    const g = window.game;
    g.player.spawn(route.b.x, route.b.z, heading, route.b.y + 0.2);
    g.rig.yaw = heading; g.rig.target.copy(g.player.pos); g.rig.snap();
    g.city.weather.windDir.set(0.6, 0.8).normalize();
    g.city.weather.windNow = 4;
  }, { route, heading: towardSquare });
  await page.keyboard.down('Space');
  await waitForSim(page, 1.05, Math.max(30_000, (1.05) * 6000));
  await page.keyboard.up('Space');
  await waitForSim(page, 0.12, Math.max(30_000, (0.12) * 6000));
  await page.keyboard.down('Space');
  const glide = await page.evaluate(async () => {
    const g = window.game, p = g.player, started = g.simTime;
    const { cameraBoxHitDistance } = await import('/src/player/cameraObstruction.ts');
    let abovePlaza = false, landedOnPlaza = false, minClear = 1, turning = false, steerKey = '';
    const frames = [], cameraMeasurements = [];
    for (let i = 0; i < 120 && g.simTime - started < 12; i++) {
      await g.waitSim(0.1);
      if (i % 2 === 0) {
        g.renderer.render(g.scene, g.camera);
        frames.push(g.renderer.domElement.toDataURL('image/jpeg', 0.8).split(',')[1]);
      }
      g.camera.updateMatrixWorld();
      const feet = [p.avatar.footPoint(0).project(g.camera).toArray(), p.avatar.footPoint(1).project(g.camera).toArray()];
      const head = p.avatar.headTopPoint().project(g.camera).toArray();
      const rig = g.rig, focus = { x: p.pos.x, y: p.pos.y + 1.05, z: p.pos.z };
      const cameraDistance = rig.heroDistance, lift = rig.heroLift;
      const arm = Math.sqrt(Math.max(0.25, cameraDistance * cameraDistance - (1.05 + lift) ** 2)), angle = rig.viewYaw + rig.heroOrbit;
      const desired = { x: focus.x - Math.sin(angle) * arm, y: focus.y + lift, z: focus.z - Math.cos(angle) * arm };
      const boxes = rig.cameraObstacles?.(focus.x, focus.z, cameraDistance + 12) ?? [];
      cameraMeasurements.push({ label: 'plachteni', distance: g.camera.position.distanceTo(p.pos),
        rawClear: g.collision.cameraClearFraction(focus, desired), desired, orbit: rig.heroOrbit, lift,
        hits: boxes.map(box => ({ box, hit: cameraBoxHitDistance(focus, desired, box) })).filter(x => x.hit !== null),
        feet, head, camera: g.camera.position.toArray(),
        player: p.pos.toArray(), airborne: !p.onGround });
      const d = Math.hypot(p.pos.x, p.pos.z), ground = g.terrain.heightAt(p.pos.x, p.pos.z);
      if (p.heroGliding && d < 38 && p.pos.y > ground + 0.7) abovePlaza = true;
      // Řídit ke středu náměstí podle skutečné orientace, ne napevno doleva.
      if (abovePlaza && p.heroGliding && (d < 32 || turning)) {
        turning = true;
        const target = Math.atan2(-p.pos.x, -p.pos.z);
        const delta = Math.atan2(Math.sin(target - p.heading), Math.cos(target - p.heading));
        const next = delta > 0.1 ? 'KeyA' : delta < -0.1 ? 'KeyD' : '';
        if (next !== steerKey) {
          if (steerKey) window.dispatchEvent(new KeyboardEvent('keyup', { code: steerKey, bubbles: true }));
          if (next) window.dispatchEvent(new KeyboardEvent('keydown', { code: next, bubbles: true }));
          steerKey = next;
        }
      }
      if (p.onGround) { landedOnPlaza = d < 38; break; }
      const target = g.rig.target;
      minClear = Math.min(minClear, g.collision.cameraClearFraction(
        { x: target.x, y: target.y + 1.05, z: target.z },
        { x: g.camera.position.x, y: g.camera.position.y, z: g.camera.position.z }));
    }
    if (steerKey) window.dispatchEvent(new KeyboardEvent('keyup', { code: steerKey, bubbles: true }));
    return { abovePlaza, landedOnPlaza, pos: p.pos.toArray(), onGround: p.onGround, gliding: p.heroGliding,
      frames, cameraMeasurements, minClear, wind: { speed: g.city.weather.windNow, x: g.city.weather.windDir.x, z: g.city.weather.windDir.y } };
  });
  await page.keyboard.up('Space');
  const { frames, cameraMeasurements, ...glideState } = glide;
  cameraFrames.push(...cameraMeasurements);
  frames.forEach((frame, i) => writeFileSync(`${out}/plachteni-${String(i + 1).padStart(2, '0')}.jpg`, Buffer.from(frame, 'base64')));
  await capture('po-dopadu', 5, 0.1);
  assert.ok(cameraFrames.filter(f => f.label === 'po-dopadu').every(f => !f.airborne),
    'po uvolnění plachtění postava zůstane na zemi a znovu sama neodskočí');
  writeFileSync(`${out}/camera-frames.json`, JSON.stringify(cameraFrames.map((frame, i) => ({
    ...frame, distanceChange: i ? frame.distance - cameraFrames[i - 1].distance : 0,
  })), null, 2));
  assert.ok(cameraFrames.filter(f => f.label === 'prelet').length >= 8, 'řada přeletu má alespoň osm snímků');
  assert.ok(cameraFrames.filter(f => f.label === 'prelet' && f.airborne).length >= 4,
    'řada přeletu obsahuje skutečný let, ne jen postavu po dopadu');
  const cameraTiming = await page.evaluate(() => window.heroCameraTimes);
  cameraTiming.sort((a, b) => a - b);
  assert.ok(cameraTiming.length > 10, 'dostatek měření kamery za letu');
  const timing = { count: cameraTiming.length, mean: cameraTiming.reduce((a, b) => a + b, 0) / cameraTiming.length,
    p95: cameraTiming[Math.ceil(cameraTiming.length * 0.95) - 1], max: cameraTiming.at(-1) };
  console.log('Čas kamery za letu (ms):', JSON.stringify(timing));
  console.log('Čas dílčích volání kamery (ms):', JSON.stringify(await page.evaluate(() => Object.fromEntries(
    Object.entries(window.heroCameraParts).map(([name, values]) => [name, { count: values.length, total: values.reduce((a, b) => a + b, 0) }])))));
  for (const [i, f] of cameraFrames.entries()) {
    if (f.airborne) assert.ok(f.distance >= 5.95 && f.distance <= 8.05,
      `${f.label}: kamera za letu má odstup 6–8 m: ${JSON.stringify(f)}`);
    const prev = cameraFrames[i - 1];
    if (prev && (prev.label === f.label || (prev.label === 'odraz' && f.label === 'prelet'))) {
      assert.ok(Math.abs(f.distance - prev.distance) <= 1.1,
        `${f.label}: plynulá změna odstupu: ${prev.distance} → ${f.distance}`);
    }
    for (const point of [...f.feet, f.head])
      assert.ok(Math.abs(point[0]) < 1 && Math.abs(point[1]) < 1 && point[2] >= -1 && point[2] <= 1,
        `${f.label}: celá postava v záběru ${JSON.stringify(f)}`);
    const heights = [f.head[1], ...f.feet.map(point => point[1])];
    assert.ok(Math.max(...heights) - Math.min(...heights) >= 0.15,
      `${f.label}: postava je v obraze čitelně velká ${JSON.stringify(f)}`);
  }
  assert.ok(glide.abovePlaza, `kabát zůstal rozvinutý při přeletu nad náměstím (${glide.pos.map(n => n.toFixed(1)).join(', ')})`);
  assert.ok(glide.landedOnPlaza, `bezpečný dopad na otevřené náměstí (${JSON.stringify(glideState)})`);
  assert.ok(glide.minClear > 0.99, `kamera zůstala před geometrií domu (${glide.minClear})`);
  await page.screenshot({ path: `${out}/hero-03-plaza-${engine}.png` });

  const controls = await page.evaluate(async () => {
    const { Input } = await import('/src/core/Input.ts');
    const { installGamepad } = await import('/src/core/gamepad.ts');
    const input = new Input(document.createElement('div'));
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
    key('keydown', 'Space');
    const keyboardPress = input.pressed('Space') && input.isDown('Space');
    key('keyup', 'Space');
    const keyboardEdges = input.takeEdges('Space');
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { index: 0, mapping: 'standard', axes: [0, -0.75, 0, 0], buttons };
    const gamepads = navigator.getGamepads;
    const hasFocus = document.hasFocus;
    let active = true;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => active ? [pad] : [] });
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true });
    let mode = 'plane';
    const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try {
      installGamepad(input, () => mode);
      buttons[0].pressed = buttons[4].pressed = true;
      buttons[6].value = 0.6;
      buttons[7].value = 0.8;
      await tick();
      const plane = input.isDown('Space') && input.isDown('KeyQ') && input.value('KeyX') === 0.6
        && input.value('ShiftLeft') === 0.8 && input.value('KeyW') > 0;
      mode = 'bmx';
      await tick();
      const bmx = !input.isDown('KeyQ') && input.isDown('KeyR') && input.isDown('Space');
      mode = 'foot';
      await tick();
      const foot = !input.isDown('KeyR') && input.isDown('Space');
      window.dispatchEvent(new Event('blur'));
      const blur = !input.isDown('Space') && !input.pressed('Space')
        && input.takeEdges('Space').at(-1) === 'cancel';
      return { keyboardPress, keyboardEdges, plane, bmx, foot, blur };
    } finally {
      active = false;
      await tick();
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: gamepads });
      Object.defineProperty(document, 'hasFocus', { configurable: true, value: hasFocus });
    }
  });
  assert.deepEqual(controls, { keyboardPress: true, keyboardEdges: ['press', 'release'],
    plane: true, bmx: true, foot: true, blur: true });
  // Ani ruční save volání ani odchod na titul nesmí změnit bajty civilního slotu.
  const saveAfter = await page.evaluate(() => { window.game.save(true); return localStorage.getItem('prague-life-save'); });
  assert.equal(saveAfter, 'G66 ordinary save sentinel');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#pause:not(.hidden)');
  await page.locator('#pause [data-act="title"]').click();
  await page.waitForFunction(() => location.search.includes('title=1') && !location.search.includes('heroTrial=1'));
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  assert.equal(await page.evaluate(() => localStorage.getItem('prague-life-save')), 'G66 ordinary save sentinel');
  await startGame(page, { force: true, timeout: 180_000 }); // poškozený sentinel se spustí jako běžná hra bez zápisu
  await waitGameProgress(page, { timeout: 180_000 });
  await page.waitForFunction(() => window.game?.started && window.game.heroTrial === false,
    null, { timeout: 180_000 });
  assert.equal(await page.evaluate(() => localStorage.getItem('prague-life-save')), 'G66 ordinary save sentinel');
  const ordinaryTiming = await page.evaluate(async () => {
    const rig = window.game.rig, original = rig.update, times = [];
    rig.update = function (...args) { const start = performance.now();
      try { return original.apply(this, args); } finally { times.push(performance.now() - start); } };
    await window.game.waitSim(3);
    times.sort((a, b) => a - b);
    return { count: times.length, mean: times.reduce((a, b) => a + b, 0) / times.length,
      p95: times[Math.ceil(times.length * 0.95) - 1], max: times.at(-1) };
  });
  console.log('Čas kamery běžné postavy (ms):', JSON.stringify(ordinaryTiming));
  assert.ok(timing.mean <= 1.5 && timing.p95 <= 4 && timing.max <= 6, `rozpočet kamery: ${JSON.stringify(timing)}`);
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log(`✓ Pérák: skok přes ulici širokou ${route.gap.toFixed(1)} m, IPR střechy, tlumený dopad, plachtění a návrat (${engine})`);
} finally {
  await browser.close();
}
