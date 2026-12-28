// Strakova akademie, Václav Roštlapil. Pohled z Letné a ze zahrady viz docs/visuals/dalka-dominanty.md.
import { NIGHT_MODEL_PANE } from './shopRooms';
import { Color } from 'three';
import { strakaFront } from './strakaFront';
import { COVER } from './roofDetails';
import { portalParts, type P, type PortalMesh } from './portalParts';

export const STRAKA = 19797198;
const MAIN = 456174853;
type Part = { id: number; p: ArrayLike<number> };
export function strakaDome(b: Part): boolean {
  return (b.id === MAIN || b.id === 754257849 || b.id === 754257850) && b.p.length === 8;
}

const stone = new Color('#e1ceaa'), patina = new Color('#57786f'), copper = new Color('#81ad9f');
const mantle = new Color('#506e67');
const seam = new Color('#456b60'), dark = new Color('#253334'), rim = new Color('#a0bcac');

// Výplň bez procedurálních oken. V přehledu musí první dvě složky zůstat adresou dlaždice.
function shell(g: PortalMesh, base: number, tile?: [number, number]): PortalMesh {
  return {
    setColor: c => g.setColor(c),
    tri: (a, b, c) => g.tri(a, b, c),
    vert: (x, y, z, nx, ny, nz, u, v, code, span) => tile ? g.vert(x, y, z, nx, ny, nz, ...tile, 1)
      : code === NIGHT_MODEL_PANE ? g.vert(x,y,z,nx,ny,nz,u,v,code,span)
      : g.vert(x, y, z, nx, ny, nz, x * nz - z * nx, y - base, 0),
  };
}

