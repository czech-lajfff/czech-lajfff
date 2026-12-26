import type { RoadRec, TileData } from '../data/types';

/** Jen pro běžný pás ve workeru. Západní konce obou pěšin, schody
 * a spojku nese deska v Bridges. Pro pohyb zůstanou v původní délce. */
export function fitCharlesTerracePaths(tile: Pick<TileData, 'tx' | 'tz' | 'roads'>) {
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

/** Pouze pro chodce. Nad vyříznutým svahem potřebují výšku desky
 * i na pěšinách, které v OSM nemají značku bridge. */
export function charlesPedestrianPaths(key: string, roads: RoadRec[]): RoadRec[] {
  if (key !== '-2,0') return roads;
  return roads.map(r => r.id === 26937453 || r.id === 30824631 || r.id === 253791777 || r.id === 253791778
    ? { ...r, bridge: 1 as const } : r);
}
