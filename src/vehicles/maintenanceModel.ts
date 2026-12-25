import { appendBatchWheels } from './carGeometry';
import { ColorGeo } from './colorGeo';
import type { MaintenanceKind } from '../activities/maintenanceLogic';

export const MAINTENANCE_COLOR = '#ed861f';
export const MAINTENANCE_WHEEL_RADIUS = 0.34;
export const maintenanceLights = {
  head: [[-0.72, 0.88, 2.305], [0.72, 0.88, 2.305]],
  tail: [[-0.74, 0.65, -2.46], [0.74, 0.65, -2.46]],
} as const;

/** nástavba a rám z místa řidiče začínají až za zadní stěnou kabiny (`cockpitGeometry` dodávky) */
export const CAB_REAR = -0.6;

/**
 * Jediná indexovaná geometrie na konfiguraci a LOD, +z je vpřed. Bez polepů a log.
 * `inside`: vůz z místa řidiče. Vnější kabina má neprůhledná skla a uvnitř ji nahrazuje model kabiny s volantem,
 * proto chybí a nic z nástavby nezasahuje před `CAB_REAR`.
 */
export function maintenanceGeometry(kind: MaintenanceKind, lod: 0 | 1, wheelSegments?: number, inside = false) {
  const g = new ColorGeo(), cab = MAINTENANCE_COLOR, dark = '#273137', glass = '#293f47';
  // kvádr podél vozu od `back` po `front`
  const along = (w: number, h: number, back: number, front: number, y: number, color: string) => {
    if (inside) front = Math.min(front, CAB_REAR);
    g.box(w, h, front - back, 0, y, (front + back) / 2, color);
  };
  along(1.45, 0.33, -2.35, 2.35, 0.58, dark);
  if (!inside) g.box(1.86, 0.72, 1.65, 0, 0.98, 1.46, cab)
    .box(1.76, 0.60, 1.56, 0, 1.64, 1.46, cab)
    .box(1.6, 0.42, 0.04, 0, 1.65, 2.25, glass, -0.07)
    .box(0.24, 0.12, 0.20, 0, 2.01, 1.54, '#fcc329');
  g.box(1.88, 0.19, 0.18, 0, 0.61, 2.32, dark)
    .box(1.92, 0.18, 0.15, 0, 0.62, -2.35, dark);
  for (const x of [-1, 1]) {
    if (!inside) g.box(0.028, 0.42, 1.02, x * 0.887, 1.65, 1.55, glass);
    g.box(0.24, 0.12, 0.03, x * 0.72, 0.88, 2.29, '#ffefbe')
      .box(0.2, 0.12, 0.04, x * 0.74, 0.65, -2.44, '#a62617');
    if (!lod && !inside) g.box(0.15, 0.27, 0.12, x * 1.01, 1.65, 1.98, dark);
  }
  if (kind === 'sweep') {
    along(1.72, 0.98, -2.17, 0.53, 1.34, '#ece5d1');
    along(1.55, 0.22, -2.13, 0.45, 1.94, '#d2cabe');
    g.box(1.4, 0.22, 0.56, 0, 0.25, -0.57, dark);
    for (const x of [-0.86, 0.86])
      g.cyl(0.39, 0.15, lod ? 8 : 14, x, 0.19, 0.44, '#4e3827', 'y', 0.31);
    if (!lod && !inside) g.bar([0.72, 1.2, -0.68], [0.85, 0.29, 0.44], 0.14, dark);
  } else if (kind === 'water') {
    const front = inside ? CAB_REAR : 0.565, sides = lod ? 10 : 16;
    g.cyl(0.83, front + 2.285, sides, 0, 1.48, (front - 2.285) / 2, '#d1dce0', 'z')
      .cyl(0.856, 0.12, sides, 0, 1.48, -1.57, dark, 'z');
    if (!inside) g.cyl(0.856, 0.12, sides, 0, 1.48, -0.12, dark, 'z');
    g.box(2.07, 0.12, 0.15, 0, 0.45, 2.48, '#476477');
    if (!lod) for (const x of [-0.9, -0.45, 0, 0.45, 0.9]) g.box(0.13, 0.09, 0.12, x, 0.43, 2.59, '#dfba76');
  } else {
    const rect = (w: number, a: number, b: number) => [[-w, a], [w, a], [w, b], [-w, b]] as const;
    g.loft(rect(0.46, -1.96, inside ? CAB_REAR : 0.22), 0.82, rect(0.92, -2.36, inside ? CAB_REAR : 0.58), 1.86, cab);
    along(1.83, 0.13, -2.38, 0.6, 1.93, '#596573');
    g.box(0.33, 0.54, 0.22, 0, 0.83, -2.38, dark)
      .cyl(0.32, 0.1, 8, 0, 0.47, -2.52, '#cca05b');
    // závěs radlice; radlice sama je zvlášť (bladeGeometry), aby se dala spustit
    if (kind === 'plough') g.box(0.9, 0.3, 0.12, 0, 0.5, 2.42, dark);
  }
  return appendBatchWheels(g, lod, MAINTENANCE_WHEEL_RADIUS,
    [-0.82, 0.82].flatMap(x => [[x, 1.55, 0.24], [x, -1.55, 0.24]]), undefined, wheelSegments);
}

/** střed radlice před středem vozu (m) a její půlšířka napříč */
export const BLADE_AHEAD = 2.8, BLADE_HALF = 1.12;
/** Radlice: počátek uprostřed spodní hrany, natočená tak, aby hrnula sníh doprava ke kraji. */
export function bladeGeometry(lod: 0 | 1) {
  const g = new ColorGeo(), yaw = -0.24;
  g.box(2.3, 0.5, 0.07, 0, 0.37, 0, '#db531f', -0.25, yaw)
    .box(2.3, 0.14, 0.05, 0, 0.09, 0.05, '#273137', -0.12, yaw)
    .box(2.3, 0.1, 0.12, 0, 0.62, -0.02, '#c14618', 0.35, yaw);
  for (const x of [-0.42, 0.42]) g.bar([x, 0.3, x * 0.24 - 0.04], [x * 0.8, 0.34, -0.4], 0.08, '#273137');
  if (!lod) for (const x of [-1.05, 1.05]) g.bar([x, 0.6, x * 0.24], [x, 1.05, x * 0.24], 0.035, '#f3e5d1');
  const geo = appendBatchWheels(g, lod, MAINTENANCE_WHEEL_RADIUS, []);
  geo.computeBoundingBox();
  return geo.translate(0, -geo.boundingBox!.min.y, 0);
}
