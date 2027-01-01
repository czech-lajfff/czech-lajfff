import { EDGE, type RoadGraphData } from '../data/roadCodec.mjs';
import type { StairRun } from './charlesLayout';
import type { RoadRec, TileData } from '../data/types';

/** Jen pro běžný pás ve workeru. Schody ze Saské a západní konce pěšin u vyhlídky
 * nese deska v Bridges. Pro pohyb zůstanou v původní délce. */
export function fitCharlesTerracePaths(tile: Pick<TileData, 'tx' | 'tz' | 'roads'>) {
  if (tile.tx === -3 && tile.tz === 0) {
    tile.roads = tile.roads.filter(r => r.id !== 237667635);
  }
  if (tile.tx !== -2 || tile.tz !== 0) return;
  const edge = -549.6;
  tile.roads = tile.roads.filter(r => r.id !== 253791777 && r.id !== 253791778);
  for (const r of tile.roads) {
    if (r.id !== 26937453 && r.id !== 30824631) continue;
    const p = r.p;
    for (let i = 2; i < p.length; i += 2) {
      if (p[i] >= edge || p[i - 2] <= edge) continue;
      const t = (edge - p[i - 2]) / (p[i] - p[i - 2]);
      r.p = p.slice(0, i + 2);
      r.p[i] = edge;
      r.p[i + 1] = p[i - 1] + t * (p[i + 1] - p[i - 1]);
      break;
    }
  }
}

// Pořadí ramen a podest ve stairRuns. OSM vede horní spojku opačným směrem.
const kampaWays = [93486560, 494691191, 494691190, 93484478, 494691189, 494691188, 93484357];

/** Pouze pro chodce. Nad vyříznutým svahem potřebují výšku desky
 * i na pěšinách, které v OSM nemají značku bridge. */
export function charlesPedestrianPaths(key: string, roads: RoadRec[], stairs?: readonly StairRun[]): RoadRec[] {
  if (key !== '-2,0') return roads;
  return roads.map(r => {
    // Model schodů je odsunutý od parapetu. Původní trasa by vedla pod vyšším ramenem.
    const run = stairs?.[kampaWays.indexOf(r.id)];
    if (run) {
      const p = r.id === 93484357 ? [run.bx, run.bz, run.ax, run.az] : [run.ax, run.az, run.bx, run.bz];
      return { ...r, p: new Float32Array(p), bridge: 1 as const };
    }
    if (r.id === 93486516 && stairs?.length) {
      const p = r.p.slice();
      p[0] = stairs[0].ax;
      p[1] = stairs[0].az;
      return { ...r, p };
    }
    return r.id === 26937453 || r.id === 30824631 || r.id === 253791777 || r.id === 253791778
      ? { ...r, bridge: 1 as const } : r;
  });
}

/** Branka v severní zdi je zavřená. Zbytek pěšiny 26937453 vede po vyhlídce. */
export function closeCharlesGate({ ways, edges, nodes }: RoadGraphData) {
  const way = ways.id.indexOf(26937453);
  if (way < 0) return;
  for (let e = 0; e < edges.way.length; e++) {
    if (edges.way[e] !== way) continue;
    const a = nodes.z[edges.a[e]], b = nodes.z[edges.b[e]];
    if (Math.min(a, b) < 146.38 && Math.max(a, b) > 146.38) edges.flags[e] &= ~EDGE.FOOT;
  }
}
