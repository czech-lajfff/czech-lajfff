// Kamenná ostění a dřevěné výplně paláců na Hradčanském náměstí.
import { Color } from 'three';
import { portalParts, type P, type PortalMesh } from './portalParts';
import { MODEL_PANE } from './shopRooms';
import { BARE_WALL } from './castle/castleFacade';
import { snapFacade } from './facade';

const stone = new Color('#e6d9bd'), shade = new Color('#93836c'), glass = new Color('#344049');
const wood = new Color('#493124'), iron = new Color('#38332e'), light = new Color('#faf3df');

export function palaceParts(gb: PortalMesh, base: number, p: ArrayLike<number>, left: number, right: number, lighting: 'flood' | 'street' = 'flood') {
  let column = 0, row = 0;
  const point = (i: number) => [p[2*i], p[2*i+1]];
  const parts = portalParts({
    setColor: c => gb.setColor(c),
    tri: (a, b, c) => gb.tri(a, b, c),
    vert(x, y, z, nx, ny, nz, ...extra) {
      if (row) return gb.vert(x, y, z, nx, ny, nz, column, -row, MODEL_PANE, span);
      // Ulice používá značku kamene portálů pro lampy, v zóně reflektorů je třeba výška nad patou.
      if (lighting === 'street') return gb.vert(x, y, z, nx, ny, nz, ...extra);
      return gb.vert(x, y, z, nx, ny, nz, BARE_WALL + Math.max(0,y-base), -1, 0, 0);
    },
  }, base, point(left), point(right));
  const { flat, quad, box, half } = parts, span = snapFacade(half * 2);
  const paint = (color: Color, x: number, w: number, y: number, top: number, d: number) => {
    gb.setColor(color);
    flat(x - w/2, x + w/2, y, top, d);
  };
  // Půlelipsa se společným středem, plná nebo s průhledem pod archivoltou.
  const arch = (x: number, y: number, w: number, h: number, d: number, rim = 0, steps = 8) => {
    const at = (i: number, inset: number): P => [x + (w/2-inset)*Math.cos(i*Math.PI/steps), y + (h-inset)*Math.sin(i*Math.PI/steps), d];
    const mid: P = [x,y,d];
    for (let i=0; i<steps; i++) quad(at(i,0), at(i+1,0), rim ? at(i+1,rim) : mid, rim ? at(i,rim) : mid, [0,0,1]);
  };
  const window = (x: number, w: number, y: number, top: number, d: number, rise = 0, frame = light, frameWidth = .32) => {
    const spring = top - rise;
    paint(frame, x, w+frameWidth, y-.14, spring+(rise ? 0 : .14), d+.02);
    if (rise) arch(x, spring, w+frameWidth, rise+.14, d+.02, 0, 6);
    column = Math.round((x+half)*10);
    row = 2 + Math.round(y);
    paint(glass, x, w, y, spring, d+.055);
    if (rise) arch(x, spring, w, rise, d+.055, 0, 6);
    row = 0;
    paint(light, x, .065, y, top, d+.09);
    const bar = y+(spring-y)*.68;
    paint(light, x, w, bar-.035, bar+.035, d+.085);
    paint(shade, x, w+.5, y-.16, y-.045, d+.12);
  };
  const pediment = (x: number, w: number, y: number, d: number, curved: boolean, segments = 6) => {
    paint(shade, x, w, y, y+.1, d);
    gb.setColor(stone);
    if (curved) arch(x,y+.1,w,.47,d,0,segments);
    else {
      const peak: P = [x,y+.6,d];
      quad([x-w/2,y+.1,d],[x+w/2,y+.1,d],peak,peak,[0,0,1]);
    }
  };
  const gate = (x: number, w: number, top: number, d: number) => {
    const spring = top-.85;
    paint(wood,x,w,-1,spring,d+.03);
    arch(x,spring,w,.85,d+.03);
    paint(iron,x,.08,0,top,d+.07);
    for (const sign of [-1,1]) {
      paint(shade,x+sign*(w/2+.13),.26,-1,spring,d+.08);
      for (const y of [.5,1.8]) {
        paint(iron,x+sign*w*.25,w*.37,y,y+.96,d+.08);
        paint(wood,x+sign*w*.25,w*.32,y+.07,y+.89,d+.1);
      }
    }
    gb.setColor(shade);
    arch(x,spring,w+.52,1.11,d+.08,.26);
    gb.setColor(stone);
    box(x-w/2-.65,x+w/2+.65,top+.28,top+.53,d,d+.94);
    for (const sign of [-1,1]) {
      const a = x+sign*(w/2+.46);
      parts.shaft(a,d+.25,-.14,top+.26,.25,.19);
      box(a-.33,a+.33,top-.12,top+.28,d,d+.58);
    }
    for (let i=-6; i<=6; i++) paint(iron,x+i*w/9,.06,top+.53,top+1.12,d+.92);
    paint(iron,x,w+1.28,top+1.12,top+1.2,d+.92);
  };
  return { ...parts, paint, arch, window, gate, pediment, stone, shade, light, iron, wood };
}
