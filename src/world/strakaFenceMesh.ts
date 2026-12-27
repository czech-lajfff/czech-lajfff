import { Color } from 'three';
import { portalParts, type PortalMesh } from './portalParts';
import { strakaFence, strakaFenceHeight } from './strakaGarden';

// https://commons.wikimedia.org/wiki/File:Academia_de_Straka,_Praga,_República_Checa,_2022-07-02,_DD_32.jpg
const stone = new Color('#d5c3a3'), cap = new Color('#ebdaba'), iron = new Color('#293631');

export function strakaFenceMesh(g: PortalMesh, north: boolean, height: (x:number,z:number)=>number) {
  const bars: { x:number; y:number; z:number; draw:()=>void }[] = [];
  for (const {ax,az,bx,bz,ay,by,last} of strakaFence(north,height)) {
    const {quad,box} = portalParts(g,0,[ax,az],[bx,bz]);
    const r = Math.hypot(bx-ax,bz-az)/2;
    const y = (s:number) => ay+(by-ay)*(s+r)/(2*r);
    function pillar(s:number) {
      function slab(w:number,lo:number,hi:number) {
        box(s-w,s+w,lo,hi,-w,w,false);
        quad([s-w,lo,-w],[s+w,lo,-w],[s+w,hi,-w],[s-w,hi,-w],[0,0,-1]);
      }
      g.setColor(stone);
      slab(.25,y(s)-.4,y(s)+2.12);
      g.setColor(cap);
      slab(.31,y(s)+2.12,y(s)+2.25);
    }
    pillar(-r);
    if (last) pillar(r);
    const a=-r+.24,b=r-.24;
    function rail(lo:number,hi:number,w:number) {
      for (const sign of [-1,1]) {
        const d=sign*w;
        quad([a,y(a)+lo,d],[b,y(b)+lo,d],[b,y(b)+hi,d],[a,y(a)+hi,d],[0,0,sign]);
      }
      quad([a,y(a)+hi,-w],[b,y(b)+hi,-w],[b,y(b)+hi,w],[a,y(a)+hi,w],[0,1,0]);
    }
    g.setColor(stone);
    rail(-.45,.42,.18);
    g.setColor(iron);
    rail(.54,.60,.04);
    rail(1.86,1.93,.04);
    // Každá třetí tyč drží siluetu mříže v dálce. Blízký detail doplní
    // zbývající dvě bez překryvu se základní geometrií.
    const n = Math.round((b-a)/.21);
    function verticals(detail: boolean) {
      g.setColor(iron);
      for(let i=0;i<n;i++) {
        const permanent = i % 3 === 1;
        if (permanent === detail) continue;
        const s=a+(i+.5)*(b-a)/n, lo=y(s)+.42, hi=y(s)+strakaFenceHeight;
        for(const sign of [-1,1]) quad([s-.019,lo,0],[s+.019,lo,0],[s+.019,hi,0],[s-.019,hi,0],[0,0,sign]);
      }
    }
    verticals(false);
    bars.push({ x:(ax+bx)/2, y:y(0)+1.2, z:(az+bz)/2, draw: () => verticals(true) });
  }
  return bars;
}
