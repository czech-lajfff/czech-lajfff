import { barrandovDown, barrandovUp, barrandovWalk } from './iprBarrandov';

// Pokračování os po navazujících cestách. Výšky mezi krajními body
// měření a ulicí interpolujeme po délce osy, nikoli podle dna rokle.
export function barrandovApproach(id: number, p: number[]) {
  if (id === 59450699 && p.length === 30) {
    p.unshift(-1924.9,5770, -1906.1,5768.8, -1888.4,5767.2, -1869.9,5765.3, -1851.3,5762.8);
    return { start: 5, profile: barrandovDown.slice(0, 15) };
  }
  if (id === 753289522 && p.length === 36) {
    p.push(-1847.6,5750.6, -1864.6,5753.1, -1872.8,5754.1, -1881.8,5755.1, -1900.2,5756.8);
    return { start: 0, profile: barrandovUp };
  }
  if (id === 926289793 && p.length === 28) {
    p.push(-1854.9,5746.1);
    return { start: 1, profile: barrandovWalk };
  }
}

export function fitBarrandov(a: NonNullable<ReturnType<typeof barrandovApproach>>, heights: number[], s: ArrayLike<number>, ground: number[]) {
  const end = a.start + a.profile.length - 1, last = heights.length - 1;
  for (let i = a.start; i <= end; i++) heights[i] = a.profile[i - a.start];
  for (const [from, to] of [[a.start, 0], [end, last]]) {
    if (from === to) continue;
    const slope = (ground[to] + 0.02 - heights[from]) / (s[to] - s[from]);
    for (let i = from; i !== to;) {
      i += Math.sign(to - from);
      heights[i] = heights[from] + slope * (s[i] - s[from]);
    }
  }
}

// Chodník 926293978 začíná na mostovce a pokračuje po ní až k opěře.
// Pěšina pod mostem je v místě společného čela přes osm metrů stranou.
export function onBarrandovWalk(x: number, z: number) {
  if (x < -1855 || x > -1836.7) return false;
  return Math.abs(z - (5743.4 - (x + 1836.8) * 2.7 / 18.1)) <= 1.25;
}
