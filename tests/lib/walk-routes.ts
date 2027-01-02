// Chůze a jízda po všech osách desek, schodů a ulic v okolí zábran lávek, se zábranami a bez nich.
// Sdílí ji nástroj na výjimky (tools/build-walk-rail-openings.ts) a test.
import { readFileSync, readdirSync } from 'node:fs';
import { Bridges, type DeckSeg } from '../../src/world/Bridges';
import { Collision, type Seg } from '../../src/world/Collision';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { builtSolidParapets } from './solid-parapets';

const FOOT = /^(footway|path|steps|pedestrian|cycleway|platform|bridleway|corridor|track)$/;
export interface Route { id: number; kind: string; ax: number; az: number; bx: number; bz: number; y0: number; y1: number; lat: number; radius: number; height: number; dir: 1 | -1 }
export interface Block { route: Route; x: number; z: number; h: number; ux: number; uz: number }

export async function walkWorld() {
  const segs: DeckSeg[] = [];
  const proto = Bridges.prototype as unknown as { addSeg(s: DeckSeg): void };
  const add = proto.addSeg;
  proto.addSeg = function (s: DeckSeg) { segs.push(s); add.call(this, s); };
  const built = await builtSolidParapets().finally(() => { proto.addSeg = add; });
  const { bridges, terrain } = built;
  const walk = new Set(bridges.walkGuards);
  const base = bridges.deckGuards.filter((g) => !walk.has(g));
  /** Kolize jen s danými zábranami desek. */
  const only = (guards: readonly Seg[]) => {
    const all = bridges.deckGuards.slice();
    bridges.deckGuards.splice(0, bridges.deckGuards.length, ...guards);
    const c = new Collision(terrain, bridges, [], [], []);
    bridges.deckGuards.splice(0, bridges.deckGuards.length, ...all);
    return c;
  };
  const collision = (extra: readonly Seg[]) => only([...base, ...extra]);
  return { bridges, terrain, segs, collision, only };
}

/** Osy v dosahu daných zábran, každá oběma směry a s přesahem 3 m za oba konce (nástupy a napojení). */
export function walkRoutes(world: Awaited<ReturnType<typeof walkWorld>>, guards: readonly Seg[]): Route[] {
  // Buňky po celé délce zábrany: sloučené úseky mají i několik metrů.
  const C = 8, cells = new Set(guards.flatMap((g) => {
    const n = Math.max(1, Math.ceil(Math.hypot(g.bx - g.ax, g.bz - g.az) / 1));
    return Array.from({ length: n + 1 }, (_, k) => `${Math.floor((g.ax + (g.bx - g.ax) * k / n) / C)},${Math.floor((g.az + (g.bz - g.az) * k / n) / C)}`);
  }));
  const near = (x0: number, z0: number, x1: number, z1: number, m: number) => {
    for (let i = Math.floor((Math.min(x0, x1) - m) / C); i <= Math.floor((Math.max(x0, x1) + m) / C); i++)
      for (let j = Math.floor((Math.min(z0, z1) - m) / C); j <= Math.floor((Math.max(z0, z1) + m) / C); j++) if (cells.has(`${i},${j}`)) return true;
    return false;
  };
  const routes: Route[] = [];
  const push = (r: Omit<Route, 'dir'>) => routes.push({ ...r, dir: 1 }, { ...r, dir: -1 });
  for (const s of world.segs) {
    if (!s.hw || !near(s.ax, s.az, s.bx, s.bz, s.hw + 4)) continue;
    const L = Math.hypot(s.bx - s.ax, s.bz - s.az), id = s.id ?? 0;
    const y0 = s.stairAt?.(s.ax, s.az) ?? s.floorAt?.(s.ax, s.az) ?? s.ha, y1 = s.stairAt?.(s.bx, s.bz) ?? s.floorAt?.(s.bx, s.bz) ?? s.hb;
    const seg = { id, ax: s.ax, az: s.az, bx: s.bx, bz: s.bz, y0, y1 };
    const side = Math.min(1, s.hw - .65);
    for (const lat of side > .05 ? [0, side, -side] : [0]) push({ ...seg, kind: 'deska', lat, radius: .3, height: 1.4 });
    if (s.hw >= 2.5 && L > 4) push({ ...seg, kind: 'auto-deska', lat: 0, radius: .9, height: 1.5 });
  }
  const dir = new URL('../../public/data/world/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.startsWith('t_'))) {
    const tile = decodeTile(new Uint8Array(readFileSync(new URL(f, dir))).buffer) as { roads: { id: number; t: string; p: ArrayLike<number>; bridge?: boolean; tunnel?: boolean }[] };
    for (const r of tile.roads) {
      if (r.tunnel || r.bridge) continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const [ax, az, bx, bz] = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]];
        if (!near(ax, az, bx, bz, 4)) continue;
        const car = !FOOT.test(r.t);
        push({ id: r.id, kind: `zem-${r.t}`, ax, az, bx, bz, y0: world.terrain.heightAt(ax, az), y1: world.terrain.heightAt(bx, bz), lat: 0, radius: car ? .9 : .3, height: car ? 1.5 : 1.4 });
      }
    }
  }
  return routes;
}

