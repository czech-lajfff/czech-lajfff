// Modelový provoz, nikoliv živý jízdní řád: viz docs/visuals/parniky.md.
export type CruiseKind = 'vysehrad' | 'vltava' | 'modern';

export const CRUISE_SPEED = { vysehrad: 0, vltava: 2.4, modern: 2.8 } as const;

export function cruiseUnderway(kind: CruiseKind, date: Date, seconds: number): boolean {
  const hour = seconds / 3600;
  if (kind === 'modern') return hour >= 10 && hour < 21;
  if (kind === 'vysehrad') return false; // plovoucí muzeum
  const month = date.getMonth() + 1;
  const day = date.getDate(), weekday = date.getDay();
  // Výletní nasazení na Slapy, nikoliv každodenní provoz. Sezóna po vzoru 2026,
  // kdy byl parník v polovině září odstaven; není to předpověď vypravení v dalších letech.
  return (weekday === 0 || weekday === 6) && month >= 5 && (month <= 8 || (month === 9 && day <= 15))
    && hour >= 8.5 && hour < 18;
}

/** Kladná jízda vpřed (+Z): dolní část kolesa jde proti směru jízdy. */
export function paddleAngle(sailed: number, radius: number): number {
  return (sailed / radius) % (2 * Math.PI);
}
