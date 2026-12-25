// Výšky povrchových pásů sdílené geometrií silnic a chodci; všechny hodnoty jsou metry nad terénem.
const RANK: Record<string, number> = {
  motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2,
  residential: 2, busway: 2, living_street: 1, service: 0, service_minor: 0,
};

export const roadRank = (cls: string): number => RANK[cls.replace('_link', '')] ?? 1;

/** povrch vozovky se v křižovatkách zvedá podle její třídy */
export const carriageLift = (cls: string): number => 0.04 + roadRank(cls) * 0.004;

/** horní plocha chodníku nad terénem */
export const SIDEWALK_LIFT = 0.12;
/** pěší pásy a zebry leží těsně nad terénem, aby se nehádaly s clipmapou */
export const FOOTWAY_LIFT = 0.035;
export const PEDESTRIAN_LIFT = 0.05;
export const CROSSING_LIFT = 0.075;
