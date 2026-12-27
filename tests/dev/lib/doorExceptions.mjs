// Úzké ulice bez místa na chodník před nakreslenými dveřmi. Viz docs/audit/doors-return-1129.md.
// Výjimka se týká pouze uvedené vozovky, nikoli dalších závad u stejného vstupu.
const knownRoads = new Map([
  ['4,-2:shop:664034', 1203110951],
  ['-3,-1:hotel:516435', 4672771],
  ['-1,0:pub:477236', 4340685],
  ['-1,0:cafe:67027', 27247649],
  ['0,0:shop:767976', 4646507],
  ['8,1:restaurant:758255', 406994322],
  ['-1,6:restaurant:464846', 141766100],
]);

export function knownDoorRoad({ tile, type, seed }, roads) {
  const id = knownRoads.get(`${tile}:${type}:${seed}`);
  return id !== undefined && roads.length > 0 && roads.every(r => r.id === id);
}
