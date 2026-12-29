// U Bílého jednorožce, čp. 603/I. Obě uliční průčelí a ustupující křídlo.
// https://commons.wikimedia.org/wiki/File:Altstädter_Ring_603_Prag.jpg
// https://commons.wikimedia.org/wiki/File:Praha,_Staroměstské_náměstí,_Trčkovský_dům_a_Týnský_chrám.JPG
// Datový podklad © IPR Praha, CC BY 4.0, list Praha 7-1, plochy 736–745 a 763–766.
// Okap 27,75 m, hřebeny 31,76 a 30,02 m nad místní nulou, pata 10,48 m.
import { Color } from 'three';
import { ARCADE_H } from './arcades';
import { BAY_W, FLOOR_H, packFacade } from './facade';
import { portalParts, type P, type PortalMesh } from './portalParts';

export const TRCKA = 30825030;
export const TRCKA_EAVE = 17.27;
// Šedší béžová zachová v Ultra stejné dělení oken jako původní #e1cfb9.
export const TRCKA_PLASTER = '#d6cfbe';
export const trckaPlaster = new Color(TRCKA_PLASTER);
const border = new Color('#a19b8f'), trim = new Color('#a6a093'), ledge = new Color('#999386');
const shutters = new Color('#888f8c'), recess = new Color('#70645a');
const plain = packFacade(TRCKA_EAVE,0,true);

// Dálkový obdélník vyplňoval i odskok do Celetné. Shodná čísla rohů jako v podrobném obrysu OSM.
export const TRCKA_PLAN = new Float32Array([
  78,-2.4,77,-2.1,76.5,-3.9,68.6,-1.9,70,3.6,77.5,0.9,77.1,-0.3,77.5,-0.4,
  79.2,5.9,71.7,8.1,74.4,19.1,61.5,21.1,59.8,14.1,54.9,16.2,48.9,-1.9,75.7,-9.8,
  76,-9.1,77.9,-9.7,80,-3.4,77.9,-2.7,
]);

// Podélný hřeben hlavní valby a příčné sedlo za malým čtvrtým štítem.
// Výšky ve třetí souřadnici jsou vůči okapu. Za dvorem dobíhají dvě ploché části.
export const trckaRidges = [[59.32,-0.46,4.01],[60.71,4.25,4.01],[61.45,17.1,2.27],[69.8,15.2,2.27]];
export const trckaFaces = [
  [13,14,20],[13,20,21],[14,15,20],[15,3,20],[3,4,20],[4,21,20],[12,13,21],[4,9,12],[4,12,21],
  [11,12,22],[12,9,23],[12,23,22],[9,10,23],[10,11,22],[10,22,23],
];

