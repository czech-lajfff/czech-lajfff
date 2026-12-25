import { describe, expect, it } from 'vitest';
import {
  partyCells, partyEdges, partyTriangles, partyWindowMask, type PartyEdge, type PartyOpening, type PartyWall,
} from '../../src/world/partyWindowMask';

function single(edge: PartyEdge, openings: PartyOpening<string>[], neighbours: PartyWall[]) {
  return partyWindowMask([{ edge, openings }], neighbours);
}

function rectangle(s: number, t: number, low: number, high: number): PartyWall['faces'] {
  return [[[s, low], [t, low], [t, high]], [[s, low], [t, high], [s, high]]];
}

function windowAt(s: number, t: number, low = 4, high = 6, key = 'okno'): PartyOpening<string> {
  return { key, kind: 'procedural', faces: rectangle(s, t, low, high) };
}

function front(x: number, end: number, z: number, depth: number, reverse = false): PartyEdge {
  // Obrátíme pořadí všech vrcholů, tedy i směr s.
  const points = [[x,z], [end,z], [end,z+depth], [x,z+depth]];
  const p = (reverse ? points.reverse() : points).flat();
  return partyEdges({ p }).find(e => e.z === z && e.dz === 0)!;
}

const owner = front(0, 10, 0, 4);
const adjacent = front(2, 7, 0, -4);
const wall = (edge: PartyEdge, high = 5): PartyWall => ({ edge, faces: rectangle(0, edge.length, 0, high) });

describe('Průnik skutečných líců na společné hraně', () => {
  for (const a of [false, true]) for (const b of [false, true]) {
    it('obě strany, vinutí ' + [a,b], () => {
      const first = front(0, 10, 0, 4, a), second = front(2, 7, 0, -4, b);
      const openings = [windowAt(1, 3), windowAt(7, 8, 4, 6, 'dotyk'), windowAt(8, 9, 4, 6, 'volné')];
      const reflected = openings.map(({ key, faces }) => ({
        ...windowAt(10 - faces[0][1][0], 10 - faces[0][0][0]), key,
      }));
      expect([...single(first, a ? reflected : openings, [wall(second)])]).toEqual(['okno']);
      expect([...single(second, [windowAt(1, 2)], [wall(first)])]).toEqual(['okno']);
    });
  }

  it('ze sítě čte jen přivrácený líc ve správné rovině a rozsahu', () => {
    const mesh = {
      position: new Float32Array([0,0,0, 0,7,0, 8,0,0, 8,0,.002, 12,0,0]),
      normal: new Float32Array(Array(5).fill([0,0,-1]).flat()),
      index: new Uint16Array([0,1,2, 0,2,1, 0,1,3, 0,1,4, 0,1,2]),
      detail: { start: 12, box: [0,0,0,8,7,0] as [number,number,number,number,number,number] },
    };
    expect(partyTriangles(owner, mesh)).toEqual([{ ids: [0,1,2], face: [[0,0],[0,7],[8,0]] }]);
    mesh.normal[2] = 1;
    expect(partyTriangles(owner, mesh)).toEqual([]);
  });

  it('otáčí i projekci lomené střechy; mezera pod vykonzolovanou částí není plná zeď', () => {
    const faces: PartyWall['faces'] = [[[0,3], [2,3], [2,7]], [[2,3], [5,3], [2,4]]];
    const openings = [windowAt(3,4), windowAt(5,6,4,6,'za zlomem'), windowAt(3,4,1,3,'dole'),
      windowAt(3,4,7,9,'nahoře')];
    const flip = ([s,y]: readonly [number,number]) => [5-s,y] as const;
    const reversed: PartyWall['faces'] = faces.map(([a,b,c]) => [flip(a),flip(b),flip(c)]);
    for (const w of [{ edge: adjacent, faces }, { edge: front(2,7,0,-4,true), faces: reversed }]) {
      expect([...single(owner, openings, [w])]).toEqual(['okno']);
    }
  });

  it('přijme díru pouze z vnitřní strany dvora a nezamění ji s vnějším obrysem', () => {
    const p = [-1,-2, 12,-2, 12,7, -1,7], hole = [0,0, 10,0, 10,5, 0,5];
    const edge = partyEdges({ p, holes: [hole] }).find(e => e.ring === 1 && e.index === 0)!;
    expect(single(edge, [windowAt(3,4)], [wall(adjacent)]).size).toBe(0);
    expect(single(edge, [windowAt(3,4)], [wall(owner)]).size).toBe(1);
    expect(single(owner, [windowAt(3,4)], [wall(edge)]).size).toBe(1);
    expect(partyEdges({ p, holes: [hole, [1,1, 2,1, 2,2]] })).toEqual([]);
    expect(partyEdges({ p: hole, holes: [p] })).toEqual([]);
    expect(partyEdges({ p, holes: [[-2,0, 3,0, 3,5]] })).toEqual([]);
  });

  it('odmítne samopřekřížení, návrat, nulovou hranu a chybné souřadnice', () => {
    for (const p of [[0,0, 4,4, 0,4, 3,0], [0,0, 3,0, 2,0, 0,2], [0,0, 2,0, 2,0, 0,2],
      [0,0, 1,0, 0,NaN], [0,0, 1,0, 1,1, 0]]) expect(partyEdges({ p })).toEqual([]);
  });

  it('neodvozuje styk ze souběhu, překrytí, bodu, šikmé hrany ani chybějící sítě', () => {
    const windows = [windowAt(3,5)];
    const crossing = partyEdges({ p: [2,-1, 6,1, 6,-2] })[0];
    const neighbours = [wall(front(0,9,.0001,-3)), wall(front(1,8,0,1)), wall(front(10,14,0,-4)),
      wall(crossing), { edge: adjacent, faces: [] }, { edge: adjacent, faces: rectangle(-2,4,0,NaN) }];
    expect(single(owner, windows, neighbours).size).toBe(0);
    expect(single(owner, windows, [wall(adjacent,4)]).size).toBe(0);
  });

  it('skryje všechny díly jedné buňky, nikoliv volnou vedle, výlohu, portál ani doložené okno', () => {
    const items = [windowAt(1,2), windowAt(2,3), windowAt(0,1,4,6,'volné')];
    for (const kind of ['street','shop','entrance','documented'] as const) {
      items.push({ ...windowAt(3,4), key: kind, kind });
    }
    expect([...single(owner, items, [wall(adjacent)])]).toEqual(['okno']);
    items.push({ ...windowAt(1,2), kind: 'documented' });
    expect(single(owner, items.reverse(), [wall(adjacent)]).size).toBe(0);
  });

  it('společný klíč okna přes dva díly průčelí, důkaz na vzdálenějším dílu', () => {
    const left = front(0,2,0,4), right = front(2,7,0,4);
    const run = [{ edge: left, openings: [windowAt(1,2)] }, { edge: right, openings: [windowAt(0,1)] }];
    expect(partyWindowMask(run, [wall(adjacent)]).has('okno')).toBe(true);
    run[0].openings[0].kind = 'street';
    expect(partyWindowMask(run, [wall(adjacent)]).size).toBe(0);
  });

  it('soused z druhé dlaždice: příchod, ztráta, nízká náhrada, obnova', () => {
    const edge = front(496,504,500,4);
    const across = front(498,503,500,-4,true);
    const tiles = new Map<string, PartyWall[]>();
    const hidden = () => single(edge, [windowAt(4,5)], [...tiles.values()].flat()).has('okno');
    expect(hidden()).toBe(false);
    tiles.set('sever', [wall(across)]);
    expect(hidden()).toBe(true);
    tiles.delete('sever');
    expect(hidden()).toBe(false);
    tiles.set('sever', [wall(across,3)]);
    expect(hidden()).toBe(false);
    tiles.set('sever', [wall(across)]);
    expect(hidden()).toBe(true);
  });
});

