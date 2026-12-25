// Most Legií – DTM hl. m. Prahy, JVF 1.5.0.2, veřejný výdej IS DMVS 30. 11. 2026,
// MČ 500054, DI a ZPS_KR (SHA-256 v docs/IPR-STEFANIK-PROFIL.md).
// Datový podklad © IPR Praha, CC BY 4.0. Výběr kontrolních kót a vlastní niveleta.
// https://dmvs.cuzk.gov.cz/portal/vydej-dat/verejne-datove-sady
// https://geoportalpraha.cz/data-a-sluzby/otevrena-data
// EPSG:5514 → tools/ipr-3d/projection.mjs → deckFrame historické desky,
// s od Vítězné, u kladné na sever. Výšky v Bpv. Nikoli plášť 1000438 (34,61 m).
//
// DI 1000420073052 / 1000420073067: osy kolejí u −1,8…−1,3 / +1,2…+1,8.
// DI 1000414297842 / 1000414275064: osy komunikace u ≈ ±4, s 103: 195,65 / 195,62.
// V s 68 a 103 průměr bližších vrcholů jižní silnice a koleje (rozdíl s do 0,7 m).
// U vstupu na ostrov DI 1000414275826 (141,398; −8,499) a oba okraje dopravní
// plochy ZPS 100021916577 / 1000205164634 (u +5,146 / −5,238) mají 196,42,
// stejně jako vnitřní členění ZPS 100025250996 v s 142,02.
//
// Na východě se zaměření rozchází: u s 179 má jižní silniční osa DI 1000414275217
// 195,79, koleje ještě přes 196,3. Zachovat společnou desku a obálku #480:
// od vstupu převzít sklon prvního sestupu této silniční osy, od jeho konce
// mírněji ke kolejím pravého ramene. Vypočtený zlom není další měřená kóta.
const island = 142.02, crest = 196.42;
const east = 179.381;
const descent = (195.79 - 196.52) / (east - 149.172);
const west = 8;
const grade = [
  [west, 193.75 + (194.19 - 193.75) * (west + 1.284) / (13.633 + 1.284)],
  [31.634, 194.73], [68.228, (194.91 + 195.70) / 2], [103.17, (195.65 + 196.21) / 2],
  [island, crest], [east, crest + (east - island) * descent],
  [284.04, 194.88], [302.06, 194.47], [315.407, 193.50], // poslední opět DI 1000414275217
] as const;

// Osy osmi pilířů (staničení s): Mosty 3D, Prah71, těleso 1000438, paty pilířů a opěr v řezu osou.
// Dělení polí nad Střeleckým ostrovem (137,7) těleso neurčuje, je to odhad.
export const LEGII_PIERS = [31.5, 64.5, 102, 137.7, 185, 229.5, 270.5, 312.2] as const;

// Krátké nájezdy na herní ulice, nikoli výdejní kóty opěr. DMR 5G © ČÚZK,
// CC BY 4.0, jen na souši před křížením ulic; u Národní až za propadem DMR.
// Stejný profil i bez volitelných dlaždic IPR3.
export function legiiProfile(datum: number, street: (s: number) => number) {
  const breaks = [-8, ...grade.map(([s]) => s), 349];
  const heights = [street(-8), ...grade.map(([, h]) => h - datum), street(349)];
  const height = (s: number) => {
    if (s <= breaks[0]) return heights[0];
    for (let i = 1; i < breaks.length; i++) {
      if (s > breaks[i]) continue;
      const t = (s - breaks[i - 1]) / (breaks[i] - breaks[i - 1]);
      return heights[i - 1] + t * (heights[i] - heights[i - 1]);
    }
    return heights[heights.length - 1];
  };
  return { breaks, height };
}

// Jižní vstup: osa DI 1000414275826 od mostu přes podestu (141,162; −27,02;
// 190,46) na západ (134,111; −26,929; 188,43), DI 1000414275763 na východ
// (148,813; −26,972; 188,51). ZPS hranice schodiště 100021137348/359,
// vnitřní členění 100024492607/612/618. Pravoúhlá herní aproximace,
// poslední stupeň na obou stranách dle místního DMR místo rozdílu do 12 cm.
export function legiiStairs(
  at: (s: number, u: number) => [number, number], height: (s: number) => number, datum: number,
  ground: (x: number, z: number) => number,
) {
  const landing = 190.46 - datum;
  const left = 138.07, right = 144.54, center = (left + right) / 2;
  const run = (s: number, u: number, t: number, v: number, hw: number, ha: number, hb: number) => {
    const [ax, az] = at(s, u), [bx, bz] = at(t, v);
    return { ax, az, bx, bz, hw, ha, hb };
  };
  const lower = (s: number, edge: number) => run(s, -27, edge, -27, 1.5, ground(...at(s, -27)), landing);
  return {
    flights: [
      lower(134.111, left), lower(148.813, right),
      run(center, -25.5, center, -8.35, (right - left) / 2, landing, height(center)),
    ],
    platform: run(left, -27, right, -27, 1.5, landing, landing),
  };
}
