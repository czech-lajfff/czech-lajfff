// Podklady estakády Nového spojení z OSM: obrys desky, mostní koleje, navazující kusy na náspech a odhad sloupů.
// npx vite-node tools/build-nove-spojeni.ts [--osm=data-raw/osm.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeBase, unpackWorldSync } from '../src/data/worldCodec.mjs';
import { seifertovaAlong, seifertovaOutline } from '../src/world/seifertovaViaduct';
import seifertova from '../src/data/seifertovaRails.json';
import { toLocal } from './lib/proj.mjs';

type P = [number, number];
const OUTLINE = 489098871, STEP = 12, NE_FILL = 46; // až k portálům tunelů (jižní dvojice x 1768)
const arg = process.argv.find((a) => a.startsWith('--osm='))?.slice(6) ?? 'data-raw/osm.json';
const osm = JSON.parse(readFileSync(arg, 'utf8')), els: any[] = osm.elements ?? osm;
const points = (e: any): P[] => e.geometry.map((g: any) => toLocal(g.lat, g.lon) as P);
const ways = els.filter((e) => e.type === 'way' && e.tags && e.geometry);
const poly = points(ways.find((e) => e.id === OUTLINE));

const segDist = (x: number, z: number, p: P[]) => {
  let best = Infinity, point: P = p[0];
  for (let i = 0; i + 1 < p.length; i++) {
    const dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1];
    const t = Math.max(0, Math.min(1, ((x - p[i][0]) * dx + (z - p[i][1]) * dz) / (dx * dx + dz * dz || 1)));
    const q: P = [p[i][0] + t * dx, p[i][1] + t * dz], d = Math.hypot(x - q[0], z - q[1]);
    if (d < best) { best = d; point = q; }
  }
  return { d: best, point };
};
const within = (x: number, z: number, q: P[]) => {
  let c = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    if ((q[i][1] > z) !== (q[j][1] > z) && x < (q[j][0] - q[i][0]) * (z - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) c = !c;
  }
  return c;
};

// Řezy deskou: severní hrana obrysu a k ní nejbližší bod jižní.
const north = poly.slice(1, 21), south = poly.slice(25, 49);
const axis: { t: number; c: P; n: P; s: P }[] = [];
{
  let t = 0, prev: P | null = null;
  for (let i = 0; i + 1 < north.length; i++) {
    const a = north[i], b = north[i + 1], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = 0; d < length; d++) {
      const n: P = [a[0] + (b[0] - a[0]) * d / length, a[1] + (b[1] - a[1]) * d / length], s = segDist(n[0], n[1], south).point;
      const c: P = [(n[0] + s[0]) / 2, (n[1] + s[1]) / 2];
      if (prev) t += Math.hypot(c[0] - prev[0], c[1] - prev[1]);
      prev = c;
      axis.push({ t, c, n, s });
    }
  }
}
const length = axis.at(-1)!.t;
const at = (t: number) => axis.find((a) => a.t >= t) ?? axis.at(-1)!;
const tangent = (t: number): P => {
  const a = at(t - 2).c, b = at(t + 2).c, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
};
const count = Math.ceil(length / STEP);
const deck = Array.from({ length: count + 1 }, (_, i) => at(length * i / count)).map(({ n, s }) => [...n, ...s]);

// Plný násep na obou koncích: od konce náspu Seifertovy a kus za severovýchodní čelo.
const bases = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))).bridgeRails;
const other = new Set<number>([...seifertova.bridges, ...seifertova.tracks.map((t) => t[0] as number)]);
const seifertovaEnd = (() => {
  const rails = [...bases.filter((r) => seifertova.bridges.includes(r.id)).map((r) => ({ id: r.id, p: r.p })),
    ...(seifertova.tracks as [number, number[]][]).map(([id, p]) => ({ id, p }))];
  return seifertovaOutline(rails).at(-1)!;
})();
const seifertovaPoint = (s: number, o: number): P => [1245 + s * 0.57 + o * 0.82, 160 - s * 0.82 + o * 0.57];
const [endS, lo, hi] = seifertovaEnd;
const first = deck[0], last = deck.at(-1)!, out = tangent(length);
// strany řezu v pořadí sever, jih
const swSides = [seifertovaPoint(endS, lo), seifertovaPoint(endS, hi)];
const sw = [[...swSides[0], ...swSides[1]], first];
const ne = [last, [last[0] + out[0] * NE_FILL, last[1] + out[1] * NE_FILL, last[2] + out[0] * NE_FILL, last[3] + out[1] * NE_FILL]];
// U desky pod náspem vede pěšina (OSM way 445727759): tuhle část od čela desky nechá most otevřenou.
const SW_OPEN = 0.5;
const mouth = first.map((v, i) => v + (sw[0][i] - v) * SW_OPEN);
const ring = (fill: number[][]): P[] => [[fill[0][0], fill[0][1]], [fill[1][0], fill[1][1]], [fill[1][2], fill[1][3]], [fill[0][2], fill[0][3]]];
const areas = [poly, ring(sw), ring(ne)];
const covered = (x: number, z: number) => areas.some((q) => within(x, z, q) || segDist(x, z, [...q, q[0]]).d < 3);

