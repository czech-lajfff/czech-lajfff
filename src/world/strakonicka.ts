// DTM Praha, DI 500143 (30. 11. 2026), kóty nad 185,1 m Bpv.
// Podjezd 1000414299734, západní pás 1000414301817/1000414299005,
// východní 1000414299351/1000414302088. Souřadnice os podle OSM.
export const upperWays = new Set([4048657, 1327951157, 11096206, 1104786363, 354680575, 308288697, 308288698]);
export const lowerWays = new Set([466417360, 866324379, 866324392]);
// V krajních bodech navazujeme na původní terén. Západní napojení začíná
// už u z = 5040,4, aby posledních 7,56 m nemuselo překonat 0,91 m.
export const slabDepth = 1.12;
const lower = [
  [-1015, 5063.8, 9.488],
  [-1016.2, 5056, 8.89],
  [-1017.2, 5051.4, 8.805],
  [-1017.8, 5048.6, 8.77],
  [-1025.2, 5034.9, 8.6],
  [-1028, 5031.9, 8.57],
  [-1031, 5028.9, 8.58],
  [-1034.5, 5026.5, 8.66],
  [-1038.3, 5024.6, 8.62],
  [-1043.4, 5023, 8.52],
  [-1048.8, 5022.4, 8.54],
  [-1054.2, 5022.4, 8.57],
  [-1059.5, 5023.3, 8.59],
  [-1067.8, 5026.6, 8.65],
  [-1072.5, 5029.2, 8.8],
  [-1077.3, 5032.9, 8.91],
  [-1084.8, 5040.4, 9.05],
  [-1094, 5055.1, 10.159],
];
const clamp = (t: number) => Math.max(0, Math.min(1, t));
export const inStrakonicka = (x: number, z: number) => x > -1110 && x < -1000 && z > 5010 && z < 5080;
/** Rozsah kontroly sloupů kolem podjezdu včetně rampy 26226907. */
export const strakonickaLampArea = (x: number, z: number) => x > -1220 && x < -980 && z > 4986 && z < 5320;
export const strakonickaArea = {
  x0: -1110,
  x1: -1000,
  z0: 5010,
  z1: 5080,
  cuts: [
    ...Array.from({ length: 11 }, (_, i) => (p: { x: number }) => p.x + 1105 - i * 10),
    ...Array.from({ length: 7 }, (_, i) => (p: { z: number }) => p.z - 5015 - i * 10),
  ],
};

export function lowerProfile(x: number, z: number) {
  let distance = Infinity,
    y = 0;
  for (let i = 1; i < lower.length; i++) {
    const [a, b, h] = lower[i - 1],
      [u, v, l] = lower[i],
      dx = u - a,
      dz = v - b;
    const t = clamp(((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz));
    const d = (x - a - t * dx) ** 2 + (z - b - t * dz) ** 2;
    if (d < distance) {
      distance = d;
      y = h + t * (l - h);
    }
  }
  return { distance: Math.sqrt(distance), y };
}

export function lowerGround(x: number, z: number, ground: number) {
  const { distance, y } = lowerProfile(x, z);
  return ground + clamp((11 - distance) / 3) * (y - ground);
}

// Obě jízdní osy se překrývají. Společná výška v překryvu brání schodu mezi pruhy.
export function upperHeight(z: number, ground: number) {
  const w = clamp((z - 4986) / 19) * clamp((5070 - z) / 30);
  const y = 14.2 + (z - 5014) * 0.009;
  return ground + w * (y - ground);
}

const axes = [
  [-1027.6, 4986, -1050.6, 5030.1, 7],
  [-1050.6, 5030.1, -1076.2, 5070, 6],
  [-1050.6, 5030.1, -1060.2, 5051.8, 7],
  [-1060.2, 5051.8, -1067, 5070, 7],
  [-1015, 4986, -1032.3, 5017.9, 7],
  [-1032.3, 5017.9, -1039.6, 5032.7, 7],
  [-1039.6, 5032.7, -1049, 5056, 7],
  [-1049, 5056, -1053.8, 5070, 7],
];

/** Vnější hrany obou pásů v rozsahu původního zábradlí nad průjezdem. */
export function strakonickaGuardAxes() {
  const start = 5014.9, end = 5030.1;
  const at = ([a, b, c, d]: number[], z: number): [number, number] => [a + ((z - b) / (d - b)) * (c - a), z];
  const west = axes[0], east = axes[4], eastNext = axes[5];
  return [
    { points: [at(west, start), at(west, end)], offset: west[4] - 0.2 },
    { points: [at(east, start), at(east, east[3]), at(eastNext, end)], offset: 0.2 - east[4] },
  ];
}

export function onUpperRoad(x: number, z: number) {
  if (z <= 4986 || z >= 5070) return false;
  return axes.some(([a, b, c, d, w]) => {
    const dx = c - a,
      dz = d - b,
      t = clamp(((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz));
    return (x - a - t * dx) ** 2 + (z - b - t * dz) ** 2 <= w * w;
  });
}
