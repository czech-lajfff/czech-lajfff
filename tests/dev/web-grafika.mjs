// Vite v kořeni projektu. PW_GL=mesa xvfb-run -a node tests/dev/web-grafika.mjs [most,lide,let]
// Každá scéna má vlastní stránku. Předvolby střídáme nad stejným obsazením ulice.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pos, shootViews } from './lib/fixed-views.mjs';
import { checkQuality } from '../lib/fixed-scene.mjs';

const out = 'web/verejne/obrazky/grafika';
const views = [
  ['most', 50.08499, 14.41335, 50.0903, 14.403, 0.12, 0, 49],
  ['lide', 50.08735, 14.4205, 50.0876, 14.421, 0, 0],
  ['let', 50.075, 14.422, 50.091, 14.407, 0.52, 0, 530],
  ['staromestske', 50.087095, 14.42095, 50.08778, 14.42275, -.24, 0],
  ['mikulas', 50.08761, 14.42068, 50.0879025, 14.4199, -.34, 0],
  ['noc', 50.08603, 14.41749, 50.08614, 14.41793, -.02, 0],
  ['dest', 50.08197, 14.42646, 50.079, 14.4309, -.08, 0],
  ['snih', 50.07481, 14.41927, 50.0751, 14.41981, -.07, 0],
  ['auto', 50.07777, 14.442, 50.0961, 14.4215, 0, 0],
  ['tramvaj', 50.0887, 14.415, 50.081, 14.412, 0, 0],
  ['park', 50.07476, 14.41918, 50.0748, 14.4192, -.1, 0],
  ['vltava', 50.08404, 14.41286, 50.0853, 14.4111, .14, 0, 2.3],
  ['panorama', 50.0957, 14.4185, 50.0965, 14.424, .4, 0, 180],
];
const states = {
  noc: { hour: 23 },
  dest: { weather: 'rain', wet: 1 },
  snih: { date: '2026-01-15', hour: 12, weather: 'clear', snow: 1 },
};
mkdirSync(out, { recursive: true });
const only = pos[0]?.split(',') ?? views.map(v => v[0]);
for (const name of only) {
  const view = views.find(v => v[0] === name);
  if (!view) throw new Error(name);
  console.log('Příprava', name);
  await shootViews({
    views: [view], states: [{ date: '2026-06-15', hour: 14, label: name, ...states[name] }],
    out, quality: 'high', settle: name === 'lide' ? 8 : 1,
    setupPage: page => page.addInitScript(() => {
      let seed = 1765;
      Math.random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
    }),
    captureView: capture,
  });
}

