// Týnská škola čp. 604. Průčelí podle fotografií z náměstí
// https://commons.wikimedia.org/wiki/File:Týnská_škola.JPG
// https://commons.wikimedia.org/wiki/File:Prague_16.07.2017_Týnská_škola_(35983183184).jpg
// Datový podklad © IPR Praha, CC BY 4.0, Praha 7-1, plochy 339–345.
// Pata 192,09 m Bpv, okap 203,26, hřebeny v průčelí 207,35 a 207,39.
import { Color } from 'three';
import { BAY_W, FLOOR_H, packFacade, WINDOW } from './facade';
import { portalParts, type PortalMesh, type P } from './portalParts';

export const TYN_SCHOOL = 30825032;
export const SCHOOL_EAVE = 11.17, SCHOOL_RIDGE = 15.28;
// Slepý štít bez automatických mezipatrových říms, s omítkou podloubí.
export const SCHOOL_PLASTER_PACK = packFacade(SCHOOL_EAVE, 0, true);
export const schoolPlaster = new Color('#b99f8f');
const lime = new Color('#f4ead9'), shade = new Color('#987059'), wood = new Color('#603d29');
const umber = new Color('#826351'), slate = new Color('#807876'), clay = new Color('#a47960');
const glass = new Color('#655f58');
const dark = new Color('#362b23'), paint = new Color('#9a7863'), ochre = new Color('#ae8b68');

