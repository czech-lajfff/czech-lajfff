// OSM 481427431 → 481427429, od jihu k severu. d roste k Vltavě.
// DMR v ulici u zadní stěny (-670, -320) je 4 m nad hladinou tohoto úseku.
export const tollhouse = 481427431, shed = 481427429;
export const tollhousePart = (id: number) => id === tollhouse || id === 481427430 || id === shed;
export const floorY = 4;
const len = Math.hypot(6.3,11.3);
export function tollPoint(s: number,d: number): [number,number] {
  return [-665.6+(6.3*s+11.3*d)/len, -310.7+(-11.3*s+6.3*d)/len];
}
export function tollRect(l:number,r:number,b:number,f:number) {
  return Float32Array.from([...tollPoint(l,b),...tollPoint(r,b),...tollPoint(r,f),...tollPoint(l,f)]);
}
export function tollWing(id:number) {
  if (id===tollhouse) return {l:0,r:6.2,b:-4.8,eave:7.16,rise:1.04};
  if (id===shed) return {l:7.8,r:13,b:-3.7,eave:5.72,rise:1.28};
  return {l:6.2,r:7.8,b:-3.45,eave:6.6,rise:.69};
}
export const southWall = {l:-7,r:0,b:-3.2,f:0,y:floorY};
export const landing = {l:13,r:23,b:-3.9,f:-1.6,y:1.75};
export const quaySteps = [
  ...Array.from({length:12},(_,i)=>({l:20.6,r:22.6,b:-9.3+i*.45,f:-9.3+(i+1)*.45,y:3.79-i*.17})),
  ...Array.from({length:9},(_,i)=>({l:23+i*.32,r:23+(i+1)*.32,b:-3.55,f:-1.6,y:1.75-(i+1)*.17})),
];

// Malé půdorysy chybějí v lod.bin. Doplňují se jen při kresbě přehledu,
// i při pozdním přepnutí IPR. Záznamy zůstávají beze změny.
export function tollhouseOverview(buildings: readonly {id:number}[]) {
  return [tollhouse,481427430,shed].filter(id=>!buildings.some(b=>b.id===id)).map(id=>{
    const {l,r,b,eave,rise}=tollWing(id);
    return {id,p:tollRect(l,r,b,0),h:eave+rise};
  });
}
export const southRail = {l:southWall.l+.08,r:southWall.r,b:-.2,f:-.13,y:southWall.y+1.04};
