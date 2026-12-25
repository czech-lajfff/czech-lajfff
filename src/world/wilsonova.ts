import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { BaseData } from '../data/types';
import type { Terrain } from './Terrain';
import { subSeg, type DeckSeg } from './bridgeEdges';
import { lerp } from '../core/util';

// Herní profil estakády, ne plášť IPR Mosty 3D 1000509 (obsahuje i uzávěry
// do 178,14 m Bpv, na jihu končí před koncem OSM). Datový podklad © IPR Praha,
// DTM hl. m. Prahy, veřejné stavové sady IS DMVS 30. 11. 2026, obecné podmínky
// CC BY 4.0. Upraveno: společná výška v řezech z (m hry), y (m Bpv).
// MČ 500054 a pokračování téže estakády na 500208 a 500089.
// Sever: DI 1000414274841 (řez −226 mezi −263,38 a −203,97), nikoli
// propad 1000414276047 na 193,02 v z −295. Uprostřed ZPS 1000430620770,
// průměr krajů, nikoli pokles DI nad Hybernskou. Jih: průměr os DI
// 100041427… 6979/5075, 5192/5956, 5874/6912 a 5145/5795.
// Zaokrouhlení a lineární interpolace, ne zaměřená niveleta.
const grade = [
  [-226, 199.77], [-204, 200.23], [-140, 201.74], [-80, 203.15], [-30, 204.32],
  [0, 204.98], [20, 205.39], [50, 205.99], [70, 206.38], [90, 206.81],
  [110, 207.17], [150, 207.75], [180, 208.3], [210, 208.75], [238, 209.27], [260, 209.29],
] as const;

// Osy © přispěvatelé OpenStreetMap, ODbL 1.0, world/base.bin. FNV-1a po
// souřadnicích v dm: nepřebírat jen část větvení při změně dat. 25921456
// je pokračování 172903309 za hranicí MČ, potřebné pro napojení před Křižíkovou.
const mainWest = [25921456, 172903309, 172903308];
const mainEast = [121243388, 8102866];
const west = [1509478252, 22756842, 121249693, 1059173638];
const east = [121243383, 1059315286, 25921458, 121243376];
// ID → otisk osy, šířka komunikace, vrstva OSM.
const expected = new Map<number, [number, number, number]>([
  [25921456, [1599462564, 12, 2]], [172903309, [364931686, 12, 2]], [172903308, [4173257812, 12, 2]],
  [121243388, [3285263059, 12, 2]], [8102866, [3013603536, 12, 2]],
  [1509478252, [1515357962, 7, 2]], [22756842, [2312293726, 7.4, 2]], [121249693, [1098549865, 10.6, 1]],
  [1059173638, [2899508907, 7, 1]], [25921457, [2780861178, 7.4, 1]],
  [121243383, [97889198, 7, 2]], [1059315286, [2298851234, 7, 1]],
  [25921458, [2164759144, 7.4, 1]], [121243376, [1069466974, 7.4, 1]],
]);

type Row = { z: number; left: number; right: number; leftY: number; rightY: number };

