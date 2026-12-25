// Půdorysy (OSM) a výšky střech (IPR 3D) staveb Josefova. Osy podle rámců v landmarkRules.ts, výšky jsou světové (`datum: 0`).
// Každá hmota je obrys a roviny střechy; povrch je dolní obálka rovin, takže valby, štíty i pulty vzniknou samy a stěna vždy
// končí přesně u krytiny. Úžlabí mezi křídly dělá průnik dvou hmot.
export type P3 = [number, number, number];
/** rovina střechy: okap mezi body a–b, jeho výška a stoupání směrem dovnitř (0 = plochá střecha) */
export type Plane = readonly [ax: number, az: number, bx: number, bz: number, y: number, slope: number];
export interface Mass { p: readonly number[]; roof: readonly Plane[] }
export interface Edge { a: [number, number]; b: [number, number]; n: [number, number]; len: number; top: [number, number][] }

const centre = (p: readonly number[]): [number, number] => {
  let x = 0, z = 0;
  for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
  return [2 * x / p.length, 2 * z / p.length];
};
/** výška každé roviny jako lineární funkce y = c0 + cx·x + cz·z */
function linear(m: Mass): [number, number, number][] {
  const [mx, mz] = centre(m.p);
  return m.roof.map(([ax, az, bx, bz, y, s]) => {
    const l = Math.hypot(bx - ax, bz - az); let nx = -(bz - az) / l, nz = (bx - ax) / l;
    if ((mx - ax) * nx + (mz - az) * nz < 0) { nx = -nx; nz = -nz; }
    return [y - s * (ax * nx + az * nz), s * nx, s * nz];
  });
}
const value = ([c, x, z]: readonly number[], px: number, pz: number): number => c + x * px + z * pz;
export function roofAt(m: Mass, x: number, z: number): number { return Math.min(...linear(m).map((f) => value(f, x, z))); }

