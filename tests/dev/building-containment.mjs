// Na základu s --pred (vyžaduje reprodukci #631), jinak opravená klasifikace.
// Skutečný Player.update pevným krokem jako v passages.mjs, bez E a změn návratu z interiéru.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const before = process.argv.includes('--pred');
const date = [2026, 6, 15];
const routes = [
  { name: 'Říční 563 A', path: [[-957, 615.08], [-964.18, 615.25]], poi: 3475171592 },
  { name: 'Říční 563 B', path: [[-976.95, 606.7], [-976.42, 613.99]], poi: 6797087086 },
  { name: 'Říční 558', path: [[-961.45, 663.4], [-961.65, 670.84]], poi: 3721473749 },
  { name: 'Rytířská', path: [[-40, 396], [-20, 375.5], [0, 355.4], [6, 349.4]] },
  { name: 'Klárov 567', path: [[-762, -399], [-756.65, -397.85]], hotel: 316726314 },
  { name: 'Klárov 610', path: [[-768.8, -407.6], [-763.45, -407.05]], hotel: 534882294 },
  { name: 'Karlův most', path: [[-716, 113], [-706, 115]], bridge: true },
  { name: 'Hlávkův most', path: [[1128, -780], [1127, -790]], bridge: true },
];
const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 800, height: 480 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 * T });
  await until(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(date => {
    const g = window.game;
    g.time.setDate(...date);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
  }, date);

  async function load(start) {
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, start);
    await until(([x, z]) => window.game.world.measurementStatus(x, z, 600).ready, start);
  }
  const results = [];
  for (const route of routes) {
    await load(route.path[0]);
    if (route.poi === 6797087086 && !before) await until(() => window.game.places.pendingDoorChecks === 0);
    if (route.name === 'Rytířská') {
      // Stejných 400 bodů bez kroků simulace mezi sériemi, medián po zahřátí.
      console.log('Rytířská, µs/dotaz', await page.evaluate(() => {
        const c = window.game.collision;
        const points = Array.from({ length: 400 }, (_, i) => {
          const x = -60 + i % 20 * 4 + .137, z = 335 + Math.floor(i / 20) * 4 + .253;
          return { x, z, y: c.groundAt(x, z).y + .5 };
        });
        function measure(fn) {
          const times = [];
          let hits = 0;
          for (let k = 0; k < 9; k++) {
            hits = 0;
            const start = performance.now();
            for (let j = 0; j < 20; j++) for (const p of points) if (fn(p)) hits++;
            if (k >= 2) times.push((performance.now() - start) * 1000 / (20 * points.length));
          }
          return { median: times.sort((a, b) => a - b)[3], kladnych: hits / 20 };
        }
        return { inside: measure(p => c.inside(p.x, p.z, p.y)), freeSpot: measure(p => c.freeSpot(p.x, p.z, .35, 0)) };
      }));
    }

    const result = await page.evaluate(async ({ path, poi, hotel }) => {
      const { hash01 } = await import('/src/core/util.ts');
      const { player: p, collision: c, input, places } = window.game;
      const probe = ([x, z]) => {
        const g = c.groundAt(x, z), y = g.y + .5;
        const spot = c.freeSpot(x, z, .35, 0);
        return { x, z, bridge: g.bridge, hit: c.resolve(x, z, .35, g.y).hit,
          inside: [100, 400, 500].map(r => c.inside(x, z, y, r)), free: spot?.x === x && spot.z === z };
      };
      const probes = path.slice(1).map(probe);
      let count, doorProof;
      if (poi || hotel) {
        const seed = 1 + Math.floor(hash01(poi ?? hotel) * 1e6);
        const doors = places.doors.filter(d => hotel ? d.lodging?.id === hotel : d.tile === '-2,1' && d.seed === seed);
        if (doors.length !== 1) throw Error('Nejednoznačná značka ' + (poi ?? hotel));
        const { x, z } = doors[0];
        if (hotel) probes.push(probe([x, z]));
        if (poi === 6797087086) {
          // Nezávislý test půdorysů (včetně dvorů), stejný postup jako ověřovací sonda.
          const inRing = (x, z, ring) => {
            let inside = false;
            for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
              const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
              if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
            }
            return inside;
          };
          const buildings = [...window.game.world.tiles.values()].flatMap(t => t.infos).filter(info => {
            const p = info.rec.p, xs = [], zs = [];
            for (let i = 0; i < p.length; i += 2) { xs.push(p[i]); zs.push(p[i + 1]); }
            return Math.min(...xs) <= x + 2.1 && Math.max(...xs) >= x - 2.1 && Math.min(...zs) <= z + 2.1 && Math.max(...zs) >= z - 2.1;
          });
          const inside = (px, pz) => buildings.filter(({ rec }) => inRing(px, pz, rec.p) && !rec.holes?.some(h => inRing(px, pz, h))).map(({ rec }) => rec.id);
          const interior = [];
          let free = 0;
          for (let r = 1; r <= 21; r++) for (let i = 0; i < 64; i++) {
            const a = i * Math.PI / 32, px = x + .1 * r * Math.cos(a), pz = z + .1 * r * Math.sin(a);
            if (!c.freeSpot(px, pz, .35, 0)) continue;
            free++;
            const ids = inside(px, pz);
            if (ids.length) interior.push({ x: px, z: pz, ids });
          }
          const nearest = c.freeSpot(x, z, .45, 2.18);
          let walkDistance = null;
          if (nearest) {
            p.spawn(...path[0]);
            input.setVirtual('KeyW', 1);
            try {
              const distance = () => Math.hypot(nearest.x - p.pos.x, nearest.z - p.pos.z);
              for (let step = 0; step < 1500 && distance() > .2; step++) p.update(1 / 60, Math.atan2(nearest.x - p.pos.x, nearest.z - p.pos.z));
              walkDistance = distance();
            } finally { input.setVirtual('KeyW', 0); }
          }
          doorProof = { free, interior, nearest, walkDistance };
        }
        if (poi) {
          count = 0;
          for (let r = 1; r <= 21; r++) for (let i = 0; i < 64; i++) {
            const a = i * Math.PI / 32;
            if (c.freeSpot(x + .1 * r * Math.cos(a), z + .1 * r * Math.sin(a), .35, 0)) count++;
          }
        }
      }
      p.spawn(...path[0]);
      const remaining = [];
      input.setVirtual('KeyW', 1);
      try {
        for (const [x, z] of [...path.slice(1), ...path.slice(0, -1).reverse()]) {
          const distance = () => Math.hypot(x - p.pos.x, z - p.pos.z);
          for (let step = 0; step < 900 && distance() > .15; step++) {
            p.update(1 / 60, Math.atan2(x - p.pos.x, z - p.pos.z));
          }
          remaining.push(distance());
        }
      } finally { input.setVirtual('KeyW', 0); }
      return { probes, count, remaining, doorProof };
    }, route);
    console.log(route.name, JSON.stringify(result));
    results.push(result);
  }
  for (const [i, { probes, count, remaining, doorProof }] of results.entries()) {
    const { name, bridge, poi } = routes[i];
    assert.ok(remaining.every(d => d <= .15), name + ': chůze tam a zpět');
    for (const p of probes) {
      assert.equal(p.bridge, !!bridge, name);
      assert.equal(p.hit, false, name);
      if (!before) {
        assert.deepEqual(p.inside, [false, false, false], name);
        assert.equal(p.free, true, name);
      }
    }
    if (poi && (before || i !== 1)) assert.equal(count, (before ? [0, 0, 129] : [24, null, 129])[i], name);
    if (poi && i === 1 && !before) {
      assert.ok(doorProof.free >= 20, `${name}: málo volných bodů: ${doorProof.free}`);
      assert.deepEqual(doorProof.interior, [], `${name}: volné body uvnitř budov`);
      assert.ok(doorProof.nearest && doorProof.walkDistance <= .2, `${name}: hráč nedošel ke dveřím: ${JSON.stringify(doorProof)}`);
    }
    if (before && i < 2) {
      assert.equal(probes[0].inside[1], true);
      assert.equal(probes[0].free, false);
    }
  }
  // U Hlávkova mostu už Říční není načtená. Značka čp. 563 je opravdu
  // za zdí, sousední přístup musí být při návratu stále volný.
  if (!before) {
    const status = () => page.evaluate(() => {
      const { world, collision: c } = window.game;
      const x = -965.63, z = 616.14;
      return [world.tiles.has('-2,1'), c.inside(x, z, c.groundAt(x, z).y + .5),
        !!c.freeSpot(-964.18, 615.25, .35, 0)];
    });
    assert.deepEqual(await status(), [false, false, true]);
    await load(routes[0].path[0]);
    assert.deepEqual(await status(), [true, true, true]);
  }
  assert.deepEqual(errors, []);
  console.log('✓', routes.length, 'tras tam i zpět, bez chyb v konzoli');
} finally { await browser.close(); }
