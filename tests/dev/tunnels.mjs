import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
// Letenský tunel ve výchozím distribuovaném grafu; --before patří k historickému grafu bez tunelů.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const before = process.argv.includes('--before');
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const browser = await launchBrowser();
try {
  const context = await browser.newContext();
  const page = await context.newPage(),
    errors = [];
  await page.setViewportSize({ width: 1280, height: 720 });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  if (shots) await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => !!window.game?.roads.graph, null, { timeout: 90000 });
  await page.evaluate(() => window.game.player.spawn(235, -1045, 0));
  await page.waitForFunction(() => ['0,-2', '0,-3'].every((k) => window.game.world.tiles.has(k)), null, {
    timeout: 90000,
  });
  if (shots) {
    mkdirSync(shots, { recursive: true });
    for (const [name, x, y, z, tx, ty, tz] of [
      ['portal', 384, 14, -886, 383, 19, -912],
      ['ven', 377, 21.2, -941, 384, 18.1, -886],
      ['uvnitr', 210, 33.1, -1055, 267, 29.8, -1029],
      ['povrch', 200, 78, -1055, 250, 42, -1040],
    ]) {
      await page.evaluate(
        ([name, x, y, z, tx, ty, tz]) => {
          const g = window.game;
          g.time.setDate(2026, 6, 15);
          g.time.seconds = 13 * 3600;
          g.time.paused = true;
          g.city.weather.force('clear', 999, true);
          g.city.realWeather = false;
          g.city.weather.wet = 0; g.city.weather.snowCover = 0;
          g.player.spawn(x, z);
          g.player.avatar.root.visible = false;
          g.roads.traffic.enabled = false;
          document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
          g.rig.update = () => {
            g.camera.position.set(x, y, z);
            g.camera.lookAt(tx, ty, tz);
          };
          g.rig.update();
          if (name === 'uvnitr') g.player.bore = g.vehicles.bores.find(bore => bore.id === 28273612) ?? null;
          g.roads.updateCull(g.camera.position);
        },
        [name, x, y, z, tx, ty, tz]
      );
      await page.waitForFunction(
        () => {
          const g = window.game,
            p = g.player.pos;
          return !g.world.missingAround(p.x, p.z).missing && !g.terrain.uploading;
        },
        null,
        { timeout: 60000 }
      );
      await page.waitForTimeout(600);
      console.log(
        name,
        await page.evaluate(() => {
          const g = window.game,
            r = g.renderer,
            auto = r.shadowMap.autoUpdate;
          r.shadowMap.autoUpdate = false;
          r.info.autoReset = true;
          r.render(g.scene, g.camera);
          const v = [r.info.render.calls, r.info.render.triangles];
          const mesh = g.roads.tunnelModels?.find(model => model.bores.some(b => b.id === 28273612))?.mesh;
          // Stejný snímek bez tunelu: odlišit cenu modelu od kolísání postav a LOD.
          if (mesh) {
            const visible = mesh.visible;
            mesh.visible = false;
            r.render(g.scene, g.camera);
            v.push(v[0] - r.info.render.calls, v[1] - r.info.render.triangles);
            mesh.visible = visible;
          }
          r.shadowMap.autoUpdate = auto;
          return v;
        })
      );
      await page.screenshot({ path: path.join(shots, name + '.jpg'), quality: 88 });
    }
    await page.evaluate(() => {
      delete window.game.rig.update;
      window.game.roads.traffic.enabled = true;
    });
  }
  if (before) {
    const surface = await page.evaluate(() => {
      const { roads, vehicles } = window.game;
      const route = roads.graph.routeXZ(76, -1220, 380, -891, 'car', 50);
      return !roads.graph.d.tunnels && !vehicles.bores?.length && !!route && !route.underground;
    });
    assert.ok(surface, 'Režim --before vyžaduje historická data bez tunelů');
  } else {
    const navigation = await page.evaluate(async () => {
      const g = window.game, graph = g.roads.graph;
      const bore = g.vehicles.bores.find(bore => bore.id === 28273612);
      const entry = [...(graph.d.tunnels ?? [])].find(([, span]) => span.tube === 28273612);
      if (!bore || !entry) throw Error('Distribuční graf nemá Letenský tunel');
      const route = graph.routeXZ(76, -1220, 380, -891, 'car', 60);
      if (!route?.underground?.size || !(route.time > 0)) throw Error('Navigace nepoužívá tunel s časovou cenou');
      g.maps.waypoint = { x: 380, z: -891, label: 'Nábřeží' };
      g.roads.nav.pref = 'car';
      g.roads.nav.update(1 / 60);
      const nav = g.roads.nav;
      const [edge, span] = entry,
        mid = graph.pointAt(edge, graph.d.edges.len[edge] / 2),
        floor = bore.contact(mid.x, mid.z, 0),
        surface = g.collision.groundAt(mid.x, mid.z);
      if (!floor || !(surface.y > floor.y + 6)) throw Error('Povrch nad troubou přešel na podzemní podlahu');
      const dashes = [], drawing = {
        save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
        setLineDash(value) { dashes.push([...value]); },
      };
      for (const overlay of g.maps.overlays) overlay(drawing, (x, z) => [x, z], 1, true);
      if (!dashes.some(dash => dash.length === 2 && dash[0] === 5 && dash[1] === 5))
        throw Error('Podzemní navigace není na minimapě čárkovaná');
      g.roads.updateCull(g.camera.position);
      if (g.roads.tunnelModels.find(model => model.bores.includes(bore)).mesh.visible) throw Error('Tubus se vykresluje nad povrchem uprostřed tunelu');
      const bytes = await (await fetch('/data/roads.bin')).arrayBuffer();
      return {
        version: new DataView(bytes).getUint16(4, true),
        modelLength: span.s1 - span.s0,
        underground: route.underground.size,
        seconds: route.time,
        panel: nav.panel.textContent,
        hasEta: /\d+\s*min/.test(nav.panel.textContent),
      };
    });
    assert.ok(navigation.version === 5 && navigation.underground > 0 && navigation.seconds > 0 && navigation.hasEta, JSON.stringify(navigation));
    await page.evaluate(() => window.game.player.spawn(235, -1045, 0));
    const runs = await page.evaluate(() => {
      const { graph: g, traffic: tr } = window.game.roads;
      const [edge] = [...g.d.tunnels].find(([, span]) => span.tube === 28273612);
      const bore = window.game.vehicles.bores.find(bore => bore.id === 28273612);
      const length = g.d.edges.len[edge];
      return [true, false].map((f) => {
        tr.cars.length = 0;
        const car = tr.spawnAt(edge, f, 0, 9);
        if (tr.cars.length !== 1 || tr.cars[0] !== car) throw Error('TrafficStore vložil auto vícekrát');
        let err = 0,
          distance = 0;
        // Pevný krok pouze AI; streaming kolem hráče v centru by vzdálené testovací auto odstranil.
        for (let i = 0; i < 7200 && car.edge === edge; i++) {
          distance = car.s;
          // Kontaktní osa je nezávislá na pruhu vozidla a na zaokrouhlení u krajního uzlu.
          const center = g.pointAt(edge, Math.max(0.01, Math.min(length - 0.01, f ? distance : length - distance)));
          const floor = bore.contact(center.x, center.z, 0);
          if (!floor || floor.hit) throw Error('Chybí průjezdný profil Letenského tunelu');
          err = Math.max(err, Math.abs(car.y - floor.y));
          tr.t += 1 / 60;
          tr.buildLaneIndex(g);
          tr.step(g, car, 1 / 60, []);
        }
        return { distance, err, exit: g.d.ways.id[g.d.edges.way[car.edge]] };
      });
    });
    assert.deepEqual(
      runs.map((r) => r.exit),
      [905438641, 292599254]
    );
    assert.ok(
      runs.every((r) => r.distance > 429 && r.err < 0.55),
      JSON.stringify(runs)
    );
    const trips = await page.evaluate(async () => {
      const game = window.game,
        vm = game.vehicles,
        g = game.roads.graph,
        [e] = [...g.d.tunnels].find(([, span]) => span.tube === 28273612);
      const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
      const { SAVE_VERSION } = await import('/src/save/Save.ts');
      const bore = vm.bores.find(bore => bore.id === 28273612),
        L = g.d.edges.len[e],
        log = [];
      for (const f of [true, false]) {
        const start = g.pointAt(e, f ? 0 : L),
          sign = f ? 1 : -1;
        let v = new Vehicle(
          'car',
          start.x - sign * Math.sin(start.h) * 0.4,
          start.z - sign * Math.cos(start.h) * 0.4,
          start.h + (f ? 0 : Math.PI),
          '#aaaaaa'
        );
        v.paid = true;
        vm.addVehicle(v);
        vm.enter(v);
        v.pos.y = game.collision.groundAt(v.pos.x, v.pos.z).y;
        let entered = false,
          travel = 0,
          sub = 0,
          restored = false;
        for (let i = 0; i < 3500; i++) {
          const s = Math.max(0, Math.min(L, travel + 2));
          const target = g.pointAt(e, f ? s : L - s);
          if (travel < L - 2) v.heading = Math.atan2(target.x - v.pos.x, target.z - v.pos.z);
          v.speed = 12;
          vm.drive(v, 1 / 60);
          travel += v.speed / 60;
          if (v.bore) {
            if (f && !restored && travel > L / 2) {
              v.speed = 0;
              game.save();
              const saved = JSON.parse(localStorage.getItem('prague-life-save'));
              if (saved?.v !== SAVE_VERSION || saved?.tunnel?.id !== bore.id || saved.tunnel.vehicle !== 'car') throw Error('Chybí patro v uložení');
              vm.tryExit();
              if (vm.current || game.player.mode !== 'foot' || game.player.bore !== bore || Math.abs(game.player.pos.y - v.pos.y) > 1)
                throw Error('Výstup na jiné patro');
              vm.removeVehicle(v);
              vm.restoreBore(saved.tunnel.id, saved.tunnel.vehicle, ...saved.pos, saved.heading);
              v = vm.current;
              restored = v?.bore === bore;
              if (!restored) throw Error('Obnova jízdy nezachovala patro');
            }
            entered = true;
            game.rig.target.copy(v.pos);
            game.rig.snap();
            game.rig.update(1 / 60);
            const cam = game.camera.position,
              c = bore.contact(cam.x, cam.z, 0);
            if (c && (cam.y > c.ceiling || cam.y < c.y)) throw Error('Kamera mimo tubus');
            if (game.terrain.heightAt(v.pos.x, v.pos.z) > v.pos.y + 6) sub++;
          } else if (entered) break;
        }
        const end = g.pointAt(e, f ? L : 0);
        log.push({ entered, sub, exit: !v.bore, miss: Math.hypot(end.x - v.pos.x, end.z - v.pos.z) });
        v.speed = 0;
        vm.tryExit();
        vm.removeVehicle(v);
      }
      return log;
    });
    console.log('Průjezd řízeným autem:', trips);
    assert.ok(
      trips.every((t) => t.entered && t.sub > 100 && t.exit && t.miss < 2),
      JSON.stringify(trips)
    );
    console.log('Průjezd AI oběma směry:', runs);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
