// Kontrola mezí dlaždice před zápisem binárního formátu (tools/lib/checkedTile.mjs).
import { describe, expect, it } from 'vitest';
import { FURN_KINDS, MAGIC } from '../../src/data/worldCodec.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { checkedTile } from '../../tools/lib/checkedTile.mjs';

const baseTile = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  tx: -2, tz: 3, buildings: [], areas: [], rails: [], roads: [], pois: [], trees: [], ...patch,
});

describe('checkedTile: meze dlaždice před zápisem', () => {
  it('v prázdné dlaždici vrátí zakódované bajty s hlavičkou dlaždice a deterministicky', () => {
    const bytes = checkedTile(baseTile());
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(12);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(0, true)).toBe(MAGIC.tile);
    expect(Array.from(checkedTile(baseTile()))).toEqual(Array.from(bytes));
  });

  it('přijme meze tx/tz a chybu zabalí s adresou dlaždice i příčinou', () => {
    expect(() => checkedTile(baseTile({ tx: -32768, tz: 32767 }))).not.toThrow();
    expect(() => checkedTile(baseTile({ tx: 32768 }))).toThrow('Dlaždice [32768, 3]: tx: 32768 mimo celočíselný rozsah -32768…32767');
    expect(() => checkedTile(baseTile({ tz: -32769 }))).toThrow('Dlaždice [-2, -32769]: tz: -32769 mimo celočíselný rozsah -32768…32767');
    expect(() => checkedTile(baseTile({ tx: 1.5 }))).toThrow(/tx: 1\.5 mimo celočíselný rozsah/);

    let caught: unknown;
    try { checkedTile(baseTile({ tx: 40000 })); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('Dlaždice [40000, 3]: tx: 40000 mimo celočíselný rozsah -32768…32767');
    expect((caught as Error & { cause?: unknown }).cause).toBeInstanceOf(Error);
  });

  it('ohlídá počet prstenců obrysu a děr (nejvýš 255) u ploch i budov', () => {
    const area = (holes: number) => ({ k: 'park', id: 8, p: [0, 0, 1, 0, 1, 1], holes: Array.from({ length: holes }, () => []) });
    expect(() => checkedTile(baseTile({ areas: [area(254)] }))).not.toThrow();
    expect(() => checkedTile(baseTile({ areas: [area(255)] }))).toThrow(/areas #8: počet prstenců: 256 mimo celočíselný rozsah 1…255/);
    const building = { id: 7, h: 10, p: [0, 0, 1, 0, 1, 1], holes: Array.from({ length: 255 }, () => []) };
    expect(() => checkedTile(baseTile({ buildings: [building] }))).toThrow(/buildings #7: počet prstenců: 256 mimo celočíselný rozsah 1…255/);
  });

  it('ohlídá sudý počet souřadnic prstence, prázdný prstenec povolí', () => {
    expect(() => checkedTile(baseTile({ areas: [{ k: 'park', id: 4, p: [] }] }))).not.toThrow();
    expect(() => checkedTile(baseTile({ areas: [{ k: 'park', id: 4, p: [0, 0, 1] }] })))
      .toThrow('Dlaždice [-2, 3]: areas #4: počet bodů: 1.5 mimo celočíselný rozsah 0…1073741823');
    expect(() => checkedTile(baseTile({ roads: [{ id: 9, w: 5, p: [0, 0, 1, 1, 2] }] })))
      .toThrow(/roads #9: počet bodů: 2\.5 mimo celočíselný rozsah/);
  });

  it('ohlídá celistvost plochých polí stromů, plotů, mobiliáře a aut', () => {
    const valid = { trees: [0, 0, 1, 1], hedges: [0, 0, 1, 1, 2, 0], furn: [0, 0, 0, 0], cars: [0, 0, 0] };
    expect(() => checkedTile(baseTile(valid))).not.toThrow();
    expect(() => checkedTile(baseTile({ trees: [0, 0, 1] })))
      .toThrow(/trees: počet záznamů: 1\.5 mimo celočíselný rozsah 0…1073741823/);
    expect(() => checkedTile(baseTile({ hedges: [0, 0, 1, 1, 2] }))).toThrow(/hedges: počet záznamů/);
    expect(() => checkedTile(baseTile({ furn: [0, 0, 0] })))
      .toThrow(/furn: počet záznamů: 0\.75 mimo celočíselný rozsah 0…4294967295/);
    expect(() => checkedTile(baseTile({ cars: [0, 0] }))).toThrow(/cars: počet záznamů/);
  });

  it('ohlídá rozsah indexu druhu mobiliáře a plotu', () => {
    const last = FURN_KINDS.length - 1;
    expect(() => checkedTile(baseTile({ furn: [0, 0, 0, 0, 1, 1, last, 0] }))).not.toThrow();
    expect(() => checkedTile(baseTile({ furn: [0, 0, last + 1, 0] })))
      .toThrow(`index druhu mobiliáře: ${last + 1} mimo celočíselný rozsah 0…${last}`);
    expect(() => checkedTile(baseTile({ furn: [0, 0, -1, 0] }))).toThrow(/index druhu mobiliáře: -1 mimo celočíselný rozsah/);
    expect(() => checkedTile(baseTile({ hedges: [0, 0, 1, 1, 2, 255] }))).not.toThrow();
    expect(() => checkedTile(baseTile({ hedges: [0, 0, 1, 1, 2, 256] })))
      .toThrow('index druhu plotu: 256 mimo celočíselný rozsah 0…255');
    expect(() => checkedTile(baseTile({ hedges: [0, 0, 1, 1, 2, -1] }))).toThrow(/index druhu plotu: -1 mimo celočíselný rozsah/);
  });

  it('ohlídá délku popisu stromů i rozsah indexu druhu stromu', () => {
    const trees = [10, 20, 30, 40];
    expect(() => checkedTile(baseTile({ trees, treeInfo: [0, 10, 255, 5] }))).not.toThrow();
    expect(() => checkedTile(baseTile({ trees, treeInfo: [1, 2] })))
      .toThrow(/délka popisu stromů: 2 mimo celočíselný rozsah 4…4/);
    expect(() => checkedTile(baseTile({ trees, treeInfo: [256, 1, 0, 1] })))
      .toThrow('index druhu stromu: 256 mimo celočíselný rozsah 0…255');
  });
});
