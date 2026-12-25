// Po směru jízdy mezi skutečnými portály, nikoli větvemi do Radlické ani servisem.
// První ID je stabilní klíč neprůběžně dělené trouby ve hře/uložené pozici.
export const ringBores = [
  [4700781, 380927090],
  [8111350, 380927089, 366668408],
  [792303863, 4700724, 380927086, 863265334],
  [863265332, 362654528, 1133174255, 1133174254],
];
const ends = [
  [3126736214, 29901184],
  [31847212, 25870420],
  [2197207, 21258500],
  [21896529, 29900759],
];
export function ringPortals(els) {
  const ways = new Map(els.filter((e) => e.type === 'way').map((e) => [e.id, e]));
  const portals = new Set();
  for (const [i, chain] of ringBores.entries()) {
    let last;
    for (const id of chain) {
      const w = ways.get(id),
        t = w?.tags;
      if (
        t?.highway !== 'trunk' ||
        t.tunnel !== 'yes' ||
        t.oneway !== 'yes' ||
        [t.access, t.vehicle, t.motor_vehicle, t.motorcar].some((v) => v && v !== 'yes') ||
        !w.nodes?.length ||
        w.nodes.length !== w.geometry?.length ||
        (last !== undefined && last !== w.nodes[0])
      )
        throw Error('Neověřená návaznost nebo přístup OSM ' + id);
      if (last === undefined) {
        if (w.nodes[0] !== ends[i][0]) throw Error('Změněný vjezd ' + id);
        portals.add(w.nodes[0]);
      }
      last = w.nodes.at(-1);
    }
    if (last !== ends[i][1]) throw Error('Změněný výjezd ' + chain[0]);
    portals.add(last);
  }
  for (const n of portals)
    if (!els.some((w) => w.tags?.highway === 'trunk' && !w.tags.tunnel && w.nodes?.includes(n)))
      throw Error('Chybí povrchové napojení ' + n);
  return portals;
}

// Dvě průběžné osy Městského okruhu, v pořadí podle směru provozu.
// Jednotlivé názvy a rychlosti zůstávají na cestách OSM; ID první cesty je klíč patra.
export const blankaBores = [
  {
    ways: [179857263, 370270392, 307775346, 370270396, 307775343, 307775342, 965584920, 370270393, 370270394, 370270395],
    ends: [761240763, 1840002047],
    // Modelové výšky v soustavě terrain.bin: Brusnice, Prašný most, Letná a dno pod Vltavou.
    levels: [[3124373526, 79], [1964963040, 52], [8041916401, 38], [3750459358, 10], [3750459531, -12], [1840002042, -29], [478150971, -22]],
  },
  {
    ways: [448973499, 764454210, 179858561, 383637029, 307775344, 307775345, 383637038, 307775347, 383637041],
    ends: [1840002084, 1663467908],
    levels: [[1840002074, -15], [1840002098, -29], [1840002089, -29], [3750459532, -12], [1840002083, 10], [717566857, 35], [1902887370, 53], [1904128649, 79]],
  },
];

const publicCar = (t) => t && !t.indoor &&
  [t.access, t.vehicle, t.motor_vehicle, t.motorcar].every((v) => !v || v === 'yes' || v === 'designated' || v === 'permissive');

function within(p, b) {
  return p && p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;
}
function samePoint(a, b) {
  return a?.lat === b?.lat && a?.lon === b?.lon;
}

/** Ověří průběžné trouby a skutečné nájezdy. Na hranici raději vynechá celou dvojici:
 * nikde nevznikne náhradní portál ani jednosměrná cesta bez možnosti návratu. */
export function selectThroughBores(elements, specs, bbox) {
  const ways = new Map(elements.filter((e) => e.type === 'way').map((e) => [e.id, e]));
  const chainWays = new Set(), portals = new Map();
  let clipped = false;
  for (const spec of specs) {
    let last, endPoint;
    for (const id of spec.ways) {
      const w = ways.get(id), t = w?.tags;
      if (!publicCar(t) || t.highway !== 'trunk' || t.tunnel !== 'yes' || t.oneway !== 'yes' ||
          t.maxspeed !== '70' || t.bridge && t.bridge !== 'no' || !w.nodes || w.nodes.length < 2 ||
          w.nodes.length !== w.geometry?.length || w.geometry.some((p) => !Number.isFinite(p?.lat) || !Number.isFinite(p?.lon)))
        throw Error('Neověřená osa Blanky (OSM way ' + id + ')');
      const [node] = w.nodes, [point] = w.geometry;
      if (last === undefined) {
        if (node !== spec.ends[0]) throw Error('Změněný vjezd Blanky (OSM way ' + id + ')');
        portals.set(node, { point, entry: true });
      } else if (node !== last || !samePoint(point, endPoint)) {
        throw Error('Přerušená osa Blanky (OSM way ' + id + ')');
      }
      last = w.nodes.at(-1);
      endPoint = w.geometry.at(-1);
      clipped ||= w.geometry.some((p) => !within(p, bbox));
      chainWays.add(w);
    }
    if (last !== spec.ends[1]) throw Error('Změněný výjezd Blanky (OSM way ' + spec.ways.at(-1) + ')');
    portals.set(last, { point: endPoint, entry: false });
  }
  if (clipped) return { bores: [], elements: [], portals: new Set() };
  const reached = new Set();
  for (const w of ways.values()) {
    const t = w.tags;
    if (!publicCar(t) || !['trunk', 'trunk_link'].includes(t.highway) || t.tunnel && t.tunnel !== 'no' ||
        (parseInt(t.layer, 10) || 0) < 0 || !w.geometry || !w.nodes || w.nodes.length !== w.geometry.length) continue;
    const one = ['yes', '1', 'true'].includes(t.oneway), rev = ['-1', 'reverse'].includes(t.oneway);
    for (const [i, id] of w.nodes.entries()) {
      const port = portals.get(id);
      if (!port) continue;
      if (!samePoint(w.geometry[i], port.point)) throw Error('Rozporné souřadnice ústí Blanky ' + id);
      chainWays.add(w);
      // Alespoň jeden průjezdný nájezd/výjezd musí vést do výřezu, nikoli za hranici.
      const prev = within(w.geometry[i - 1], bbox) && !samePoint(w.geometry[i - 1], port.point);
      const next = within(w.geometry[i + 1], bbox) && !samePoint(w.geometry[i + 1], port.point);
      if (port.entry ? (prev && !rev) || (next && !one) : (next && !rev) || (prev && !one)) reached.add(id);
    }
  }
  for (const id of portals.keys())
    if (!reached.has(id)) throw Error('Chybí průjezdné povrchové napojení Blanky ' + id);
  const selected = elements.filter((e) => chainWays.has(e) || e.type === 'node' && portals.has(e.id));
  return { bores: specs, elements: selected, portals: new Set(portals.keys()) };
}
