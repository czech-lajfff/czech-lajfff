/** podíl zelené v obrázku po buňkách n × n; pravidlo zeleně je stejné jako `seasonGreen` v Terrain.ts */
export function greenCells(rgba: ArrayLike<number>): Uint8Array {
  const lin = (v: number) => Math.pow(v / 255, 2.2), out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    const r = lin(rgba[i * 4]), g = lin(rgba[i * 4 + 1]), b = lin(rgba[i * 4 + 2]);
    out[i] = Math.min((g - r) * 20 - 0.2, (g - b) * 20 - 0.4) > 0 ? 1 : 0;
  }
  return out;
}
