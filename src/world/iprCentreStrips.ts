import type { GeoArrays } from './buildingGeometry';
import type { BuildingStrip } from './buildingStrips';
import { packBoundary, packSlantedStrips } from './iprTrzisteStrips';

type Geometry = Pick<GeoArrays, 'index' | 'position' | 'sphere' | 'capLevels' | 'detail'>;

/** LOD0 hustého centra: jeden souvislý drawRange.
 * Prostorové členění určuje jen pořadí. Pro ořez platí všechny tři vrcholy,
 * i když stěna nebo střecha zasahuje do sousedních buněk. */
export function packCentreStrips(g: Geometry, from?: 'north' | 'south' | 'east'): BuildingStrip[] | undefined {
  const { position, index, capLevels } = g;
  const end = g.detail?.start ?? index.length;
  const caps = capLevels?.at(-1)?.end ?? 0;
  if (end - caps < 3 * 512) return;
  const [x, , z, radius] = g.sphere;
  if (!(radius > 0)) return;

  // Jihovýchod Havelské. Západní hranice je společná s Rytířskou.
  if (from === 'east') return packBoundary(g, 3, [0, 375, 62.5, 125], 2, -1 / 4);

  // Nejnižší vodorovné plochy mohou blokovat ořez celého začátku,
  // i když jsou mimo záběr. Zařadíme je prostorově jako běžné stěny.
  // Uvolníme nejvýše 1/16 indexů střech, vždy celé úrovně.
  let levels = capLevels?.length ?? 0;
  while (capLevels && levels > 1 && capLevels[levels - 2].end >= caps * 15 / 16) levels--;
  if (from) {
    // Severovýchodní blok řadíme od severu v rovných pásech po 8 m.
    // Mezi Havelskou a Rytířskou sledujeme šikmé řady domů od jihu.
    if (capLevels && levels < capLevels.length) g.capLevels = capLevels.slice(0, levels);
    return from === 'north' ? packSlantedStrips(g, 1, 64, 0) : packSlantedStrips(g, 2, 8, 1 / 8);
  }
  const start = capLevels?.[levels - 1].end ?? 0;

  // Krátké pásy i napříč řadou: roh široké řady nemá držet celý pás.
  const rows = 16, columns = 8;
  const bins: number[][] = Array.from({ length: rows * columns }, () => []);
  const cell = (d: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((1 + d / radius) * n / 2)));
  for (let i = start; i < end; i += 3) {
    const a = 3 * index[i], b = 3 * index[i+1], c = 3 * index[i+2];
    const dx = (position[a] + position[b] + position[c]) / 3 - x;
    const dz = (position[a+2] + position[b+2] + position[c+2]) / 3 - z;
    const row = cell(dz, rows);
    const col = cell(dx, columns);
    bins[row * columns + col].push(index[i], index[i+1], index[i+2]);
  }

  const spans: BuildingStrip[] = [];
  if (bins.filter(bin => bin.length).length < 2) return;
  if (capLevels && levels < capLevels.length) g.capLevels = capLevels.slice(0, levels);
  let cursor = start;
  for (const bin of bins) {
    if (!bin.length) continue;
    const span: BuildingStrip = {
      start: cursor, end: cursor + bin.length,
      min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity],
    };
    index.set(bin, cursor);
    for (const vertex of bin) for (let axis = 0; axis < 3; axis++) {
      const value = position[3 * vertex + axis];
      span.min[axis] = Math.min(span.min[axis], value);
      span.max[axis] = Math.max(span.max[axis], value);
    }
    cursor = span.end;
    spans.push(span);
  }
  return spans;
}