// Mostní koleje celé na desce nebo náspu.
const onDeck = new Set(ways.filter((e) => e.tags.railway === 'rail' && e.tags.bridge).map((e) => e.id));
const bridges = bases.filter((r) => r.t === 'rail' && r.bridge && !r.tunnel && onDeck.has(r.id) && !other.has(r.id)
  && Array.from({ length: r.p.length / 2 }, (_, i) => covered(r.p[2 * i], r.p[2 * i + 1])).every(Boolean)
  && Array.from({ length: r.p.length / 2 }, (_, i) => seifertovaAlong(r.p[2 * i], r.p[2 * i + 1])[0]).every((s) => s > endS))
  .map((r) => r.id).sort((a, b) => a - b);
// Pozemní koleje: jen úseky uvnitř dané plochy.
const clip = (list: any[], inside: (x: number, z: number) => boolean) => {
const tracks: [number, number[]][] = [];
for (const e of list) {
  if (e.tags.railway !== 'rail' || e.tags.bridge || e.tags.tunnel) continue;
  const p = points(e);
  let piece: number[] = [];
  const flush = () => { if (piece.length >= 4) tracks.push([e.id, piece.map((v) => +v.toFixed(1))]); piece = []; };
  for (let i = 0; i + 1 < p.length; i++) {
    const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]), n = Math.max(1, Math.ceil(l / 2));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const x = p[i][0] + (p[i + 1][0] - p[i][0]) * k / n, z = p[i][1] + (p[i + 1][1] - p[i][1]) * k / n;
      if (inside(x, z)) piece.push(x, z);
      else flush();
    }
  }
  flush();
}
return tracks;
};
// Nejdřív koleje na obou náspech, podle nich se plochy rozšíří.
const onFill = clip(ways, (x, z) => (within(x, z, ring(sw)) && seifertovaAlong(x, z)[0] > endS - 1) || within(x, z, ring(ne)));

// Sloupy: skutečné polohy neznáme, odhad mimo vozovky s chodníky, koleje, pěšiny a domy.
const HALF: Record<string, number> = { primary: 9, secondary: 9, tertiary: 7.5, residential: 4.5, living_street: 3.5, pedestrian: 3, service: 3, footway: 1.5, steps: 1.5, path: 1.2, cycleway: 1.5, rail: 2.2, museum: 2.2, tram: 2.5 };
const near = ways.filter((e) => points(e).some(([x, z]) => x > 1240 && x < 1780 && z > -180 && z < 130));
const obstacles = near.filter((e) => !e.tags.bridge && !e.tags.tunnel && HALF[e.tags.highway ?? e.tags.railway]).map((e) => ({ p: points(e), half: HALF[e.tags.highway ?? e.tags.railway] }));
const houses = near.filter((e) => e.tags.building).map(points);
const SIZE = [2, 2.5];
const column = (t: number, o: number): P | null => {
  const { c, n, s } = at(t), a = tangent(t), side: P = [-a[1], a[0]];
  if (Math.abs(o) + SIZE[1] / 2 > Math.hypot(n[0] - s[0], n[1] - s[1]) / 2) return null;
  for (let u = -1; u <= 1; u += 0.5) for (let v = -1.25; v <= 1.25; v += 0.625) {
    const x = c[0] + a[0] * u + side[0] * (o + v), z = c[1] + a[1] * u + side[1] * (o + v);
    if (obstacles.some((q) => segDist(x, z, q.p).d < q.half + 0.3) || houses.some((q) => within(x, z, q))) return null;
  }
  return [c[0] + side[0] * o, c[1] + side[1] * o];
};
const row = (t: number) => {
  const free: number[] = [];
  for (let o = -12; o <= 12; o += 0.5) if (column(t, o)) free.push(o);
  if (!free.length) return [];
  const pick = (target: number) => free.reduce((p, q) => (Math.abs(q - target) < Math.abs(p - target) ? q : p));
  const a = pick(-6), b = pick(6);
  return Math.abs(a - b) >= 5 ? [a, b] : [a];
};
const piers: number[][] = [];
for (let previous = 0; length - previous > 36;) {
  let best: number | null = null, score = Infinity;
  for (let t = previous + 18; t <= Math.min(previous + 40, length - 12); t++) {
    const columns = row(t).length, value = Math.abs(t - previous - 30) + (columns === 2 ? 0 : 20);
    if (columns && value < score) { score = value; best = t; }
  }
  if (best === null) throw new Error(`Bez místa pro sloup za ${previous} m`);
  const a = tangent(best), { n, s } = at(best), offsets = row(best);
  // [sloupy x, z …], osa tratě a okraje desky v řadě
  piers.push([+a[0].toFixed(4), +a[1].toFixed(4), ...[...n, ...s].map((v) => +v.toFixed(1)), ...offsets.flatMap((o) => column(best!, o)!.map((v) => +v.toFixed(1)))]);
  console.log('řada', best, 'sloupy', offsets.join(' / '));
  previous = best;
}

