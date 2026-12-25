// Capture identical 8-frame motion sequences on base and candidate builds.
// Every image is 0.15 s of simulated vehicle motion after the previous image.
// Usage: GAME_URL=http://localhost:5173/ node tests/dev/vehicle-collision-sequences.mjs --out=directory --prefix=po
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const arg = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const out = arg('out') ?? 'test-results/vehicle-collision-sequences';
const prefix = arg('prefix') ?? 'po';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
await startGame(page);
await page.waitForFunction(() => window.game && window.game.world.isAreaLoaded(0, 0, 300), null, { timeout: 120_000 });

await page.evaluate(async () => {
  const game = window.game;
  const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const THREE = await import('/node_modules/three/build/three.module.js');
  game.time.setDate(2026, 6, 15); game.time.seconds = 12 * 3600;
  game.city.weather.force('clear', 48, true);
  game.stepFrame(33); // Stop the realtime loop; the following frames are deterministic.
  document.querySelectorAll('#hud, #minimap, .hud').forEach(element => { element.style.visibility = 'hidden'; });
  const testSegments = [], testObstacles = [];
  game.collision.resolve = (x, z, radius, y, height = 1.8) => {
    let px = x, pz = z, hit = false, nx = 0, nz = 0;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const segment of testSegments) {
        if (y > segment.top - 0.2 || y + height < segment.base) continue;
        const dx = segment.bx - segment.ax, dz = segment.bz - segment.az;
        const t = Math.max(0, Math.min(1, ((px - segment.ax) * dx + (pz - segment.az) * dz) / (dx * dx + dz * dz || 1)));
        const ox = px - segment.ax - dx * t, oz = pz - segment.az - dz * t, distance = Math.hypot(ox, oz);
        if (distance >= radius || distance < 1e-8) continue;
        nx = ox / distance; nz = oz / distance;
        px += nx * (radius - distance); pz += nz * (radius - distance);
        hit = moved = true;
      }
      if (!moved) break;
    }
    return { x: px, z: pz, hit, nx, nz };
  };
  if (typeof game.collision.vehicleSegmentsNear === 'function') {
    const segmentsNear = game.collision.vehicleSegmentsNear.bind(game.collision);
    game.collision.vehicleSegmentsNear = (x, z, radius, y, height) => segmentsNear(x, z, radius, y, height).filter(segment => segment.id <= -991);
    game.collision.vehicleObstaclesNear = (x, z, radius, y, height) => testObstacles.filter(obstacle =>
      Math.abs(obstacle.x - x) <= radius + obstacle.radius && Math.abs(obstacle.z - z) <= radius + obstacle.radius &&
      y + height > obstacle.base && y < obstacle.top);
  }
  window.__vehicleSequence = { Vehicle, THREE, testSegments, testObstacles, meshes: [], key: '', current: null,
    realGroundAt: game.collision.groundAt.bind(game.collision), testY: game.collision.groundAt(0, 0, 1e9).y };
  return { y: window.__vehicleSequence.testY };
});

const scenarios = [
  ['lampa-auto', 'car', 'lamp'], ['zaparkovany-auto', 'car', 'parked'], ['stojici-auto', 'car', 'vehicle'],
  ['zed-sikmo-auto', 'car', 'angled'], ['roh-domu-auto', 'car', 'corner'],
  ['lampa-kolo', 'ebike', 'lamp'], ['zaparkovany-kolo', 'ebike', 'parked'], ['stojici-kolo', 'ebike', 'vehicle'],
  ['zed-sikmo-kolo', 'ebike', 'angled'], ['roh-domu-kolo', 'ebike', 'corner'],
];

