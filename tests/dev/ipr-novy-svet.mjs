// Nový Svět 82/13 a 83/15. Jen proti vývojovým serverům; příprava B
// a postup pro A/B, výpadek a chybný hash v docs/IPR-NOVY-SVET-OKNA.md.
import { startGame } from '../lib/start-game.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const views = [
  ['ulice82', [-2147, null, -380.9], [-2138, 72, -377.9]],
  ['ulice83', [-2161, null, -382.6], [-2155, 72, -379.5]],
  ['vychod', [-2126, 76, -377], [-2131.4, 73.5, -376]],
  ['stred', [-2142, 77, -378], [-2147.85, 75, -377]],
  ['zapad', [-2168, 76.5, -379], [-2162.1, 73.9, -377.6]],
  ['zahrada', [-2145, 83, -355], [-2147, 72, -376]],
];
const arg = key => process.argv.find(a => a.startsWith(`--${key}=`))?.split('=')[1];
const mode = arg('mode') ?? 'davka';
const onlyProbe = process.argv.includes('--jen-rezy');
if (onlyProbe) assert.ok(arg('rezy') && ['main', 'davka'].includes(mode));
if (['chybi', 'chybny-hash'].includes(mode)) assert.ok(!arg('rezy'), 'Výpadky spouštět bez --rezy.');
if (!onlyProbe && mode !== 'main') assert.ok(arg('srovnat'), 'Chybí --srovnat se záznamem A.');
if (!onlyProbe) await checkIprBuildingBatch({
  label: 'novy-svet-okna', tile: [-5, -1], previous: [],
  views, ridges: [[-2147.5, 75.77, -374.88], [-2148.03, 76.75, -374.91]],
  routes: [[[-2166, -383.3], [-2154.96, -381.5], [-2154.96, -380.43], [-2151.3, -381.9],
    [-2139.45, -380.4], [-2139.45, -379.43], [-2135, -379.8], [-2122.9, -378.3]]],
});

if (arg('rezy')) {
  const report = JSON.parse(readFileSync(arg('rezy')));
  await probe(report[mode === 'davka' ? 'davka' : 'main']);
}

