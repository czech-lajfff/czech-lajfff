import { vysehradBankAreas, bankHeight, bankNormal, type BankPart } from './vysehradBank';
import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from 'three';
import type { TerrainData } from '../data/types';
import { terrainSurface } from '../roads/roadGeometry';
import { refineStefanikApproach, stefanikFan, stefanikGround } from './stefanikApproach';
import { sampleHeight } from './heightfield';
import { stefanikAxis, stefanikPlan as plan, stefanikProfile } from './stefanikProfile';

const { station, lateral } = stefanikAxis;
type Point = { x: number; z: number };
type Cut = (p: Point) => number;
const south: Cut = p => station(p.x, p.z) - plan.south;
const north: Cut = p => plan.north - station(p.x, p.z) + plan.skew * lateral(p.x, p.z);
const west: Cut = p => plan.side + lateral(p.x, p.z);
const east: Cut = p => plan.side - lateral(p.x, p.z);
const step = 10;
// Obdélníky obsahují i podjezdy. Šikmé řezy probíhají celou oblastí,
// ale mimo styk přebírají původní rovinu trojúhelníku, ne bilineární výšku.
const fade = plan.north - plan.northFull;
const bridgeAreas = [
  { x0: 400, x1: 450, z0: -650, z1: -580, cuts: [
    south, (p: Point) => lateral(p.x, p.z) - plan.halfWidth, (p: Point) => lateral(p.x, p.z) + plan.halfWidth,
  ] },
  { x0: 290, x1: 480, z0: -930, z1: -850, cuts: [
    // Vedle zlomů profilu ještě kontrolní řez 1,25 m od čela:
    // v prvních čtyřech metrech se mění i znaménko odchylky DMR.
    west, east, north, (p: Point) => north(p) - 1.25, (p: Point) => north(p) - fade,
    // Jedním řezem přes krajní body obou ramen místo dvou přímek přes celé nábřeží.
    (p: Point) => station(p.x, p.z) - plan.wide - (plan.bank + plan.skew * plan.side - plan.wide) * west(p) / (2 * plan.side),
  ] },
];
const mix = (a: Point, b: Point, t: number) => ({ x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) });

// Stejný řez i u souseda přes úhlopříčku a přes hranici buňky DMR.
function split(poly: Point[], cut: Cut) {
  const left: Point[] = [], right: Point[] = [];
  let a = poly.at(-1)!;
  for (const b of poly) {
    const da = cut(a), db = cut(b);
    if (da * db < 0) {
      const v = mix(a, b, da / (da - db));
      left.push(v);
      right.push(v);
    }
    if (db <= 0) left.push(b);
    if (db >= 0) right.push(b);
    a = b;
  }
  return [left, right].filter(p => p.length >= 3);
}

/** Části jediné sítě terénu u mostu a volitelně také u Vyšehradu. */
function joinAreas(bank?: BankPart) {
  if (!bank) return bridgeAreas;
  const [northBank,southBank] = vysehradBankAreas;
  return [...bridgeAreas,...(bank==='both' ? vysehradBankAreas : [bank==='north' ? northBank : southBank])];
}

