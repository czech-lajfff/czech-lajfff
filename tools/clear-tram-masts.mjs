// Stožáry tramvajové troleje, které vyšly do vozovky nebo na kolej, posune podél závěsu na nejbližší volné místo.
// node tools/clear-tram-masts.mjs [--dry]; spusť po build-tram-supports.mjs a po každé přestavbě světa.
// Kde místo není, zavěsí trolej napříč ulicí, jinak závěs vynechá. Data © přispěvatelé OpenStreetMap, ODbL.
import fs from 'node:fs';
import { dist, driven, free, hits, inside, rails, walls } from './lib/roadside.mjs';

/** posun ven a dovnitř, nejdelší výložník a polovina příčného závěsu, blízkost koleje pokládaná za chybu (m) */
const OUT = 8, IN = 4, ARM = 11, SPAN = 20, ON_RAIL = 1.25;
/** o kolik smí pata zasahovat za kraj vozovky: šířky z OSM jsou zaokrouhlené (stejně jako foreignRoadway.ts) */
const EDGE = 0.3, KERB = 0.35;
const file = 'src/transit/tramSupports.json', data = JSON.parse(fs.readFileSync(file, 'utf8'));
const deep = (g, x, z, r) => g.at(x, z).some((e) => !e.deck && dist(e, x, z) < e.r - r);
const wrong = (x, z) => deep(driven, x, z, KERB + EDGE) || rails.at(x, z).some((e) => dist(e, x, z) < ON_RAIL);
/** nájezd Štefánikova mostu od Letné: vedle zvýšené desky je země o 5 až 10 m níž, příčný závěs tam nemá o co stát */
const onRamp = (x, z) => x > 300 && x < 420 && z > -900 && z < -840;
/** konec příčného závěsu od koleje `c` ve směru `u`: první volné místo nebo průčelí do 20 m */
const span = (c, u, sg, bx, bz) => {
  for (let d = 2; d <= SPAN; d += 0.1) {
    const p = [Math.round((c[0] + u[0] * sg * d - bx) * 10), Math.round((c[1] + u[1] * sg * d - bz) * 10)], x = bx + p[0] / 10, z = bz + p[1] / 10;
    if (walls.at(x, z).some((e) => dist(e, x, z) < 0.15)) return { p, wall: true };
    if (free(x, z) && !hits(walls, x, z) && !inside(x, z)) return { p, wall: false };
  }
  return null;
};
let spans = 0, moved = 0, dropped = 0, total = 0, far = 0;
const gone = [];
for (const [key, m] of Object.entries(data)) {
  const [bx, bz] = key.split(',').map((v) => Number(v) * 500), keep = [];
  for (let i = 0; i < m.length; i += 9) {
    const row = m.slice(i, i + 9), f = row[8];
    let ok = true;
    if (!(f & 8)) for (const [wall, k] of [[f & 1, 4], [f & 6, 6]]) {
      if (wall) continue;
      total++;
      const x = bx + row[k] / 10, z = bz + row[k + 1] / 10;
      if (!wrong(x, z)) continue;
      // blíž k mastu je jedna ze dvou zavěšených kolejí; stožár zůstává na téže straně
      const at = [[row[0], row[1]], [row[2], row[3]]].map(([a, b]) => [bx + a / 10, bz + b / 10]).sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z));
      const [px, pz] = at[0], l = Math.hypot(x - px, z - pz), reach = f & 4 ? ARM - Math.hypot(at[1][0] - px, at[1][1] - pz) : 18;
      const place = (d) => {
        const qx = Math.round((px + (x - px) * d / l - bx) * 10), qz = Math.round((pz + (z - pz) * d / l - bz) * 10), X = bx + qx / 10, Z = bz + qz / 10;
        return free(X, Z) && !hits(walls, X, Z) && !inside(X, Z) ? [qx, qz] : null;
      };
      let hit = null, out = l > 0.5;
      for (let d = 0.1; d <= OUT && out && !hit; d += 0.1) {
        if (l - d > 1.9 && d <= IN) hit = place(l - d);
        if (hit || l + d > reach) continue;
        const X = px + (x - px) * (l + d) / l, Z = pz + (z - pz) * (l + d) / l;
        if (hits(walls, X, Z)) out = false; else hit = place(l + d);
        if (hit) far = Math.max(far, d);
      }
      if (!hit) {
        // vedle koleje místo není: příčný závěs přes celou ulici mezi stožáry za vozovkou nebo průčelími
        const c = [bx + row[0] / 10, bz + row[1] / 10], u = [(x - px) / (l || 1), (z - pz) / (l || 1)], ends = l > 0.5 && !onRamp(c[0], c[1]) ? [1, -1].map((sg) => span(c, u, sg, bx, bz)) : [];
        if (ends.length && ends.every(Boolean)) { row.splice(4, 5, ...ends[0].p, ...ends[1].p, (ends[0].wall ? 1 : 0) | (ends[1].wall ? 2 : 0)); spans++; break; }
      }
      if (hit) { row[k] = hit[0]; row[k + 1] = hit[1]; moved++; } else { ok = false; gone.push(`${x.toFixed(1)};${z.toFixed(1)}`); break; }
    }
    if (ok) keep.push(...row); else dropped++;
  }
  data[key] = keep;
}
if (!process.argv.includes('--dry')) fs.writeFileSync(file, JSON.stringify(data) + '\n');
console.log(`stožárů ${total}, posunuto ${moved} (nejvýš ${far.toFixed(1)} m), nahrazeno příčným závěsem ${spans}, vynecháno ${dropped}`, gone.join(' | '));
