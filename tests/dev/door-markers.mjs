// Značka vchodu do domu: vzdálenosti, fotorežim a snímky podloubí ve dne, ulice v noci a telefonu. Běží i proti starší verzi (jen snímky).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv[2] ?? 'test-results/door-markers', quality = process.argv[3] ?? 'medium';
mkdirSync(out, { recursive: true });
// kasematy na Vyšehradě mají vlastní vchod atrakce; kamera tam stojí stranou, jinak by postava značku zakryla
const PLACES = { atrakce: toLocal(50.0651598, 14.4191723), podloubi: toLocal(50.08715, 14.41935), ulice: toLocal(50.0866, 14.4176) };
const SHOTS = [
  { name: 'podloubi-den', place: 'podloubi', hour: 13, width: 1280, height: 720 },
  { name: 'ulice-noc', place: 'ulice', hour: 22.5, width: 1280, height: 720 },
  { name: 'atrakce-den', kind: 'attractions', yaw: -.3, place: 'atrakce', hour: 13, width: 1280, height: 720 },
  { name: 'atrakce-noc', kind: 'attractions', yaw: -.3, place: 'atrakce', hour: 22.5, width: 1280, height: 720 },
  { name: 'telefon-den', place: 'podloubi', hour: 13, width: 390, height: 844, touch: true },
  { name: 'telefon-sirka-noc', place: 'ulice', hour: 22.5, width: 844, height: 390, touch: true },
];
const browser = await launchBrowser(), errors = [];
try {
  for (const touch of [false, true]) {
    const context = await browser.newContext({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 }, ...(touch && { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } }) });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await fixClock(page, [2026, 6, 15, 11]);
    await page.goto(new URL(`?quality=${quality}${touch ? '&touch=1' : ''}`, process.env.GAME_URL ?? 'http://localhost:5174/').href);
    await startGame(page, { buttonTimeout: 240000, input: touch ? 'touch' : 'keyboard' });
    await checkRenderer(page);
    const real = await page.evaluate(() => window.game.settings.quality);
    console.log('Kvalita:', real);
    assert.equal(real, quality, 'stránka má jinou kvalitu, než jakou má mít snímek');
    for (const shot of SHOTS.filter(s => !!s.touch === touch)) {
      await page.setViewportSize({ width: shot.width, height: shot.height });
      await page.evaluate(([[x, z], hour]) => {
        const g = window.game;
        g.time.seconds = hour * 3600; g.time.paused = true; g.city.weather.force('clear', 999, true);
        document.querySelector('#first-start')?.remove();
        g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
      }, [PLACES[shot.place], shot.hour]);
      await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return g.world.isAreaLoaded(p.x, p.z, 200) && !g.world.pendingApply && !g.places.pendingDoorChecks; }, null, { timeout: 180000 });
      // stejné dveře ve staré i nové verzi: nejbližší, ke kterým je 7 m volný výhled
      const door = await page.evaluate(([[x, z], kind]) => {
        const g = window.game, doors = (kind ? g.attractions.doors.filter(d => d.x !== undefined && (d.resolved || !d.checkAccess)) : [...g.places.doors]).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
        for (const d of doors.slice(0, 40)) for (let i = 0; i < 24; i++) {
          const a = i * Math.PI / 12, px = d.x + Math.cos(a) * 7, pz = d.z + Math.sin(a) * 7, free = g.collision.freeSpot(px, pz, .45, 0);
          if (!free) continue;
          let clear = true;
          for (let s = 1; s < 14; s++) if (!g.collision.freeSpot(d.x + Math.cos(a) * s / 2, d.z + Math.sin(a) * s / 2, .3, 0)) clear = false;
          // ze 7 m musí patřit mezi tři nejbližší, jinak se jejich značka neukáže
          const closer = [...g.places.doors, ...g.attractions.doors].filter(q => q !== d && Math.hypot(q.x - px, q.z - pz) < 7.1).length;
          if (clear && closer < 3) return { x: d.x, z: d.z, dx: Math.cos(a), dz: Math.sin(a) };
        }
        return null;
      }, [PLACES[shot.place], shot.kind]);
      assert.ok(door, `${shot.name}: žádné dveře s volným výhledem`);
      const stand = dist => page.evaluate(async ([d, dist, kind, yaw]) => {
        const g = window.game, x = d.x + d.dx * dist, z = d.z + d.dz * dist;
        g.player.spawn(x, z, Math.atan2(-d.dx, -d.dz));
        // stranou stojí kamera tam, kde jí před objektivem nepřekáží lavička ani jiný mobiliář
        for (const turn of yaw ? [yaw, -yaw, 2 * yaw, -2 * yaw, 3 * yaw, -3 * yaw] : [0]) {
          g.rig.target.copy(g.player.pos); g.rig.yaw = g.player.heading + turn; g.rig.pitch = .08; g.rig.snap();
          await g.waitSim(1);
          if (!yaw || g.collision.freeSpot(g.camera.position.x, g.camera.position.z, 1.2, 0)) break;
        }
        const m = g[kind ?? 'places'].doorMarkers;
        if (!m) return null;
        const drawn = [g.places, g.attractions].map(o => o.doorMarkers.mesh), total = drawn.reduce((n, q) => n + q.count, 0);
        const wanted = m.wanted.find(q => Math.hypot(q.x - d.x, q.z - d.z) < .05), slot = g.markerChoice.slots.find(q => q.key === wanted?.key);
        const at = m.mesh.instanceMatrix.array, fade = m.mesh.geometry.getAttribute('aFade').array, px = m.mesh.geometry.getAttribute('aPixels').array;
        const i = slot ? [...Array(m.mesh.count).keys()].find(i => Math.hypot(at[16 * i + 12] - slot.at.x, at[16 * i + 14] - slot.at.z) < .05) : undefined;
        const seen = i === undefined ? { fade: 0 } : { fade: fade[i], px: px[i], spot: slot.spot, toDoor: +Math.hypot(slot.at.x - d.x, slot.at.z - d.z).toFixed(2), toFront: wanted.door && +Math.hypot(slot.at.x - wanted.door.x, slot.at.z - wanted.door.z).toFixed(2) };
        return { visible: m.mesh.visible, total, facade: !!wanted?.door, prompt: g.offerKeys.e, ...seen };
      }, [door, dist, shot.kind, shot.yaw ?? 0]);
      const near = await stand(1.2), mid = await stand(7);
      await page.screenshot({ path: `${out}/${shot.name}.jpg`, quality: 92 });
      console.log(shot.name, JSON.stringify({ door, near, mid }));
      // výřez zblízka: 3 m od dveří je značka největší
      const close = await stand(3);
      await page.screenshot({ path: `${out}/${shot.name}-3m.jpg`, quality: 92 });
      if (close) console.log(shot.name, '3 m', JSON.stringify(close));
      if (!mid) continue;
      assert.ok(near.fade === 0 && near.prompt, `${shot.name}: u dveří zůstala značka nebo chybí nabídka`);
      // značka patří ke dveřím: nejvýš 1 m od jejich kraje
      if (mid.facade) assert.ok(mid.toFront <= 1.7, `${shot.name}: značka je ${mid.toFront} m od dveří`);
      assert.ok(mid.visible && mid.fade === 1, `${shot.name}: v 7 m není značka vidět`);
      assert.ok(mid.px >= (touch ? 28 : 24), `${shot.name}: značka má v 7 m jen ${mid.px} bodů`);
      assert.ok(mid.total <= 3 && near.total <= 3, `${shot.name}: víc než tři značky najednou`);
      const hidden = await page.evaluate(async kind => {
        const g = window.game; g.photo.cameraMode = true;
        g.applyViewLighting(g.camera, g.time.hours, 0);
        const off = !g[kind ?? 'places'].doorMarkers.mesh.visible; g.photo.cameraMode = false;
        return off;
      }, shot.kind);
      assert.ok(hidden, `${shot.name}: značka zůstala ve fotorežimu`);
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('Značky vchodů v pořádku.');
} finally { await browser.close(); }
