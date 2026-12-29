import type { Collision } from '../world/Collision';

/** V klínu na zlomu horní mostovky vidí starší verze bez výškového vodítka jen spodní cestu.
 * Uložíme nejbližší volný bod téže desky, který obě verze přečtou stejně. */
export function bridgeSaveSpot<T extends { x: number; y: number; z: number }>(collision: Collision, spot: T): T {
  const { x, y, z } = spot;
  const legacy = collision.bridges.deckAt(x, z);
  if (legacy === null || y - legacy <= 1.2) return spot;
  const ground = collision.groundAt(x, z, y);
  if (!ground.bridge || Math.abs(ground.y - y) > .3 || ground.y - legacy <= 1.2) return spot;
  for (let ring = 1; ring <= 12; ring++) {
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      const px = x + Math.cos(angle) * ring / 10, pz = z + Math.sin(angle) * ring / 10;
      const deck = collision.bridges.deckAt(px, pz);
      if (deck === null || Math.abs(deck - ground.y) > .3) continue;
      const g = collision.groundAt(px, pz, y);
      if (!g.bridge || Math.abs(g.y - deck) > .01 || collision.inside(px, pz, g.y + .5)
          || collision.resolve(px, pz, .35, g.y).hit || collision.blocksExit(spot, { x: px, y: g.y, z: pz })) continue;
      return { ...spot, x: px, z: pz };
    }
  }
  return spot;
}
