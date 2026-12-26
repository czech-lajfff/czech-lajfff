import { profileHeight } from '../../src/data/tunnelProfile.mjs';

// Jediná prověřená trouba. Změnu koncových OSM uzlů musí někdo znovu posoudit.
const LETNA = 28273612;
export function tunnelWay(el) {
  const t = el.tags;
  return (
    el.id === LETNA &&
    t?.tunnel === 'yes' &&
    t.layer === '-1' &&
    t.highway === 'secondary' &&
    !t.indoor &&
    [t.access, t.vehicle, t.motor_vehicle, t.motorcar].every(
      (v) => !v || ['yes', 'permissive', 'designated'].includes(v)
    )
  );
}

// U portálu lze sloučit patra pouze přes totožnost OSM uzlu, nikoli shodu x,z.
// Mimo ústí zůstává způsob sestavení původního povrchového grafu beze změny.
export function portalNodes(els) {
  const w = els.find(tunnelWay);
  if (
    !w ||
    !Array.isArray(w.nodes) ||
    w.nodes.length !== w.geometry?.length ||
    w.nodes[0] !== 21679645 ||
    w.nodes.at(-1) !== 4073149377
  )
    throw Error('Neověřená osa Letenského tunelu');
  const portals = new Set([w.nodes[0], w.nodes.at(-1)]);
  for (const id of portals) {
    if (!els.some((e) => e.id !== w.id && e.tags?.highway === 'secondary' && !e.tags.tunnel && e.nodes?.includes(id)))
      throw Error('Chybí povrchové napojení portálu ' + id);
  }
  return portals;
}

export function profileStations(pts) {
  let s = 0;
  pts.forEach((p, i) => {
    if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    p.station = s;
  });
  return s;
}

/** OSM incline tag as signed rise/run; words without a numeric grade are not a measured value. */
export function inclineGrade(value) {
  if (typeof value !== 'string') return undefined;
  const match = value.trim().match(/^([+-]?\d+(?:[.,]\d+)?)\s*%$/);
  if (!match) return undefined;
  const grade = Number(match[1].replace(',', '.')) / 100;
  if (!Number.isFinite(grade) || Math.abs(grade) > 0.2) return undefined;
  return grade;
}

