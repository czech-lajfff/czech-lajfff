import type { Bridges } from './Bridges';
import type { Terrain } from './Terrain';

// Karlův most nad ulicí Na Kampě. Datový podklad © IPR Praha, CC BY 4.0.
// https://www.arcgis.com/home/item.html?id=622e66a29f3d459a8dbc57939954db8c
// Mosty 3D, Prah71, ID_BUD 1000484 (08/2009), revize 10. 3. 2020.
// mosty_shp.zip SHA-256 c0ba787f95c445af95447f0841cb6b13f81c98f759d4fb58e44aa59c95d99f97
// Příčné hrany podhledu SHP 13702…13689, 13687, 13688, 13725 od západu.
// Konce sever/jih [x, z, Bpv] v metrech přes tools/ipr-3d/projection.mjs.
// Krajní řezy sdílejí půdorys s líci pilířů 13443 a 13525. Nikoli uzávěry
// 13703/13726, patky v 177,944 m ani horní povrchy. Deska zůstává vlastní.
const edges = [
  [-937.31, 55.89, 185.234, -939.862, 65.405, 185.234],
  [-936.861, 56.016, 186.946, -939.438, 65.519, 186.939],
  [-936.13, 56.221, 188.635, -938.728, 65.71, 188.624],
  [-935.114, 56.506, 190.226, -937.729, 65.978, 190.216],
  [-933.834, 56.866, 191.644, -936.463, 66.318, 191.637],
  [-932.337, 57.285, 192.823, -934.977, 66.716, 192.819],
  [-930.69, 57.748, 193.716, -933.338, 67.156, 193.714],
  [-928.965, 58.232, 194.299, -931.62, 67.617, 194.299],
  [-927.239, 58.716, 194.579, -929.901, 68.078, 194.579],
  [-925.551, 59.189, 194.579, -928.222, 68.529, 194.579],
  [-923.825, 59.674, 194.299, -926.503, 68.99, 194.299],
  [-922.101, 60.158, 193.716, -924.786, 69.451, 193.714],
  [-920.453, 60.621, 192.823, -923.146, 69.89, 192.819],
  [-918.956, 61.041, 191.644, -921.661, 70.289, 191.637],
  [-917.676, 61.399, 190.226, -920.395, 70.629, 190.216],
  [-916.66, 61.685, 188.635, -919.396, 70.897, 188.624],
  [-915.928, 61.89, 186.946, -918.687, 71.088, 186.939],
  [-915.481, 62.015, 185.234, -918.261, 71.201, 185.234],
] as const;

type Along = (s: number) => { x: number; z: number; y: number };

/** Řez přímou osou mezi stávajícími pilíři. Při změně osy, podpor nebo
 * nedostatku místa pod deskou ponechat celý původní oblouk i obě podpěry. */
export function kampaVault(stations: number[], at: Along, hw: number, terrain: Pick<Terrain, 'waterLevelAsl' | 'isWater' | 'heightAt'>) {
  const west = stations[2], east = stations[3], datum = terrain.waterLevelAsl;
  if (hw !== 5 || stations.length !== 15 || !Number.isFinite(datum)) return null;
  const a = at(west), b = at(east);
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  if (Math.abs(length - (east - west)) > 0.001) return null;
  for (const q of [a, b]) {
    if (terrain.isWater(q.x, q.z) || !(q.y - 1.2 > terrain.heightAt(q.x, q.z))) return null;
  }
  const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
  const offset = (x: number, z: number) => (z - a.z) * dx - (x - a.x) * dz;
  const cuts: { s: number; y: number }[] = [];
  let previous = west;
  for (const [x0, z0, h0, x1, z1, h1] of edges) {
    const u0 = offset(x0, z0), u1 = offset(x1, z1);
    if (!(u0 < 0 && u1 > 0) || Math.abs((u0 + u1) / 2) > 1.2) return null;
    const t = -u0 / (u1 - u0);
    const x = x0 + t * (x1 - x0), z = z0 + t * (z1 - z0);
    const s = west + (x - a.x) * dx + (z - a.z) * dz, y = h0 + t * (h1 - h0) - datum;
    if (!(s > previous && s < east && y < at(s).y - 1.4)) return null;
    cuts.push({ s, y });
    previous = s;
  }
  // Kontrola registrace vůči oběma osám soch; nezvětšovat pilíře do sousedních polí.
  const first = cuts[0], last = cuts[cuts.length - 1];
  if (Math.abs(first.s - west - 4.41) > 0.1 || Math.abs(east - last.s - 4.09) > 0.1) return null;
  const sections = cuts.map(({ s, y }, i) => {
    const l = cuts[Math.max(0, i - 1)], r = cuts[Math.min(i + 1, cuts.length - 1)];
    const len = Math.hypot(r.s - l.s, r.y - l.y);
    return { s, y, ns: (r.y - l.y) / len, ny: (l.s - r.s) / len };
  });
  // Kolizní řezy podhledu po nejvýše 0,5 m (průměr hráče 0,7 m).
  // Vstup pod nízký bok uzavře stejná výška jako ve vykresleném pásu.
  const walls: Bridges['walls'] = [];
  for (let i = 1; i < cuts.length; i++) {
    const l = cuts[i - 1], r = cuts[i];
    const n = Math.ceil((r.s - l.s) / 0.5);
    for (let j = 0; j < n; j++) {
      if (i === 1 && j === 0) continue; // oba krajní řezy už kryjí líce pilířů
      const q = at(l.s + (r.s - l.s) * j / n);
      walls.push({ ax: q.x - dz * hw, az: q.z + dx * hw, bx: q.x + dz * hw, bz: q.z - dx * hw,
        base: l.y + (r.y - l.y) * j / n, top: q.y - 1.3 });
    }
  }
  return { west, east, first, last, sections, walls };
}
