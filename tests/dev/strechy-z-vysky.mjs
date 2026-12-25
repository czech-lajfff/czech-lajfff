// GAME_URL=http://localhost:5173/ node tests/dev/strechy-z-vysky.mjs [adresář] [--only=centrum,smichov,vinohrady] [--probe] [--street] [--melting] [--motion] [--quality=ultra]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { installDrawLayers } from '../lib/draw-layers.mjs';

const locations = {
  centrum: [50.087825, 14.406039, 1, 0.30],
  smichov: [50.071816, 14.403970, 0.64, -1],
  vinohrady: [50.077954, 14.450511, -1, 0.74],
};
const melting = process.argv.includes('--melting');
const motion = process.argv.includes('--motion');
const winter = [2026, 12, 22];
const snowLevels = [0, 0.2, 0.4, 0.7, 1];
const states = melting ? snowLevels.map(snow => [`snih-${snow}`, winter, 12, snow]) : [
  ['leto', [2026, 6, 21], 12, 0],
  ['zima', [2026, 12, 22], 12, 0.4],
  ['zapad', [2026, 6, 21], 21.25, 0],
];
const date = states[0][1];
const out = process.argv[2] ?? 'test-results/strechy-z-vysky';
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const selected = Object.entries(locations).filter(([id]) => !only || only.includes(id));
const heights = process.argv.includes('--street') ? [0] : melting ? [0, 150] : [0, 150, 300, 600];
const vinohradyStreet = [50.078162, 14.449359, 0.62, -1];
assert.equal(selected.length, only?.length ?? Object.keys(locations).length, 'Počet vybraných zastavení');
const probe = process.argv.includes('--probe');
assert(!motion || melting, 'Záznam pohybu vyžaduje --melting');
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({ longRun: true });
const width = Number(process.env.AUDIT_WIDTH ?? 1280);
const height = width * 9 / 16;
const metrics = [];
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width, height }, locale: 'cs-CZ' });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, date);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  const quality = process.argv.find(a => a.startsWith('--quality='))?.slice(10) ?? 'medium';
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    g.time.paused = true;
    window.__snow = 0;
    Object.defineProperty(g.city.weather, 'snowCover', { get: () => window.__snow, set: () => {} });
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await page.evaluate(installDrawLayers);
  for (const [site, location] of selected) for (const altitude of heights) {
    const [lat, lon, dx, dz] = site === 'vinohrady' && !altitude ? vinohradyStreet : location;
    const [x, z] = toLocal(lat, lon);
    const slope = altitude ? -0.5 - altitude / 1800 : 0.37;
    await page.evaluate(([x, z, date, dx, dz, altitude, slope]) => {
      const g = window.game, w = g.city.weather;
      g.time.setDate(...date);
      g.time.seconds = 12 * 3600;
      g.city.realWeather = false;
      w.force('clear', 999, true);
      w.wet = 0;
      g.player.spawn(x, z);
      const support = g.collision.groundAt(x, z, Infinity);
      const y = support.y + (altitude || g.rig.height);
      window.__auditEye = { x, y, z, dx, dz, altitude, slope };
      g.rig.update = () => {
        const { x, y, z, dx, dz, slope } = window.__auditEye;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(x + dx, y + slope, z + dz);
      };
      g.rig.update();
      g.player.avatar.root.visible = false;
    }, [x, z, date, dx, dz, altitude, slope]);
    await page.waitForFunction(() => {
      const g = window.game, { x, z } = window.__auditEye;
      return g.world.measurementStatus(x, z, g.world.loadRadius).ready && !g.terrain.uploading && !g.detail.busy;
    }, null, { timeout: 60000 * T });
    await page.evaluate(async () => {
      const g = window.game, { x, z } = window.__auditEye;
      await g.updateDetail(x, z, true);
    });
    await page.waitForFunction(() => {
      const g = window.game, { x, z } = window.__auditEye, detail = g.terrain.detail?.rect;
      return detail && x >= detail.minX && x <= detail.maxX && z >= detail.minZ && z <= detail.maxZ &&
        !g.terrain.uploading && !g.detail.busy && !g.detail.dirty;
    }, null, { timeout: 60000 * T });
    const eye = await page.evaluate(() => {
      const g = window.game, eye = window.__auditEye;
      const support = g.collision.groundAt(eye.x, eye.z, Infinity);
      eye.y = eye.altitude ? g.terrain.heightAt(eye.x, eye.z) + eye.altitude : support.y + g.rig.height;
      return { x: eye.x, y: eye.y, z: eye.z, water: support.water };
    });
    assert(Number.isFinite(eye.y), `${site}: výška oka ${eye.y}`);
    assert(!eye.water, `${site}: kamera je ve vodě (${JSON.stringify(eye)})`);
    for (const [state, date, hour, snow] of states) {
      await page.evaluate(async ([date, hour, snow]) => {
        const g = window.game;
        g.time.setDate(...date);
        g.time.seconds = hour * 3600;
        window.__snow = snow;
        await g.waitSim(0.55);
      }, [date, hour, snow]);
      const data = await page.evaluate(() => {
        const g = window.game, r = g.renderer;
        g.rig.update();
        r.render(g.scene, g.camera);
        return { calls: r.info.render.calls, layers: window.__drawLayers, sun: g.sky?.sun?.intensity, sky: g.sky?.hemi?.intensity,
          fog: { near: g.scene.fog.near, far: g.scene.fog.far }, snow: g.city.weather.snowCover, tone: r.toneMapping };
      });
      const file = `${site}-${altitude}-${state}.png`;
      await page.screenshot({ path: `${out}/${file}`, type: 'png' });
      metrics.push({ site, altitude, state, file, eye, ...data });
      if (motion && state === 'snih-0.4' && site === 'centrum') {
        const frames = `${out}/pohyb-${altitude}`;
        mkdirSync(frames, { recursive: true });
        for (let frame = 0; frame < 36; frame++) {
          const image = await page.evaluate(([frame, eye]) => {
            const g = window.game, r = g.renderer, camera = g.camera;
            const { dx, dz, slope } = window.__auditEye;
            const step = frame / 35 * (window.__auditEye.altitude ? 22 : 4);
            camera.position.set(eye.x + step * dz, eye.y, eye.z - step * dx);
            camera.lookAt(eye.x + dx + step * dz, eye.y + slope, eye.z + dz - step * dx);
            r.render(g.scene, camera);
            return r.domElement.toDataURL('image/png').split(',')[1];
          }, [frame, eye]);
          writeFileSync(`${frames}/${String(frame).padStart(2, '0')}.png`, Buffer.from(image, 'base64'));
        }
        console.log(`${site}: pohyb ${altitude} m, 36 snímků`);
      }
      if (probe && altitude === 150 && state !== 'zapad') {
        for (const variant of state === 'leto' ? ['stejny', 'bez-mlhy', 'bez-aces', 'pul-svetla'] : ['stejny', 'bez-snehu']) {
          if (variant === 'bez-snehu') await page.evaluate(async () => {
            window.__snow = 0;
            await window.game.waitSim(0.35);
          });
          const image = await page.evaluate(variant => {
            const g = window.game, r = g.renderer, fog = g.scene.fog, savedTone = r.toneMapping;
            const lights = g.scene.children.filter(o => o.isLight);
            const intensities = lights.map(l => l.intensity);
            if (variant === 'bez-mlhy') g.scene.fog = null;
            if (variant === 'bez-aces') r.toneMapping = 0;
            if (variant === 'pul-svetla') lights.forEach(l => { l.intensity *= 0.5; });
            try {
              r.render(g.scene, g.camera);
              return r.domElement.toDataURL('image/png').split(',')[1];
            } finally {
              g.scene.fog = fog;
              r.toneMapping = savedTone;
              lights.forEach((l,i) => { l.intensity = intensities[i]; });
            }
          }, variant);
          writeFileSync(`${out}/sonda-${site}-${state}-${variant}.png`, Buffer.from(image, 'base64'));
        }
      }
    }
    writeFileSync(out + '/metrics.json', JSON.stringify(metrics, null, 2) + '\n');
    console.log(`${site}: ${metrics.length}/${selected.length * heights.length * states.length}`);
  }
  assert.equal(metrics.length, selected.length * heights.length * states.length);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