// Lichoběžníky mezi společnými řezy. Příčný sklon pouze na koncích
// podle DMR 5G © ČÚZK, CC BY 4.0. Stejná úhlopříčka pro kresbu a oporu.
function panel(a: Row, b: Row) {
  function floorAt(x: number, z: number) {
    if (z < a.z || z > b.z) return null;
    const t = (z - a.z) / (b.z - a.z);
    const l = lerp(a.left, b.left, t), r = lerp(a.right, b.right, t);
    if (x < l || x > r) return null;
    const diagonal = lerp(a.right, b.left, t);
    return x <= diagonal
      ? lerp(a.leftY, b.leftY, t) + (x - l) * (a.rightY - a.leftY) / (a.right - a.left)
      : lerp(a.rightY, b.rightY, t) - (r - x) * (b.rightY - b.leftY) / (b.right - b.left);
  }
  const edge = (right: boolean): DeckSeg => ({
    ax: right ? a.right : a.left, az: a.z, bx: right ? b.right : b.left, bz: b.z,
    ha: right ? a.rightY : a.leftY, hb: right ? b.rightY : b.leftY, hw: 0,
  });
  const bounds = {
    ax: (a.left + a.right) / 2, az: a.z, bx: (b.left + b.right) / 2, bz: b.z,
    ha: (a.leftY + a.rightY) / 2, hb: (b.leftY + b.rightY) / 2,
    hw: Math.max(a.right - a.left, b.right - b.left) / 2, floorAt,
  };
  // Herní tloušťka jako v Bridges, bez vkládání pilířů do spodních ulic.
  function geometry(asphalt: boolean) {
    const top = [a, b].flatMap(r => [r.left, r.leftY, r.z, r.right, r.rightY, r.z]);
    const g = new BufferGeometry();
    if (asphalt) {
      g.setAttribute('position', new Float32BufferAttribute(top, 3));
      g.setIndex([0, 2, 1, 1, 2, 3]);
    } else {
      const bottom = top.map((v, i) => i % 3 === 1 ? v - 1.4 : v);
      g.setAttribute('position', new Float32BufferAttribute([...top, ...bottom], 3));
      g.setIndex([4, 5, 6, 5, 7, 6, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]);
    }
    g.computeVertexNormals();
    return g;
  }
  return { bounds, edge, geometry };
}

