// Nezaměřená niveleta. Vnitřní část je sečnou ústí; krátké kubické přechody
// u konců zachovají přesnou výšku i tečnu povrchového nájezdu bez překmitu
// dlouhého Hermitova oblouku přes celý kopec. g0,g1 jsou sklony (m/m).
export function profileHeight({ s0, s1, y0, y1, g0, g1 }, station) {
  const len = s1 - s0,
    s = Math.min(len, Math.max(0, station - s0)),
    slope = (y1 - y0) / len;
  const blend = Math.min(8, len / 2);
  let y = y0 + s * slope;
  if (s < blend) y += ((g0 ?? slope) - slope) * s * (1 - s / blend) ** 2;
  if (len - s < blend) y += ((g1 ?? slope) - slope) * (s - len) * (1 - (len - s) / blend) ** 2;
  return y;
}