export function trckaFront(gb: PortalMesh, base: number, p: ArrayLike<number>, plasterWidth: number, tile?: [number,number]) {
  const mesh: PortalMesh = {
    setColor: c => gb.setColor(c),
    tri: (a,b,c) => gb.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz) => tile
      ? gb.vert(x,y,z,nx,ny,nz,...tile,1)
      : gb.vert(x,y,z,nx,ny,nz,x*nz-z*nx,y-base,plasterWidth,plain),
  };
  for (const edge of [13,11]) {
    const main = edge === 13, i = 2*edge;
    // Odskok podle IPR má 5,19 m, v OSM 5,33 m. Předsadíme jen líc nad provozovnou.
    const rx = p[26]-p[24], rz = p[27]-p[25];
    const shift = main ? 0 : 1-5.19/Math.hypot(rx,rz);
    const sx = rx*shift, sz = rz*shift;
    const { flat, quad, half, box } = portalParts(mesh,base,[p[i+2]+sx,p[i+3]+sz],[p[i]+sx,p[i+1]+sz]);
    const panel = (c: Color,l: number,h: number,y: number,top: number,d: number) => {
      gb.setColor(c);
      flat(l,h,y,top,d);
    };
    const centres = main ? [-0.68*half,0,0.68*half] : [0];
    const eave = TRCKA_EAVE;
    // Atika včetně spojů je souvislá i při pohledu ze střechy.
    const cap = (a: number,b: number,y: number,t: number) => {
      const l: P = [a,y,0.06], r: P = [b,t,0.06];
      const lb: P = [a,y,-0.24], rb: P = [b,t,-0.24];
      gb.setColor(trckaPlaster);
      quad([a,eave,0.06],[b,eave,0.06],r,l,[0,0,1]);
      if (tile) return;
      quad([a,eave,-0.24],[b,eave,-0.24],rb,lb,[0,0,-1]);
      gb.setColor(ledge);
      quad(l,r,rb,lb,[0,1,0]);
      quad([a,y-0.1,0.08],[b,t-0.1,0.08],[b,t,0.08],[a,y,0.08],[0,0,1]);
    };
    for (const x of centres) {
      const central = main && x === 0;
      const w = main ? 1.64 : 2.21, spring = eave+(main ? 2.6 : 2.05);
      const n = central ? (tile ? 4 : 8) : 2;
      const top = (k: number) => spring+(central ? 1.08*(1+Math.cos(Math.PI*(2*k/n-1)))/2 : k===1 ? 1.06 : 0);
      for (let k = 0; k < n; k++) cap(x-w+2*w*k/n,x-w+2*w*(k+1)/n,top(k),top(k+1));
      for (const sign of [-1,1]) {
        const end = main && (x===0 || sign*x < 0) ? half*0.34 : half-Math.abs(x);
        const steps = tile ? 2 : 4;
        const side = (k: number) => x+sign*(w+(end-w)*(1-Math.cos(k*Math.PI/2/steps)));
        const shoulder = (k: number) => spring-0.12-(spring-eave-0.98)*Math.sin(k*Math.PI/2/steps);
        for (let k = 0; k < steps; k++) cap(side(k),side(k+1),shoulder(k),shoulder(k+1));
        if (!tile) {
          const a = x+sign*w;
          gb.setColor(border);
          quad([a,shoulder(0),0.06],[a,spring,0.06],[a,spring,-0.24],[a,shoulder(0),-0.24],[sign,0,0]);
          panel(trim,a-0.15,a+0.15,eave,spring-0.09,0.1);
        }
      }
      const sill = spring-1.42;
      panel(shutters,x-0.52,x+0.52,sill,sill+1.05,0.14);
      if (!tile) {
        panel(border,x-w,x+w,spring-0.16,spring-0.06,0.12);
        panel(trim,x-0.66,x+0.66,sill-0.1,sill+1.17,0.11);
        panel(recess,x-0.025,x+0.025,sill,sill+1.05,0.16);
        for (let k = 1; k < 6; k++) panel(recess,x-0.5,x+0.5,sill+k*0.17,sill+k*0.17+0.03,0.16);
      }
    }
    if (!main) {
      // Ostění a podhled krátkého přesahu nad původní výlohou.
      gb.setColor(trckaPlaster);
      for (const sign of [-1,1]) {
        const a = sign*half;
        quad([a,ARCADE_H,0],[a,eave+0.86,0],[a,eave+0.86,-0.24],[a,ARCADE_H,-0.24],[sign,0,0]);
      }
      quad([-half,ARCADE_H,0],[half,ARCADE_H,0],[half,ARCADE_H,-0.24],[-half,ARCADE_H,-0.24],[0,-1,0]);
    }
    if (tile) {
      if (!main) panel(trckaPlaster,-half,half,ARCADE_H,eave,0);
      // Z dálky jen otvory, bez šambrán.
      for (let k = 0; k < (main ? 7 : 2); k++) {
        const x = main ? (k-3)*2.5+(k<3 ? -0.35 : 0.18) : (k-0.5)*2.96;
        for (const [y,h] of [[5.22,2.92],[9.78,2.74],[14.58,2.04]]) panel(recess,x-0.68,x+0.68,y,y+h,0.05);
      }
      continue;
    }
    panel(trckaPlaster,-half,half,ARCADE_H,eave,0);
    for (const y of [5.0,14.14,eave]) panel(ledge,-half,half,y-0.11,y+0.03,0.15);
    for (const s of [-1,1]) {
      const x = s*(half-0.34);
      panel(trim,x-0.34,x+0.34,3.61,eave-0.12,0.04);
    }
    // Sedm os v členění 3 + 4. Okna využijí stávající sklo, příčky a světla.
    const centresX = main ? [-7.93,-5.47,-3.01,0.22,2.68,5.14,7.6] : [-1.48,1.48];
    const dx = (p[i]-p[i+2])/(2*half), dz = (p[i+1]-p[i+3])/(2*half);
    centresX.forEach((x,k) => {
      // Kresba má pravidelná patra po 3,3 m. Vynecháním druhého se horní
      // okna dostanou i pro útlum lamp nad ulicí do odpovídající výšky.
      for (const [row,y,h] of [[1,5.22,2.92],[3,9.78,2.74],[4,14.58,2.04]]) {
        const light = (s: number, t: number) => {
          const along = x+s*0.68+half;
          return gb.vert(p[i+2]+sx+along*dx-0.08*dz,base+y+t*h,p[i+3]+sz+along*dz+0.08*dx,-dz,0,dx,(k+0.5)*BAY_W+s*0.58,row*FLOOR_H+0.86+t*1.88,
            centresX.length*BAY_W,packFacade(5*FLOOR_H,0));
        };
        panel(trim,x-0.94,x+0.94,y-0.21,y+h+0.24,0.05);
        gb.setColor(trckaPlaster);
        const a = light(-1,0), b = light(1,0), c = light(1,1), d = light(-1,1);
        gb.tri(a,b,c); gb.tri(a,c,d);
        if (row === 4) continue;
        gb.setColor(border);
        box(x-0.98,x+0.98,y-0.22,y-0.08,0.04,0.24);
        // Světlá výplň pod prvním patrem pokračuje i na ustupujícím křídle.
        if (row === 1) {
          panel(trim,x-0.86,x+0.86,3.8,4.86,0.06);
          panel(trckaPlaster,x-0.68,x+0.68,3.94,4.72,0.08);
        }
        for (let j = 0; j < 4; j++) {
          const pt = (m: number,up: number): P =>
            [x+(m-2)*0.48,y+h+0.24+0.24*Math.sin(m*Math.PI/4)+up,0.13];
          gb.setColor(trim);
          quad(pt(j,0),pt(j+1,0),pt(j+1,0.23),pt(j,0.23),[0,0,1]);
        }
      }
    });
  }
}