for (const [name, kind, obstacleKind] of scenarios) {
  await page.evaluate(async ({ kind, obstacleKind }) => {
    const game = window.game, q = window.__vehicleSequence, { Vehicle, THREE } = q;
    if (q.stopped) { game.vehicles.removeVehicle(q.stopped); q.stopped = null; }
    const previous = game.vehicles.current;
    if (previous) { game.vehicles.current = null; previous.occupied = false; game.vehicles.removeVehicle(previous); }
    if (q.key) game.collision.removeTile(q.key);
    for (const mesh of q.meshes) { game.scene.remove(mesh); mesh.geometry.dispose(); for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose(); }
    q.meshes.length = 0; q.testSegments.length = 0; q.testObstacles.length = 0;
    game.collision.groundAt = (px, pz, hint = Infinity) => {
      const ground = q.realGroundAt(px, pz, hint);
      return Math.hypot(px, pz) <= 12 ? { ...ground, y: q.testY, level: q.testY, water: false } : ground;
    };
    q.key = `dev:sequence:${kind}:${obstacleKind}`;

    const y = q.testY, x = 0, z = 0, isBike = kind === 'ebike';
    const obstacleZ = obstacleKind === 'lamp' ? (isBike ? 1.2 : 2.55)
      : obstacleKind === 'parked' ? (isBike ? 3.8 : 5.0)
      : obstacleKind === 'vehicle' ? (isBike ? 3.8 : 5.0) : 2.8;
    const v = new Vehicle(kind, x, z, 0, isBike ? '#4b946f' : '#3279a6', false, isBike ? undefined : 'hatchback');
    game.vehicles.addVehicle(v);
    v.pos.set(x, y, z); v.heading = 0; v.speed = isBike ? 4.5 : 8.5; v.setDetailed(true); game.vehicles.place(v);
    v.occupied = true; game.vehicles.current = v;
    game.player.mode = 'vehicle'; game.player.setVisible(isBike); game.player.spawn(x, z, 0);
    game.rig.setMode(8, 2.1, false);

    const meshes = q.meshes;
    const addBox = (width, height, depth, cx, cy, cz, color, heading = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshStandardMaterial({ color, roughness: 0.86 }));
      mesh.position.set(cx, cy, cz); mesh.rotation.y = -heading; mesh.castShadow = false; mesh.receiveShadow = true;
      game.scene.add(mesh); meshes.push(mesh); return mesh;
    };
    const segment = (ax, az, bx, bz, base, top) => ({ ax, az, bx, bz, base, top, id: -991 });
    const addWall = (a, b, thickness = 0.14, color = '#b04d3c') => {
      q.testSegments.push(segment(a[0], a[1], b[0], b[1], y, y + 3));
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz), heading = Math.atan2(dz, dx);
      addBox(length, 3, thickness, (a[0] + b[0]) / 2, y + 1.5, (a[1] + b[1]) / 2, color, heading);
    };
    const addCarOutline = (cx, cz, halfWidth, halfLength) => {
      const corners = [[cx - halfWidth, cz - halfLength], [cx + halfWidth, cz - halfLength],
        [cx + halfWidth, cz + halfLength], [cx - halfWidth, cz + halfLength]];
      for (let i = 0; i < 4; i++) q.testSegments.push(segment(
        corners[i][0], corners[i][1], corners[(i + 1) % 4][0], corners[(i + 1) % 4][1], y, y + 1.7));
    };
    if (obstacleKind === 'lamp') {
      q.testObstacles.push({ x, z: obstacleZ, radius: 0.16, base: y, top: y + 2.3 });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 2.3, 8), new THREE.MeshStandardMaterial({ color: '#242623', roughness: 0.65 }));
      pole.position.set(x, y + 1.15, obstacleZ); pole.castShadow = false; game.scene.add(pole); meshes.push(pole);
    } else if (obstacleKind === 'parked') {
      const hx = isBike ? 0.92 : 0.91, hz = isBike ? 2.35 : 2.1;
      addCarOutline(x, obstacleZ, hx, hz);
      addBox(hx * 2, 0.8, hz * 2, x, y + 0.68, obstacleZ, '#79838b');
      addBox(hx * 1.72, 0.76, hz * 0.95, x, y + 1.32, obstacleZ - 0.15, '#4b5961');
    } else if (obstacleKind === 'vehicle') {
      const stopped = new Vehicle('van', x, obstacleZ, 0, '#9b7c54');
      game.vehicles.addVehicle(stopped);
      stopped.pos.set(x, y, obstacleZ); stopped.heading = 0; stopped.speed = 0; stopped.setDetailed(true); game.vehicles.place(stopped);
      q.stopped = stopped;
    } else if (obstacleKind === 'angled') {
      const angle = Math.PI / 5, length = 9;
      const dx = Math.cos(angle) * length / 2, dz = Math.sin(angle) * length / 2;
      addWall([-dx, obstacleZ - dz], [dx, obstacleZ + dz], 0.14, '#aa4737');
    } else {
      addWall([-3.5, obstacleZ], [1.4, obstacleZ], 0.14, '#bd7154');
      addWall([1.4, obstacleZ], [1.4, obstacleZ + 5.2], 0.14, '#a95845');
    }
    game.collision.addSegs(q.key, q.testSegments);
    q.current = v; q.kind = kind; q.origin = { x, y, z }; q.camera = { x: x + 7, y: y + 5.1, z: z - 7, lookX: x, lookY: y + 0.8, lookZ: z + 1.8 };
    v.speed = isBike ? 4.5 : 8.5;
  }, { kind, obstacleKind });

  for (let frame = 0; frame < 8; frame++) {
    if (frame > 0) await page.evaluate(() => {
      const game = window.game, q = window.__vehicleSequence;
      game.vehicles.drive(q.current, 0.15, false);
      game.time.advance(0.15);
      const c = q.camera;
      game.camera.position.set(c.x, c.y, c.z); game.camera.lookAt(c.lookX, c.lookY, c.lookZ);
      game.renderer.render(game.scene, game.camera);
    });
    else await page.evaluate(() => {
      const game = window.game, c = window.__vehicleSequence.camera;
      game.camera.position.set(c.x, c.y, c.z); game.camera.lookAt(c.lookX, c.lookY, c.lookZ);
      game.renderer.render(game.scene, game.camera);
    });
    await page.screenshot({ path: `${out}/${prefix}-${name}-${String(frame + 1).padStart(2, '0')}.png` });
  }
}

if (errors.length) {
  console.error('chyby konzole:\n  ' + errors.join('\n  '));
  process.exitCode = 1;
} else console.log(`bez chyb v konzoli; ${scenarios.length} sekvencí × 8 snímků, krok 0,15 s`);
await browser.close();
