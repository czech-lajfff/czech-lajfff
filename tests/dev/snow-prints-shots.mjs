// Stopy ve sněhu v Ultra z výšky očí: Karlův most, vánoční trh na Staroměstském náměstí a Václavské náměstí ve dne i po západu slunce.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/snow-prints-shots.mjs [složka] [místa] [--states=den,1630,1640]
//   [--sim=6] sekund simulace před snímkem; bez GPU PW_GL=mesa pod xvfb-run. Na konci počty otisků (jen s mapou stop).
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { toLatLon as toGeo, toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

if (!process.argv.some((a) => a.startsWith('--quality='))) process.argv.push('--quality=ultra');
const date = '2026-12-24', out = pos[0] ?? 'test-results/stopy';
const states = [{ label: 'mokro', date: '2026-11-08', hour: 12, snow: 0, wet: 0.9 }, { label: '1800', date, hour: 18, snow: 1 }, { label: 'den', date, hour: 12, snow: 1 }, { label: '1630', date, hour: 16.5, snow: 1 }, { label: '1640', date, hour: 16.667, snow: 1 }];
const wanted = arg('states', 'den,1640').split(',');
/** [název, odkud, výška očí nad povrchem, kam, sklon pohledu dolů] */
const cameras = [
  ['most', [50.08645, 14.4117], 1.7, [50.0867, 14.4095], 0.16],
  ['most-dolu', [50.08645, 14.4117], 1.7, [50.0867, 14.4095], 0.5],
  ['kampa', [50.08655, 14.4083], 1.7, [50.0862, 14.4081], 0.16],
  ['trh', [50.08742, 14.4207], 1.7, [50.0876, 14.4218], 0.16],
  ['dech', [50.08742, 14.4207], 1.7, [50.0876, 14.4218], 0.05], // stejné místo jako trh, kamera se postaví před nejbližšího člověka
  ['dech-tma', [50.08742, 14.4207], 1.7, [50.0876, 14.4218], 0.05], // totéž mimo lampy: obláček ani zrnka nesmí svítit víc než sníh
  ['kola', toGeo(305, 1337), 1.7, toGeo(378, 1335.5), 0.16], // Ječná zblízka za jedoucím autem
  ['jecna', toGeo(305, 1337), 1.7, toGeo(378, 1335.5), 0.16],
  ['vaclavske', [50.0815, 14.4272], 1.7, [50.0798, 14.4298], 0.14],
];
const full = { width: Number(process.env.DAILY_WIDTH ?? 1280), height: Number(process.env.DAILY_HEIGHT ?? 720) }, small = { width: 320, height: 180 };
await shootViews({
  setupPage: (page) => page.setViewportSize(small),
  prepareView: async (page, name, state) => {
    await page.setViewportSize(small);
    const [, from, h, to, down] = cameras.find((c) => c[0] === name);
    await page.waitForFunction(() => window.game.view.ultra, null, { timeout: 120000 });
    const t0 = Date.now(), step = (what) => console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s ${what}`);
    await page.evaluate(([a, h, b, down]) => {
      const g = window.game, y = g.collision.groundAt(a[0], a[1]).y + h, d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      g.rig.update = () => { g.camera.position.set(a[0], y, a[1]); g.camera.lookAt(b[0], y - d * Math.tan(down), b[1]); };
      g.player.avatar.root.visible = false;
    }, [toLocal(...from), h, toLocal(...to), down]);
    // zblízka: dva metry před obličejem nejbližší postavy, šikmo proti výdechu
    if (name.startsWith('dech')) await page.evaluate(async (dark) => {
      const g = window.game, s = g.people.slots, p = g.player.pos;
      await g.waitSim(1);
      let best = -1, near = 1e9;
      for (let i = 0; i < s.n; i++) { const id = s.ids[i], d = Math.hypot(s.x[id] - p.x, s.z[id] - p.z); if (d < near && s.state[id] !== 15 && !s.riders.has(id) && !(dark && g.city.lamps.isLitNear(s.x[id], s.z[id], 13))) { near = d; best = id; } }
      console.log('postava', best, near.toFixed(1), 'm');
      g.rig.update = () => { const h = s.heading[best] + 0.9, x = s.x[best], z = s.z[best], y = s.y[best]; g.camera.position.set(x + Math.sin(h) * 2, y + 1.65, z + Math.cos(h) * 2); g.camera.lookAt(x + Math.sin(s.heading[best]) * 0.35, y + 1.45, z + Math.cos(s.heading[best]) * 0.35); };
    }, name === 'dech-tma');
    // za jedoucím autem: počká, až pojede aspoň 5 m/s, a kamera ho sleduje šikmo zezadu
    if (name === 'kola') await page.evaluate(async () => {
      const g = window.game, p = g.player.pos, cars = g.roads.traffic.cars;
      let car = null;
      for (let i = 0; i < 40 && !car; i++) { await g.waitSim(0.5); car = cars.filter((c) => c.v > 5 && Math.hypot(c.x - p.x, c.z - p.z) < 60).sort((a, b) => b.v - a.v)[0] ?? null; }
      console.log('auto', car?.id, car?.v);
      if (car) g.rig.update = () => { const a = car.h + Math.PI + 0.55; g.camera.position.set(car.x + Math.sin(a) * 5.5, car.y + 1.1, car.z + Math.cos(a) * 5.5); g.camera.lookAt(car.x - Math.sin(car.h) * 1.4, car.y + 0.4, car.z - Math.cos(car.h) * 1.4); };
    });
    const snow = () => page.evaluate((v) => { const w = window.game.city.weather; w.snowCover = v[0]; w.wet = v[1]; }, [state.snow, state.wet ?? 0]);
    await snow();
    await waitForSim(page, Number(arg('sim', 6)), 60_000);
    step('simulace');
    await page.waitForFunction(() => { const l = window.game.city.lamps; return !(l.on.value > 0.02) || l.unlit?.length === 0; }, null, { timeout: 1200000 });
    await snow(); step('lampy');
    await page.waitForFunction(() => window.game.ultraLandmarks?.pending !== true, null, { timeout: 1200000 });
    step('památky');
    console.log(name, state.label, JSON.stringify(await page.evaluate(() => {
      const p = window.game.groundPrints, l = p.log, side = (r) => { const c = { zem: 0, most: 0, pod: 0 }; for (let i = 0; i < r.size; i++) c[['pod', 'zem', 'most'][r.data[i * 10 + 8] + 1]]++; return c; };
      return l.past ? { boty: l.boots.total, kola: l.tyres.total, predtim: l.past.total, vrstvy: side(l.past), zive: side(l.boots), pole: p.cells.size, mapa: p.map?.stats, obláčky: p.stir?.ring.total, teplota: window.game.city.weather.temp, lide: window.game.people.slots.n } : { boty: l.boots.total };
    })));
    // jak dlouho trvá přikreslení 20 nových otisků a celé okno (ms, s dokončením na kartě), medián z pěti
    const cost = await page.evaluate(() => {
      const p = window.game.groundPrints, m = p.map, l = p.log, gl = window.game.renderer.getContext(), px = new Uint8Array(4);
      if (!l.past) return null;
      const time = (run) => { const all = []; for (let i = 0; i < 5; i++) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t = performance.now(); run(i); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); all.push(performance.now() - t); } return +all.sort((a, b) => a - b)[2].toFixed(1); };
      const rings = [l.boots, l.tyres, l.past], w = m.window;
      // síla 0,06 (otisk skoro zapadlý) obraz nezmění
      return { nove: time((i) => { for (let k = 0; k < 20; k++) l.boots.push(w.x - 20 + 2 * k, w.y - 20 + i, 0, 0.3, 0.1, 0, 1, l.cover - 0.94); m.draw(rings, false); }), cele: time(() => { m.drawn = [0, 0, 0]; m.draw(rings, true); }) };
    });
    console.log('  kreslení (ms):', JSON.stringify(cost));
    // WebGL 2 zaručuje jen 16 textur ve fragmentovém shaderu; Mesa jich dovolí víc, proto se počítají
    console.log('  textury:', JSON.stringify(await page.evaluate(() => {
      const r = window.game.renderer, gl = r.getContext(), kinds = new Set([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW, gl.UNSIGNED_INT_SAMPLER_2D, gl.INT_SAMPLER_2D]);
      const all = r.info.programs.map((p) => {
        let n = 0;
        const src = gl.getShaderSource(p.fragmentShader) ?? '';
        for (let i = 0, c = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS); i < c; i++) { const u = gl.getActiveUniform(p.program, i); if (kinds.has(u.type) && src.includes(u.name.replace(/\[.*/, ''))) n += u.size; }
        return { n, name: p.name, stopy: src.includes('uPrints'), ok: gl.getProgramParameter(p.program, gl.LINK_STATUS) };
      });
      return { programu: all.length, nejvic: Math.max(...all.map((v) => v.n)), nejvicSeStopami: Math.max(0, ...all.filter((v) => v.stopy).map((v) => v.n)), chybne: all.filter((v) => !v.ok).length, ...glErrors() };
      // čí je chyba WebGL: nasbíraná od startu, z přikreslení, z celé mapy a ze snímku scény
      function glErrors() {
        const g = window.game, m = g.groundPrints.map, l = g.groundPrints.log, clear = () => { const e = gl.getError(); while (gl.getError()); return e; }, out = { chybaDoTed: clear() };
        if (m && l.past) { const rings = [l.boots, l.tyres, l.past]; m.drawn[0] = Math.max(0, m.drawn[0] - 5); m.draw(rings, false); out.chybaNove = clear(); m.drawn = [0, 0, 0]; m.draw(rings, true); out.chybaCele = clear(); }
        g.view.render(g.scene, g.camera); out.chybaSnimek = clear();
        return out;
      }
    })));
    // lampy se rozmisťují jen ve zbytku snímku, který bez GPU nezbývá
    await page.evaluate(async () => { const l = window.game.city.lamps; for (let i = 0; l.pending && i < 400; i++) { l.pump(40); if (i % 10 === 9) await new Promise(requestAnimationFrame); } });
    await page.setViewportSize(full);
    // scéna už je ustálená v malém rozlišení: dvě čekání před snímkem se nahradí jedním snímkem, bez GPU by trvala minuty
    await page.evaluate(() => {
      const g = window.game, wait = g.waitSim.bind(g);
      let left = g.time.hours > 16 ? 2 : 1;
      g.waitSim = (s) => { if (--left <= 0) delete g.waitSim; return wait(Math.min(s, 0.01)); };
    });
  },
  out, only: pos[1]?.split(','), moving: true, settle: 0.2,
  states: states.filter((s) => wanted.includes(s.label)),
  views: cameras.map(([name, from, , to]) => [name, ...from, ...to, 0, 0.4]),
});
