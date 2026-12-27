import { expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { Offences, type OffenceRecord } from '../../src/roads/Offences';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Bore } from '../../src/roads/tunnels';
import type { Vehicle } from '../../src/vehicles/Vehicles';

const roads = readRoads(), graph = new RoadGraph(roads);
const tubes = [...new Set([...roads.tunnels!.values()].map(span => span.tube))];

it.each(tubes)('v tunelu %i čte limit a přestupek z vozovky v troubě, ne z ulice nad ní', id => {
  const bore = new Bore(id, graph);
  const point = bore.axis[Math.floor(bore.axis.length / 2)];
  const { x, z } = point, y = bore.contact(x, z, 0)!.y;
  const edge = graph.nearest(x, z, null, 2, undefined, bore.id)!.edge;
  const limit = roads.ways.limit[roads.edges.way[edge]];
  expect(limit).toBeGreaterThan(0);
  const offences = new Offences(() => ({ bridge: false, y: y + 20 }));
  offences.cameraObserved = () => true;
  const v = { kind: 'taxi', pos: { x, y, z }, speed: (limit + 10) / 3.6, bore } as Vehicle;
  const records: OffenceRecord[] = [];
  const sample = (time: number) => offences.update(0.1, time, graph, v, r => records.push(r));
  sample(1);
  expect(offences.speedLimit).toBe(limit);
  sample(1.1);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({ kind: 'speed', limit, edge, cameraObserved: false });
  v.pos.y += 3;
  sample(1.15);
  expect(offences.speedLimit).toBeNull();
  v.pos.y = y;
  v.bore = undefined;
  sample(1.2);
  expect(offences.speedLimit).toBeNull();
});
