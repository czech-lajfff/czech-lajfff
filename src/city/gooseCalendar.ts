// Jediný krátký průlet za vybraný den. Okna a směry viz docs/FAUNA.md.
// Výsledek je podepsaná vzdálenost podél trasy od středu města (metry).
export function goosePass(month: number, day: number, seconds: number): number | null {
  const spring = (month === 1 && day >= 20) || month === 2;
  const autumn = (month === 9 && day >= 15) || month === 10;
  if ((!spring && !autumn) || day % 4 !== 1) return null;
  const noon = (10 * 60 + (day * 17) % 240) * 60;
  const elapsed = seconds - noon;
  return Math.abs(elapsed) <= 360 ? elapsed * 16 : null;
}
