// Nezapojená mezní zkouška, nikoli výšky ze zaměření.
// Rozdíl souřadnic v bufferu před kvantováním. z je kladná
// vzdálenost podél osy kamery, ne délka šikmého paprsku.
export function depthSteps(near, far, front, back) {
  if (!(near > 0 && far > near && front >= near && front <= far && back >= near && back <= far)
      || !Number.isFinite(far)) throw Error('Bod mimo rozsah perspektivy.');
  return (2 ** 24 - 1) * (far / (far - near)) * (near / front) * ((back - front) / back);
}

// B: odtěžit jen uvnitř desky, maximálně ke spodnímu líci #639.
// Nehýbat obvodem, ani vrcholem, jehož vějíř přesahuje půdorys.
// S a N jsou konvexní části půdorysu, ne jejich společný obal.
export function recess(join, axis, plan, deckAt, thickness) {
  const pos = join.getAttribute('position'), index = join.getIndex();
  if (!pos || !index || index.count % 3 || !(thickness > 0 && Number.isFinite(thickness))) {
    throw Error('Neplatná deska nebo záplata.');
  }
  const { south, halfWidth, wide, bank, north, side, skew } = plan;
  const eps = 0.00006; // obálka Float32 jako v #667
  const nodes = Array.from({ length: pos.count }, (_, i) => {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (![x, y, z].every(Number.isFinite)) throw Error('Neplatný vrchol.');
    const s = axis.station(x, z), u = axis.lateral(x, z), r = s - skew * u;
    const a = Math.min(s - south, halfWidth - Math.abs(u), -s);
    const b = Math.min(s - wide, r - bank, north - r, side - Math.abs(u));
    const end = a >= -eps ? 1 : b >= -eps ? 2 : 0;
    let drop = 0;
    if (Math.max(a, b) > eps) {
      const h = deckAt(x, z);
      if (!Number.isFinite(h)) throw Error('Chybí výška desky.');
      drop = Math.max(0, y - (h - thickness));
    }
    return { x, y, z, end, drop };
  });
  const faces = [], edges = new Set();
  for (let i = 0; i < index.count; i += 3) {
    const ids = [0, 1, 2].map(j => index.getX(i + j));
    const tri = ids.map(j => nodes[j]);
    for (const [j, a] of ids.entries()) {
      const b = ids[(j + 1) % 3];
      if (!edges.delete(b * pos.count + a)) edges.add(a * pos.count + b);
    }
    if (!tri.every(p => p.end === tri[0].end)) for (const p of tri) p.drop = 0;
    faces.push(tri);
  }

  for (const edge of edges) {
    nodes[Math.floor(edge / pos.count)].drop = nodes[edge % pos.count].drop = 0;
  }

  // Svah nejvýše 1:1, tedy normála y > 0,7 (#654). Po změně
  // zkontrolovat i sousedy, vždy již pro výstupní výšky Float32.
  const height = p => Math.fround(p.y - p.drop);
  function slope([a, b, c]) {
    const x = b.x - a.x, z = b.z - a.z, u = c.x - a.x, v = c.z - a.z;
    const h = height(b) - height(a), k = height(c) - height(a);
    const area = z * u - x * v;
    if (!(area > 0)) throw Error('Obrácený terén.');
    return Math.hypot(v * h - z * k, x * k - u * h) / area;
  }
  for (;;) {
    let repeat = false;
    for (const tri of faces) {
      if (!tri.some(p => p.drop) || slope(tri) <= 1) continue;
      for (const p of tri) p.drop = p.drop > 0.00001 ? p.drop / 2 : 0;
      repeat = true;
    }
    if (!repeat) break;
  }
  const result = join.clone();
  nodes.forEach((p, i) => result.attributes.position.setY(i, height(p)));
  result.computeVertexNormals();
  return result;
}

// Obě původní perspektivy #654, posun oka (nikoli celé scény)
// a průlet přes skutečný práh dávky v obou směrech.
export function views({ center, radius }, threshold) {
  const result = [];
  for (const [name, eye, target] of [
    ['jih', [432, 10, -580], [431, 6, -595]],
    ['dálka', [-640, 290, -800], [405, 9, -755]],
  ]) {
    for (const t of [-1, -0.08, -0.01, 0, 0.01, 0.08, 1]) {
      const [x, y, z] = eye;
      result.push({ name, t, eye: [x + t, y + t / 4, z - t / 2], target });
    }
    const at = name === 'jih'
      ? t => [432, 10 + 0.32 * t, -580 + t]
      : t => [405 - t, 9 + 281 * t / 1045, -755 - 45 * t / 1045];
    const distance = t => {
      const [x, y, z] = at(t);
      return Math.hypot(x - center.x, z - center.z, Math.max(0, y - center.y)) - radius;
    };
    let a = 0, b = 1045;
    if (!(distance(a) < threshold && distance(b) > threshold)) throw Error('Mimo přechod detailu.');
    for (let i = 0; i < 32; i++) {
      const t = (a + b) / 2;
      if (distance(t) < threshold) a = t;
      else b = t;
    }
    const path = [120, 400, 560, 720, 1045, a - 0.1, a + 0.1].sort((x, y) => x - y);
    if (name === 'dálka') path.reverse();
    for (const t of path.concat(path.slice(0, -1).reverse())) {
      result.push({ name: name + '-let', t, eye: at(t), target: [405, 9, -755], far: distance(t) > threshold });
    }
  }
  return result;
}
