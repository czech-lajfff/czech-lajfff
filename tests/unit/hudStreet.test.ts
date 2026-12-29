import { expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { streetAt } from '../../src/ui/HudContext';

it('chodník v Dlouhé převezme název ulice, vzdálená pěšina na nábřeží nikoli', () => {
  const graph = new RoadGraph(readRoads());
  const edge = graph.nearest(258.2, -314.65, null, 1)!.edge;
  expect(graph.className(edge)).toBe('footway');
  expect(graph.nameOf(edge)).toBeUndefined();
  expect(streetAt(graph, 258.2, -314.65)).toBe('Dlouhá');
  expect(streetAt(graph, -333.31, -458.19)).toBeUndefined();
});
