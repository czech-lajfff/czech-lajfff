import type { AvatarDims, FitnessPoseRig } from '../player/avatarPose';

export type FitnessEquipmentKind = 'pullupBars' | 'parallelBars' | 'fitnessBench';

export interface FitnessSite {
  id: string;
  x: number;
  z: number;
  heading: number;
  equipment: FitnessEquipmentKind[];
}

export interface FitnessEquipment {
  id: string;
  siteId: string;
  kind: FitnessEquipmentKind;
  x: number;
  z: number;
  heading: number;
  /** Výška konkrétní hrazdy; každá tyč vícestupňové sestavy je samostatné interakční místo. */
  barHeight?: number;
  /** Souřadnice středu sdíleného modelu; u tří hrazd se nekreslí celý rám třikrát. */
  modelX: number;
  modelZ: number;
}

export interface FitnessPlacement {
  x: number;
  y: number;
  z: number;
  heading: number;
  poseRig: FitnessPoseRig;
}

const OFFSETS: Record<FitnessEquipmentKind, readonly [number, number]> = {
  pullupBars: [0, 0],
  parallelBars: [-0.9, 0],
  fitnessBench: [0.9, 0.35],
};

/** Hrazdy z městského přehledu jsou vedle sebe, nikoli nad sebou v jednom rámu. */
export const PULLUP_STATIONS = [
  { height: 1.12, z: -0.78 },
  { height: 1.66, z: 0 },
  { height: 2.22, z: 0.78 },
] as const;

export const PARALLEL_BAR_HEIGHT = 1.12;
export const BENCH_SURFACE_Y = 0.5625;

/** Generické sestavení vybavení v okolí kotvy OSM; lokální osa +x sleduje směr sportoviště. */
export function fitnessEquipmentForSite(site: FitnessSite): FitnessEquipment[] {
  if (!Number.isFinite(site.x) || !Number.isFinite(site.z) || !Number.isFinite(site.heading)) return [];
  const c = Math.cos(site.heading), s = Math.sin(site.heading);
  return site.equipment.flatMap<FitnessEquipment>((kind, i): FitnessEquipment[] => {
    const [lx, lz] = OFFSETS[kind];
    const modelX = site.x + lx * c + lz * s;
    const modelZ = site.z - lx * s + lz * c;
    if (kind === 'pullupBars') return PULLUP_STATIONS.map((station, level) => ({
      id: `${site.id}:${kind}:${i}:${level}`,
      siteId: site.id,
      kind,
      x: modelX + station.z * s,
      z: modelZ + station.z * c,
      heading: site.heading,
      barHeight: station.height,
      modelX,
      modelZ,
    }));
    return [{
      id: `${site.id}:${kind}:${i}`,
      siteId: site.id,
      kind,
      x: modelX,
      z: modelZ,
      heading: site.heading,
      modelX,
      modelZ,
    }];
  });
}

/** Přesné místo na nářadí, které si hráč plynule dojde zvolit; strana určuje bezpečný nástup. */
export function fitnessPlacement(
  equipment: FitnessEquipment, groundY: number,
  dims: Pick<AvatarDims, 'shoulderY' | 'upperArm' | 'forearm' | 'handLen'>,
  side: 1 | -1 = 1,
): FitnessPlacement {
  const pullup = equipment.kind === 'pullupBars';
  const barHeight = pullup ? equipment.barHeight ?? PULLUP_STATIONS[2].height : PARALLEL_BAR_HEIGHT;
  const reach = dims.shoulderY + dims.upperArm + dims.forearm + dims.handLen * 0.5;
  const lift = pullup ? Math.max(0, barHeight - reach + 0.02) : equipment.kind === 'parallelBars' ? 0.1 : 0;
  const heading = equipment.heading + (equipment.kind !== 'fitnessBench' && side < 0 ? Math.PI : 0);
  const x = equipment.x;
  const z = equipment.z + (pullup ? side * 0.18 : 0);
  const dx = equipment.x - x, dz = equipment.z - z;
  const gripZ = dx * Math.sin(heading) + dz * Math.cos(heading);
  return {
    x, y: groundY + lift, z, heading,
    poseRig: {
      barY: barHeight - lift,
      gripHalfWidth: pullup ? Math.max(0.2, dims.shoulderY * 0.15) : equipment.kind === 'parallelBars' ? 0.5 : undefined,
      gripZ,
      groundY: groundY - (groundY + lift),
      surfaceY: equipment.kind === 'fitnessBench' ? BENCH_SURFACE_Y : undefined,
    },
  };
}

export type { FitnessPoseRig };

export const avatarExerciseFor = (kind: FitnessEquipmentKind): 'pullup' | 'dip' | 'bench' =>
  kind === 'pullupBars' ? 'pullup' : kind === 'parallelBars' ? 'dip' : 'bench';

export const fitnessPromptFor = (kind: FitnessEquipmentKind): 'fitness.pullup' | 'fitness.dips' | 'fitness.bench' =>
  kind === 'pullupBars' ? 'fitness.pullup' : kind === 'parallelBars' ? 'fitness.dips' : 'fitness.bench';
