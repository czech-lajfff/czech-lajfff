import { Color } from 'three';
import type { PortalMesh } from './portalParts';
import { palaceParts } from './hradcanyFront';

export const MARTINICKY = 295829;
export const MARTINICKY_GATE = -2.62; // od středu hrany 1, kladně doprava z náměstí
const plaster = new Color('#f4eddb'), ochre = new Color('#b69c78'), fresco = new Color('#d1bea2');
const rust = new Color('#946c46'), dark = new Color('#564132'), chalk = new Color('#eadbc5');

// Fotografie průčelí ČT24 (Martinický palác) a Atlas české architektury, objekt 77016.
// IPR 70627: okap do náměstí 84,3 m, východní štít 88,3 m, dvůr jen 79,3 m.
// Sgrafita jsou vlastní zjednodušené rozety a kosočtverce.
export function martinickyFront(gb: PortalMesh, p: ArrayLike<number>) {
  for (let i = 0; i < 5; i++) {
    const { half, box, paint, quad, window, arch, iron, wood, shade, light, lathe } =
      palaceParts(gb, 72.8, p, i+1, i, 'street');
    const h = 11.5;
    gb.setColor(plaster);
    box(-half,half,-.8,h,-.12,.23,false);
    if (i) {
      paint(fresco,0,2*half,-.6,7.53,.25);
      for (let y=.3; y<2.8; y+=.48) paint(ochre,0,2*half,y,y+.028,.27);
      paint(ochre,0,2*half,2.96,4.1,.27);
      const n = Math.round(2*half/1.35);
      for (let j=0;j<n;j++) {
        const x = half*((2*j+1)/n-1), r = half/n-.055;
        paint(fresco,x,2*r,3.04,4.02,.28);
        gb.setColor(ochre);
        quad([x-r,3.53,.29],[x,3.94,.29],[x+r,3.53,.29],[x,3.12,.29],[0,0,1]);
        paint(chalk,x,.2,3.43,3.63,.3);
      }
    }
    for (const y of [7.6,h]) {
      paint(shade,0,2*half,y-.15,y-.06,.31);
      gb.setColor(plaster);
      box(-half,half,y-.06,y+.14,.2,.48);
      paint(ochre,0,2*half,y+.14,y+.19,.49);
    }
    const axes = i === 0 ? [-1.76,1.76] : i === 1 ? [-7.3,MARTINICKY_GATE,2.35,7.02] : i === 3 ? [0] : [];
    // Malované niky mezi dvojicemi oken, nikoliv další prosklené osy.
    if (i === 1) for (const x of [-5, -.14, 4.7]) {
      gb.setColor(chalk);
      arch(x,6.04,1.67,.88,.29);
      paint(chalk,x,1.67,4.24,6.04,.29);
      gb.setColor(ochre);
      arch(x,6.04,1.51,.79,.3);
      paint(ochre,x,1.51,4.31,6.04,.3);
      // Postava v kontrapostu, střídá se gesto rukou a směr záhybů.
      const turn = x < -1 ? -1 : 1;
      const stroke = (a: number, b: number, c: number, d: number, w: number, k: number, depth = .33) => {
        quad([x+turn*(a-w),b,depth],[x+turn*(a+w),b,depth],
          [x+turn*(c+k),d,depth],[x+turn*(c-k),d,depth],[0,0,1]);
      };
      gb.setColor(chalk);
      for (const dir of [-1,1]) arch(x-.05*turn,6.34,.31,dir*.198,.34,0,6);
      stroke(-.04,6.21,0,6.05,.072,.097);
      stroke(0,6.09,.05,5.51,.245,.15);
      stroke(.05,5.54,-.055,4.59,.16,.34);
      stroke(-.16,6.08,-.38,5.67,.074,.075);
      stroke(-.38,5.67,x > 1 ? -.56 : -.16,x > 1 ? 5.34 : 5.45,.075,.05);
      stroke(.18,6.07,.39,5.76,.07,.07);
      stroke(.39,5.76,.57,x > 1 ? 6.17 : 5.42,.07,.043);
      stroke(-.18,4.6,-.24,4.44,.06,.105);
      stroke(.13,4.6,.15,4.44,.068,.084);
      gb.setColor(ochre);
      stroke(.01,5.5,-.21,4.61,.012,.032,.36);
      stroke(.1,5.54,.12,4.66,.012,.032,.36);
      stroke(.18,6.04,-.095,5.6,.016,.02,.36);
    }
    for (const x of axes) {
      const pair = i !== 3;
      for (const y of [4.57,8.7]) {
        const w = pair ? 2.67 : 1.21, top = y + (y < 7 ? 2.08 : 1.62);
        paint(dark,x,w,y-.09,top+.08,.33);
        for (const dx of pair ? [-.64,.64] : [0]) {
          window(x+dx,.94,y,top,.36,0,ochre);
          paint(dark,x+dx,.066,y,top,.46);
        }
        gb.setColor(ochre);
        box(x-w/2-.16,x+w/2+.16,top+.11,top+.24,.25,.58);
      }
      if (i === 1 && x === axes[1]) continue;
      {
        const u = i === 1 && x > 0 ? (x > 5 ? -.83 : .83) : 0;
        paint(shade,x+u,1.39,.64,2.56,.33);
        paint(iron,x+u,1.17,.77,2.42,.35);
        for (let j=-2;j<=2;j++) paint(dark,x+u+j*.21,.045,.77,2.42,.4);
        for (const y of [1.22,1.95]) paint(ochre,x+u,1.17,y,y+.04,.41);
      }
    }
    if (i > 1) continue;
    gb.setColor(plaster);
    box(-half,half,h,h+.44,-.21,.27);
    paint(shade,0,2*half,h+.42,h+.46,.35);
    const gable = (x: number, w: number, high: boolean) => {
      const y = h + (high ? 3.4 : 2.5);
      gb.setColor(plaster);
      box(x-w,x+w,h,y,-.4,.32);
      for (const sign of [-1,1]) {
        const a = x+sign*w;
        // Vydutá křídla štítu končí volutou nad atikou.
        gb.setColor(plaster);
        const reach = high ? 1.94 : 1.17;
        for (let j=0;j<6;j++) {
          const u = j/6, v = (j+1)/6;
          const l = a+sign*reach*u, r = a+sign*reach*v;
          const rise = (t: number) => h+.83+(y-h-1)*(1-Math.sqrt(1-(1-t)**2));
          quad([l,h+.36,.32],[r,h+.36,.32],[r,rise(v),.32],[l,rise(u),.32],[0,0,1]);
        }
        gb.setColor(chalk);
        for (const dir of [-1,1]) arch(a+sign*(reach-.23),h+.67,.42,dir*.21,.38,0,5);
        paint(light,a-sign*.21,.23,h,y,.44);
        if (high) {
          gb.setColor(shade);
          lathe(a-sign*.25,.23,[[.25,y],[.15,y+.18],[.24,y+.4],[.05,y+.72]],6);
        }
      }
      const top = y+(high ? 1.54 : 1.43);
      gb.setColor(plaster);
      const r = high ? 1.62 : w;
      if (high) box(x-r,x+r,y,y+.84,-.25,.36);
      const spring = high ? y+.84 : y;
      quad([x-r,spring,.36],[x+r,spring,.36],[x,top,.36],[x,top,.36],[0,0,1]);
      paint(shade,x,2*w+.2,y-.14,y-.06,.45);
      paint(light,x,2*w+.26,y-.06,y+.07,.46);
      for (const u of high ? [-.84,0,.84] : [-.45,.45]) window(x+u,.56,h+.53,h+(high && !u ? 1.83 : 1.51),.34,0,plaster);
      if (high) {
        for (const side of [-1,1]) {
          paint(light,x+side*3.2,.23,h+.2,y,.47);
          paint(chalk,x+side*2.34,.83,h+.63,h+2.01,.4);
          gb.setColor(chalk);
          arch(x+side*2.34,h+2.01,.83,.44,.4);
          gb.setColor(plaster);
          arch(x+side*2.18,y,1.12,.65,.36);
        }
        gb.setColor(ochre);
        for (const dir of [-1,1]) arch(x,y+.49,.68,dir*.34,.41,0,6);
        lathe(x,.24,[[.17,top],[.1,top+.35],[.02,top+.54]],6);
      }
    };
    if (!i) { gable(0,2.65,false); continue; }
    gable(-7.3,1.97,false);
    gable(2.35,4.28,true);
    const x = axes[1];
    paint(dark,x,3.58,-.52,4.04,.36);
    for (const side of [-1,1]) for (let j=0;j<8;j++)
      paint(j%2 ? rust : ochre,x+side*1.41,.7,j*.5-.05,j*.5+.41,.43);
    paint(rust,x,2.18,2.23,4.04,.42);
    paint(wood,x,2.13,-.45,2.26,.46);
    gb.setColor(wood);
    arch(x,2.26,2.13,1.07,.46);
    gb.setColor(dark);
    arch(x,2.26,2.32,1.17,.48,.12,12);
    for (let j=1;j<12;j++) {
      const t = Math.PI*j/12, dx = Math.cos(t), dy = Math.sin(t);
      quad([x,2.26,.51],[x+dx-.022*dy,2.26+dy+.022*dx,.51],
        [x+dx+.022*dy,2.26+dy-.022*dx,.51],[x+dx+.022*dy,2.26+dy-.022*dx,.51],[0,0,1]);
    }
    for (let j=-4;j<=4;j++) paint(dark,x+j*.23,.024,0,2.26,.5);
    paint(iron,x,.05,0,2.27,.53);
    gb.setColor(chalk);
    quad([x-.38,4.28,.56],[x+.38,4.28,.56],[x+.29,3.66,.56],[x-.29,3.66,.56],[0,0,1]);
    quad([x-.29,3.66,.56],[x+.29,3.66,.56],[x,3.45,.56],[x,3.45,.56],[0,0,1]);
  }
}
