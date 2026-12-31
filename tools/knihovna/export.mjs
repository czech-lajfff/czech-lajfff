// npx vite-node --config tools/knihovna/historical.mjs tools/knihovna/export.mjs (z kořene projektu)
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toLatLon, toLocal } from '../../src/geo/proj';
import { TOWERS } from '../../src/world/landmarkRules';
import { CASTLE_ULTRA, FRAME } from '../../src/world/castle/castlePlan';
import { toWorld } from '../../src/world/castle/castleMesh';
import { MODELS } from '../../src/world/ultra/landmarks/models';
import { candidates, bridges } from './candidates.mjs';
import { compact } from './compact.mjs';
import { castleBody } from './castle.mjs';
import { catalog } from '../../web/knihovna/catalog.mjs';
import { GILT, trinityShape } from '../../src/world/trinityColumn';
import { KIND } from '../../src/world/ultra/landmarks/mason';
import { rights, credits } from '../../web/knihovna/rights.mjs';
import { Mason } from '../../src/world/ultra/landmarks/mason';
import { parseStatues } from '../../src/world/ultra/landmarks/statues';

// GLTFExporter čte binární Blob přes FileReader i v režimu bez obrázků.
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};

function mesh(p) {
  const g = new T.BufferGeometry();
  g.setIndex(new T.BufferAttribute(p.index, 1));
  g.setAttribute('position', new T.BufferAttribute(p.position, 3));
  const normals = new Float32Array(p.position.length), colors = new Uint8Array(p.color.length);
  const n = new T.Vector3(), c = new T.Color();
  // Shader Ultra ukládá čtyřsložkové normály a sRGB. V glTF je COLOR_0 lineární.
  for (let i = 0; i < p.color.length; i += 4) {
    n.fromArray(p.normal, i).normalize();
    if (!n.lengthSq()) n.set(0, 1, 0);
    n.toArray(normals, i / 4 * 3);
    c.setRGB(p.color[i] / 255, p.color[i+1] / 255, p.color[i+2] / 255, T.SRGBColorSpace);
    c.multiplyScalar(p.aSurf[i+3] / 255);
    colors.set([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), 255], i);
  }
  g.setAttribute('normal', new T.BufferAttribute(normals, 3));
  g.setAttribute('color', new T.BufferAttribute(colors, 4, true));
  return new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: T.DoubleSide }));
}

function inspect(scene) {
  let triangles = 0;
  scene.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry;
    for (const attr of Object.values(g.attributes)) assert(attr.array.every(Number.isFinite));
    assert(g.index.array.every(i => i < g.attributes.position.count));
    triangles += g.index.count / 3;
  });
  const box = new T.Box3().setFromObject(scene, true);
  assert(Number.isInteger(triangles) && triangles > 0);
  assert(box.getSize(new T.Vector3()).toArray().every(v => v > 0 && v < 600));
  return { triangles, min: box.min.toArray(), max: box.max.toArray() };
}

const statues = set => parseStatues(Uint8Array.from(inflateSync(readFileSync('public/models/ultra/sochy-' + set + '.bin'))).buffer);

// Kontrolní body ve WGS84 pro první bod mostovky a počátky spojených modelů.
// Na rozdíl od místních souřadnic je nezískáváme z posunutých dat pro geometrii.
const anchors = {
  charlesBridge: [50.087174, 14.407145], cechBridge: [50.092289, 14.417548],
  legiiBridge: [50.081267, 14.408071], palackehoBridge: [50.073000, 14.413750],
  hradKatedrala: [50.090854, 14.400574], townHall: [50.087046, 14.420669],
  mikulas: [50.087966, 14.402973],
};
const assemblies = {
  tynNorth: ['tynSouth'], mikulas: ['belfry'], townHall: ['orloj'],
  hradKatedrala: ['vitusMain', 'vitusNorth', 'vitusSouth'],
};

function addLayers(group, model, level, shrink) {
  function add(p, matrix) {
    if (!p) return;
    const item = shrink ? compact(mesh(p)) : mesh(p);
    if (matrix) item.applyMatrix4(new T.Matrix4().fromArray(matrix));
    group.add(item);
  }
  add(model.base);
  add(level === 'near' ? model.fine : model.far);
  for (const part of model.parts) add(part.geometry, part.matrix);
}

