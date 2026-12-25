// #550 · pouze zkouška V019. s po ose vozovky od středu, n k ústí Čertovky.
export function frame({ id, x, z, ux, uz, length }) {
  if (id !== 28702005 || ![x, z, ux, uz, length].every(Number.isFinite) || !(length > 0) || Math.abs(Math.hypot(ux, uz) - 1) > 1e-8)
    throw Error('Očekávám osu severního vjezdu');
  const cx = x + ux * length / 2, cz = z + uz * length / 2;
  const local = (x, z) => ({ s: (x - cx) * ux + (z - cz) * uz, n: (z - cz) * ux - (x - cx) * uz });
  const world = (s, n) => ({ x: cx + s * ux - n * uz, z: cz + s * uz + n * ux });
  return { local, world, heading: Math.atan2(-uz, ux) };
}

// Jen současný segmentBox: dvojice spodních trojúhelníků, celá pod limitem.
// Při jiné geometrii měření zastavit, neprohlásit neznámou světlost za průjezd.
export function obstruction(axis, triangles, level, clearance) {
  const vertices = triangles.flat();
  if (triangles.length !== 2 || triangles.some(t => t.length !== 3) ||
      !vertices.every(p => p.length === 3 && p.every(Number.isFinite)))
    throw Error('Chybí dvojice trojúhelníků desky');
  const gaps = vertices.map(p => p[1] - level);
  const min = Math.min(...gaps), max = Math.max(...gaps);
  if (!(min > 0 && max < clearance)) throw Error('Nelze potvrdit souvisle nízký podhled');
  const points = vertices.map(([x, , z]) => axis.local(x, z));
  const extent = key => Math.max(...points.map(p => Math.abs(p[key])));
  const s = extent('s'), n = extent('n');
  // Drobné posunutí spodního líce sklonem a zaokrouhlení Float32.
  const corners = points.map(p => Math.sign(p.s) + ':' + Math.sign(p.n));
  if (s < 6 || n < 3 || new Set(corners).size !== 4 ||
      points.some(p => Math.abs(p.s) < s - 0.03 || Math.abs(p.n) < n - 0.001) ||
      [0, 3].some(i => new Set(corners.slice(i, i + 3)).size !== 3))
    throw Error('Jiný půdorys než V019');
  const shared = points.slice(0, 3).filter((_, i) =>
    triangles[1].some(q => q.every((v, j) => v === triangles[0][i][j])));
  if (shared.length !== 2 || shared[0].s * shared[1].s >= 0 || shared[0].n * shared[1].n >= 0)
    throw Error('Trojúhelníky nesdílejí úhlopříčku');
  return { s, n, min, max };
}

// Konzervativní obálka celého trupu v osách desky, ne zkouška tří bodů.
// Pološířka = herní poloměr (zahrnuje i náklon); příď a motor podle modelu.
export function guard(axis, deck, { fore, aft, radius }) {
  if (![fore, aft, radius].every(v => Number.isFinite(v) && v > 0)) throw Error('Neplatný trup');
  function bounds({ x, z, heading }) {
    const { s, n } = axis.local(x, z);
    const a = Math.sin(heading - axis.heading), b = Math.cos(heading - axis.heading);
    const offset = (fore - aft) / 2, length = (fore + aft) / 2;
    const ds = Math.abs(a) * length + Math.abs(b) * radius;
    const dn = Math.abs(b) * length + Math.abs(a) * radius;
    const u = s + a * offset, v = n + b * offset;
    return { n, margins: [u - ds - deck.s, -u - ds - deck.s, v - dn - deck.n, -v - dn - deck.n] };
  }
  const overlaps = p => Math.max(...bounds(p).margins) <= 0;
  function blocks(from, to) {
    const a = bounds(from), b = bounds(to);
    if (Math.max(...a.margins) <= 0) {
      // Jen únik z již překryté polohy. Neprotlačit se středem na druhou stranu.
      const sign = Math.abs(a.n) < 1e-10 ? Math.sign(b.n) : Math.sign(a.n);
      const side = sign > 0 ? 2 : 3;
      return !((b.n - a.n) * sign > 0 && b.margins[side] > a.margins[side]);
    }
    // Celý krok musí zůstat za stejnou oddělující přímkou. Pro lineární
    // posun a otočení přidat mez chyby tětivy každého rohu (max |f''| / 8).
    const arc = Math.hypot(Math.max(fore, aft), radius) * (to.heading - from.heading) ** 2 / 8;
    return !a.margins.some((d, i) => Math.min(d, b.margins[i]) > arc);
  }
  return { overlaps, blocks };
}

