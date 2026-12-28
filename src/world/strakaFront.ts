// Říční průčelí Strakovy akademie. Osa podle dlouhé hrany báně, kladná hloubka k řece.
// Polohy výstupků podle obrysů 19797198 a 480200014. Fotografie viz docs/visuals/dalka-dominanty.md.
import { Color } from 'three';
import { portalParts, type PortalMesh, type P } from './portalParts';

const plaster = new Color('#e5cfac'), light = new Color('#f4e3c2'), shade = new Color('#a58d72');
const glass = new Color('#394047'), slate = new Color('#595b62'), iron = new Color('#454849');

export function strakaFront(g: PortalMesh, base: number, x: number, z: number, dx: number, dz: number,
  main: boolean, simple: boolean): void {
  const { quad, block, flat, box, lathe, pane } = portalParts(g, base, [x - dx, z - dz], [x + dx, z + dz]);
  const face: P = [0, 0, 1];
  function solid(w: number, lo: number, hi: number, back: number, front: number): void {
    block(-w, w, lo, hi, back, front);
    quad([-w, lo, back], [w, lo, back], [w, hi, back], [-w, hi, back], [0, 0, -1]);
  }
  function arch(s: number, y: number, w: number, d: number, trim: number, scale = 1): void {
    const point = (k: number, r: number): P => [s + r * Math.cos(k * Math.PI / 10), y + scale * r * Math.sin(k * Math.PI / 10), d];
    for (let k = 0; k < 10; k++) quad(point(k, w), point(k+1, w), point(k+1, trim), point(k, trim), face);
  }
  function windowAt(s: number, y: number, w: number, height: number, d: number, round = false): void {
    const spring = y + height - (round ? w : 0);
    g.setColor(glass);
    pane(Math.round((s+32)*10), 2+Math.round(y), Math.hypot(dx,dz)*2, () => {
      flat(s-w, s+w, y, spring, d);
      if (round) arch(s, spring, w, d, 0);
    });
    g.setColor(light);
    for (const sign of [-1, 1]) flat(s+sign*w-.07, s+sign*w+.07, y, spring, d+.025);
    if (round) arch(s, spring, w+.12, d+.025, w);
    else flat(s-w-.15, s+w+.15, spring, spring+.14, d+.04);
    flat(s-w-.18, s+w+.18, y-.15, y, d+.06);
    g.setColor(shade);
    flat(s-.04, s+.04, y, y+height, d+.035);
    flat(s-w, s+w, spring-.42, spring-.34, d+.045);
  }
  const front = main ? 10.65 : 4.65;
  const w = main ? 9.55 : 7.55, cornice = main ? 15.1 : 14.7;
  if (main) {
    // Horní patro a valba po obou stranách rizalitu.
    g.setColor(plaster);
    solid(31.7, 9.2, 14.1, -6.25, 7.22);
    g.setColor(light);
    solid(31.9, 13.8, 14.22, -6.45, 7.42);
    g.setColor(slate);
    for (const side of [-1, 1]) {
      const d = side > 0 ? 7.42 : -6.45;
      quad([-32,14.22,d], [32,14.22,d], [28,19.2,.5], [-28,19.2,.5], [0,1,side]);
      quad([side*32,14.22,-6.45], [side*32,14.22,7.42], [side*28,19.2,.5], [side*28,19.2,.5], [side,1,0]);
    }

  }
  g.setColor(plaster);
  solid(w, main ? 0 : 9.2, cornice, main ? 5 : -4.6, front);
  g.setColor(light);
  for (const y of [cornice-.44, cornice+.08]) solid(w+.2, y, y+.22, main ? 5 : -4.8, front+.24);
  // Štít se zaobleným vrcholem před tamburem.
  const span = main ? 4 : 2.48, spring = cornice + (main ? 3.35 : 1.65);
  const scale = main ? .43 : 1;
  g.setColor(plaster);
  solid(span, cornice+.3, spring, front-2.25, front+.14);
  for (let k = 0; k < 10; k++) {
    const r = (j: number, d: number): P => [span*Math.cos(j*Math.PI/10), spring+scale*span*Math.sin(j*Math.PI/10), d];
    const c: P = [0,spring,front+.14];
    quad(r(k,front+.14), r(k+1,front+.14), c, c, face);
    quad(r(k,front+.14), r(k+1,front+.14), r(k+1,front-2.25), r(k,front-2.25), [Math.cos((k+.5)*Math.PI/10),1,0]);
    const back: P = [0,spring,front-2.25];
    quad(r(k,front-2.25), r(k+1,front-2.25), back, back, [0,0,-1]);
  }
  if (simple) return;
  if (main) for (const sign of [-1, 1]) for (let i = 0; i < 7; i++) {
      const s = sign * (11.4 + i * 3.08);
      windowAt(s, 10.15, .65, 2.64, 7.25);
      g.setColor(shade);
      flat(s-.9, s+.9, 13, 13.13, 7.31);
    }
  g.setColor(light);
  arch(0,spring,span+.18,front+.23,span-.24,scale);
  for (const sign of [-1,1]) {
    const s = sign * (span-.17);
    box(s-.19,s+.19,cornice+.3,spring,front+.14,front+.34);
    const mid = sign*(span+w)/2, half = (w-span)/2;
    box(mid-half,mid+half,cornice+1.23,cornice+1.44,front-.15,front+.22);
    for (let i = 0; i < 12; i++) {
      const u = mid + half * (i / 6 - .94);
      flat(u-.09,u+.09,cornice+.3,cornice+1.23,front+.05);
    }
  }
  if (!main) {
    for (const s of [-.65,.65]) windowAt(s,15.2,.42,1.9,front+.2);
    for (const s of [-5.3,-2.65,0,2.65,5.3]) windowAt(s,10,.81,3.3,front+.05,true);
    return;
  }
  // Kartuš ve štítu, sokly a zábradlí pokračující na obou křídlech.
  g.setColor(shade);
  for (const dir of [-1,1]) arch(0,17.5,1.12,front+.26,0,dir*1.25);
  g.setColor(light);
  for (const dir of [-1,1]) {
    arch(0,17.5,.87,front+.31,0,dir*1.25);
    for (const u of [4.1,8.95]) box(dir*u-.56,dir*u+.56,15.4,17.1,front-.46,front+.36);
    const mid = dir*20.8;
    box(mid-11.2,mid+11.2,15.35,15.55,7,7.53);
    for (let i=0;i<=42;i++) {
      const u = dir*(9.6+i*.53), r = i%7 === 0 ? .28 : .09;
      flat(u-r,u+r,14.22,15.35,7.39);
    }
  }
  // Tři osy. Portál a široké okno leží mezi dvěma dvojicemi sloupů.
  g.setColor(iron);
  flat(-1.48,1.48,.05,3,front+.07);
  arch(0,3,1.48,front+.07,0);
  g.setColor(shade);
  flat(-.045,.045,.05,3,front+.12);
  flat(-1.48,1.48,2.95,3.05,front+.12);
  g.setColor(light);
  arch(0,3,1.78,front+.15,1.48);
  box(-w,w,4.92,5.32,front,front+.35);
  for (const dir of [-1,1]) {
    const s = dir*6.17;
    windowAt(s,.85,.85,3.6,front+.05,true);
    g.setColor(light);
    flat(dir*1.62-.14,dir*1.62+.14,0,3,front+.14);
    for (const u of [dir*2.52,dir*3.82]) {
      g.setColor(light);
      box(u-.6,u+.6,5.32,6.99,front,front+.98);
      lathe(u,front+.51,[[.54,6.99],[.42,7.25],[.38,13.43],[.56,13.76]],8,true);
      box(u-.58,u+.58,13.76,14.05,front,front+1.07);
    }
    const edge = dir*8.74;
    box(edge-.54,edge+.54,5.32,14.05,front,front+.36);
  }
  for (const s of [-6.17,0,6.17]) {
    windowAt(s,6.05,s === 0 ? 1.28 : .88,5.05,front+.05,true);
    windowAt(s,11.8,.66,1.52,front+.05);
  }
  for (const s of [-26,-15,15,26]) {
    g.setColor(iron);
    box(s-.88,s+.88,14.84,16.3,3.1,6.5);
    arch(s,16.3,.88,6.51,0);
    windowAt(s,15.05,.48,1.7,6.54,true);
  }
}
