// Letenský zámeček. Osy v obrysu OSM, průčelí k jihu. Fotografie viz docs/visuals/letensky-zamecek.md.
import { NIGHT_MODEL_PANE } from './shopRooms';
import { Color } from 'three';
import { PASSAGE_PLASTER } from './passageShape';
import { portalParts, type P, type PortalMesh } from './portalParts';
import { bay, letnaPoint, letnaSteps } from './letnaSteps';

const plaster = new Color('#eadbc8'), ivory = new Color('#f7f1e4'), plinth = new Color('#c5bcb1');
const glass = new Color('#384149'), slate = new Color('#606269'), shade = new Color('#9f8c73');

export function letnaChateau(g: PortalMesh, base: number, tile?: [number, number], support = false): void {
  // Sloupy a římsy mají hladký povrch. Obecné souřadnice štítu přidávaly spáry i na plné zdi.
  const mesh: PortalMesh = {
    setColor: c => g.setColor(c),
    tri: (a,b,c) => g.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz,u,v,code,span) => tile ? g.vert(x,y,z,nx,ny,nz,...tile,1)
      : code === NIGHT_MODEL_PANE ? g.vert(x,y,z,nx,ny,nz,u,v,code,span)
      : g.vert(x,y,z,nx,ny,nz,...PASSAGE_PLASTER,0,0),
  };
  const { quad, block, box, flat, lathe, pane } = portalParts(mesh,base,letnaPoint(-10,0),letnaPoint(10,0));
  const face: P = [0,0,1];
  function solid(l: number, r: number, lo: number, hi: number, back: number, front: number, underside = false) {
    if (underside) box(l,r,lo,hi,back,front);
    else block(l,r,lo,hi,back,front);
    quad([l,lo,back],[r,lo,back],[r,hi,back],[l,hi,back],[0,0,-1]);
  }
  // Vlevo štítový trakt, uprostřed ustoupená stěna lodžie, vpravo vyhlídka.
  g.setColor(plinth);
  solid(-11.65,-2.55,-1,3.55,-6.87,6.17);
  solid(-2.55,13.2,-1,3.55,-6.18,5.51);
  solid(8.82,13.47,-1,3.55,1.9,6.65);
  g.setColor(plaster);
  solid(-11.65,-2.55,3.55,10.43,-6.87,6.17);
  solid(-2.55,13.2,3.55,10.43,-6.18,2.1);
  solid(8.82,13.47,3.55,10.43,1.9,6.65);
  box(-2.55,8.82,9.29,10.43,2.1,5.54);
  solid(8.99,13.31,10.43,15.25,2.05,6.49);
  // Západní polygonální arkýř.
  g.setColor(plaster);
  lathe(bay.s,bay.d,[[bay.radius,-1],[bay.radius,10.43],[3.1,10.65],[0,11.3]],bay.sides);
  g.setColor(ivory);
  solid(-11.9,-2.3,10.23,10.62,-7.1,6.46,true);
  solid(-2.3,13.48,10.23,10.62,-6.4,5.82,true);
  solid(8.58,13.74,10.25,10.66,1.7,6.91,true);
  solid(8.61,13.69,15.04,15.47,1.69,6.86,true);
  g.setColor(slate);
  solid(8.73,13.57,15.47,15.59,1.8,6.75);
  for (const sign of [-1,1]) {
    const s = -7.1+sign*4.85, d = sign > 0 ? 6.46 : -7.1;
    g.setColor(slate);
    quad([s,10.62,-7.1],[s,10.62,6.46],[-7.1,12.88,6.46],[-7.1,12.88,-7.1],[sign,1,0]);
    g.setColor(ivory);
    quad([-11.95,10.62,d],[-2.25,10.62,d],[-7.1,12.88,d],[-7.1,12.88,d],[0,0,sign]);
  }
  g.setColor(slate);
  for (const d of [-6.4,5.82]) {
    quad([-4.4,10.62,d],[13.48,10.62,d],[10.4,11.56,-.3],[-4.4,11.56,-.3],[0,1,d]);
  }
  quad([13.48,10.62,-6.4],[13.48,10.62,5.82],[10.4,11.56,-.3],[10.4,11.56,-.3],[1,1,0]);
  // Dvě ramena schodiště k podestě pod prostředním obloukem.
  g.setColor(plinth);
  solid(1.33,4.93,-1,3.55,5.5,8.25);
  for (const sign of [-1,1]) {
    const start = 3.13+sign*1.8, end = start+sign*5.8;
    for (const d of [5.51,8.25]) {
      quad([start,-1,d],[end,-1,d],[end,0,d],[start,3.55,d],[0,0,d > 6 ? 1 : -1]);
    }
    if (tile) {
      quad([start,3.55,5.51],[end,0,5.51],[end,0,8.25],[start,3.55,8.25],[sign,1,0]);
      continue;
    }
    for (const { x, next, y, sign: side } of letnaSteps) {
      if (side !== sign) continue;
      quad([x,y,5.51],[next,y,5.51],[next,y,8.25],[x,y,8.25],[0,1,0]);
      quad([next,y,5.51],[next,y-.1775,5.51],[next,y-.1775,8.25],[next,y,8.25],[sign,0,0]);
      for (const d of [5.51,8.25]) {
        quad([x,y,d],[next,y,d],[next,y-.1775,d],[next,y-.1775,d],[0,0,d > 6 ? 1 : -1]);
      }
    }
  }
  if (support) return;
  for (const x of [-2.27,1.33,4.93,8.53]) {
    g.setColor(ivory);
    lathe(x,5.18,[[.34,3.55],[.34,3.96],[.22,4.12],[.19,7.23],[.34,7.49]],8,true);
  }
  function arch(x: number, y: number, w: number, d: number, open: boolean) {
    const p = (i: number, r: number): P => [x+r*Math.cos(i*Math.PI/10),y+r*Math.sin(i*Math.PI/10),d];
    for (let i=0;i<10;i++) {
      const a = p(i,w), b = p(i+1,w);
      if (open) {
        g.setColor(plaster);
        quad(a,b,[b[0],9.47,d],[a[0],9.47,d],face);
      } else {
        g.setColor(glass);
        quad(a,b,[x,y,d],[x,y,d],face);
      }
      g.setColor(ivory);
      const lip = (pt: P): P => [pt[0],pt[1],d+.06];
      quad(lip(a),lip(b),lip(p(i+1,w+.12)),lip(p(i,w+.12)),face);
    }
  }
  for (const x of [-.47,3.13,6.73]) arch(x,7.49,1.8,5.54,true);
  if (tile) return;
  function windowAt(x: number, d: number, y: number, w: number, h: number, round = false) {
    g.setColor(glass);
    pane((x+15)*10, 2+Math.round(y), 20, () => {
      flat(x-w,x+w,y,y+h,d);
      if (round) arch(x,y+h,w,d,false);
    });
    g.setColor(ivory);
    for (const u of [-w,0,w]) flat(x+u-.05,x+u+.05,y,y+h,d+.04);
    flat(x-w-.09,x+w+.09,y-.1,y,d+.06);
    flat(x-w,x+w,y+h-.07,y+h+.02,d+.05);
  }
  for (const x of [-9.58,-7.1,-4.62]) {
    windowAt(x,6.23,4.29,.79,3.02,true);
    windowAt(x,6.23,.84,.69,1.63);
  }
  for (const x of [-.47,3.13,6.73]) windowAt(x,2.16,3.6,.89,3.64,true);
  windowAt(11.15,6.71,4.3,.96,2.99,true);
  windowAt(11.15,6.71,.89,.73,1.52);
  for (const x of [10.26,12.04]) windowAt(x,6.55,11.04,.55,2.98);
  // Západní arkýř má čtyři viditelné strany osmiúhelníku.
  g.setColor(ivory);
  for (const y of [3.55,9.54]) lathe(-11.67,-.32,[[2.91,y-.16],[3.07,y],[3.07,y+.17],[2.91,y+.19]],8);
  for (let k=2;k<6;k++) {
    const angle = (k+.5)*Math.PI/4, x = Math.cos(angle), z = Math.sin(angle);
    const out: P = [x,0,z];
    const p = (s: number, y: number, d = 2.73): P => [-11.67+x*d-z*s,y,-.32+z*d+x*s];
    const arc = (i: number,r: number) => p(r*Math.cos(i*Math.PI/8),7.31+r*Math.sin(i*Math.PI/8));
    g.setColor(glass);
    pane(k, 4, 17, () => quad(p(-.71,4.29),p(.71,4.29),p(.71,7.31),p(-.71,7.31),out));
    for (let i=0;i<8;i++) {
      g.setColor(glass);
      pane(k, 4, 17, () => quad(arc(i,.71),arc(i+1,.71),p(0,7.31),p(0,7.31),out));
      g.setColor(ivory);
      quad(arc(i,.71),arc(i+1,.71),arc(i+1,.84),arc(i,.84),out);
    }
    for (const s of [-.71,0,.71]) quad(p(s-.05,4.29,2.77),p(s+.05,4.29,2.77),p(s+.05,7.31,2.77),p(s-.05,7.31,2.77),out);
  }
  // Zapuštěné pole a profilovaný okraj trojúhelníkového štítu.
  g.setColor(plinth);
  quad([-11.13,10.81,6.49],[-3.07,10.81,6.49],[-7.1,12.58,6.49],[-7.1,12.58,6.49],face);
  g.setColor(ivory);
  for (const sign of [-1,1]) {
    const x = -7.1+sign*4.85;
    quad([x,10.51,6.59],[x,10.74,6.59],[-7.1,13,6.59],[-7.1,12.77,6.59],face);
  }
  solid(-11.8,-2.36,3.39,3.66,6.17,6.36,true);
  solid(8.7,13.55,3.39,3.66,6.65,6.86,true);
  solid(8.76,13.5,10.94,11.06,6.49,6.71,true);
  for (const x of [-9.58,-7.1,-4.62,11.15]) {
    const d = x > 0 ? 6.78 : 6.31;
    flat(x-.93,x+.93,6.79,6.89,d);
    flat(x-.22,x+.22,8.35,8.61,d);
  }
  // Boční a zadní okna vyhlídky, severní strana domu a boky traktu.
  g.setColor(glass);
  for (const sign of [-1,1]) {
    const x = sign > 0 ? 13.36 : 8.94;
    for (const d of [3.36,5.18]) {
      pane((d+sign*2)*10, 6, 14, () =>
        quad([x,11.04,d-.56],[x,11.04,d+.56],[x,14,d+.56],[x,14,d-.56],[sign,0,0]));
    }
    const s = 11.15+sign*.89;
    pane(s*10, 6, 12, () => quad([s-.55,11.04,2],[s+.55,11.04,2],[s+.55,14,2],[s-.55,14,2],[0,0,-1]));
  }
  for (const x of [-9.58,-7.1,-4.62,-.47,3.13,6.73,11.15]) {
    const d = x < -2 ? -6.92 : -6.23;
    for (const [y,h] of [[.84,1.63],[4.29,3.81]]) {
      pane((x+15)*10, 2+Math.round(y), 22, () =>
        quad([x-.74,y,d],[x+.74,y,d],[x+.74,y+h,d],[x-.74,y+h,d],[0,0,-1]));
    }
  }
  for (const d of [-4.3,-1.52,1.22,4.27]) {
    const x = d > 1.9 ? 13.52 : 13.25;
    pane((d+5)*10, 4, 19, () => quad([x,4.29,d-.75],[x,4.29,d+.75],[x,8.1,d+.75],[x,8.1,d-.75],[1,0,0]));
  }
  g.setColor(shade);
  for (const sign of [-1,1]) {
    const x = 3.13+sign*1.8, end = x+sign*5.8;
    for (const y of [0,.82]) {
      quad([x,3.55+y,8.3],[end,y,8.3],[end,y+.17,8.3],[x,3.72+y,8.3],face);
      quad([x,3.72+y,8.3],[end,y+.17,8.3],[end,y+.17,8.03],[x,3.72+y,8.03],[sign,1,0]);
    }
    for (let k=0;k<16;k++) {
      const t = (k+.5)/16, s = x+(end-x)*t, y = 3.55*(1-t);
      flat(s-.095,s+.095,y+.08,y+.91,8.24);
    }
    solid(end-.24,end+.24,-.18,1.21,7.84,8.38);
    solid(x-.24,x+.24,3.55,4.66,7.84,8.38);
    const mid = 3.13+sign*3.59;
    solid(mid-1.6,mid+1.6,4.31,4.47,5.15,5.57,true);
    for (let i=-4;i<=4;i++) flat(mid+i*.37-.07,mid+i*.37+.07,3.55,4.31,5.49);
  }
}
