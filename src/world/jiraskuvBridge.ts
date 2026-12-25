import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { BaseData } from '../data/types';
import type { Terrain } from './Terrain';
import { subSeg, type DeckSeg } from './bridgeEdges';
import { elevation, station, west, westDistance, xAt } from './jiraskuvProfile';

// © přispěvatelé OpenStreetMap, ODbL 1.0, public/data/world/base.bin.
// Hranice MČ: datový podklad © IPR Praha, CC BY 4.0 (docs/IPR-3D-PRAHA1.md).
// Průnik roadFootprint s MČ 500054 jako tools/ipr-3d/praha1.mjs, i bez názvu.
// K 19 průnikům jen protější hrana téže desky, přechody a výjezd jižní rampy.
const ids = new Set([
  133330970, 133330974, 133330978, 171671978, 172911472, 476039093, 476039105, 476039106,
  493045104, 493045106, 555781237, 923428382, 923428383, 997236199, 997236200,
  1112129282, 1112129283, 1379152221, 1414327920,
  133330972, 923428391, 923428394, 1059824988, 1133112135, 1159493902, 1414327921,
]);

// Příčné řezy šikmo podle nábřeží. u, pak z od severu: hrana desky,
// kraje severní rampy, společné vozovky, jižní rampy a druhá hrana.
// Zúžené pásy se sbíhají do téhož vrcholu. Pěší přechody nenesou další
// desku ani zábradlí. Neprodlužovat přes křižovatku až ke kolejím.
const sections = [
  // První řez převezme šířku obou původních pásů (vozovka 10 m, chodník 2 m), aby kraj vozovky neudělal zub.
  [west, 1315.7, 1317.7, 1317.7, 1317.7, 1334.7, 1334.7, 1334.7, 1336.7],
  [-675, 1311.9, 1315.5, 1315.5, 1315.5, 1330.4, 1330.4, 1330.4, 1333.7],
  [-641, 1306.6, 1310.2, 1310.2, 1310.2, 1325.1, 1325.1, 1325.1, 1328.4],
  [-592, 1298, 1302.5, 1302.5, 1302.5, 1317.5, 1317.5, 1317.5, 1321.2],
  [-576, 1293.5, 1298.2, 1298.2, 1298.2, 1314.5, 1314.5, 1316.5, 1321.5],
  [-560, 1291, 1295, 1295, 1295, 1312, 1312, 1315.4, 1319.7],
  [-552, 1286.6, 1291.8, 1296, 1296, 1314, 1314, 1317.8, 1323.3],
  [-547, 1283, 1289, 1294.5, 1296, 1315.6, 1315.6, 1320, 1326.8],
  [-543, 1279, 1286.3, 1292.8, 1296, 1316.1, 1316.1, 1323.8, 1331.5],
  [-539, 1270, 1284, 1291, 1296, 1316.8, 1319, 1328, 1345],
  [-535, 1270, 1279, 1287.8, 1296.4, 1317.3, 1324, 1336, 1345],
  [-532, 1270, 1272, 1284, 1297, 1318, 1329, 1345, 1345],
  [-529, 1270, 1270, 1281, 1297.5, 1318.5, 1334, 1345, 1345],
];

type Vertex = [number, number, number];

