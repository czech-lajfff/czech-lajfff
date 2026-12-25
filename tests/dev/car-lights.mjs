// Mánesova: stejný vůz, hodina a počasí v obou revizích. --reference vynechá nové aserce.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const ref = process.argv.includes('--reference'), out = process.env.CAR_LIGHT_SHOTS ?? 'test-results/car-lights';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 540 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026,6,15); g.time.seconds = 13*3600; g.time.paused = true;
    g.city.weather.force('clear',999,true);
    g.player.spawn(1471,1080,0);
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
  });
  await page.waitForFunction(() => window.game.world.missingAround(1471,1080).missing === 0, null, {timeout:180000});
  await page.evaluate(() => {
    const g = window.game, vm = g.vehicles, V = vm.vehicles[0].constructor;
    const gr = g.roads.graph, pt = {x:0,z:0,h:0};
    const edges = gr.edgesNear(1471,1080,100,e => (gr.d.edges.flags[e]&1) && gr.d.edges.len[e]>28);
    function distance(e) { gr.pointAt(e,gr.d.edges.len[e]/2,pt); return Math.hypot(pt.x-1471,pt.z-1080); }
    const e = edges.sort((a,b) => distance(a)-distance(b) || a-b)[0];
    gr.pointAt(e,gr.d.edges.len[e]/2,pt);
    const v = new V('car',pt.x,pt.z,pt.h,'#356f95',true,'estate');
    vm.addVehicle(v); v.paid = true; vm.enter(v);
    const drive = vm.drive.bind(vm);
    // Jeden pevný krok s pedálem brzdy při couvání a řízením vlevo.
    vm.drive = () => {};
    const start = v.pos.clone(), heading = v.heading;
    window.lightStep = () => {
      v.pos.copy(start); v.heading = heading; v.steerAngle = 0;
      v.speed = -1; v.signalTime = 0;
      drive(v,0.04);
    };
    g.rig.update = () => {
      const h=v.heading, x=v.pos.x-4.3*Math.sin(h)+3.6*Math.cos(h), z=v.pos.z-4.3*Math.cos(h)-3.6*Math.sin(h);
      g.camera.position.set(x,v.pos.y+1.55,z); g.camera.lookAt(v.pos.x,v.pos.y+0.68,v.pos.z);
    };
  });
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyA');
  for (const [name,hour] of [['den',13],['noc',23]]) {
    const state = await page.evaluate(async hour => {
      const g = window.game, v = g.vehicles.current;
      g.time.seconds = hour*3600;
      await g.waitSim(0.7);
      window.lightStep();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const c = v.model.lights[0].geometry.attributes.color;
      return {brake:v.braking, blink:v.blink, speed:v.speed, steering:v.model.wheels[0].rotation.y,
        reverse:c.getY(24), red:c.getX(28), amber:c.getY(44), other:c.getY(32)};
    },hour);
    if (!ref) {
      assert.ok(state.brake && state.blink === 1 && state.speed < 0 && state.steering > 0, JSON.stringify(state));
      assert.ok(state.reverse > 0.9 && state.red === 1 && state.amber > 0.3 && state.other < 0.02);
    }
    await page.screenshot({path:out+'/'+name+'.jpg',quality:94});
  }
  await page.keyboard.up('KeyA'); await page.keyboard.up('KeyW');
  // Kontrolní vzorek jen s dávkou provozu: přesný počet primitiv i změna pixelů
  // po otočení kol při nehybné kameře. Nezávisí na okamžité hustotě davu v ulici.
  const sample = await page.evaluate(() => {
    const g = window.game, B = g.roads.traffic.view.cars.constructor, batch = new B('test-kol', 1, true);
    const scene = g.scene.clone(false), camera = g.camera.clone(), v = g.vehicles.current;
    scene.background = v.paint.clone().setHex(0x687785); scene.fog = null;
    g.scene.traverse(o => { if (o.isLight && (o.isHemisphereLight || o.isDirectionalLight || o.isAmbientLight)) {
      const l = o.clone(); l.castShadow = false; l.intensity = 1.3; l.color.setHex(0xfff6e8);
      if (l.groundColor) l.groundColor.setHex(0x98989b);
      if (l.isDirectionalLight) l.position.set(3,5,4);
      scene.add(l);
    } });
    camera.position.set(3.4, 0.96, 3.0); camera.lookAt(0,0.65,0.65);
    scene.add(batch.mesh);
    const m = batch.mesh.matrix.clone().identity(), r = g.renderer;
    function frame(roll, steer) {
      batch.begin(); batch.add('estate',0,m,v.paint,roll,steer); batch.end();
      r.render(scene,camera);
      return r.domElement.toDataURL('image/jpeg', 0.94);
    }
    const a = frame(0,0), b = frame(0.7,0.57);
    return {image:b, changed:a !== b, calls:r.info.render.calls, tris:r.info.render.triangles};
  });
  assert.equal(sample.calls,1);
  assert.ok(sample.tris > 0 && sample.tris <= 600);
  if (!ref) assert.ok(sample.changed,'vertex shader nezměnil obraz natočeného kola');
  console.log('Samostatná dávka kombi:',sample.calls,'draw,',sample.tris,'trojúhelníků.');
  writeFileSync(out+'/kolo.jpg',Buffer.from(sample.image.split(',')[1],'base64'));
  if (!ref) assert.ok(await page.evaluate(() => {
    const cars = window.game.roads.traffic.cars;
    return cars.some(c => Number.isFinite(c.steer) && Math.abs(c.roll) > 0.01);
  }), 'kola jedoucího provozu');
  assert.deepEqual(errors,[]);
  console.log('Světla, kola a konzole v pořádku.');
} finally { await browser.close(); }
