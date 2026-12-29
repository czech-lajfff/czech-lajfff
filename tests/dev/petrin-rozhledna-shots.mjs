// Snímky Petřínské rozhledny: zdola zblízka (38 m), od jižního vchodu, detail dolního ochozu (20 m),
// z Karlova mostu (LOD2), z Letné (LOD2), přechod LOD při příchodu (3 snímky), noc, sníh i kontrola výhledu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/petrin-rozhledna-shots.mjs [výstup] [--quality=medium|ultra] [--states=den,noc,snih,vecernotevreno] [--only=...] [--check-walk=1] [--check-viewpoint=1]
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const date = arg('date', '2026-08-17');
const wanted = arg('states', 'den').split(',');
const states = [
  { label: 'den', date, hour: 14 },
  { label: 'noc', date, hour: 22.5 },
  { label: 'vecer', date: '2026-12-15', hour: 17.0, snow: 0 }, // zimní večer v otevírací době (10–18 h) → okna svítí
  { label: 'snih', date: '2026-01-18', hour: 13.5, snow: 0.85 },
].filter((s) => wanted.includes(s.label));

// Střed rozhledny [50.08351, 14.39509] ≈ [-1875.73, 443.81]; jižní vstup leží na stěně 1 (normála 93,8°)
const CAMERAS = {
  // Zdola z 38 m (blíž perspektivě Petřín_Lookout_Tower_from_base.jpg — vidět i nástavbu nad kabinou)
  'petrin-blizko': { eye: [-1872.0, 1.7, 481.6], target: [-1875.7, 31.0, 443.8], fov: 66 },
  // Několik kroků od jižního vchodu (sokl, cihly se spárou, vchod, okna 1 : 2, litinové oblouky, zábradlí)
  'petrin-pata': { eye: [-1877.0, 1.7, 463.5], target: [-1876.2, 3.6, 452.0], fov: 62 },
  // Detail zblízka (3,5 m) na jemnou cihlovou vazbu, ostění vchodu a kruhy zábradlí terasy
  'petrin-detail-cihly': { eye: [-1876.68, 1.7, 458.23], target: [-1876.45, 2.0, 454.73], fov: 56 },
  // Detail dolního ochozu z výšky 20 m (řídké kosočtvercové mřížoví, volný ochoz, prosklená vnitřní kabina, reflektory)
  'petrin-ochoz': { eye: [-1866.8, 22.2, 454.8], target: [-1875.7, 21.1, 443.8], fov: 56 },
  // Dálková silueta z Karlova mostu (LOD2)
  'petrin-most': { deck: true, eye: [-740.0, 1.7, 108.0], target: [-1875.7, 36.0, 443.8], fov: 26 },
  // Dálková silueta z Letné (LOD2)
  'petrin-letna': { abs: true, eye: [-627.0, 68.0, -668.3], target: [-1875.7, 36.0, 443.8], fov: 24 },
  // Přechod LOD při příchodu (LOD2 ≈ 1080 m, LOD1 ≈ 420 m, LOD0 ≈ 140 m)
  'petrin-lod2': { deck: true, eye: [-840.0, 1.7, 138.0], target: [-1875.7, 36.0, 443.8], fov: 28 },
  'petrin-lod1': { eye: [-1480.0, 12.0, 340.0], target: [-1875.7, 34.0, 443.8], fov: 36 },
  'petrin-lod0': { eye: [-1745.0, 10.0, 440.0], target: [-1875.7, 32.0, 443.8], fov: 46 },
  // Výhled z horní vyhlídky (52,7 m, návštěvník těsně před římsou kabiny r = 4,55 m) + srovnání s původním 58 m
  'petrin-vyhled-hrad': (() => {
    const dx = -1530 - (-1875.73), dz = -350 - 443.81, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l;
    return { eye: [-1875.73 + ux * 4.55, 52.7, 443.81 + uz * 4.55], target: [-1530.0, 20.0, -350.0], fov: 62 };
  })(),
  'petrin-vyhled-sm': (() => {
    const dx = 0 - (-1875.73), dz = 0 - 443.81, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l;
    return { eye: [-1875.73 + ux * 4.55, 52.7, 443.81 + uz * 4.55], target: [0.0, 10.0, 0.0], fov: 62 };
  })(),
  'petrin-vyhled-jih': (() => {
    const dx = -245 - (-1875.73), dz = 2567 - 443.81, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l;
    return { eye: [-1875.73 + ux * 4.55, 52.7, 443.81 + uz * 4.55], target: [-245.0, 20.0, 2567.0], fov: 62 };
  })(),
  'petrin-vyhled-dolu': (() => {
    const ux = 0.707, uz = 0.707;
    return { eye: [-1875.73 + ux * 4.55, 52.7, 443.81 + uz * 4.55], target: [-1875.73 + ux * 32.0, 0.0, 443.81 + uz * 32.0], fov: 66 };
  })(),
  'petrin-vyhled-stary': { eye: [-1876.45, 58.0, 441.59], target: [0.0, 10.0, 0.0], fov: 62 },
};

const onlyArg = arg('only', pos[1] ?? '');

