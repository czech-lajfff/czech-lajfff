/** Spoluúčast na škodě sdíleného auta (#192); zdroj částek a odhad ceny opravy popisuje docs/PRESTUPKY.md. */
export const EXCESS_SMALL = 34_999, EXCESS_OTHER = 44_999;

export interface HiredCar {
  kind: string;
  owned: boolean;
  godSummoned: boolean;
  maintenance?: unknown;
  carSpec: { body: string } | null;
  damage: { strength: number };
}

/** Taxi, služební a pracovní vozy škodu účtují samy nebo vůbec; vlastní auto patří hráči. */
export function isHiredCar(v: HiredCar): boolean {
  return (v.kind === 'car' || v.kind === 'van') && !!v.carSpec && !v.owned && !v.godSummoned && !v.maintenance;
}

/** Odhad ceny opravy podle poškození 0–1, zaokrouhlený na stokoruny. */
export function repairCost(strength: number): number {
  if (!(strength > 0)) return 0;
  return Math.round((6000 + 90_000 * Math.min(1, strength)) / 100) * 100;
}

export function excessFor(v: HiredCar): number {
  const cap = v.carSpec?.body === 'hatchback' ? EXCESS_SMALL : EXCESS_OTHER;
  return Math.min(cap, repairCost(v.damage.strength));
}

/** Každé vozidlo doplatí jen škodu, která od minulého vrácení přibyla. */
export class RentalDamage {
  private readonly settled = new WeakMap<HiredCar, number>();

  /** Stav při převzetí: starší poškození nejde za hráčem. */
  hire(v: HiredCar): void {
    if (isHiredCar(v)) this.settled.set(v, excessFor(v));
  }

  /** Částka k úhradě při vrácení. */
  giveBack(v: HiredCar): number {
    if (!isHiredCar(v)) return 0;
    const due = excessFor(v), before = this.settled.get(v) ?? 0;
    if (due <= before) return 0;
    this.settled.set(v, due);
    return due - before;
  }
}
