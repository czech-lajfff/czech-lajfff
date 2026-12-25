// Barvy střech (#1419, docs/BARVY-STRECH.md): `roof-colours.json` (odečet z ortofota, © ČÚZK, CC BY 4.0) a vedle něj
// `roof-colours-links.json` (ID cest OSM, ODbL 1.0). Znak na stejném místě patří ID na stejném místě.
// Sdílí nástroj (tools/build-roof-colours.mjs) i hra (src/world/roofHeights.ts).

export const COLOURS_FORMAT = 2;
/**
 * Paleta: znak → druh krytiny, medián barvy na snímku (`seen`), barva šikmé střechy (`pitched`) a ploché (`flat`).
 * Snímek je proti barvám ve hře světlý a zašedlý, proto se od něj barvy liší (docs/BARVY-STRECH.md).
 * Světlá plochá střecha je tmavší než šikmá: Slunce na ni svítí shora a v Ultra byla z výšky bílá.
 */
export const ROOF_TONES = {
  a: { kind: 'grey', seen: [142, 143, 142], pitched: '#777774', flat: '#777774' },
  b: { kind: 'grey', seen: [124, 124, 126], pitched: '#686869', flat: '#686869' },
  c: { kind: 'grey', seen: [104, 104, 108], pitched: '#575759', flat: '#575759' },
  d: { kind: 'grey', seen: [73, 78, 84], pitched: '#3e4247', flat: '#3e4247' },
  e: { kind: 'light', seen: [163, 162, 161], pitched: '#898887', flat: '#7d7c7a' },
  f: { kind: 'light', seen: [186, 185, 184], pitched: '#9c9b99', flat: '#858482' },
  g: { kind: 'light', seen: [207, 206, 206], pitched: '#a8a7a5', flat: '#8d8c8a' },
  h: { kind: 'light', seen: [229, 230, 230], pitched: '#b4b3b1', flat: '#959492' },
  i: { kind: 'red', seen: [167, 133, 122], pitched: '#9c5a41', flat: '#82685f' },
  j: { kind: 'red', seen: [145, 126, 121], pitched: '#815e50', flat: '#71625e' },
  k: { kind: 'red', seen: [192, 148, 132], pitched: '#b66141', flat: '#967367' },
  l: { kind: 'red', seen: [149, 113, 107], pitched: '#8c4b37', flat: '#745853' },
  m: { kind: 'red', seen: [178, 128, 114], pitched: '#a95438', flat: '#8b6459' },
  n: { kind: 'red', seen: [124, 105, 103], pitched: '#6e4e44', flat: '#615250' },
  o: { kind: 'red', seen: [171, 149, 141], pitched: '#9a6d5a', flat: '#85746e' },
  p: { kind: 'green', seen: [150, 163, 158], pitched: '#5f8f7d', flat: '#5f8f7d' },
};

/** Spojí oba soubory do mapy ID → znak palety. Vyhodí chybu, když k sobě nepatří nebo je některý poškozený. */
export function joinRoofColours(colours, links) {
  const list = colours?.colours, ids = links?.ids;
  if (colours?.format !== COLOURS_FORMAT || links?.format !== COLOURS_FORMAT || typeof list !== 'string' || !Array.isArray(ids))
    throw new Error('Barvy střech: neznámý formát.');
  if (!colours.version || colours.version !== links.version || list.length !== ids.length) throw new Error('Barvy střech: soubory k sobě nepatří.');
  const out = new Map();
  let id = 0;
  for (let i = 0; i < ids.length; i++) {
    if (!Number.isInteger(ids[i]) || ids[i] <= 0 || !Object.hasOwn(ROOF_TONES, list[i])) throw new Error('Barvy střech: neplatný záznam.');
    out.set(id += ids[i], list[i]);
  }
  return out;
}
