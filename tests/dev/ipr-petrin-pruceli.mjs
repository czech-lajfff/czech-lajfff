// Pouze pokusná kopie, viz docs/IPR-PETRIN-PRUCELI.md.
// --pred vyžaduje reprodukci vady se stejnou střechou, --mode=main stav bez ní.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const before = process.argv.includes('--pred');
const out = process.argv.find(s => s.startsWith('--out='))?.slice(6) ?? 'test-results/ipr-petrin-pruceli';
const forced = process.argv.includes('--no-multidraw');
const reference = process.argv.find(s => s.startsWith('--ab='))?.slice(5);
if (!before && !process.argv.some(s => s.startsWith('--mode='))) process.argv.push('--mode=main');

// Kamera 1 m kolmo před osou. Všech sedm míst měříme ve stejné světové výšce.
// Uprostřed je příčle, vzorek skla leží 18 cm vedle ní.
function measure({ key, night, mode }) {
  const g = window.game, b = g.buildings, c = g.camera.clone(), r = g.renderer;
  const tile = b.tiles.get(key), entry = b.lodTiles.find(t => t.key === key);
  const end = b.doorEnd, lit = b.lit.value.x, auto = r.shadowMap.autoUpdate;
  const canvas = r.domElement, gl = r.getContext(), px = new Uint8Array(8);
  c.near = .1;
  c.far = 5000;
  c.fov = 90;
  c.updateProjectionMatrix();
  const read = offset => {
    gl.readPixels(Math.floor(canvas.width / 2 + offset * canvas.height / 2), canvas.height / 2, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return [[...px.slice(0, 3)], [...px.slice(4, 7)]];
  };
  const rows = [];
  try {
    r.shadowMap.autoUpdate = false;
    const dist = b.tileDist(-4, 0, c.position);
    b.updateLod(c.position, 1800, mode === 'lod0' ? end : mode === 'lod1' ? 0 : dist + 14);
    const near = tile.meshes.some(m => m.visible), far = b.lod[0].getVisibleAt(entry.ids[0]);
    const blend = b.activeDoors.find(d => d.key === key)?.steps;
    for (let i = 0; i < 7; i++) {
      const t = (i + .5) / 7, x = -1626.8 + .2 * t, z = 404 + 21.7 * t;
      const len = Math.hypot(.2, 21.7);
      c.position.set(x + 21.7 / len, 89, z - .2 / len);
      c.lookAt(x, 89, z);
      b.lit.value.x = lit;
      if (i === 0) r.render(g.scene, c); // První kreslení po výměně materiálu nahraje masku prolnutí.
      r.render(g.scene, c);
      const row = { pane: read(.18), bar: read(0), matrix: [...c.matrixWorld.elements, ...c.projectionMatrix.elements] };
      if (i === 1 || i === 5) row.image = canvas.toDataURL('image/jpeg', .94).split(',')[1];
      if (night && mode === 'lod0') {
        // Pozitivní test skla nezávislý na tom, která okna jsou v tuto hodinu rozsvícená.
        for (const value of [0, 1]) {
          b.lit.value.x = value;
          r.render(g.scene, c);
          row[value ? 'on' : 'off'] = [read(.18)[0], read(0)[0], read(.95)[0]];
        }
      }
      rows.push(row);
    }
    return { rows, near, far, blend };
  } finally {
    r.shadowMap.autoUpdate = auto;
    b.lit.value.x = lit;
    b.updateLod(g.camera.position, 1800, end);
  }
}

const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
await checkIprBuildingBatch({
  label: 'ipr-petrin-pruceli', tile: [-4, 0],
  previous: [{ tile: [-4, -1], ridge: [-1646.2, 57.6, -117.3] }],
  views: [['vychod', [-1625.7, 89, 415], [-1626.7, 89, 415]]],
  ridges: [[-1633.2, 95.3, 408.8]],
  routes: [
    [[-1625.2, 393.7], [-1625, 403], [-1625.7, 415], [-1625.6, 424], [-1623, 431]],
    [[-1628, 493], [-1627.3, 500], [-1627, 506]],
  ],
  entrances: [{ osm: 4440184291, type: 'restaurant' }],
  async inspect(page, { key, active }) {
    assert.equal(await page.evaluate(() => window.game.multiDrawFallback.forced), forced);
    const result = {};
    for (const night of [false, true]) {
      await page.evaluate(hour => { window.game.time.seconds = hour * 3600; }, night ? 22 : 13);
      await page.waitForFunction(n => n ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, night);
      for (const mode of ['lod0', 'prolnuti', 'lod1']) {
        const name = (night ? 'noc-' : 'den-') + mode;
        const frame = await page.evaluate(measure, { key, night, mode });
        assert.deepEqual([frame.near, frame.far], [mode !== 'lod1', mode !== 'lod0']);
        if (mode === 'prolnuti') assert.equal(frame.blend, 8);
        for (const [i, row] of frame.rows.entries()) if (row.image) {
          writeFileSync(`${out}/${name}-${i + 1}.jpg`, Buffer.from(row.image, 'base64'));
          delete row.image;
        }
        result[name] = frame;
        if (mode === 'lod1') {
          const prefix = night ? 'noc' : 'den';
          for (const [i, row] of result[prefix + '-prolnuti'].rows.entries()) {
            for (const part of ['pane', 'bar']) {
              // Sousední pixely masky 8/16. Pořadí závisí na rozměru framebufferu.
              const near = result[prefix + '-lod0'].rows[i][part], far = frame.rows[i][part];
              assert.ok([0, 1].some(k => diff(row[part][k], near[k]) <= 3 &&
                diff(row[part][1 - k], far[1 - k]) <= 3), 'Prolnutí ' + name + ' osa ' + (i + 1));
            }
          }
        }
        if (mode !== 'lod0') continue;
        const mask = frame.rows.map(row => {
          if (!night) return diff(row.pane[0], row.bar[0]) > 25;
          for (const i of [1, 2]) assert.ok(diff(row.on[i], row.off[i]) <= 3, 'Příčle ani omítka nesvítí.');
          return diff(row.on[0], row.off[0]) > 50;
        });
        console.log(name, mask.map(Number).join(''), JSON.stringify(frame.rows.map(({ matrix, ...rgb }) => rgb)));
        assert.equal(mask.map(Number).join(''), before && active ? '0001111' : '1111111');
      }
    }
    await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
    await page.waitForFunction(() => window.game.buildings.night.value < .05);
    if (reference) {
      const a = JSON.parse(readFileSync(reference)).observation;
      for (const [name, frame] of Object.entries(result)) for (const [i, row] of frame.rows.entries()) {
        assert.deepEqual(row.matrix, a[name].rows[i].matrix);
      }
    }
    return result;
  },
});
