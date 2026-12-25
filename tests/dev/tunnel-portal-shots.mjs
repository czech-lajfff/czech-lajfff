// Reference images of all tunnel mouths: daytime/night-time, driver-height and overhead.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const out = process.argv.find((arg) => arg.startsWith('--out='))?.slice(6) ?? 'test-results/tunnel-portals';
const only = process.argv.find((arg) => arg.startsWith('--only='))?.slice(7).split(',');
const showTraffic = process.argv.includes('--traffic');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: Number(process.env.TUNNEL_WIDTH ?? 1280), height: Number(process.env.TUNNEL_HEIGHT ?? 720) }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5190/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await page.waitForFunction(() => !!window.game?.roads?.graph?.d?.tunnels, null, { timeout: 90_000 });
  await clearWeather(page);

  const drive = process.argv.find(arg => arg.startsWith('--drive='))?.slice(8).split('/');
  if (drive) {
    const [tube, end = 0] = drive.map(Number);
    assert.ok(Number.isInteger(tube) && [0, 1].includes(end), 'Pro --drive uveď ID tubusu a konec 0 nebo 1.');
    const frames = await page.evaluate(({ tube, end }) => {
      const g = window.game, bore = g.vehicles.bores.find(bore => bore.id === tube);
      if (!bore) throw new Error(`Neznámý tubus ${tube}.`);
      const points = end ? [...bore.axis].reverse() : bore.axis;
      const station = [0];
      for (let i = 1; i < points.length; i++) {
        station.push(station[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
      }
      const at = distance => {
        if (distance < 0) {
          const [a, b] = points, t = distance / station[1];
          const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          return { x, z, y: g.collision.groundAt(x, z, Infinity).y };
        }
        const i = station.findIndex(value => value >= distance && value > 0) - 1;
        if (i < 0) throw new Error('Záběr je mimo osu tubusu.');
        const a = points[i], b = points[i + 1], t = (distance - station[i]) / (station[i + 1] - station[i]);
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
      };
      // Rychlost kamery 10 m/s; krok 5 m představuje 0,5 s.
      return Array.from({ length: 21 }, (_, frame) => {
        const offset = -60 + frame * 5, s = bore.portalInsets[end] + offset;
        return { from: at(s), to: at(s + 5), offset };
      });
    }, { tube, end });
    await page.evaluate(() => {
      const g = window.game;
      g.time.setDate(2026, 6, 15);
      g.time.seconds = 13 * 3600;
      g.time.paused = true;
      g.city.realWeather = false;
      g.city.weather.force('clear', 999, true);
      g.roads.traffic.enabled = false;
      document.querySelectorAll('#hud,#minimap,.hud,#stream-status').forEach(element => { element.style.visibility = 'hidden'; });
    });
    for (const [index, frame] of frames.entries()) {
      await page.evaluate(({ from, to }) => {
        const g = window.game;
        g.player.spawn(from.x, from.z, 0, from.y);
        g.player.avatar.root.visible = false;
        g.rig.update = () => {
          g.camera.up.set(0, 1, 0);
          g.camera.position.set(from.x, from.y + 1.65, from.z);
          g.camera.lookAt(to.x, to.y + 1.65, to.z);
          g.roads.updateCull(g.camera.position);
        };
        g.rig.update();
      }, frame);
      await page.waitForFunction(() => {
        const g = window.game, p = g.player.pos;
        return !g.world.missingAround(p.x, p.z).missing && !g.terrain.uploading && g.world.pendingApply === 0;
      }, null, { timeout: 90_000 });
      const time = String(index).padStart(2, '0');
      await page.screenshot({ path: path.join(out, `jizda-${tube}-${end}-${time}.jpg`), quality: 90 });
    }
    assert.deepEqual(errors, [], errors.join(' | '));
    console.log(`Kamera řidiče: ${frames.length} snímků, −60 až +40 m, interval 0,5 s.`);
  } else {
    const portals = await page.evaluate(() => {
      const g = window.game;
      const bores = [...g.vehicles.bores].sort((a, b) => a.id - b.id);
      if (bores.length !== 5) throw new Error(`Očekáváno pět tubusů a deset portálů, načteno ${bores.length}.`);
      return bores.flatMap((bore) => [0, 1].map((end) => {
        const axis = end ? [...bore.axis].reverse() : bore.axis;
        const atDistance = (distance) => {
          let walked = 0;
          for (let i = 1; i < axis.length; i++) {
            const a = axis[i - 1], b = axis[i], length = Math.hypot(b.x - a.x, b.z - a.z);
            if (walked + length >= distance) {
              const t = (distance - walked) / (length || 1);
              return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t };
            }
            walked += length;
          }
          return { ...axis.at(-1) };
        };
        const inset = bore.portalInsets[end];
        const p = atDistance(inset);
        const q = atDistance(inset + 1);
        const approach = axis[0];
        const dx = q.x - p.x, dz = q.z - p.z, length = Math.hypot(dx, dz);
        const sample = atDistance(inset + 2);
        return {
          id: bore.id,
          end,
          x: p.x,
          z: p.z,
          y: p.y,
          ix: dx / length,
          iz: dz / length,
          approachX: approach.x,
          approachZ: approach.z,
          halfWidth: bore.halfWidth,
          inset,
          sampleCover: g.terrain.heightAt(sample.x, sample.z) - sample.y - 5,
        };
      }));
    });

    const views = [
      { name: 'zepredu', distance: 30, height: 10, fromApproach: true },
      { name: 'shora', distance: 2, height: 30, overhead: true },
      ...[10, 25, 50].flatMap(distance => [2, 5, 12].map(height =>
        ({ name: `pred-${distance}m-vyska-${height}m`, distance, height }))),
    ];
    const selectedViews = process.argv.find(arg => arg.startsWith('--views='))?.slice(8).split(',');
    if (selectedViews) assert.ok(selectedViews.every(name => views.some(view => view.name === name)), 'Neznámý pohled v --views.');
    for (const portal of portals) {
      const stem = `tubus-${portal.id}-${portal.end ? 'konec' : 'zacatek'}`;
      if (only && !only.some(part => stem.includes(part))) continue;
      for (const time of [{ name: 'den', hour: 13 }, { name: 'noc', hour: 23 }]) {
        for (const view of views) {
          if (selectedViews && !selectedViews.includes(view.name)) continue;
          await page.evaluate(({ p, time, view, showTraffic }) => {
            const g = window.game;
            const x = (view.fromApproach ? p.approachX : p.x) - p.ix * view.distance;
            const z = (view.fromApproach ? p.approachZ : p.z) - p.iz * view.distance;
            const ground = g.terrain.heightAt(x, z);
            g.time.setDate(2026, 6, 15);
            g.time.seconds = time.hour * 3600;
            g.time.paused = true;
            g.city.realWeather = false;
            g.city.weather.force('clear', 999, true);
            g.city.weather.wet = 0;
            g.city.weather.snowCover = 0;
            g.player.spawn(x, z);
            g.player.avatar.root.visible = false;
            g.roads.traffic.enabled = showTraffic;
            document.querySelectorAll('#hud,#minimap,.hud').forEach((element) => { element.style.visibility = 'hidden'; });
            // A raised but still 30 m distant frontal view stays outside bridges above low portals.
            const eyeY = (view.overhead ? g.terrain.heightAt(p.x, p.z) : ground) + view.height;
            const tx = p.x + p.ix * (view.overhead ? 9 : 0);
            const tz = p.z + p.iz * (view.overhead ? 9 : 0);
            const ty = p.y + (view.overhead ? 1 : 2.4);
            g.rig.update = () => {
              g.camera.up.set(0, 1, 0);
              if (view.overhead) g.camera.up.set(0, 0, -1);
              g.camera.position.set(x, eyeY, z);
              g.camera.lookAt(tx, ty, tz);
              g.roads.updateCull(g.camera.position);
            };
            g.rig.update();
          }, { p: portal, time, view, showTraffic });
          await page.waitForFunction(() => {
            const g = window.game;
            const p = g.player.pos;
            return !g.world.missingAround(p.x, p.z).missing && !g.terrain.uploading && g.world.pendingApply === 0;
          }, null, { timeout: 90_000 });
          await page.waitForTimeout(350);
          const file = path.join(out, `${stem}-${view.name}-${time.name}.jpg`);
          await page.screenshot({ path: file, quality: 90 });
          console.log(file);
        }
      }
    }
    assert.deepEqual(errors, [], `Chyby v konzoli: ${errors.join('; ')}`);
  }
} finally {
  await browser.close();
}
