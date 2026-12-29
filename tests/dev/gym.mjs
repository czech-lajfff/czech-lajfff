// GAME_URL, PW_GL a PW_BROWSER viz tests/lib/browser.mjs. --reference = srovnatelný pokoj na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser,checkRenderer } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const reference = process.argv.includes('--reference');
const url = process.env.GAME_URL ?? 'http://localhost:5174/';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport:{width:900,height:540}, locale:'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/gym-fixture', r => r.fulfill({ contentType:'text/html', body:'<body style="margin:0"><link rel="icon" href="data:,">' }));
  await page.goto(new URL('/gym-fixture',url).href);
  await checkRenderer(page);
  const touchButtons = await page.evaluate(async () => {
    const { Input } = await import('/src/core/Input.ts');
    const { TouchControls } = await import('/src/ui/TouchControls.ts');
    const controls = new TouchControls(new Input(document.createElement('canvas')));
    controls.update({ctx:'boxing',canE:true,canF:true});
    const buttons = ['box-jab','box-cross','box-hook','box-uppercut','box-guard','box-slip']
      .map(id => !document.querySelector(`[data-touch="${id}"]`).classList.contains('hidden'));
    const canvas = document.createElement('canvas'), mouse = new Input(canvas);
    mouse.locked = true; canvas.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true}));
    const outside = mouse.pressed('KeyF');
    mouse.boxingClickEnabled = () => true;
    canvas.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true}));
    const result = {buttons,outside,mousePunch:mouse.pressed('KeyF')};
    controls.root.remove(); document.body.classList.remove('touch');
    return result;
  });
  assert.deepEqual(touchButtons,{buttons:[true,true,true,true,true,true],outside:false,mousePunch:true});
  mkdirSync('test-results/gym',{recursive:true});
  for (const type of reference ? ['hotel'] : ['gym','boxing']) {
    const stats = await page.evaluate(async type => {
      const { Interiors } = await import('/src/interiors/Interiors.ts');
      const T = await import('/node_modules/three/build/three.module.js');
      const r = window.roomRenderer ??= new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
      r.setSize(900,540); document.body.append(r.domElement);
      const ctx = {time:{hours:13},player:{godMode:false,skills:{strength:0,fitness:0,boxing:0},stamina:1,avatar:{animateBoxing(){},setBoxingGloves(){}}},audio:{chime(){},boxingHit(){},boxingGong(){}},hud:{notify(){}}};
      const interiors = new Interiors(ctx);
      const built = interiors.build(type,'',216), {scene} = built;
      const cam = new T.PerspectiveCamera(67,900/540,.1,80);
      cam.position.set(.35,2.4,5.55); cam.lookAt(0,1.1,-2.5);
      r.render(scene,cam);
      let bagSwing = 0;
      if (type === 'boxing') {
        const bag = scene.getObjectByName('boxing-heavy-bag');
        const bagSpot = built.spots.find(s => typeof s.label === 'function' && /pytli/.test(s.label()));
        bagSpot.action();
        interiors.boxingTime += 1250;
        bagSpot.action(); interiors.boxingTime += 130; interiors.resolveBoxingHits(); built.update(.05);
        bagSwing = Math.abs(bag.rotation.x);
      }
      return {calls:r.info.render.calls,tris:r.info.render.triangles,bagSwing,actors:Object.keys(built.boxingActors ?? {}).length};
    },type);
    console.log(type, stats);
    assert.ok(stats.calls <= (type === 'boxing' ? 16 : 2));
    assert.ok(stats.tris <= 400000);
    if (type === 'boxing') { assert.ok(stats.bagSwing > .02); assert.equal(stats.actors,4); }
    await page.screenshot({path:'test-results/gym/'+type+'.png'});
  }
  if (!reference) {
    await page.goto(new URL('/?quality=low',url).href);
    await startGame(page, { buttonTimeout:240000 });
    await page.waitForFunction(() => window.game.started);
    // Stav po vyčerpání denní rezervy ve větvi kondice.
    await page.evaluate(() => {
      game.player.train('run',10000);
      Object.assign(game.player.skills,{ recoveredAt:Date.now()+86400000, decayAt:Date.now()+8*86400000 });
    });
    for (const [type,x,z,price] of [['gym',2578,594,200],['boxing',2108,196,250]]) {
      await page.evaluate(([x,z]) => game.player.spawn(x,z),[x,z]);
      await page.waitForFunction(type => game.places.doors.some(d => d.type === type),type,{timeout:45000});
      const balance = await page.evaluate(type => {
        const d = game.places.doors.find(d => d.type === type);
        game.player.spawn(d.x,d.z);
        return game.economy.money;
      },type);
      await page.waitForFunction(() => game.offers.some(o => o.label.includes('jednorázový')));
      assert.ok(await page.evaluate(() => {
        const g = game, money = g.economy.money;
        g.economy.money = 0;
        g.offers.find(o => o.label.includes('jednorázový')).action();
        const refused = !g.fading && !g.interiors.scene && g.economy.money === 0;
        g.economy.money = money;
        return refused;
      }));
      await page.keyboard.press('e');
      await page.waitForFunction(type => game.interiors.current?.type === type && !game.fading,type);
      assert.equal(await page.evaluate(() => game.economy.money), balance-price);
      const stations = type === 'gym' ? [1] : [1,2];
      for (const i of stations) {
        const before = await page.evaluate(i => {
          const g = game, spot = g.interiors.spots[i];
          g.player.pos.set(spot.x,0,spot.z);
          return {...g.player.skills, energy:g.energy.level};
        },i);
        // Hraj přes skutečný interakční prompt; čas ani stav série neposouvej.
        await page.waitForFunction(() => game.offers.some(o => /sérii/.test(o.label)));
        await page.keyboard.press('e');
        await page.waitForFunction(() => {
          if (!game.offers.some(o => o.label.includes('teď!'))) return false;
          game.input.press('KeyE');
          return true;
        });
        if (type === 'boxing' && i === 2) assert.equal(await page.evaluate(() => game.touchContext()), 'boxing');
        await page.waitForFunction(before => game.player.skills.strength > before.strength,before);
        const after = await page.evaluate(() => ({...game.player.skills, energy:game.energy.level}));
        assert.ok(after.fitness > before.fitness && after.energy < before.energy);
        // Série obnoví ochrannou lhůtu a spotřebuje část společné rezervy,
        // ale nerozšíří ani nevynuluje ji.
        const gain = after.fitness - before.fitness;
        assert.ok(Math.abs((after.recoveredAt - before.recoveredAt) - gain * 86400000 / 10000) < 1);
        assert.ok(after.decayAt >= before.decayAt);
        if (type === 'boxing') assert.ok(after.boxing > before.boxing);
      }
      assert.ok(await page.evaluate(() => {
        if (!game.save()) return false;
        const saved = game.constructor.loadSave().skills;
        return ['fitness', 'strength', 'boxing', 'recoveredAt', 'decayAt']
          .every(k => saved[k] === game.player.skills[k]);
      }));
      await page.evaluate(() => game.interiors.exit());
    }
    // Tříkolový sparing, údery se započtou jen v dosahu a při otevřeném povoleném cíli.
    await page.evaluate(() => game.player.spawn(2108,196));
    await page.waitForFunction(() => game.places.doors.some(d => d.type === 'boxing'));
    await page.evaluate(() => { const d=game.places.doors.find(d=>d.type==='boxing'); game.player.spawn(d.x,d.z); });
    await page.waitForFunction(() => game.offers.some(o => o.label.includes('jednorázový')));
    await page.keyboard.press('e');
    await page.waitForFunction(() => game.interiors.current?.type === 'boxing' && !game.fading);
    const ring = await page.evaluate(() => {
      const collision = game.interiors.savedCollision ? game.player.collision : null;
      return [collision.groundAt(0, -2.35).y, collision.groundAt(0, .4).y, collision.groundAt(3, .4).y];
    });
    assert.deepEqual(ring, [.5, .25, 0]);
    const mirror = await page.evaluate(() => {
      const m = game.interiors.scene.getObjectByName('boxing:mirrors');
      return { hasTexture: !!m?.material?.map, width: m?.material?.map?.image?.width };
    });
    assert.deepEqual(mirror, { hasTexture: true, width: 384 });
    await page.evaluate(() => {
      const mirror = game.interiors.scene.getObjectByName('boxing:mirrors');
      game.player.avatar.root.visible = false;
      game.rig.update = () => {
        game.camera.position.set(-2.8, 1.65, 0.1);
        game.camera.lookAt(-4.83, 1.58, 0.1);
      };
      game.rig.update();
    });
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000) * T);
    await page.screenshot({path:'test-results/gym/zrcadlo.png'});
    await page.evaluate(() => {
      game.player.avatar.root.visible = true;
      game.player.pos.set(-2, 0, 2.3);
      game.player.heading = -Math.PI / 2;
      game.player.sync();
      game.rig.update = () => {
        game.camera.position.set(-2, 1.65, 2.3);
        game.camera.lookAt(-3, 1.3, 2.3);
      };
      game.rig.update();
    });
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000) * T);
    await page.screenshot({path:'test-results/gym/pytel-prvni-osoba.png'});
    for (const [station, x, z, cameraX, cameraZ] of [['bag', -2, 2.3, -1.5, 5], ['pads', 2, 2.3, 0, 5]]) {
      await page.evaluate(({ station, x, z, cameraX, cameraZ }) => {
        const g = game;
        const spot = g.interiors.spots.find(s => Math.hypot(s.x - x, s.z - z) < .1);
        g.player.pos.set(x, 0, z);
        g.player.heading = station === 'bag' ? -Math.PI / 2 : Math.PI / 2;
        g.player.sync();
        spot.action();
        document.querySelectorAll('#hud, #minimap, .hud').forEach(element => { element.style.visibility = 'hidden'; });
        g.rig.update = () => {
          g.camera.position.set(cameraX, 2, cameraZ);
          g.camera.lookAt(x, 1.15, z);
        };
        g.rig.update();
      }, {station, x, z, cameraX, cameraZ});
      for (let frame = 0; frame < 8; frame++) {
        if (frame === 2) await page.evaluate(({x, z}) => {
          const g = game;
          const spot = g.interiors.spots.find(s => Math.hypot(s.x - x, s.z - z) < .1);
          g.interiors.set.last = g.interiors.boxingTime - 1200;
          spot.action();
        }, {x, z});
        await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000) * T);
        await page.screenshot({path:`test-results/gym/${station}-${frame}.png`});
      }
      await page.evaluate(() => { game.interiors.set = null; });
    }
    await page.evaluate(() => {
      game.player.pos.set(0,0,-2.35); game.player.heading=0; game.player.sync();
      game.interiors.spots.find(s => typeof s.label === 'function' && s.label().startsWith('Sparing')).action();
    });
    await page.waitForFunction(() => game.interiors.bout?.phase === 'round');
    await page.evaluate(() => {
      const g = game;
      g.player.pos.set(0, .5, -2.35);
      g.player.heading = 0;
      g.player.sync();
      g.interiors.boxingActors.opponent.root.position.set(0, .5, -1.42);
      g.interiors.boxingActors.referee.root.position.set(1.7, .5, -3.8);
      document.querySelectorAll('#hud, #minimap, .hud').forEach(element => { element.style.visibility = 'hidden'; });
      g.rig.update = () => {
        g.camera.position.set(4.7, 2.2, -2.35);
        g.camera.lookAt(0, 1.25, -2.35);
      };
      g.rig.update();
    });
    for (let frame = 0; frame < 8; frame++) {
      if (frame === 0) await page.keyboard.press('e');
      await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000) * T);
      await page.screenshot({path:`test-results/gym/sparing-${frame}.png`});
    }
    for (const [name, key] of [['kryt', 'g'], ['uhyb', 'q']]) {
      await page.keyboard.down(key);
      for (let frame = 0; frame < 8; frame++) {
        await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000) * T);
        await page.screenshot({path:`test-results/gym/${name}-${frame}.png`});
      }
      await page.keyboard.up(key);
    }

    await page.keyboard.press('e');
    await page.waitForFunction(() => game.interiors.bout?.clean > 0);
    await page.keyboard.press('f');
    await page.keyboard.press('j');
    await page.keyboard.press('k');
    assert.ok(await page.evaluate(() => game.interiors.bout?.playerPoints >= 1));
    await page.evaluate(() => game.interiors.exit());
  }
  assert.deepEqual(errors,[]);
  console.log('gym/boxing browser: ok');
} finally { await browser.close(); }
