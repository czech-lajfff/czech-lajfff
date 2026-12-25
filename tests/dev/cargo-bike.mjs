// Cargo bike model, depot fleet, riding profile and compatibility with Courier / Navigation.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 1100, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.roads.graph && window.game.places.doors.length > 10, null, { timeout: 180000 });
  await clearWeather(page);

  const kind = process.env.CARGO_BIKE_KIND ?? 'cargoBike';
  const latitude = Number(process.env.CARGO_BIKE_LAT ?? 50.09099);
  const longitude = Number(process.env.CARGO_BIKE_LON ?? 14.4373);
  const result = await page.evaluate(async ({ kind, visualOnly, latitude, longitude }) => {
    const g = window.game;
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const { toLocal } = await import('/src/geo/proj.ts');
    const [x, z] = toLocal(latitude, longitude);
    const bike = kind === 'cargoBike'
      ? g.vehicles.vehicles.find(v => v.kind === 'cargoBike' && v.depot === 'florenc')
      : new Vehicle('ebike', x, z, 0, '#65745e', true);
    if (!bike) throw Error('Chybí nákladní elektrokolo ve florentském depu');
    if (kind !== 'cargoBike') g.vehicles.addVehicle(bike);
    bike.setDetailed(true);
    const body = bike.model.root.children.find(o => o.type === 'Mesh' && o.name !== 'proxy');
    if (!body) throw Error('Model kola nemá tělo');
    const THREE = await import('/node_modules/three/build/three.module.js');
    const bounds = new THREE.Box3().setFromObject(bike.model.root);

    if (kind === 'cargoBike' && !visualOnly) {
      const depots = g.vehicles.vehicles.filter(v => v.kind === 'cargoBike');
      if (depots.length !== 2 || depots.map(v => v.depot).sort().join(',') !== 'andel,florenc')
        throw Error('Flotila musí mít jedno obecné kolo v každém ze dvou pražských mikrodep');
      if (bike.spec.maxSpeed * 3.6 > 25.01 || bike.spec.accel >= 3.2 || bike.spec.wheelbase < 2)
        throw Error('Nákladní kolo nemá pomalejší, delší jízdní profil');
      if (bike.spec.fee !== 0 || bike.model.wheels.length !== 2)
        throw Error('Pracovní kolo musí být bez půjčovného a dvoukolové');
      if (!g.roads.graph.nearest(bike.pos.x, bike.pos.z, 'bike', 50))
        throw Error('Depo není dostupné cyklistickým grafem');
      const app = g.phone.extraApps.find(a => a.id === 'courier');
      const appView = app?.open();
      if (!appView?.[1].includes('ap:courier:cargoBike'))
        throw Error('Aplikace Kurýr nenabízí navigaci ke služebnímu kolu');
      app.act('ap:courier:cargoBike');
      if (!g.maps.waypoint?.label.includes('Těšnov'))
        throw Error('Navigace neukazuje na cyklodepo Těšnov');
      g.maps.waypoint = null;

      g.player.spawn(bike.pos.x, bike.pos.z, 0, bike.pos.y + 1);
      g.vehicles.enter(bike);
      if (g.vehicles.current !== bike || g.roads.nav.currentMode() !== 'bike')
        throw Error('Nástup nezapnul jízdní režim a cyklistickou navigaci');
      const c = g.roads.courier, p = bike.pos;
      c.accept({
        id: 88001,
        shop: { x: p.x, z: p.z, label: 'Výdej' },
        drop: { x: p.x + 450, z: p.z + 180, label: 'Testovací dveře' },
        extra: [{ x: p.x + 540, z: p.z + 260, label: 'Další dveře' }],
        groceries: false,
      });
      if (!c.order || g.missions.current?.kind !== 'courier')
        throw Error('Nákladní kolo nelze použít v kurýrní směně');
      g.missions.cancel(g.missions.current.id);
      if (c.order || g.missions.current) throw Error('Zrušení testovací směny neuklidilo stav');
    }

    // Stejná kamera a stejná souřadnice pro kontrolní snímek běžného kola a cargo modelu.
    g.player.spawn(bike.pos.x - 3, bike.pos.z - 1, 0, bike.pos.y + 1);
    g.vehicles.enter(bike);
    g.rig.update = () => {
      g.camera.position.set(bike.pos.x + 3.7, bike.pos.y + 2.0, bike.pos.z + 3.8);
      g.camera.lookAt(bike.pos.x, bike.pos.y + 0.75, bike.pos.z);
    };
    document.querySelectorAll('#hud,#minimap,.hud,#navigation-panel').forEach(e => e.style.visibility = 'hidden');
    await g.waitSim(0.7);
    return {
      kind,
      depot: bike.depot ?? null,
      maxSpeed: bike.spec.maxSpeed,
      acceleration: bike.spec.accel,
      wheelbase: bike.spec.wheelbase,
      dimensions: [bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z],
      meshes: bike.model.root.children.filter(o => o.type === 'Mesh' && o.visible).length,
      wheels: bike.model.wheels.length,
    };
  }, { kind, visualOnly: process.env.CARGO_BIKE_VISUAL_ONLY === '1', latitude, longitude });

  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 250) && !g.world.lodPending && !g.world.pendingApply;
  }, null, { timeout: 120000 });
  await page.waitForTimeout(500);
  if (process.env.CARGO_BIKE_SHOT) await page.screenshot({ path: process.env.CARGO_BIKE_SHOT });
  if (kind === 'cargoBike' && process.env.CARGO_BIKE_VISUAL_ONLY !== '1') {
    assert.equal(result.depot, 'florenc');
    assert.equal(result.wheels, 2);
    assert.ok(result.dimensions[2] > 2.5 && result.dimensions[2] < 3.2, JSON.stringify(result));
    assert.ok(result.meshes <= 4, JSON.stringify(result));
  }
  assert.deepEqual(errors, []);
  console.log('Nákladní kolo:', result);
} finally {
  await b.close();
}
