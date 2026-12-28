// ODbL 1.0, © přispěvatelé OpenStreetMap. Zjednodušení viz docs/visuals/divadlo-vinohrady.md.
import h from '../data/vinohradyTheatreRoof.json';

export const THEATRE = 642556646;
const parts = new Set([THEATRE,29199147,642572571,642572572,642572574,642572577,642572579,642572580]);
export const isVinohradyTheatre = (id:number) => parts.has(id);
export const datum = 185.1;
// s doprava při pohledu z náměstí, d ven z průčelí
const t=1/Math.hypot(1,.273);
export function point(s:number,d:number): [number,number] {
  return [1122.15+(s-.273*d)*t,1273.1+(.273*s+d)*t];
}
export type Block = { l:number; r:number; back:number; front:number; eave:number; top:number };
const block=(l:number,r:number,back:number,front:number,eave:number,top=eave):Block=>({l,r,back,front,eave,top});
export const foyer=block(-9,9,-14,0,h.eave,h.ridge);
export const hall=block(-9,9,-37,-14,h.eave,h.lanternRidge);
export const stage=block(-12,12,-55,-37,h.stageEave,h.stageRidge);
export const rear=block(-12,12,-63,-55,h.rearEave,h.rearRidge);
export const upperStage=block(-7,7,-50,-42,h.stageUpperEave,h.stageRidge);
export const lantern=block(-2.5,2.5,-30,-16,h.lanternEave,h.lanternRidge);
export const pylons=[-7.15,7.15].map(s=>block(s-1.6,s+1.6,-3.3,0,263.1));
const wings=[block(-20,-9,-14,-3.5,h.eave,h.ridge),block(9,20,-14,-3.5,h.eave,h.ridge)];
export const capInset=.88;
export function wingCap({l,r,back,front,top}:Block) {
  return block(l+capInset,r-capInset,back+capInset,front-capInset,top,top);
}
export const capHeight=.38;
export const mansardSkirt=.45;
export function wingMansard(west:boolean):Block {
  return west
    ? block(-18,-12.7,-11.5,-5.4,h.westMansardShoulder,h.westMansardTop)
    : block(13.3,18.4,-11.3,-5.3,h.eastMansardShoulder,h.eastMansardTop);
}
function mansardCore(p:Block):Block {
  // Jádro končí pod šikmým pláštěm. Poloměr postavy dosáhne k jeho stěnám ještě z okolní střechy.
  const inset=.28;
  const {l,r,back,front,eave}=p;
  return block(l+inset,r-inset,back+inset,front-inset,h.ridge+(eave-h.ridge)*inset/mansardSkirt);
}

export const blocks=[foyer,hall,stage,rear,...wings,
  block(-16,-9,-37,-14,h.west),block(9,16,-37,-14,h.east),
  block(-18,-12,-63,-37,h.west),block(12,18,-63,-37,h.east)];

// Celý model včetně obou dílů 29199147 patří jednomu záznamu i ve vzdálené dlaždici.
export function theatreWalls(id:number,base:number) {
  if(id!==THEATRE) return [];
  const column=({l,r,back,front,eave}:Block,base:number)=>({
    p:[...point(l,front),...point(r,front),...point(r,back),...point(l,back)],base,top:eave-datum,
  });
  return [
    ...blocks.map(p=>column(p,base)),
    column(upperStage,h.stageShoulder-datum),
    column(lantern,h.ridge-datum),
    ...wings.map(p=>column(wingCap(p),p.top-capHeight-datum)),
    ...wings.map(p=>column(mansardCore(wingMansard(p.r<0)),h.ridge-datum)),
    ...pylons.map(p=>column(p,h.eave-datum)),
  ];
}
export function theatreTop(id:number,p:ArrayLike<number>) {
  if(!isVinohradyTheatre(id)) return;
  if(id===THEATRE || id===642572574) return h.stageRidge-datum;
  if(id===29199147) {
    // Znaménko průmětu na osu s nezávisí na počátečním bodě obrysu.
    let side=0;
    for(let i=0;i<p.length;i+=2) side+=p[i]-1122.15+.273*(p[i+1]-1273.1);
    return (side<0?h.west:h.east)-datum;
  }
  return (id===642572579 || id===642572580?pylons[0].top:h.ridge)-datum;
}
