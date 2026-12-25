// Palác Lažanských. Nárožní střechy jsou už v IPR (89044), chybí jim vikýře a zakončení.
// Průčelí a detail vstupu: https://www.hrady.cz/data_g/7602/75915.800r.jpg
// https://www.pametni-desky-v-praze.cz/wp-content/uploads/2020/10/Smetana-nabrezi_02-1.jpg
import { Color } from 'three';
import type { ShopFront } from './lampLight';
import type { GeoArrays } from './buildingGeometry';
import { DINING_PANE } from './shopRooms';
import { BAY_W, FLOOR_H, packFacade } from './facade';
import { portalParts, type PortalMesh } from './portalParts';

export const LAZANSKY = 303388;
const trim = new Color('#d5c6a9'), shadow = new Color('#998872'), copper = new Color('#759589');
const iron = new Color('#373d42'), glass = new Color('#29343a'), canvas = new Color('#87372c');

// Hrany vrcholových plošin podle IPR, v pořadí po obvodu střechy.
const tops = [
  [[-578, 627.1], [-577.5, 623.6], 33.6],
  [[-581.7, 665], [-581.2, 661.7], 33.4],
  [[-578.2, 665.3], [-581.7, 665], 33.4],
  [[-545.2, 663.7], [-549, 663.7], 33.4],
] as const;

// Nulová šířka značí zeď bez oken. Útlum lamp se řídí stejnou svislou
// souřadnicí jako na sousední ploše fasády, vikýře používají výšku nad patou.
function raisedParts(gb: PortalMesh, vertical: (y: number) => number): PortalMesh {
  return {
    setColor: c => gb.setColor(c),
    tri: (a, b, c) => gb.tri(a, b, c),
    vert: (x, y, z, nx, ny, nz) => gb.vert(x, y, z, nx, ny, nz, x * nz - z * nx, vertical(y), 0),
  };
}

export function palaceDormers(gb: PortalMesh, base: number, tile?: [number, number]): void {
  // Přehled zachová siluetu i nejvyšší bod zábradlí. Bez dalších oken na bocích vikýřů.
  const mesh: PortalMesh = tile ? {
    setColor: c => gb.setColor(c),
    tri: (a, b, c) => gb.tri(a, b, c),
    vert: (x, y, z, nx, ny, nz) => gb.vert(x, y, z, nx, ny, nz, ...tile, 1),
  } : raisedParts(gb, y => y - base);
  for (const [a, b, y] of tops) {
    const { box, flat, half, quad } = portalParts(mesh, y, b, a);
    gb.setColor(iron);
    if (tile) {
      flat(-half, half, 0.44, 0.56, 0);
      for (const s of [-half, half]) flat(s - 0.04, s + 0.04, 0, 0.45, 0);
      gb.setColor(copper);
      box(-0.74, 0.74, -3.85, -1.92, -0.25, 1.53);
      gb.setColor(glass);
      flat(-0.48, 0.48, -3.64, -2.28, 1.56);
      continue;
    }
    box(-half - 0.14, half + 0.14, -0.14, 0.13, -0.22, 0.22);
    flat(-half, half, 0.45, 0.52, 0);
    for (const s of [-half, 0, half]) flat(s - 0.04, s + 0.04, 0.1, 0.56, 0);
    gb.setColor(copper);
    box(-0.74, 0.74, -3.85, -2.02, -0.25, 1.53);
    box(-0.86, 0.86, -2.1, -1.92, -0.25, 1.63);
    quad([-0.86, -1.92, 1.63], [0.86, -1.92, 1.63], [0.35, -1.58, 1.63], [-0.35, -1.58, 1.63], [0, 0, 1]);
    gb.setColor(glass);
    flat(-0.48, 0.48, -3.64, -2.28, 1.56);
    gb.setColor(trim);
    flat(-0.03, 0.03, -3.64, -2.28, 1.58);
    flat(-0.48, 0.48, -2.79, -2.73, 1.58);
  }
}

const pane = new Color('#121314'), reflection = new Color('#19191a'), interior = new Color('#493226');
const plinth = new Color('#876453');
export const PALACE_GATE = 23.2; // od společného nároží po nábřeží
// Stanoviště pro nabídku i skutečné dveře používají stejnou vzdálenost od začátku průčelí.
export function palaceDoor(len: number, river: boolean): number | undefined {
  if (len < 9) return;
  if (river) return len > 20 ? len - PALACE_GATE : 2.5 * len / 4;
  return 0.5 * len / 8;
}

