// Offline podklad k revizi, nikoli registr. Viz docs/IPR-p1-zapadni-okraj.md.
// Listy 58-1 a 57-1: datový podklad © IPR Praha (CC BY 4.0).
// Vazby: © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batches = {
  '-6/0': {
    tile: [-6, 0],
    bounds: [-2620, 100, -2420, 260],
    candidates: [],
    rejected: [
      { id: 166152867, iprId: 77091, reason: 'Jednomu obrysu odpovídá několik střech včetně 335198.' },
      { id: 421744464, iprId: 335198, reason: 'Pouze okrajový překryv se sousední střechou.' },
      { id: 421744466, iprId: null, reason: 'Bez překryvu na listu 58-1.' },
      { id: 1132256491, iprId: 335196, reason: 'Bašta, vlastní geometrie hradeb podle terénu.' },
    ],
  },
  '-5/1': {
    tile: [-5, 1],
    bounds: [-2190, 460, -1950, 615],
    // Čp. 207: před vydáním prověřit severní okap, vnitřní švy LOD1 a terén na jihu.
    candidates: [{ id: 24450071, iprId: 83821 }],
    rejected: [
      { id: 24450070, iprId: 83205, reason: 'Odstup přes 3 m, střecha pokračuje do -5/0.' },
      { id: 53921697, iprId: 83687, reason: 'Selže osazení; střecha zasahuje i na oba přístavky.' },
      { id: 159388517, iprId: 83687, reason: 'Dílčí překryv východního přístavku.' },
      { id: 159388519, iprId: 83687, reason: 'Dílčí překryv západního přístavku.' },
      { id: 570947104, iprId: 83712, reason: 'Přesah střechy, IoU pod 0,65.' },
    ],
  },
};
