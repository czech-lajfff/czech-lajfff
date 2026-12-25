// Pouze offline nad výsledkem fitIprRoof. Bod = [x, y, z] v metrech.
// Stejné meze jako fillerSides; shodu navíc požadujeme přesnou ve Float32.
const f = Math.fround;
const same = (a, b) => Math.abs(a - b) < 1e-6 && f(a) === f(b);
const here = (a, b) => same(a[0], b[0]) && same(a[2], b[2]);
const equal = (a, b) => here(a, b) && same(a[1], b[1]);
const turn = (a, b, p) => (b[0] - a[0]) * (p[2] - a[2]) - (b[2] - a[2]) * (p[0] - a[0]);

// U klínu nestačí spočítat stejně dlouhé hrany. Třetí deska může osu
// protínat nebo jen končit uvnitř úseku. Po Float32 žádné přichytávání.
function unambiguous(surface, sides) {
  const mesh = surface.map(t => t.map(p => p.map(f)));
  // Oddělující osa některé ze šesti hran vyloučí plošný překryv.
  const separated = (a, b) => a.some((p, i) => b.every(q => turn(p, a[(i + 1) % 3], q) >= 0));
  for (const [i, t] of mesh.entries()) {
    if (!(turn(...t) < 0)) return false;
    for (let j = i + 1; j < mesh.length; j++) {
      if (!separated(t, mesh[j]) && !separated(mesh[j], t)) return false;
    }
    for (const side of sides) {
      const a = side.a.map(f), b = side.b.map(f);
      for (const p of t) if (!turn(a, b, p) &&
          (p[0] - a[0]) * (p[0] - b[0]) + (p[2] - a[2]) * (p[2] - b[2]) < 0) return false;
    }
  }
  return true;
}

// Úplný vějíř v P, po směru indexů krytiny. V každém paprsku musí
// končit jedna a začínat právě jedna deska. Dvě změny výšky v P musí
// mít opačná znaménka; na opačném konci hrany se obě kóty sejdou.
function pairAt(p, surface, strip, joins) {
  // joinsFor vrací hrany po obvodech. Nepřekračovat přerušení
  // a neprodlužovat stěnu ke světlíku nebo do dvora.
  if (!joins.every(({ b }, i) => here(b, joins[(i + 1) % joins.length].a))) return null;
  const fan = [];
  for (const t of surface) {
    const i = t.findIndex(q => here(p, q));
    if (i < 0) continue;
    const a = t[i], b = t[(i + 1) % 3], c = t[(i + 2) % 3];
    if (!(turn(a, b, c) < 0)) return null;
    fan.push({ a, b, c, filler: strip.has(t), angle: Math.atan2(b[2] - p[2], b[0] - p[0]) });
  }
  fan.sort((u, v) => v.angle - u.angle);
  if (!fan.some(t => !t.filler && equal(t.a, p))) return null;
  const ends = joins.flatMap(j => [j.a, j.b]);
  if (ends.some(q => here(p, q))) return null;
  const sides = [];
  for (const [i, u] of fan.entries()) {
    const v = fan[(i + 1) % fan.length];
    if (!equal(u.c, v.b)) return null;
    if (equal(u.a, v.a)) continue;
    const [high, low] = u.filler ? [u, v] : [v, u];
    const a = high.a, b = u.c;
    if (high.filler === low.filler || !equal(a, p) || (a[1] - low.a[1]) / 2 < 0.16) return null;
    const atTip = ends.filter(q => here(q, b));
    if (atTip.length !== 2 || !atTip.every(q => equal(q, b))) return null;
    if (surface.some(t => t.some(q => here(q, b) && !equal(q, b)))) return null;
    const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
    if (len < 0.05) return null;
    // Normála od výplně do nižší desky. Je-li horní hrana b→a, otočit.
    const sign = high === u ? -1 : 1;
    sides.push({ a, b, lowA: low.a[1], lowB: b[1], nx: -sign * dz / len, nz: sign * dx / len, sign, high });
  }
  if (sides.length !== 2) return null;
  const [s, t] = sides;
  if (s.sign === t.sign || s.high === t.high || !same(s.lowA, t.lowA)) return null;
  return sides.sort((a, b) => a.sign - b.sign);
}

/** Vrací oba nové boky, nebo žádný. Nic nezapisuje do vstupu. Výplň je
 * jediná část, kterou fitIprRoof sdílí v obou polích odkazem (nikoli
 * shodou souřadnic); po serializaci bez této informace nelze rozhodnout. */
export function proposeStepWedge({ near, far, joins, farJoins, risers, farRisers, details }) {
  if (risers.length || farRisers.length || details.length) return [];
  const strip = new Set(near.filter(t => far.includes(t)));
  const peaks = [];
  for (const tri of strip) for (const p of tri) {
    if (peaks.some(q => here(p, q))) continue;
    if (near.some(t => !strip.has(t) && t.some(q => here(p, q) && (p[1] - q[1]) / 2 >= 0.16))) peaks.push(p);
  }
  if (peaks.length !== 1) return [];
  const a = pairAt(peaks[0], near, strip, joins), b = pairAt(peaks[0], far, strip, farJoins);
  if (!a || !b || !a.every((s, i) => equal(s.b, b[i].b) && same(s.lowA, b[i].lowA))) return [];
  if (!unambiguous(near, a) || !unambiguous(far, b)) return [];
  return a.map(({ sign, high, ...side }) => side);
}
