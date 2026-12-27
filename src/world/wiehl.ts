// Čp. 792 na rohu Václavského náměstí a Vodičkovy. Rozměry členění jsou
// odhady z fotografií, viz docs/visuals/wiehl.md. Hlavní krov zůstává z IPR.
import { wallPieces } from './passageShape';
import { MODEL_PANE } from './shopRooms';
import { packShopFront } from './shopFrontPlan';
import { snapFacade, bayCount } from './facade';
import { Color } from 'three';
import { portalParts, type PortalMesh, type P } from './portalParts';

export const WIEHL = 27850912;
// Nejnižší okap z fitIprRoof nad vydaným záznamem 1235. Náhradní krov
// se před stažením IPR opírá ve stejné výšce jako podrobná střecha.
export const WIEHL_EAVE = 35.83436;
const trim = new Color('#eadbc1'), stone = new Color('#ab8f71'), pane = new Color('#3c464b');
const terracotta = new Color('#934e3b'), ochre = new Color('#c28c61'), green = new Color('#79a49b');
const metal = new Color('#524c49'), shadow = new Color('#6f523d');
const front = (mesh: PortalMesh, base: number, p: ArrayLike<number>, i: number) =>
  portalParts(mesh, base, [p[i+2], p[i+3]], [p[i], p[i+1]]);

export function wiehlFront(gb: PortalMesh, base: number, p: ArrayLike<number>, i: number, eave: number, openings?: [number, number][]) {
  // Jen sklo dostává kód okna. Výlohy nesou vzdálenost podél zdi pro addShopRooms.
  const a = i * 2, dx = p[a]-p[a+2], dz = p[a+1]-p[a+3], length = Math.hypot(dx,dz);
  const len = snapFacade(length), shop = packShopFront(len, []);
  let row = 0, column = 0;
  const { flat, quad, box, half } = front({
    setColor: c => gb.setColor(c), tri: (a,b,c) => gb.tri(a,b,c),
    vert(x,y,z,nx,ny,nz,...extra) {
      if (!row) return gb.vert(x,y,z,nx,ny,nz,...extra);
      const u = ((x-p[a+2])*dx+(z-p[a+3])*dz)/length;
      return row === 1 ? gb.vert(x,y,z,nx,ny,nz,u, MODEL_PANE-column, shop, len)
        : gb.vert(x,y,z,nx,ny,nz,column, -row, MODEL_PANE, len);
    },
  }, base, p, a);
  const h = eave - base, square = i === 3, n = square ? 4 : i === 0 ? 6 : 2;
  const bay = 2 * half / n;
  const window = (x: number, y: number, r: number, height: number, d: number, arch = false) => {
    const opening = (w: number, down: number, depth: number, color: Color) => {
      gb.setColor(color);
      const top = y + height - (arch ? r : down);
      flat(x-w, x+w, y+down, top, depth);
      if (!arch) return;
      const at = (a: number): P => [x + w * Math.cos(a), top + w * Math.sin(a), depth];
      for (let k = 0; k < 10; k++) {
        const tip = at((k+1) * Math.PI / 10);
        quad([x,top,depth], at(k * Math.PI / 10), tip, tip, [0,0,1]);
      }
    };
    opening(r, 0, d, trim);
    row = y < 1 ? 1 : 2 + Math.round(y/h*10);
    column = row === 1 ? Math.floor((x+half)/length*bayCount(len)) : Math.round((x+half)*10);
    opening(r-0.15, 0.13, d+0.03, pane);
    row = 0;
    gb.setColor(stone);
    flat(x-0.045, x+0.045, y+0.12, y+height-0.16, d+0.055);
    flat(x-r+0.12, x+r-0.12, y+height*0.68, y+height*0.68+0.08, d+0.06);
  };
  gb.setColor(stone);
  // Plán začíná na opačném konci hrany než osa průčelí. Nechat volné i ostění.
  const ground = wallPieces(length, openings ?? []).filter(([, ,open]) => !open)
    .map(([a,b]) => [half-b+(b < length ? 0.16 : 0), half-a-(a > 0 ? 0.16 : 0)]);
  for (const [left,right] of ground) flat(left, right, -0.5, 0.21*h, 0.025);
  gb.setColor(trim);
  flat(-half, half, 0.21*h, 0.44*h, 0.025);
  for (const y of [0.21, 0.44, 0.81, 0.975]) box(-half, half, y*h-0.13, y*h+0.06, 0, 0.24);
  gb.setColor(stone);
  for (let row = 1; row < 12; row++) {
    const y = h*(0.21 + row*0.019);
    flat(-half, half, y, y+0.033, 0.042);
  }
  for (let j = 0; j < n; j++) {
    const x = -half + bay*(j+0.5);
    const oriel = square && j === n-1;
    for (const [left,right] of ground) {
      const lo = Math.max(left, x-0.38*bay), hi = Math.min(right, x+0.38*bay);
      if (hi-lo > 0.8) window((lo+hi)/2, 0.15, (hi-lo)/2, 0.19*h, 0.075);
    }
    window(x, 0.23*h, 0.43*bay, 0.18*h, 0.08, (square && j > 0) || (i === 2 && j === 0));
    gb.setColor(j % 2 ? stone : ochre);
    flat(x-0.475*bay, x-0.33*bay, 0.455*h, 0.795*h, 0.024);
    if (oriel) {
      gb.setColor(trim);
      box(x-1.6,x+1.6,0.44*h,0.81*h,0,1.08);
      gb.setColor(terracotta);
      const peak: P = [x,0.86*h,0];
      quad([x-1.7,0.81*h,1.18],[x+1.7,0.81*h,1.18],peak,peak,[0,1,1]);
      for (const side of [-1,1]) {
        const s = x+side*1.7;
        quad([s,0.81*h,0],[s,0.81*h,1.18],peak,peak,[side,1,0]);
      }
    }
    for (const y of [0.47, 0.65]) {
      if (oriel) for (const side of [-1,1]) window(x+side*0.68, y*h, 0.68, 0.146*h, 1.105, true);
      else window(x, y*h, 0.27*bay, 0.139*h, 0.06);
    }
    for (const side of [-1,1]) window(x+side*bay*0.24, 0.83*h, 0.17*bay, 0.122*h, 0.06);
  }
}

