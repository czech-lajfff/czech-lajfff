// DTM hl. m. Prahy, IS DMVS, MČ 500054, JVF 30. 11. 2026 (DI a ZPS_KR,
// otisky v docs/IPR-STEFANIK-PROFIL.md). Datový podklad © IPR Praha, CC BY 4.0.
// https://dmvs.cuzk.gov.cz/portal/vydej-dat/verejne-datove-sady
// https://geoportalpraha.cz/data-a-sluzby/otevrena-data
// EPSG:5514 → tools/ipr-3d/projection.mjs → staničení #497 od Klárova.
// Mosty 3D 1000501: IoU 0,611, odstup 3,17 m, ale SHP 14180 má všude
// 193,20 m Bpv. Plášť ani jeho podhled proto nepřebíráme.

// Průsečíky obrysů ZPS s osou (pouze XY, nikoli výšky patek):
// 100020401687/8: 52,05–56,91; 100020408299/300: 97,97–103,77;
// 100020397996/7: 144,81–149,61. Středy 54,48 / 100,87 / 147,21 m.
// Vyrovnání na společný krok při zachování světlostí #497 38,2 + 2×41,8 + 38,2.
// Na západě mezi hranou nahoře (100020144327/100020150933) a patou
// (100020774385, s=14,45); na východě příčný řez 1000414457091 (s=187,70).
export const manesSupports = {
  abutments: [14, 187.7],
  pierStations: [54.48, 100.85, 147.22],
  pierHalf: 2.28,
} as const;

// Průměr lineárních řezů obou os vozovky DI 1000414276464 / 1000414276996
// (patro 1, odsazení cca ±3,9 m), nikoli parapet nebo koleje. Kontrola hran
// ZPS 100021913203/4, 100021911745/6. Jedna výška desky jako v #497.
// Kótám u konců (DI cca 192,51 a 192,83 m) neodpovídají ulice hry:
// za krajními řezy plynule k původním nástupům, nikoli na terén pod mostem.
const grade = [
  [46.8, 193.59], [63.49, 193.92], [96.68, 194.34],
  [123.99, 194.39], [147.72, 194.05], [154, 193.89],
] as const;

export function iprManesProfile(length: number, datum: number, bank: (s: number) => number) {
  const breaks = [0, ...grade.map(([s]) => s), length];
  const heights = [bank(0), ...grade.map(([, bpv]) => bpv - datum), bank(length)];
  // Jiná výšková základna nebo nenavazující ulice: ponechat původní profil.
  for (let i = 1; i < breaks.length; i++) {
    const run = breaks[i] - breaks[i - 1];
    const rise = heights[i] - heights[i - 1];
    if (!Number.isFinite(rise) || run <= 0 || Math.abs(rise) > 0.12 * run) return null;
  }
  const height = (s: number) => {
    if (s <= 0) return heights[0];
    const i = breaks.findIndex(b => b >= s);
    if (i < 0) return heights[heights.length - 1];
    const t = (s - breaks[i - 1]) / (breaks[i] - breaks[i - 1]);
    return heights[i - 1] + t * (heights[i] - heights[i - 1]);
  };
  return { breaks, height };
}
