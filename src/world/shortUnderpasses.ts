// Jen krátké jednosměrné podjezdy vynechané při exportu kvůli tunnel=yes.
// Konce odpovídají uzlům nájezdů v roads.bin. Výšky jsou vůči 185,1 m Bpv.
// Další kontrolní bod nájezdu ve vzdálenosti od portálu a jeho výška.
type Portal = [way: number, x: number, z: number, y: number, ramp?: [distance: number, y: number][]];
interface Underpass { id: number; a: Portal; b: Portal; hint: number; halfWidth?: number }

export const underpasses: Underpass[] = [
  // Štefánikův most má vlastní zaměřené napojení nájezdů níže.
  { id: 106516483, a: [22897804, 372, -863.7, 5.82], b: [106516486, 403.6, -872.1, 5.82], hint: 8 },
  // Čechův most. Průmět spodní osy DI na staničení OSM, mezi kótami lineárně.
  // Kontroly nájezdů z DTM Prahy 7 (DI 1000414275890 a 1000414312410).
  { id: 52953337, a: [28159126, -359.3, -692.3, 7.551, [[25.55, 7.91], [30.40, 7.80]]],
    b: [1215035747, -320.7, -710.3, 6.97, [[26, 7.03]]], hint: 8, halfWidth: 5 },
];
const byWay = new Map(underpasses.flatMap(p => [p.id, p.a[0], p.b[0]].map(id => [id, p] as const)));
export const underpassHint = (id: number) => byWay.get(id)?.hint ?? 1e9;
export const underpassLink = (id: number) => byWay.get(id)?.id === id;

// Na obou stranách spáry musí být stejný příčný řez. Zaokrouhlení
// délky nájezdu na centimetry by jinak nechalo mezi pásy úzký průhled.
export function joinPortal(id: number, ends: { x: number; z: number; rx: number; rz: number; m: number; portalY?: number }[]) {
  const pass = byWay.get(id);
  if (!pass?.halfWidth || ends.length < 2) return;
  const { a, b } = pass, dx = b[1] - a[1], dz = b[2] - a[2], length = Math.hypot(dx, dz);
  for (const end of [ends[0], ends[ends.length - 1]]) {
    for (const [, x, z, y] of [a, b]) {
      if (Math.hypot(end.x - x, end.z - z) > 0.01) continue;
      Object.assign(end, { x, z, rx: -dz / length, rz: dx / length, m: 1, portalY: y });
    }
  }
}

// Pod některými vozovkami leží ještě surový terén. Při dotazu na spodní
// patro necháme vybrat skutečné trojúhelníky vozovky, ne zem pod nimi.
// Krátké řezy sestavíme jednou z týchž os jako kresbu.
export function lowerStreetLookup(paths: ReadonlyMap<number, readonly (readonly number[])[]>) {
  const segments = underpasses.flatMap(({ id, a, b, hint, halfWidth }) => {
    if (!halfWidth) return [];
    return [id, a[0], b[0]].flatMap(way => (paths.get(way) ?? []).flatMap(line => {
      const result = [];
      for (let k = 0; k + 7 < line.length; k += 4) {
        const x = line[k], z = line[k + 1], dx = line[k + 4] - x, dz = line[k + 5] - z;
        if (way !== id) {
          const [, px, pz, , ramp] = way === a[0] ? a : b;
          if (Math.hypot(x - px, z - pz) > (ramp?.at(-1)?.[0] ?? 0) + 10) continue;
        }
        result.push({ x, z, dx, dz, hint, r2: halfWidth ** 2, length2: dx * dx + dz * dz || 1 });
      }
      return result;
    }));
  });
  return (x: number, z: number, fallback: number) => {
    for (const s of segments) {
      const u = x - s.x, v = z - s.z;
      const t = Math.max(0, Math.min(1, (u * s.dx + v * s.dz) / s.length2));
      if ((u - s.dx * t) ** 2 + (v - s.dz * t) ** 2 <= s.r2) return s.hint;
    }
    return fallback;
  };
}

function ease(t: number) {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

/** Osa roste k východu. Mimo nájezdy zůstane původní spodní úroveň ulice. */
function underpassHeight(x: number, original: number) {
  if (x <= 330 || x >= 447) return original;
  const weight = ease((x - 330) / 12) * ease((447 - x) / 12);
  const y = 6.38 - 0.56 * ease((x - 342) / 23) + 1.33 * ease((x - 410) / 27);
  return original + weight * (y - original);
}

export function underpassPaths(paths: [number, ...number[][]][]) {
  const result = new Map<number, number[][]>();
  for (const [id, ...lines] of paths) {
    const pass = byWay.get(id);
    if (!pass) {
      result.set(id, lines);
      continue;
    }
    result.set(id, lines.map(p => {
      const line = p.slice();
      for (let k = 0; k < line.length; k += 4) {
        if (pass.id !== 106516483) {
          const [, x, z, y, ramp] = id === pass.a[0] ? pass.a : pass.b;
          const distance = Math.hypot(line[k] - x, line[k + 1] - z);
          let station = 0, target = y;
          for (const [end, h] of ramp ?? []) {
            target += (h - target) * Math.min(1, (distance - station) / (end - station));
            station = end;
            if (distance <= station) break;
          }
          const weight = ease((distance - station) / 22);
          line[k + 2] = target + (line[k + 2] - target) * weight;
          line[k + 3] *= weight;
          continue;
        }
        line[k + 2] = underpassHeight(line[k], line[k + 2]);
        if (line[k] > 330) line[k + 3] *= ease((line[k] - 435) / 12);
      }
      return line;
    }));
  }
  for (const { id, a, b } of underpasses) result.set(id, [[a[1], a[2], a[3], 0, b[1], b[2], b[3], 0]]);
  return result;
}
