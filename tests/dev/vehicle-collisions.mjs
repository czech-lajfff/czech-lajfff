// Vehicle collision acceptance: live VehicleManager against a visible wall, a parked car, and a narrow post.
// Uses only synthetic test geometry; no Prague objects are modified or written to the game data.
// Usage: GAME_URL=http://localhost:5173/ node tests/dev/vehicle-collisions.mjs [--out=dir] [--shots-only]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const arg = (key) => process.argv.find((value) => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const out = arg('out') ?? 'test-results/vehicle-collisions';
const shotsOnly = process.argv.includes('--shots-only');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
const fail = [];
const check = (condition, message) => {
  console.log(`${condition ? '✔' : '✘'} ${message}`);
  if (!condition) fail.push(message);
};

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
await startGame(page);
await page.waitForFunction(() => window.game && window.game.world.isAreaLoaded(0, 0, 300), null, { timeout: 120_000 });
await page.evaluate(() => {
  const game = window.game;
  game.time.setDate(2026, 6, 15); game.time.seconds = 12 * 3600;
  game.city.weather.force('clear', 48, true);
  game.stepFrame(33);
  document.querySelectorAll('#hud, #minimap, .hud').forEach(element => { element.style.visibility = 'hidden'; });
});

const setup = await page.evaluate(async ({ shotsOnly }) => {
  const game = window.game;
  if (!shotsOnly) {
    const segmentsNear = game.collision.vehicleSegmentsNear.bind(game.collision);
    game.collision.vehicleSegmentsNear = (x, z, radius, y, height) => segmentsNear(x, z, radius, y, height).filter(segment => segment.id <= -991);
    const testObstacles = [];
    game.collision.vehicleObstaclesNear = (x, z, radius, y, height) => testObstacles.filter(obstacle =>
      Math.abs(obstacle.x - x) <= radius + obstacle.radius && Math.abs(obstacle.z - z) <= radius + obstacle.radius &&
      y + height > obstacle.base && y < obstacle.top);
    window.__vehicleTestObstacles = testObstacles;
  }
  const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const THREE = await import('/node_modules/three/build/three.module.js');
  const car = new Vehicle('car', 0, 0, 0, '#3279a6', false, 'hatchback');
  game.vehicles.addVehicle(car);
  car.heading = 0;
  game.vehicles.current = car;
  car.occupied = true;
  game.player.mode = 'vehicle';
  game.player.setVisible(false);
  game.player.spawn(car.pos.x, car.pos.z, car.heading);
  game.rig.setMode(8, 2.1, false);
  game.rig.yaw = 0.55; game.rig.pitch = 0.16;
  game.rig.target.set(car.pos.x, car.pos.y + 0.65, car.pos.z); game.rig.snap();

  const wallZ = car.pos.z + 2.55;
  game.collision.addSegs('dev:vehicle-collision-wall', [{
    ax: car.pos.x - 4, az: wallZ, bx: car.pos.x + 4, bz: wallZ,
    base: car.pos.y, top: car.pos.y + 3.4, id: -991,
  }]);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 3.4, 0.12), new THREE.MeshStandardMaterial({ color: '#b04d3c', roughness: 0.85 }));
  wall.name = 'dev:vehicle-collision-wall';
  wall.position.set(car.pos.x, car.pos.y + 1.7, wallZ);
  wall.castShadow = false; wall.receiveShadow = true;
  game.scene.add(wall);
  window.__vehicleCollision = { car, wall, wallZ, Vehicle, THREE };
  game.stepFrame(33);
  return { x: car.pos.x, z: car.pos.z, wallZ, half: car.carSpec.capsuleHalf, radius: car.carSpec.capsuleRadius,
    drawCalls: game.renderer.info.render.calls };
}, { shotsOnly });

await page.screenshot({ path: `${out}/before.png` });
const wallResult = await page.evaluate(() => {
  const game = window.game, { car, wallZ } = window.__vehicleCollision;
  const impacts = [];
  game.vehicles.onImpact.push((vehicle, speed, property, detail) => { if (vehicle === car) impacts.push({ speed, property, detail }); });
  const incoming = 18;
  car.speed = incoming;
  game.vehicles.drive(car, 0.14, false);
  const result = {
    x: car.pos.x, z: car.pos.z, speed: car.speed, heading: car.heading, wallZ,
    half: car.carSpec.capsuleHalf, radius: car.carSpec.capsuleRadius,
    impact: impacts.at(-1) ?? null,
    api: typeof game.collision.vehicleSegmentsNear === 'function' && typeof game.collision.vehicleObstaclesNear === 'function',
  };
  car.speed = 0;
  game.rig.target.set(car.pos.x, car.pos.y + 0.65, car.pos.z); game.rig.snap();
  game.stepFrame(33);
  // střepy po nárazu (#966) jsou jediné volání navíc, do kolizí se nepočítají
  result.debris = game.scene.getObjectByName('car-crash-debris')?.visible ? 1 : 0;
  result.drawCalls = game.renderer.info.render.calls;
  return result;
});
await page.screenshot({ path: `${out}/after.png` });
console.log(`čelní náraz: ${JSON.stringify(wallResult)}`);

