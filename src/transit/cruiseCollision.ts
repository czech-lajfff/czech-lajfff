import type { Seg } from '../world/Collision';

interface HullSize { length: number; beam: number; overallBeam?: number; wheel?: number }

/** Uzavřený obrys boku, zúžených konců a případných kolesnic. Lokální +Z míří k přídi. */
export function cruiseOutline({ length, beam, overallBeam, wheel }: HullSize): [number, number][] {
  const b = beam * .51, l = length / 2;
  const side: [number, number][] = [[b * (wheel ? .14 : .58), -l], [b * .8, -.86 * l], [b, -.41 * l]];
  if (overallBeam && wheel) {
    const w = overallBeam / 2, z = 2.2 * wheel;
    side.push([b, -z], [w, -z], [w, z], [b, z]);
  }
  side.push([b, .51 * l], [b * .8, .73 * l], [b * .45, .9 * l], [b * .01, l]);
  return side.concat(side.map(([x, z]): [number, number] => [-x, z]).reverse());
}

/** Stejná transformace jako u modelu, nezávislá na kameře. */
export function cruiseSegments(outline: readonly [number, number][], x: number, y: number, z: number, heading: number): Seg[] {
  const c = Math.cos(heading), s = Math.sin(heading);
  const pts = outline.map(([u, v]) => [x + c * u + s * v, z - s * u + c * v]);
  // Od ponoru až po zábradlí: zastaví člun i postavu ve výšce paluby.
  return pts.map(([ax, az], i) => {
    const [bx, bz] = pts[(i + 1) % pts.length];
    return { ax, az, bx, bz, base: y - .65, top: y + 2.4, id: -1 };
  });
}
