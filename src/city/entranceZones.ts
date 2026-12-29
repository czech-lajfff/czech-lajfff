// Vchody nahrazených památek: pod markýzou a v cestě ke dveřím nestojí pouliční lampa.
import { TOWERS } from '../world/landmarkRules';
import { gate, GATE, PORTAL } from '../world/municipalPlan';

/** obdélník před vchodem: střed stěny, normála ven, polovina šířky a hloubka (m) */
export interface EntranceZone { x: number; z: number; n: readonly number[]; half: number; depth: number }

// půdorys Obecního domu je v místních souřadnicích kolem středu stavby (osy světa)
const [mx, mz] = TOWERS.find((s) => s.key === 'municipalHouse')!.c;

export const ENTRANCE_ZONES: EntranceZone[] = [
  // Obecní dům: markýza a balkon nad hlavním vchodem
  { x: mx + GATE.x, z: mz + GATE.z, n: GATE.n, half: PORTAL.balconyW + 0.3, depth: PORTAL.balconyD + 0.6 },
];

export function inEntrance(x: number, z: number): boolean {
  return ENTRANCE_ZONES.some((e) => {
    const dx = x - e.x, dz = z - e.z, out = dx * e.n[0] + dz * e.n[1];
    return out >= -1 && out <= e.depth && Math.abs(dx * e.n[1] - dz * e.n[0]) <= e.half;
  });
}

/**
 * Svítidla pod markýzou vchodu jen do mapy světla lamp (bez sloupu a bez světla ve scéně). Řada teplých světel pod
 * balkonem a osvětlený vchod jsou na nočních fotografiích (Wikimedia Commons, „Obecní dům noc 2.jpg“, Karelj, volné dílo).
 */
export const ENTRANCE_LIGHTS = [-3, 0, 3].map((u) => {
  const [x, z] = gate(u, PORTAL.balconyD / 2);
  return { x: mx + x, z: mz + z, h: 4, power: 0.22, color: [1.0, 0.8, 0.52] as [number, number, number] };
});
