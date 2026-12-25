// Izolovaný hlavní průchod skupiny transit před spuštěním simulace (spawnVehicles, semínko 99).
// GAME_URL=http://localhost:5174 PW_GL=mesa xvfb-run -a node tests/dev/transit-budget.mjs vysledek.json
// Pro druhý engine přidat PW_BROWSER=firefox. Každé spuštění vytvoří novou stránku i flotilu.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, describe, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const old = [50.08745, 14.42095];
const points = [
  ['Staroměstské', ...old], ['Malostranské', 50.08830, 14.40430], ['Václavské', 50.08105, 14.42795],
  ['Noc', ...old], ['Déšť', ...old], ['Silvestr nám.', ...old], ['Silvestr most', 50.08648, 14.41135],
  ...[150, 250, 600].map(h => ['Průlet ' + h, 50.0975, 14.42, h]), ['Okolí', 50.106087, 14.271953, 500],
];
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174').href);
  const renderer = await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300000 });
  const fleet = await page.evaluate(() => game.transitSys.cars.map(c => [c.line.route.short, c.line.variant.dir, c.s]));
  const rows = [];
  for (const [name, lat, lon, alt] of points) {
    const samples = await page.evaluate(async ({ name, xz, alt }) => {
      const g = window.game, t = g.transitSys, r = g.renderer;
      let [x, z] = xz;
      if (name === 'Okolí') { x += 2000; z += 5500; await g.airport.region.ensure(); }
      for (let k = 0; ; k++) {
        g.world.update(x, z, 30);
        if (!g.world.missingAround(x, z).missing && !g.world.pendingApply) break;
        if (k > 3000) throw Error('Nedokončený streaming: ' + name);
        await new Promise(resolve => setTimeout(resolve, 16));
      }
      const eve = name.startsWith('Silvestr');
      g.time.setDate(2026, 12, eve ? 31 : 10);
      g.time.seconds = (eve ? 23.5 : name === 'Noc' ? 22 : 12) * 3600;
      g.time.paused = true;
      g.city.weather.force(name === 'Déšť' ? 'rain' : 'clear', 48, true);
      t.lineOn.clear();
      g.player.spawn(x, z);
      if (alt) g.player.pos.y = alt + (name === 'Okolí' ? g.collision.groundAt(x, z, 1e4).y : 0);
      g.rig.setMode(alt ? 16 : 6, alt ? 3.5 : 1.7, false);
      g.rig.distance = g.rig.targetDistance;
      g.rig.target.copy(g.player.pos);
      g.rig.snap();

      // Zachovat skutečný frustum culling, multi_draw i jeho fallback. Žádné odčítání celé scény.
      for (const c of g.scene.children) if (c !== t.group && !c.isLight) c.visible = false;
      r.shadowMap.enabled = false;
      const draw = () => {
        r.info.reset();
        r.render(g.scene, g.camera);
        return [r.info.render.calls, r.info.render.triangles];
      };
      const result = [];
      for (let i = 0; i < (alt ? 1 : 12); i++) {
        g.rig.yaw = alt ? (name === 'Okolí' ? 0.75 * Math.PI : 0) : Math.PI + i * Math.PI / 6;
        g.rig.pitch = alt ? 0.22 : 0.2;
        g.rig.update(0);
        t.overhead.dirty = true;
        t.updateStatics(g.camera.position);
        for (const car of t.cars) {
          if (t.lineActive(car.line) || ['funicular', 'ferry'].includes(car.kind)) t.place(car, g.player.pos);
          else t.hide(car);
        }
        t.syncBodies();
        const native = draw();
        // LOD přiřadit spoji podle čela na trati, nikoli podle rozdílně dlouhých článků PR.
        const levels = t.cars.map(car => {
          const [fx, fz] = car.line.track.sample(car.s);
          const fy = g.terrain.heightAt(fx, fz), eye = g.camera.position;
          const lod = Math.hypot(fx - eye.x, fy - eye.y, fz - eye.z) > 140 ? 1 : 0;
          for (const n of [car.mesh, ...(car.extra ?? [])]) {
            const e = t.bodyOf.get(n);
            e.batch.setGeometry(e.id, lod ? (e.far ?? e.g[1]) : e.g[0]);
          }
          return lod;
        });
        const pair = draw();
        const overhead = t.overhead.group.visible;
        t.statics.visible = t.overhead.group.visible = false;
        const vehicles = draw();
        t.statics.visible = true;
        t.overhead.group.visible = overhead;
        result.push({ camera: g.camera.matrixWorld.toArray(), native, pair, vehicles, levels });
      }
      return result;
    }, { name, xz: toLocal(lat, lon), alt });
    for (const s of samples) s.levels = hash(s.levels);
    rows.push([name, samples]);
    console.log(name, Math.max(...samples.map(s => s.pair[1])));
  }
  if (errors.length) throw Error(errors.join('\n'));
  const output = { browser: describe(browser), renderer, count: fleet.length, hash: hash(fleet), rows };
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(output));
  else console.log(JSON.stringify(output));
} finally { await browser.close(); }