// Zkušební kopie pro jeden krok. První navigační dotaz v drive má souřadnice
// středu po resolve a již nový kurz, ale ještě původní polohu. Odmítnutí
// vracíme před přenosem pohybu na model i hráče. Původní kolize neobcházíme.
export function protect(manager, boat, gate) {
  if (boat.kind !== 'boat') throw Error('Jen motorový člun');

  const ctx = Object.create(manager.ctx), copy = Object.create(manager);
  copy.ctx = ctx;
  const collision = manager.ctx.collision;
  ctx.collision = Object.create(collision);
  let from, stop, first, held = 0;
  ctx.collision.hitsBridgeNavigation = (x, z, radius, level, clearance) => {
    if (first) {
      first = false;
      if (clearance !== 3.4) throw Error('Změna navigační výšky člunu');
      stop ||= gate.blocks(from, { x, z, heading: boat.heading });
    }
    return collision.hitsBridgeNavigation(x, z, radius, level, clearance) || stop;
  };
  return dt => {
    from = { x: boat.pos.x, z: boat.pos.z, heading: boat.heading };
    first = true;
    // Po odmítnutí nepřijímat stále menší kroky při drženém plynu.
    const throttle = Math.sign(ctx.input.axis('KeyS', 'KeyW'));
    stop = !!held && held === throttle;
    copy.drive(boat, dt);
    if (stop) {
      if (boat.pos.x !== from.x || boat.pos.z !== from.z || boat.heading !== from.heading)
        throw Error('Odmítnutý krok posunul člun');
      boat.speed = ctx.player.speed = 0;
    }
    held = stop ? throttle : 0;
    return stop;
  };
}

// Horní odhad průchodnosti: metr po metru v původní 4m masce, i šikmo,
// bez pilířů a s bodovým člunem. Vyřazujeme jen čtverce celé pod deskou.
// Najdeme-li hranici okna, oblast nelze označit za uzavřenou.
export function component(water, axis, deck) {
  const x0 = water.bbox.minX + Math.round(-1100 - water.bbox.minX);
  const z0 = water.bbox.minZ + Math.round(-50 - water.bbox.minZ);
  const width = 300, height = 800;
  const seen = new Uint8Array(width * height);
  const queue = [];
  function visit(i, j) {
    const k = j * width + i;
    if (seen[k]) return;
    seen[k] = 1;
    const x = x0 + i + .5, z = z0 + j + .5;
    if (water.pool(x, z) !== 3) return;
    const { s, n } = axis.local(x, z);
    if (deck && Math.abs(s) + Math.SQRT1_2 < deck.s - .03 && Math.abs(n) + Math.SQRT1_2 < deck.n - .001) return;
    queue.push([i, j]);
  }
  visit(Math.floor(-980 - x0), Math.floor(200 - z0));
  if (!queue.length || water.cell !== 4) throw Error('Jiná vodní maska');
  let south = -Infinity;
  for (const [i, j] of queue) {
    if (!i || !j || i === width - 1 || j === height - 1)
      return { closed: false, boundary: [x0 + i, z0 + j] };
    south = Math.max(south, z0 + j + 1);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) visit(i + dx, j + dz);
  }
  return { closed: true, south, cells: queue.length };
}
