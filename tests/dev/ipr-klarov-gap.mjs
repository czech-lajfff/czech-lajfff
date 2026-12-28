// Nezávislá sonda krytí u vnitřní hrany 610/14 × OSM 28269146.
// --expect-gap slouží pouze k reprodukci vady v dočasné experimentální dávce.
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const key = '-2,-1';
const points = [[-759.775863, -423.780699], [-763.882532, -421.173810]];
const path = process.argv.find(arg => arg.startsWith('--out='))?.slice(6);
const expectGap = process.argv.includes('--expect-gap');
const withIpr = expectGap || !process.argv.includes('--bez-strech');
const overlap = process.argv.includes('--prolnuti');
const ridges = [[-744, 29.6, -395.2], [-755.97, 29.5, -410.59]];
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await installIprLodProbe(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await clearWeather(page);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.rig.update = () => {
      g.camera.position.set(x + 3, 43, z + 4);
      g.camera.lookAt(x, 24, z);
    };
    g.player.avatar.root.visible = false;
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  }, points[0]);
  await page.waitForFunction(([key, x, z]) => {
    const { buildings, world, terrain } = window.game;
    return world.isAreaLoaded(x, z, 600) && world.lodDone && !world.pendingApply && !terrain.uploading &&
      buildings.tiles.has(key) && buildings.lodTiles.some(tile => tile.key === key);
  }, [key, ...points[0]], { timeout: 60_000 * T });

  const report = await page.evaluate(async ({ key, points, ridges, checkNeighbour }) => {
    const { buildings: b, terrain } = window.game;
    const { mesh, range } = window.iprLodBlock(key);
    // Svislý paprsek přes přivrácené horní trojúhelníky. Stěna svislý paprsek
    // nekryje ani v testu, ani z horní kamery.
    function roofAt(geometry, start, end, x, z) {
      const p = window.iprLodView(geometry.attributes.position);
      const ix = geometry.index.array;
      let top = null;
      for (let i = start; i < end; i += 3) {
        const [a, b, c] = ix.subarray(i, i + 3);
        const dx = p.getX(b) - p.getX(a), dz = p.getZ(b) - p.getZ(a);
        const ex = p.getX(c) - p.getX(a), ez = p.getZ(c) - p.getZ(a);
        const px = x - p.getX(a), pz = z - p.getZ(a), area = ex * dz - dx * ez;
        if (area <= 1e-7) continue;
        const u = (ex * pz - ez * px) / area, v = (dz * px - dx * pz) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const y = p.getY(a) + u * (p.getY(b) - p.getY(a)) + v * (p.getY(c) - p.getY(a));
        top = Math.max(top ?? -Infinity, y);
      }
      return top;
    }
    const near = b.tiles.get(key).meshes;
    const roofPoints = points.map(([x, z]) => {
      const surfaces = near.map(m => roofAt(m.geometry, 0, m.geometry.index.count, x, z)).filter(y => y !== null);
      const far = roofAt(mesh.geometry, range.indexStart, range.indexStart + range.indexCount, x, z);
      const absolute = y => y === null ? null : y + terrain.waterLevelAsl;
      return { x, z, lod0: absolute(surfaces.length ? Math.max(...surfaces) : null), lod1: absolute(far) };
    });
    function has(raw, start, count, [x, y, z]) {
      const p = window.iprLodView(raw);
      for (let i = start; i < start + count; i++) {
        if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < .18 && Math.abs(p.getY(i) - y) < .08) return true;
      }
      return false;
    }
    const fitted = ridges.map(ridge => ({
      near: near.some(m => has(m.geometry.attributes.position, 0, m.geometry.attributes.position.count, ridge)),
      far: has(mesh.geometry.attributes.position, range.vertexStart, range.vertexCount, ridge),
    }));
    if (!checkNeighbour) return { roofPoints, fitted };

    // U čísla 567 vykáže řez přesně v rovině OSM hrany nekrytou výšku,
    // ačkoli ji zakrývá přivrácená geometrie v těsném okolí téže hrany.
    const { Ray, Vector3 } = await import('/node_modules/.vite/deps/three.js');
    const position = window.iprLodView(mesh.geometry.attributes.position);
    const index = mesh.geometry.index.array;
    const direction = new Vector3(.6124594363, 0, .7905020170);
    const origin = new Vector3(), v0 = new Vector3(), v1 = new Vector3(), v2 = new Vector3(), hit = new Vector3();
    const ray = new Ray(origin, direction);
    const centre = [-743.6500203543, 210.3136366087, 210.5694824219, -395.2999825530];
    const ends = [
      [-743.9770060216, 210.3280230732, 210.3290230732, -395.0466429622],
      [-743.2814145673, 210.2974189741, 210.2984189741, -395.5855682790],
    ];
    let covered = 0, maxOffset = 0;
    for (const end of ends) for (let i = 0; i < 10; i++) {
      const t = (i + .5) / 10;
      const [x, low, high, z] = end.map((value, j) => value + t * (centre[j] - value));
      for (let j = 0; j < 5; j++) {
        const y = low + (high - low) * ((j + .5) / 5) - terrain.waterLevelAsl;
        origin.set(x, y, z).addScaledVector(direction, -.3);
        let closest = Infinity;
        for (let k = range.indexStart; k < range.indexStart + range.indexCount; k += 3) {
          v0.fromBufferAttribute(position, index[k]);
          v1.fromBufferAttribute(position, index[k + 1]);
          v2.fromBufferAttribute(position, index[k + 2]);
          if (ray.intersectTriangle(v0, v1, v2, true, hit)) closest = Math.min(closest, origin.distanceTo(hit));
        }
        if (closest <= .6) {
          covered++;
          maxOffset = Math.max(maxOffset, Math.abs(closest - .3));
        }
      }
    }
    return { roofPoints, fitted, neighbour567: { covered, maxOffset } };
  }, { key, points, ridges, checkNeighbour: withIpr && !expectGap });
  console.log(JSON.stringify(report));
  assert.deepEqual(report.fitted, ridges.map(() => ({ near: withIpr, far: withIpr })), 'Stav D5 v obou LOD před měřením.');

  if (overlap) {
    const fade = await page.evaluate(key => {
      const g = window.game, b = g.buildings, t = g.world.tiles.get(key);
      const cam = g.camera.position.clone().set(t.rect.minX - b.doorEnd + 14, 32, (t.rect.minZ + t.rect.maxZ) / 2);
      b.updateLod(cam, 1800, b.doorEnd);
      const active = b.activeDoors.find(d => d.key === key);
      return !!active && active.steps > 0 && active.steps < 16 && b.tiles.get(key).meshes.some(m => m.visible) &&
        window.iprLodBlock(key).visible;
    }, key);
    assert.ok(fade, 'Při prolnutí je současně vidět LOD0 i LOD1.');
  }

  if (path) {
    const point = process.argv.includes('--druhy-bod') ? points[1] : points[0];
    const frame = await page.evaluate(({ key, point: [x, z] }) => {
      const g = window.game, b = g.buildings, c = g.camera, r = g.renderer;
      c.position.set(x, 43, z);
      c.up.set(0, 0, -1);
      c.lookAt(x, 21, z);
      c.updateMatrixWorld(true);
      b.updateLod(c.position.clone().setY(b.doorEnd + 100), 1800, b.doorEnd);
      const entry = b.lodTiles.find(t => t.key === key);
      const visible = entry.ids.map((id, i) => id >= 0 && b.lod[i].getVisibleAt(id));
      visible[0] = window.iprLodBlock(key).visible;
      if (!visible[0] || visible.slice(1).some(Boolean) || b.tiles.get(key).meshes.some(m => m.visible)) {
        throw new Error('Snímek musí použít pouze LOD1 kontrolované dlaždice.');
      }
      r.render(g.scene, c);
      return r.domElement.toDataURL('image/jpeg', .92).split(',')[1];
    }, { key, point });
    writeFileSync(path, Buffer.from(frame, 'base64'));
  }

  assert.ok(report.roofPoints.every(({ lod0 }) => lod0 > 200), 'Oba body musí krýt blízká geometrie.');
  assert.ok(report.roofPoints.every(({ lod1 }) => expectGap ? lod1 === null : lod1 > 200), 'Kontrolní body krytí LOD1 u čp. 610.');
  if (report.neighbour567) {
    assert.equal(report.neighbour567.covered, 100, 'Styk čp. 567 a 511467471 musí v LOD1 krýt přivrácená plocha.');
    assert.ok(report.neighbour567.maxOffset < .001, 'Zásah musí ležet v rovině styku, ne na vzdálenější stěně.');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
