import type { RoofPoint } from '../data/ipr3d';
import type { IprRoof } from './iprRoof';

const f = Math.fround;
type Joins = IprRoof['joins'];

export const hasIprFill = ({ a, b, exactFill }: Joins[number], eave: number) =>
  exactFill ? f(Math.max(a[1], b[1])) > f(eave) : Math.max(a[1], b[1]) - eave >= 0.001;
const key = (x: number, z: number) => `${f(x)},${f(z)}`;

/** Vrcholy na okapu včetně dělení nad průchody a podloubím se nesmí ztratit. */
export class IprWallEdges {
  constructor(readonly profiles = false) {}

  private readonly corners = new Set<string>();
  private openingNormals?: Set<string>;

  // Konzervativně ponecháme původní dělení i na souběžných průčelích téhož domu.
  keepDirection(nx: number, nz: number): void {
    (this.openingNormals ??= new Set()).add(key(nx, nz));
  }

  add(ax: number, az: number, bx: number, bz: number): void {
    this.corners.add(key(ax, az));
    this.corners.add(key(bx, bz));
  }

  canJoin({ b, nx, nz }: Joins[number]): boolean {
    return !this.corners.has(key(b[0], b[2])) && !this.openingNormals?.has(key(nx, nz));
  }

  /** Řezy jedné hrany z joinsFor. Horní profil ponecháme včetně všech mezivrcholů,
   * dole vynecháme jen nepotřebné řezy uvnitř rovné hrany fasády. Schod, mezera
   * nebo dotyk s okapem pás ukončí. */
  fan(joins: Joins, start: number, eave: number, levels?: ReadonlyMap<Joins[number], number>) {
    const { a, b, nx, nz } = joins[start];
    if (this.openingNormals?.has(key(nx, nz))) return;
    let last = start, prev = b;
    const top = [a, b];
    while (last + 1 < joins.length) {
      const j = joins[last + 1];
      // U společného řezu vznikají normály po intervalech. Musí se
      // shodovat po zápisu do sítě, stejně jako výška paty v celém pásu.
      const sameWall = levels || this.profiles
        ? (!levels || levels.get(j) === eave) && f(j.nx) === f(nx) && f(j.nz) === f(nz)
        : j.nx === nx && j.nz === nz;
      if (!sameWall || f(j.a[0]) !== f(prev[0]) || f(j.a[2]) !== f(prev[2]) ||
          f(j.a[1]) !== f(prev[1]) || f(prev[1]) <= f(eave) || this.corners.has(key(prev[0], prev[2])) ||
          !hasIprFill(j, eave)) break;
      top.push(j.b);
      prev = j.b;
      last++;
    }
    while (top.length > 2) {
      const fan = split(top, eave, nx, nz, this.profiles);
      if (fan) return { top, last: start + top.length - 2, ...fan };
      // Členitý profil nemusí jít vykreslit dvěma vějíři. Zkusíme kratší pás.
      // U krátkého profilu zkusíme odebrat jen poslední interval.
      top.length = this.profiles && top.length <= 16 ? top.length - 1 : Math.ceil(top.length / 2);
    }
  }
}

/** V rovině stěny hledáme horní vrchol viditelný z obou dolních rohů.
 * Vlevo od něj vede vějíř zleva, vpravo zprava. Ověření po převodu do
 * Float32 brání otočení trojúhelníků ve velmi úzkých částech profilu. */
function split(top: RoofPoint[], eave: number, nx: number, nz: number, profiles: boolean) {
  const end = top.length - 1, a = top[0], b = top[end];
  const dx = b[0] - a[0], dz = b[2] - a[2], len2 = dx * dx + dz * dz;
  const x = top.map(p => f(p[0]) - f(a[0])), z = top.map(p => f(p[2]) - f(a[2]));
  const h = top.map(p => f(p[1]) - f(eave));
  if (h[0] < 0 || h[end] < 0) return;
  const sign = Math.sign(x[end] * nz - z[end] * nx);
  const u = x.map((v, i) => sign * (v * nz - z[i] * nx));
  for (let i = 1; i < end; i++) {
    const t = ((top[i][0] - a[0]) * dx + (top[i][2] - a[2]) * dz) / len2;
    if (f(a[0] + t * dx) !== f(top[i][0]) || f(a[2] + t * dz) !== f(top[i][2])) return;
    if (!(u[i] > u[i - 1] && u[i] < u[i + 1])) return;
  }
  // Dvojnásobný obsah od spodního rohu k úseku horního profilu.
  // Při opačném líci (záhyb) nesmí vějíř přes tento úsek pokračovat.
  function side(o: number, i: number) {
    const j = i + 1;
    if ((u[j] - u[o]) * h[i] <= (u[i] - u[o]) * h[j]) return Infinity;
    const ax = x[i] - x[o], az = z[i] - z[o], bx = x[j] - x[o], bz = z[j] - z[o];
    return Math.hypot(h[j] * az - h[i] * bz, bz * ax - bx * az, bx * h[i] - ax * h[j]);
  }
  // Kumulované obsahy zleva a zprava pro všechny možnosti v jednom průchodu.
  const left = [0], right: number[] = [];
  let before = 0;
  for (let i = 0; i < end; i++) {
    const length = Math.hypot(x[i + 1] - x[i], z[i + 1] - z[i]);
    before += length * (h[i] + h[i + 1]);
    if (i < end - 1) left[i + 1] = left[i] + (i === 0 ? length * h[0] : side(0, i));
    if (i === end - 1) right[i] = length * h[end];
  }
  for (let i = end - 2; i > 0; i--) right[i] = right[i + 1] + side(end, i);

  // Vybereme nejvěrnější rozdělení. Ve vzdálených souřadnicích může po
  // zaokrouhlení Float32 vzniknout lom, zejména ve velmi úzkém proužku.
  let best = Infinity, pivot: number | undefined;
  for (let i = 1; i < end; i++) {
    const base = Math.hypot(x[end] * h[i], z[end] * h[i], x[end] * z[i] - x[i] * z[end]);
    const error = Math.abs(left[i] + base + right[i] - before);
    if (error < best) { best = error; pivot = i; }
  }
  if (pivot === undefined) return;
  // U delších štítů v detailu lze využít krok Float32 přímo u součtu
  // dvojnásobných obsahů. Musí jít o jedinou přímku už před zápisem,
  // ne o lom, který zaokrouhlení skrylo. Horní hrany zůstávají všechny.
  if (best > 2 ** -23) {
    if (!profiles || best > 2 ** (Math.floor(Math.log2(before)) - 23)) return;
    // I nejkratší úsek musí po zaokrouhlení obou konců zachovat
    // alespoň čtyři platné bity délky v průmětu na osu stěny.
    const scaleX = Math.max(Math.abs(a[0]), Math.abs(b[0]));
    const scaleZ = Math.max(Math.abs(a[2]), Math.abs(b[2]));
    const cell = Math.hypot(scaleX, scaleZ) * 2 ** -23;
    for (let i = 1; i <= end; i++) if (u[i] - u[i - 1] <= 16 * cell) return;
    const roundoff = 16 * Number.EPSILON * Math.max(1, scaleX, scaleZ) * Math.sqrt(len2);
    if (top.some(p => Math.abs((p[0] - a[0]) * dz - (p[2] - a[2]) * dx) > roundoff)) return;
  }
  return { pivot, flip: sign < 0 };
}
