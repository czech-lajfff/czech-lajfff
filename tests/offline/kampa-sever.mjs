// Část #550. Vstupy mimo git, licence, verze a opakování: docs/IPR-KAMPA-SEVER.md.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fromFile } from 'geotiff';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { borders, local, observations, route, select } from '../../tools/ipr-3d/kampa-sever.mjs';
import { ATTRIBUTION, fileDigest } from '../../tools/ipr-3d/sources.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

const root = process.env.KAMPA_SEVER;
assert.ok(root, 'KAMPA_SEVER musí ukazovat na připravené vstupy mimo git.');
const tile = 'public/data/world/t_-2_0.bin';
const hashes = {
  [tile]: '43a2d72ba8a7b59d7a0f4b3acad51308897aceb9dbc52932290a69c4f62bab55',
  '1g/PRAH71.laz': '8981eb778adfaca56fc051acacd9a1319f0c3be73bfdc457f59682a04a31175a',
  'ok/PRAH71.laz': 'e551aea22e728dc904a9a6d4c1723c36e884066b0ec3813ee7f87462fc6f0948',
  'DSM_1m_voda.tif': '4c789920c77a3ffadec6bd675416b99d4c44e9e2b1f77342b6371382f7c86035',
  DI: 'd175c825932993ecde46edc779b932cd7449ab3450eb63b1342681c290a9b4e5',
  ZPS_OPL: '919a9e7128f98ed92dcc9f928737755bd531dfc9d2409da026b6405e49f38c3f',
  ZPS_KR: 'ea81e0309972c40cc835c5d9e531267ef94fb3b3e21449fce4db994a23f7e776',
  ZPS_PB: '3f8a60b2c113e11b317139abc4c382c5399bad50590e7938dadf410bfb48a38d',
};
const layers = {
  DI: [1000414276726, 1000414275569],
  ZPS_OPL: [1000210181210, 1000424557500, 1000424566364],
  ZPS_KR: [100096865425, 100096865426, 1000105284114],
  ZPS_PB: [100017485001, 100017766963, 100017451376],
};
const archive = layer => join(root, 'VS_CZ010_MOMC_500054_20261130_' + layer + '.jvf.zip');
for (const [key, hash] of Object.entries(hashes)) {
  const name = key === tile ? tile : layers[key] ? archive(key) : join(root, key);
  assert.equal((await fileDigest(name)).sha256, hash, 'Jiný vstup: ' + key);
}

// Jen daná serializace JVF, oddělené 3D prstence. PB nečíst celé do paměti.
const records = {};
for (const [layer, ids] of Object.entries(layers)) {
  const child = spawn('unzip', ['-p', archive(layer)], { stdio: ['ignore', 'pipe', 'inherit'] });
  const done = once(child, 'close');
  let buffer = '', type;
  for await (const chunk of child.stdout.setEncoding('utf8')) {
    const parts = (buffer + chunk).split(/<\/\w+:ZaznamObjektuRefV>/);
    buffer = parts.pop();
    for (const part of parts) {
      type = part.match(/:ObjektovyTypNazev [^>]+>([^<]+)/)?.[1] ?? type;
      const id = Number(part.match(/<atr:ID>(\d+)</)?.[1]);
      if (!ids.includes(id)) continue;
      const lines = [];
      for (const [, , body] of part.matchAll(/<gml:(Point|LineString) srsName="EPSG:5514" srsDimension="3"[^>]*>([\s\S]*?)<\/gml:\1>/g)) {
        const xyz = body.match(/<gml:pos(?:List)?>([^<]+)/)[1].trim().split(/\s+/).map(Number);
        assert.equal(xyz.length % 3, 0);
        lines.push(Array.from({ length: xyz.length / 3 }, (_, i) => xyz.slice(3 * i, 3 * i + 3)));
      }
      assert.ok(type && lines.length && !records[id]);
      records[id] = { type, lines, level: Number(part.match(/<atr:UrovenUmisteniObjektu(?:DI|ZPS)>(-?\d+)/)[1]),
        heightClass: Number(part.match(/<atr:TridaPresnostiVyska>(\d+)/)[1]) };
    }
  }
  assert.equal((await done)[0], 0);
  for (const id of ids) assert.ok(records[id], 'Chybí ' + id);
}

const box = [-743786, -1042944, -743718, -1042896];
const [west, south, east, north] = box;
// LAZ po blocích; do JS jen místní výřez. Čas a číslo snímku kontrolujeme v celém okně.
function laz(file, source, time, photo) {
  const csv = execFileSync('python3', ['-c', `
import laspy, numpy as np, sys
w,s,e,n,t,p=map(int,sys.argv[2:])
with laspy.open(sys.argv[1]) as f:
    assert f.header.global_encoding.gps_time_type == 1
    assert (f.header.scales == .01).all()
    for c in f.chunk_iterator(1000000):
        a=c[(c.x>=w)&(c.x<e)&(c.y>=s)&(c.y<n)]
        if len(a):
            assert (a.gps_time==t).all() and (a.point_source_id==p).all()
            np.savetxt(sys.stdout, np.c_[a.x,a.y,a.z,a.classification,a.synthetic,a.withheld],
                       fmt='%.2f,%.2f,%.2f,%d,%d,%d')
`, join(root, file), ...box.map(String), String(time), String(photo)], { encoding: 'utf8', maxBuffer: 8 << 20 });
  return csv.trim().split('\n').map(line => {
    const [e, n, h, cls, synthetic, withheld] = line.split(',').map(Number);
    return { source, xy: [e, n], h, cls, synthetic, withheld };
  });
}
async function raster() {
  const file = await fromFile(join(root, 'DSM_1m_voda.tif'));
  try {
    const img = await file.getImage();
    assert.deepEqual(img.getResolution(), [1, -1, 0]);
    assert.equal(img.getGeoKeys().GTRasterTypeGeoKey, 1);
    const [x, y] = img.getOrigin();
    const [values] = await img.readRasters({ window: [west - x, y - north, east - x, y - south] });
    return Array.from(values, (h, i) => ({ source: 'dsm', h,
      xy: [west + i % (east - west) + 0.5, north - Math.floor(i / (east - west)) - 0.5] }));
  } finally { await file.close(); }
}

