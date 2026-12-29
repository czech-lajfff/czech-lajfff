// Dva obvody, výplatní přechod a držení E; přejezdy mezi cíli zkracujeme přemístěním.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game?.roads.graph && window.game.canTravel, null, { timeout: 180000 });
  await checkRenderer(page);
  await page.evaluate(() => { window.game.setPaused(false); window.game.hud.closeDialog(); window.game.phone.toggle(false); window.game.maps.toggleBig(false); });
  await page.evaluate(async () => {
    const g = window.game;
    if (g.waste) {
      g.player.spawn(0,0);
      g.time.setDate(2026,12,31); g.time.seconds = 23.5*3600;
      if (g.waste.start(false) || g.waste.shift) throw Error('Svoz vznikl v davu');
      g.time.setDate(2026,6,15);
      g.time.seconds = 13*3600; g.player.spawn(-174.3,-10.1);
      if (!g.waste.start(false)) throw Error('Chybí aktivní vůz před oslavou');
      const {truck, bin} = g.waste.shift;
      if (truck.carSpec?.body !== 'wasteTruck') throw Error('Směna nepoužila svozovou karoserii');
      const { wheelSpots } = await import('/src/vehicles/carGeometry.ts');
      if (wheelSpots(truck.carSpec).length !== 6) throw Error('Svozový vůz nemá tři nápravy');
      if (truck.isDetailed) throw Error('Svozová karoserie opustila dávku CarBatch');
      const { carBatchGeometry } = await import('/src/vehicles/carBatch.ts');
      const { triCount } = await import('/src/vehicles/colorGeo.ts');
      if (triCount(carBatchGeometry('wasteTruck', 0)) > 600 || triCount(carBatchGeometry('wasteTruck', 1)) > 150)
        throw Error('Karoserie překročila rozpočet trojúhelníků');
      g.vehicles.update(0.016);
      if (!Array.from({ length: g.vehicles.parkedCars.count }, (_, i) => g.vehicles.parkedCars.bodyAt(i)?.body).includes('wasteTruck'))
        throw Error('Svozový vůz se nekreslí v CarBatch');
      g.vehicles.enter(truck);
      g.time.setDate(2026,12,31); g.time.seconds = 23.5*3600;
      g.waste.update(.016);
      if (g.waste.shift || g.vehicles.current || truck.model.root.parent || bin.parent) throw Error('Vůz zůstal v davu');
      g.hud.closeDialog();
      g.time.setDate(2026,6,15);
    }
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    // Stanoviště OSM na Starém Městě (tentýž start i na základu bez nové vrstvy).
    g.player.spawn(-174.3, -10.1);
  });

  if (process.env.WASTE_REVIEW_SHOT) {
    await page.evaluate(() => {
      const g = window.game;
      if (!g.waste.start(false)) throw Error('Směnu nelze zahájit pro záběr hodnocení');
      g.waste.act('ap:waste:end');
      if (!g.hud.dialogOpen) throw Error('Po směně se neotevřelo hodnocení');
      g.setPaused(false);
      for (const el of document.querySelectorAll('#hud,#minimap,.hud,#prompt,#toasts')) el.style.visibility = 'hidden';
    });
    await page.screenshot({ path: process.env.WASTE_REVIEW_SHOT });
  // Volitelný pár snímků: stejný bod silničního grafu, oko, čas i počasí na obou větvích.
  } else if (process.env.WASTE_SHOT) {
    await page.evaluate(() => {
      const g = window.game;
      const snap = g.roads.graph.nearest(g.player.pos.x, g.player.pos.z, 'car', 100);
      const at = g.roads.graph.pointAt(snap.edge, snap.s);
      if (g.waste && !g.waste.start(false)) throw Error('Směnu nelze zahájit');
      const y = g.collision.groundAt(at.x, at.z, -Infinity).y;
      const sn = Math.sin(at.h),
        cs = Math.cos(at.h);
      g.rig.update = () => {
        g.camera.position.set(at.x + 3.7 * cs - 7 * sn, y + 2.7, at.z - 3.7 * sn - 7 * cs);
        g.camera.lookAt(at.x, y + 1.15, at.z);
      };
      if (g.waste) {
        const job=g.waste, s=job.shift, v=s.truck, stop=s.route[0];
        g.vehicles.enter(v); job.update(.02); g.vehicles.tryExit();
        const use=()=>{g.offers.length=0;job.update(.02);g.offers.find(o=>o.key==='KeyE').action();};
        g.player.spawn(stop.x,stop.z);use();
        const rearDistance = v.carSpec.length / 2 + 0.15;
        g.player.spawn(v.pos.x-rearDistance*sn+cs,v.pos.z-rearDistance*cs-sn,at.h);use();
        g.input.setVirtual('KeyE',1);for(let i=0;i<120;i++)job.update(1/60);
        if (s.bin.lid.rotation.x >= -0.5) throw Error('Víko nádoby se při zdvihu neotevřelo');
        // Držet pohyblivou nádobu v půli zdvihu až do pořízení snímku.
        g.input.setVirtual('KeyE',0);job.update=()=>{};
      } else g.player.setVisible(false);
      for (const el of document.querySelectorAll('#hud,#minimap,.hud,#prompt,#toasts')) el.style.visibility = 'hidden';
    });
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
    await page.screenshot({ path: process.env.WASTE_SHOT });
  } else {
    for (const [district, mode] of [['oldTown', 'short'], ['vinohrady', 'short'], ['holesovice', 'real']]) {
      await page.evaluate(() => { window.game.setPaused(false); window.game.hud.closeDialog(); window.game.phone.toggle(true); });
      await page.click('#phone [data-a="waste"]');
      await page.click('#phone [data-a="ap:waste:area:' + district + '"]');
      await page.click('#phone [data-a="ap:waste:' + mode + '"]');
      const result = await page.evaluate(() => {
        const g = window.game,
          job = g.waste,
          s = job.shift;
        if (!s) throw Error('Trasa chybí');
        // náklon nádoby proti vozu (na svahu je nakloněný celý vůz i se závěsem)
        const tipAngle = ({ bin, truck }) => {
          const q = truck.model.root.quaternion.clone().invert().multiply(bin.quaternion), a = 2 * Math.atan2(q.x, q.w);
          return Math.abs(a) < 1e-6 ? 0 : a;
        };
        g.phone.toggle(false);
        const initial = g.economy.money,
          v = s.truck;
        const act = () => {
          g.offers.length = 0;
          job.update(0.02);
          if (job.shift !== s) throw Error('Směna skončila při nabídce interakce: ' + s.phase);
          const offer = g.offers.find((o) => o.key === 'KeyE');
          if (!offer) throw Error('Chybí interakce: ' + s.phase);
          offer.action();
        };
        for (const at of s.route) {
          g.vehicles.enter(v);
          v.pos.set(at.drive.x, g.collision.groundAt(at.drive.x, at.drive.z, -Infinity).y, at.drive.z);
          if (s.real) {
            job.act('ap:waste:end');
            if (!job.shift) throw Error('Směna skončila uvnitř vozu');
            job.update(3600); // hodina práce bez čekání v reálném čase
          }
          v.speed = 1;
          job.update(0.02);
          if (s.phase !== 'drive') throw Error('Svoz za jízdy');
          v.speed = 0;
          job.update(0.02);
          g.vehicles.tryExit();
          g.player.spawn(at.x, at.z);
          act();
          g.player.spawn(v.pos.x - 3.5 * Math.sin(v.heading), v.pos.z - 3.5 * Math.cos(v.heading));
          act();
          const step = 1 / 60;
          const angles = () => [tipAngle(s), s.lift.rotation.x, s.bin.lid.rotation.x];
          const checkStep = (before) => {
            const after = angles();
            if (after.some((angle, i) => Math.abs(angle - before[i]) > 0.02))
              throw Error('Úhel nádoby, příčky nebo víka přeskočil mezi snímky');
            return after;
          };
          const runHeldFrames = (frames) => {
            g.input.setVirtual('KeyE', 1);
            let previous = angles();
            for (let frame = 0; frame < frames; frame++) {
              job.update(step);
              if (job.shift !== s) throw Error('Směna skončila při držení vyklápěče, snímek ' + frame);
              previous = checkStep(previous);
            }
          };
          if (s.index === 0 && !s.real) {
            // Předčasné puštění v polovině zdvihu musí plynule navázat spuštěním (u hodinové mzdy by přidalo čas).
            runHeldFrames(120);
            if (tipAngle(s) < 1 || s.bin.lid.rotation.x > -0.5)
              throw Error('Nádoba nebo víko se do poloviny zdvihu neotevřely');
            g.input.setVirtual('KeyE', 0);
            let previous = angles(), frames = 0;
            while (tipAngle(s) > 0 && frames++ < 600) {
              job.update(step);
              previous = checkStep(previous);
            }
            if (s.phase !== 'tip' || tipAngle(s) !== 0) throw Error('Nevysypaná nádoba má zůstat zavěšená dole');
            runHeldFrames(600);
            if (s.phase !== 'return') throw Error('Opakovaný cyklus nádobu nevysypal');
          } else {
            // Celý cyklus proběhne i při nepřerušeném držení: zdvih, výdrž i spuštění.
            runHeldFrames(600);
            if (s.phase !== 'return') throw Error('Celý cyklus se po deseti sekundách nevrátil');
          }
          if (tipAngle(s) !== 0 || Math.abs(s.lift.rotation.x) > 1e-8 || Math.abs(s.bin.lid.rotation.x) > 1e-8)
            throw Error('Předání nádoby do rukou neproběhlo v nulovém úhlu');
          g.input.setVirtual('KeyE', 0);
          g.player.spawn(at.x, at.z);
          act();
          if (s.bin.lid.rotation.x !== 0) throw Error('Víko se po návratu z výklopu nezavřelo');
          const served = s.bins[s.route.indexOf(at)];
          if (job.shift === s && (!served.parent || Math.hypot(served.position.x - at.x, served.position.z - at.z) > 2.3))
            throw Error('Vrácená nádoba nezůstala na stanovišti');
          if (s.real) {
            // Jeden fyzikální zásah za souvislé couvání a sekundu překryvu se stojící tramvají.
            const source = job.trams;
            s.tramCheckIn = 0;
            job.trams = () => [{ kind: 'tram', x: v.pos.x, z: v.pos.z, heading: v.heading, length: 30, width: 2.45, speed: 0, dwell: 0 }];
            job.update(1.1);
            job.trams = source;
            v.speed = -1;
            g.vehicles.impact(v, 5, 0.5);
            g.vehicles.impact(v, 5, 0.5);
            v.speed = 0;
            job.act('ap:waste:end');
            break;
          }
        }
        job.update(0.02);
        const summary = document.querySelector('#dialog')?.textContent ?? '';
        const has = (cs, en) => summary.includes(cs) || summary.includes(en);
        if (!has('Hodnocení:', 'Rating:') || !has('Vynechané nádoby:', 'Bins missed:') ||
            !has('Nádoby nevrácené na místo:', 'Bins not returned to their place:') || !has('Zdržení tramvaje:', 'Tram delay:') ||
            !has('Škrábance při couvání:', 'Reversing scrapes:') || !has('Čas směny:', 'Shift time:'))
          throw Error('Výsledek směny nemá měřitelné položky: ' + summary);
        if (s.real && (!has('Zdržení tramvaje: 1\u00a0s', 'Tram delay: 1 s') ||
            !has('Škrábance při couvání: 1', 'Reversing scrapes: 1')))
          throw Error('Hodnocení nezměřilo blokaci tramvaje nebo souvislé couvání: ' + summary);
        const career = g.phone.extraApps.find(app => app.id === 'career')?.open()?.[1] ?? '';
        if (!career.includes('data-career="waste"')) throw Error('Hodnocení se nepropsalo do kariéry');
        g.hud.closeDialog();
        return {
          done: job.shift === null && !g.vehicles.vehicles.includes(v),
          pay: g.economy.money - initial,
          count: s.index,
          review: summary,
        };
      });
      assert.deepEqual({ done: result.done, pay: result.pay, count: result.count },
        mode === 'short' ? { done: true, pay: 135, count: 3 } : { done: true, pay: 140, count: 1 });
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
