// Jen pro offline převod. List 57-1, datový podklad © IPR Praha (CC BY 4.0).
// Vazba © přispěvatelé OpenStreetMap (ODbL 1.0).
//
// Druhý klín neleží na společné hraně jako první. Obě krátké hrany
// mají jediný protějšek v PolygonZ 52155 (faces 9, 10). Na jedné je
// soused níž, na druhé výš. Pořadí se obrací PŘESNĚ ve společném
// vrcholu C, ne uvnitř hrany. Musí to platit i na mřížce kodeku.
function meetsAtVertex({ faces, left, right, a, b, c, grid }) {
  if (left.t !== faces[9].points || right.t !== faces[10].points) return false;
  const meets = y => y(left.a) === y(c) && y(right.b) === y(c) &&
    y(left.b) < y(b) && y(right.a) > y(a);
  return meets(p => p[1]) && meets(p => grid(p)[1]);
}

export const hradcanyCuts = {
  tile: 't_-5_-1.bin',
  worldHash: '59c9839bcfb5bb250e3c8ef43e231dbbd23c02131a8c600b2486aeb277a8d33a',
  proofs: [{
    slot: 796, osm: 142232, ipr: 74640,
    // Vždy dvě plochy z jediného PolygonZ. Indexy faces od 0, záznamy SHP od 1.
    cuts: [
      { pair: [22, 23] }, // 52161
      { pair: [39, 38], joint: meetsAtVertex }, // 102446
    ],
    // Všechny původní faces včetně detailů, potom IPR3 samotného slotu před a po řezech.
    input: '7a1a18cc2d6fae52acac05f849c5304596d0dbfdc90b64f9ccd7816a9ee45112',
    original: 'e505c7d730f288349c4b4415415f873535ea21117d5ffe5b7b5e6901b7e8c62c',
    output: 'a025d86864374d96af2efa780c6605458405bf0c4a2ff040cc56c82c062fa020',
  }],
};