/** Výšky terénu u mostu navazují na ulici i tam, kde leží nad zemí. */
export function stefanikTerrainJoin(d: TerrainData, street = d, bank?: BankPart) {
  const areas = joinAreas(bank);
  if (d.cell !== step || d.x0 % step || d.z0 % step) throw Error('Jiná mřížka DMR.');
  const heightAt = (x: number, z: number) => sampleHeight(street, x, z);
  const { deckAt } = stefanikProfile({ waterLevelAsl: d.waterLevelAsl, heightAt });
  const ids = new Map<string, number>();
  const pos: number[] = [], index: number[] = [];
  function seam(p: Point) {
    const u = lateral(p.x, p.z), s = station(p.x, p.z);
    const on = (v: number) => Math.abs(v) < 1e-6;
    if (on(south(p)) && Math.abs(u) <= plan.halfWidth + 1e-6) return south;
    if (on(north(p)) && Math.abs(u) <= plan.side + 1e-6) return north;
    if (s >= plan.wide - 1e-6 && north(p) >= -1e-6) {
      if (on(west(p))) return west;
      if (on(east(p)) && s - plan.skew * u >= plan.bank - 1e-6) return east;
    }
  }
  function vertex(p: Point) {
    const x = Math.fround(p.x), z = Math.fround(p.z);
    const key = x + ':' + z;
    let id = ids.get(key);
    if (id !== undefined) return id;
    const h = deckAt(p.x, p.z);
    const cut = seam(p), ground = terrainSurface(cut ? street : d, p.x, p.z);
    let y = bankHeight(x, z, ground);
    if (cut) {
      const field = heightAt(p.x, p.z);
      // ground − field má v buňce znaménko smíšené diference DMR.
      // Na čelech x a z postupují proti sobě, na bočních řezech shodně.
      // Je-li tětiva líce pod křivkou, ponechat rezervu na její chybu
      // (15 mm v #639), jinak naopak malou, aby nevznikl schod.
      const bend = (ground - field) * (cut === north || cut === south ? -1 : 1);
      const bias = Math.abs(bend) < 1e-6 ? 0.01 : bend < 0 ? 0.016 : 0.004;
      y = field - bias;
    } else if (h !== null) {
      // Pouze pod deskou: mez pro vnitřní vrcholy, nikoli výška
      // přechodu. V prudkém severním náběhu nestačí 4 cm (viz měření).
      const clearance = north(p) <= fade + 1e-6 ? 0.2 : station(p.x, p.z) >= plan.wide ? 0.04 : 0.018;
      y = Math.min(ground, h - clearance);
    }
    if (!Number.isFinite(y)) throw Error('Neplatná výška předmostí.');
    id = pos.length / 3;
    pos.push(x, y, z);
    ids.set(key, id);
    return id;
  }
  function fill(poly: Point[]) {
    const ring: number[] = [];
    let a = poly.at(-1)!;
    for (const b of poly) {
      const mid = mix(a, b, 0.5);
      if (seam(mid)) {
        // Na přímce v jediné buňce je výška kvadratická. Extrém chyby
        // lineární interpolace je uprostřed, při dělení na n klesá s n².
        const error = Math.abs(heightAt(a.x, a.z) + heightAt(b.x, b.z) - 2 * heightAt(mid.x, mid.z)) / 2;
        const n = Math.ceil(Math.sqrt(error / 0.002));
        for (let i = 1; i < n; i++) ring.push(vertex(mix(a, b, i / n)));
      }
      ring.push(vertex(b));
      a = b;
    }
    if (ring.length === poly.length) {
      for (let i = 2; i < ring.length; i++) index.push(ring[0], ring[i - 1], ring[i]);
    } else {
      const center = poly.reduce((m, p, i) => mix(m, p, 1 / (i + 1)));
      const c = vertex(center);
      ring.forEach((v, i) => index.push(c, v, ring[(i + 1) % ring.length]));
    }
  }
  for (const { x0, x1, z0, z1, cuts } of areas) {
    for (let z = z0; z < z1; z += step) for (let x = x0; x < x1; x += step) {
      const a = { x, z }, b = { x: x + step, z }, c = { x: x + step, z: z + step }, e = { x, z: z + step };
      let fields = [[a, e, c], [a, c, b]];
      for (const cut of cuts) fields = fields.flatMap(poly => split(poly, cut));
      for (const poly of fields) fill(poly);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // Uvnitř vyšehradských ploch lze stejným testem rovinnosti odstranit i
  // nadbytečné uzly rovného dna. Na hranici musí síť zachovat všechny uzly.
  const result = stefanikGround(geo, bank ? (x,z) => vysehradBankAreas.some(
    a => x>a.x0 && x<a.x1 && z>a.z0 && z<a.z1) : undefined);
  result.userData.bank = bank;
  if (bank) {
    const {position, normal} = result.attributes;
    for (let i=0;i<position.count;i++) {
      const n = bankNormal(position.getX(i),position.getZ(i));
      if (n) normal.setXYZ(i,...n);
    }
  }
  return result;
}

/**
 * Sestavení jediné clipmapy pro zadaný SNAP a uScale (nikoli za snímek).
 * Vstupem je vždy původní buildClipmapGeometry(10, 8). Záporný aMorph.z
 * znamená hotovou pozici a normálu, viz smlouva s shaderem v dokumentaci.
 */
export function stefanikClipmap(base: BufferGeometry, join: BufferGeometry, cx: number, cz: number, scale: number) {
  const areas = joinAreas(join.userData.bank);
  const pos = base.getAttribute('position'), patch = join.getAttribute('position');
  const src = base.index!.array;
  const ends = base.userData.levelEnd as number[];
  if (!Number.isInteger(cx / 160) || !Number.isInteger(cz / 160) || (scale !== 1 && scale !== 2)
      || ends?.length !== 8 || pos.getX(src[2]) - pos.getX(src[0]) !== step) throw Error('Jiná clipmapa.');
  // Za dohledem mostů i při letu, s rezervou na SNAP a poloměr dávky.
  if (Math.max(Math.abs(cx - 400), Math.abs(cz + 750)) > 7000) return base;
  const index: number[] = [], levelEnd: number[] = [];
  const x = (i: number) => i < pos.count ? cx + scale * pos.getX(i) : points[i - pos.count].x;
  const z = (i: number) => i < pos.count ? cz + scale * pos.getZ(i) : points[i - pos.count].z;
  const points: Point[] = [];
  const ids = new Map<string, number>();
  const rows = new Map<number, number[]>(), cols = new Map<number, number[]>();
  function add(x: number, z: number) {
    const key = x + ':' + z;
    let id = ids.get(key);
    if (id !== undefined) return id;
    id = pos.count + points.length;
    points.push({ x, z });
    ids.set(key, id);
    if (!rows.has(z)) rows.set(z, []);
    if (!cols.has(x)) cols.set(x, []);
    rows.get(z)!.push(id);
    cols.get(x)!.push(id);
    return id;
  }
  for (let i = 0; i < patch.count; i++) add(patch.getX(i), patch.getZ(i));
  for (const i of join.index!.array) index.push(pos.count + i);

  // Rozpůlit jen hrubá pole přes obvod obdélníků. Nad řekou nepřeklenout
  // oba vysoké břehy jedinou stěnou ani z nejvzdálenějšího prstence.
  const cells: number[][] = [];
  function refine(a: number, b: number, size: number) {
    const r = a + size, t = b + size;
    const inside = areas.some(p => a >= p.x0 && r <= p.x1 && b >= p.z0 && t <= p.z1);
    if (inside) return;
    if (overlaps(a, b, size)) {
      const h = size / 2;
      for (const i of [a, a + h]) for (const j of [b, b + h]) refine(i, j, h);
    } else {
      cells.push([add(a, b), add(a, t), add(r, t), add(r, b)]);
    }
  }
  function overlaps(a: number, b: number, size: number) {
    return refineStefanikApproach(a, b, size) || areas.some(p => a < p.x1 && a + size > p.x0 && b < p.z1 && b + size > p.z0)
      || (size > 40 && a < 450 && a + size > 370 && b < -650 && b + size > -850);
  }
  // Pořadí dvojic (a,d,c a a,c,b) i konce prstenců dává buildClipmapGeometry.
  const replaced = new Set<number>();
  for (let i = 0; i < src.length; i += 6) {
    const a = x(src[i]), b = z(src[i]), size = x(src[i + 2]) - a;
    if (overlaps(a, b, size)) {
      refine(a, b, size);
      replaced.add(i);
    }
  }

  // I soused musí převzít všechny nové body své hrany. V opačném případě
  // zůstane na přechodu na hrubší prstenec spára nebo dvojí výška.
  function square(corners: number[]) {
    const ring: number[] = [];
    let split = -1;
    let edgeStart = 0;
    for (let i = 0; i < 4; i++) {
      const u = corners[i], v = corners[(i + 1) % 4];
      ring.push(ids.get(x(u) + ':' + z(u)) ?? u);
      const vertical = x(u) === x(v);
      const line = vertical ? cols.get(x(u)) : rows.get(z(u));
      if (!line) continue;
      const at = vertical ? z : x;
      const dir = Math.sign(at(v) - at(u));
      const extra = line.filter(j => (at(j) - at(u)) * dir > 0 && (at(v) - at(j)) * dir > 0);
      if (extra.length) {
        edgeStart = ring.length - 1;
        split = i;
        ring.push(...extra.sort((a, b) => dir * (at(a) - at(b))));
      }
    }
    const size = x(corners[2]) - x(corners[0]);
    if (split < 0) index.push(ring[0], ring[1], ring[2], ring[0], ring[2], ring[3]);
    else if (size === step) {
      // U nejjemnějšího pole přibývají body jen na jedné straně;
      // neměnit úhlopříčku pod sousedními pásy silnic.
      const poly = ring.slice(edgeStart).concat(ring.slice(0, edgeStart));
      const last = poly.length - 3;
      const apex = split % 2 ? poly[last + 2] : poly[last + 1];
      for (let i = 0; i < last; i++) index.push(apex, poly[i], poly[i + 1]);
      index.push(split % 2 ? poly[last] : poly[0], poly[last + 1], poly[last + 2]);
    } else {
      stefanikFan(ring, x, z, index);
    }
  }
  const minX = Math.min(...cols.keys()), maxX = Math.max(...cols.keys());
  const minZ = Math.min(...rows.keys()), maxZ = Math.max(...rows.keys());
  for (const cell of cells) square(cell);
  // Upravená část se vejde do všech aktivních rozsahů (5–8 úrovní).
  // Zachovat bloky indexů vzdálených polí, negenerovat je po trojicích.
  const keep = new Uint16Array(src.length);
  let count = 0, start = 0;
  for (let i = 0; i < src.length; i += 6) {
    const a = src[i], c = src[i + 2];
    if (x(a) <= maxX && x(c) >= minX && z(a) <= maxZ && z(c) >= minZ) {
      keep.set(src.subarray(start, i), count);
      count += i - start;
      start = i + 6;
      if (!replaced.has(i)) square([a, src[i + 1], c, src[i + 5]]);
    }
    if (i + 6 === ends[levelEnd.length]) levelEnd.push(count + i + 6 - start);
  }
  keep.set(src.subarray(start), count);
  if (points.length + pos.count > 65535) throw Error('Příliš velká clipmapa.');
  const indices = new Uint16Array(index.length + levelEnd[7]);
  indices.set(index);
  indices.set(keep.subarray(0, levelEnd[7]), index.length);

  const geo = new BufferGeometry();
  for (const name of ['position', 'normal', 'aMorph']) {
    const attr = new Float32BufferAttribute((pos.count + points.length) * 3, 3);
    attr.array.set(base.getAttribute(name).array);
    if (name === 'normal') attr.array.set(join.getAttribute(name).array, pos.count * 3);
    else points.forEach((p, i) => {
      const j = pos.count + i;
      const fixed = i < patch.count;
      if (name === 'position') attr.setXYZ(j, (p.x - cx) / scale, fixed ? patch.getY(i) : 0, (p.z - cz) / scale);
      if (name === 'aMorph') attr.setXYZ(j, 0, 0, fixed ? -1 : step / scale);
    });
    geo.setAttribute(name, attr);
  }
  geo.setIndex(new BufferAttribute(indices, 1));
  geo.boundingSphere = base.boundingSphere;
  geo.userData.levelEnd = levelEnd.map(n => index.length + n);
  return geo;
}
