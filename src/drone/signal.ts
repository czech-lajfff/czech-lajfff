/** Herní odhad dosahu ovladače ve městě, ne údaj konkrétního výrobku. */
export const DRONE_SIGNAL = { clearRange: 3000, blockedRange: 900, weak: 0.3, lost: 0.04, smoothing: 0.8 } as const;

/** Síla signálu 0 až 1; zástavba mezi pilotem a dronem dosah zkracuje. */
export function droneSignal(distance: number, blocked: boolean): number {
  const d = Number.isFinite(distance) ? Math.max(0, distance) : Infinity;
  return Math.max(0, 1 - (d / (blocked ? DRONE_SIGNAL.blockedRange : DRONE_SIGNAL.clearRange)) ** 1.5);
}

/** Vyhlazení, aby průlet za jedním komínem spojení hned nepřerušil. */
export function smoothSignal(current: number, target: number, dt: number): number {
  return target + (current - target) * Math.exp(-Math.max(0, dt) / DRONE_SIGNAL.smoothing);
}
