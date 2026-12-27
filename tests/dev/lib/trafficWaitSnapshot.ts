import type { AiCar } from '../../../src/roads/trafficStore';

type WaitingCar = Pick<AiCar, 'id' | 'edge' | 's' | 'v' | 'wait' | 'hold' | 'boxBy'> & { route: { edge: number }[] };

/** Vůz může do konce měření odjet nebo změnit trasu. Zaznamenáme hodnoty při maximu čekání. */
export function waitSnapshot(car: WaitingCar, byId: ReadonlyMap<number, WaitingCar>) {
  const chain: number[][] = [], seen = new Set<number>();
  let c: WaitingCar | undefined = car;
  while (c && !seen.has(c.id)) {
    seen.add(c.id);
    chain.push([c.id, c.edge, +c.s.toFixed(1), +c.v.toFixed(1), +c.wait.toFixed(1), c.hold, c.boxBy, c.route[0]?.edge ?? -1]);
    c = c.boxBy ? byId.get(c.boxBy) : undefined;
  }
  return chain;
}