// Pro review ponechat i svah napříč v obou ústích. H je vzorek DMR v soustavě
// terrain.bin, nikoli výška povrchu přepočtená z OSM layer nebo zaměřená vozovka.
export function modelProfile(pts, terrain, width, ways, lowPoint, levels = [], model = {}) {
  function height(x, z) {
    const { x0, z0, cell, nx, nz, heights } = terrain;
    const u = (x - x0) / cell,
      v = (z - z0) / cell;
    const i = Math.floor(u),
      j = Math.floor(v);
    if (i < 0 || j < 0 || i + 1 >= nx || j + 1 >= nz) throw Error('Profil mimo rozsah výškového pole');
    const a = u - i,
      b = v - j,
      k = j * nx + i;
    return (
      (1 - b) * ((1 - a) * heights[k] + a * heights[k + 1]) + b * ((1 - a) * heights[k + nx] + a * heights[k + nx + 1])
    );
  }
  const geometryLength = profileStations(pts),
    last = pts.at(-1);
  if (!geometryLength) throw Error('Nulová délka osy tunelu');
  const length = model.length ?? geometryLength;
  if (!(length > 0) || !Number.isFinite(length)) throw Error('Neplatná modelová délka tunelu');
  if (model.length !== undefined) {
    const scale = length / geometryLength;
    for (const p of pts) p.station *= scale;
  }
  const top = height(pts[0].x, pts[0].z),
    bottom = height(last.x, last.z);
  // Z DMR podél skutečných příjezdů se společným koncovým uzlem. U dvou
  // jednosměrných větví je společnou tečnou průměr obou jízdních směrů.
  function tangent(p, sign) {
    const slopes = [];
    for (const w of ways)
      for (const [a, b] of [
        [w.pts[0], w.pts[1]],
        [w.pts.at(-1), w.pts.at(-2)],
      ]) {
        if (a.k !== p.k || w.pts === pts || !w.acc.car) continue;
        const dx = b.x - a.x,
          dz = b.z - a.z,
          ds = Math.hypot(dx, dz);
        if (ds > 0) slopes.push(sign * (height(p.x + dx / ds, p.z + dz / ds) - height(p.x, p.z)));
      }
    if (!slopes.length) throw Error('Chybí průjezdný nájezd');
    return slopes.reduce((sum, v) => sum + v, 0) / slopes.length;
  }
  const grade = model.incline;
  const span = {
    s0: 0,
    s1: length,
    y0: top,
    y1: bottom,
    // Letenský sklon vychází z OSM incline; DMR kotví oba portály. Jiné stavby
    // dál používají tečny DMR z příjezdových cest.
    g0: grade ?? tangent(pts[0], -1),
    g1: grade ?? tangent(last, 1),
  };
  let spans = [span];
  if (lowPoint) {
    // Mělké jižní předpolí Mrázovky: sečna ústí by místy vedla NAD terénem.
    // Modelový lom na existujícím OSM uzlu, bez posunu osy nebo nového odbočení.
    const target = lowPoint.fromEnd ? length - lowPoint.distance : lowPoint.distance;
    const k = pts.reduce((a,b) => Math.abs(a.station-target) < Math.abs(b.station-target) ? a : b);
    if (!k.station || k.station === length) throw Error('Neplatný vnitřní lom profilu');
    const y = profileHeight(span,k.station) - lowPoint.depth;
    k.profileNode = true;
    k.grade = 0;
    spans = [{...span,s1:k.station,y1:y,g1:0},{...span,s0:k.station,y0:y,g0:0}];
  }
  if (levels.length) {
    const anchors = [{ s: 0, y: top }];
    for (const { key, y } of levels) {
      const p = pts.find(p => p.k === key);
      if (!p || p.station <= anchors.at(-1).s || p.station >= length)
        throw Error('Neplatné staničení profilu Blanky ' + key);
      p.profileNode = true;
      anchors.push({ s: p.station, y, point: p });
    }
    anchors.push({ s: length, y: bottom });
    const grades = anchors.map((a, i) => {
      if (!i) return span.g0;
      if (i === anchors.length - 1) return span.g1;
      const b = anchors[i - 1], c = anchors[i + 1];
      const g = ((a.y - b.y) / (a.s - b.s) + (c.y - a.y) / (c.s - a.s)) / 2;
      a.point.grade = g;
      return g;
    });
    spans = anchors.slice(1).map((b, i) => ({
      s0: anchors[i].s, s1: b.s, y0: anchors[i].y, y1: b.y, g0: grades[i], g1: grades[i+1],
    }));
  }
  const floor = s => profileHeight(spans.find(span => s <= span.s1) ?? spans.at(-1), s);
  for (const p of pts) p.floor = floor(p.station);
  pts[0].grade = span.g0;
  last.grade = span.g1;
  if (Array.isArray(width) && width.length !== pts.length - 1) throw Error('Nesouhlasí počet šířek a úseků tunelu');
  const rows = ['s_m,x_m,z_m,y_model_m,DMR_vlevo_m,DMR_osa_m,DMR_vpravo_m'];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      ds = b.station - a.station;
    if (!ds) continue;
    const dx = (b.x - a.x) / ds,
      dz = (b.z - a.z) / ds;
    const w = Array.isArray(width) ? width[i - 1] : width;
    if (!Number.isFinite(w) || w <= 0) throw Error('Neplatná šířka úseku tunelu');
    const count = Math.ceil(ds / 5);
    for (let k = i === 1 ? 0 : 1; k <= count; k++) {
      const h = (ds * k) / count,
        x = a.x + h * dx,
        z = a.z + h * dz;
      rows.push(
        [
          a.station + h,
          x,
          z,
          floor(a.station + h),
          height(x + (dz * w) / 2, z - (dx * w) / 2),
          height(x, z),
          height(x - (dz * w) / 2, z + (dx * w) / 2),
        ]
          .map((v) => v.toFixed(2))
          .join(',')
      );
    }
  }
  return rows;
}
