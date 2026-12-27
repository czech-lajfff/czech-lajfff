import { prubeznaRoads } from '../world/prubezna';
import { EDGE, type RoadGraphData } from '../data/roadCodec.mjs';
import { underpasses } from '../world/shortUnderpasses';

function append<T extends Uint8Array | Uint32Array | Int32Array | Float32Array | Float64Array>(a: T, value: number): T {
  const out = new (a.constructor as new (length: number) => T)(a.length + 1);
  out.set(a);
  out[a.length] = value;
  return out;
}

// Přidáváme až za poslední hranu. Čísla hran uložených tras a profilů
// ostatních tunelů musí zůstat stejná, včetně prvního podjezdu u Letné.
export function fitUnderpassLinks(data: RoadGraphData) {
  for (const pass of underpasses) appendLink(data, pass);
  for (const pass of prubeznaRoads) appendLink(data, pass);
}

function appendLink({ ways, edges, nodes }: RoadGraphData, pass: typeof underpasses[number] | typeof prubeznaRoads[number]) {
  const incoming = ways.id.indexOf(pass.a[0]), outgoing = ways.id.indexOf(pass.b[0]);
  if (incoming < 0 || outgoing < 0 || ways.id.includes(pass.id)) return;
  let a = -1, b = -1;
  for (let e = 0; e < edges.way.length; e++) {
    const w = edges.way[e];
    if (w === incoming) {
      const n = edges.b[e];
      if (Math.hypot(nodes.x[n] - pass.a[1], nodes.z[n] - pass.a[2]) < 0.1) a = n;
    } else if (w === outgoing) {
      const n = edges.a[e];
      if (Math.hypot(nodes.x[n] - pass.b[1], nodes.z[n] - pass.b[2]) < 0.1) b = n;
    }
  }
  if (a < 0 || b < 0) return;
  const way = ways.id.length;
  ways.id = append(ways.id, pass.id);
  for (const key of ['cls', 'lanes', 'speed', 'limit', 'flags', 'surf'] as const) {
    ways[key] = append(ways[key], ways[key][incoming]);
  }
  ways.name = append(ways.name, ways.name[incoming]);
  ways.w = append(ways.w, ways.w[incoming]);
  edges.a = append(edges.a, a);
  edges.b = append(edges.b, b);
  edges.way = append(edges.way, way);
  edges.flags = append(edges.flags, EDGE.CAR_F | EDGE.BIKE_F | EDGE.FOOT);
  edges.len = append(edges.len, Math.hypot(nodes.x[b] - nodes.x[a], nodes.z[b] - nodes.z[a]));
  edges.shapeStart = append(edges.shapeStart, edges.shapeStart[edges.shapeStart.length - 1]);
}
