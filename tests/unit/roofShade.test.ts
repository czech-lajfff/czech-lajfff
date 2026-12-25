import { expect, it } from 'vitest';
import { decodeLod, decodeTile, encodeLod, encodeTile } from '../../src/data/worldCodec.mjs';
import { buildingStyle } from '../../src/world/buildingGeometry';

const house = { id: 13, h: 12, p: [0, 0, 12, 0, 12, 20, 0, 20] };
it('materiál určuje vzor před barvou, barva určuje nátěr před výchozí paletou', () => {
  const red = buildingStyle({ ...house, rc: 'red' });
  const painted = buildingStyle({ ...house, rm: 'metal_sheet', rc: 'red' });
  expect(painted.covering).toBe('metal');
  expect(painted.roof).toBe(red.roof);
  expect(buildingStyle({ ...house, rm: 'unknown', rc: 'red', roof: 'mansard' }).covering).toBe('tile');
  expect(buildingStyle({ ...house, rm: 'slate', roof: 'dome' }).covering).toBe('slate');
  expect(buildingStyle({ ...house, rm: 'copper', rc: '?' }).roof).toBe('#5f8f7d');
});

it('stáří pomůže rozlišit šikmé střechy vysokých historických a moderních domů', () => {
  const high = { ...house, h: 36, roof: 'gabled' };
  expect(buildingStyle({ ...high, built: '1872' }).covering).toBe('tile');
  expect(buildingStyle({ ...high, built: '1972' }).covering).toBe('metal');
});

it('řídké tagy přežijí načtení v obou úrovních detailu', () => {
  const b = { ...house, id: 14, built: '1890', rm: 'slate' };
  const t = { tx: 1, tz: 2, buildings: [house, b] };
  const near = decodeTile(encodeTile({ ...t, roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [] }));
  const far = decodeLod(encodeLod({ tiles: [{ ...t, buildings: [house] }, t] })).tiles[1];
  for (const tile of [near, far]) {
    expect(tile.buildings[0].rm).toBeUndefined();
    expect(tile.buildings[1]).toMatchObject({ rm: 'slate', built: '1890' });
    expect(buildingStyle(tile.buildings[1]).covering).toBe('slate');
  }
});
