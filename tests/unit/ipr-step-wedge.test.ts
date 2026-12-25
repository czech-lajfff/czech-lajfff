import { describe, expect, it } from 'vitest';
import { decodeIprTile, type IprFace, type RoofPoint } from '../../src/data/ipr3dCodec.mjs';
import { fitIprRoof, type IprRoof } from '../../src/world/iprRoof';
// @ts-expect-error Offline modul bez deklarací
import { proposeStepWedge } from '../../tools/ipr-3d/step-wedge.mjs';
// @ts-expect-error Offline modul bez deklarací
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const propose: (r: IprRoof) => IprRoof['risers'] = proposeStepWedge;
const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });

// Horní deska sahá až do P ze severozápadu, nízká z jihovýchodu.
// Dva úzké pásy doplní až fitIprRoof. Podél obou vnitřních hran je
// nejbližší dolní deska ve výšce 9, horní hrana ale klesá z 12 na 9.
function sample() {
  const p: RoofPoint = [5, 12, 5], n: RoofPoint = [5, 12, 0], w: RoofPoint = [0, 12, 5];
  const faces = [face(p, [10, 12, 4.93], n), face(p, n, w), face(p, w, [4.89, 12, 10]),
    face([5, 9, 5], [5, 9, 10], [10, 9, 5])];
  const [tile] = encodeTiles([{ slot: 1, faces }]);
  const packed = decodeIprTile(Uint8Array.from(tile.bytes).buffer, 0, 0).get(1)!;
  const rec = { id: 1, h: 9, p: Float32Array.of(10, 5, 10, 4.9, 5, 0, 0, 5, 4.9, 10, 5, 10) };
  return fitIprRoof(rec, packed, 0)!;
}

describe('Dvojice boků skutečné výplně', () => {
  it('po IPR3 použije výšku 10,5 místo 9 v ose, oba líce vedou do nižší desky', () => {
    const roof = sample();
    const before = structuredClone(roof);
    expect(roof.risers).toEqual([]);
    expect(roof.farRisers).toEqual([]);
    const pair = propose(roof);
    expect(roof).toEqual(before);
    expect(pair).toHaveLength(2);
    for (const s of pair) {
      expect(s.a).toEqual([5, 12, 5]);
      expect((s.a[1] + s.b[1]) / 2).toBe(10.5);
      expect([s.lowA, s.lowB]).toEqual([9, 9]);
      expect(s.nx).toBeCloseTo(s.b[0] === 10 ? 0 : 1);
      expect(s.nz).toBeCloseTo(s.b[0] === 10 ? 1 : 0);
    }
    roof.near.reverse();
    roof.far.reverse();
    expect(propose(roof)).toEqual(pair);
    roof.farRisers.push(pair[0]);
    expect(propose(roof)).toEqual([]);
  });

  const strip = (r: IprRoof) => r.near.filter(t => r.far.includes(t));
  const bottom = (ts: IprRoof['near']) => ts.find(t => t.every(p => p[1] === 9))!;

  it('nepropojí nesouhlasnou orientaci ani jinou výšku v jediném LOD', () => {
    for (const key of ['near', 'far'] as const) {
      const r = sample();
      const low = bottom(r[key]);
      low.reverse();
      expect(propose(r)).toEqual([]);
      low.reverse();
      low.find(p => p[0] === 5 && p[2] === 5)![1] += .01;
      expect(propose(r)).toEqual([]);
    }
  });

  it('odmítne jednostranný, dvojitý i pouze zdánlivě společný pás', () => {
    const r = sample();
    const [t] = strip(r);
    r.near.splice(r.near.indexOf(t), 1);
    expect(propose(r)).toEqual([]);
    r.near.push(t, t);
    expect(propose(r)).toEqual([]);
    r.near.pop();
    r.far = structuredClone(r.far);
    expect(propose(r)).toEqual([]);
  });

  it('nestačí shodné konce: uvnitř hrany nesmí být další styk ani průnik desky', () => {
    for (const z of [5, 4.99999]) {
      const r = sample();
      r.near.push([[8, 11, z], [8, 11, 6], [9, 11, 6]]);
      expect(propose(r)).toEqual([]);
    }
  });

  it('nevytvoří druhou stěnu přes detail ani přes existující bok', () => {
    const r = sample();
    const [s] = propose(r);
    r.details.push([s.a, s.b, [5, 9, 5]]);
    expect(propose(r)).toEqual([]);
    r.details.pop();
    r.risers.push(s);
    expect(propose(r)).toEqual([]);
  });

  it('vyžaduje doloženou špičku i horní desku', () => {
    const r = sample();
    r.farJoins = r.farJoins.filter(j => j.a[0] !== 10);
    expect(propose(r)).toEqual([]);
    const other = sample();
    other.near = other.near.filter(t => !t.every(p => p[1] === 12));
    expect(propose(other)).toEqual([]);
  });

  it('nepropojí obvod s vnitřním okruhem ani s další výškou u špičky', () => {
    const r = sample();
    const hole: RoofPoint[] = [[2, 9, 5], [2, 9, 6], [3, 9, 6]];
    r.joins.push(...hole.map((a, i) => ({ a, b: hole[(i + 1) % 3], nx: 0, nz: 1 })));
    expect(propose(r)).toEqual([]);
    const other = sample();
    other.far.push([[10, 10, 5], [10, 10, 6], [11, 10, 6]]);
    expect(propose(other)).toEqual([]);
  });

  it('nezamění těsný souběh za společnou hranu', () => {
    const r = sample();
    bottom(r.near).find(p => p[0] === 10)![2] += .00001;
    expect(propose(r)).toEqual([]);
  });

  it('odmítne splynutí pásu i rozpojení špičky při převodu na Float32', () => {
    const r = sample();
    const points = new Set([...r.near.flat(), ...r.far.flat(),
      ...[...r.joins, ...r.farJoins].flatMap(j => [j.a, j.b])]);
    for (const p of points) if (p[0] === 10 && p[2] < 5) p[2] = 5 - 1e-8;
    expect(propose(r)).toEqual([]);
    const other = sample();
    bottom(other.far).find(p => p[0] === 10)![1] += 6e-7;
    expect(propose(other)).toEqual([]);
  });
});
