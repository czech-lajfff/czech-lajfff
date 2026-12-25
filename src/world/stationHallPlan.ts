// Kolejová hala hlavního nádraží: dvoulodní ocelová konstrukce nad nástupišti 1 až 4 (1901–1909, konstrukce dokončena 1906).
// Rámec je v landmarkRules.TOWERS (`stationHall`): +x podél kolejí k severu, +z od Fantovy budovy k Vinohradům, y od temene kolejnic.
//
// Prameny: 66,65 × 233,2 m a výška 18 m (Metrostav, zpráva o opravě střechy 2015–2017), 21 příčných vazeb po třech sloupech
// (Nadace ABF, Stavba roku 2018), poloha a výšky střechy podle modelu budov IPR Praha (CC BY 4.0), členění podle fotografií
// (docs/visuals/kolejova-hala.md).

/** půl délky konstrukce, přesah střechy za čelní stěnu, počet vazeb */
export const HALF = 116.6, OVERHANG = 2, FRAMES = 21;
/** osa krajní řady sloupů, líc střechy u okapu, výška okapu a úžlabí, výška vrcholu lodi */
export const COLUMN = 33.3, SPAN = 16.65, EDGE = 17.1, EAVE = 12.07, CREST = 19.15;
/** střed lodi (záporná u Fantovy budovy) */
export const NAVES = [-EDGE, EDGE] as const;
/** poloměr střechy a elipsa vnitřního pásu vazby: střed ve výšce RIB_Y, výška RIB_R, polovina rozponu RIB_U (dosedá na sokl sloupu) */
export const ROOF_R = (EDGE ** 2 + (CREST - EAVE) ** 2) / (2 * (CREST - EAVE)), RIB_Y = 2.75, RIB_R = 15.15, RIB_U = 16.05;
/** zasklený pruh: polovina šířky, konec podél haly, rozteč a výška hřebenových světlíků */
export const GLASS = 9, GLASS_END = 102.3, SKYLIGHTS = 72, RIDGE = 1.4;
/** spodní hrana čelní a boční prosklené stěny nad kolejí: pod ní projede souprava i trolej */
export const BOTTOM = 6.9;
/** u Fantovy budovy začíná sklo až nad střechou 1. nástupiště */
export const WEST_BOTTOM = 8.6;
/** patka vazby (podél × napříč) a výška jejího plechového soklu nad kolejí */
export const FOOT = { w: 0.95, d: 1.1, top: 3.1 } as const;

/** staničení vazeb; krajní dvě stojí v rovině čelních stěn */
export const frames = (): number[] => Array.from({ length: FRAMES }, (_, i) => (HALF - OVERHANG) * (2 * i / (FRAMES - 1) - 1));
/** výška střechy ve vzdálenosti `u` od osy lodi */
export const roofY = (u: number): number => CREST - ROOF_R + Math.sqrt(ROOF_R ** 2 - u * u);
/** bod vnitřního pásu: úhel 0 = patka na straně +z, π = na straně −z; vrací [u, y] */
export const ribAt = (t: number, r = RIB_R): [number, number] => [(r + RIB_U - RIB_R) * Math.cos(t), RIB_Y + r * Math.sin(t)];
/** výška vnitřního pásu ve vzdálenosti `u` od osy lodi a polovina jeho světlosti ve výšce `y` */
export const ribTop = (u: number): number => RIB_Y + RIB_R * Math.sqrt(Math.max(0, 1 - (u / RIB_U) ** 2));
export const ribHalf = (y: number): number => RIB_U * Math.sqrt(Math.max(0, 1 - ((y - RIB_Y) / RIB_R) ** 2));
/** výška střechy v místě rámce, mimo ni nic */
export function hallRoof(x: number, z: number): number | undefined {
  if (Math.abs(x) > HALF || Math.abs(z) > 2 * EDGE) return undefined;
  return roofY(Math.abs(z) - EDGE);
}
/** patky 21 × 3: střed v rámci haly */
export const feet = (): [number, number][] => frames().flatMap((x): [number, number][] => [-COLUMN, 0, COLUMN].map((z) => [x, z]));