await shootViews({
  quality: arg('quality', 'medium'),
  out: pos[0] ?? `test-results/petrin-rozhledna/${arg('quality', 'medium')}`,
  only: onlyArg ? onlyArg.split(',') : undefined,
  states,
  moving: true,
  settle: 0.4,
  prepareView: async (page, name) => {
    await page.evaluate(async (c) => {
      const g = window.game;
      const deck = c.deck ? g.bridges.deckAt(c.eye[0], c.eye[2]) ?? 0 : 0;
      const level = (x, z) => (c.abs ? 0 : c.deck ? g.bridges.deckAt(x, z) ?? deck : g.collision.terrain.heightAt(x, z));
      const place = ([x, h, z]) => [x, level(x, z) + h, z];
      const eye = place(c.eye), target = place(c.target);
      g.player.fallEmergencyProtected = true;
      g.player.pos.set(eye[0], eye[1] - 1.7, eye[2]);
      g.player.avatar.root.visible = false;
      window.defaultFov ??= g.settings.fov;
      g.camera.fov = g.settings.fov = c.fov ?? window.defaultFov;
      g.camera.updateProjectionMatrix();
      g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...target); };
    }, CAMERAS[name]);
    await waitForSim(page, 0.35, Math.max(30_000, (0.35) * 6000));
    if (name === 'petrin-pata' && arg('check-walk', '') === '1') {
      const report = await page.evaluate(async () => {
        const g = window.game;
        const { toLocal } = await import('/src/geo/proj.ts');
        const { isHiddenBuilding } = await import('/src/world/landmarkRules.ts');
        const { PETRIN_ANGLE, PETRIN_PLINTH_R, PETRIN_BASE_RADIUS } = await import('/src/world/petrinTower.ts');
        const { LANDMARKS } = await import('/src/data/landmarks.ts');
        const [tx, tz] = toLocal(50.08351, 14.39509);
        const midA = PETRIN_ANGLE + (1.5 / 8) * Math.PI * 2;
        const ap = PETRIN_PLINTH_R * Math.cos(Math.PI / 8);
        const ux = Math.cos(midA), uz = Math.sin(midA);
        // 1) Volný přístup od jižní cesty po kroku 0,1 m + zastavení přesně vně podezdívky
        let clearSteps = 0, blockedAtPlinth = false, plinthStopR = 0;
        for (let dist = 16.5; dist >= 10.2; dist -= 0.1) {
          const sx = tx + ux * dist, sz = tz + uz * dist;
          const gy = g.collision.terrain.heightAt(sx, sz);
          const res = g.collision.resolve(sx, sz, 0.35, gy);
          if (!res.hit && dist > ap + 0.4) clearSteps++;
          if (res.hit && !blockedAtPlinth) {
            blockedAtPlinth = true;
            plinthStopR = Math.hypot(res.x - tx, res.z - tz);
          }
        }
        // 2) Kontrola patky nohy
        const legA = PETRIN_ANGLE;
        const lx = tx + Math.cos(legA) * (PETRIN_BASE_RADIUS + 0.4);
        const lz = tz + Math.sin(legA) * (PETRIN_BASE_RADIUS + 0.4);
        const legY = g.collision.terrain.heightAt(lx, lz);
        const legHit = g.collision.resolve(lx, lz, 0.35, legY).hit;
        // 3) Kontrola skrytí 27337091
        const hidden27337091 = g.buildings.infosNear(tx, tz, 30).filter((i) => i.rec.id === 27337091).every((i) => isHiddenBuilding(i.rec));
        // 4) Kontrola aktivace interakce vyhlídky před vchodem
        const lm = LANDMARKS.find((l) => l.id === 'petrin');
        const [lmx, lmz] = toLocal(lm.lat, lm.lon);
        const ex = tx + ux * (ap + 0.9), ez = tz + uz * (ap + 0.9);
        const dEntrance = Math.hypot(ex - lmx, ez - lmz);
        g.player.spawn(ex, ez, Math.atan2(-ux, -uz));
        g.offers.length = 0;
        g.places.update(0.05);
        const offered = g.offers.map((o) => o.label);
        return {
          clearStepsToEntrance: clearSteps,
          blockedAtPlinth,
          plinthStopR: +plinthStopR.toFixed(2),
          plinthApothem: +ap.toFixed(2),
          legFootHit: legHit,
          hidden27337091,
          dEntranceToLandmark: +dEntrance.toFixed(2),
          offered,
        };
      });
      console.log('WALK_CHECK:', JSON.stringify(report));
    }
    if (name === 'petrin-vyhled-sm' && arg('check-viewpoint', '') === '1') {
      const vp = await page.evaluate(async () => {
        const g = window.game;
        const { toLocal } = await import('/src/geo/proj.ts');
        const { PETRIN_LAT, PETRIN_LON } = await import('/src/world/petrinTower.ts');
        const { LANDMARKS } = await import('/src/data/landmarks.ts');
        const lm = LANDMARKS.find((l) => l.id === 'petrin');
        const [px, pz] = toLocal(PETRIN_LAT, PETRIN_LON);
        g.places.showViewpoint(lm.name, px, pz, lm.viewHeight ?? 52.7, 1.8, 0, 4.55);
        await g.waitSim(0.2);
        const cam = g.camera.position;
        const r = Math.hypot(cam.x - px, cam.z - pz);
        const res = { inViewpoint: Boolean(g.places.inViewpoint), camY: +cam.y.toFixed(1), orbitR: +r.toFixed(2) };
        g.places.closeViewpoint?.();
        return res;
      });
      console.log('VIEWPOINT_CHECK:', JSON.stringify(vp));
    }
  },
  views: Object.entries(CAMERAS).map(([name, c]) => {
    const [lat, lon] = toLatLon(c.eye[0], c.eye[2]);
    const [tLat, tLon] = toLatLon(c.target[0], c.target[2]);
    return [name, lat, lon, tLat, tLon, 0, 0.5];
  }),
});
