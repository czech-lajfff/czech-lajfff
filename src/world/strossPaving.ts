// Jediná ručně vymezená plocha před západním průčelím kostela. Obrys a natočení jsou odečtené
// z ortofota, ne z hranice celého náměstí v OSM. Viz docs/visuals/strossmayer-dlazba.md.
export const STROSS_PAVING = [
  [927.5, -1253.9], [935, -1255.1], [943.8, -1257.5],
  [942.6, -1252.7], [943.2, -1248.5], [945.6, -1245.0], [954.1, -1238.7],
  [940.3, -1239.3], [938.4, -1243.4], [935.4, -1247.7], [931.4, -1251.3],
] as const;

const minX = Math.min(...STROSS_PAVING.map(([x]) => x)), maxX = Math.max(...STROSS_PAVING.map(([x]) => x));
const minZ = Math.min(...STROSS_PAVING.map(([, z]) => z)), maxZ = Math.max(...STROSS_PAVING.map(([, z]) => z));

export function hitsStrossPaving(rect: { minX: number; maxX: number; minZ: number; maxZ: number }): boolean {
  return rect.minX < maxX && rect.maxX > minX && rect.minZ < maxZ && rect.maxZ > minZ;
}

// Stejný obrys jako v textuře. Shader vynechá překrývající pás pěšiny, ne její trasu.
// Test uvnitř obálky: parita průsečíků paprsku k východu; svislá podmínka je polootevřená.
export const strossPavingMaskGlsl = `
bool strossPavingAt(vec2 p) {
  if (p.x < ${minX.toFixed(2)} || p.x >= ${maxX.toFixed(2)} || p.y < ${minZ.toFixed(2)} || p.y >= ${maxZ.toFixed(2)}) return false;
  bool inside = false;${STROSS_PAVING.map(([x, z], i) => {
    const [ex, ez] = STROSS_PAVING[(i + 1) % STROSS_PAVING.length];
    if (ez === z) return '';
    const slope = (ex - x) / (ez - z);
    return `
  if (p.y >= ${Math.min(z, ez).toFixed(2)} && p.y < ${Math.max(z, ez).toFixed(2)}
      && p.x < ${x.toFixed(2)} + (p.y - (${z.toFixed(2)})) * (${slope.toFixed(8)})) inside = !inside;`;
  }).join('')}
  return inside;
}`;

// Jedna světová fáze pro všechna malovaná pole i výřezy textury. Počátek je křížení pásků.
const X = 939.8, Z = -1249.2, A = 0.095;
export const STROSS_GRID = { step: 2.85, band: 0.42, cos: Math.cos(A), sin: Math.sin(A) };
const { cos, sin } = STROSS_GRID;
const corners = STROSS_PAVING.map(([x, z]) => [(x - X) * cos + (z - Z) * sin, -(x - X) * sin + (z - Z) * cos]);
export const STROSS_GRID_BOUNDS = {
  minU: Math.min(...corners.map(([u]) => u)), maxU: Math.max(...corners.map(([u]) => u)),
  minV: Math.min(...corners.map(([, v]) => v)), maxV: Math.max(...corners.map(([, v]) => v)),
};

/** Matice z metrů natočeného rastru do pixelů libovolného výřezu. */
export function strossGridTransform(minX: number, minZ: number, sx: number, sz: number): [number, number, number, number, number, number] {
  return [sx * cos, sz * sin, -sx * sin, sz * cos, (X - minX) * sx, (Z - minZ) * sz];
}