const round = (rows: number[][]) => rows.map((r) => r.map((v) => +v.toFixed(1)));
// Deska a násep musí unést každou svou kolej i s pražci a okrajem: kde obrys z OSM nestačí, řez se rozšíří.
const MARGIN = 2.5, REACH = 10;
// Celé cesty, ne jen kusy uvnitř náspu: kolej ho může opustit bokem a pokračovat po desce.
const grounded = new Set(onFill.map((t) => t[0]));
const trackLines = [...bases.filter((r) => bridges.includes(r.id)).map((r) => Array.from(r.p)), ...ways.filter((e) => grounded.has(e.id)).map((e) => points(e).flat())];
const widen = (row: number[]) => {
  const [ax, az, bx, bz] = row, len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
  let lo = 0, hi = len;
  for (const p of trackLines) {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], d = ux * dz - uz * dx;
      if (Math.abs(d) < 1e-6) continue;
      const u = ((p[i] - ax) * dz - (p[i + 1] - az) * dx) / d, k = ((p[i] - ax) * uz - (p[i + 1] - az) * ux) / d;
      if (k < 0 || k > 1 || u < -REACH || u > len + REACH) continue;
      lo = Math.min(lo, u - MARGIN); hi = Math.max(hi, u + MARGIN);
    }
  }
  return [ax + ux * lo, az + uz * lo, ax + ux * hi, az + uz * hi];
};

// Řezy po nejvýš 4 m: mezi řídkými by rovná hrana kolej odřízla, i když oba řezy stačí.
const dense = (rows: number[][]) => rows.slice(1).reduce((out, row, i) => {
  const prev = rows[i], n = Math.max(1, Math.ceil(Math.max(Math.hypot(row[0] - prev[0], row[1] - prev[1]), Math.hypot(row[2] - prev[2], row[3] - prev[3])) / 4));
  for (let k = 1; k <= n; k++) out.push(prev.map((v, j) => v + (row[j] - v) * k / n));
  return out;
}, [rows[0]]);

const shape = { deck: round(dense([mouth, ...deck]).map(widen)), sw: round(dense([sw[0], mouth]).map(widen)), ne: round(dense(ne).map(widen)) };
// Totéž koleje znovu proti rozšířeným plochám: i tam, kde z náspu přecházejí bokem na desku.
const wide = [shape.deck, shape.sw, shape.ne].flatMap((rows) => rows.slice(1).map((r, i) => ring([rows[i], r])));
const tracks = clip(ways.filter((e) => grounded.has(e.id)), (x, z) => seifertovaAlong(x, z)[0] > endS - 1 && wide.some((q) => within(x, z, q)));

writeFileSync('src/data/noveSpojeni.json', JSON.stringify({
  license: 'ODbL 1.0, © přispěvatelé OpenStreetMap',
  note: 'Estakáda přes Masarykovo nádraží (OSM way 489098871): řezy deskou [sever x, z, jih x, z], plné náspy na koncích, mostní koleje, kusy kolejí na náspech a odhad sloupů [směr x, z, sever x, z, jih x, z, sloup x, z …].',
  ...shape, bridges, tracks, piers,
}) + '\n');
console.log('délka', length.toFixed(0), 'řezů', deck.length, 'mostních cest', bridges.length, 'kusů na náspech', tracks.length, 'řad sloupů', piers.length, 'náspy od s', endS);
