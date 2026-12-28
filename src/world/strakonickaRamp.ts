// DTM Praha, DI 500143, 30. 11. 2026. Výšky nad 185,1 m Bpv.
// 1000414302043 vede souběžně s osou OSM, z po celé délce klesá.
// Krajní řezy leží v uzlech OSM. Severní kóta z pokračování 1000414300236.
export const rampId = 26226907;
export const rampLevels = [
  [5312.2, 23.64],
  [5294.04, 23.39],
  [5273.92, 23.11],
  [5270.74, 23.03],
  [5257.33, 23.13],
  [5240.99, 23.44],
  [5234.97, 23.48],
  [5224.94, 23.61],
  [5214.89, 23.67],
  [5204.65, 23.78],
  [5193.27, 23.82],
  [5181.54, 23.74],
  [5170.86, 23.59],
  [5163.96, 23.42],
  [5157.96, 23.45],
  [5151.1, 22.99],
  [5141.97, 22.6],
  [5130.79, 22.22],
  [5110.96, 21.02],
  [5084.29, 19.2],
  [5064.52, 17.87],
  [5045.14, 16.6],
  [5025.69, 15.4],
  [5011.92, 14.66],
  [4999.07, 13.95],
  [4993.8, 13.76],
];

export function rampLevel(z: number) {
  for (let i = 1; i < rampLevels.length; i++) {
    const [a, h] = rampLevels[i - 1],
      [b, k] = rampLevels[i];
    if (z >= b) return h + (k - h) * Math.max(0, (a - z) / (a - b));
  }
  return rampLevels[rampLevels.length - 1][1];
}

// Násyp 1000414298476, 1000414298724 a 1000414301977. U rozpletu
// přecházíme na výšku původního společného uzlu, včetně příčného sklonu.
function approach(ax: number, az: number, dx: number, dz: number, level: (t: number) => number) {
  const length = Math.hypot(dx, dz);
  const position = (x: number, z: number) => ((x - ax) * dx + (z - az) * dz) / (length * length);
  function height(x: number, z: number, ground: number) {
    const t = Math.max(0, Math.min(1, position(x, z)));
    return Math.max(ground, level(t));
  }
  function inside(x: number, z: number) {
    const t = position(x, z);
    // Odlišné kolmice osy mostu a nájezdu se u kraje rozcházejí až o 9 cm.
    return t >= -0.12 / length && t <= 1.00001 && Math.abs((x - ax) * dz - (z - az) * dx) <= 3.5 * length;
  }
  return { height, inside };
}

const south = approach(-1206.1, 5312.2, -85, 101.7, (t) =>
  t < 0.3 ? 23.64 + (2.12 * t) / 0.3 : 25.76 + (6.2 * (t - 0.3)) / 0.7,
);
const north = approach(-1003.2, 4993.8, 4.5, -13.7, (t) => 13.76 - 0.696 * t);

export function rampApproach(id: number) {
  if (id === 4087940) return south.height;
  if (id === 172906876) return north.height;
}

// Oba nájezdy jsou plný násyp. Jejich výšku musí znát i auta a mobiliář
// před načtením silniční dlaždice. Pod samotnou mostovkou zůstává původní zem.
export function embankmentHeight(x: number, z: number, ground: number) {
  if (z > 5309 && z < 5417 && x > -1295 && x < -1202 && south.inside(x, z)) return south.height(x, z, ground);
  if (z > 4978 && z < 4996 && x > -1007 && x < -995 && north.inside(x, z)) return north.height(x, z, ground);
  return ground;
}
