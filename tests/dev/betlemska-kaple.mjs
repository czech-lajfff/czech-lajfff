// Kamera 03 převzata z tests/dev/audit-3.mjs (vlna4/audit-3, #521).
// --baseline jen pro referenční main bez vlastního modelu.
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal, BBOX } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// ID, poloha očí (lat/lon), azimut od severu (°), sklon dolů (°), výška nad terénem (m).
const views = [
  ['03-betlemske', 50.084194, 14.417861, 265, -5, 1.7],
  ['proti-kapli', 50.08402075, 14.41706612, 40, -9, 1.7],
];
const baseline = process.argv.includes('--baseline');
const out = process.env.KAPLE_OUT ?? 'test-results/betlemska-kaple';
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await installIprLodProbe(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Datum auditu (11. 12. 2026), fixováno na 12:00 SEČ nezávisle na hodinách hostitele.
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  if (await page.locator('#title-modes').isHidden()) await page.click('[aria-controls="title-modes"]');
  await page.click('[data-mode="real-life"]');
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = g.city.weather.wet = 0;
  });

  for (const [id, lat, lon, azimuth, pitch, height] of views) {
    if (lat < BBOX.south || lat > BBOX.north || lon < BBOX.west || lon > BBOX.east) {
      throw new Error(`${id}: stanoviště mimo výřez Prahy`);
    }
    await page.evaluate(([x, z, azimuth, pitch, height]) => {
      const g = window.game;
      const yaw = (180 - azimuth) * Math.PI / 180;
      g.player.spawn(x, z, yaw);
      g.player.avatar.root.visible = false;
      g.rig.yaw = yaw;
      g.rig.update = () => {
        const eyeY = g.terrain.heightAt(x, z) + height;
        g.camera.position.set(x, eyeY, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, eyeY - Math.tan(pitch * Math.PI / 180) * 10, z + Math.cos(yaw) * 10);
      };
    }, [...toLocal(lat, lon), azimuth, pitch, height]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.camera.position;
      const { missing, total } = g.world.missingAround(p.x, p.z);
      return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
    }, null, { timeout: 60000 * T });
    await waitForSim(page, 8, Math.max(30_000, (8) * 6000));
    const sample = await page.evaluate((baseline) => {
      const g = window.game, r = g.renderer, l = g.landmarks;
      const { live, today, hour } = g.time;
      if (!live || today.y !== 2026 || today.m !== 12 || today.d !== 11 || hour !== 12) {
        throw new Error('Herní hodiny nejsou v živém režimu dne auditu.');
      }
      const site = l.sites.find(s => s.name === 'Betlémská kaple');
      const [x, z] = [-273.15, 350.85];
      const c = Math.cos(-0.09066), s = Math.sin(-0.09066);
      const hit = (u, v) => {
        const px = x + u * c - v * s, pz = z + u * s + v * c;
        return g.collision.resolve(px, pz, 0.4, g.collision.groundAt(px, pz).y).hit;
      };
      for (let u = -13; u <= 12; u++) {
        if (!hit(u, 16.9)) throw new Error('Chybí kolize jižní stěny.');
        if (hit(u, 18)) throw new Error('Jižní chodník není průchozí.');
      }
      const segments = g.collision.segmentsNear(x, z, 35);
      if (segments.some(s => s.id === 173149696) !== baseline || segments.filter(s => s.id === 179183377).length !== 4)
        throw new Error('OSM kolize neodpovídají testované větvi.');
      if (!baseline) {
        const joint = segments.filter(s => {
          const dx = s.bx - s.ax, dz = s.bz - s.az;
          const t = ((-261.85 - s.ax)*dx + (348.75 - s.az)*dz) / (dx*dx + dz*dz);
          return t >= 0 && t <= 1 && Math.hypot(s.ax + t*dx + 261.85, s.az + t*dz - 348.75) < .001;
        });
        if (joint.length !== 1 || joint[0].id !== 179183377) throw new Error('Společná hrana nemá jedinou kolizi.');
      }
      // Oba konce hřebene IPR 84959 v geometrii workeru i po výměně většího bloku.
      const key = '-1,0', { mesh, range } = window.iprLodBlock(key);
      for (const [rx, rz] of [[-263.4, 341.2], [-259, 356]]) {
        const has = (raw, start = 0, count = raw.count) => {
          const p = window.iprLodView(raw);
          // blok LOD ukládá vrcholy po 1/32 m: odchylka nejvýš půl kroku v každé ose
          const limit = p === raw ? .001 : .028;
          for (let i = start; i < start + count; i++)
            if (Math.hypot(p.getX(i) - rx, p.getY(i) - 16.3, p.getZ(i) - rz) < limit) return true;
          return false;
        };
        if (!g.buildings.tiles.get(key).meshes.some(m => has(m.geometry.attributes.position))
          || !has(mesh.geometry.attributes.position, range.vertexStart, range.vertexCount))
          throw new Error('V LOD0 nebo LOD1 chybí hřeben IPR 84959.');
      }
      const entry = l.batches.withLod.find(e => e.matrix.elements[12] === x && e.matrix.elements[14] === z);
      const proxy = l.farProxies.get('betlemskaKaple');
      if (!baseline) {
        if (!site?.placed || !entry || entry.hidden || entry.handoff || !proxy?.hidden) {
          throw new Error('Po načtení musí být vidět jen přesný model kaple.');
        }
        // Na druhém stanovišti i první kameře vynutit nejhrubší model a zkontrolovat právě jednu instanci.
        l.batches.setLevel(entry, 2, 0);
        const instances = entry.slots.flatMap(slot => slot.inst.filter(Boolean));
        if (entry.level !== 2 || instances.filter(i => i.batch.mesh.getVisibleAt(i.id)).length !== 1) {
          throw new Error('Hrubší kaple není právě jedna viditelná instance.');
        }
        l.batches.setLevel(entry, 0, 0);
      } else if (site || entry || proxy) throw new Error('--baseline patří na nezměněný main.');

      const sm = r.shadowMap, renderShadow = sm.render, auto = sm.autoUpdate;
      let shadowCalls = 0, shadowTris = 0;
      sm.render = function (...args) {
        const { calls, triangles } = r.info.render;
        renderShadow.apply(this, args);
        shadowCalls = r.info.render.calls - calls;
        shadowTris = r.info.render.triangles - triangles;
      };
      const render = () => {
        r.render(g.scene, g.camera);
        const { calls, triangles } = r.info.render;
        return { calls, triangles, shadowCalls, shadowTris };
      };
      try {
        sm.autoUpdate = true;
        const withChapel = render();
        if (baseline) return withChapel;
        l.batches.setVisible(entry, false);
        const without = render();
        l.batches.setVisible(entry, true);
        render();
        const delta = Object.fromEntries(Object.keys(withChapel).map(key => [key, withChapel[key] - without[key]]));
        if (delta.calls !== 0 || delta.triangles < 1 || delta.triangles > 1500) {
          throw new Error(`Rozpočet kaple: ${JSON.stringify(delta)}.`);
        }
        return { ...withChapel, delta };
      } finally {
        sm.render = renderShadow;
        sm.autoUpdate = auto;
      }
    }, baseline);
    await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 87 });
    console.log(id, sample);
  }
  // Jeden nástup na chodník a oběma směry běžným ovládáním.
  const path = [-12, 12].map(u => [-273.15 + u*Math.cos(-.09066) - 18*Math.sin(-.09066),
    350.85 + u*Math.sin(-.09066) + 18*Math.cos(-.09066)]);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    delete g.rig.update;
    g.player.avatar.root.visible = true;
    g.player.spawn(x, z, Math.PI / 2);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, path[0]);
  for (const end of [path[1], path[0]]) {
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(([x, z]) => {
        const g = window.game, p = g.player.pos;
        g.rig.yaw = Math.atan2(x - p.x, z - p.z);
        return Math.hypot(x - p.x, z - p.z) < .7 && Math.abs(g.collision.groundAt(p.x, p.z).y - p.y) < .3;
      }, end, { timeout: 30000 * T });
    } finally { await page.keyboard.up('KeyW'); }
  }
  console.log('✓ IPR 84959 v LOD0 i LOD1, pěšky podél jižní stěny tam a zpět.');
  if (errors.length) throw new Error(`Chyby v konzoli:\n${errors.join('\n')}`);
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
