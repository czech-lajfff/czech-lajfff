import { appendBatchWheels } from './carGeometry';
import { ColorGeo } from './colorGeo';
import { PAINT_KEY } from './carSpecs';

export const TOW_WHEEL_RADIUS = 0.4, TOW_WHEEL_Y = 0.41;
/** přední a zadní náprava (z) */
export const TOW_AXLES = [1.42, -3.27] as const;
export const towLights = {
  head: [[-0.80, 1, 2.398], [0.80, 1, 2.398]],
  tail: [[-0.93, 0.59, -5.025], [0.93, 0.59, -5.025]],
} as const;

/** Rozměry jsou herní, bez konkrétního výrobce. +Z je předek kabiny, osa plošiny je v počátku. */
export function towChassis(detail: boolean) {
  const g = new ColorGeo();
  const trim = '#292e33', glass = '#2c4958', steel = '#424951';
  g.box(1.38, 0.34, 7.08, 0, 0.59, -1.32, steel)
    .box(2.18, 0.55, 2.45, 0, 1.01, 1.13, PAINT_KEY)
    .loft([[-1.08, 0.07], [1.08, 0.07], [1.08, 2.18], [-1.08, 2.18]], 1.28,
      [[-0.98, 0.12], [0.98, 0.12], [0.98, 1.78], [-0.98, 1.78]], 2.37, PAINT_KEY)
    .box(1.93, 0.72, 0.035, 0, 1.815, 1.985, glass, -0.351)
    .box(2.24, 0.19, 0.16, 0, 0.76, 2.43, trim)
    .box(2.34, 0.17, 0.19, 0, 0.56, -4.89, trim)
    .box(0.98, 0.19, 0.04, 0, 0.99, 2.363, trim)
    .box(1.25, 0.075, 0.24, 0, 2.42, 0.73, trim)
    .box(1.18, 0.105, 0.20, 0, 2.50, 0.73, '#ffb530');
  for (const side of [-1, 1]) {
    g.box(0.043, 0.69, 1.36, side * 1.038, 1.84, 0.98, glass, 0, 0, -side * 0.091)
      .box(0.42, 0.21, 0.055, side * 0.80, 1.00, 2.37, '#ebf2ed')
      .box(0.32, 0.13, 0.05, side * 0.93, 0.59, -5.0, '#ab2f29');
    if (detail) g.box(0.11, 0.30, 0.19, side * 1.22, 1.77, 1.75, trim)
      .box(0.24, 0.047, 0.06, side * 1.14, 1.69, 1.75, trim)
      .box(0.026, 0.06, 0.16, side * 1.095, 1.22, 0.55, trim)
      .box(0.23, 0.10, 0.73, side * 1.01, 0.61, 0.17, steel);
  }
  return appendBatchWheels(g, detail ? 0 : 1, TOW_WHEEL_RADIUS,
    [-0.91, 0.91].flatMap(x => [[x, TOW_AXLES[0], 0.27], [x, TOW_AXLES[1], 0.36]]), TOW_WHEEL_Y);
}

export function towDeck(detail: boolean) {
  const g = new ColorGeo();
  g.box(2.32, 0.10, 5.2, 0, -0.06, -2.60, '#4e555c')
    .box(2.29, 0.37, 0.075, 0, 0.18, -0.03, '#67727a')
    .box(0.48, 0.22, 0.29, 0, 0.12, -0.18, '#2c3238');
  for (const s of [-1, 1]) {
    g.box(0.67, 0.03, 5.16, s * 0.72, -0.008, -2.6, '#858d92')
      .box(0.05, 0.115, 5.12, s * 1.14, 0.016, -2.6, '#626c75');
    if (detail) for (let i = 0; i < 10; i++) {
      g.box(0.60, 0.008, 0.022, s * 0.72, 0.01, -0.38 - i * 0.49, '#535e66');
    }
  }
  for (let i = 0; i < 7; i++) {
    g.box(0.23, 0.073, 0.027, (i - 3) * 0.25, -0.055, -5.21, i % 2 ? '#333840' : '#e5a436');
  }
  return g.build();
}
