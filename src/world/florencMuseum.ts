// Muzeum Prahy. Obrysy OSM 456579949, 521151612, 521153305 a 521153306.
// ODbL 1.0, © přispěvatelé OpenStreetMap. Zjednodušení a předloha viz docs/visuals/muzeum-prahy.md.
import { Color } from 'three';
import heights from '../data/florencRoof.json';
import { BAY_W, FLOOR_H, packFacade } from './facade';
import { portalParts, type P, type PortalMesh } from './portalParts';

import { MUSEUM_CENTRE, MUSEUM_WINGS, apsePlan, datum, museumPoint, plan } from './florencMuseumPlan';

// Místní osa s roste k západu, d směrem do parku. Všechna křídla sdílejí nulu Vltavy.
const plaster = new Color('#ce9e70'), stone = new Color('#e5bd8c'), shadow = new Color('#946747');
const slate = new Color('#526562'), glass = new Color('#41494c'), oak = new Color('#634634');
const front: P = [0,0,1], rear: P = [0,0,-1], up: P = [0,1,0];
export function florencMuseum(g: PortalMesh, id: number, tile?: [number,number], support = false) {
  // Dva tenké obvodové pásy jsou součástí společných křídel. Ve vzdálených datech chybí.
  if (id !== MUSEUM_CENTRE && id !== MUSEUM_WINGS) return;
  const fine = !tile && !support;
  const axisA = museumPoint(-10,0), axisB = museumPoint(10,0);
  const mesh: PortalMesh = tile ? {
    setColor: c => g.setColor(c), tri: (a,b,c) => g.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz) => g.vert(x,y,z,nx,ny,nz,...tile,1),
  } : g;
  const { quad, flat, box } = portalParts(mesh,-datum,axisA,axisB);
  const { centreEave, pediment, backRidge, wingEave, attic } = heights;
  const { half,face,back,end,street,yard } = plan;
  const bottom = 187;
  // Boky a zadní stěny dostanou dvě řady oken z téhož shaderu jako průčelí.
  function windowWall(a: P, b: P, out: P, bays: number, top=wingEave) {
    const width=bays*BAY_W;
    const surface: PortalMesh = {
      setColor: c => g.setColor(c), tri: (i,j,k) => g.tri(i,j,k),
      vert: (x,y,z,nx,ny,nz) => {
        if (tile) return g.vert(x,y,z,nx,ny,nz,...tile,0);
        const t=1/Math.hypot(1,.34);
        const s=(-(x-1226)+.34*(z+288))*t, d=(-.34*(x-1226)-(z+288))*t;
        const u=(a[0]===b[0] ? (d-a[2])/(b[2]-a[2]) : (s-a[0])/(b[0]-a[0]));
        return g.vert(x,y,z,nx,ny,nz,u*width,(y+datum-191)*3*FLOOR_H/(top-191),width,packFacade(3*FLOOR_H,0));
      },
    };
    portalParts(surface,-datum,axisA,axisB).quad(a,b,[b[0],top,b[2]],[a[0],top,a[2]],out);
  }
  // Rámy a oblouky v průčelí. Skla jsou výřezy z běžného okna včetně nočního světla.
  function windowAt(s: number, low: number, high: number, w: number, d: number, arch: boolean) {
    g.setColor(shadow);
    flat(s-w-.13,s+w+.13,low-.14,high+.13,d);
    g.setColor(plaster);
    const at = (u: number,v: number) => {
      const t = 1/Math.hypot(1,.34), x=s+(2*u-1)*w;
      return g.vert(1226-(x+.34*(d+.025))*t,low-datum+v*(high-low),-288+(.34*x-d-.025)*t,
        -.34*t,0,-t, (Math.round(s/3.7)+9.5)*BAY_W+(u-.5)*.95,
        (low>198 ? 2 : 1)*FLOOR_H+1.23+v*1.41,19*BAY_W,packFacade(3*FLOOR_H,0));
    };
    const a=at(0,0), b=at(1,0), c=at(1,1), e=at(0,1);
    g.tri(a,b,c); g.tri(a,c,e);
    if (arch) {
      for (let i=0;i<8;i++) {
        const arc=(k:number,r:number):P=>[s+Math.cos(k*Math.PI/8)*r,high+Math.sin(k*Math.PI/8)*r,d+.04];
        const centre:P=[s,high,d+.04];
        g.setColor(glass);
        quad(arc(i,w),arc(i+1,w),centre,centre,front);
        g.setColor(stone);
        quad(arc(i,w),arc(i,w+.18),arc(i+1,w+.18),arc(i+1,w),front);
      }
    }
    g.setColor(stone);
    flat(s-w-.2,s+w+.2,low-.2,low-.08,d+.055);
  }
  if (id === MUSEUM_WINGS) {
    for (const sign of [-1,1]) {
      const near=sign*half, far=sign*end, l=Math.min(near,far), r=Math.max(near,far);
      const [inner,outer]=sign>0 ? heights.west : heights.east;
      const a:P=[near,inner,-14], b:P=[sign*(sign>0?20.43:21.48),outer,-14];
      g.setColor(slate);
      for (const d of [street,yard]) quad([near,wingEave,d],[far,wingEave,d],b,a,up);
      quad([far,wingEave,street],[far,wingEave,yard],b,b,up);
      if (support) continue;
      g.setColor(plaster);
      if (tile) windowWall([l,bottom,street],[r,bottom,street],front,6);
      else flat(l,r,bottom,wingEave,street);
      windowWall([l,bottom,yard],[r,bottom,yard],rear,6);
      windowWall([far,bottom,street],[far,bottom,yard],[sign,0,0],4);
      g.setColor(stone);
      box(l,r,wingEave-.28,attic,street-.32,street+.22);
      quad([l,wingEave,street-.32],[r,wingEave,street-.32],[r,attic,street-.32],[l,attic,street-.32],rear);
      if (!fine) continue;
      box(l,r,200.65,201.03,street,street+.27);
      box(l,r,206.62,206.94,street,street+.4);
      for(let i=0;i<6;i++) {
        const s=near+sign*(i+.5)*(end-half)/6;
        windowAt(s,196,199,.88,street+.035,true);
        windowAt(s,202.1,205.7,.98,street+.035,false);
        g.setColor(shadow);
        flat(s-.65,s+.65,192.05,193.85,street+.025);
        g.setColor(stone);
        box(s-.45,s+.45,wingEave,attic+.09,street+.22,street+.31);
      }
    }
    return;
  }
  const ridge:P=[0,pediment,face], hip:P=[0,backRidge,back];
  g.setColor(slate);
  for(const sign of [-1,1]) quad([sign*half,centreEave,face],[sign*half,centreEave,back],hip,ridge,up);
  // Půlkruhový závěr za křídly.
  const apse=(i:number,y:number):P=>[apsePlan[i][0],y,apsePlan[i][1]];
  for(let i=0;i<8;i++) {
    g.setColor(slate);
    quad(apse(i,centreEave),apse(i+1,centreEave),hip,hip,up);
    g.setColor(plaster);
    const t=(i+.5)*Math.PI/8;
    quad(apse(i,bottom),apse(i+1,bottom),apse(i+1,centreEave),apse(i,centreEave),[Math.cos(t),0,-Math.sin(t)]);
  }
  if (support) return;
  g.setColor(plaster);
  for(const sign of [-1,1]) {
    const s=sign*half;
    quad([s,bottom,face],[s,bottom,back],[s,centreEave,back],[s,centreEave,face],[sign,0,0]);
  }
  if (tile) windowWall([-half,bottom,face],[half,bottom,face],front,3,centreEave);
  else flat(-half,half,bottom,centreEave,face);
  g.setColor(stone);
  quad([-half,centreEave,face],[half,centreEave,face],ridge,ridge,front);
  box(-6.75,6.75,centreEave-.56,centreEave,face,face+.52);
  if (!fine) return;
  g.setColor(shadow);
  const peak:P=[0,pediment-.48,face+.04];
  quad([-5.05,centreEave+.12,face+.04],[5.05,centreEave+.12,face+.04],peak,peak,front);
  for(const sign of [-1,1]) {
    const s=sign*4.05;
    windowAt(s,196,199.45,.77,face+.04,false);
    windowAt(s,201.3,204.05,.77,face+.04,false);
    windowAt(s,206.2,207.5,.77,face+.04,false);
    g.setColor(stone);
    box(sign*5.7-.41,sign*5.7+.41,194.65,210.65,face,face+.32);
    box(sign*2.7-.22,sign*2.7+.22,200.9,210.65,face,face+.35);
  }
  windowAt(0,195.55,199.51,1.58,face+.05,false);
  windowAt(0,201.45,206.37,1.85,face+.05,true);
  g.setColor(stone);
  box(-6.7,6.7,200.55,201.04,face,face+.7);
  box(-2.2,2.2,194.8,195.12,face,face+.42);
  g.setColor(oak);
  flat(-1.51,1.51,190.4,194.8,face+.08);
}
