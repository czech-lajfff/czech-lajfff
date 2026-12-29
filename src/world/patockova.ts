// Lávka Slavníkova–Anastázova. OSM 1316746767/70 a 1316746773/75:
// 13 + 19 stupňů, obě rampy se setkávají nad schodištěm.
// https://commons.wikimedia.org/wiki/File:Footbridge_Slavnikova_-_Anastazova_20260109_125003.jpg
// Odhad 17 cm na stupeň nad chodníkem (DMR 119,2–119,6 m), nikoli geodetické kóty.
const top = 119.4 + 32 * 0.17;
const landing = top - 19 * 0.17;
const profiles = new Map<number, (number | null)[]>([
  [84631520, [null, 124.25, 124.55, top, top, 124.25, null]],
  [1316746772, [124.25, 124.55, top, top, 124.55, 124.25]],
  [432636369, [top, top, top]],
  [1316746771, [top, top, top]],
  [1316746770, [landing, top]],
  [1316746775, [landing, top]],
]);

export function patockovaProfile(id: number, heights: number[], ground: number[]): boolean {
  const profile = profiles.get(id);
  if (!profile || profile.length !== heights.length) return false;
  profile.forEach((y, i) => { heights[i] = y ?? ground[i]; });
  return true;
}

// Dolní ramena OSM nejsou označena bridge, v base.bin proto chybějí.
// Vycházejí od chodníku a končí na mezipodestě horního ramene.
export const patockovaSteps = [
  { id: 1316746767, p: [-4026.3, 241.2, -4023.6, 245.2, -4024.1, 246.5] },
  { id: 1316746769, p: [-4028.9, 242.2, -4025.8, 246.5, -4024.1, 246.5] },
  { id: 1316746773, p: [-4050.7, 209.2, -4053.4, 203.2, -4052.5, 202.7] },
  { id: 1316746774, p: [-4047.4, 207.2, -4051.6, 202.2, -4052.5, 202.7] },
];
for (const { id } of patockovaSteps) profiles.set(id, [null, landing, landing]);

// Tři rovnoběžná ramena jsou blíž než součet přesahů běžných mostovek.
// V překryvu se chodí po nejbližší ose, nikoli po nejvyšším dosažitelném stupni.
type Strip = { ax: number; az: number; bx: number; bz: number; hw: number; ha: number; hb: number };
export function patockovaFloors() {
  const strips: Strip[] = [];
  const steps = new Set<Strip>();
  let lastX = NaN, lastZ = NaN, owner: Strip | undefined, along = 0;
  return (s: Strip, stair?: (x: number, z: number) => number | null) => {
    strips.push(s);
    if (stair) steps.add(s);
    return (x: number, z: number) => {
      if (x !== lastX || z !== lastZ) {
        lastX = x;
        lastZ = z;
        owner = undefined;
        let best = Infinity;
        for (const piece of strips) {
          const dx = piece.bx - piece.ax, dz = piece.bz - piece.az;
          const t = Math.max(0, Math.min(1, ((x - piece.ax) * dx + (z - piece.az) * dz) / (dx * dx + dz * dz)));
          const d = Math.hypot(x - piece.ax - t * dx, z - piece.az - t * dz);
          if (d <= piece.hw && d < best) { best = d; owner = piece; along = t; }
        }
      }
      if (owner !== s) {
        if (!owner || steps.has(s) === steps.has(owner)) return null;
        // Pod rampou vede samostatné dolní rameno. Obě úrovně musí zůstat dostupné podle výšky chodce.
        const lower = stair ? s : owner;
        if (lower.ha > landing || lower.hb > landing) return null;
        const dx = s.bx - s.ax, dz = s.bz - s.az;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz)));
        if (Math.hypot(x - s.ax - t * dx, z - s.az - t * dz) > s.hw) return null;
        return stair?.(x, z) ?? s.ha + t * (s.hb - s.ha);
      }
      return stair?.(x, z) ?? s.ha + along * (s.hb - s.ha);
    };
  };
}

// V zatáčkách kolem schodů se vedle sebe musí vejít oba pásy i střední rameno.
// Nad silnicí se pásy opět spojují do jedné pochozí plochy.
export function patockovaHalfWidth(id: number, i: number): number {
  if (id === 84631520) return i === 3 ? 1.35 : 0.9;
  if (id === 1316746772) return i === 2 ? 1.35 : 0.9;
  if (id === 432636369 || id === 1316746771) return 0.5;
  return 0.72;
}

export const patockovaRail = (id: number) => profiles.has(id);
