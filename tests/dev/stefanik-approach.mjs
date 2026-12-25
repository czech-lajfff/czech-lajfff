// Dev servery A/B podle docs/IPR-STEFANIK-NAPOJENI.md. Nikdy ne proti samotnému main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkRenderer, describe, engine, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

// Také pro adaptér přísné zkoušky #656. Skutečný drawRange a souřadnice
// shaderu včetně průměru přes hranu prstence, nikoli nová síť z DMR.
export async function readTerrain() {
  const { bounds, cross } = await import('/src/roads/platformProfile.ts');
  const { terrain } = window.game, { mesh } = terrain, g = mesh.geometry;
  const { x: cx, z: cz } = mesh.position, scale = terrain.uniforms.uScale.value;
  const { position: p, aMorph: m } = g.attributes;
  const grid = new Map(), heights = new Map();
  let fixed = 0;
  function vertex(j) {
    const x = cx + scale * p.getX(j), z = cz + scale * p.getZ(j);
    const dx = scale * m.getX(j), dz = scale * m.getY(j);
    const y = m.getZ(j) < 0 ? p.getY(j)
      : (terrain.heightAt(x - dx, z - dz) + terrain.heightAt(x + dx, z + dz)) / 2;
    if (m.getZ(j) < 0) fixed++;
    const key = x + ':' + z;
    if (heights.has(key) && heights.get(key) !== y) throw Error('Dvojí výška terénu ' + key);
    heights.set(key, y);
    return [x, z, y];
  }
  function cells(box, visit) {
    for (let x = Math.floor(box.x0 / 10); x <= Math.floor(box.x1 / 10); x++)
      for (let z = Math.floor(box.z0 / 10); z <= Math.floor(box.z1 / 10); z++) visit(x * 10000 + z);
  }
  for (let i = 0; i < g.drawRange.count; i += 3) {
    const ids = [0, 1, 2].map(j => g.index.getX(i + j));
    const box = bounds(ids.map(j => [cx + scale * p.getX(j), cz + scale * p.getZ(j)]));
    if (box.x1 < 160 || box.x0 > 520 || box.z0 > -480 || box.z1 < -970) continue;
    const tri = ids.map(vertex);
    const [a, b, c] = tri, area = cross(a, b, c);
    if (!(area < 0)) throw Error('Obrácený terén');
    const y = v => a[2] + ((b[2] - a[2]) * cross(a, v, c) + (c[2] - a[2]) * cross(a, b, v)) / area;
    const face = { tri, y };
    cells(box, k => {
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(face);
    });
  }
  window.land495 = box => {
    const found = new Set();
    cells(box, k => grid.get(k)?.forEach(f => found.add(f)));
    return found;
  };
  window.height495 = (x, z) => {
    for (const { tri: [a, b, c], y } of grid.get(Math.floor(x / 10) * 10000 + Math.floor(z / 10)) ?? []) {
      const v = [x, z];
      if (Math.max(cross(a,b,v), cross(b,c,v), cross(c,a,v)) <= 1e-8) return y(v);
    }
    throw Error('Díra v terénu ' + [x, z]);
  };
  return { cx, cz, scale, fixed };
}

