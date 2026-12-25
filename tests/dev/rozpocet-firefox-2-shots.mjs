// A/B stejné kamery, archetypy, karoserie, spoj i kalendář; v každém prohlížeči nejprve main, potom větev.
// Použití: BASE_URL=… GAME_URL=… node tests/dev/rozpocet-firefox-2-shots.mjs [adresář] [--jen=dav,tramvaj,auta,noc] [--fallback] [--kroky=6]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv[2] ?? 'test-results/rozpocet-firefox-2';
const urls = [process.env.BASE_URL, process.env.GAME_URL];
const views = [['dav', 23.5], ['tramvaj', 12], ['auta', 12], ['noc', 22]];
const force = process.argv.includes('--fallback');
const steps = Number(process.argv.find(a => a.startsWith('--kroky='))?.slice(8) ?? 1);
if (!Number.isSafeInteger(steps) || steps < 1) throw Error('Neplatný počet kroků.');
const only = process.argv.find(a => a.startsWith('--jen='))?.slice(6).split(',');
const selected = only ? views.filter(([name]) => only.includes(name)) : views;
if (!selected.length) throw Error('Neplatný výběr --jen.');
if (urls.some(u => !u)) throw Error('Nastav BASE_URL a GAME_URL.');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  for (const [i, address] of urls.entries()) {
    const tag = i ? 'vetev' : 'main';
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    try {
      const errors = [];
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', e => errors.push(e.message));
      await fixClock(page);
      const url = new URL(address);
      url.searchParams.set('quality', 'medium');
      if (force) url.searchParams.set('multidraw', '0');
      await page.goto(url.href);
      await checkRenderer(page);
      await startGame(page, { buttonTimeout: 300_000 });
      const fallback = await page.evaluate(() => {
        const g = window.game;
        // Běžní chodci si nechají své sloty; v záběru je zastoupí řízené figuríny a slavnostní dav.
        g.people.mesh.visible = false;
        g.player.setVisible(false);
        document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
        return g.multiDrawFallback.active;
      });
      console.log(tag, 'náhrada multi_draw:', fallback);
      if (force && !fallback) throw Error('Nepodařilo se vynutit náhradu multi_draw.');
      const old = toLocal(50.08730, 14.42111);
      for (const [name, hour] of selected) {
        await page.evaluate(async ({ name, hour, old }) => {
          const g = window.game, sys = g.transitSys, traffic = g.roads.traffic;
          const { generatePerson } = await import('/src/people/generator.ts');
          const { PeopleRenderer } = await import('/src/people/PeopleRenderer.ts');
          // Vlastní sloty fixture: po změně data můžou systémy města ještě smazat své staré chodce.
          const demoPeople = window.__demoPeopleRenderer ??= new PeopleRenderer({ name: 'people-shots', fewerGeometries: g.multiDrawFallback.active });
          g.scene.add(demoPeople.mesh);
          const { BODY_SPECS } = await import('/src/vehicles/carSpecs.ts');
          const Color = traffic.view.carLights.material.color.constructor;
          const date = name === 'dav' ? 31 : 10;
          g.time.setDate(2026, 12, date); g.time.seconds = hour * 3600; g.time.paused = true;
          g.city.weather.force('clear', 999, true);
          let [x, z] = old, h = Math.PI * 0.9, sx = x, sz = z, distance = 0, across = 0;
          const car = sys.cars.find(c => c.line.route.short === '9' && c.line.variant.dir === 0);
          const stop = car.line.variant.stops.findIndex(s => s.name === 'Václavské náměstí');
          if (stop < 0) throw Error('Devítka bez zastávky na Václavském náměstí.');
          car.temp = true; car.s = car.line.stopS[stop]; car.speed = 0; car.dwell = 99999; car.stoppedAt = stop; car.next = stop + 1;
          // Jediný spoj a vždy stejná poloha i na pomalém software. Běžný provoz se měří zvlášť v budget.mjs.
          for (const c of sys.cars) if (c !== car || name === 'dav') sys.hide(c);
          const tramStart = car.s;
          sys.update = () => {
            if (name !== 'dav') {
              car.s = tramStart + window.__shotStep * 0.6;
              sys.place(car, g.player.pos);
            }
            sys.syncBodies();
          };
          if (name !== 'dav') {
            [x, z, h] = car.line.track.sample(car.s - 2);
            sx = x; sz = z;
            distance = name === 'tramvaj' ? 11 : 20;
            across = name === 'tramvaj' ? 5 : 6.5;
          }
          g.player.spawn(sx, sz); g.player.setVisible(false);
          g.rig.update = (dt) => {
            const step = window.__shotStep;
            const cx = x + (distance + step * 0.6) * Math.sin(h) - (across + step * 0.15) * Math.cos(h);
            const cz = z + (distance + step * 0.6) * Math.cos(h) + (across + step * 0.15) * Math.sin(h);
            const y = g.terrain.heightAt(cx, cz) + 2.1;
            g.camera.position.set(cx, y, cz);
            if (name === 'dav') g.camera.lookAt(cx - Math.sin(h) * 10, y - 0.5, cz - Math.cos(h) * 10);
            else g.camera.lookAt(x, y - 0.65, z);
            demoPeople.update(dt, g.camera);
          };
          window.__shotStep = 0;
          const demo = window.__shotPeople ??= [];
          for (const id of demo.splice(0)) demoPeople.remove(id);
          const crowdPos = [];
          if (name === 'dav') for (let j = 0; j < 10; j++) {
            const w = (j % 5 - 2) * 1.3, dist = 5 + Math.floor(j / 5) * 3;
            const px = x - Math.sin(h) * dist + Math.cos(h) * w;
            const pz = z - Math.cos(h) * dist - Math.sin(h) * w;
            crowdPos.push([px, pz]);
            demo.push(demoPeople.add(generatePerson(800 + j, { temp: -1, month: 12 }), px, g.terrain.heightAt(px, pz), pz, h + j * 0.4, 5));
          }
          const simCars = [];
          if (name === 'auta' || name === 'noc') {
            const kinds = ['hatchback', 'van', 'sedan', 'hatchback'];
            for (const [j, kind] of kinds.entries()) {
              const shift = 3 + j * 3;
              const px = x + Math.sin(h) * shift - Math.cos(h) * 3.8;
              const pz = z + Math.cos(h) * shift + Math.sin(h) * 3.8;
              simCars.push({ id: j, spec: BODY_SPECS[kind], x: px, z: pz, y: g.terrain.heightAt(px, pz), h,
                color: new Color(['#21788a', '#b86c32', '#a32839', '#34378b'][j]), brake: 1, blink: 0, izs: null });
            }
          }
          traffic.update = () => traffic.view.writeCars(simCars, g.camera.position.x, g.camera.position.z,
            name === 'noc' ? 1 : 0, 0, g.camera.position.y);
          window.__moveShot = step => {
            window.__shotStep = step;
            for (const [j, id] of demo.entries()) {
              const [px, pz] = crowdPos[j], move = step * (j % 2 ? 0.18 : -0.18);
              demoPeople.setState(id, 1); // WALK
              demoPeople.setGait(id, step * 1.4 + j, 1);
              demoPeople.setTransform(id, px + move, g.terrain.heightAt(px + move, pz), pz, move > 0 ? Math.PI / 2 : -Math.PI / 2);
            }
            for (const c of simCars) {
              c.x += 0.45 * Math.sin(h);
              c.z += 0.45 * Math.cos(h);
              c.y = g.terrain.heightAt(c.x, c.z);
            }
          };
        }, { name, hour, old });
        await page.waitForFunction((name) => {
          const g = window.game, p = g.player.pos, w = g.world;
          return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 450) && !w.lodPending && !w.pendingApply
            && (name !== 'dav' || g.attractions.newYear.crowdsBuilt);
        }, name, { timeout: 75_000 * T });
        await page.evaluate(async (name) => {
          const g = window.game;
          if (name === 'noc') {
            // Rozpočet snímku jinak na pomalé Mese dokončuje mapy lamp i po usazení kamery.
            const lamps = g.city.lamps;
            lamps.pump(Infinity);
            lamps.updateLight(g.renderer, g.camera.position, true, Infinity);
            lamps.updateLight(g.renderer, g.camera.position, true, Infinity);
          }
          await g.waitSim(0.5);
        }, name);
        if (name === 'tramvaj' || name === 'noc') {
          const seen = await page.evaluate(() => window.game.transitSys.cars.some(c => c.temp && c.line.route.short === '9' && c.mesh.visible));
          if (!seen) throw Error('Devítka v záběru není viditelná.');
        }
        for (let step = 0; step < steps; step++) {
          if (step) await page.evaluate(async (step) => {
            const g = window.game;
            window.__moveShot(step);
            // U pořízených párů oba průchody vždy renderují stejný stav animace i kamery.
            await g.waitSim(0.1);
          }, step);
          if (i && fallback) console.log('  zhuštění na shodném snímku:', await page.evaluate(() => {
            const g = window.game, r = g.renderer, gl = r.getContext(), meshes = [];
            g.scene.traverse(obj => { if (obj.userData.fallbackInstances) meshes.push(obj); });
            if (!meshes.length) throw Error('Chybí dávky k ověření zhuštění.');
            const sample = () => {
              r.render(g.scene, g.camera);
              const error = gl.getError();
              if (error !== gl.NO_ERROR) throw Error(`WebGL: ${error}`);
              const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
              gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data);
              const { calls, triangles } = r.info.render;
              return { calls, triangles, data };
            };
            const compact = sample();
            let plain;
            try {
              for (const mesh of meshes) { mesh.userData.fallbackInstances = false; mesh._visibilityChanged = true; }
              plain = sample();
            } finally {
              for (const mesh of meshes) { mesh.userData.fallbackInstances = true; mesh._visibilityChanged = true; }
            }
            let pixelDiff = 0, lit = 0;
            for (let j = 0; j < compact.data.length; j += 4) {
              lit |= compact.data[j] | compact.data[j + 1] | compact.data[j + 2];
              if (Math.max(Math.abs(compact.data[j] - plain.data[j]), Math.abs(compact.data[j + 1] - plain.data[j + 1]), Math.abs(compact.data[j + 2] - plain.data[j + 2])) > 2) pixelDiff++;
            }
            if (!lit || compact.triangles !== plain.triangles || compact.calls > plain.calls || pixelDiff > compact.data.length / 4 * 0.001) {
              throw Error(`Rozdílný výstup: ${plain.triangles} → ${compact.triangles} trojúhelníků, ${pixelDiff} pixelů.`);
            }
            return { draw: [plain.calls, compact.calls], triangles: compact.triangles, pixelDiff };
          }));
          await page.screenshot({ path: `${out}/${name}-${tag}${step ? '-' + step : ''}.png` });
        }
        console.log(tag, name, await page.evaluate(() => {
          const { calls, triangles } = window.game.renderer.info.render;
          return { calls, triangles };
        }));
      }
      if (errors.length) throw Error(errors.slice(0, 10).join('\n'));
    } finally { await page.close(); }
  }
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