// Obě boční báně jsou podlouhlé. Pořadí rohů v OSM je na každém pavilonu jiné.
export function strakaRoof(g: PortalMesh, b: Part, base: number, top: number, tile?: [number, number], support = false): void {
  const { p } = b, main = b.id === MAIN;
  const length = (i: number) => Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
  const i = length(0) > length(2) ? 0 : 2;
  const a = length(i) / 2, h = length(2 - i) / 2;
  const x = (p[0] + p[4]) / 2, z = (p[1] + p[5]) / 2;
  const dx = (p[i + 2] - p[i]) / 2, dz = (p[i + 3] - p[i + 1]) / 2;
  const mesh = shell(g, base, tile);
  let metal = false;
  const { quad, lathe } = portalParts({
    ...mesh,
    vert: (x, y, z, nx, ny, nz) => metal && !tile
      ? g.vert(x, y, z, nx, ny, nz, x * nz - z * nx, -1 - (y - base), COVER.copper)
      : mesh.vert(x, y, z, nx, ny, nz, 0, 0, 0),
  }, base, [x - dx, z - dz], [x + dx, z + dz]);
  // Dlouhá hrana obou pavilonů musí směřovat k severovýchodu, aby štít hleděl k řece.
  const sign = dx < 0 ? -1 : 1;
  const front = () => strakaFront(mesh, base, x, z, sign * dx, sign * dz, main, !!tile || support);
  // Nad hřebenem rozdělit výšku v poměru plášť : báň : lucerna se špicí = 3 : 4 : 4.
  const peak = top - base, rise = main ? (peak + 1.4 - 19.2) * 4 / 11 : 3.5;
  const foot = main ? peak + 1.4 - 2 * rise : peak - 4;
  // Plynulý přechod od pravoúhlého soklu ke klenutým nárožím.
  const corners = (w: number, d: number, y: number, radius: number): P[] => {
    const points: P[] = [];
    for (let k = 0; k < 4; k++) {
      const u = (k === 0 || k === 3 ? 1 : -1) * (w - radius);
      const v = (k < 2 ? 1 : -1) * (d - radius);
      for (let j = 0; j <= 3; j++) {
        const angle = (k + j / 3) * Math.PI / 2;
        points.push([u + radius * Math.cos(angle), y, v + radius * Math.sin(angle)]);
      }
    }
    return points;
  };
  let ring = corners(a, h, 9.2, .12);
  function band(c: Color, y: number, w: number, d: number, cut: number): void {
    const next = corners(w, d, y, cut);
    g.setColor(c);
    metal = c === copper || c === patina || c === mantle;
    for (let k = 0; k < ring.length; k++) {
      const j = (k + 1) % ring.length;
      const [u,,v] = ring[k], [s,,t] = ring[j];
      quad(ring[k], ring[j], next[j], next[k], [t-v, 0, u-s]);
    }
    ring = next;
    metal = false;
  }
  band(stone, 14.2, a, h, .12);
  band(stone, 14.45, a + .18, h + .18, .16);
  band(seam, 14.65, a + .25, h + .25, .19);
  // Souvislý plášť se u paty mírně rozšiřuje, bez příčné římsy uprostřed.
  if (main) {
    band(mantle, 15.4, a - .16, h - .16, .25);
    band(mantle, 16.8, a - .55, h - .55, .36);
  }
  band(main ? mantle : patina, foot - 2, a - 1, h - 1, .52);
  band(seam, foot - 1.8, a - .72, h - .72, .55);
  band(patina, foot - .45, a - .72, h - .72, .55);
  band(seam, foot - .16, a - .2, h - .2, .7);
  band(rim, foot, a - .2, h - .2, .7);

  for (const [f, inset] of [[.28,.04],[.55,.16],[.75,.34],[.9,.61],[1,1]]) {
    const w = a - .22 - inset * a * (main ? .74 : .29);
    const d = h - .22 - inset * h * (main ? .69 : .53);
    band(copper, foot + rise * f, w, d, d * (main ? .46 + .48 * f : .24 + .38 * f));
  }
  const cap = foot + rise;
  for (let k = 1; k < ring.length - 1; k++) quad(ring[0], ring[k], ring[k+1], ring[k+1], [0,1,0]);
  if (!main) {
    g.setColor(seam);
    for (const sign of [-1, 1]) lathe(sign * a * .53, 0, [[.22,cap],[.13,peak-.25],[0,peak]], 6);
    front();
    return;
  }
  // OSM height končí na střeše lucerny. Osazená špice s koulí je nad ní.
  // Včetně špice má lucerna na snímku z Letné přibližně výšku vlastní báně.
  const sill = cap + .59, eave = peak - .91;
  g.setColor(seam);
  lathe(0, 0, [[1.41, cap], [1.21, cap + .16], [.96, cap + .34], [.96, cap + .52], [1.23, sill], [.77, sill]], 12);
  g.setColor(dark);
  lathe(0, 0, [[.77, sill], [.77, eave]], 12);
  g.setColor(copper);
  lathe(0, 0, [[.77, eave], [1.21, eave], [1.24, eave + .16], [.96, eave + .28],
    [.76, peak - .48], [.64, peak - .19], [.25, peak]], 12, true);
  g.setColor(seam);
  // Úzká ozdobná špice není stupínek. Podklad uzavře vrchlík v jeho kótě.
  if (support) {
    front();
    lathe(0, 0, [[.25, peak], [0, peak]], 12);
    return;
  }
  lathe(0, 0, [[.25, peak], [.1, peak + .24], [.1, peak + .46],
    [.27, peak + .62], [.28, peak + .77], [.18, peak + .92], [.08, peak + .96], [0, peak + 1.4]], 8);
  front();
  if (tile) return;
  g.setColor(seam);
  for (let k = 0; k < 8; k++) {
    const t = k * Math.PI / 4;
    lathe(.95 * Math.cos(t), .95 * Math.sin(t), [[.12, sill], [.09, eave]], 6);
  }
  // Zapouzdřené oválné vikýře na všech stranách, rám před sklem.
  for (const end of [false, true]) for (const side of [-1, 1]) for (const s of end ? [0] : [-3.6, 0, 3.6]) {
    const axis = (u: number, y: number, v: number): P => end ? [v, y, u] : [u, y, v];
    // Patka a lomená korunka vikýře předsazené před plášť.
    const at = (u: number, y: number, depth: number) => axis(s + u, foot + y, side * ((end ? a : h) + depth));
    const out = axis(0, 0, side);
    g.setColor(seam);
    quad(at(-.82,.38,-.1), at(.82,.38,-.1), at(.71,1.58,-.16), at(-.71,1.58,-.16), out);
    g.setColor(rim);
    for (const dir of [-1,1]) {
      quad(at(.8*dir,2.38,-.12), at(0,2.93,-.12), at(0,3.12,-.12), at(.87*dir,2.57,-.12), out);
      quad(at(.8*dir,2.38,-.12), at(0,2.93,-.12), at(0,2.93,-2), at(.8*dir,2.38,-2), axis(dir,1,0));
    }
    const point = (k: number, r: number, d: number) =>
      axis(s + r * .62 * Math.cos(k * Math.PI / 6), foot + 1.75 + r * .91 * Math.sin(k * Math.PI / 6),
        side * ((end ? a : h) + d));
    for (let k = 0; k < 12; k++) {
      const j = k + 1;
      g.setColor(seam);
      quad(point(k, 1, -1.65), point(j, 1, -1.65), point(j, 1, -.21), point(k, 1, -.21),
        axis(Math.cos((k + .5) * Math.PI / 6), Math.sin((k + .5) * Math.PI / 6), 0));
      g.setColor(rim);
      quad(point(k, 1, -.21), point(j, 1, -.21), point(j, .7, -.16), point(k, .7, -.16), out);
      g.setColor(dark);
      quad(point(k, .7, -.16), point(j, .7, -.16), point(0, 0, -.16), point(0, 0, -.16), out);
    }
  }
}

export function strakaChimneys(g: PortalMesh, top: number, tile?: [number, number]): void {
  const mesh = shell(g, top - 14.2, tile);
  g.setColor(stone);
  // Hřebeny mezi rizalitem a koncovými pavilony, bez komínů na příčných spojkách.
  for (const [a,b] of [[[-713,-449],[-622,-558]], [[-627,-562],[-603,-542]], [[-718,-444],[-699,-428]]]) {
    const { half, block, quad } = portalParts(mesh, top, a, b);
    const count = Math.floor(half * 2 / 9);
    for (let j = 0; j < count; j++) {
      const s = half * ((2 * j + 1) / count - 1);
      if (count > 5 && Math.abs(s) < 11) continue;
      const chimney = (w: number, d: number, from: number, to: number, cap: boolean) => {
        block(s - w, s + w, from, to, -d, d, cap);
        quad([s + w, from, -d], [s - w, from, -d], [s - w, to, -d], [s + w, to, -d], [0, 0, -1]);
      };
      chimney(.47, .35, -5, .65, false);
      chimney(.56, .43, .65, .9, true);
    }
  }
}
