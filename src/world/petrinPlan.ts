// Osy průčelí a půdorysy nosných částí v metrech pro kresbu i kolize.
export const PETRIN_CHURCH = 27581155;
export const CALVARY = 27581157;
export function isPetrinChurch(id: number): boolean {
  return id === PETRIN_CHURCH || id === CALVARY;
}
export function petrinAxis(id: number) {
  return id === CALVARY ? [[-1781,478],[-1781,480]] as const
    : [[-1813.6,492.8],[-1793.6,490.8]] as const;
}
export const nave = [-14.53,14.4,3.96,8.65,13.2] as const;
// Střed s,d, poloviční šířka a hloubka, spodní a horní výška.
export const chapelBody = [0,0,3.2,2.7,-1,6.1] as const;
export const crossing = [0,1.11,7.36,5.9,-1,9.9] as const;
export const facade = [0,-5,3.27,1.45,-1,10.2] as const;
export const towers = [-5.15,5.15].map(s => [s,-4.97,1.91,1.92,-1,15.87] as const);

// Při pohledu od severu je západní věž vpravo.
export const doorS = towers[0][0], doorD = towers[0][1]-towers[0][3];
export const threshold = [doorS,doorD-.39,1.08,.41,-.1,.30] as const;
export const front = [[1.24,-7.16],[1.65,-6.82],[2.91,-6.56],[3.25,doorD]] as const;

export function petrinPoint(id: number, s: number, d: number) {
  const [[ax,az],[bx,bz]] = petrinAxis(id);
  const length = Math.hypot(bx-ax,bz-az), ux = (bx-ax)/length, uz = (bz-az)/length;
  return [(ax+bx)/2+ux*s-uz*d,(az+bz)/2+uz*s+ux*d] as const;
}

export function petrinSolids(id: number, base: number) {
  const point = (s: number,d: number) => petrinPoint(id,s,d);
  const [left,right,width,eave] = nave;
  const bodies = id === CALVARY ? [chapelBody] :
    [[(left+right)/2,0,(right-left)/2,width,-1,eave],crossing,facade,...towers];
  const solids = bodies.map(([s,d,w,h,lo,hi]) => ({
    p: [...point(s-w,d-h),...point(s+w,d-h),...point(s+w,d+h),...point(s-w,d+h)],
    base: base+lo, top: base+hi,
  }));
  if (id === PETRIN_CHURCH) {
    const arc = [-1,1].flatMap(sign => {
      const side = front.map(([s,d]) => point(sign*s,d));
      return sign < 0 ? side.reverse() : side;
    });
    solids.push({ p: [...arc.flat(),...point(3.25,-6.4),...point(-3.25,-6.4)], base: base-1, top: base+9.6 });
  }
  return solids;
}

export function petrinThreshold() {
  const [s,d,w,h] = threshold;
  return [[-w,-h],[w,-h],[w,h],[-w,h]].flatMap(([x,z]) => petrinPoint(PETRIN_CHURCH,s+x,d+z));
}