// Rámec první stavby je společný oběma úrovním. Katedrála má výšky nad hladinou.
// Špice jižní věže 161,7 m dle IPR, výška modelu 96,45 m.
function component(origin, key) {
  const site = TOWERS.find(t => t.key === key);
  const mason = new Mason(0), spec = MODELS[key];
  spec.build(mason, spec.statues ? statues(spec.statues) : new Map());
  const model = mason.pack();
  const y = key.startsWith('vitus') ? 65.25 : (site.datum ?? 0) - (origin.datum ?? 0);
  const offset = new T.Vector3(site.c[0] - origin.c[0], y, site.c[1] - origin.c[1])
    .applyAxisAngle(new T.Vector3(0, 1, 0), origin.a);
  return (level, shrink) => {
    const group = new T.Group();
    group.position.copy(offset);
    group.rotation.y = origin.a - site.a;
    addLayers(group, model, level, shrink);
    return group;
  };
}
assert(typeof __HISTORICAL_EXPORT__ !== 'undefined' && __HISTORICAL_EXPORT__, 'Použij --config tools/knihovna/historical.mjs');
const trial = process.argv.includes('--candidates');
const root = trial ? 'test-results/knihovna/kandidati' : process.env.MODEL_DIR || 'web/vystup/modely';
const manifest = {};
const original = ['oldTownBridge', 'sitkovWater', 'powder', 'tynNorth', 'mikulasOldTown'];
const approved = [...original, ...Object.keys(catalog)];
let bodies;
async function generate(key) {
  const source = key.replace(/^charles-/, 'charles:');
  const { build, statues: set } = MODELS[source];
  if (source.startsWith('charles:') || (key.endsWith('Bridge') && key !== 'oldTownBridge')) bodies ??= await bridges();
  const data = bodies?.[source];
  const site = data ? { c: data.origin, a: data.a ?? 0 }
    : CASTLE_ULTRA[key] ? { c: toWorld(...CASTLE_ULTRA[key].c), a: FRAME.a }
    : TOWERS.find(t => t.key === key);
  const { c: [x,z], a } = site;
  const children = assemblies[key]?.map(k => component(site, k)) ?? [];
  const [latitude, longitude] = toLatLon(x,z);
  const mason = new Mason(data?.under ?? 0);
  build(mason, set ? statues(set) : new Map(), data);
  if (key === 'hradKatedrala' || key === 'hradCernaVez') castleBody(mason, site, key);
  // V simulaci průjezd uzavírá povrch mostu. Mezi prahy portálů chybí devět metrů dlažby.
  if (key === 'oldTownBridge') {
    const corner = (x, z) => new T.Vector3(x, 0.02, z);
    mason.quad(corner(-4.5, -3.49), corner(-4.5, 3.49), corner(4.5, 3.49), corner(4.5, -3.49), { color: '#847d73' });
  }
  const model = mason.pack();
  assert(model.base);
  // Srovnat podzemní přesah stěn s patou věží na III. nádvoří.
  if (key === 'hradKatedrala') for (const layer of [model.base, model.fine, model.far]) {
    if (!layer) continue;
    for (let i = 1; i < layer.position.length; i += 3) layer.position[i] = Math.max(65.25, layer.position[i]);
  }
  mkdirSync(join(root, key), { recursive: true });
  if (!trial) writeFileSync(join(root, key, 'LICENSE.txt'), rights(key));
  for (const level of ['near', 'far']) {
    const scene = new T.Group();
    scene.userData = { key, level, latitude, longitude, rotationYRadians: a === 0 ? 0 : -a, units: 'm', up: 'Y',
      attribution: credits(key), license: 'LICENSE.txt' };
    const shrink = !original.includes(key);
    if (level === 'far' && key === 'trinityColumn') {
      const light = new Mason(0);
      trinityShape(1, light.under, (g, color) => {
        light.mesh(g, null, color === GILT ? { color, kind: KIND.gold } : { color, rough: .87, soot: .14 }, true);
        g.dispose();
      });
      addLayers(scene, light.pack(), level, shrink);
    } else addLayers(scene, model, level, shrink);
    for (const make of children) scene.add(make(level, shrink));
    if (shrink && !trial) {
      // KHR_mesh_quantization jen pro normály. Souřadnice zůstávají přesné.
      scene.traverse(item => {
        if (!item.isMesh) return;
        const n = item.geometry.attributes.normal;
        const bytes = Int8Array.from(n.array, v => Math.round(v * 127));
        item.geometry.setAttribute('normal', new T.BufferAttribute(bytes, 3, true));
      });
    }
    const before = inspect(scene);
    if (!trial && level === 'far') assert(before.triangles <= (key === 'townHall' ? 177298 : 160000));
    const bytes = await new GLTFExporter().parseAsync(scene, { binary: true });
    if (!trial) assert(bytes.byteLength <= (level === 'near' ? 24 * 1024 ** 2 : 8000000));
    const loaded = await new GLTFLoader().parseAsync(bytes, '');
    assert.deepEqual(inspect(loaded.scene), before);
    const metadata = loaded.scene.children[0].userData;
    assert.deepEqual(metadata, scene.userData);
    // Landmarks.ts umisťuje mosty na začátek osy, nikoli do středu rozpětí.
    const [east, south] = toLocal(metadata.latitude, metadata.longitude);
    assert(Math.hypot(east, south) > 0.01, key + ' má souřadnice počátku města');
    if (anchors[key]) {
      const [x0, z0] = toLocal(...anchors[key]);
      assert(Math.hypot(east - x0, south - z0) < 2, key + ' mimo kontrolní bod');
    }
    assert(Math.hypot(east - site.c[0], south - site.c[1]) < 0.01, key + ' má posunutou polohu');
    const path = key + '/' + level + '.glb', data = new Uint8Array(bytes);
    manifest[path] = { bytes: data.length, triangles: before.triangles, sha256: createHash('sha256').update(data).digest('hex') };
    console.log(path, manifest[path], before);
    writeFileSync(join(root, path), data);
  }
}
const remaining = Object.keys(MODELS).filter(key => ![...original, 'tynSouth', 'marianColumn', ...candidates].includes(key));
const selection = process.env.CANDIDATES?.split(',');
for (const key of trial ? [...candidates, ...remaining].filter(k => !selection || selection.includes(k)) : approved) {
  try { await generate(key); }
  catch (error) {
    if (!trial) throw error;
    console.error('CHYBA', key, error);
    process.exitCode = 1;
  }
}
writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
if (!trial) assert(Object.values(manifest).reduce((sum, file) => sum + file.bytes, 0) <= 400_000_000);
if (!trial) assert.deepEqual(manifest, JSON.parse(readFileSync('web/knihovna/manifest.json')), 'Změna GLB vyžaduje novou kontrolu před vydáním.');
