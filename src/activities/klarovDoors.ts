import type { BuildingRec } from '../data/types';

// Hlavní vstupy na vystupujícím přízemí, nikoli hotelové POI uvnitř domu.
// Vrcholy v dm přesnosti dlaždice: © přispěvatelé OpenStreetMap, ODbL.
// Posun na chodník a kontrola dosahu viz docs/KLAROV-VSTUPY.md.
const entrances = new Map([
  [316726314, { part: 481427435, x: -755.9, z: -398.4, dx: -2.1, dz: -.4 }], // 4743641843
  [534882294, { part: 481427436, x: -762.7, z: -407.6, dx: -.7, dz: .55 }], // 4743641844
]);

export function klarovDoor(id: number, buildings: readonly BuildingRec[]) {
  const entry = entrances.get(id);
  if (!entry) return;
  const { part, x, z, dx, dz } = entry;
  const p = buildings.find(b => b.id === part)?.p;
  if (!p) return;
  // Nepoužít místní výjimku po změně obrysu, pokud v něm vstup už není.
  for (let i = 0; i < p.length; i += 2) {
    if (Math.hypot(p[i] - x, p[i + 1] - z) < .01) return { x: x + dx, z: z + dz };
  }
}
