import { EDGE } from '../../src/data/roadCodec.mjs';

// Jediný index pro vyhledání místa podle OSM a pro pokračování přes uzly grafu.
export function roadIndex({ edges, nodes, ways, shape, tunnels }) {
  const byWay = new Map(), adjacent = new Map();
  function add(map, key, value) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  }
  for (let e = 0; e < edges.a.length; e++) {
    if (!(edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B))) continue;
    add(byWay, ways.id[edges.way[e]], e);
    add(adjacent, edges.a[e], e);
    add(adjacent, edges.b[e], e);
  }
  function segments(e, forward) {
    const node = i => ({ x: nodes.x[i], z: nodes.z[i] });
    const points = [node(edges.a[e])];
    for (let k = edges.shapeStart[e]; k < edges.shapeStart[e + 1]; k++) {
      points.push({ x: shape[k * 2], z: shape[k * 2 + 1] });
    }
    points.push(node(edges.b[e]));
    if (!forward) points.reverse();
    const parts = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (!len) continue;
      parts.push({ e, forward, a, b, len, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len,
        wayId: ways.id[edges.way[e]], tube: tunnels?.get(e)?.tube, half: ways.w[edges.way[e]] / 2, bridge: !!(edges.flags[e] & EDGE.BRIDGE) });
    }
    return parts;
  }
  return { byWay, adjacent, segments, edges };
}

export function project(parts, point) {
  let best;
  for (const p of parts) {
    const dx = point.x - p.a.x, dz = point.z - p.a.z;
    const t = Math.max(0, Math.min(p.len, dx * p.ux + dz * p.uz));
    const dist = Math.hypot(dx - t * p.ux, dz - t * p.uz);
    if (!best || dist < best.dist) best = { p, t, dist };
  }
  return best;
}

export function plansFor(g, spot, back, beyond) {
  const { edges, byWay, segments, adjacent } = g;
  const hit = project((byWay.get(spot.wayId) ?? []).flatMap(e => segments(e, true)), spot);
  if (!hit || hit.dist > hit.p.half) throw Error('Bod sondy mimo silnici ' + spot.wayId);
  const flags = edges.flags[hit.p.e];
  const plans = [];
  for (const forward of [true, false]) {
    if (!(flags & (forward ? EDGE.CAR_F : EDGE.CAR_B))) continue;
    const dir = forward ? 'fwd' : 'bwd';
    const parts = segments(hit.p.e, forward);
    const anchor = project(parts, spot);
    // U jednosměrky zachovej stranu původní sondy. Na obousměrné silnici vždy vpravo.
    const { p } = anchor;
    const offset = (flags & EDGE.CAR_F) && (flags & EDGE.CAR_B) ? spot.laneOff
      : (spot.z - p.a.z) * p.ux - (spot.x - p.a.x) * p.uz;
    let s = -anchor.t;
    for (const part of parts) {
      if (part === p) break;
      s -= part.len;
    }
    for (const part of parts) { part.s = s; s += part.len; }
    // Pro nájezd hledáme příchozí hranu, pro výjezd odchozí. Žádné přeskakování
    // mezi mostem a nábřežím podle pouhé blízkosti v půdorysu.
    const used = new Set([p.e]);
    for (const before of [true, false]) {
      for (;;) {
        const end = before ? parts[0] : parts.at(-1);
        if (before ? end.s <= -back : end.s + end.len >= beyond + 12) break;
        const node = end.forward === before ? edges.a[end.e] : edges.b[end.e];
        let best;
        // V ústích tunelů graf propojuje shodné souřadnice nulovou hranou.
        const nodes = new Set([node]);
        for (const n of nodes) for (const e of adjacent.get(n)) {
          if (used.has(e)) continue;
          const fwd = (edges.b[e] === n) === before;
          if (!(edges.flags[e] & (fwd ? EDGE.CAR_F : EDGE.CAR_B))) continue;
          const next = segments(e, fwd);
          const near = before ? next.at(-1) : next[0];
          if (!near) {
            nodes.add(fwd === before ? edges.a[e] : edges.b[e]);
            continue;
          }
          const dot = near.ux * end.ux + near.uz * end.uz;
          if (dot < -0.3) continue;
          const score = dot + (edges.way[e] === edges.way[end.e] ? 0.2 : 0);
          if (!best || score > best.score) best = { next, score, e };
        }
        if (!best) break;
        used.add(best.e);
        if (before) {
          let start = end.s;
          for (const part of best.next.reverse()) {
            start -= part.len;
            part.s = start;
            parts.unshift(part);
          }
        } else {
          let start = end.s + end.len;
          for (const part of best.next) {
            part.s = start;
            start += part.len;
            parts.push(part);
          }
        }
      }
    }
    const last = parts.at(-1);
    const start = Math.max(-back, parts[0].s);
    const finish = Math.min(beyond, last.s + last.len);
    // Před sondou potřebujeme aspoň půl délky kombi a za ní měřitelný dojezd.
    plans.push({ dir, parts, offset, start, finish, tooShort: -start < 3 || finish < 0.5 });
  }
  return plans;
}

export function at({ parts, offset }, s) {
  const p = parts.find(p => p.s + p.len >= s) ?? parts.at(-1);
  const t = Math.max(0, Math.min(p.len, s - p.s));
  const lane = Math.sign(offset) * Math.min(Math.abs(offset), Math.max(0, p.half - 1));
  return { x: p.a.x + p.ux * t - p.uz * lane, z: p.a.z + p.uz * t + p.ux * lane,
    heading: Math.atan2(p.ux, p.uz), bridge: p.bridge, wayId: p.wayId, tube: p.tube, e: p.e };
}

// Druhý zdroj geometrie: skutečné pásy vozovek dlaždic, včetně jejich vlastní šířky.
export function roadMargin(roads, wayId, point) {
  let margin = -Infinity;
  for (const { id, p, w } of roads) {
    if (id !== wayId) continue;
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1];
      const x = point.x - p[i - 2], z = point.z - p[i - 1];
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (dx * dx + dz * dz || 1)));
      margin = Math.max(margin, w / 2 - Math.hypot(x - t * dx, z - t * dz));
    }
  }
  return margin;
}
