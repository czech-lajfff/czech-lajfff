// DTM hl. m. Prahy, JVF 1.5.0.2, veřejný výdej IS DMVS k 30. 11. 2026,
// MČ 500054 a pro napojení 500089. Datový podklad © IPR Praha, CC BY 4.0.
// https://dmvs.cuzk.gov.cz/portal/vydej-dat/verejne-datove-sady
// https://geoportalpraha.cz/data-a-sluzby/otevrena-data
// Terén pro napojení: DMR 5G © ČÚZK, CC BY 4.0, public/data/terrain.bin.
// Výběr kót Bpv, převod EPSG:5514 přes tools/ipr-3d/projection.mjs.
// Nejde o plášť Mosty 3D 1000417 (odstup 4,75 > 4 m, docs/IPR-3D-EXPANSION.md).
//
// DI 1000414299985 / 1000414299888 a ZPS 1000288987207 / 1000289213850:
// u pilíře x ≈ −694 je 195,42; −642: 195,56; −592: 195,70.
// DI 1000414275873 a ZPS 100021915122 na severní větvi 195,44 → 195,24;
// DI 1000414276359 na jižní 195,70 → 195,53. DI 100037227214 má Z=0,
// potvrzuje jen rozšíření u obou větví a polohu vnějších hran.
//
// Herní kompromis: přes řeku jediná výška pro oba směry i chodníky.
// Na západě krátký přechod od původní desky. Východně od rozšíření
// musí nájezdy klesat dřív: zjednodušený terén ulic leží o 2–4 m níž.
// Nesnižovat přitom desku až k DMR už nad spodní náplavkou.
const grade = [
  [-698, 194.20], [-675, 195.47], [-641, 195.56], [-592, 195.70],
  [-576, 195.62], [-560, 195.48], [-552, 195.17], [-547, 194.75],
  [-543, 194.34], [-539, 193.93], [-535, 193.52], [-532, 193.21],
] as const;

export const west = grade[0][0];
export const station = (x: number, z: number) => x + 0.19 * (z - 1300);
// Jen první řez je kolmý na původní pásy, aby se potkala i jejich čela.
export const westDistance = (x: number, z: number) => x + 707 - 0.151 * (z - 1300);
export const xAt = (u: number, z: number) => u === west ? -westDistance(0, z) : u - 0.19 * (z - 1300);

export function elevation(u: number, z: number, ground: number) {
  if (u >= -529 || z === 1270 || z === 1345) return ground + 0.06;
  const h = grade.find(([s]) => s === u)![1];
  if (u <= -560) return h;
  // Vějíř k nábřeží, na obou koncích už jen výška dlažby nad terénem.
  const side = Math.max(1295 - z, z - 1315, 0);
  return Math.max(ground + 0.06, h - 0.045 * side);
}
