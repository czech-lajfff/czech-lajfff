// ODbL 1.0, © přispěvatelé OpenStreetMap. Zjednodušené obrysy čtyř dílů viz docs/visuals/muzeum-prahy.md.
import heights from '../data/florencRoof.json';

export const MUSEUM_CENTRE = 456579949, MUSEUM_WINGS = 521151612;
const EAST = 521153305, WEST = 521153306;
export const isFlorencMuseum = (id: number) => id === MUSEUM_CENTRE || id === MUSEUM_WINGS || id === EAST || id === WEST;
export const datum = 185.1;
const west = Math.max(...heights.west), east = Math.max(...heights.east);
export function florencTop(id: number): number | undefined {
  switch (id) {
    case MUSEUM_CENTRE: return heights.pediment - datum;
    case MUSEUM_WINGS: return Math.max(west,east) - datum;
    case WEST: return west - datum;
    case EAST: return east - datum;
  }
}

// Osa s roste k západu, d směrem do parku. Tytéž hrany pro portál, apsidu i kolizi.
export const plan = { half:6.45, face:.45, back:-24.5, end:29.2, street:-5.6, yard:-22.4 };
export function museumPoint(s: number,d: number): [number,number] {
  const scale=1/Math.hypot(1,.34);
  return [1226-(s+.34*d)*scale,-288+(.34*s-d)*scale];
}
const { half,face,back,end,street,yard }=plan;
export const apsePlan = Array.from({length:9},(_,i)=>[half*Math.cos(i*Math.PI/8),back-5.4*Math.sin(i*Math.PI/8)]);
const centre = [...museumPoint(-half,face),...museumPoint(half,face),...apsePlan.flatMap(([s,d])=>museumPoint(s,d))];
const wing = (sign:number) => [
  ...museumPoint(sign*half,street),...museumPoint(sign*end,street),
  ...museumPoint(sign*end,yard),...museumPoint(sign*half,yard),
];
// Tenké pásy už leží uvnitř obou hotových křídel. Jejich původní obrysy by přidaly další zdi.
export function museumWalls(id: number,base: number) {
  if (id===MUSEUM_CENTRE) return [{p:centre,base,top:heights.centreEave-datum}];
  if (id===MUSEUM_WINGS) return [1,-1].map(sign=>({p:wing(sign),base,top:heights.wingEave-datum}));
  return [];
}
