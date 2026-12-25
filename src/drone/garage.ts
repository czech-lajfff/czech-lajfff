import type { DroneVector } from '../vehicles/droneModel';

/** Ceny jsou odhad: jednodenní ceník pražské půjčovny se nepodařilo ověřit (docs/DRONE.md). */
export const DRONE_PRICES = { rent: 990, buy: 19900, repair: 2500, loss: 5000 } as const;
export const DRONE_RENT_SECONDS = 86400;
export const DRONE_CHARGE_SECONDS = 70 * 60;
/** S menším nabitím dron nevzlétne. */
export const DRONE_MIN_CHARGE = 0.25;

export interface FpvSettings { acro: boolean; angle: number; fov: number; rate: number; expo: number }
export const FPV_DEFAULTS: Readonly<FpvSettings> = { acro: false, angle: 25, fov: 100, rate: 1, expo: 0.4 };
export interface DroneGarage {
  owned: boolean;
  /** konec půjčení v plynulém čase simulace (s) */
  rentUntil: number;
  packs: number[];
  chargedAt: number;
  broken: boolean;
  /** dron zůstal ležet mimo dosah hráče */
  parked: DroneVector | null;
  fpv: FpvSettings;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const within = (x: unknown, lo: number, hi: number, fallback: number) => finite(x) ? Math.max(lo, Math.min(hi, x)) : fallback;
const record = (x: unknown): Record<string, unknown> => x && typeof x === 'object' ? x as Record<string, unknown> : {};

/** Pole v uložené pozici je volitelné; poškozené hodnoty nahradí výchozí. */
export function readGarage(raw: unknown, now: number): DroneGarage {
  const r = record(raw), fpv = record(r.fpv), parked = record(r.parked);
  const packs = Array.isArray(r.packs) ? r.packs : [];
  return {
    owned: r.owned === true,
    rentUntil: finite(r.rentUntil) ? Math.min(r.rentUntil, now + DRONE_RENT_SECONDS) : 0,
    packs: [0, 1, 2].map(i => within(packs[i], 0, 1, 1)),
    chargedAt: finite(r.chargedAt) ? Math.min(r.chargedAt, now) : now,
    broken: r.broken === true,
    parked: finite(parked.x) && finite(parked.y) && finite(parked.z) ? { x: parked.x, y: parked.y, z: parked.z } : null,
    fpv: { acro: fpv.acro === true, angle: within(fpv.angle, 0, 45, FPV_DEFAULTS.angle), fov: within(fpv.fov, 70, 120, FPV_DEFAULTS.fov),
      rate: within(fpv.rate, 0.5, 1.5, FPV_DEFAULTS.rate), expo: within(fpv.expo, 0, 0.8, FPV_DEFAULTS.expo) },
  };
}

export const hasDrone = (g: DroneGarage, now: number): boolean => g.owned || g.rentUntil > now;

/** Dobije baterie podle uplynulého času; nabíječka má místo pro všechny tři. */
export function chargePacks(g: DroneGarage, now: number): void {
  const gain = Math.max(0, now - g.chargedAt) / DRONE_CHARGE_SECONDS;
  g.packs = g.packs.map(p => Math.min(1, p + gain));
  g.chargedAt = now;
}
export const bestPack = (g: DroneGarage): number => g.packs.indexOf(Math.max(...g.packs));

/** Vyúčtování po konci půjčení: co hráč nevrátil nebo rozbil, zaplatí z kauce. */
export function settleRent(g: DroneGarage, now: number): number {
  if (g.owned || !g.rentUntil || g.rentUntil > now) return 0;
  const fee = g.parked ? DRONE_PRICES.loss : g.broken ? DRONE_PRICES.repair : 0;
  g.rentUntil = 0; g.parked = null; g.broken = false;
  return fee;
}

/** Ztracený dron: vlastní je pryč, za půjčený se platí kauce. */
export function loseDrone(g: DroneGarage): number {
  const fee = g.owned ? 0 : DRONE_PRICES.loss;
  g.owned = false; g.rentUntil = 0; g.parked = null; g.broken = false;
  return fee;
}