const clouds = {
  laser: laz('1g/PRAH71.laz', 'laser', -29425600, 0),
  ok: laz('ok/PRAH71.laz', 'ok', 434532746, 36639),
  dsm: await raster(),
};
assert.equal(clouds.ok.length, (east - west) * (north - south) * 25);
const { frame, length } = route(decodeTile(await readFile(tile)).roads);
const [southId, deckId, northId] = layers.ZPS_OPL;
const [axis, branch] = layers.DI;
for (const id of layers.ZPS_OPL) {
  assert.equal(records[id].type, 'provozní plocha pozemní komunikace');
  assert.equal(records[id].level, Number(id === deckId));
}
assert.equal(records[axis].level, 1);
assert.deepEqual(records[axis].lines.map(l => l.length), [2]);
const along = xyz => {
  const { ds: s, n } = frame(0).relative(local(xyz));
  return { xyz, s, n };
};
const vertices = records[axis].lines[0].map(along).sort((a, b) => a.s - b.s);
const bySource = fn => Object.fromEntries(Object.entries(clouds).map(([name, points]) => [name, fn(points, name)]));

// Porovnání přímo v S-JTSK, bez OSM jako prostředníka. U DSM buňka obsahující bod.
const checks = vertices.map(({ xyz, s, n }) => {
  const [e, y, h] = xyz;
  function around(radius) {
    return bySource((points, name) => {
      const near = points.filter(({ xy: [x, z] }) => name === 'dsm'
        ? Math.floor(e) === Math.floor(x) && Math.floor(y) === Math.floor(z) : Math.hypot(e - x, y - z) <= radius);
      const accepted = select(near, records[deckId].lines, true);
      const data = observations(accepted, xyz);
      return { excluded: near.length - accepted.length, data, delta: data && [data.min - h, data.max - h] };
    });
  }
  return { xyz, s, n, close: around(0.4), wide: around(1) };
});

// Pásy 1 × 1 m. Na předpolí vlevo až do křižovatky. Žádné doplnění prázdných polí.
const rows = [];
for (const s of [-8, -4, 0, vertices[0].s, length / 2, vertices[1].s, length, ...[1, 2, 3, 4, 8].map(d => length + d)]) {
  const id = s < 0 ? southId : s > length ? northId : deckId;
  const rings = records[id].lines, f = frame(s);
  const edges = borders(rings, f);
  assert.ok(edges);
  const offsets = id === northId ? [-29, -25, -20, -15, -10, -8, -6, -4, -3, -2, -1, 0, 1, 2, 3] : [-2, -1, 0, 1, 2];
  const bins = offsets.filter(n => n > edges.left.n && n < edges.right.n).map(n => {
    const xy = wgsToKrovak(...toLatLon(...f.at(n)));
    const samples = bySource(points => {
      const near = points.filter(p => Math.abs(p.xy[0] - xy[0]) < 1 && Math.abs(p.xy[1] - xy[1]) < 1)
        .filter(p => {
          const pos = f.relative(local(p.xy));
          return Math.abs(pos.ds) < 0.5 && Math.abs(pos.n - n) < 0.5;
        });
      const accepted = select(near, rings, id === deckId);
      return { excluded: near.length - accepted.length, data: observations(accepted, xy) };
    });
    return { n, xy, samples };
  });
  // Na A−8 m je v ose vidět vyšší konstrukce, nikoli povrch příjezdu.
  rows.push({ s, id, edges, ...(s === -8 ? { occluded: bins } : { bins }) });
}
const controls = [...layers.ZPS_KR, ...layers.ZPS_PB].map(id => {
  const { lines, ...meta } = records[id];
  return { id, ...meta, points: lines.flat().map(along) };
});
const junction = records[branch].lines.flat().map(along).filter(p => p.s > length && p.s < length + 12 && Math.abs(p.n) < 30);
// Regrese na pevném výdeji, nikoli kritéria pro převzetí kót.
assert.deepEqual(checks.map(c => c.xyz[2]), [187.32, 187.98]);
for (const [i, check] of checks.entries()) {
  for (const key of ['laser', 'ok', 'dsm']) {
    assert.ok(check.close[key].data && check.wide[key].delta[0] > (i === 0 ? 1 : 0.5));
  }
}
assert.deepEqual(rows.slice(-2).map(r => [r.edges.left.n, r.edges.right.n].map(n => n.toFixed(3))),
  [['-29.428', '3.400'], ['-29.699', '3.953']]);
const cross = rows.find(row => row.s === vertices[1].s);
const side = (offset, source) => cross.bins.find(b => b.n === offset).samples[source].data;
assert.ok(side(-1, 'ok').min > side(1, 'ok').max && side(-1, 'dsm').max < side(1, 'dsm').min);
const report = { osm: 28702005, attribution: [ATTRIBUTION, '© ČÚZK', '© přispěvatelé OpenStreetMap'],
  hashes, box, length, checks, rows, junction, controls };
console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? Number(v.toFixed(4)) : v, 2));
