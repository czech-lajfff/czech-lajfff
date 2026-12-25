// Pouze měření #719, žádný registr dveří. Souřadnice uzlů: © přispěvatelé
// OpenStreetMap, ODbL 1.0; verze a vazba na návštěvnický okruh v docs/STRAHOV-MUZEUM.md.
import { toLocal } from '../lib/proj.mjs';

export const museum = 3920219971;
export const cafe = 3393811969;
const east = toLocal(50.0864056, 14.3898386); // 3920259301, starší popis
const west = toLocal(50.0863362, 14.3887147); // 3920219972, společný okruh

export const distance = ([x, z], [a, b]) => Math.hypot(x - a, z - b);

function points(p) {
  return Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]);
}

// Kolmice uvnitř úsečky, nikoliv prodloužená přímka za rohem.
export function foot([x, z], [a, b], [u, v]) {
  const dx = u - a, dz = v - b;
  const t = ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz);
  if (!(t > 0 && t < 1)) throw new Error('Pata neleží na průčelí');
  return [a + dx * t, b + dz * t];
}

function towards([x, z], end, metres) {
  const t = metres / distance([x, z], end);
  return [x + t * (end[0] - x), z + t * (end[1] - z)];
}

export function survey(tile) {
  const poi = tile.pois.find(p => p.id === museum);
  if (poi?.k !== 'museum' || poi.name !== 'Strahovská obrazárna') throw new Error('Změna POI obrazárny');
  const origin = [poi.x, poi.z];
  const [a, b, c, d] = points(tile.buildings.find(r => r.id === 602060587).p);
  const south = foot(origin, c, d);
  // Hypotéza pro Places.snap: jižní stěna, normála zpět k POI. Ověřit proti živé hře!
  const marker = towards(south, origin, .9);
  const north = foot(marker, a, b);
  const road = id => points(tile.roads.find(r => r.id === id).p);
  const [end, bend, fork] = road(388837575);
  if (distance(end, west) > .08 || distance(foot(east, a, b), east) > .08)
    throw new Error('Vstupy už neodpovídají snímku OSM');
  // Jeden metr před prahem po ose pěšiny. Není to další zaměřený vchod.
  const approach = towards(end, bend, 1);
  const stairs = [road(34686223)[1], ...road(34686206), ...road(30029099).reverse().slice(1)];
  const passage = [...road(1234071613), ...road(388837577), road(388837574)[0]];
  return {
    origin, south, marker, north, east, west, approach,
    street: [...stairs, ...passage.slice(1, 3)],
    // Z průjezdu přes nádvoří jen k severní stěně, nikoli do interiéru.
    court: [...passage.slice(2), [-2243, 108], towards(north, marker, -1)],
    common: [passage[2], fork, bend, approach],
  };
}

// Přesná mřížka #719 včetně 128 opakování středu. Konkurenci a kolizi
// počítáme zvlášť, aby se dalo odlišit zastínění jinou nabídkou E.
export function probe(marker, collision, others = []) {
  let inside = 0, hit = 0, closer = 0, free = 0, usable = 0;
  for (let k = 0; k <= 22; k++) for (let i = 0; i < 128; i++) {
    const r = Math.min(2.19, k / 10), a = i * Math.PI / 64;
    const x = marker[0] + r * Math.cos(a), z = marker[1] + r * Math.sin(a);
    const blocked = others.some(d => Math.hypot(d.x - x, d.z - z) < r);
    const { y } = collision.groundAt(x, z);
    if (collision.inside(x, z, y + .5)) inside++;
    if (collision.resolve(x, z, .35, y).hit) hit++;
    if (blocked) closer++;
    if (collision.freeSpot(x, z, .35, 0)) {
      free++;
      if (!blocked) usable++;
    }
  }
  return { inside, hit, closer, free, usable };
}

// Nejbližší volný vzorek na centimetrové síti do 6 m, ne důkaz průchodnosti.
export function nearest([x, z], collision) {
  let best = null, limit = 600 ** 2 + 1;
  for (let i = -600; i <= 600; i++) for (let j = -600; j <= 600; j++) {
    const d2 = i * i + j * j;
    if (d2 >= limit || !collision.freeSpot(x + i / 100, z + j / 100, .35, 0)) continue;
    best = { x: x + i / 100, z: z + j / 100, distance: Math.sqrt(d2) / 100 };
    limit = d2;
  }
  return best;
}