async function measure() {
  const { bounds, cross, partition } = await import('/src/roads/platformProfile.ts');
  const { stefanikAxis: axis } = await import('/src/world/stefanikProfile.ts');
  const { KIND } = await import('/src/roads/roadGeometry.ts');
  const { scene, roads } = window.game;
  const mesh = scene.getObjectByName('stefanik-surface');
  const cover = mesh.geometry.attributes.position;
  const at = (p, j) => [p.getX(j), p.getZ(j), p.getY(j)];
  const seam = ([x,z]) => {
    const s = axis.station(x,z), u = axis.lateral(x,z), r = s - 0.14*u;
    const e = 0.00006;
    if (Math.abs(s+24) < e && Math.abs(u) < 12.501) return 'jih';
    if (Math.abs(r-284) < e && Math.abs(u) < 90.001) return 'sever';
    if (Math.abs(Math.abs(u)-90) < e && r < 284.001 && r > 261.999 && s > 259.999)
      return u < 0 ? 'západ' : 'východ';
  };
  const rim = [], gaps = {}, joins = {}, heights = new Map();
  const heads = [], obstacles = new Map(), top = new Map();
  let duplicates = 0;
  // Nezávisle na hloubkovém testu vyhledat i jiný pás přes hlavu
  // (zejména dlažbu východního ramene). Mřížka jen urychluje dotazy.
  function add(grid, tri) {
    const [a,b,c] = tri, d = cross(a,b,c);
    const box = bounds(tri);
    if (!d || box.x1 < 290 || box.x0 > 480 || box.z1 < -930 || box.z0 > -580) return;
    function height(p) {
      const t = cross(a,p,c)/d, u = cross(a,b,p)/d;
      if (Math.min(t,u,1-t-u) < -1e-8) return -Infinity;
      return a[2] + t*(b[2]-a[2]) + u*(c[2]-a[2]);
    }
    for (let x = Math.floor(box.x0/10); x <= Math.floor(box.x1/10); x++) {
      for (let z = Math.floor(box.z0/10); z <= Math.floor(box.z1/10); z++) {
        const key = x*10000+z;
        if (!grid.has(key)) grid.set(key,[]);
        grid.get(key).push(height);
      }
    }
  }
  // Dvě roviny: zkontrolovat všechny vrcholy průniku, včetně průsečíků hran.
  function compare(tri, name) {
    const row = gaps[name] ??= { area: 0, covered: 0, min: Infinity, lost: 0 };
    row.area += Math.abs(cross(...tri)) / 2;
    for (const f of window.land495(bounds(tri))) {
      const { inside } = partition(tri, f.tri, v => v, (a,b,t) => a.map((v,k) => v+t*(b[k]-v)));
      for (let i = 2; i < inside.length; i++) row.covered += Math.abs(cross(inside[0], inside[i-1], inside[i])) / 2;
      for (const v of inside) {
        const d = v[2] - f.y(v);
        row.min = Math.min(row.min, d);
        if (d <= 0) row.lost++;
      }
    }
  }
  for (let i = 0; i < cover.count; i += 3) {
    const p = [0,1,2].map(j => at(cover,i+j));
    compare(p, 'kryt');
    add(top,p);
    for (let j = 0; j < 3; j++) {
      const a = p[j], b = p[(j+1)%3];
      if (seam(a) && seam(b)) rim.push([a,b]);
    }
  }
  function join(v, kind) {
    if (!seam(v)) return;
    if (kind === 'hlava') heads.push(v);
    let dist = Infinity, delta;
    for (const [a,b] of rim) {
      const dx = b[0]-a[0], dz = b[1]-a[1];
      const t = Math.min(1, Math.max(0, ((v[0]-a[0])*dx + (v[1]-a[1])*dz)/(dx*dx+dz*dz)));
      const d = Math.hypot(v[0]-a[0]-t*dx,v[1]-a[1]-t*dz);
      if (d >= dist) continue;
      dist = d;
      delta = Math.abs(v[2]-a[2]-t*(b[2]-a[2]));
    }
    const row = joins[seam(v)+'-'+kind] ??= { n: 0, dist: 0, delta: 0 };
    row.n++;
    row.dist = Math.max(row.dist, dist);
    row.delta = Math.max(row.delta, delta);
  }
  // Rozsahy od workeru před spojením s nezměněným spodním patrem.
  for (const [q, { geometry: g }] of roads.meshes.tiles.get('0,-2').entries()) {
    const { position, aRoad } = g.attributes;
    for (let i = 0; i < g.index.count; i += 3) {
      const ids = [0,1,2].map(j => g.index.getX(i+j)), kind = aRoad.getW(ids[0]) >> 8;
      const p = ids.map(j => at(position,j));
      add(obstacles,p);
      if (i < mesh.userData.paint.starts[q] || [KIND.sidewalk,KIND.curb,KIND.mosaic].includes(kind)) continue;
      compare(p, kind);
      for (const v of p) {
        const key = v.slice(0,2).join(':');
        if (heights.has(key) && heights.get(key) !== v[2]) duplicates++;
        heights.set(key, v[2]);
        join(v,kind);
      }
      if (kind !== KIND.tram) continue;
      for (let j = 0; j < 3; j++) {
        const k = (j+1)%3;
        if (!seam(p[j]) || !seam(p[k])) continue;
        for (const u of [-0.7175,0.7175]) {
          const t = (u-aRoad.getX(ids[j]))/(aRoad.getX(ids[k])-aRoad.getX(ids[j]));
          if (t >= 0 && t <= 1) join(p[j].map((v,h) => v+t*(p[k][h]-v)), 'hlava');
        }
      }
    }
  }
  let rails = 0, hidden = 0, worst = 0, atWorst;
  const cuts = { jih: 0, sever: 0, západ: 0, východ: 0, vnitřní: 0 };
  let miss = 0;
  for (const line of mesh.userData.paint.rails) for (let i = 1; i < line.length; i++) {
    const a = line[i-1], b = line[i], n = Math.ceil(20*Math.hypot(a[0]-b[0], a[1]-b[1]));
    const lerp = t => a.map((v,k) => v+t*(b[k]-v));
    for (let j = 0; j <= n; j++) {
      const p = lerp(j/n), key = Math.floor(p[0]/10)*10000 + Math.floor(p[1]/10);
      const y = Math.max(...(top.get(key) ?? []).map(f => f(p)));
      if (!Number.isFinite(y)) continue;
      rails++;
      const delta = Math.max(...(obstacles.get(key) ?? []).map(f => f(p))) - y;
      if (delta > 0) hidden++;
      if (delta > worst) { worst = delta; atWorst = p; }
    }
    const distance = ([x,z]) => {
      const s = axis.station(x,z), u = axis.lateral(x,z);
      return [s+24, s-0.14*u-284, u+90, u-90, s-0.14*u-262];
    };
    const da = distance(a), db = distance(b);
    Object.keys(cuts).forEach((name, j) => {
      if (da[j]*db[j] >= 0) return;
      const p = lerp(da[j]/(da[j]-db[j]));
      if (name === 'vnitřní') {
        if (Math.abs(axis.lateral(...p)) <= 90) cuts[name]++;
      } else if (seam(p) === name) {
        cuts[name]++;
        miss = Math.max(miss, Math.min(...heads.map(h => Math.hypot(p[0]-h[0],p[1]-h[1]))));
      }
    });
  }
  return { gaps, joins, duplicates, rails, hidden, worst, atWorst, cuts, miss, fallback: window.game.multiDrawFallback.active };
}

