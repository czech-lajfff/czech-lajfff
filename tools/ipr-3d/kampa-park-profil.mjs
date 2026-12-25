// Pouze pokus v kopii hry. Staničení od západního uzlu OSM 28702063, výšky v metrech hry.
export const WEST = 5.8, EAST = 2.6; // nepřekročit půdorys #704
const GRADE = 0.10, DEPTH = 0.60, CREST = 4.20;
const STEP = 0.12;

// Horní mez svislé tloušťky pro celý interval kolem středu. Západní
// přímka roste, východní klesá, proto stačí jejich protilehlé krajní body.
// Bez stropu je min(obě přímky) dosažitelný právě při slučitelných koncích.
export function depthLimits({ length, first, last, slope, left, right, required, ceiling = Infinity }) {
  if (![length, first, last, slope, left, right, required].every(Number.isFinite) ||
      !(length > 0 && slope > 0 && left >= 0 && right >= 0 && Math.max(left, right) <= length / 2) ||
      Math.abs(first - last) > slope * (length + WEST + EAST) || !(ceiling >= Math.max(first, last))) return null;
  const west = first + slope * (WEST + length / 2 - left) - required;
  const east = last + slope * (EAST + length / 2 - right) - required;
  return { west, east, max: Math.min(west, east, ceiling - required) };
}

// Řez kolmo k ose včetně boční tolerance deckAt. V mokrém řezu je
// heightAt jen terén, nikoli dostupná opora. Čelo jako v pokusu #704.
export function bankSection(span, terrain, s) {
  const { ax, az, bx, bz, hw } = span;
  const length = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / length, uz = (bz - az) / length;
  const heights = [];
  let wet = 0;
  for (let i = -16; i <= 16; i++) {
    const n = (hw + 0.30) * i / 16;
    const x = ax + s * ux - n * uz, z = az + s * uz + n * ux;
    if (terrain.isWater(x, z)) wet++;
    heights.push(terrain.heightAt(x, z));
  }
  const low = Math.min(...heights), high = Math.max(...heights);
  const y = high + 0.03;
  return { low, high, axis: heights[16], wet, lip: !wet && y - low <= STEP ? y : null };
}

export function parkProfile(id, span, terrain, slopeLimit) {
  const { ax, az, bx, bz, hw } = span;
  if (id !== 28702063 || span.rail || hw !== 1.55 || !(GRADE <= slopeLimit) ||
      ax !== Math.fround(-988.3) || az !== Math.fround(255.4) ||
      bx !== Math.fround(-969.8) || bz !== Math.fround(256.4)) return null;

  const length = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / length, uz = (bz - az) / length;
  const at = (s, n = 0) => [ax + ux * s - uz * n, az + uz * s + ux * n];
  const first = bankSection(span, terrain, -WEST).lip;
  const last = bankSection(span, terrain, length + EAST).lip;
  if (first === null || last === null) return null;
  const mid = at(length / 2);
  if (!terrain.isWater(...mid)) return null;
  const level = terrain.waterLevelAt(...mid);
  // Čertovka nad jezem u Velkopřevorského mlýna má hladinu 1,15 m (sitkov); původní
  // mez podhledu 3,4 m nad datem y = 0 odpovídá 2,25 m nad hladinou.
  // Nad celým vodním pásem z #698 zkusit i vyšší mez pro navigační stěny.
  const limit = depthLimits({ length, first, last, slope: GRADE, ceiling: CREST,
    left: 5.3, right: 3.9, required: level + 2.25 });
  const a = (CREST - first) / GRADE - WEST, b = length + EAST - (CREST - last) / GRADE;
  if (!limit || limit.max < DEPTH || !(0 < a && a < b && b < length)) return null;

  const knots = [[-WEST, first], [a, CREST], [b, CREST], [length + EAST, last]];
  const parts = [], guards = [];
  for (let i = 1; i < knots.length; i++) {
    const [s, ha] = knots[i - 1], [t, hb] = knots[i];
    function segment(end, n, half, lift) {
      const [ax, az] = at(s, n), [bx, bz] = at(end, n);
      return { ax, az, bx, bz, hw: half, ha: ha + lift, hb: ha + (hb - ha) * (end - s) / (t - s) + lift };
    }
    const slab = segment(t, 0, hw, 0);
    // Pouze uvnitř o 1 µm dále po stejné přímce proti chybě projekce na švu.
    const floor = i === knots.length - 1 ? slab : segment(t + 1e-6, 0, hw, 0);
    parts.push({ slab, depth: DEPTH, floor: { ...floor, way: span.way, clipStartCap: true, clipEndCap: true } });

    // Východní nástup bez parapetů až k odbočce. Kolize na vnitřním líci.
    const end = Math.min(t, length);
    for (const sign of [-1, 1]) {
      const slab = segment(end, sign * (hw - 0.25), 0.25, 1.10);
      const { ax, az, bx, bz, ha, hb } = segment(end, sign * (hw - 0.50), 0, 0);
      guards.push({ slab, depth: 1.10, wall: { ax, az, bx, bz, base: Math.min(ha, hb), top: Math.max(ha, hb) + 1.10 } });
    }
  }
  return { parts, guards, knots, limit };
}
