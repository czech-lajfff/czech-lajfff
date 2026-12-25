import { pointInRing } from '../core/util';
import { projectOnPolyline } from './pedLogic';

interface Park { p: number[]; holes?: number[][] }
interface Target { s: number; park?: Park }
function insidePark(x: number, z: number, park: Park) {
  return pointInRing(x,z,park.p) && !park.holes?.some(h => pointInRing(x,z,h));
}
interface Places { parks: Park[]; parkNodes: [number, number][] }
interface Path { pts: ArrayLike<number>; cum: number[]; len: number; loop: boolean; bridge: boolean }
interface Walker { x: number; z: number; path: Path; s: number; dir: number; xing: unknown; pause: number; dog?: { bag: boolean; pickup?: unknown } }

/** Vyber jen cíle na existující pěší trase, nikdy zkratku plotem, domem nebo přes vozovku. */
export class DogWalks {
  private cache = new WeakMap<Path, Target[]>();
  private visits = new WeakMap<Walker, { path: Path; done: boolean }>();
  private parks;
  private nodes;
  constructor(world: { version: number; dogPlaces?: Places }) {
    this.nodes = world.dogPlaces?.parkNodes ?? [];
    this.parks = (world.dogPlaces?.parks ?? []).map(a => {
      let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
      for (let i = 0; i < a.p.length; i += 2) {
        west = Math.min(west, a.p[i]); east = Math.max(east, a.p[i]);
        north = Math.min(north, a.p[i+1]); south = Math.max(south, a.p[i+1]);
      }
      return { ...a, west, east, north, south };
    });
  }

  private targets(path: Path) {
    const cached = this.cache.get(path);
    if (cached) return cached;
    const out: Target[] = [], pts = path.pts;
    for (const [x,z] of this.nodes) {
      const t = projectOnPolyline(pts, path.cum, x, z);
      if (t.d <= 2) out.push({ s: t.s });
    }
    for (let i = 0; i+3 < pts.length; i += 2) {
      const ax = pts[i], az = pts[i+1], bx = pts[i+2], bz = pts[i+3];
      const len = path.cum[i/2+1] - path.cum[i/2];
      if (!len) continue;
      for (const a of this.parks) {
        if (Math.max(ax,bx) < a.west || Math.min(ax,bx) > a.east ||
            Math.max(az,bz) < a.north || Math.min(az,bz) > a.south) continue;
        const steps = Math.max(1, Math.ceil(len / 2));
        // Cíl patří doprostřed souvislého úseku uvnitř výběhu, ne na první vzorek u plotu.
        let first = -1;
        for (let j = 0; j <= steps + 1; j++) {
          const t = j / steps, x = ax + (bx-ax)*t, z = az + (bz-az)*t;
          const inside = j <= steps && insidePark(x,z,a);
          if (inside && first < 0) first = j;
          if (!inside && first >= 0) {
            out.push({ s: path.cum[i/2] + (first + j - 1) / (2 * steps) * len, park: a });
            first = -1;
          }
        }
      }
    }
    this.cache.set(path,out);
    return out;
  }

  /** Nízká frekvence obnovy chodců, ne vykreslovací smyčka. Úklid má vždy přednost. */
  steer(p: Walker) {
    if (!p.dog || p.dog.bag || p.dog.pickup || p.xing || p.path.bridge || !(this.nodes.length || this.parks.length)) return;
    let visit = this.visits.get(p);
    if (visit?.path !== p.path) {
      visit = { path: p.path, done: false };
      this.visits.set(p,visit);
    }
    if (visit.done) return;
    let delta = Infinity;
    let park: Park | undefined;
    for (const target of this.targets(p.path)) {
      let d = target.s - p.s;
      if (p.path.loop && Math.abs(d) > p.path.len/2) d -= Math.sign(d)*p.path.len;
      if (Math.abs(d) < Math.abs(delta)) { delta = d; park = target.park; }
    }
    if (Math.abs(delta) <= 1.8 && (!park || insidePark(p.x,p.z,park))) {
      p.pause = Math.max(p.pause, 4);
      visit.done = true;
    } else if (delta !== 0 && Math.abs(delta) <= 80) p.dir = Math.sign(delta);
  }
}
