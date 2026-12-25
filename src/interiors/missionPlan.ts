// Vstup z jihu, po obou stranách chodby samostatný pokoj. Rozměry v metrech.
export const room = { x0: -6, x1: 6, z0: -4, z1: 4 };
export const spawn = { x: 0, z: 2.6 };
export const jamb = .75;
export const partitions = [-1.4, 1.4].flatMap(x => [
  { x0: x-.08, x1: x+.08, z0: room.z0, z1: -jamb },
  { x0: x-.08, x1: x+.08, z0: jamb, z1: room.z1 },
]);

/** Křídlo otevřené o 90° směrem do pokoje; stejný obrys pro kreslení i kolizi. */
export function leaf(side: number, open: boolean) {
  const x = side*1.4;
  return open
    ? { x0: Math.min(x,x+side*2*jamb), x1: Math.max(x,x+side*2*jamb), z0: -jamb, z1: -jamb+.06 }
    : { x0: x-.03, x1: x+.03, z0: -jamb, z1: jamb };
}