// První hrana OSM běží od jihu na sever. Každé sedlo kryjí čtyři pole,
// obě vnitřní čtvrtkružnice se potkávají na válcovém dříku.
export function schoolFront(gb: PortalMesh, base: number, p: ArrayLike<number>, plasterWidth: number, tile?: [number, number]) {
  const mesh: PortalMesh = {
    setColor: c => gb.setColor(c),
    tri: (a, b, c) => gb.tri(a, b, c),
    vert: (x, y, z, nx, ny, nz) => tile
      ? gb.vert(x, y, z, nx, ny, nz, ...tile, 1)
      : gb.vert(x, y, z, nx, ny, nz, x*nz-z*nx, y-base, plasterWidth, SCHOOL_PLASTER_PACK),
  };
  const { flat, quad, half, lathe, box } = portalParts(mesh, base, [p[2], p[3]], [p[0], p[1]]);
  const r = half / 10, line = 8.86, step = 1.61;
  const panel = (colour: Color, l: number, h: number, y: number, top: number, d: number) => {
    gb.setColor(colour);
    flat(l, h, y, top, d);
  };
  const arch = (x: number, y: number, radius: number, colour: Color, rim: Color, d: number, rise = radius) => {
    const n = tile ? 4 : 8;
    const at = (k: number, inset: number, depth: number): P =>
      [x + (radius-inset)*Math.cos(k*Math.PI/n), y + (rise-inset)*Math.sin(k*Math.PI/n), depth];
    const centre: P = [x, y, d];
    for (let k = 0; k < n; k++) {
      const a = at(k, 0, d), b = at(k+1, 0, d);
      gb.setColor(colour);
      quad(a, b, centre, centre, [0,0,1]);
      if (!tile) quad([a[0],a[1],-0.18], [b[0],b[1],-0.18], [x,y,-0.18], [x,y,-0.18], [0,0,-1]);
      gb.setColor(rim);
      if (!tile) quad(a, b, [b[0],b[1],-0.18], [a[0],a[1],-0.18], [0,1,0]);
      quad(at(k,0,d+0.04), at(k+1,0,d+0.04), at(k+1,0.14,d+0.04), at(k,0.14,d+0.04), [0,0,1]);
    }
  };
  const pitch = (half-1.42)/3;
  const windows = [-1,1].flatMap(side => [0,1,2].map(k => side*(1.42+(k+0.5)*pitch)));
  if (!tile) {
    // Ulička ke kostelu má u nároží hladkou stěnu. Jediné úzké okno je až za podloubím.
    const side = portalParts(mesh, base, [p[4],p[5]], [p[2],p[3]]);
    gb.setColor(shade);
    side.flat(-2.2,-1.16,4.84,7.11,0.04);
    gb.setColor(dark);
    side.flat(-2.09,-1.27,4.97,6.98,0.08);
    gb.setColor(wood);
    side.flat(-1.72,-1.64,4.97,6.98,0.1);
    // Tři osy na každé straně fresky, běžné sklo i večerní osvětlení domů.
    const dx = (p[0]-p[2])/(2*half), dz = (p[1]-p[3])/(2*half);
    const vertex = (s: number, u: number, y: number, v: number) => gb.vert(
      p[2]+dx*s-dz*0.1, base+y, p[3]+dz*s+dx*0.1, -dz, 0, dx,
      BAY_W*(Math.floor(s/pitch)+0.5)+u, FLOOR_H+v, 7*BAY_W, packFacade(2*FLOOR_H, 0));
    for (const centre of windows) {
      panel(lime,centre-0.87,centre+0.87,4.52,7.44,0.07);
      // Tenký parapet jen v šířce skla, uvnitř bílého rámu.
      box(centre-0.68,centre+0.68,4.66,4.74,0.06,0.2);
      const l = half+centre-0.65, h = half+centre+0.65;
      gb.setColor(schoolPlaster);
      const a = vertex(l,-WINDOW.half,4.74,WINDOW.sill), b = vertex(h,WINDOW.half,4.74,WINDOW.sill);
      const c = vertex(h,WINDOW.half,7.22,WINDOW.top), d = vertex(l,-WINDOW.half,7.22,WINDOW.top);
      gb.tri(a,b,c); gb.tri(a,c,d);
    }
    panel(lime,-half,half,3.68,3.84,0.12);
    // Tmavá šambrána se zvlněnými rameny. Uvnitř pouze vybledlé barevné skvrny.
    panel(umber,-1.23,1.23,4.91,7.63,0.06);
    panel(paint,-1.1,1.1,5.04,7.63,0.08);
    const crest = [7.71,7.75,7.92,8.29,8.52,8.6,8.52,8.29,7.92,7.75,7.71];
    for (let k = 0; k < crest.length-1; k++) {
      const strip = (width: number, offset: number, d: number, colour: Color) => {
        const l = (k-5)*width/5, h = (k-4)*width/5;
        gb.setColor(colour);
        quad([l,7.56,d],[h,7.56,d],[h,crest[k+1]-offset,d],[l,crest[k]-offset,d],[0,0,1]);
      };
      strip(1.23,0,0.07,umber);
      strip(1.1,0.13,0.09,paint);
    }
    const patch = (colour: Color, x: number, y: number, w: number, h: number, k: number) => {
      gb.setColor(colour);
      const d = 0.1+k*0.003;
      const at = (i: number): P => {
        const a = i*Math.PI/4, t = 0.81+0.18*Math.sin(i*3+k);
        return [x+w*t*Math.cos(a),y+h*t*Math.sin(a),d];
      };
      for (let i = 0; i < 8; i++) quad(at(i),at((i+1)%8),[x,y,d],[x,y,d],[0,0,1]);
    };
    patch(ochre,-0.23,7.38,0.78,0.86,0);
    patch(umber,0.26,6.45,0.8,0.85,1);
    patch(slate,-0.16,7.02,0.66,0.5,2);
    patch(clay,-0.47,6.26,0.54,0.76,3);
    patch(ochre,0.33,5.61,0.52,0.46,4);
    patch(slate,-0.5,5.62,0.45,0.3,5);
    patch(ochre,0.18,7.02,0.21,0.25,6);
  } else {
    for (const centre of windows) panel(glass,centre-0.65,centre+0.65,4.74,7.22,0.08);
    panel(paint,-1.1,1.1,5.04,7.62,0.09);
  }
  panel(lime,-half,half,line-0.12,line+0.12,0.16);
  for (let i = 0; i < 10; i++) {
    const x = (2*i-9)*r, level = [0,1,2,1,0][i%5];
    const y = SCHOOL_EAVE+step*level;
    panel(schoolPlaster,x-r,x+r,line,y,0.06);
    if (!tile && level) {
      gb.setColor(schoolPlaster);
      quad([x+r,SCHOOL_EAVE,-0.18],[x-r,SCHOOL_EAVE,-0.18],[x-r,y,-0.18],[x+r,y,-0.18],[0,0,-1]);
      for (const s of [-1,1]) {
        const a = x+s*r;
        if (level > 1 || (i%5===1 ? s<0 : s>0))
          quad([a,y-step,0.06],[a,y,0.06],[a,y,-0.18],[a,y-step,-0.18],[s,0,0]);
      }
    }
    // Společná páska jen jednou, v celé výšce vyššího souseda.
    if (i%5 <= 2) panel(lime,x-r-0.075,x-r+0.075,line,y,0.13);
    if (i%5 >= 2) panel(lime,x+r-0.075,x+r+0.075,line,y,0.13);
    for (let j = 0; j <= level; j++) panel(lime,x-r,x+r,SCHOOL_EAVE+step*j-0.08,SCHOOL_EAVE+step*j+0.08,0.17);
    if (!tile && level) {
      panel(dark,x-0.54,x+0.54,9.52,10.64,0.1);
      for (const side of [-1,1]) {
        const c = x+side*0.24;
        panel(wood,c-0.22,c+0.22,9.58,10.58,0.15);
      }
      for (let j = 0; j < 5; j++) panel(dark,x-0.45,x+0.45,9.68+j*0.17,9.73+j*0.17,0.18);
    }
    if (i===4 || i===5) continue;
    arch(x,y,r,schoolPlaster,lime,0.13);
    if (!tile) {
      gb.setColor(lime);
      lathe(x,0,[[0.18,y+r-0.02],[0.09,y+r+0.1],[0.14,y+r+0.21],[0,y+r+0.36]],5);
    }
  }
  arch(0,SCHOOL_EAVE,2*r,schoolPlaster,lime,0.13,1.52);
  gb.setColor(schoolPlaster);
  lathe(0,0.08,[[0.36,line],[0.36,12.83]],tile ? 4 : 8);
  gb.setColor(lime);
  lathe(0,0.08,[[0.43,12.83],[0.43,12.97],[0.22,13.08],[0,13.32]],tile ? 4 : 8);
  if (!tile) {
    lathe(0,0.08,[[0.38,11.09],[0.38,11.25]],8);
    lathe(0,0.08,[[0.12,13.17],[0.18,13.36],[0,13.59]],6);
    for (const x of [-0.12,0.12]) for (const y of [10.06,12.17]) panel(dark,x-0.04,x+0.04,y,y+0.26,0.44);
  }
}