/** Patočkova: zastavení jen v třímetrovém přesahu za koncem osy, kde se deska láme nebo zužuje a zkouška jde rovně
 *  do zábradlí sousedního dílu (u 84631520 přímo za ním začíná). Po cestách samých chůze projde (bridge-walk --way). */
const OVERSHOOT = [[84631520, -4027.8, 244.7], [1316746772, -4025.3, 243.3], [1316746772, -4025.7, 242.6], [1316746772, -4051.6, 200.3]];

/** Kde zábrany zastaví cestu, kterou se bez nich projde (zábradlí chránící před pádem se nepočítá). */
export function blocked(route: Route, without: Collision, withGuards: Collision): Block | null {
  const { ax, az, bx, bz, lat, radius, height, dir } = route;
  const L = Math.hypot(bx - ax, bz - az);
  if (!L) return null;
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  const s0 = dir > 0 ? -3 : L + 3, total = L + 6;
  const x0 = ax + ux * s0 - uz * lat, z0 = az + uz * s0 + ux * lat;
  const h0 = without.groundAt(x0, z0, (dir > 0 ? route.y0 : route.y1) + .35).y;
  const run = (c: Collision) => {
    let x = x0, z = z0, h = h0, best = 0, stall = 0;
    for (let k = 0; k < total * 10 && best < total; k++) {
      const p = c.resolve(x + ux * .2 * dir, z + uz * .2 * dir, radius, h + .35, height);
      const g = c.groundAt(p.x, p.z, h + .5).y;
      if (h - g > 1) return { best, fell: true, x: p.x, z: p.z, h };
      x = p.x; z = p.z; h = g;
      const got = ((x - x0) * ux + (z - z0) * uz) * dir;
      stall = got > best + .02 ? 0 : stall + 1;
      best = Math.max(best, got);
      if (stall > 8) break;
    }
    return { best, fell: false, x, z, h };
  };
  const b = run(withGuards);
  if (b.best >= total - .3) return null;
  const a = run(without);
  if (b.best >= Math.min(a.best, total - .3) - .5) return null;
  // Bez zábrany by se spadlo: přehrazení je to jen tehdy, když cesta stojí ještě uvnitř vlastní osy.
  const at = s0 + dir * b.best;
  // Jen mimo vlastní osu: uvnitř úseku se zastavení hlásí i na vyjmutých místech.
  if ((at < 0 || at > L) && OVERSHOOT.some(([id, x, z]) => id === route.id && Math.hypot(b.x - x, b.z - z) < .5)) return null;
  if (a.fell && (at < .05 || at > L - .05 || b.best > a.best - 1.2)) return null;
  return { route, x: b.x, z: b.z, h: b.h, ux: ux * dir, uz: uz * dir };
}