const views = [
  ['jih',430,25,-628,430,7,-600],
  ['sever',386,40,-850,386,13,-882],
  ['západ',305,24,-865,301,7,-864],
  ['východ',470,28,-910,474,10,-908],
  ['stopčára',407,21,-903,405,12,-898],
  ['snap1',399.9,32,-879.9,384,13,-894],
  ['snap2',400.1,32,-880.1,384,13,-894],
  ['výška150',406,150,-753,390,10,-855],
  ['hrubý',406,215,-753,390,10,-855],
  ['návrat',406,150,-753,390,10,-855],
  ['dálka',-640,290,-800,405,9,-755],
];

async function run(browser, out, outage) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [], rows = [];
  let failed = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(outage && /404/.test(m.text()) && m.location().url.includes('/ipr-3d/'))) errors.push(m.text());
  });
  if (outage) await page.route('**/ipr-3d/**', route => {
    failed++;
    return route.fulfill({ status: 404 });
  });
  await fixClock(page, [2026,6,15]);
  const url = gameUrl();
  url.searchParams.set('quality','medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game?.started);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13*3600;
    g.city.weather.force('clear',48,true);
    g.player.spawn(406,-753);
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  await page.waitForFunction(() => !window.game.world.missingAround(406,-753).missing &&
    window.game.scene.getObjectByName('stefanik-surface') !== undefined, null, { timeout: 120000 });
  for (const [name,...view] of views) {
    await page.evaluate(async ([x,y,z,a,b,c]) => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.set(x,y,z); g.camera.lookAt(a,b,c); };
      await g.waitSim(0.5);
    },view);
    const row = { name, ...await page.evaluate(readTerrain), ...await page.evaluate(measure) };
    console.log(JSON.stringify({ outage, ...row }));
    rows.push(row);
    if (!outage) await page.screenshot({ path: out + '/' + name + '.png' });
  }
  await page.close();
  assert.deepEqual(errors, []);
  console.log({ failed });
  if (outage) assert.ok(failed > 0);
  return rows;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const changed = process.argv.includes('--b');
  assert.notEqual(changed, process.argv.includes('--a'));
  const out = 'test-results/stefanik-approach/' + engine + (gameUrl().searchParams.get('multidraw') === '0' ? '0' : '') + (changed ? '-B' : '-A');
  mkdirSync(out, { recursive: true });
  const browser = await launchBrowser({ longRun: true });
  console.log(describe(browser));
  try {
    const live = await run(browser, out, false);
    assert.deepEqual(await run(browser, out, true), live);
    for (const { name, cx, cz, scale, fixed, gaps, joins, duplicates, rails, hidden, cuts, miss, fallback } of live) {
      assert.equal(fixed > 0, changed);
      assert.equal(fallback, engine === 'firefox' || gameUrl().searchParams.get('multidraw') === '0');
      if (name === 'snap1') assert.deepEqual([cx,cz], [320,-800]);
      if (name === 'snap2') assert.deepEqual([cx,cz], [480,-960]);
      assert.equal(scale, ['hrubý','dálka'].includes(name) ? 2 : 1);
      assert.ok(Math.abs(gaps.kryt.area - 10861) < 0.01);
      // Plochy horních pásů workeru před novým dělením (m², #656).
      // Zvlášť pro každý druh, ať úbytek značení nezakryje asfalt.
      for (const [kind, area] of Object.entries({ 0: 2384.5853, 4: 9.7437, 5: 4.0563, 6: 1264.8236, 8: 153.6834, 9: 2.1787 }))
        assert.ok(Math.abs(gaps[kind].area - area) < 0.001, kind);
      assert.equal(rails,45541);
      assert.deepEqual(Object.values(cuts), [4,2,2,6,8]);
      assert.ok(miss < 0.0003);
      if (!changed) {
        assert.ok(hidden > 900);
        assert.ok(gaps.kryt.min < 0 && joins['sever-5'].delta > 0.2 && duplicates > 0);
        continue;
      }
      assert.equal(hidden, 0);
      assert.equal(duplicates, 0);
      assert.equal(joins['jih-hlava'].n, 4);
      assert.equal(joins['sever-hlava'].n, 2);
      for (const k of ['sever-5','sever-4','jih-0','západ-6','východ-6']) assert.ok(joins[k].n > 0);
      for (const j of Object.values(joins)) assert.ok(j.dist < 0.0001 && j.delta < 0.0001, JSON.stringify(j));
      assert.ok(gaps.kryt.min > 0.04);
      for (const k of ['kryt',0,4,5,6,8,9]) {
        const row = gaps[k];
        assert.ok(row.area > 0 && Math.abs(row.area - row.covered) < 0.001, JSON.stringify(row));
        assert.equal(row.lost, 0, k + ' ' + name);
      }
    }
  } finally {
    await browser.close();
  }
}