// Štíty a lucerna jsou nasazené na stávajícím sedle, bez další střešní desky.
export function wiehlRoof(gb: PortalMesh, p: ArrayLike<number>, eave: number, tile?: [number, number]) {
  const mesh: PortalMesh = tile ? {
    setColor: c => gb.setColor(c), tri: (a,b,c) => gb.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz) => gb.vert(x,y,z,nx,ny,nz,...tile,1),
  } : gb;
  for (const i of [6, 0]) {
    const { flat, box, block, quad, lathe, half } = front(mesh, eave, p, i);
    for (const x of i === 6 ? [0] : [-half+3.1, half-2.8]) {
      gb.setColor(trim);
      if (tile) {
        block(x-2.65,x+2.65,0,1.8,-2.5,0.08);
        block(x-1.65,x+1.65,1.8,3.8,-4,0.08);
        const peak: P = [x,5.7,0.08];
        quad([x-1.65,3.8,0.08],[x+1.65,3.8,0.08],peak,peak,[0,0,1]);
        continue;
      }
      box(x-2.65,x+2.65,0,1.8,-2.5,0.08);
      box(x-1.65,x+1.65,1.8,3.8,-4,0.08);
      const tip: P = [x,5.7,0.08];
      quad([x-1.65,3.8,0.08],[x+1.65,3.8,0.08],tip,tip,[0,0,1]);
      gb.setColor(ochre);
      flat(x-2.4,x+2.4,0.4,1.6,0.115);
      gb.setColor(pane);
      for (const side of [-1,1]) flat(x+0.45*side-0.35,x+0.45*side+0.35,2.1,3.25,0.13);
      gb.setColor(stone);
      for (const y of [1.8,3.75]) box(x-1.9,x+1.9,y-0.11,y+0.09,0,0.22);
    }
    for (const side of [-1,1]) {
      const x = side*half*(i === 6 ? 0.62 : 0.29);
      gb.setColor(trim);
      (tile ? block : box)(x-0.95,x+0.95,0.2,3.1,-3.3,-0.36);
      gb.setColor(pane);
      flat(x-0.65,x+0.65,0.8,2.8,-0.32);
      gb.setColor(green);
      lathe(x,-1.34,[[1.42,3.1],[0.43,3.85],[0,4.7]],4);
    }
    if (i !== 6) continue;
    gb.setColor(metal);
    const x = -0.35, d = -5.15;
    if (tile) {
      lathe(x,d,[[1.25,0],[1.25,7.6],[1.72,8.2],[0.92,8.2],[0.92,10.5],[1.44,10.5],[1.44,11.45],[0.91,11.9],[1.13,12.34],[0,15]],6);
      continue;
    }
    lathe(x,d,[[1.25,0],[1.25,7.6],[1.72,7.95],[1.72,8.2],[0,8.2]],8);
    for (let j = 0; j < 8; j++) {
      const a = j*Math.PI/4;
      lathe(x+1.28*Math.cos(a),d+1.28*Math.sin(a),[[0.13,8.2],[0.13,10.5]],4);
    }
    lathe(x,d,[[0,10.5],[1.44,10.5],[1.44,11.45],[1.06,11.63],[0.91,11.9],[1.13,12.34],[1,12.8],[0.33,13.55],[0.1,14.4],[0,15]],8);
    gb.setColor(shadow);
    lathe(x,d,[[1.48,10.48],[1.48,10.62]],8);
  }
}
