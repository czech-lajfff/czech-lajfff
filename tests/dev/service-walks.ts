// Reprodukovatelný odečet po stejném grafu a se stejnou rychlostí jako ve hře.
import { currentWalkingServices } from '../../src/data/walkingServices';
import { toLocal } from '../../src/geo/proj';
import { RoadGraph, WALK_SPEED } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';

const graph = new RoadGraph(readRoads());
const origins = new Map([
  ['uvn-visitor', toLocal(50.08887, 14.3555)],
  ['petriny-groceries', toLocal(50.08887, 14.3555)],
  ['fnkv-visitor', toLocal(50.07800, 14.46124)],
  ['korunni-library', toLocal(50.07800, 14.46124)],
]);

function measure(id: string, start: readonly [number, number], entry: readonly [number, number]): void {
  const a = graph.nearest(...start, 'foot', 60), b = graph.nearest(...entry, 'foot', 60);
  const route = a && b && graph.route(a, b, 'foot');
  if (!a || !b || !route) throw new Error('Chybí pěší spojení: ' + id);
  // Oddělit chůzi po grafu od napojení k hranám na obou koncích.
  console.log(id, {
    metres: +route.length.toFixed(1), fromSnap: +a.dist.toFixed(1), toSnap: +b.dist.toFixed(1),
    minutes: +((route.length + a.dist + b.dist) / WALK_SPEED / 60).toFixed(2),
    direct: Math.round(Math.hypot(start[0] - entry[0], start[1] - entry[1])),
  });
}

const targets = currentWalkingServices();
for (const { id, entry } of targets) {
  const start = origins.get(id);
  if (!start) throw new Error('Chybí výchozí bod: ' + id);
  measure(id, start, entry);
}

// Kontrolní stanoviště tramvaje U858Z1P z herního transit.json.
const hospital = targets.find(site => site.id === 'uvn-visitor');
if (!hospital) throw new Error('Chybí kontrolní vstup ÚVN.');
measure('uvn-zastavka', [-4365.6, -475.3], hospital.entry);
