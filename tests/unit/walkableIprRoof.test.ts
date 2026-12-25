import { expect, it } from 'vitest';
import { packWalkableRoofFaces, type PlacedBuilding } from '../../src/world/buildingGeometry';

const face = [[1, 8, 2], [4, 9.5, 2], [1, 9.5, 5]] as const;
const placed = {
  rec: { id: 501, p: Float32Array.from([0, 0, 5, 0, 5, 5, 0, 5]), h: 10 },
  base: 0, top: 10,
  iprRoof: { near: [face], far: [], details: [], joins: [], farJoins: [], risers: [], farRisers: [], eave: 8, seamWidth: 0 },
} as unknown as PlacedBuilding;

it('kolizní opora IPR kopíruje přesné nosné trojúhelníky LOD0, nikoli výšku domu', () => {
  expect(Array.from(packWalkableRoofFaces([placed], () => true)!)).toEqual(face.flat());
  expect(packWalkableRoofFaces([placed], () => false)).toBeUndefined();
});