function mesh(vertices: number[]) {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

// Kolize interpoluje přesně stejné trojúhelníky jako obraz.
function triangle([x, y, z]: Vertex, [bx, by, bz]: Vertex, [cx, cy, cz]: Vertex) {
  const dx = bx - x, dz = bz - z, ex = cx - x, ez = cz - z;
  const det = dx * ez - dz * ex;
  return (px: number, pz: number) => {
    const b = ((px - x) * ez - (pz - z) * ex) / det;
    const c = ((pz - z) * dx - (px - x) * dz) / det;
    return b >= -1e-8 && c >= -1e-8 && b + c <= 1 + 1e-8 ? y + b * (by - y) + c * (cy - y) : null;
  };
}

// Čtyři dlouhé větve protíná západní řez. Odřízne se jen jejich východní
// část; polohy podpěr na celých původních úsečkách zůstanou beze změny.
function originalPart(seg: DeckSeg) {
  const a = westDistance(seg.ax, seg.az), b = westDistance(seg.bx, seg.bz);
  if (Math.max(a, b) <= 0) return seg;
  if (Math.min(a, b) >= 0) return null;
  const t = a / (a - b);
  return a < b ? subSeg(seg, 0, t) : subSeg(seg, t, 1);
}

export function prepareJiraskuv(world: BaseData, terrain: Terrain) {
  const ways = world.bridges.filter(w => ids.has(w.id));
  if (ways.length !== ids.size || terrain.waterLevelAsl !== 185.1) return null;
  // FNV-1a v pořadí base.bin, v mm. Po změně kterékoliv osy či šířky
  // nevyřadit ani jednu původní cestu.
  const signature = ways.flatMap(w => [w.id, ...Array.from(w.t, c => c.charCodeAt(0)),
    w.bridge ?? 0, w.tunnel ?? 0, w.w, w.layer ?? 0, ...w.p])
    .reduce((h, n) => Math.imul(h ^ Math.round(n * 1000), 16777619) >>> 0, 2166136261);
  if (signature !== 4270038141) return null;

  // Kontrola západní vodní hladiny a napojení na konkrétní DMR hry.
  const matches = (actual: number, ref: number, tolerance: number) => Math.abs(actual - ref) < tolerance;
  if (!matches(terrain.waterLevelAt(-703, 1326), 2.45, 0.01)) return null;
  for (const [x, z, y] of [[-549, 1301, 6.11], [-530, 1302.3, 7.77], [-532.2, 1313.4, 7.69],
    [-525, 1276.7, 7.22], [-537.6, 1345.6, 7.09], [-533.1, 1270.1, 6.23], [-544.7, 1334.4, 6.35]]) {
    if (terrain.isWater(x, z) || !matches(terrain.heightAt(x, z), y, 0.1)) return null;
  }
  const rows = sections.map(([u, ...zs]) => zs.map((z, j): Vertex => {
    const x = xAt(u, z), ground = terrain.heightAt(x, z) + terrain.waterLevelAsl;
    // Původní asfalt leží 4 cm nad deskou, jeho konec by jinak přes most udělal schod a tmavou čáru.
    const joint = u === west && j > 0 && j < zs.length - 1 ? 0.04 : 0;
    return [x, elevation(u, z, ground) - terrain.waterLevelAsl + joint, z];
  }));
  if (rows.some(row => row.some(([, y]) => !Number.isFinite(y)))) return null;
  const deck: number[] = [], asphalt: number[] = [], guards: DeckSeg[] = [];
  const bottom = ([x, y, z]: Vertex): Vertex => [x, y - 1.4, z];
  const spans: (DeckSeg & { floorAt: (x: number, z: number) => number | null })[] = [];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    const floors: ReturnType<typeof triangle>[] = [];
    for (let j = 1; j < a.length; j++) {
      const top = j % 2 ? deck : asphalt;
      const face = (p: Vertex, q: Vertex, r: Vertex) => {
        top.push(...p, ...q, ...r);
        deck.push(...bottom(r), ...bottom(q), ...bottom(p));
        floors.push(triangle(p, q, r));
      };
      // Na rozšíření vést úhlopříčky po kratší spojnici, ne napříč celým nájezdem.
      const left = a[j - 1], right = b[j - 1];
      if (Math.abs(left[2] - b[j][2]) < Math.abs(a[j][2] - right[2])) {
        if (left[2] !== a[j][2]) face(left, a[j], b[j]);
        if (right[2] !== b[j][2]) face(left, b[j], right);
      } else {
        if (left[2] !== a[j][2]) face(left, a[j], right);
        if (right[2] !== b[j][2]) face(right, a[j], b[j]);
      }
    }
    for (const [p, q] of [[a[0], b[0]], [b[7], a[7]]]) {
      deck.push(...p, ...q, ...bottom(p), ...bottom(p), ...q, ...bottom(q));
      if (sections[i][0] <= -539) {
        const guard = { ax: p[0], az: p[2], bx: q[0], bz: q[2], ha: p[1], hb: q[1], hw: 0.1 };
        // Volný nástup ke schodišti 335571834.
        guards.push(guard.bz === 1270 ? subSeg(guard, 0, 0.75) : guard);
      }
    }
    const floorAt = (x: number, z: number) => {
      const u = station(x, z);
      if ((i > 1 && u < sections[i - 1][0] - 1e-6) || u > sections[i][0] + 1e-6) return null;
      for (const f of floors) {
        const h = f(x, z);
        if (h !== null) return h;
      }
      return null;
    };
    // Úhlopříčka obálky pro mřížku Bridges; vlastní stopu i výšku vrací floorAt.
    const corners = [a[0], a[7], b[0], b[7]];
    const xs = corners.map(p => p[0]), zs = corners.map(p => p[2]);
    spans.push({ ax: Math.min(...xs), bx: Math.max(...xs), az: Math.min(...zs), bz: Math.max(...zs),
      hw: 0, ha: 0, hb: 0, floorAt });
  }
  function deckAt(x: number, z: number) {
    for (const span of spans) {
      const h = span.floorAt(x, z);
      if (h !== null) return h;
    }
    return null;
  }
  return { ids, deck: mesh(deck), asphalt: mesh(asphalt), guards, spans, originalPart, deckAt };
}
