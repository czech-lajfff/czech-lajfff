// Výplň mezer mezi pásy ulice, která stojí nad zemí (nábřeží, world/streetLevels.ts): mezi vozovkou, kolejemi a chodníkem
// by jinak byla vidět zem o metry níž. Čistá logika v mřížce 1 m, bez three.js.

type Height = (x: number, z: number) => number;
export interface FillWay { p: ArrayLike<number>; /** poloviční šířka i s chodníkem (m) */ hw: number; /** výška ulice; undefined = leží na zemi */ h?: Height; /** vede pod mostovkou: výplni cizí skupiny v cestě nestojí */ below?: boolean }
export interface StreetFill {
  /** plochy [x0, z0, x1, z1] s výškou `h` */ rects: { x0: number; z0: number; x1: number; z1: number; h: Height }[];
  /** volné okraje výplně [ax, az, bx, bz]: tam patří zídka, plocha je vpravo */ edges: { ax: number; az: number; bx: number; bz: number; h: Height }[];
}
interface Rect { minX: number; minZ: number; maxX: number; maxZ: number }

/** nejširší mezera, která se ještě vyplní, buňka mřížky terénu, o kolik výplň zajede pod pás a od jaké výšky nad zemí je třeba (m) */
const GAP = 10, CELL = 10, UNDER = 0.5, ABOVE = 0.03;
/** nejvýš tolik se smí plocha odchýlit od výšky ulice (m), jinak se rozdělí */
const FLAT = 0.012;
/** strmější místo už není ulice, ale kraj jejích uzlů */
const STEEP = 0.12;

/** vzdálenost každé buňky od nejbližší označené (ve třetinách metru, chamfer 3-4) */
function distances(on: Uint8Array, n: number): Uint16Array {
  const d = new Uint16Array(n * n).map((_, i) => on[i] ? 0 : 60000), take = (i: number, j: number, w: number) => { if (d[j] + w < d[i]) d[i] = d[j] + w; };
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    const i = z * n + x;
    if (x) take(i, i - 1, 3);
    if (z) { take(i, i - n, 3); if (x) take(i, i - n - 1, 4); if (x < n - 1) take(i, i - n + 1, 4); }
  }
  for (let z = n - 1; z >= 0; z--) for (let x = n - 1; x >= 0; x--) {
    const i = z * n + x;
    if (x < n - 1) take(i, i + 1, 3);
    if (z < n - 1) { take(i, i + n, 3); if (x < n - 1) take(i, i + n + 1, 4); if (x) take(i, i + n - 1, 4); }
  }
  return d;
}