const light = new Color('#eee0c2'), door = new Color('#583c30');
// Nábřeží: 11 os mezi rizality, Národní: 9. Trojdílná okna mají společné ostění.
// https://english.radio.cz/sites/default/files/styles/rcz_lightbox_v2/public/images/palac_lazanskych_kavarna_slavia.jpg
export function palaceFront(gb: PortalMesh, nextPane: number, base: number, bottom: number, eave: number, plaster: Color, a: number[], b: number[], street?: (x: number, z: number) => number): number {
  const { half, box, quad, flat } = portalParts(gb, base, a, b);
  const len = 2 * half, dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
  const height = eave - base, h = Math.max(6.7, height * 0.30);
  // Patra kreslí tentýž materiál jako u sousedních domů včetně nočního světla.
  // Mění se pouze měřítko souřadnic fasády. Okap zůstává na výšce IPR.
  const floorH = (height - h) / 3;
  const raised = portalParts(raisedParts(gb, y => FLOOR_H * (1 + (y - base - h) / floorH)), base, a, b);
  const upper = (left: number, right: number, count: number) => {
    const width = count * BAY_W, top = 4 * FLOOR_H, pack = packFacade(top, 2);
    const v = (s: number, u: number, high: boolean) => gb.vert(
      a[0] + dx * s, high ? eave : base + h, a[1] + dz * s, -dz, 0, dx, u, high ? top : FLOOR_H, width, pack);
    // V rizalitech připadá polovina šířky na prostřední okno, po čtvrtině na krajní.
    const cuts = count === 3 ? [0, 0.25, 0.75, 1] : [0, 1];
    let i = v(left, 0, false), l = v(left, 0, true);
    for (let n = 1; n < cuts.length; n++) {
      const x = left + (right - left) * cuts[n], u = width * n / (cuts.length - 1);
      const j = v(x, u, false), k = v(x, u, true);
      gb.tri(i, j, k);
      gb.tri(i, k, l);
      i = j; l = k;
    }
    // Trojúhelné frontony prvního patra, nad nimi rovné nadokenní římsy.
    const groups = count === 3 ? 1 : count, pitch = (right - left) / groups;
    for (let n = 0; n < groups; n++) {
      const c = left - half + (n + 0.5) * pitch, w = pitch * 0.44;
      const y = h + 0.87 * floorH;
      gb.setColor(shadow);
      raised.flat(c - w, c + w, y - 0.09, y + 0.04, 0.08);
      raised.flat(c - w, c + w, y + floorH - 0.12, y + floorH + 0.02, 0.08);
      gb.setColor(light);
      raised.flat(c - w, c + w, y + floorH, y + floorH + 0.13, 0.14);
      for (const sign of [-1, 1]) {
        const x = c + sign * w;
        raised.quad([x, y, 0.15], [c, y + 0.32, 0.15], [c, y + 0.47, 0.15], [x, y + 0.15, 0.15], [0, 0, 1]);
      }
    }
    gb.setColor(plaster);
  };
  flat(-half, half, bottom - base, h, 0);
  const river = dz > 0.9;
  // Delší západní hrana zahrnuje i jižní rizalit. Zbylých jedenáct os
  // rozděluje malý půdorysný odskok na čtyři a sedm.
  const long = river && len > 20;
  const corner = (start: number, end: number) => {
    const c = (start + end) / 2;
    raised.flat(start - half, c - half - 2.45, h, height, 0);
    upper(c - 2.45, c + 2.45, 3);
    raised.flat(c - half + 2.45, end - half, h, height, 0);
    gb.setColor(light);
    for (const x of [start + 0.64, end - 0.64]) raised.box(x - half - 0.2, x - half + 0.2, h, height - 0.54, 0, 0.15);
    gb.setColor(plaster);
  };
  if (long) {
    upper(0, len - 8, 7);
    corner(len - 8, len);
  } else if (len < 9) corner(0, len);
  else upper(0, len, river ? 4 : 9);

  // Pata domu leží ve dvoře až tři metry pod chodníkem. Sokl sleduje ulici.
  const sill = (s: number) => (street?.(a[0] + dx * (half + s) - 0.3 * dz, a[1] + dz * (half + s) + 0.3 * dx) ?? base) - base + 1;
  gb.setColor(plinth);
  quad([-half, 0, 0.06], [half, 0, 0.06], [half, sill(half), 0.06], [-half, sill(-half), 0.06], [0, 0, 1]);
  gb.setColor(shadow);
  for (let y = 1.82; y < h - 0.4; y += 0.42) flat(-half, half, y, y + 0.045, 0.045);
  for (let floor = 0; floor <= 3; floor++) {
    const y = h + floor * floorH;
    const depth = floor === 3 ? 0.55 : floor === 0 ? 0.38 : 0.22;
    gb.setColor(shadow);
    raised.flat(-half, half, y - 0.4, y - 0.17, 0.055);
    gb.setColor(light);
    raised.box(-half, half, y - 0.21, y, -0.02, depth);
    if (floor === 3) raised.box(-half, half, y - 0.54, y - 0.26, -0.02, 0.3);
  }
  const shop = (start: number, end: number, count: number) => {
    const pitch = (end - start) / count, w = Math.min(2.15, pitch * 0.41);
    for (let i = 0; i < count; i++) {
      const s = start - half + pitch * (i + 0.5), l = s - w, r = s + w;
      const entry = Math.abs(s + half - (palaceDoor(len, river) ?? -1)) < 0.01;
      const low = entry ? 0 : sill(s);
      gb.setColor(light);
      flat(l - 0.14, r + 0.14, low - 0.16, h - 0.75, 0.08);
      if (!entry) flat(l - 0.2, r + 0.2, low - 0.17, low, 0.25);
      gb.setColor(pane);
      flat(l, r, low, h - 0.95, 0.12);
      gb.setColor(reflection);
      const bit = nextPane++;
      const top = h - 1.74, floor = entry ? sill(s) - 1 : low;
      const windowVertex = (x: number, y: number) => gb.vert(a[0] + dx * (half + x) - dz * 0.15,
        base + y, a[1] + dz * (half + x) + dx * 0.15, -dz, 0, dx, x - s, -1 - Math.max(0, y - floor) * 2.65 / (top - floor), DINING_PANE, bit);
      const bl = windowVertex(l + 0.08, floor + 0.08), br = windowVertex(r - 0.08, floor + 0.08);
      const tl = windowVertex(l + 0.08, top), tr = windowVertex(r - 0.08, top);
      gb.tri(bl, br, tr);
      gb.tri(bl, tr, tl);
      gb.setColor(interior);
      flat(l + 0.08, r - 0.08, low + 0.09, low + 0.26, 0.18);
      gb.setColor(iron);
      flat(l, r, h - 1.74, h - 1.65, 0.16);
      flat(s - 0.045, s + 0.045, low, h - 1, 0.21);
      gb.setColor(canvas);
      quad([l, h - 1.56, 0.89], [r, h - 1.56, 0.89], [r, h - 0.92, 0.08], [l, h - 0.92, 0.08], [0, 1, 1]);
      flat(l, r, h - 1.71, h - 1.56, 0.89);
    }
  };
  if (long) {
    const s = len - PALACE_GATE - half;
    shop(s + half + 2.5, len - 8, 4);
    shop(len - 8, len, 1);
    gb.setColor(door);
    flat(s - 1.25, s + 1.25, 0, h - 2.1, 0.12);
    for (let i = 0; i < 10; i++) {
      const point = (k: number): [number, number, number] =>
        [s + 1.25 * Math.cos(k * Math.PI / 10), h - 2.1 + 1.25 * Math.sin(k * Math.PI / 10), 0.12];
      quad(point(i), point(i + 1), [s, h - 2.1, 0.12], [s, h - 2.1, 0.12], [0, 0, 1]);
    }
    gb.setColor(light);
    for (const x of [s - 1.52, s + 1.52]) box(x - 0.19, x + 0.19, 0, h - 0.3, 0, 0.28);
    raised.box(s - 3.2, s + 3.2, h - 0.3, h, 0.12, 1.15);
    gb.setColor(iron);
    flat(s - 0.05, s + 0.05, 0, h - 2.1, 0.18);
    flat(s - 1.25, s + 1.25, h - 2.16, h - 2.04, 0.18);
    raised.flat(s - 3.2, s + 3.2, h + 0.85, h + 0.93, 1.12);
    for (let i = -8; i <= 8; i++) raised.flat(s + i * 0.39 - 0.035, s + i * 0.39 + 0.035, h, h + 0.86, 1.12);
  } else shop(0, len, len < 9 ? 1 : river ? 4 : 8);
  return nextPane;
}

