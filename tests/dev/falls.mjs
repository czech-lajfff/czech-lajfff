// Řízené seskoky na rovnou plochu, bez proměnlivého FPS a počasí.
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL('/zkouska-pohybu', process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.route(url.href, r => r.fulfill({ contentType: 'text/html', body: '<link rel="icon" href="data:,">' }));
  await page.goto(url.href);
  await checkRenderer(page);

  const result = await page.evaluate(async () => {
    const { Player } = await import('/src/player/Player.ts');
    const { Collision } = await import('/src/world/Collision.ts');
    const c = new Collision({ bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
      heightAt: () => 0, water: { pool: () => 0 } }, { walls: [], deckAt: () => null });
    let walk = false, jump = false;
    const p = new Player({ axis: a => +(walk && a === 'KeyS'), isDown: k => (walk && k === 'ShiftLeft') || (jump && k === 'Space'),
      pressed: () => jump }, c);
    const tick = () => p.update(1/60, 0);
    // Kapesní interiér nemá venkovní sondy říms. Stisk i držení mezerníku stále fungují.
    const { InteriorCollision } = await import('/src/interiors/Interiors.ts');
    p.collision = new InteriorCollision({x0:-4,x1:4,z0:-4,z1:4},[]);
    p.spawn(0,0); jump = true; tick(); tick(); jump = false;
    if (p.onGround) throw new Error('Skok v interiéru se nespustil');
    p.collision = c;
    const drops = [0.7, 2, 5].map(height => {
      p.spawn(0,0); p.pos.y += height; p.onGround = false;
      for (let i=0; i<120 && !p.onGround; i++) tick();
      return p.moveState;
    });
    walk = true;
    for (let i=0; i<90; i++) tick();
    jump = true; tick(); jump = false;
    const hurt = [p.moveState,p.speed,p.onGround];
    for (let i=0; i<150; i++) tick();
    const healed = p.moveState; jump = true; tick(); jump = false;
    const jumped = !p.onGround;
    const samples = [];
    for (let i=0; i<100; i++) {
      const t = performance.now();
      for (let n=0; n<50; n++) tick();
      samples.push((performance.now()-t)/50);
    }
    const THREE = await import('/node_modules/three/build/three.module.js');
    const {PhysicsProps} = await import('/src/physics/PhysicsProps.ts');
    const phys = new PhysicsProps({player:p, collision:c, camera:new THREE.PerspectiveCamera(), scene:new THREE.Scene(),
      world:{onTileLoaded:[],onTileUnloaded:[],forEachTile() {}}}, {current:null});
    c.addSeg({ax:-2,az:.48,bx:2,bz:.48,base:0,top:2,id:-1});
    await (phys.loadAfterFrame ?? phys.preload).call(phys);
    walk = false;
    const trials = [];
    for (const bike of [false,true]) {
      p.spawn(0,0);
      if (bike) {
        const {Vehicle,VehicleManager} = await import('/src/vehicles/Vehicles.ts');
        const v = new Vehicle('ebike',0,0,0,'#274255');
        v.speed = 7; v.occupied = true;
        const impacts = [];
        const manager = Object.assign(Object.create(VehicleManager.prototype), {
          grip: 1, surfaceGrip: 1, gravity: 9.81, current: v, vehicles: [v], bores: [], onExit: [], licenseBanActive: () => false,
          onImpact: [(vehicle, speed) => impacts.push({ vehicle, speed })],
          ctx: { input: p.input, player: p, collision: c,
            audio: { crash() {}, stopPlayerSiren() {} }, rig: { setMode() {} } },
        });
        p.mode = 'vehicle'; p.avatar.root.position.y = v.spec.seatY;
        p.avatar.animate(1/60,7,'bike');
        manager.drive(v,1/60);
        if (impacts.length !== 1 || impacts[0].vehicle !== v || !(impacts[0].speed >= 6))
          throw new Error('Náraz kola musí být nahlášen právě jednou před vystoupením');
        if (manager.current || v.occupied || p.mode !== 'foot') throw new Error('Náraz neuvolnil kolo');
      }
      else { p.pos.y += 6; p.onGround = false; }
      const cpu = [];
      let count = 0, joints = 0;
      for (let i=0; i<360; i++) {
        const t = performance.now();
        if (!bike || i > 0) tick(); // drive proběhl až po pěším kroku tohoto snímku
        phys.update(1/60);
        if (p.ragdollActive) {
          cpu.push(performance.now()-t);
          count = phys.fall.bodies.length;
          joints = phys.world.impulseJoints.len();
        }
      }
      trials.push({count,joints,after:phys.world.impulseJoints.len(),state:p.moveState,
        x:p.pos.x,y:p.pos.y,z:p.pos.z, cpuP95:cpu.sort((a,b)=>a-b)[Math.floor(cpu.length*.95)]});
    }
    return {trials,drops, hurt, healed, jumped, cpuMs: samples.sort((a,b)=>a-b)[94]};
  });
  console.log(result);
  assert.deepEqual(result.drops, ['stagger','roll','hardLand']);
  assert(result.hurt[0] === 'walk' && result.hurt[1] < 2 && result.hurt[2]);
  assert.equal(result.healed,'run');
  assert(result.jumped);
  for (const trial of result.trials) {
    assert.deepEqual([trial.count,trial.joints,trial.after,trial.state],[14,13,0,'idle']);
    assert(Number.isFinite(trial.x + trial.z) && Math.abs(trial.y) < .1);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