/** `paved`: tady už leží dlažba od ulice k pěšině, výplň ani zídka sem nepatří */
export function streetFill(ways: readonly FillWay[], rect: Rect, ground: Height, paved?: (x: number, z: number) => boolean): StreetFill {
  const out: StreetFill = { rects: [], edges: [] }, m = GAP / 2 + 3, n = Math.round(rect.maxX - rect.minX) + 2 * m, ox = rect.minX - m, oz = rect.minZ - m;
  const mark = (list: readonly FillWay[], less: number) => {
    const on = new Uint8Array(n * n);
    for (const { p, hw } of list) {
      const r = hw - less;
      if (r > 0) for (let k = 0; k + 3 < p.length; k += 2) {
        const ax = p[k] - ox, az = p[k + 1] - oz, dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], q = dx * dx + dz * dz || 1;
        for (let z = Math.max(0, Math.floor(Math.min(az, az + dz) - r)); z <= Math.min(n - 1, Math.max(az, az + dz) + r); z++) for (let x = Math.max(0, Math.floor(Math.min(ax, ax + dx) - r)); x <= Math.min(n - 1, Math.max(ax, ax + dx) + r); x++) {
          const px = x + 0.5 - ax, pz = z + 0.5 - az, u = Math.max(0, Math.min(1, (px * dx + pz * dz) / q));
          if (Math.hypot(px - dx * u, pz - dz * u) <= r) on[z * n + x] = 1;
        }
      }
    }
    return on;
  };
  for (const h of new Set(ways.flatMap((w) => w.h ? [w.h] : []))) {
    const own = mark(ways.filter((w) => w.h === h), UNDER), other = mark(ways.filter((w) => w.h !== h && !w.below), 0), reach = GAP / 2 * 3;
    // uzavření: co je od pásů do poloviny mezery a zároveň dál než ta polovina od volného prostoru
    const spread = distances(own, n), closed = distances(spread.map((d) => d > reach ? 1 : 0) as unknown as Uint8Array, n);
    const fill = new Uint8Array(n * n), covered = (i: number) => own[i] || fill[i] || !!paved?.(ox + (i % n) + 0.5, oz + Math.floor(i / n) + 0.5);
    for (let z = m; z < n - m; z++) for (let x = m; x < n - m; x++) {
      const i = z * n + x, cx = ox + x + 0.5, cz = oz + z + 0.5;
      if (!own[i] && !other[i] && spread[i] <= reach && closed[i] > reach && !paved?.(cx, cz) && h(cx, cz) - ground(cx, cz) > ABOVE && Math.hypot(h(cx + 1, cz) - h(cx - 1, cz), h(cx, cz + 1) - h(cx, cz - 1)) < STEEP * 2) fill[i] = 1;
    }
    const add = (x0: number, z0: number, x1: number, z1: number): void => {
      const xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, [a, b, c, d] = [h(x0, z0), h(x1, z0), h(x0, z1), h(x1, z1)];
      const off = Math.max(Math.abs(h(xm, zm) - (b + c) / 2), Math.abs(h(xm, z0) - (a + b) / 2), Math.abs(h(xm, z1) - (c + d) / 2), Math.abs(h(x0, zm) - (a + c) / 2), Math.abs(h(x1, zm) - (b + d) / 2));
      if (off <= FLAT || (x1 - x0 <= 1 && z1 - z0 <= 1)) { out.rects.push({ x0, z0, x1, z1, h }); return; }
      if (x1 - x0 > z1 - z0) { const x = Math.round(xm); add(x0, z0, x, z1); add(x, z0, x1, z1); } else { const z = Math.round(zm); add(x0, z0, x1, z); add(x0, z, x1, z1); }
    };
    // co největší obdélníky, nejvýš přes jednu buňku terénu
    const used = new Uint8Array(n * n), stop = (o: number, v: number) => v + 1 < n - m && Math.floor((o + v + 1) / CELL) === Math.floor((o + v) / CELL);
    for (let z = m; z < n - m; z++) for (let x = m; x < n - m; x++) {
      const free = (i: number) => fill[i] && !used[i];
      if (!free(z * n + x)) continue;
      let x1 = x, z1 = z;
      while (stop(ox, x1) && free(z * n + x1 + 1)) x1++;
      const row = (r: number) => { for (let k = x; k <= x1; k++) if (!free(r * n + k)) return false; return true; };
      while (stop(oz, z1) && row(z1 + 1)) z1++;
      for (let r = z; r <= z1; r++) used.fill(1, r * n + x, r * n + x1 + 1);
      add(ox + x, oz + z, ox + x1 + 1, oz + z1 + 1);
    }
    for (let z = m; z < n - m; z++) for (let x = m; x < n - m; x++) if (fill[z * n + x]) {
      const X = ox + x, Z = oz + z, i = z * n + x;
      if (!covered(i - 1)) out.edges.push({ ax: X, az: Z + 1, bx: X, bz: Z, h });
      if (!covered(i + 1)) out.edges.push({ ax: X + 1, az: Z, bx: X + 1, bz: Z + 1, h });
      if (!covered(i - n)) out.edges.push({ ax: X, az: Z, bx: X + 1, bz: Z, h });
      if (!covered(i + n)) out.edges.push({ ax: X + 1, az: Z + 1, bx: X, bz: Z + 1, h });
    }
  }
  return out;
}
