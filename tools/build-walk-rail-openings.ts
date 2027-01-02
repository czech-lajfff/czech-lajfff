// Výjimky ze zábran lávek a schodů: díly, které by přehradily cestu (chůze a jízda po všech osách).
// Po změně dat mostů nebo silnic: npx vite-node tools/build-walk-rail-openings.ts && npm run data:walkrails
import { readFileSync, writeFileSync } from 'node:fs';
import type { Seg } from '../src/world/Collision';
import { walkRailGuards } from '../src/world/walkRailGuards';
import { blocked, walkRoutes, walkWorld } from '../tests/lib/walk-routes';

const world = await walkWorld();
const { bridges, terrain, collision } = world;
// bez slučování: výjimky se zapisují po půlmetrových dílech
const guards = walkRailGuards(bridges.walkRails, (x, z, maxY) => Math.max(terrain.heightAt(x, z), bridges.deckAt(x, z, maxY) ?? -Infinity), [], [], 0);
const without = collision([]);
const all = collision(guards);
// Collision si tvar dílu drží zvlášť; otevřený díl stačí v něm schovat hluboko pod zem.
type Shape = { base: number; endBase: number; top: number; topB: number };
const shape = (g: Seg) => (g as unknown as { shape: Shape }).shape;
const heights = new Map(guards.map((g) => [g, { base: shape(g).base, endBase: shape(g).endBase, top: shape(g).top, topB: shape(g).topB }]));
const opened = new Set<Seg>();
const open = (g: Seg) => { opened.add(g); Object.assign(shape(g), { base: -1e4, endBase: -1e4, top: -1e4, topB: -1e4 }); };
const close = (g: Seg) => { opened.delete(g); Object.assign(shape(g), heights.get(g)); };
const routes = walkRoutes(world, guards);
console.log('zábran', guards.length, 'tras', routes.length);
const mid = (g: Seg) => [(g.ax + g.bx) / 2, (g.az + g.bz) / 2, (g.base! + (g.endBase ?? g.base!)) / 2];
// Díly, na kterých uvázla úplná chůze po mostech (tests/dev/bridge-walk.ts --compare) nebo testy tras:
// tyhle trasy tady neprocházíme, proto jsou zapsané zvlášť a zůstávají otevřené.
const forced = JSON.parse(readFileSync(new URL('./walk-rail-forced.json', import.meta.url), 'utf8')) as number[][];
const kept = new Set<Seg>();
for (const g of guards) {
  const [x, z, y] = mid(g);
  if (forced.some(([fx, fz, fy]) => Math.abs(fx - x) < .15 && Math.abs(fz - z) < .15 && Math.abs(fy - y) < .5)) { kept.add(g); open(g); }
}
console.log('vynuceně otevřeno', kept.size);
// Otevírá díly před místy zastavení, dokud nějaká trasa stojí.
function search() {
  // jak daleko od místa zastavení hledat díl; u trasy, kde nic nepřibylo, se okruh rozšíří
  const reach = new Map<(typeof routes)[number], number>();
  let pending = routes;
  for (let round = 1; pending.length && round <= 80; round++) {
    const next: typeof routes = [];
    let added = 0;
    for (const route of pending) {
      const b = blocked(route, without, all);
      if (!b) continue;
      next.push(route);
      const wide = reach.get(route) ?? 0;
      let mine = 0;
      for (const g of guards) {
        if (opened.has(g) || Math.abs(g.base - b.h) > 2.5) continue;
        const dx = g.bx - g.ax, dz = g.bz - g.az, t = Math.max(0, Math.min(1, ((b.x - g.ax) * dx + (b.z - g.az) * dz) / (dx * dx + dz * dz || 1)));
        const px = g.ax + dx * t - b.x, pz = g.az + dz * t - b.z;
        // nejdřív jen díly před čelem, do vzdálenosti těla a jednoho dílu po stranách
        if (Math.hypot(px, pz) < route.radius + .35 + wide && (wide > 0 || px * b.ux + pz * b.uz > -.15)) { open(g); mine++; }
      }
      added += mine;
      if (!mine) reach.set(route, wide + .4);
    }
    console.log('kolo', round, 'zastavených tras', next.length, 'nově otevřených dílů', added);
    pending = next;
  }
  return pending;
}
let pending = search();
console.log('otevřeno při hledání', opened.size);
// Zpátky zavřít všechno, co žádnou trasu nezastaví.
const C = 8, byCell = new Map<string, typeof routes>();
for (const r of routes) {
  const L = Math.hypot(r.bx - r.ax, r.bz - r.az) || 1, ux = (r.bx - r.ax) / L, uz = (r.bz - r.az) / L;
  const cells = new Set<string>();
  for (let d = -3; d <= L + 3; d += 2) cells.add(`${Math.floor((r.ax + ux * d) / C)},${Math.floor((r.az + uz * d) / C)}`);
  for (const key of cells) (byCell.get(key) ?? byCell.set(key, []).get(key)!).push(r);
}
const around = (g: Seg) => {
  const near = new Set<(typeof routes)[number]>(), i = Math.floor(g.ax / C), j = Math.floor(g.az / C);
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const r of byCell.get(`${a},${b}`) ?? []) near.add(r);
  return [...near];
};
const stuck = new Set(pending);
for (const g of [...opened]) {
  if (kept.has(g)) continue;
  close(g);
  if (around(g).some((r) => !stuck.has(r) && blocked(r, without, all))) open(g);
}
// Po zavření ještě jednou: hodně odsunutá postava se může opřít i o díl mimo okolí, které se zkoušelo.
const left = search();
for (const route of left) console.log('zůstává', route.kind, route.id, route.ax.toFixed(1), route.az.toFixed(1), route.lat.toFixed(1), route.dir);
const rows = [...opened].map((g) => mid(g).map((v) => +v.toFixed(2)));
writeFileSync(new URL('../src/world/walkRailOpenings.json', import.meta.url), `[${rows.map((r) => JSON.stringify(r)).join(',\n')}]\n`);
console.log('stojí', left.length, 'otevřeno', rows.length, 'z', guards.length);
