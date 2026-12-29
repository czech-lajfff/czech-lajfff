import { Color } from 'three';
import { portalParts, type P, type PortalMesh, type PortalPart } from './portalParts';

export const SAXON_PORTAL = 518346574;
export const SAXON_CENTRE = { x: -1061.7, z: 32.5, y: 2.15 };

// Saský dům čp. 55. Obrys a výška 4,3 m z vydané dlaždice, poměry podle
// čelní fotografie ČVUT https://stonetopography.is.cvut.cz/monument/79/-1
// Souřadnice fotografie (x 95–425, y 18–345) nejsou geodetické zaměření.
const stone = new Color('#968575'), light = new Color('#b6a48e'), joint = new Color('#645a50');
const wood = new Color('#553a2b'), panel = new Color('#39271f');
export function addSaxonPortal(gb: PortalMesh, base: number, part: PortalPart): void {
  const { half, surface, quad, box, flat } = portalParts(gb, base, [-1059.3, 32.8], [-1064.1, 32.2]);
  const x = (u: number) => (u - 260) * half / 165, y = (v: number) => (345 - v) * 4.3 / 327;
  if (part === 'body') {
    surface('plain');
    gb.setColor(joint);
    box(x(118), x(402), -0.3, y(38), -0.12, 0.48, false);
    gb.setColor(stone);
    box(x(103), x(417), y(40), y(26), -0.12, 0.57);
    gb.setColor(light);
    box(-half, half, y(26), y(18), -0.12, 0.66);
    surface();
    gb.setColor(wood);
    flat(x(178), x(342), -0.2, y(170), 0.49);
    for (let i = 0; i < 12; i++) {
      const point = (k: number): P => [x(260 + 82 * Math.cos(k * Math.PI / 12)), y(170 - 80 * Math.sin(k * Math.PI / 12)), 0.49];
      quad([0, y(170), 0.49], point(i), point(i + 1), point(i + 1), [0, 0, 1]);
    }
  } else if (part === 'near') {
    surface('plain');
    for (const side of [-1, 1]) {
      // Přesah za lícem ostění potřebuje bok až ke zdi, protože box nemá záda.
      const slab = (a: number, b: number, top: number, bottom: number, d: number) =>
        box(side * x(side > 0 ? a : b), side * x(side > 0 ? b : a), y(bottom), y(top), b > 402 ? -0.12 : 0.48, d);
      gb.setColor(stone);
      slab(343, 410, 266, 360, 0.58);
      for (let i = 0; i < 5; i++) slab(343, 402, 171 + 19 * i, 189 + 19 * i, i % 2 ? 0.56 : 0.60);
      slab(368, 402, 40, 170, 0.55);
      gb.setColor(light);
      slab(341, 411, 263, 272, 0.63);
      slab(341, 411, 324, 331, 0.62);
      slab(370, 409, 62, 70, 0.61);
    }
    // Klenáky mezi půlkruhem vrat a vodorovnou římsou.
    for (let i = 0; i < 12; i++) {
      const point = (k: number, outer: boolean): P => {
        const a = k * Math.PI / 12;
        const r = outer ? Math.min(108 / Math.abs(Math.cos(a)), 129 / Math.sin(a)) : 83;
        return [x(260 + r * Math.cos(a)), y(170 - r * Math.sin(a)), 0.57];
      };
      gb.setColor(i % 2 ? stone : light);
      quad(point(i + 0.02, false), point(i + 0.02, true), point(i + 0.98, true), point(i + 0.98, false), [0, 0, 1]);
    }
    surface();
    gb.setColor(panel);
    for (const u of [195, 278]) {
      flat(x(u), x(u + 47), y(284), y(193), 0.50);
      flat(x(u), x(u + 47), y(329), y(305), 0.50);
    }
    box(x(178), x(342), y(176), y(162), 0.49, 0.55);
    box(x(256), x(264), 0, y(93), 0.491, 0.54);
  }
}
