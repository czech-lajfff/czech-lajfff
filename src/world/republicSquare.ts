// Náměstí Republiky od Obecního domu. Členění historických průčelí podle
// snímku Paula Koreckého z 14. 8. 2018, rozměry otvorů odhadem.
import { Color } from 'three';
import { portalParts, type PortalMesh, type P } from './portalParts';
import { SOFT_PANE } from './shopRooms';

export const BARRACKS = 386450646, JOSEPH = 651982787;
// OSM z t_1_-1. Obálka z lod.bin zasahuje do náměstí před zalomeným průčelím.
export const BARRACKS_PLAN = new Float32Array([
  519.7,-204.1, 520.3,-205, 521.3,-205.1, 521.7,-204.3, 530.8,-227.2, 538.4,-244.2,
  552.7,-233.5, 539.7,-202, 539.1,-198.4, 539.8,-185.5, 540.7,-182, 557.4,-151.3,
  554.4,-149.5, 556.2,-146.6, 544.1,-139.6, 537,-151.9, 529.1,-166.3, 523.5,-177.4,
  522.6,-177, 521.6,-177, 521.1,-177.4, 521,-178.4, 521.6,-178.8, 521.3,-184.2,
  520.8,-184.2, 520,-197.5, 520.5,-197.6, 520.3,-202.8, 519.7,-203.2,
]);
export const squareEdge = (id: number, i: number) => id === JOSEPH ? i === 2 : id === BARRACKS && i >= 14 && i <= 16;
const trim = new Color('#efe2cc'), glass = new Color('#3c4143'), oak = new Color('#544234');
const stone = new Color('#ac957c'), shade = new Color('#806957');

export function squareFront(gb: PortalMesh, id: number, p: ArrayLike<number>, base: number, eave: number, tile?: [number, number]) {
  const mesh: PortalMesh = tile ? {
    setColor: c => gb.setColor(c), tri: (a,b,c) => gb.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz) => gb.vert(x,y,z,nx,ny,nz,...tile,1),
  } : gb;
  const h = eave - base;
  for (const i of id === JOSEPH ? [2] : [14,15,16]) {
    const k = i * 2;
    const { flat, quad, half, box, pane } = portalParts(mesh, base, [p[k+2],p[k+3]], [p[k],p[k+1]]);
    const fan = (x: number, y: number, r: number, d: number, circle = false) => {
      const n = tile ? 4 : 8;
      const point = (j: number): P => [x+r*Math.cos(j*Math.PI/n),y+r*Math.sin(j*Math.PI/n),d];
      for (let j = 0; j < (circle ? 2*n : n); j++) {
        const tip = point(j+1);
        quad([x,y,d],point(j),tip,tip,[0,0,1]);
      }
    };
    const arch = (x: number, bottom: number, spring: number, r: number, d: number, color: Color) => {
      gb.setColor(color);
      flat(x-r,x+r,bottom,spring,d);
      fan(x,spring,r,d);
    };
    if (id === JOSEPH) {
      gb.setColor(stone);
      box(-half,half,h-.46,h,0,.26);
      fan(0,h*.72,1.52,.09,true);
      gb.setColor(glass);
      fan(0,h*.72,1.26,.16,true);
      arch(0,-.3,3.3,1.82,.12,stone);
      arch(0,-.3,3.3,1.38,.21,oak);
      for (const x of [-4.6,4.6]) arch(x,1.7,4.15,.59,.08,glass);
      if (!tile) {
        gb.setColor(shade);
        box(-2.1,2.1,5.25,5.54,0,.38);
        flat(-.84,.84,5.55,7,.1);
        gb.setColor(stone);
        fan(0,7,.84,.13);
        flat(-.06,.06,-.2,4.6,.25);
      }
      continue;
    }
    const step = (h-4.1)/3, pitch = half*2/3;
    gb.setColor(trim);
    box(-half,half,h-.38,h,0,.36);
    flat(-half,half,3.65,4.1,.11);
    for (let j=0; j<3; j++) {
      const x = (j-1)*pitch;
      gb.setColor(trim);
      flat(x-pitch*.5,x-pitch*.5+.32,-.4,h-.38,.07);
      gb.setColor(i === 15 && j === 1 ? oak : glass);
      const ground = () => flat(x-pitch*.42,x+pitch*.42,-.25,3.55,.09);
      if (tile || (i === 15 && j === 1)) ground();
      else pane(SOFT_PANE+i*10+j, 2, 2*half, ground);
      if (i === 15 && j === 1) {
        gb.setColor(trim);
        box(x-pitch*.48,x+pitch*.48,3.4,3.67,0,.72);
      }
      for (let row=0; row<3; row++) {
        const y = 4.1+step*row, r = Math.min(.54,pitch*.13);
        const spring = y+step*.83-r;
        for (const side of [-1,1]) {
          const s = x + side*(r+.09);
          arch(s,y+.29,spring,r+.15,.09,trim);
          const opening = () => arch(s,y+.46,spring,r,.16,glass);
          if (tile) opening();
          else pane(SOFT_PANE+i*10+j, 3+row, 2*half, opening); // obě půlky sdruženého okna jsou jedna místnost
          if (!tile) {
            gb.setColor(trim);
            flat(s-.04,s+.04,y+.46,spring+r,.2);
            flat(s-r,s+r,spring-.08,spring,.2);
          }
        }
        gb.setColor(trim);
        flat(x-2*r-.34,x+2*r+.34,y+.2,y+.36,.21);
      }
    }
    if (!tile) for (let x=-half+.25; x<half; x+=.55) flat(x-.1,x+.1,h-.65,h-.38,.2);
  }
}

// Oba zbytky obrysu sv. Josefa převzaly výšku celé stavby. Přístavek
// před klášterem končí pod okapem kostela, výška je odhad z fotografie.
export function josephAnnex(b: {id: number; p: ArrayLike<number>}) {
  return b.id === 31696345 && b.p.length === 10 && Math.abs(b.p[0]-559.5)<.2 && Math.abs(b.p[1]+131)<.2;
}
