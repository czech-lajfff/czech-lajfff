import type { RoadGraph, Route } from '../roads/RoadGraph';

type Spot = { x: number; z: number };

/** Cesta služebního vozu na stanici. Uzavřeným ulicím se vyhne, a když to nejde, projede i jimi. */
export function escortRoute(graph: RoadGraph, start: Spot, drive: Spot, closed: (edge: number) => boolean): Route | null {
  const to = graph.nearest(drive.x, drive.z, 'car', 45);
  if (!to) return null;
  // Zadržení přímo na trati: vůz čeká v nejbližší průjezdné ulici.
  const open = graph.nearest(start.x, start.z, 'car', 260, edge => !closed(edge));
  const around = open && graph.route(open, to, 'car', undefined, edge => !closed(edge) || edge === to.edge);
  if (around) return around;
  const from = graph.nearest(start.x, start.z, 'car', 260);
  return from && graph.route(from, to, 'car');
}
