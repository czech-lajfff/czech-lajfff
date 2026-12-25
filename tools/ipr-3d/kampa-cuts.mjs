// Pouze offline. List 57-1, datový podklad © IPR Praha, CC BY 4.0.
// Vazby © přispěvatelé OpenStreetMap, ODbL 1.0.
import { isDeepStrictEqual as equal } from 'node:util';
import { prepareObjects } from './pilot.mjs';
import { iprToLocal } from './projection.mjs';

export const kampaTile = 't_-2_0.bin';
const worldHash = '71390e55051740eb2f499ed45f69758e3e975eca03d659116797f83fc13e0238';

// SHP od 1, pair v původních faces od 0. SHA-256 všech vstupních ploch,
// samostatného IPR3 před řezem a samostatného IPR3 po řezu.
export const kampaProofs = [
  { slot: 4115, osm: 511476569, ipr: 81968, plate: 3808, pair: [4, 6],
    input: '9010b1fa1274bf5e97425322e71e929028004540f30e10a9a027548ade97af66',
    before: 'de7e49dbf3aedba7ae19f88434fb893a41974bee99d4f35adb2c4317acb10591',
    output: 'e08bd7ae9e8805974a2275ef63e6f1967a0a278fef35aa5951ffde950fcab7e1' },
  { slot: 4116, osm: 36975862, ipr: 84952, plate: 8236, pair: [14, 18], walls: [8243, 8244],
    input: '56cab57efb41ee68c16e04c54432d0d6b9018aca287a75228be41ee333d4d3a5',
    before: '657d6f321fc7721d5d3178d33273c8ae29a6503c5870c4500e7acd148917af6a',
    output: '4f890f84fd3c4b3bf9bc43cb499d04a1deb90fec04dee1c4fb58d9ffd11a1a83' },
];

// Na rozdíl od hřebene jsou oba protějšky výš. Každý schod musí
// přesně uzavřít vlastní svislý PolygonZ, pravý dobíhá do společného C.
export function closedSteps(walls, { a, b, c, left, right }) {
  return left.a[1] > c[1] && left.b[1] > b[1] && right.a[1] > a[1] && equal(right.b, c) &&
    equal(walls, [[[c, left.a, left.b, b]], [[c, a, right.a]]]);
}

/** Vstupem je stejné okno PolygonZ jako při párování. Dělení i kontroly
 * před a po kvantování provádí společný verifiedRoofCuts. */
export function kampaCuts(accepted, records, datum) {
  const proofs = kampaProofs.map(proof => {
    const { slot, ipr, plate, pair, walls } = proof;
    const source = (number, type) => {
      const rows = records.filter(r => r.sheet === 'Prah71' && r.record === number);
      if (rows.length !== 1 || rows[0].id !== ipr || rows[0].type !== type) {
        throw new Error('Neověřený PolygonZ Kampy: ' + number);
      }
      return rows[0];
    };
    const [panel] = prepareObjects([source(plate, 'Strecha')], datum);
    const object = accepted.find(o => o.slot === slot);
    if (!object || panel.invalid.length || !pair.every(i => panel.faces.some(f => equal(f, object.faces[i])))) {
      throw new Error('Trojúhelníky nepatří společné desce Kampy: ' + plate);
    }
    if (!walls) return proof;
    const sides = walls.map(n => source(n, 'Stena').rings.map(r => r.map(p => iprToLocal(p, datum))));
    return { ...proof, joint: edges => closedSteps(sides, edges) };
  });
  return { tile: kampaTile, worldHash, proofs };
}
