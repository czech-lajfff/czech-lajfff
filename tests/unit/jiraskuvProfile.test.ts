import { describe, expect, it } from 'vitest';
import { elevation, station, west, westDistance, xAt } from '../../src/world/jiraskuvProfile';

describe('Jiráskův most: profil desky (čisté výpočty)', () => {
  it('staničení a převod na osu x jsou vzájemně inverzní mimo zvláštní západní řez', () => {
    for (const z of [1262, 1300, 1330, 1350]) for (const u of [-675, -641, -592, -560, -552, -532, -529]) {
      const x = xAt(u, z);
      expect(x).toBeCloseTo(u - 0.19 * (z - 1300), 9);
      expect(station(x, z)).toBeCloseTo(u, 9);
    }
  });

  it('staničení roste na východ a lineárně se posouvá s polohou z', () => {
    expect(station(10, 1300)).toBe(10);
    expect(station(10, 1350)).toBeCloseTo(10 + 0.19 * 50, 9);
    expect(station(10, 1250)).toBeCloseTo(10 - 0.19 * 50, 9);
  });

  it('západní řez leží na westDistance = 0 a jeho západní bod je west = -698', () => {
    expect(west).toBe(-698);
    for (const z of [1262, 1300, 1316, 1336.7]) {
      const x = xAt(west, z);
      expect(westDistance(x, z)).toBeCloseTo(0, 9);
      expect(x).toBeCloseTo(-707 + 0.151 * (z - 1300), 9);
      expect(x).toBeCloseTo(-westDistance(0, z), 9);
    }
    expect(westDistance(0, 1300)).toBeCloseTo(707, 9);
  });

  it('západně od -560 vrací výšku přímo z tabulky kót bez vlivu terénu', () => {
    const knots: [number, number][] = [
      [-698, 194.20], [-675, 195.47], [-641, 195.56], [-592, 195.70], [-576, 195.62], [-560, 195.48],
    ];
    for (const [u, expected] of knots) {
      expect(elevation(u, 1300, 0)).toBe(expected);
      expect(elevation(u, 1300, 999)).toBe(expected);
      expect(elevation(u, 1310, 0)).toBe(expected);
    }
  });

  it('východní konec od -529 a oba konce z = 1270 a 1345 vracejí výšku dlažby nad terénem', () => {
    for (const u of [-529, -520, 0]) for (const z of [1300, 1310]) {
      expect(elevation(u, z, 190)).toBeCloseTo(190.06, 9);
      expect(elevation(u, z, 0)).toBeCloseTo(0.06, 9);
    }
    for (const u of [-592, -560, -552]) for (const z of [1270, 1345]) {
      expect(elevation(u, z, 190)).toBeCloseTo(190.06, 9);
    }
  });

  it('mezi -560 a -529 klesá vějíř od kóty k nábřeží, uprostřed drží tabulkovou výšku', () => {
    expect(elevation(-552, 1300, 180)).toBe(195.17);
    expect(elevation(-552, 1295, 180)).toBe(195.17);
    expect(elevation(-552, 1315, 180)).toBe(195.17);
    expect(elevation(-552, 1285, 180)).toBeCloseTo(195.17 - 0.045 * 10, 9);
    expect(elevation(-552, 1325, 180)).toBeCloseTo(195.17 - 0.045 * 10, 9);
    expect(elevation(-552, 1285, 180)).toBe(elevation(-552, 1325, 180));
  });

  it('vějíř nikdy neklesne pod povrch dlažby nad terénem', () => {
    expect(elevation(-532, 1295, 180)).toBe(193.21);
    expect(elevation(-532, 1275, 180)).toBeCloseTo(193.21 - 0.045 * 20, 9);
    // Vysoký terén přebije i pokles vějíře na okraji.
    expect(elevation(-532, 1275, 193)).toBeCloseTo(193.06, 9);
    expect(elevation(-532, 1275, 200)).toBeCloseTo(200.06, 9);
  });
});