describe('Skutečná mřížka otvorů', () => {
  it('LOD0: po interpolaci chodníku zbude jen část okna, soused pod ní nestačí', () => {
    const grid = { lod: 0, length: 3, height: 6.6, shop: false } as const;
    const panes = partyCells([[0,0,0,0,0], [0,7,0,7,0], [3,7,3,7,.8]], grid);
    expect(panes.map(p => p.key)).toEqual(['0/1']); // dole portál
    const edge = front(0,3,0,4);
    const outside = front(1.6,3,0,-3);
    expect(single(edge, panes, [wall(outside)]).size).toBe(0);
    expect(single(edge, panes, [wall(front(1,2,0,-3),4.15)]).size).toBe(0);
    expect(single(edge, panes, [wall(front(1,2,0,-3),4.16)]).size).toBe(1);
  });

  it('LOD0: zbytek ostění na svahu potřebuje i průnik původního otvoru', () => {
    const cells = (rise: number) => partyCells([[0,0,0,0,0], [0,7,0,7,0], [3,7,3,7,rise]],
      { lod: 0, length: 3, height: 6.6, shop: false, plainTrim: true });
    const edge = front(0,3,0,4);
    // Chodník pustí jen prvních 0,8 m. Rám začíná až v 0,91, ostění už v 0,76.
    const orphan = cells(1.5);
    expect(orphan.some(c => !c.part)).toBe(false);
    expect(single(edge, orphan, [wall(front(0,.88,0,-3))]).size).toBe(0);
    expect(single(edge, orphan, [wall(front(1,2,0,-3))]).size).toBe(0);
    expect([...single(edge, orphan, [wall(front(0,2,0,-3))])]).toEqual(['0/1']);
    // Jiný sklon nechá i kus skla. Ozdoba sama nesmí zrušit volné okno.
    expect(single(edge, cells(1.2), [wall(front(0,.88,0,-3))]).size).toBe(0);
  });

  it('LOD0: odliší obchod a dveře od přízemních oken', () => {
    const cells = (shop: boolean) => partyCells([[0,0,0,0,0], [4.5,4,4.5,4,0], [9,0,9,0,0]],
      { lod: 0, height: 4, length: 9, shop });
    expect(cells(true)).toEqual([]);
    expect(cells(false).map(p => p.key)).toEqual(['0/0','2/0']);
  });

  it('neprochází nekonečnou mřížku poškozených údajů', () => {
    const lod = { lod: 1, level: 0 } as const;
    for (const n of [NaN, Infinity, 1e30, 1e9]) {
      expect(partyCells([[0,0,0,0,0], [1,0,1,0,0], [0,1,n,1,0]], lod)).toEqual([]);
    }
  });

  it('LOD1: světová fáze, záporné osy, horní volná buňka a sloučení v dálce', () => {
    const face = [[0,0,-6,0,0], [0,7,-6,7,0], [6,7,0,7,0]] as const;
    const cells = partyCells(face, { lod: 1, level: 0 });
    const low = wall(front(0,6,0,-3), 3);
    expect(cells.map(p => p.key)).toContain('-2/1');
    expect([...single(owner, cells, [low])]).toEqual(['-2/0']);
    const merged = partyCells(face, { lod: 1, level: 1 });
    expect([...single(owner, merged, [low])]).toEqual(['-1/0']);
  });
});
