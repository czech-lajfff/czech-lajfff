// Pevné záběry Josefova; --baseline vypne kontroly modelu pro srovnání s main.
import assert from 'node:assert/strict';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const view = (name, x, z, tx, tz, pitch, eyeY) => [name, ...toLatLon(x, z), ...toLatLon(tx, tz), pitch, 0.6, eyeY];
const shots = [
  view('siroka', -276, -167.1, -270.5, -183.5, 0),
  view('cervena', -211, -268.7, -193.6, -285.3, -0.31),
  view('u-stareho-hrbitova', -294.7, -292.4, -307.5, -305.5, -0.10),
  view('parizska', -180.7, -305.5, -193.6, -285.3, -0.27),
  view('pohrebiste', -279.2, -200.9, -255.3, -219.5, 0.07),
  // From above the adjacent block so the Maisel Synagogue clears the foreground buildings and trees.
  view('maiselova', -201.0, -139.0, -174.0, -144.0, 0.45, 35),
  view('pinkasova', -327.0, -208.0, -307.0, -195.0, -0.25),
  view('klausova', -291.0, -286.0, -291.0, -264.5, -0.20),
  view('zidovska-radnice', -211.0, -251.0, -206.0, -240.0, -0.40),
  // Street-height viewpoints from both adjoining streets, for day/night A/B comparisons.
  view('pinkas-u-stare-skoly', -327.0, -208.0, -307.0, -195.0, -0.22),
  view('pinkas-siroka', -282.0, -193.0, -307.0, -196.0, -0.18),
  view('klaus-u-hrbitova', -291.0, -286.0, -291.0, -266.0, -0.2),
  view('klaus-siroka', -331.8, -186.3, -291.0, -266.0, -0.24),
  view('maisel-maiselova', -202.6, -140.1, -173.9, -144.4, -0.28),
  view('maisel-jachymova', -145.0, -144.0, -174.0, -144.0, -0.2),
  view('radnice-maiselova', -223.0, -240.0, -205.0, -240.0, -0.36),
  view('radnice-cervena', -198.0, -274.0, -196.2, -252.4, -0.5),
  view('hodiny-3-30', -216.0, -240.0, -205.0, -240.0, 0),
  view('strecha', -174.0, -144.0, -174.0, -144.0, 0.6, 0.6, 38),
  view('vysoko-250m', -174.0, -144.0, -174.0, -144.0, 0.9, 0.6, 270),
];
const only = arg('only', '');
const special = arg('special', '');
const day = { label: 'den', date: '2026-06-15', hour: 13 };
const night = { label: 'noc', date: '2026-06-15', hour: 23 };
const clockTime = { label: '3-30', date: '2026-06-15', hour: 15.5 };
const activeShots = special === 'clock' ? shots.filter(([name]) => name === 'hodiny-3-30')
  : special === 'air' ? shots.filter(([name]) => name === 'strecha' || name === 'vysoko-250m')
    : shots.filter(([name]) => name.startsWith('pinkas-') || name.startsWith('klaus-')
      || name.startsWith('maisel-') || name.startsWith('radnice-'));
