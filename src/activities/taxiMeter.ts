import type { TaxiDemandProfile } from '../data/taxiStands';
import { modeRules, type GameMode } from '../core/gameMode';

// Cenový výměr hl. m. Prahy č. 3/2026, čl. II (Cenový věstník MF 106/2026).
export const TAXI = { start: 70, km: 42, minute: 7 } as const;

export interface MeterState { metres: number; wait: number; charge: number; rough: number; crash: boolean }

export class TaxiMeter {
  metres = 0;
  wait = 0;
  private charge: number = TAXI.start;
  private speed = 0;
  private braking = false;
  rough = 0;
  crash = false;

  constructor(saved?: MeterState) {
    // Po návratu vůz stojí. Předchozí rychlost by způsobila falešný náraz.
    if (saved) {
      this.metres = saved.metres; this.wait = saved.wait; this.charge = saved.charge;
      this.rough = saved.rough; this.crash = saved.crash;
    }
  }

  snapshot(): MeterState {
    const { metres, wait, charge, rough, crash } = this;
    return { metres, wait, charge, rough, crash };
  }

  sample(dt: number, metres: number, speed: number): void {
    if (dt <= 0) return;
    this.metres += metres;
    // Jednoduchý tarif: pod přepínací rychlostí čas, jinak dráha; nikdy obojí.
    const distance = metres * TAXI.km / 1000, time = dt * TAXI.minute / 60;
    if (time > distance) this.wait += dt;
    this.charge += Math.max(distance, time);
    const loss = this.speed - speed, braking = loss > 9 * dt;
    if (braking && !this.braking) this.rough++;
    // Náraz do pevné překážky: i při současné ruční a nožní brzdě je pokles skokový.
    if (loss > 2 + (16 + 3 * this.speed) * dt) this.crash = true;
    this.speed = speed;
    this.braking = braking;
  }
  get fare(): number { return Math.round(this.charge); }
}

export function estimateFare(metres: number): number { return Math.round(TAXI.start + metres * TAXI.km / 1000); }

/**
 * Hourly demand curve for rank dispatch. These are deterministic gameplay estimates, not measured municipal
 * counts: central tourist ranks peak in the daytime, rail ranks at commute times, and local ranks more gently.
 */
export function taxiDemandFactor(profile: TaxiDemandProfile, hour: number): number {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 0 && h < 5) return profile === 'local' ? 0.18 : 0.2;
  if (profile === 'rail') {
    if (h >= 6 && h <= 9) return 1.35;
    if (h >= 16 && h <= 20) return 1.45;
    if (h >= 10 && h <= 15) return 0.9;
    return 0.65;
  }
  if (profile === 'tourist') {
    if (h >= 10 && h <= 17) return 1.45;
    if (h >= 18 && h <= 21) return 1.1;
    if (h >= 6 && h <= 9) return 0.7;
    return 0.45;
  }
  if ((h >= 6 && h <= 9) || (h >= 16 && h <= 19)) return 1.25;
  if (h >= 10 && h <= 15) return 0.7;
  if (h >= 20 && h <= 23) return 0.55;
  return 0.4;
}

/** Odhad intervalu mezi odjezdy čekajících vozů (s); strop brání nekonečné frontě při nočním minimu. */
export function taxiQueueHeadway(ridesPerHour: number, profile: TaxiDemandProfile, hour: number, mode: GameMode = 'real-life'): number {
  if (!modeRules[mode].realTime) {
    // Arkádové režimy nezdržují hráče skutečnými minutami; jeden odjezd zabere nejvýš zhruba dvacet sekund.
    const factor = taxiDemandFactor(profile, hour);
    return Math.min(20, Math.max(6, Math.round(20 / Math.sqrt(Math.max(0.2, factor)))));
  }
  const rate = Math.max(0.1, ridesPerHour) * taxiDemandFactor(profile, hour);
  return Math.round(Math.max(90, Math.min(900, 3600 / rate * 0.45)));
}

/** Odhad celkového čekání do dalšího cestujícího podle fronty před vozem. */
export function taxiQueueWaitSeconds(ridesPerHour: number, profile: TaxiDemandProfile, hour: number, carsAhead: number, mode: GameMode = 'real-life'): number {
  return Math.ceil(taxiQueueHeadway(ridesPerHour, profile, hour, mode) * Math.max(0.5, Math.max(0, Math.floor(carsAhead))));
}

export function taxiRating(m: TaxiMeter, planned: number, late: boolean, agreed?: number) {
  const stars = Math.max(1, 5 - Number(late) - Number(m.metres > planned * 1.35 + 80)
    - Math.min(2, m.rough) - Number(m.crash));
  // Herní strop výplaty, nikoli zákonný paušál. Taxametr dál ukazuje skutečnou cenu.
  // Cenu sjednanou předem zajížďka ani čekání nezmění.
  const pay = agreed ?? Math.min(m.fare, estimateFare(planned) + 2 * TAXI.minute);
  return { stars, pay, tip: Math.round(pay * [0, 0, 0, 0.05, 0.10, 0.15][stars]) };
}