// Samostatná stránka: testovací materiál ani řízené přepnutí LOD nesmí
// ovlivnit počty, běžné snímky nebo zkoušky výpadků společného skriptu.
async function probe({ sections, hashes }) {
  const browser = await launchBrowser();
  try {
    const errors = [];
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await installIprLodProbe(page);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const url = gameUrl();
    url.searchParams.set('quality', 'medium');
    await fixClock(page, [2026, 6, 15]);
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60000*T });
    await page.waitForFunction(() => window.game.started);
    await clearWeather(page);
    await page.evaluate(() => {
      const g = window.game;
      g.time.seconds = 13*3600;
      g.time.paused = true;
      g.player.spawn(-2147, -381, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    });
    await page.waitForFunction(() => {
      const g = window.game;
      return g.world.measurementStatus(-2147, -381, 600).ready && !g.terrain.uploading;
    }, null, { timeout: 60000*T });
    const { faces, areas, sight, thresholds } = await page.evaluate(measure, { sections, views });
    for (const [lod, rows] of faces.entries()) {
      const real = new Set(rows.map(t => createHash('sha256').update(JSON.stringify(t)).digest('hex')));
      const missing = hashes[lod].filter(key => !real.has(key));
      assert.equal(missing.length, 0, `LOD${lod}: chybí ${missing.length} z ${hashes[lod].length} trojúhelníků`);
    }
    console.log('Prahy', thresholds, 'paprsky z kamer', sight, 'trojúhelníků', hashes.map(h => h.length));
    console.table(areas);
    for (const { label, measured, expected, exposed, outside } of areas) {
      assert.ok(Math.abs(measured-expected) < .04 && Math.abs(outside-exposed) < .04, label);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

async function measure({ sections, views }) {
  const { Color, Mesh, BufferGeometry, OrthographicCamera, Scene, Vector3, WebGLRenderTarget, Raycaster } =
    await import('/node_modules/.vite/deps/three.js');
  const g = window.game, b = g.buildings, r = g.renderer, key = '-5,-1';
  const need = (ok, what) => { if (!ok) throw new Error(what); };
  const thresholds = [];
  for (const [x, z, wall, direction] of [
    [-2139.45, -379.43, -378.73, -1], [-2139.83, -373.70, -374.40, 1],
    [-2154.96, -380.43, -379.72, -1], [-2154.96, -374.58, -375.28, 1],
  ]) {
    for (let i = 0; i <= 10; i++) need(g.collision.freeSpot(x, z+direction*i/10, .4, 0), 'Neprůchozí přístup');
    need(!g.collision.freeSpot(x, wall, .4, 0), 'Průchod zdí');
    need(!g.places.doors.some(d => Math.hypot(d.x-x, d.z-z) < 10), 'Prověřit nový vstup do interiéru');
    thresholds.push([x, g.terrain.heightAt(x,z), z]);
  }
  const near = b.tiles.get(key).meshes;
  const block = window.iprLodBlock(key);
  const { mesh: far, entry, range } = block;
  const eye = new Vector3(-2147, 70, -381);
  // Pásmo 28 m, v každém kroku opačná znaménka testu Bayerovy matice.
  for (let n = 0; n <= 16; n++) {
    b.updateLod(eye.clone().set(-2500-b.doorEnd+28*(1-n/16), 30, -250), 3000, b.doorEnd);
    need(near.every(m => m.visible === (n < 16)) && block.visible === (n > 0), 'Viditelnost LOD ' + n);
    if (n < 16) need(near.every(m => m.geometry.attributes.lodDoor.array.every(v => v === n)), 'LOD0 ' + n);
    if (n > 0) need(far.geometry.attributes.lodDoor.array.subarray(entry.start, entry.start+entry.count)
      .every(v => v === (n === 16 ? 0 : -n)), 'LOD1 ' + n);
  }
  b.updateLod(eye, 3000, b.doorEnd);

  const faces = [[], []], areas = [], sight = [];
  for (const lod of [0, 1]) {
    const scene = new Scene();
    scene.background = new Color(0);
    const base = lod ? b.lodMaterial : b.material;
    // Jen na kopii ve zvláštním cíli čteme isWin / lodWin místo barvy.
    // Nezaměnit tmavou omítku, římsu, portál či stín za okno.
    const mat = base.clone();
    mat.defines = { ...base.defines, NIGHT_ON: '' };
    mat.customProgramCacheKey = () => 'novy-svet-' + lod;
    mat.onBeforeCompile = function(sh, renderer) {
      base.onBeforeCompile.call(this, sh, renderer);
      sh.uniforms.uNight = { value: 1 };
      const last = sh.fragmentShader.lastIndexOf('}');
      sh.fragmentShader = sh.fragmentShader.slice(0, last) +
        `gl_FragColor = vec4(${lod ? 'lodWin' : 'isWin'},0.,0.,1.); }`;
    };
    for (const mesh of lod ? [far] : near) {
      const { attributes, index, drawRange } = mesh.geometry;
      const indices = [];
      const start = lod ? range.indexStart : drawRange.start;
      const end = lod ? start+range.indexCount : Math.min(index.count, start+drawRange.count);
      for (let i = start; i < end; i += 3) {
        const ids = [index.getX(i), index.getX(i+1), index.getX(i+2)];
        const p = window.iprLodView(attributes.position);
        if (!ids.every(j => p.getX(j) > -2171 && p.getX(j) < -2121 && p.getZ(j) > -381 && p.getZ(j) < -371)) continue;
        indices.push(...ids);
        const attrs = [attributes.position, attributes.normal];
        if (!lod) attrs.push(attributes.aFac);
        faces[lod].push(ids.flatMap(j => attrs.flatMap(a => Array.from(a.array.subarray(j*a.itemSize, (j+1)*a.itemSize)))));
      }
      if (!indices.length) continue;
      const geo = new BufferGeometry();
      for (const [name, a] of Object.entries(attributes)) geo.setAttribute(name, a);
      geo.setIndex(indices);
      const obj = new Mesh(geo, mat);
      obj.frustumCulled = false;
      scene.add(obj);
    }
    const target = new WebGLRenderTarget(1024, 1024);
    const pixels = new Uint8Array(1024*1024*4);
    const old = r.getRenderTarget();
    try {
      r.setRenderTarget(target);
      for (const [label, { start, end, masks }] of Object.entries(sections)) {
        if (!label.endsWith(lod ? ':11' : ':00')) continue;
        const a = new Vector3(start[0], 74.2, start[1]), c = new Vector3(end[0], 74.2, end[1]);
        const center = a.clone().lerp(c, .5), width = a.distanceTo(c);
        const axis = c.sub(a).normalize().cross(new Vector3(0, 1, 0));
        for (const [i, side] of masks.entries()) {
          // Západní normála osy od ulice míří od první budovy ke druhé.
          const cam = new OrthographicCamera(-width/2, width/2, 3, -3, .999, 1.001);
          cam.position.copy(center).addScaledVector(axis, i ? -1 : 1);
          cam.lookAt(center);
          r.render(scene, cam);
          r.readRenderTargetPixels(target, 0, 0, 1024, 1024, pixels);
          // Vedle celé plochy zvlášť část nad profilem souseda, nikoli
          // nad jeho jednou maximální výškou. +x kamery je u prvního domu k zahradě.
          let count = 0, visibleCount = 0;
          const panes = Object.values(side).filter(m => m.full?.y[0] > 71.2);
          const roof = sections[label].profile;
          for (let col = 0; col < 1024; col++) {
            const s = width * (i ? 1023.5-col : col+.5)/1024;
            const { a, b, low, high } = roof.find(c => s >= Math.min(c.a,c.b) && s <= Math.max(c.a,c.b));
            const y = low[1-i] + (high[1-i]-low[1-i])*(s-a)/(b-a);
            for (let row = 0; row < 1024; row++) {
              if (pixels[4*(row*1024+col)] < 128) continue;
              count++;
              if (71.2 + (row+.5)*6/1024 > y) visibleCount++;
            }
          }
          const expected = panes.reduce((sum, pane) => sum + pane.full.area, 0);
          const exposed = panes.reduce((sum, pane) => sum + (pane.exposed?.area ?? 0), 0);
          const pixel = width * 6 / 1024**2;
          areas.push({ label, i, expected, measured: count*pixel, exposed, outside: visibleCount*pixel });
          for (const [name, { exposed }] of Object.entries(side)) {
            if (!exposed || exposed.area < .001) continue;
            const p = new Vector3(...exposed.witness);
            const outward = axis.clone().multiplyScalar(i ? -1 : 1);
            const ndc = p.clone().project(cam);
            const pixelIndex = 1024*Math.floor((1+ndc.y)*512) + Math.floor((1+ndc.x)*512);
            need(pixels[4*pixelIndex] >= 128, 'Svědek mimo masku ' + label + ' ' + name);
            const visible = [];
            for (const [view, [x, y, z]] of views) {
              const origin = new Vector3(x, y ?? g.terrain.heightAt(x, z)+1.65, z);
              const ray = new Raycaster(origin, p.clone().sub(origin).normalize());
              const first = ray.intersectObjects(scene.children)[0];
              if (first && first.point.distanceTo(p) < .001) {
                need(first.face.normal.dot(outward) > .999, 'Nesouhlas líce ' + label);
                visible.push(view);
              }
            }
            if (!lod) need(visible.includes(i ? 'vychod' : 'zapad'), 'Okno není vidět z kontrolní kamery');
            sight.push([label, name, visible]);
          }
        }
      }
    } finally {
      r.setRenderTarget(old);
      target.dispose();
      mat.dispose();
    }
  }
  return { faces, areas, sight, thresholds };
}
