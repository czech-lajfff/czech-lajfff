// TRAM_FLEET=1: druhý modelový spoj dvanáctky na Újezdě. TRAM_BASE=1 povolí původní typ na main.
// Bez přepínače: stejná devítka v téže zastávce na obou větvích; dočasný spoj i po skončení denního provozu.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const out = process.argv[2] ?? 'test-results/tram-detail';
mkdirSync(out, { recursive: true });
const fleet = process.env.TRAM_FLEET === '1';
const side = process.argv.includes('--bok');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  for (const [site, stop] of fleet ? [['ujezd', 'Újezd']] : [['narodni', 'Národní divadlo'], ['vaclavske', 'Václavské náměstí']]) {
    if (side && site !== 'vaclavske') continue;
    const views = fleet ? [['den', 13]] : [['den', 13], ['noc', 23]];
    if (side) views.push(['30m', 13]);
    for (const [tag, hour] of views) {
      const result = await page.evaluate(async ([stop, hour, side, distant, fleet]) => {
        const g = window.game, sys = g.transitSys;
        g.time.setDate(2026, 6, 15); g.time.seconds = hour * 3600; g.time.paused = true;
        g.city.weather.force('clear', 999, true);
        const car = sys.cars.filter(c => c.line.route.short === (fleet ? '12' : '9') && c.line.variant.dir === 0)[fleet ? 1 : 0];
        const i = car.line.variant.stops.findIndex(s => s.name === stop);
        if (i < 0) throw Error(stop);
        car.temp = true; car.s = car.line.stopS[i]; car.speed = 0; car.dwell = 99999; car.stoppedAt = i; car.next = i + 1;
        const [x, z, h] = car.line.track.sample(car.s - (distant ? 0 : side ? 6 : 2));
        g.player.spawn(x, z); g.player.setVisible(false);
        document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
        const ground = () => g.terrain.heightAt(x, z);
        g.rig.update = () => {
          const along = distant ? 29.7 : fleet ? 10 : side ? 1 : 7, across = distant ? 4.2 : fleet ? 9 : side ? 6 : 4;
          g.camera.position.set(x + along*Math.sin(h) - across*Math.cos(h), ground() + 2.1, z + along*Math.cos(h) + across*Math.sin(h));
          g.camera.lookAt(x, g.camera.position.y - 0.4, z);
        };
        await g.waitSim(1.5);
        if (!car.mesh.visible || !car.mesh.children[0]?.visible) throw Error('Vůz nebo cedule v zastávce není vidět');
        const body = sys.bodyOf.get(car.mesh);
        if (!body.batch.mesh.getVisibleAt(body.id) || body.batch.mesh.getGeometryIdAt(body.id) !== body.g[0])
          throw Error('V zastávce se nekreslí detailní karoserie');
        if (fleet && car.tram === 'modern') {
          const eye = g.camera.position.clone();
          g.camera.position.copy(car.mesh.position);
          g.camera.position.x += 65;
          sys.syncBodies();
          const far = body.batch.mesh.getGeometryIdAt(body.id);
          g.camera.position.x += 100;
          sys.syncBodies();
          const shared = body.batch.mesh.getGeometryIdAt(body.id);
          const other = sys.cars.find(c => c.tram === 'kt8');
          if (shared === sys.bodyOf.get(other.mesh).g[1] || shared !== far)
            throw Error('Ve 165 m nemá moderní vůz vlastní siluetu');
          g.camera.position.copy(eye);
          sys.syncBodies();
          if (far !== body.g[1]) throw Error('V 65 m zůstala detailní karoserie');
        }
        return { typ: car.tram, cil: car.line.variant.headsign };
      }, [stop, hour, side, tag === '30m', fleet]);
      if (fleet && process.env.TRAM_BASE !== '1' && result.typ !== 'modern') throw Error('Na dvanáctce chybí moderní vůz');
      await page.waitForFunction(() => {
        const g = window.game;
        return !g.world.missingAround(g.player.pos.x, g.player.pos.z).missing && !g.world.lodPending;
      }, null, { timeout: 120000 });
      await page.screenshot({ path: `${out}/${site}-${tag}${side ? '-bok' : ''}.jpg`, quality: 92 });
      const stats = await page.evaluate(() => {
        const r = window.game.renderer.info.render;
        return [r.calls, r.triangles];
      });
      console.log(site, tag, result, stats);
      if (fleet) {
        // Průjezd 120 m za zastávkou: stejné vzorky dráhy i na pomalejší Mese.
        const maxima = await page.evaluate(async () => {
          const g = window.game, sys = g.transitSys;
          const car = sys.cars.find(c => c.temp && c.line.route.short === '12');
          const start = car.s, max = { calls: 0, tris: 0 };
          g.rig.update = () => {
            const [x, z, h] = car.line.track.sample(car.s);
            const y = g.terrain.heightAt(x, z);
            g.camera.position.set(x - 5*Math.cos(h) + 8*Math.sin(h), y + 2.2, z + 5*Math.sin(h) + 8*Math.cos(h));
            g.camera.lookAt(x, y + 1.7, z);
          };
          for (let d = 0; d <= 120; d += 2) {
            car.s = start + d;
            const [x, z] = car.line.track.sample(car.s);
            g.player.pos.set(x, g.terrain.heightAt(x, z), z);
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const r = g.renderer.info.render;
            max.calls = Math.max(max.calls, r.calls);
            max.tris = Math.max(max.tris, r.triangles);
          }
          return max;
        });
        console.log('Průjezd za Újezdem:', maxima);
        if (maxima.tris > 400000) throw Error('Průjezd překročil rozpočet trojúhelníků');
      }
    }
  }
  if (errors.length) throw Error(errors.join('\n'));
} finally { await browser.close(); }
