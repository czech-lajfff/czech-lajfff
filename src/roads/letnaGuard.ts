import type { Seg } from '../world/Collision';
import type { BorePoint } from './tunnels';

/** Nad Štolou, severní portál. Kovové pole po stranách a plná betonová zídka přes čelo.
 * Fotografie na Wikimedia Commons „Nad štolou, vjezd do Letenského tunelu (01).jpg“. */
export function letnaGuard(sides: BorePoint[][], pos: number[], col: number[], idx: number[], section: number[]): Seg[] {
  const guards: Seg[] = [];
  const steel = [0.16, 0.19, 0.22], concrete = [0.42, 0.41, 0.38];
  function field(a: BorePoint, b: BorePoint, side: -1 | 0 | 1, first = false, last = false) {
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 0.001) return;
    guards.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base: a.y - 0.15, endBase: b.y - 0.15,
      top: a.y + 1.1, topB: b.y + 1.1, id: -1 });
    // Hranol po spádu koruny, ve stejné síti jako opěrná zeď.
    function bar(start: number, end: number, bottom: number, top: number, width: number, color: number[], kind: 'solid' | 'rail' | 'infill' = 'solid', offset = 0) {
      const k = pos.length / 3;
      for (const d of [start, end]) for (const [w, h] of [[-1, bottom], [1, bottom], [1, top], [-1, top]]) {
        const t = d / len, r = (w * width / 2 + offset) / len;
        pos.push(a.x + dx * t - dz * r, a.y + (b.y - a.y) * t + h, a.z + dz * t + dx * r);
        col.push(...color);
        section.push(0, 0, 4, 0);
      }
      if (kind === 'infill') {
        // Příčky mají konce schované v madlech. Dvě oboustranné úhlopříčky
        // ponechají všechny čtyři svislé hrany i šířku siluety z obou stran.
        idx.push(k, k + 5, k + 3, k + 3, k + 5, k + 6,
          k + 1, k + 4, k + 2, k + 2, k + 4, k + 7);
        return;
      }
      for (let i = 0; i < 4; i++) {
        const u = k + i, v = k + (i + 1) % 4;
        idx.push(u, v, u + 4, v, v + 4, u + 4);
      }
      // Vnitřní čela podélných tyčí kryje sloupek. Krajní čela ponechat.
      if (kind !== 'rail' || first) idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      if (kind !== 'rail' || last) idx.push(k + 4, k + 6, k + 5, k + 4, k + 7, k + 6);
    }
    if (!side) {
      bar(0, len, -0.22, 1, 0.36, concrete);
      bar(0, len, 1, 1.1, 0.42, concrete);
      return;
    }
    // Osa zábradlí je 48 cm od líce. Vnější okraj obruby necháme
    // 24 cm od osy, vnitřní překryje líc o 2 cm i ve zlomu zářezu.
    bar(0, len, -0.18, 0.12, 0.74, concrete, 'solid', side * 0.13);
    bar(0, len, 0.25, 0.30, 0.05, steel, 'rail');
    bar(0, len, 1.02, 1.1, 0.09, steel, 'rail');
    bar(-0.04, 0.04, 0.12, 1.02, 0.08, steel);
    const n = Math.ceil(len / 0.19);
    for (let i = 1; i < n; i++) bar(i * len / n - 0.014, i * len / n + 0.014, 0.30, 1.02, 0.03, steel, 'infill');
  }
  for (const [j, side] of sides.entries()) for (let i = 1; i < side.length; i++) field(side[i - 1], side[i], j === 0 ? -1 : 1, i === 1, i === side.length - 1);
  field(sides[0].at(-1)!, sides[1].at(-1)!, 0);
  return guards;
}
