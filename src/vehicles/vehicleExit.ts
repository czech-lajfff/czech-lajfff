import type { Bore } from '../roads/tunnels';
import type { Collision } from '../world/Collision';

type ExitCollision = Pick<Collision, 'groundAt' | 'inside' | 'resolve' | 'blocksExit'>;
interface Position { x: number; y: number; z: number }

/** V letu může vzniknout samostatná nabídka seskoku, běžný výstup až na zemi. */
export function canOfferVehicleExit(v: { kind: string; airborne: boolean; controlsLocked: boolean }, ride: boolean): boolean {
  return !ride && !v.controlsLocked && !(v.kind === 'plane' && v.airborne);
}

/** Hledá místo vedle vozidla na jeho výškové úrovni, ne na jiné vrstvě mostu nebo nábřeží. */
export function vehicleExit(collision: ExitCollision, pos: Position, heading: number, radius: number, boat: boolean, bore?: Bore) {
  const offset = radius + 1;
  if (bore) {
    // Výstup i uložení směny hledají stejný bod uvnitř tunelu. Nikdy nezkoušet povrch nad ním.
    const dx = Math.cos(heading) * offset, dz = -Math.sin(heading) * offset;
    for (const sign of [1, -1]) {
      const side = bore.contact(pos.x + sign * dx, pos.z + sign * dz, 0.4);
      if (side && !side.hit) return { x: side.x, z: side.z, yHint: side.y, swim: false };
    }
    return null;
  }
  const from = { x: pos.x, y: pos.y - (boat ? 1 : 0), z: pos.z };
  const search = (escape = false) => {
    const at = (x: number, z: number, swim = false) => {
      const g = collision.groundAt(x, z, pos.y);
      const y = swim ? g.level - 1 : g.y;
      if (g.water !== swim || Math.abs((swim ? g.level : y) - pos.y) > 1.2) return null;
      if (collision.inside(x, z, y + 0.5) || collision.resolve(x, z, 0.4, y, 1.8).hit) return null;
      if (!escape && collision.blocksExit(from, { x, y, z })) return null;
      return { x, yHint: pos.y, z, swim };
    };
    const x = Math.cos(heading) * offset, z = -Math.sin(heading) * offset;
    const side = at(pos.x + x, pos.z + z) ?? at(pos.x - x, pos.z - z);
    if (side) return side;
    // U vody nejdřív zkus molo nebo blízký břeh; u velké haly zachovej únik i dál od vozu.
    for (let d = offset; d <= (boat ? 12 : 120); d += 2) {
      const n = Math.max(8, Math.round(d * 1.5));
      for (let i = 0; i < n; i++) {
        const a = heading + 2 * Math.PI * i / n;
        const spot = at(pos.x + Math.cos(a) * d, pos.z - Math.sin(a) * d);
        if (spot) return spot;
      }
    }
    // Vůz může stát v těsné uličce či na malém dvoře, kde je standardní odstup už za zdí;
    // teprve po neúspěchu vnějších kruhů zkus místo blíž k voze (stále mimo kolizi postavy).
    for (let d = offset - 0.25; d >= Math.max(0.5, radius * 0.5); d -= 0.25) {
      const n = Math.max(8, Math.round(d * 1.5));
      for (let i = 0; i < n; i++) {
        const a = heading + 2 * Math.PI * i / n;
        const spot = at(pos.x + Math.cos(a) * d, pos.z - Math.sin(a) * d);
        if (spot) return spot;
      }
    }
    if (boat) return at(pos.x + x, pos.z + z, true) ?? at(pos.x - x, pos.z - z, true);
    return null;
  };
  // Pokud vůz už stojí uvnitř obrysu (např. po teleportu), může chybět přímá cesta ven.
  // Teprve tehdy použij nouzové přemístění na volné místo na stejné výškové vrstvě.
  return search() ?? (collision.inside(from.x, from.z, from.y + 0.5) ? search(true) : null);
}

/**
 * Kde uložit hráče, který právě řídí vlastní auto: vedle něj, jako po výstupu. Vůz se ukládá tam, kam dojel;
 * bez tohohle by se po načtení objevil hráč na místě nástupu a auto zůstalo daleko od něj.
 */
export function drivenSaveSpot(collision: ExitCollision, v: { owned?: boolean; pos: Position; heading: number; spec: { radius: number } } | null | undefined) {
  if (!v?.owned) return;
  const p = vehicleExit(collision, v.pos, v.heading, v.spec.radius, false);
  return p && !p.swim ? { x: p.x, y: p.yHint, z: p.z, heading: v.heading } : undefined;
}

/** Kam po havárii letadla: do vody pod ním, jinak na nejbližší volnou zem (ne do domu, do kterého narazilo). */
export function planeCrashSpot(collision: Pick<Collision, 'groundAt' | 'inside' | 'resolve' | 'freeSpot'>, x: number, z: number) {
  const g = collision.groundAt(x, z, 1e9), y = g.level - 1;
  if (g.water && !collision.inside(x, z, y + 0.5) && !collision.resolve(x, z, 0.4, y, 1.8).hit) return { x, z, swimY: y };
  const free = collision.freeSpot(x, z, 0.4, 160);
  return { x: free?.x ?? x, z: free?.z ?? z, swimY: undefined };
}
