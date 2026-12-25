// NASA/JPL, Approximate Positions of the Planets, tabulka 1 (1800–2050).
// a, e, i, L, délka perihelia a uzlu v J2000; druhý řádek = změna za juliánské století.
const elements = {
  mercury: [
    [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593],
    [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  ],
  venus: [
    [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255],
    [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418],
  ],
  earth: [
    [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
    [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0],
  ],
  mars: [
    [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  ],
  jupiter: [
    [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  ],
  saturn: [
    [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
  ],
  uranus: [
    [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503],
    [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
  ],
  neptune: [
    [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
    [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
  ],
} as const;
export type Planet = Exclude<keyof typeof elements, 'earth'>;
export const planets: Planet[] = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const rad = Math.PI / 180;
const { sin, cos } = Math;

function orbit(body: keyof typeof elements, centuries: number) {
  const [base, rate] = elements[body];
  const [a, e, i, L, peri, node] = base.map((v, k) => (v + rate[k] * centuries) * (k < 2 ? 1 : rad));
  const M = (L - peri) % (2 * Math.PI);
  let E = M;
  for (let k = 0; k < 4; k++) E -= (E - e * sin(E) - M) / (1 - e * cos(E));
  const x = a * (cos(E) - e), y = a * Math.sqrt(1 - e * e) * sin(E);
  const w = peri - node, u = x * cos(w) - y * sin(w), v = x * sin(w) + y * cos(w);
  return [u * cos(node) - v * cos(i) * sin(node), u * sin(node) + v * cos(i) * cos(node), v * sin(i)];
}

/** Topocentrický směr na Petříně ve stupních (azimut od severu, bez refrakce). */
export function planetSky(ms: number) {
  const days = ms / 86400000 - 10957.5, T = days / 36525;
  const earth = orbit('earth', T), lat = 50.0813 * rad, eps = 23.43928 * rad;
  const sidereal = (280.46061837 + 360.98564736629 * days + 14.3979) * rad;
  return planets.map(planet => {
    const [x, y, z] = orbit(planet, T).map((v, i) => v - earth[i]);
    const Y = y * cos(eps) - z * sin(eps), Z = y * sin(eps) + z * cos(eps);
    const dec = Math.atan2(Z, Math.hypot(x, Y)), H = sidereal - Math.atan2(Y, x);
    const elevation = Math.asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(H)) / rad;
    const azimuth = (Math.atan2(-sin(H), Math.tan(dec) * cos(lat) - sin(lat) * cos(H)) / rad + 360) % 360;
    return { planet, elevation, azimuth };
  });
}
