// Čteme doloženou distribuci IPR: PolygonZ + DBF v UTF-8 + S-JTSK / Krovak East North.
// ZIP se neextrahuje na disk. Vstupy ověřené manifestem obsahují přesně tyto členy.
import { execFileSync } from 'node:child_process';

const intersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

function need(condition, reason) {
  if (!condition) throw new Error(`Neplatný Shapefile IPR: ${reason}`);
}

function attributes(dbf) {
  need(dbf.length >= 33, 'neúplná hlavička DBF');
  const count = dbf.readUInt32LE(4), header = dbf.readUInt16LE(8), stride = dbf.readUInt16LE(10);
  need(header >= 33 && header + count * stride <= dbf.length, 'neúplné záznamy DBF');
  const fields = new Map();
  let start = 1;
  for (let i = 32; i + 32 <= header; i += 32) {
    const name = dbf.toString('ascii', i, i + 11).replace(/\0.*$/, '');
    const size = dbf[i + 16];
    fields.set(name, [start, size]);
    start += size;
  }
  need(dbf[header - 1] === 13 && start === stride, 'popis polí DBF');
  const wanted = ['ID_BUD', 'TYP', 'AKTUALIZAC', 'ML'];
  need(wanted.every(name => fields.has(name)), 'chybí atributy ID_BUD, TYP, AKTUALIZAC nebo ML');
  return {
    count,
    read(i) {
      const o = header + i * stride;
      if (dbf[o] === 42) return null;
      need(dbf[o] === 32, 'příznak řádku DBF');
      const [id, type, date, sheet] = wanted.map(name => {
        const [start, size] = fields.get(name);
        return dbf.toString('utf8', o + start, o + start + size).trim();
      });
      need(/^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0 && type, 'chybí identita nebo typ objektu');
      return { id: Number(id), type, date, sheet };
    },
  };
}

function rings(shp, start, end) {
  const parts = shp.readUInt32LE(start + 36), count = shp.readUInt32LE(start + 40);
  const xy = start + 44 + 4 * parts, z = xy + 16 * count + 16;
  need(parts > 0 && count >= 4 && z + 8 * count <= end, 'neúplné souřadnice PolygonZ');
  const out = [];
  let from = 0;
  for (let i = 0; i < parts; i++) {
    const first = shp.readUInt32LE(start + 44 + 4 * i);
    const until = i + 1 === parts ? count : shp.readUInt32LE(start + 48 + 4 * i);
    need(first === from && until - first >= 4 && until <= count, 'index prstence PolygonZ');
    const ring = Array.from({ length: until - first }, (_, j) => {
      const k = first + j;
      return [shp.readDoubleLE(xy + 16 * k), shp.readDoubleLE(xy + 16 * k + 8), shp.readDoubleLE(z + 8 * k)];
    });
    need(ring[0].every((v, axis) => v === ring.at(-1)[axis]), 'neuzavřený prstenec PolygonZ');
    out.push(ring.slice(0, -1));
    from = until;
  }
  return out;
}

export function readPolygonZ(shp, dbf, bounds) {
  need(shp.length >= 100 && shp.readInt32BE(0) === 9994 && shp.readInt32LE(28) === 1000 &&
    shp.readInt32LE(32) === 15 && shp.readUInt32BE(24) * 2 === shp.length, 'hlavička souboru PolygonZ');
  const records = attributes(dbf), faces = [];
  let index = 0;
  for (let offset = 100; offset < shp.length; index++) {
    need(offset + 12 <= shp.length && index < records.count, 'neúplný nebo nadbytečný záznam SHP');
    const start = offset + 8, end = start + shp.readUInt32BE(offset + 4) * 2;
    need(end >= start + 4 && end <= shp.length, 'délka záznamu SHP');
    const format = shp.readUInt32LE(start);
    if (format !== 0) {
      need(format === 15 && start + 44 <= end, 'typ záznamu SHP');
      const box = Array.from({ length: 4 }, (_, i) => shp.readDoubleLE(start + 4 + 8 * i));
      need(box.every(Number.isFinite) && box[0] <= box[2] && box[1] <= box[3], 'obálka záznamu SHP');
      if (intersects(box, bounds)) {
        const rec = records.read(index);
        if (rec) faces.push({ ...rec, record: index + 1, rings: rings(shp, start, end) });
      }
    }
    offset = end;
  }
  need(index === records.count, 'počet záznamů SHP a DBF se liší');
  return faces;
}

export function openShapeArchive(path, stem) {
  const member = (ext) => execFileSync('unzip', ['-p', path, `${stem}.${ext}`], {
    maxBuffer: 128 * 1024 * 1024,
  });
  const prj = member('prj').toString('ascii');
  need(prj.startsWith('PROJCS["S-JTSK_Krovak_East_North",') &&
    prj.includes('PARAMETER["X_Scale",-1.0]') && prj.includes('PARAMETER["XY_Plane_Rotation",90.0]'),
  'očekáváno EPSG:5514, východ/sever');
  need(member('cpg').toString('ascii').trim() === 'UTF-8', 'očekáváno kódování DBF UTF-8');
  const shp = member('shp'), dbf = member('dbf');
  return bounds => readPolygonZ(shp, dbf, bounds);
}

export function readShapeArchive(path, stem, bounds) {
  return openShapeArchive(path, stem)(bounds);
}