if (!shotsOnly) {
  check(wallResult.api, 'VehicleManager používá oddělené dotazy na stěny a vozidlové překážky');
  check(wallResult.z + Math.cos(wallResult.heading) * (wallResult.half + wallResult.radius) <= wallResult.wallZ + 0.05,
    'čelo zůstalo před zdí s průnikem nejvýše 5 cm');
  check(wallResult.impact?.detail?.force > 0 && Math.abs(wallResult.impact.detail.normal.z) > 0.8,
    'událost poškození nese místo, normálu a sílu nárazu');
  check(wallResult.drawCalls - wallResult.debris === setup.drawCalls, `kolize nepřidá vykreslovací volání (${setup.drawCalls} → ${wallResult.drawCalls}, z toho střepy ${wallResult.debris})`);

  const vehicleResults = await page.evaluate(async () => {
    const game = window.game, { car, Vehicle } = window.__vehicleCollision;
    const wallKey = 'dev:vehicle-collision-wall';
    game.collision.removeTile(wallKey);
    const origin = { x: car.pos.x, z: car.pos.z + 12 };
    car.pos.set(origin.x, car.pos.y, origin.z); car.heading = 0; car.speed = 0; game.vehicles.place(car);

    // A parked van is another vehicle even after StreetParking releases its original OSM slot.
    const van = new Vehicle('van', origin.x, origin.z + 5.2, 0, '#7f9b61');
    game.vehicles.addVehicle(van);
    van.pos.set(origin.x, car.pos.y, origin.z + 5.2); van.heading = 0; game.vehicles.place(van);
    car.speed = 16;
    game.vehicles.drive(car, 0.2, false);
    const carVehicle = {
      overlap: Math.max(0, car.carSpec.capsuleHalf + car.carSpec.capsuleRadius + van.carSpec.capsuleHalf + van.carSpec.capsuleRadius -
        Math.hypot(car.pos.x - van.pos.x, car.pos.z - van.pos.z)),
      carZ: car.pos.z, vanZ: van.pos.z, moved: Math.abs(van.pos.z - (origin.z + 5.2)),
    };
    car.speed = van.speed = 0;
    game.vehicles.removeVehicle(van);

    // A lamp uses the vehicle-only index; the pedestrian-sized world resolve remains unaffected.
    const bikeStart = { x: car.home.x, z: car.home.z };
    const bike = new Vehicle('ebike', bikeStart.x, bikeStart.z, 0, '#5d9c72');
    game.vehicles.addVehicle(bike);
    bike.pos.set(bikeStart.x, game.collision.groundAt(bikeStart.x, bikeStart.z, 1e9).y, bikeStart.z);
    bike.heading = 0; game.vehicles.place(bike);
    const post = { x: bike.pos.x, z: bike.pos.z + 1.2, radius: 0.16, base: bike.pos.y, top: bike.pos.y + 2.2 };
    window.__vehicleTestObstacles.push(post);
    game.collision.addVehicleObstacles('dev:vehicle-collision-lamp', [post]);
    const lampQuery = game.collision.vehicleObstaclesNear(post.x, post.z, 0.5, bike.pos.y, 1.5).length;
    const pedestrianHit = game.collision.resolve(post.x, post.z, 0.05, bike.pos.y, 1).hit;
    const groundAt = game.collision.groundAt.bind(game.collision);
    game.collision.groundAt = (x, z, hint = Infinity) => {
      const ground = groundAt(x, z, hint);
      return Math.hypot(x - bike.pos.x, z - bike.pos.z) <= 4
        ? { ...ground, y: bike.pos.y, level: bike.pos.y, water: false }
        : ground;
    };
    bike.speed = 4.5;
    game.vehicles.drive(bike, 0.18, false);
    game.collision.groundAt = groundAt;
    const bikeResult = {
      bikeZ: bike.pos.z, postZ: post.z, half: Math.max(0.08, 0.95 / 2 - 0.31), radius: 0.31,
      startZ: bikeStart.z,
      clear: bike.pos.z + Math.max(0.08, 0.95 / 2 - 0.31) + 0.31 <= post.z + 0.05,
      lampQuery, pedestrianHit, speed: bike.speed, y: bike.pos.y,
    };
    game.collision.removeVehicleObstacles('dev:vehicle-collision-lamp');
    window.__vehicleTestObstacles.splice(window.__vehicleTestObstacles.indexOf(post), 1);
    game.vehicles.removeVehicle(bike);

    // Reverse: movement is negative along +z, so the back end must stop before a wall behind it.
    car.pos.set(origin.x + 16, car.pos.y, origin.z); car.heading = 0; game.vehicles.place(car);
    const backWall = car.pos.z - 2.55;
    game.collision.addSegs('dev:vehicle-collision-reverse', [{
      ax: car.pos.x - 4, az: backWall, bx: car.pos.x + 4, bz: backWall,
      base: car.pos.y, top: car.pos.y + 3.4, id: -992,
    }]);
    car.speed = -18; game.vehicles.drive(car, 0.14, false);
    const reverse = { z: car.pos.z, backWall, half: car.carSpec.capsuleHalf, radius: car.carSpec.capsuleRadius };
    game.collision.removeTile('dev:vehicle-collision-reverse');
    car.speed = 0;

    // A vehicle born in a tree/post is moved to a free point; an already trapped one is pushed out safely.
    const spawn = { x: origin.x + 40, z: origin.z + 30 }, spawnY = car.pos.y;
    const blocker = { x: spawn.x, z: spawn.z, radius: 0.42, base: spawnY, top: spawnY + 2.2 };
    window.__vehicleTestObstacles.push(blocker);
    game.collision.addVehicleObstacles('dev:vehicle-collision-spawn', [blocker]);
    const spawned = new Vehicle('van', spawn.x, spawn.z, 0, '#667e91');
    game.vehicles.addVehicle(spawned);
    const { resolveCapsule } = await import('/src/vehicles/vehicleCollision.ts');
    const spawnShape = { x: spawned.pos.x, z: spawned.pos.z, heading: spawned.heading,
      halfLength: spawned.carSpec.capsuleHalf, radius: spawned.carSpec.capsuleRadius,
      base: spawned.pos.y + 0.12, height: spawned.carSpec.height };
    const spawnResolved = resolveCapsule(spawnShape, [], [blocker]);
    const spawnCheck = { moved: Math.hypot(spawned.pos.x - spawn.x, spawned.pos.z - spawn.z), clear: !spawnResolved.hit };
    car.pos.set(spawn.x, spawned.pos.y, spawn.z); car.heading = 0; car.speed = 0; game.vehicles.place(car);
    const stuckAt = { x: car.pos.x, z: car.pos.z };
    const terrainAt = game.collision.groundAt.bind(game.collision);
    game.collision.groundAt = (x, z, hint = Infinity) => {
      const ground = terrainAt(x, z, hint);
      return Math.hypot(x - spawn.x, z - spawn.z) < 10
        ? { ...ground, y: spawnY, level: spawnY, water: false }
        : ground;
    };
    game.vehicles.drive(car, 0.05, false);
    game.collision.groundAt = terrainAt;
    const released = Math.hypot(car.pos.x - stuckAt.x, car.pos.z - stuckAt.z) > 0.5;
    game.vehicles.removeVehicle(spawned);
    game.collision.removeVehicleObstacles('dev:vehicle-collision-spawn');
    window.__vehicleTestObstacles.splice(window.__vehicleTestObstacles.indexOf(blocker), 1);
    return { carVehicle, bikeResult, reverse, spawnCheck, released };
  });
  console.log(`ostatní situace: ${JSON.stringify(vehicleResults)}`);
  check(vehicleResults.carVehicle.overlap <= 0.05, 'osobní auto se nepřekrývá s odstavenou dodávkou o více než 5 cm');
  check(vehicleResults.carVehicle.moved > 0.01, 'lehčí stojící vozidlo se při střetu odsune');
  check(vehicleResults.bikeResult.clear, 'kolo zastaví před úzkým sloupkem');
  check(vehicleResults.bikeResult.bikeZ > vehicleResults.bikeResult.startZ + 0.3, 'kolo se skutečně přiblížilo ke sloupku před zastavením');
  check(vehicleResults.bikeResult.lampQuery > 0, 'sloupek je v indexu pro vozidla');
  check(vehicleResults.bikeResult.pedestrianHit === false, 'vozidlový sloupek nemění pěší kolize');
  check(vehicleResults.reverse.z - (vehicleResults.reverse.half + vehicleResults.reverse.radius) >= vehicleResults.reverse.backWall - 0.05,
    'couvající vůz zůstane obrysem před zdí');
  check(vehicleResults.spawnCheck.moved > 1 && vehicleResults.spawnCheck.clear, 'nový vůz se vytvoří mimo sloupek');
  check(vehicleResults.released, 'zaklíněný vůz se pomalu uvolní z úzké překážky');
}

await page.evaluate(() => {
  const { wall } = window.__vehicleCollision;
  window.game.scene.remove(wall); wall.geometry.dispose(); wall.material.dispose();
  window.game.collision.removeTile('dev:vehicle-collision-wall');
});
if (errors.length) {
  console.error('chyby konzole:\n  ' + errors.join('\n  '));
  fail.push('chyby v konzoli');
} else console.log('bez chyb v konzoli');
await browser.close();
if (fail.length) process.exitCode = 1;
