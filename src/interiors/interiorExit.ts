import type { WorldStream } from '../world/WorldStream';
import { roadsNearDoor } from '../activities/doorRoads';
import { outsideRoad } from '../city/rainCover';
import type { Collision } from '../world/Collision';

type InteriorExitCollision = Pick<Collision, 'groundAt' | 'inside' | 'resolve' | 'blocksExit' | 'freeSpot'>;

export interface InteriorExitTarget { x: number; z: number; heightHint: number }
export interface InteriorExitSpot { x: number; z: number; heightHint?: number }

/**
 * Návrat z interiéru na místo původního vstupu. Nová překážka (zahrádka, mobiliář) se nejprve řeší
 * místní korekcí bez hledání jiných dveří; teprve když výsledek zůstane v kolizi nebo ve vodě, hledá se
 * volné místo na stejné výškové vrstvě: do 12 m bez zdi v cestě, potom i za ní do 40 m. Když není ani tam,
 * rozhodne nejbližší suché místo na povrchu, stejně jako u spawn bez výškové nápovědy.
 * Značka dveří smí ležet uvnitř obrysu domu (`keepInside`), uložená venkovní poloha ne.
 */
export function interiorExitSpot(collision: InteriorExitCollision, target: InteriorExitTarget, keepInside = true): InteriorExitSpot {
  const { x, z, heightHint } = target;
  const groundY = collision.groundAt(x, z, heightHint).y;
  const local = collision.resolve(x, z, 0.35, groundY);
  const localGround = collision.groundAt(local.x, local.z, heightHint);
  // Tolerance 1 mm: bod přesně v dotyku se stěnou nesmí kvůli zaokrouhlení spadnout do hledání.
  if ((keepInside || !collision.inside(local.x, local.z, localGround.y + 0.5)) && !localGround.water && Math.abs(localGround.y - groundY) <= 1.2
      && !collision.resolve(local.x, local.z, 0.349, localGround.y, 1.8).hit) return { x: local.x, z: local.z, heightHint };
  const from = { x, y: groundY, z };
  const search = (from0: number, maxD: number, step: number, through: boolean): InteriorExitSpot | null => {
    for (let d = from0; d <= maxD; d += step) {
      const n = Math.max(8, Math.round(d * 4));
      for (let i = 0; i < n; i++) {
        const a = 2 * Math.PI * i / n, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        const g = collision.groundAt(px, pz, heightHint);
        if (g.water || Math.abs(g.y - groundY) > 1.2 || collision.inside(px, pz, g.y + 0.5)) continue;
        if (collision.resolve(px, pz, 0.4, g.y, 1.8).hit) continue;
        if (!through && collision.blocksExit(from, { x: px, y: g.y, z: pz })) continue;
        return { x: px, z: pz, heightHint };
      }
    }
    return null;
  };
  return search(0.5, 12, 0.5, false) ?? search(0.5, 40, 1, true)
    // freeSpot měří povrch bez nápovědy, proto ji spawn nesmí dostat ani tady.
    ?? collision.freeSpot(x, z, 0.4, 160) ?? { x: local.x, z: local.z, heightHint };
}

/** Uložená poloha: beze změny, dokud v ní hráč může stát nebo plavat; z domu nebo překážky na nejbližší volné místo. */
export function loadedSpot(collision: InteriorExitCollision, x: number, z: number, heightHint = Infinity): InteriorExitSpot {
  const g = collision.groundAt(x, z, heightHint);
  const y = g.water ? g.level - 1 : g.y;
  if (!collision.inside(x, z, y + 0.5) && !collision.resolve(x, z, 0.3, y, 1.8).hit) return { x, z, heightHint };
  return interiorExitSpot(collision, { x, z, heightHint }, false);
}

/** Stejný bod jako při vstupu, dokud je bezpečný. Kraj vozovky může být těsně u fasády. */
export function streetExitSpot(collision: InteriorExitCollision, target: InteriorExitSpot,
  world: Pick<WorldStream, 'tilesNear'> | undefined, door: { x: number; z: number } = target): InteriorExitSpot {
  const { x, z, heightHint } = target;
  const at = heightHint === undefined ? { x, z } : interiorExitSpot(collision, { x, z, heightHint });
  if (!world) return at;
  const roads = roadsNearDoor(world.tilesNear(door.x, door.z, 25), door, 4);
  const offRoad = (p: { x: number; z: number }) => roads.every(r => outsideRoad(p, r.p, r.w / 2));
  const local = collision.groundAt(at.x, at.z, at.heightHint);
  if (Math.hypot(at.x - door.x, at.z - door.z) <= 3 && !local.water && offRoad(at) && !collision.inside(at.x, at.z, local.y + .5)
      && !collision.resolve(at.x, at.z, .35, local.y).hit) return at;

  const origin = { x, z, y: collision.groundAt(x, z, heightHint).y };
  // Stisk E může být až 2,2 m od dveří. Hledáme kolem dveří, průchod ověřujeme od hráče.
  for (let ring = 0; ring <= 30; ring++) {
    const radius = ring / 10, count = ring === 0 ? 1 : Math.max(12, Math.ceil(radius * 40));
    for (let i = 0; i < count; i++) {
      const angle = i * 2 * Math.PI / count;
      const p = { x: door.x + radius * Math.cos(angle), z: door.z + radius * Math.sin(angle) };
      if (!offRoad(p)) continue;
      const ground = collision.groundAt(p.x, p.z, origin.y);
      if (ground.water || Math.abs(ground.y - origin.y) > 1.2 || collision.inside(p.x, p.z, ground.y + .5) || collision.inside(p.x, p.z, ground.y + .4)
        || collision.resolve(p.x, p.z, .35, ground.y).hit || collision.blocksExit(origin, { ...p, y: ground.y })) continue;
      return { ...p, heightHint: ground.y };
    }
  }
  return at;
}