/** plochy krytiny; `p` může být obrys s přesahem */
export function facets(m: Mass, p: readonly number[] = m.p): P3[][] {
  const fs = linear(m), out: P3[][] = [];
  fs.forEach((f, i) => {
    let ring: [number, number][] = Array.from({ length: p.length / 2 }, (_, k) => [p[2 * k], p[2 * k + 1]]);
    fs.forEach((g, j) => {
      if (i === j || !ring.length) return;
      const d = ([x, z]: [number, number]) => value(f, x, z) - value(g, x, z), next: [number, number][] = [];
      ring.forEach((a, k) => {
        const b = ring[(k + 1) % ring.length], u = d(a), v = d(b);
        if (u <= 1e-6) next.push(a);
        if ((u < -1e-6 && v > 1e-6) || (u > 1e-6 && v < -1e-6)) { const t = u / (u - v); next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      });
      ring = next;
    });
    if (ring.length > 2) out.push(ring.map(([x, z]) => [x, value(f, x, z), z]));
  });
  return out;
}

/** hrany obrysu s vnější normálou a lomenou čarou horního okraje stěny ([vzdálenost od a, výška]) */
export function edges(m: Mass): Edge[] {
  const fs = linear(m), n = m.p.length / 2, h = (x: number, z: number) => Math.min(...fs.map((f) => value(f, x, z)));
  let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += m.p[2 * i] * m.p[2 * j + 1] - m.p[2 * j] * m.p[2 * i + 1]; }
  const s = Math.sign(area) || 1;
  return Array.from({ length: n }, (_, i) => {
    const j = (i + 1) % n, a: [number, number] = [m.p[2 * i], m.p[2 * i + 1]], b: [number, number] = [m.p[2 * j], m.p[2 * j + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = (t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ts = [0, 1];
    for (let u = 0; u < fs.length; u++) for (let v = u + 1; v < fs.length; v++) {
      const d0 = value(fs[u], ...a) - value(fs[v], ...a), d1 = value(fs[u], ...b) - value(fs[v], ...b); if (d0 * d1 >= 0) continue;
      const t = d0 / (d0 - d1), q = at(t); if (t > 0.01 && t < 0.99 && Math.abs(value(fs[u], ...q) - h(...q)) < 1e-6) ts.push(t);
    }
    return { a, b, len, n: [s * (b[1] - a[1]) / len, -s * (b[0] - a[0]) / len], top: [...new Set(ts)].sort((x, y) => x - y).map((t) => [t * len, h(...at(t))]) };
  });
}

/** Pinkasova synagoga: hlavní loď a křídlo k Široké, obě se sedlovou střechou a štíty. */
export const PINKAS = {
  nave: { p: [-10.95, -10.85, 9.45, -8.9, 9.6, -6.9, 9.1, 5.1, -11, 3.4], roof: [[-10.95, -10.85, 9.45, -8.9, 12.2, 0.92], [9.1, 5.1, -11, 3.4, 12.4, 0.56]] },
  wing: { p: [-10.95, -5.2, -4.8, -5.0, -0.9, 3.4, -1.8, 11.2, -10.9, 11.2], roof: [[-10.95, -5.2, -10.9, 11.2, 12.4, 1.06], [-0.35, -5, -1.8, 11.2, 12.4, 1.2]] },
} satisfies Record<string, Mass>;

/** Klausová synagoga: vysoká síň, užší západní křídlo a nízká předsíň pod pultem. */
export const KLAUS = {
  hall: { p: [10.8, -2, -9, -3.2, -9.8, 7.7, 10, 9], roof: [[10.8, -2, -9, -3.2, 17.3, 0.85], [-9.8, 7.7, 10, 9, 17.3, 0.85]] },
  west: { p: [-13.6, -7.9, -8.8, -7.5, -9.8, 6.5, -14.6, 6.2], roof: [[-13.6, -7.9, -14.6, 6.2, 17.9, 0.62], [-14.6, 6.2, -9.8, 6.5, 17.9, 0.72]] },
  porch: { p: [-9, -3.2, -8.8, -8.8, 14, -7.6, 14.4, -1.8], roof: [[-8.8, -8.8, 14, -7.6, 12, 0.52]] },
} satisfies Record<string, Mass>;

/** Maiselova synagoga: trojlodí pod jednou střechou, dvě schodišťová křídla po stranách západního vstupu a osmiboká předsíň. */
export const MAISEL = {
  nave: { p: [-8.7, -11.2, 9, -10.9, 14.5, -8.8, 14.3, 7.8, 9.5, 8.6, -3, 9.1, -8.9, 7.5], roof: [[-8.7, -11.2, 9, -10.9, 15.4, 1.01], [14.3, 8.4, -8.9, 8.9, 15.2, 0.96]] },
  east: { p: [9.1, -13.4, 16.8, -13, 16.8, -6.6, 8.6, -6.6], roof: [[9.1, -13.4, 16.8, -13, 14.2, 0.06]] },
  north: { p: [-13.4, -11.4, -8.2, -11.4, -8.2, -6.4, -13.6, -6.5], roof: [[-13.4, -11.4, -8.2, -11.4, 15.8, 0.73], [-8.2, -6.4, -13.6, -6.5, 15.8, 0.73]] },
  /** přístavek mezi severním křídlem a sousedním domem */
  link: { p: [-13.3, -13.9, -8.3, -13.9, -8.3, -11.3, -13.3, -11.3], roof: [[-13.3, -13.9, -13.3, -11.3, 14.8, 0.36], [-8.3, -13.9, -8.3, -11.3, 14.8, 0.48]] },
  south: { p: [-13.9, 3.4, -8.2, 3.3, -8.2, 7.6, -14, 7.5], roof: [[-13.9, 3.4, -8.2, 3.3, 15.7, 0.86], [-8.2, 7.6, -14, 7.5, 15.7, 0.86]] },
  front: { p: [-12.9, -6.5, -8.2, -6.5, -8.2, 3.4, -12.9, 3.4], roof: [[-12.9, -6.5, -12.9, 3.4, 9.6, 0.42]] },
} satisfies Record<string, Mass>;
/** západní štít Maiselovy synagogy (fotografie, měřítko z rozteče křídel): osa, líc, poloviční šířka, výšky rovného okraje,
 * pilíře vedle středního pole [osa, šířka, vršek, hrot], stupně středu [poloviční šířka, výška] a nástavec */
export const MAISEL_GABLE = { z: -1.5, x: -9.15, half: 5.75, outer: 20.7, inner: 22.8, piers: { z: 2.85, w: 0.62, top: 26.1, tip: 27.9 }, corner: { top: 22.2, tip: 23.7 },
  steps: [[2.55, 25.4], [1.75, 26.8], [0.9, 27.5], [0.45, 28.9]] as [number, number][], window: { w: 4.2, sill: 13.2, top: 20.6 }, tablet: { w: 1.55, y: 23.6, top: 25.7 } } as const;
/** osmiboká předsíň: střed, poloměr opsané kružnice, okap a vrchol stanu */
export const MAISEL_PORCH = { x: -13.6, z: -1.7, r: 2.95, eaves: 10.9, top: 15.4 };

/** zalomení mansardy nárožního křídla: vzdálenost od líce stěny a výška (průsečík strmé a mírné roviny střechy) */
export const TOWN_BREAK = { d: 1.27, y: 18.06 } as const;
/** Židovská radnice s Vysokou synagogou. */
export const TOWN_HALL = {
  main: { p: [-9.9, 1.6, 6.4, 1.6, 6.2, 20.9, -10.1, 20.5], roof: [[6.4, 1.6, 6.2, 20.9, 19.5, 0.41], [-9.9, 1.6, -10.1, 20.5, 20.9, 1.02]] },
  wing: { p: [-7.6, -21, 0.1, -20.2, -1.6, -5.1, -0.1, 1.7, -9.9, 1.4], roof: [[-7.6, -21, -9.9, 1.4, 16, 1.62], [0.6, -20.2, 0, 1.7, 18.4, 0.42], [-7.6, -21, 0.1, -20.2, 16, 1.62], [-7.6, -21, -9.9, 1.4, 17.17, 0.7], [-7.6, -21, 0.1, -20.2, 17.17, 0.7]] },
  link: { p: [0, -4.6, 5.8, -3.9, 6.2, 1.7, -0.3, 1.7], roof: [[0, -4.6, 5.8, -3.9, 18.8, 0]] },
  temple: { p: [0.6, -21, 12.1, -20.4, 11.7, -9.6, -0.6, -9.8], roof: [[0.6, -21, 12.1, -20.4, 15.4, 0.92], [11.7, -9, -0.6, -9.8, 17.4, 0.82]] },
  hall: { p: [-0.6, -9.8, 11.7, -9.0, 11.4, -3.2, 0.1, -4.3], roof: [[-0.6, -9.8, 11.7, -9.0, 17.4, 0.48]] },
} satisfies Record<string, Mass>;
/** věže: střed, šířka, natočení, okap a vrchol stanu; první je hodinová věž radnice, druhá věžička sousedního domu */
export const TOWN_TOWERS = [
  { x: -3.5, z: -15.4, w: 3.9, a: -0.1, eaves: 23.1, top: 28.4 },
  { x: -5.95, z: 4.8, w: 4.9, a: 0, eaves: 25.2, top: 27.2 },
] as const;
/** hodinová věž po výšce: zděný tubus, podlaha pavlače, okap stříšky, těleso s ciferníky, lucerna, hrot, makovice, hvězda */
export const TOWN_CLOCK = { drum: 21.3, deck: 21.45, brim: 23.1, body: 25, lantern: 26.1, tip: 28.2, ball: 28.8, star: 30.1 } as const;
/** hebrejské hodiny: vzdálenost od nároží s Maiselovou podél Červené, výška středu, poloměr */
export const HEBREW_CLOCK = { u: 4.25, y: 17.55, r: 0.9 } as const;
/** osy oken (3 + 2 + 3), pilastry a vikýře radnice v Maiselově, měřeno od nároží s Červenou */
export const TOWN_AXES = [3, 5.5, 8, 10.35, 12.2, 14.8, 17.2, 19.6] as const;
export const TOWN_PIERS = [0.5, 9.2, 13.4, 21.6] as const;
export const TOWN_DORMERS = [5.5, 11.3, 17.2] as const;
