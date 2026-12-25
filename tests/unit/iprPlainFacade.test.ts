import { describe, expect, it } from 'vitest';
import type { RoofPoint } from '../../src/data/ipr3d';
import { buildTileGeometry } from '../../src/world/buildingGeometry';
import { IPR_LOW_EAVE, IPR_MIN_EAVE } from '../../src/world/facade';
import type { IprRoof } from '../../src/world/iprRoof';

// D191: okap IPR pod parterem (IPR_MIN_EAVE) dostane holou fasádu. Délka průčelí
// v aFac.z je nulová, shader pak na stěně nekreslí okna, dveře ani výlohy.
const rec = { id: 1, h: 6, p: Float32Array.of(0, 0, 12, 0, 12, 8, 0, 8) };
const ring: RoofPoint[] = [[0, 0, 0], [12, 0, 0], [12, 0, 8], [0, 0, 8]];

function facadeLengths(eave: number) {
  const top = ring.map(([x, , z]): RoofPoint => [x, eave, z]);
  const joins = top.map((a, i) => ({ a, b: top[(i + 1) % 4], nx: 0, nz: 0 }));
  const iprRoof: IprRoof = { eave, joins, farJoins: joins, risers: [], farRisers: [], seamWidth: 0, details: [],
    near: [[top[0], top[2], top[1]], [top[0], top[3], top[2]]], far: [] };
  const g = buildTileGeometry([{ rec, base: 0, top: 6, iprRoof }], () => false)!;
  const lengths = new Set<number>();
  for (let v = 0; v < g.position.length / 3; v++) {
    // svislé stěny pod okapem (fasáda), bez střechy a výplní
    if (g.normal[3 * v + 1] !== 0 || g.position[3 * v + 1] > eave) continue;
    lengths.add(g.extra[4 * v + 2]);
  }
  return lengths;
}

describe('holá fasáda pod nízkým okapem IPR', () => {
  it('pod mezí parteru nemá žádná stěna průčelí s otvory', () => {
    for (const eave of [IPR_LOW_EAVE, 2.8, IPR_MIN_EAVE - 0.05]) expect([...facadeLengths(eave)]).toEqual([0]);
  });

  it('od meze parteru zůstává členění beze změny', () => {
    const lengths = facadeLengths(IPR_MIN_EAVE);
    expect(lengths.has(0)).toBe(false);
    expect([...lengths].every(l => l > 0)).toBe(true);
  });
});