// Tři původní budovy na Florenci (531416365/368/370) protínají mimo MČ
// obě osy. Ponechat tento úsek včetně Na Poříčí původní; přechod na starou
// desku až jižně od nich. Není to řešení průjezdu přes tyto budovy.
const join = -292;
export function prepareWilsonova(world: BaseData, terrain: Terrain, oldHeights: (p: Float32Array) => number[]) {
  const roads = new Map<number, Float32Array>();
  for (const w of world.bridges) {
    const match = expected.get(w.id);
    if (!match) continue;
    const [checksum, width, layer] = match;
    if (roads.has(w.id) || !w.bridge || w.tunnel || w.tram || w.w !== width || w.layer !== layer) return null;
    const main = mainWest.includes(w.id) || mainEast.includes(w.id);
    if (main ? w.t !== 'primary' || w.name !== 'Wilsonova' : w.t !== 'primary_link' || w.name) return null;
    const hash = w.p.reduce((h, v) => Math.imul(h ^ Math.round(10 * v), 16777619) >>> 0, 2166136261);
    if (hash !== checksum) return null;
    roads.set(w.id, w.p);
  }
  if (roads.size !== expected.size) return null;

  // Osy jsou monotónní v z.
  function axis(ids: number[]) {
    const points = ids.flatMap(id => {
      const p = roads.get(id)!;
      return Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
    }).sort((a, b) => a[1] - b[1]);
    return (z: number) => {
      let i = 1;
      while (i < points.length - 1 && points[i][1] < z) i++;
      const [x0, z0] = points[i - 1], [x1, z1] = points[i];
      return lerp(x0, x1, (z - z0) / (z1 - z0));
    };
  }
  const w = axis(mainWest), e = axis(mainEast);
  const out = axis(west), onto = axis(east);
  const datum = terrain.waterLevelAsl;
  if (Math.abs(datum - 185.1) > 0.01) return null;
  const row = (z: number, left: number, right: number, bpv?: number): Row => ({
    z, left, right,
    leftY: bpv === undefined ? terrain.heightAt(left, z) : bpv - datum,
    rightY: bpv === undefined ? terrain.heightAt(right, z) : bpv - datum,
  });
  // Západní výjezd se u z=54 dělí na 1059173638 a 25921457.
  // Obě osy jsou ještě na jedné ploše. Na z=-30 se naopak profil rozděluje.
  // Pásy podle šířek OSM (12 m na směr), užší u ramp kvůli překryvu,
  // širší v šikmém řezu obloukem. Nejde o půdorys převzatý z Mostů 3D.
  const split = -30;
  const trunk = (z: number, h?: number) => {
    const hw = z >= split && z <= 79 ? 5.3 : z >= 150 ? 6.8 : 6;
    let left = w(z) - hw, right = e(z) + hw;
    if (z > -140 && z < split) {
      left = Math.min(left, out(z) - 4.5);
      right = Math.max(right, onto(z) + 4.5);
    }
    return row(z, left, right, h);
  };
  // Ponechané pásy zkrátit jen v posledním úseku. Styk na vyšší
  // z obou desek stejně jako u původního překryvu v Bridges.deckAt.
  const north = new Map<number, { heights: number[]; parts: DeckSeg[] }>();
  let contact = -Infinity;
  for (const id of [25921456, 121243388]) {
    const p = roads.get(id)!, heights = oldHeights(p), parts: DeckSeg[] = [];
    for (let i = 0; i + 1 < heights.length; i++) {
      const s = { ax: p[2 * i], az: p[2 * i + 1], bx: p[2 * i + 2], bz: p[2 * i + 3], ha: heights[i], hb: heights[i + 1], hw: 8 };
      if (Math.max(s.az, s.bz) < join) parts.push(s);
      else if (Math.min(s.az, s.bz) < join) {
        const t = (join - s.az) / (s.bz - s.az);
        contact = Math.max(contact, lerp(s.ha, s.hb, t));
        parts.push(s.az < join ? subSeg(s, 0, t) : subSeg(s, t, 1));
      }
    }
    north.set(id, { heights, parts });
  }
  for (const { parts } of north.values()) for (const s of parts) {
    if (s.az === join) s.ha = contact;
    if (s.bz === join) s.hb = contact;
  }
  // Přechody na terén jsou herní. U Hybernské je DMR o 4–5 m níž,
  // spád rozložit po nájezdu. Na jihu vázat obě vozovky na osy, ne na svah za krajnicí.
  const south = trunk(282);
  south.leftY = terrain.heightAt(w(south.z), south.z);
  south.rightY = terrain.heightAt(e(south.z), south.z);
  const main = [trunk(join, contact + datum), ...grade.map(([z, h]) => trunk(z, h)), south];
  const fork = main.find(r => r.z === split)!;
  // DI 1000414275460 a 1000414342544, kontrola ZPS 1000429973109.
  const exit = [row(split, out(split) - 4.5, fork.left, fork.leftY + datum),
    row(0, out(0) - 4.5, w(0) - 5.7, 203.13), row(70, out(70) - 4, axis([25921457])(70) + 4)];
  const entry = [row(split, fork.right, onto(split) + 4.5, fork.rightY + datum),
    row(0, e(0) + 5.7, onto(0) + 4.5, 203.79), row(79, onto(79) - 4, onto(79) + 4)];

  const panels: ReturnType<typeof panel>[] = [], guards: DeckSeg[] = [];
  for (const path of [main, exit, entry]) for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const part = panel(a, path === main && b.z === split
      ? { ...b, left: exit[0].left, right: entry[0].right }
      : b);
    for (const side of [false, true]) {
      const edge = part.edge(side);
      if (!(Math.abs(edge.hb - edge.ha) <= 0.12 * (b.z - a.z))) return null;
      if (terrain.isWater(edge.ax, edge.az) || terrain.isWater(edge.bx, edge.bz)) return null;
      guards.push(edge);
    }
    panels.push(part);
  }
  function deckAt(x: number, z: number) {
    for (const p of panels) {
      const h = p.bounds.floorAt(x, z);
      if (h !== null) return h;
    }
    return null;
  }
  // Zachovat spodní patro v kříženích i při změně terénu.
  for (const [x, z] of [[1177, -230], [1153, 22], [1182, 22], [1145, 108]]) {
    const y = deckAt(x, z);
    if (y === null || !(y - terrain.heightAt(x, z) > 5.4)) return null;
  }
  const walls = guards.map(({ ax, az, bx, bz, ha, hb }) => ({
    ax, az, bx, bz, base: ha, endBase: hb, top: Math.max(ha, hb) + 1,
  }));
  const named = new Map<number, number[]>();
  for (const id of [...mainWest, ...mainEast]) {
    const p = roads.get(id)!, heights: number[] = [];
    for (let i = 0; i < p.length; i += 2) {
      const z = p[i + 1];
      const y = z < join ? north.get(id)?.heights[i / 2] : deckAt(p[i], z);
      if (y == null || !Number.isFinite(y)) return null;
      heights.push(y);
    }
    named.set(id, heights);
  }
  return { roads, north, panels, guards, walls, named };
}
