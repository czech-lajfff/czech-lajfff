/** Lamp placement for the three bridges; matrix and collision calculations are pure logic. */
export type BridgeLampDesign = 'cech' | 'legii' | 'manes';

export interface BridgeLampAnchor {
  design: BridgeLampDesign;
  x: number;
  z: number;
  y: number;
  yaw: number;
  /** Light-source height above the base; StreetLamps draws only light for records with `head`. */
  head: number;
}

export interface BridgeLampInput { x: number; z: number; y: number; yaw?: number; head?: number; design?: 'cech' | 'legii' }

export interface BridgeCollisionWall { ax: number; az: number; bx: number; bz: number; base: number; top: number }

/** Uses verified OSM lamp anchors for Čechův and Legií and pier-axis anchors for Mánesův. */
export function bridgeLampAnchors(historic: readonly BridgeLampInput[], manes: readonly BridgeLampInput[]): BridgeLampAnchor[] {
  return [
    ...historic.map((p) => ({
      design: p.design ?? 'legii',
      x: p.x, z: p.z, y: p.y, yaw: p.yaw ?? 0,
      head: p.head ?? (p.design === 'cech' ? 5.05 : 8.65),
    })),
    ...manes.map((p) => ({ design: 'manes' as const, x: p.x, z: p.z, y: p.y, yaw: p.yaw ?? 0, head: p.head ?? 5.25 })),
  ];
}

/** Square narrow-base footprint in world coordinates, rotated with its lamp. */
export function bridgeLampFootprint(p: Pick<BridgeLampAnchor, 'x' | 'z' | 'yaw'>, half = 0.26): [number, number][] {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [
    p.x + half * (u * c + v * s),
    p.z + half * (-u * s + v * c),
  ]);
}

/** Low collision bumper around the lamp plinth; it blocks the base but leaves the post walkable around. */
export function bridgeLampCollision(p: Pick<BridgeLampAnchor, 'x' | 'z' | 'y' | 'yaw'>, half = 0.26, height = 1.35): BridgeCollisionWall[] {
  const corners = bridgeLampFootprint(p, half);
  return corners.map(([ax, az], i) => {
    const [bx, bz] = corners[(i + 1) % corners.length];
    return { ax, az, bx, bz, base: p.y - 0.08, top: p.y + height };
  });
}
