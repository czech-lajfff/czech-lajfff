// Schody z Jižní spojky (way 985447025). V bridge-walk-known.json jsou u nich dvě události, které vyrábí jen sonda:
// OSM linie má na desce kličku nad volný prostor, kde stojí zábradlí, a ve směru dolů sonda startuje na zemi pod schody.
// Po nakreslené trase se proto musí dát projít oběma směry bez jediné události, jinak by se skutečné uvíznutí schovalo.
import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { Collision } from '../../src/world/Collision';
import { walk, walker } from '../lib/bridgeWalk';
import { builtSolidParapets } from '../lib/solid-parapets';

it('po schodech z Jižní spojky se projde nahoru i dolů', async () => {
  const world = await builtSolidParapets();
  const collision = new Collision(world.terrain, world.bridges, [], [], []);
  const line = new Polyline([2600.3, 5544.5, 2603.1, 5546.9, 2605.2, 5549.1, 2606.7, 5549.1, 2611.1, 5548.7, 2613.2, 5546.4]);
  expect(collision.groundAt(2613.2, 5546.4).y - world.terrain.heightAt(2600.3, 5544.5)).toBeGreaterThan(3);
  for (const [dir, bridge] of [[1, false], [-1, true]] as const) {
    expect(walk(walker(collision), { id: 985447025, line, bridge, lo: 0, hi: line.length }, dir).events).toEqual([]);
  }
}, 180_000);
