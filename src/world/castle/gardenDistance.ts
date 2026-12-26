// Jižní zahrady ze Staroměstské mostecké věže, viz Hradschin Prag a View of Prague Castle
// (Wikimedia Commons). Odhad skupin korun v rámci Hradu, nikoli zaměření jednotlivých kmenů.
// [u, v, výška v m]. Mezery nechávají průhledy na kapli, rizality a lodžii.
const groups = [
  [-112, 98, 17], [-101, 101, 14], [-87, 97, 19], [-80, 104, 16], [-70, 108, 18],
  [-54, 113, 15], [-45, 114, 19], [-23, 112, 14], [-12, 108, 16], [6, 105, 18],
  [26, 103, 13], [45, 98, 15], [55, 96, 17], [71, 96, 14], [87, 105, 12],
  [115, 93, 14], [122, 94, 12], [139, 99, 15], [151, 100, 12], [164, 98, 13],
  [184, 84, 11], [193, 91, 13], [210, 84, 14], [222, 81, 11], [244, 78, 13],
  [258, 76, 11], [275, 79, 14], [286, 81, 16], [297, 83, 13], [308, 77, 15],
  [324, 71, 14], [337, 66, 12], [350, 60, 16], [366, 57, 14],
];
// Nepravidelné skupiny podél zdi a před promenádou. Vynechat průhledy
// na střední rizalit a lodžii. Kmeny ještě projdou maskou cest a vinice.
for (let i = 0; i < 50; i++) {
  const u = 156 + i * 4.25 + 0.8 * Math.sin(i * 7);
  if (Math.abs(u - 232) < 8 || Math.abs(u - 315) < 7) continue;
  const v = 111 - 0.213 * u;
  groups.push([u, v + 1.8 * Math.sin(i * 2), 2.8 + (i % 5) * 0.36]);
  if (i % 3 !== 1) groups.push([u + 1, v - 5 + 2 * Math.cos(i), 8 + (i % 6)]);
  if (u > 239) groups.push([u + 1, v + 24 + 3 * Math.sin(i), i % 4 ? 8 + i % 5 : 15]);
  if (u > 239) groups.push([u - 1, v + 17 + 2 * Math.cos(i), i % 3 ? 3.6 : 10]);
}
const c = Math.cos(-0.36), s = Math.sin(-0.36);
export const gardenCrowns = groups.map(([u, v, h]) => [-1500 + u * c - v * s, -355 + u * s + v * c, h]);

// Hrany teras na vnější straně promenád (OSM 4053492, 32119980 a 308398983).
// Kamenná hrana a zastíněné čelo jsou čitelné v odstupu od cest. Bez zásahu do výšek.
export const gardenTerraces = `
if (seasonGreen > 0.0 && vWPos.x > -1600.0 && vWPos.x < -1110.0 && vWPos.z > -460.0 && vWPos.z < -200.0) {
  vec2 garden = mat2(${c}, ${-s}, ${s}, ${c}) * (vWPos.xz + vec2(1500.0, 355.0));
  float u = garden.x;
  float edge = garden.y - (118.5 - 0.217 * u);
  float lower = garden.y - (u < 70.0 ? 127.0 - 0.19 * u : 129.1 - 0.22 * u);
  // Volné úseky po odečtení šířky cest a schodů s rezervou 1,6 m.
  // Dolní zídka končí před vinicí 693274166 a navazuje až za ní.
  bool topFree = (u > 0.0 && u < 39.0) || (u > 46.0 && u < 59.0) ||
    (u > 72.0 && u < 113.0) || (u > 129.0 && u < 172.0) ||
    (u > 178.0 && u < 187.0) || (u > 194.0 && u < 274.0);
  bool lowFree = (u > 72.0 && u < 80.0) || (u > 96.0 && u < 165.0) || (u > 240.0 && u < 288.0);
  float d = topFree && abs(edge - 4.5) < 0.6 ? edge - 4.5 : (lowFree ? lower - 4.5 : 99.0);
  float fade = smoothstep(65.0, 155.0, distance(cameraPosition, vWPos));
  vec3 wall = mix(vec3(0.65, 0.60, 0.49), vec3(0.16, 0.15, 0.11), smoothstep(0.12, 0.24, d));
  gc = mix(gc, wall * (0.8 + nMid.g * 0.4), fade * seasonGreen * (1.0 - smoothstep(0.46, 0.58, abs(d))));
}
`;