const states = special === 'clock' ? [clockTime] : special === 'air' ? [day] : [day, night];
let tested = false;
await shootViews({
  views: activeShots,
  states,
  out: pos[0] ?? 'test-results/josefov',
  cols: 2,
  only: only ? only.split(',') : undefined,
  prepareView: async (page, name) => {
    // Two mapped crowns sit directly in front of the Maiselova elevation; hide both tree LOD layers only in this comparison shot.
    await page.evaluate((name) => {
      const visible = !name.startsWith('maisel-maiselova'), g = window.game;
      g.trees.visible = visible; g.treeRings.group.visible = visible;
    }, name);
    if (name === 'radnice-cervena' && !process.argv.includes('--baseline')) {
      await page.waitForFunction(() => window.game.landmarks.towerOrigin('jewishTownHall') !== undefined, null, { timeout: 60000 });
      await page.evaluate(async () => {
        const g = window.game, { TOWERS } = await import('/src/world/landmarkRules.ts');
        const site = TOWERS.find((q) => q.key === 'jewishTownHall');
        const origin = g.landmarks.towerOrigin(site.key), theta = -site.a;
        const at = (lx, lz) => [site.c[0] + lx * Math.cos(theta) + lz * Math.sin(theta),
          site.c[1] - lx * Math.sin(theta) + lz * Math.cos(theta)];
        const [cx, cz] = at(-15, -24), [tx, tz] = at(-3.35, -20.84);
        const y = g.collision.groundAt(cx, cz).y + 1.65;
        g.rig.update = () => { g.camera.position.set(cx, y, cz); g.camera.lookAt(tx, origin + 14.2, tz); };
      });
    }
    // Zaparkovaná auta u kamery v Pařížské zakrývají sokl. Pro jediný záběr je vynecháme na obou revizích.
    await page.evaluate((hideCars) => {
      const scene = window.game.scene;
      for (const key of ['street-parking', 'parked-cars', 'traffic-cars']) {
        const cars = scene.getObjectByName(key);
        if (cars) (hideCars ? cars.layers.disable(0) : cars.layers.enable(0));
      }
    }, name === 'parizska');
    if (name === 'hodiny-3-30' || name === 'strecha' || name === 'vysoko-250m') {
      await page.evaluate(async (name) => {
        const g = window.game;
        const { TOWERS } = await import('/src/world/landmarkRules.ts');
        const site = TOWERS.find((q) => q.key === (name === 'strecha' || name === 'vysoko-250m' ? 'maiselSynagogue' : 'jewishTownHall'));
        const origin = g.landmarks.towerOrigin(site.key), theta = -site.a;
        const at = (lx, lz) => [site.c[0] + lx * Math.cos(theta) + lz * Math.sin(theta),
          site.c[1] - lx * Math.sin(theta) + lz * Math.cos(theta)];
        if (name === 'hodiny-3-30') {
          g.time.seconds = 15.5 * 3600; g.time.paused = true;
          const [x, z] = at(-3.35, -20.86), y = origin + 14.25;
          g.rig.update = () => { g.camera.position.set(x, y, z - 9); g.camera.lookAt(x, y, z); };
        } else {
          const [x, z] = at(0, 0), ground = g.collision.groundAt(x, z).y;
          const height = name === 'strecha' ? Math.max(origin + 26, ground + 26) : ground + 250;
          const targetY = origin + 7;
          const offset = name === 'strecha' ? 28 : 0;
          g.rig.update = () => {
            g.camera.position.set(x - offset, height, z - offset);
            g.camera.lookAt(x, targetY, z);
          };
        }
      }, name);
    }
    if (tested || process.argv.includes('--baseline')) return;
    tested = true;
    await page.waitForFunction(() => ['staronovaSynagogue', 'pinkasSynagogue', 'klausSynagogue', 'maiselSynagogue', 'jewishTownHall']
      .every((key) => window.game.landmarks.towerOrigin(key) !== undefined)
      && window.game.landmarks.group.getObjectByName('josefov:nahrobky'), null, { timeout: 60000 });
    const data = await page.evaluate(async () => {
      const g = window.game, l = g.landmarks, c = g.collision;
      const { isHiddenBuilding, TOWERS } = await import('/src/world/landmarkRules.ts');
      const [sx, sz] = TOWERS.find((site) => site.key === 'staronovaSynagogue').c;
      const syn = l.batches.withLod.find((e) => e.matrix.elements[12] === sx && e.matrix.elements[14] === sz);
      const newSites = ['pinkasSynagogue', 'klausSynagogue', 'maiselSynagogue', 'jewishTownHall'].map((key) => {
        const site = TOWERS.find((q) => q.key === key);
        const entry = l.batches.withLod.find((e) => Math.abs(e.matrix.elements[12] - site.c[0]) < 0.01
          && Math.abs(e.matrix.elements[14] - site.c[1]) < 0.01);
        const hidden = site.ids.every((id) => g.buildings.infosNear(site.c[0], site.c[1], 40)
          .some((info) => info.rec.id === id && isHiddenBuilding(info.rec)));
        return { key, levels: entry?.levels, hidden, batched: !!entry && entry.slots.every((s) => s.inst.every((i) => !i || i.batch.mesh.name.startsWith('landmarks:'))) };
      });
      const hallEntry = l.batches.withLod.find((e) => Math.abs(e.matrix.elements[12] - TOWERS.find((q) => q.key === 'jewishTownHall').c[0]) < 0.01
        && Math.abs(e.matrix.elements[14] - TOWERS.find((q) => q.key === 'jewishTownHall').c[1]) < 0.01);
      const stones = l.group.getObjectByName('josefov:nahrobky');
      const camera = g.camera.position.clone();
      const lod = (x, z, height) => {
        l.updateLod(camera.set(x, c.groundAt(x, z).y + height, z), 1);
        return (stones.visible ? stones.children : []).reduce((n, m) =>
          n + (m.visible ? m.geometry.drawRange.count / 3 : 0), 0);
      };
      const tris = [lod(-279.2, -200.9, 2), lod(-279.2, -200.9, 14), lod(-293, -269, 150), lod(0, 0, 2)];
      l.updateLod(g.camera.position, 1);
      const blocked = (x0, z0, x1, z1) => {
        const y = c.groundAt(x0, z0).y + 0.9;
        return c.rayDistance(x0, z0, x1, z1, y) < Math.hypot(x1 - x0, z1 - z0) - 0.05;
      };
      return {
        levels: syn?.levels, matte: syn?.slots.every(({ inst }) => inst.every((i) => i?.batch.mesh.name.startsWith('landmarks:matte'))),
        hidden: g.buildings.infosNear(sx, sz, 25).some((i) => i.rec.id === 27376006 && isHiddenBuilding(i.rec)),
        synWall: blocked(-195, -272.8, -195, -278),
        cemeteryWall: blocked(-295.1, -306.0, -302.8, -309.6),
        locked: blocked(-291, -202.7, -291, -206),
        exit: !blocked(-298.1, -276.6, -300.3, -276.3),
        tris, newSites, reversedClockParts: hallEntry.parts.has('hebrewHourHand') && hallEntry.parts.has('hebrewMinuteHand'),
      };
    });
    assert.equal(data.levels, 3);
    for (const key of ['matte', 'hidden', 'synWall', 'cemeteryWall', 'locked', 'exit']) assert.ok(data[key], key);
    for (const site of data.newSites) {
      assert.equal(site.levels, 3, `${site.key} LOD`);
      assert.ok(site.hidden, `${site.key} OSM replacement`);
      assert.ok(site.batched, `${site.key} batch`);
    }
    assert.ok(data.reversedClockParts, 'hebrejské hodiny');
    assert.ok(data.tris[0] > data.tris[1] && data.tris[0] <= 26_000 && data.tris[1] > 0
      && data.tris[2] === 0 && data.tris[3] === 0, data.tris.join('/'));
    console.log(`✓ OSM skryté; matná dávka a tři LOD; kolize synagogy, zdi, brány a volný výstup; náhrobky: ${data.tris.join(' / ')} tr.`);
  },
});
