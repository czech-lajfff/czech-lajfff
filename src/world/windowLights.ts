// Rozsvícená okna podle hodiny: večer svítí skoro polovina oken, po půlnoci jen málo, ráno před svítáním zase
// přibývají. Výlohy v přízemí svítí večer, v noci (22–6 h) jen výjimečně. Čistá logika pro shader budov.

/** podíl rozsvícených oken v patrech (0–1) v hodině h (0–24, desetinná) */
export function windowLitShare(h: number): number {
  const k: [number, number][] = [[0, 0.22], [1, 0.14], [3, 0.08], [5, 0.1], [6.5, 0.3], [8, 0.2], [16, 0.4], [18, 0.5], [21, 0.48], [23, 0.32], [24, 0.22]];
  const x = ((h % 24) + 24) % 24;
  for (let i = 1; i < k.length; i++) {
    if (x <= k[i][0]) { const [x0, y0] = k[i - 1], [x1, y1] = k[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
  }
  return k[k.length - 1][1];
}

/** podíl rozsvícených výloh v přízemí (obchody, kavárny): večer do 22 h, v noci jen pár (bary, večerky) */
export function shopLitShare(h: number): number {
  const x = ((h % 24) + 24) % 24;
  if (x >= 7 && x < 21) return 0.55;
  if (x >= 21 && x < 22.5) return 0.55 - (x - 21) / 1.5 * 0.43;
  if (x >= 6 && x < 7) return 0.12 + (x - 6) * 0.43;
  return 0.12;
}
