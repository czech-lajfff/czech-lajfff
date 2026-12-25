// Parcely a stavby z hromadného souboru RÚIAN (VFR, ČÚZK, CC BY 4.0): jeden ZIP za celou obec. Čte se proudem.
// Čísla parcel ani jiné identifikátory katastru se nevracejí: id parcely slouží jen k napojení domu na pozemek uvnitř čtení.
import { createReadStream, openSync, readSync, closeSync } from 'node:fs';
import { createInflateRaw } from 'node:zlib';

/** Způsoby využití stavby, u kterých zbytek parcely beru jako dvorek: objekt k bydlení, rodinný dům, rodinná rekreace. */
const FAMILY = new Set([3, 7, 8]);

const rings = (xml, tag) => {
  const geo = xml.match(new RegExp(`<${tag}>(.*?)</${tag}>`, 's'))?.[1];
  if (!geo) return [];
  return [...geo.matchAll(/<gml:(exterior|interior)>(.*?)<\/gml:\1>/gs)].map((m) => {
    const p = [];
    for (const [, list] of m[2].matchAll(/<gml:pos(?:List)?[^>]*>([^<]*)</g)) {
      const v = list.trim().split(/\s+/).map(Number);
      for (let i = 0; i + 1 < v.length; i += 2) if (v[i] !== p[p.length - 2] || v[i + 1] !== p[p.length - 1]) p.push(v[i], v[i + 1]);
    }
    if (p[0] === p[p.length - 2] && p[1] === p[p.length - 1]) p.length -= 2;
    return p;
  }).filter((p) => p.length >= 6 && p.every(Number.isFinite));
};

export const ringArea = (p) => {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += (p[j] - p[0]) * (p[i + 1] - p[1]) - (p[i] - p[0]) * (p[j + 1] - p[1]);
  return Math.abs(a) / 2;
};
const area = (list) => list.reduce((s, r, i) => s + (i ? -1 : 1) * ringArea(r), 0);

async function* elements(file, tags) {
  const fd = openSync(file), h = Buffer.alloc(30);
  readSync(fd, h, 0, 30, 0);
  closeSync(fd);
  if (h.readUInt32LE(0) !== 0x04034b50 || h.readUInt16LE(8) !== 8) throw new Error(`${file}: není ZIP s výměnným formátem RÚIAN`);
  const zip = createReadStream(file, { start: 30 + h.readUInt16LE(26) + h.readUInt16LE(28) }), xml = zip.pipe(createInflateRaw());
  zip.on('error', (e) => xml.destroy(e));
  xml.setEncoding('utf8');
  const open = new RegExp(`<vf:(${tags.join('|')}) `);
  let buf = '';
  for await (const chunk of xml) {
    buf += chunk;
    for (;;) {
      const m = open.exec(buf);
      // jen konec, ve kterém může začínat nový prvek
      if (!m) { buf = buf.slice(-40); break; }
      const close = `</vf:${m[1]}>`, end = buf.indexOf(close, m.index);
      if (end < 0) { buf = buf.slice(m.index); break; }
      yield [m[1], buf.slice(m.index, end)];
      buf = buf.slice(end + close.length);
    }
  }
}

/**
 * Parcely v S-JTSK (EPSG:5514): druh pozemku, způsob využití, prstence; u parcel rodinných domů `yard` = nezastavěná
 * plocha v m². Do `buildings` přidá obrysy všech staveb.
 */
export async function readParcels(file, buildings) {
  const parcels = [], ids = new Map(), houses = [];
  for await (const [tag, xml] of elements(file, ['Parcela', 'StavebniObjekt'])) {
    const num = (name) => +(xml.match(new RegExp(`<${name}>(\\d+)<`))?.[1] ?? 0);
    if (tag === 'Parcela') {
      const list = rings(xml, 'pai:OriginalniHranice');
      if (!list.length) continue;
      ids.set(xml.match(/<pai:Id>(\d+)</)?.[1], parcels.length);
      parcels.push({ d: num('pai:DruhPozemkuKod'), use: num('pai:ZpusobyVyuzitiPozemku') || num('pai:ZpusobVyuzitiKod'), rings: list });
      continue;
    }
    const family = FAMILY.has(num('soi:ZpusobVyuzitiKod'));
    if (!family && !buildings) continue;
    const outline = rings(xml, 'soi:OriginalniHranice');
    if (buildings && outline.length) buildings.push(outline);
    if (family) {
      const id = xml.match(/<soi:IdentifikacniParcela><pai:Id>(\d+)</)?.[1], built = outline.reduce((s, r) => s + ringArea(r), 0);
      houses.push([id, built || num('soi:ZastavenaPlocha')]);
    }
  }
  for (const [id, built] of houses) {
    const p = parcels[ids.get(id)];
    if (p?.d === 13 && built) p.yard = (p.yard ?? area(p.rings)) - built;
  }
  return parcels;
}