async function capture(page, name) {
  await page.evaluate(async name => {
    const g = window.game;
    g.peds.update = () => {};
    if (name === 'snih') {
      const { x, z } = g.player.pos, { yaw, pitch } = g.rig;
      const eye = g.collision.groundAt(x, z).y + 1.7;
      g.rig.update = () => {
        g.camera.position.set(x, eye, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, eye - Math.tan(pitch) * 10, z + Math.cos(yaw) * 10);
      };
    }
    if (name === 'staromestske' || name === 'mikulas') {
      const { x, y, z } = g.player.pos;
      const { yaw, pitch } = g.rig;
      g.rig.update = () => {
        g.camera.position.set(x, y + 2.2, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, y + 2.2 - Math.tan(pitch) * 10, z + Math.cos(yaw) * 10);
      };
    }
    if (name === 'auto') {
      const { x, z } = g.player.pos;
      const slot = g.parking.slotsNear(x, z, 60).sort((a, b) =>
        Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      const c = Math.cos(slot.heading), s = Math.sin(slot.heading);
      const Vehicle = g.vehicles.vehicles[0].constructor;
      const car = new Vehicle('car', slot.x + c * 2.9, slot.z - s * 2.9, slot.heading, '#1f4f86', true, 'estate');
      g.vehicles.addVehicle(car, g.collision.groundAt(car.pos.x, car.pos.z).y);
      g.player.spawn(car.pos.x + c * 1.7, car.pos.z - s * 1.7, 0);
      car.paid = true;
      g.vehicles.enter(car);
      if (g.vehicles.current !== car) throw new Error('Nelze nastoupit');
      g.rig.update = () => {
        const { x, y, z } = car.pos;
        g.camera.position.set(x + 3.6 * c + 4 * s, y + 1.25, z + 4 * c - 3.6 * s);
        g.camera.lookAt(x, y + .8, z);
      };
    }
    if (name === 'tramvaj') {
      const car = g.transitSys.cars.find(c => c.line.route.short === '17' && c.line.variant.dir === 0 && c.line.variant.stops.some(p => p.name === 'Staroměstská'));
      const i = car.line.variant.stops.findIndex(p => p.name === 'Staroměstská');
      if (i < 0) throw new Error('Zastávka nenalezena');
      Object.assign(car, { temp: true, s: car.line.stopS[i], speed: 0, dwell: 99999, stoppedAt: i, next: i + 1 });
      const [x, z, h] = car.line.track.sample(car.s - 4);
      g.player.spawn(x, z, h);
      const y = g.terrain.heightAt(x, z);
      g.rig.update = () => {
        g.camera.position.set(x + 37 * Math.sin(h + .19), y + 3, z + 37 * Math.cos(h + .19));
        g.camera.lookAt(x, y + 1.8, z);
      };
    }
    if (name === 'let') {
      // Pohled od bočního okna pod křídlem. Letadlo stojí ve vzduchu jako v p2-n07-views.
      const v = g.vehicles.vehicles.find(v => v.kind === 'plane');
      const { x, z } = g.player.pos;
      g.economy.money = 100000;
      v.paid = true;
      g.vehicles.enter(v);
      v.pos.set(x, 530, z);
      v.vel.set(0, 0, 0);
      v.heading = 2.45;
      v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0 }, v.heading);
      v.airborne = true;
      v.model.root.position.copy(v.pos);
      v.model.root.quaternion.copy(v.quat);
      g.vehicles.fly = () => {};
      const local = (x, y, z) => v.pos.clone().set(x, y, z).applyQuaternion(v.quat).add(v.pos);
      g.rig.update = () => {
        g.camera.position.copy(local(1.3, 1.83, 2.1));
        g.camera.lookAt(local(10.62, -2.6, 4.92));
      };
    }
    g.player.avatar.root.visible = name === 'auto';
    window.preset = (await import('/src/settings/Settings.ts')).applyPreset;
    if (name === 'lide') {
      const s = g.people.slots;
      const people = Array.from(s.ids.slice(0, s.n), i => [s.x[i], s.y[i], s.z[i], s.heading[i]]);
      let best;
      for (const [x, y, z, a] of people) {
        if (Math.hypot(x - g.player.pos.x, z - g.player.pos.z) > 40) continue;
        const cx = x + 3.6 * Math.sin(a), cz = z + 3.6 * Math.cos(a);
        if (g.collision.resolve(cx, cz, .4, y).hit || g.collision.inside(cx, cz, y + .5)) continue;
        const score = people.reduce((n, [px, , pz]) => {
          const d = Math.hypot(px - cx, pz - cz);
          const f = (cx - px) * Math.sin(a) + (cz - pz) * Math.cos(a);
          return n + (d < 1.8 ? -10 : d < 8 && f > .87 * d ? 1 / d : 0);
        }, 0);
        if (!best || score > best.score) best = { x, y, z, cx, cz, score };
      }
      if (!best) throw new Error('Nikdo poblíž');
      const { x, y, z, cx, cz } = best;
      g.rig.update = () => {
        g.camera.position.set(cx, y + 1.65, cz);
        g.camera.lookAt(x, y + 1.12, z);
      };
    }
  }, name);
  for (const q of ['low', 'medium', 'high', 'ultra']) {
    await page.evaluate(async ({ q, name }) => {
      const g = window.game;
      g.setSettings({ ...window.preset(g.settings, q), autoQuality: false, autoResolution: false,
        weather: 'climate', fov: name === 'lide' ? 39 : 55 });
      if (name === 'snih') g.city.weather.snowCover = 1;
      await g.view.ready;
      await g.waitSim(.35);
    }, { q, name });
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading;
    }, null, { timeout: 420000 });
    await checkQuality(page, q);
    if (q === 'ultra' && name === 'auto') {
      await page.waitForFunction(() => window.game.vehicles.current?.hasShell, null, { timeout: 180000 });
    }
    if (q === 'ultra' && name === 'lide') {
      await page.waitForFunction(() => {
        const c = window.game.people.crowd;
        return c?.size && !c.building && [...c.people.values()].some(p => p.figure && p.fade >= 1);
      }, null, { timeout: 240000 });
    }
    // Číst plátno na konci běžného snímku. Další render mimo smyčku může mít neaktuální seznam stínů.
    const files = await page.evaluate(() => new Promise(resolve => {
      const g = window.game, render = g.view.render;
      g.view.render = function (...args) {
        this.render = render;
        render.apply(this, args);
        resolve(encode());
      };
      function encode() {
        const canvas = document.createElement('canvas');
        return [1280, 640].map(width => {
          canvas.width = width;
          canvas.height = width * 9 / 16;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(g.renderer.domElement, 0, 0, width, canvas.height);
          return canvas.toDataURL('image/webp', .93).split(',')[1];
        });
      }
    }));
    for (const [i, file] of files.entries()) {
      writeFileSync(`${out}/${name}-${q}${i ? '-640' : ''}.webp`, Buffer.from(file, 'base64'));
    }
    console.log(name, q, 'hotovo');
  }
}