// Jednou při načtení přiřadíme středy dvaceti tabulí k průčelím pro záři.
// Krátké odskočené rizality bez vlastní provozovny patří ke krajnímu poli sousední hrany.
export function palaceLights(geo: readonly (GeoArrays | null)[], fronts: readonly ShopFront[]) {
  const groups = new Map<ShopFront, { bit: number; t: number }[]>();
  for (const g of geo) {
    if (!g) continue;
    for (let i = 0; i < g.position.length / 3; i++) {
      if (g.extra[4 * i + 2] !== DINING_PANE) continue;
      const u = g.extra[4 * i], bit = g.extra[4 * i + 3];
      const nx = g.normal[3 * i], nz = g.normal[3 * i + 2];
      const x = g.position[3 * i] - u * nz, z = g.position[3 * i + 2] + u * nx;
      let best: ShopFront | undefined, t = 0, distance = Infinity;
      for (const f of fronts) {
        if (nx * f.nx + nz * f.nz < 0.99) continue;
        const dx = f.bx - f.ax, dz = f.bz - f.az;
        const k = Math.max(0, Math.min(1, ((x - f.ax) * dx + (z - f.az) * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot(x - f.ax - k * dx, z - f.az - k * dz);
        if (d < distance) { best = f; distance = d; t = k; }
      }
      if (!best) continue;
      const group = groups.get(best) ?? [];
      if (!group.some(p => p.bit === bit)) group.push({ bit, t });
      groups.set(best, group);
    }
  }
  return (open: (front: ShopFront) => ShopFront[]) => {
    let mask = 0;
    for (const [front, panes] of groups) {
      const spans = open(front);
      for (const { bit, t } of panes) {
        const x = front.ax + t * (front.bx - front.ax), z = front.az + t * (front.bz - front.az);
        if (spans.some(f => (x - f.ax) * (x - f.bx) + (z - f.az) * (z - f.bz) <= 1e-6)) mask |= 1 << bit;
      }
    }
    return mask;
  };
}
