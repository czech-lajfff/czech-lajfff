import { Color } from 'three';
import roof from '../data/korunaRoof.json';
import { BAY_W, FLOOR_H, packFacade } from './facade';
import type { PortalMesh } from './portalParts';
import { triangulateBuildingShape } from './buildingTriangulation';

export const KORUNA = 31776858;
export const KORUNA_EAVE = roof.prikopy - roof.foot;
export const korunaStone = new Color('#b8ae98');
const slate = new Color('#505055'), rim = new Color('#d1c5a6'), brass = new Color('#ba9959');
// ODbL 1.0, © přispěvatelé OpenStreetMap, https://www.openstreetmap.org/way/31776858
// Celý obrys OSM i v dálce. Na zástupném obdélníku by věž stála mimo nároží.
export const KORUNA_PLAN = new Float32Array([
  223.8,339.5,213,328.6,215.3,326,234.7,345.3,244,337.1,247.8,340.9,250,338.9,
  264,354.1,263,355.2,264.5,356.5,252.6,368.7,252.9,369,242.8,378.2,232.2,388.4,
  229.9,386.4,228.6,387.6,227.3,386.3,217.5,394.3,217.2,393.9,217,394.1,210,386.8,
  210.2,386.6,191.4,366.5,190.6,367.1,184,360.1,203.6,338.9,209.5,345.1,214.2,349.5,
]);

// Souřadnice [x,z,Bpv]. Společná krytina pro kresbu, chůzi i vzdálený blok.
export function korunaRoof(g: PortalMesh, base: number, tile?: [number,number], support = false) {
  const offset = base - roof.foot;
  const point = (i: number, h = roof.prikopy) => [KORUNA_PLAN[i*2], KORUNA_PLAN[i*2+1], h];
  const vertex = ([x,z,h]: number[], nx: number, ny: number, nz: number, u=0, len=0) =>
    tile ? g.vert(x,h+offset,z,nx,ny,nz,...tile,len ? 0 : 1)
      : g.vert(x,h+offset,z,nx,ny,nz,u,len ? h-roof.tower[2]+FLOOR_H : 0,len,len ? packFacade(2*FLOOR_H,0) : 0);
  function face(a: number[], b: number[], c: number[]) {
    const x=b[0]-a[0], z=b[1]-a[1], h=b[2]-a[2], u=c[0]-a[0], v=c[1]-a[1], w=c[2]-a[2];
    const nx=h*v-z*w, ny=z*u-x*v, nz=x*w-h*u, l=Math.hypot(nx,ny,nz);
    if (l<1e-6) return;
    const k=ny<0 ? -1/l : 1/l;
    const at=(p:number[])=>vertex(p,nx*k,ny*k,nz*k);
    g.tri(at(a),at(ny<0?c:b),at(ny<0?b:c));
  }
  function strip(a: number[], b: number[], c: number[], d: number[]) {
    face(a,b,c); face(a,c,d);
  }
  const [a,b]=roof.squareBreak, [c,d]=roof.prikopyBreak, [endRidge,f,h,j]=roof.ridge;
  // Konec hřebene v modelu IPR přesahuje ústupek obrysu OSM. Zkrátit po ose.
  const e=[endRidge[0]*.8+f[0]*.2,endRidge[1]*.8+f[1]*.2,endRidge[2]];
  const street=(i:number)=>point(i,roof.square);
  g.setColor(korunaStone);
  for(let i=17;i<24;i++) strip(point(i),street(i),street(i+1),point(i+1));
  face(point(17),a,street(17));
  face(point(24),street(24),c);
  g.setColor(slate);
  // Mansardový pás sleduje i mělké výstupky na Václavském náměstí.
  fill([street(17),street(18),street(19),street(20),street(21),a]);
  strip(street(21),street(22),b,a);
  face(street(22),street(23),b);
  strip(street(23),street(24),c,b);
  strip(point(24),point(25),d,c);
  strip(a,b,f,e); strip(b,c,h,f); strip(c,d,j,h);
  // Dvorní část je zjednodušená, bez prosklené kopule pasáže.
  function fill(ring: number[][]) {
    for(const [i,k,l] of triangulateBuildingShape(ring.map(([x,y])=>({x,y})),[]))
      face(ring[i],ring[k],ring[l]);
  }
  fill([e,f,roof.rear,point(13),point(14),point(15),point(16)]);
  fill([roof.rear,f,h,j,d,point(25),point(26),point(27),...Array.from({length:14},(_,i)=>point(i))]);
  fill([point(16),point(17),a,e]);

  // Okna mají souvislou souřadnici po obvodu, aby přes švy válce pokračovalo i noční osvětlení.
  const [cx,cz,drum]=roof.tower, n=tile ? 16 : 32, width=8*BAY_W;
  const polar=(i:number,r:number,y:number)=>[cx+r*Math.cos(i*2*Math.PI/n),cz+r*Math.sin(i*2*Math.PI/n),y];
  function belt(colour: Color,r: number,lo: number,hi: number,windows=false) {
    g.setColor(colour);
    for(let i=0;i<n;i++) {
      const t=(i+.5)*2*Math.PI/n;
      const at=(k:number,y:number)=>vertex(polar(k,r,y),Math.cos(t),0,Math.sin(t),k*width/n,windows ? width : 0);
      const a=at(i,lo), b=at(i,hi), c=at(i+1,hi), d=at(i+1,lo);
      g.tri(a,b,c); g.tri(a,c,d);
    }
  }
  const cap=roof.peak-1.6;
  if(!support) {
    belt(korunaStone,3.8,roof.prikopy,drum);
    belt(korunaStone,3.62,drum,drum+FLOOR_H,true);
    belt(korunaStone,3.62,drum+FLOOR_H,cap);
    belt(rim,3.96,drum-.48,drum+.12);
    belt(rim,3.73,cap-.32,cap);
  }
  g.setColor(slate);
  for(let i=0;i<n;i++) {
    strip(polar(i,3.96,drum+.12),polar(i+1,3.96,drum+.12),polar(i+1,3.62,drum+.12),polar(i,3.62,drum+.12));
    face(polar(i,3.73,cap),polar(i+1,3.73,cap),[cx,cz,cap+.32]);
  }
  if(support) return;
  belt(brass,3.54,cap,cap+.22);
  // Dvě řady prolamovaných zlatavých oblouků, bez figur a nápisů.
  for(let row=0;row<2;row++) for(let i=0;i<n;i++) {
    const k=i+row;
    const y=cap+row*.805+(i%2 ? .795 : .22);
    const next=cap+row*.805+(i%2 ? .22 : .795);
    // Líc i rub pásku jsou vidět skrz protější oka koruny.
    const t=(k+.5)*2*Math.PI/n;
    for(const side of [-1,1]) {
      // Oba pásky se u styku potkají, horní se směrem k vrcholu zužuje.
      const at=(index:number,height:number)=>vertex(polar(index,3.54-row*(index%2 ? 0 : .18),height),
        side*Math.cos(t),0,side*Math.sin(t));
      const a=at(k,y-.23), b=at(k,y), c=at(k+1,next), d=at(k+1,next-.23);
      if(side>0) { g.tri(a,b,c); g.tri(a,c,d); }
      else { g.tri(a,c,b); g.tri(a,d,c); }
    }
  }
}
