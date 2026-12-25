// Drobné testy IPR nástrojů (tools/ipr-3d/*.mjs) na ručně sestavených malých vstupech.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { clipRect, clippedSlot, verifyClipped } from '../../tools/ipr-3d/clipped-buildings.mjs';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { reorder } from '../../tools/ipr-3d/compact-ipr.mjs';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { retessellate, uniqueDetails } from '../../tools/ipr-3d/retessellate.mjs';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { retain } from '../../tools/ipr-3d/zlata-ulicka-lod.mjs';

describe('IPR nástroje: malé vstupy', () => {
  it('clipRect přidá okraj 0,5 m a odmítne obrys s okrajem mimo dlaždici', () => {
    const rect = clipRect({ p: [100, 200, 110, 200, 110, 210, 100, 210] }, 0, 0);
    expect(rect).toEqual([99.5, 199.5, 110.5, 210.5]);
    expect(() => clipRect({ p: [0.2, 10, 5, 10, 5, 15, 0.2, 15] }, 0, 0))
      .toThrow('Ořez IPR přesahuje dlaždici.');
    expect(() => clipRect({ p: [500, 10, 505, 10, 505, 15] }, 0, 0))
      .toThrow('Ořez IPR přesahuje dlaždici.');
  });

  it('clippedSlot a verifyClipped znají pouze připnuté sloty a hlídají jejich vazbu', () => {
    expect(clippedSlot(1245)).toBe(true);
    expect(clippedSlot(1)).toBe(false);
    expect(() => verifyClipped([], [])).not.toThrow();
    expect(() => verifyClipped([{ slot: 1, id: 2, iprId: 3 }], [])).not.toThrow();
    expect(() => verifyClipped([{ slot: 1245, id: 1, iprId: 95602 }], []))
      .toThrow('Změněný ořez IPR.');
    expect(() => verifyClipped([{ slot: 1245, id: 31514855, iprId: 95602 }], []))
      .toThrow('Změněné stěny nebo střecha IPR.');
  });

  it('reorder přečísluje vrcholy i líce potvrzujícího slotu a ponechá druh plochy', () => {
    const parts = [
      {
        slot: 1,
        vertices: [[0, 0, 0], [1, 0, 0], [0, 0, 1]],
        indices: [[0, 1, 2, 1], [2, 1, 0, 2]],
      },
      { slot: 2, vertices: [[10, 0, 0]], indices: [[0, 0, 0, 1]] },
    ];
    const original = parts[0].vertices.map(v => [...v]);
    reorder(parts, { 1: [2, 0, 1] });
    expect(parts[0].vertices).toEqual([original[2], original[0], original[1]]);
    expect(parts[0].indices).toEqual([[1, 2, 0, 1], [0, 2, 1, 2]]);
    expect(parts[1]).toEqual({ slot: 2, vertices: [[10, 0, 0]], indices: [[0, 0, 0, 1]] });
  });

  it('reorder odmítne neúplnou nebo zdvojenou permutaci', () => {
    expect(() => reorder([{ slot: 3, vertices: [[0], [1]], indices: [] }], { 3: [0] }))
      .toThrow('Neplatné pořadí vrcholů IPR3 ve slotu 3');
    expect(() => reorder([{ slot: 4, vertices: [[0], [1]], indices: [] }], { 4: [0, 0] }))
      .toThrow('Neplatné pořadí vrcholů IPR3 ve slotu 4');
  });

  it('retessellate obrátí úzkou dvojici trojúhelníků a zapíše chybu do mapy', () => {
    const a = [0, 0, 0], b = [1, 0, 0], c = [0.5, 0, 0.01], d = [0.5, 0, -1];
    const mesh = [{ kind: 1, points: [a, b, c] }, { kind: 1, points: [b, a, d] }];
    const errors = new Map<unknown, number>();
    retessellate(mesh, errors);
    expect(mesh[0]).toEqual({ kind: 1, points: [a, d, c] });
    expect(mesh[1]).toEqual({ kind: 1, points: [c, d, b] });
    expect(errors.size).toBe(2);
    expect([...errors.values()]).toEqual([0, 0]);
  });

  it('retessellate nepřekročí chybový rozpočet a uniqueDetails odstraní jen cyklické duplicity', () => {
    const a = [0, 0, 0], b = [1, 0, 0], c = [0.5, 0, 0.01], d = [0.5, 0, -1];
    const mesh = [{ kind: 1, points: [a, b, c] }, { kind: 1, points: [b, a, d] }];
    const errors = new Map<unknown, number>([[mesh[0].points, 0.006]]);
    retessellate(mesh, errors);
    expect(mesh[0].points).toEqual([a, b, c]);
    expect(mesh[1].points).toEqual([b, a, d]);

    const t = [[0, 0, 0], [1, 0, 0], [0, 0, 1]];
    const faces = [
      { kind: 1, points: t },
      { kind: 1, points: t },
      { kind: 2, points: t },
      { kind: 2, points: [t[1], t[2], t[0]] },
      { kind: 2, points: [t[0], t[2], t[1]] },
    ];
    expect(uniqueDetails(faces)).toEqual([faces[0], faces[1], faces[2], faces[4]]);
  });

  it('retain přidá vybrané obrysy do shodné dlaždice LOD a ostatní dlaždice nechá být', () => {
    const b1 = { id: 1, p: [0, 0, 1, 0, 1, 1] };
    const b2 = { id: 2, p: [2, 0, 3, 0, 3, 1] };
    const b3 = { id: 3, p: [4, 0, 5, 0, 5, 1] };
    const lod = { tiles: [{ tx: 0, tz: 0, buildings: [b1] }, { tx: 1, tz: 0, buildings: [] }] };
    const tiles = [{ tx: 0, tz: 0, buildings: [b1, b2] }, { tx: 9, tz: 9, buildings: [b3] }];
    const result = retain(lod, tiles, () => false, [2]);
    expect(result.tiles[0].buildings).toEqual([b1, b2]);
    expect(result.tiles[1]).toBe(lod.tiles[1]);
    expect(lod.tiles[0].buildings).toEqual([b1]);
  });

  it('retain odmítne opakovaný požadavek, chybějící, skrytý nebo nevhodný obrys', () => {
    const b1 = { id: 1, p: [0, 0, 1, 0, 1, 1] };
    const b2 = { id: 2, p: [2, 0, 3, 0, 3, 1] };
    const lod = { tiles: [{ tx: 0, tz: 0, buildings: [b1] }, { tx: 1, tz: 0, buildings: [] }] };
    const tiles = [{ tx: 0, tz: 0, buildings: [b1, b2] }, { tx: 9, tz: 9, buildings: [{ id: 3, p: [4, 0, 5, 0, 5, 1] }] }];
    expect(() => retain(lod, tiles, () => false, [2, 2])).toThrow('Opakovaný požadavek.');
    expect(() => retain(lod, tiles, () => false, [3])).toThrow('Chybí obrys 3');
    expect(() => retain(lod, tiles, () => true, [2])).toThrow('Nevhodný obrys 2');
    const withMinH = [{ tx: 0, tz: 0, buildings: [b1, { ...b2, minH: 3 }] }];
    expect(() => retain(lod, withMinH, () => false, [2])).toThrow('Nevhodný obrys 2');
    const withHoles = [{ tx: 0, tz: 0, buildings: [b1, { ...b2, holes: [[2.2, 0.2, 2.4, 0.2, 2.4, 0.4]] }] }];
    expect(() => retain(lod, withHoles, () => false, [2])).toThrow('Nevhodný obrys 2');
    const already = { tiles: [{ tx: 0, tz: 0, buildings: [b1, b2] }, { tx: 1, tz: 0, buildings: [] }] };
    expect(() => retain(already, tiles, () => false, [2])).toThrow('Nevhodný obrys 2');
  });
});
