// Společné díly vlastních modelů portálů: souřadnice podél průčelí a základní tělesa.
import { NIGHT_MODEL_PANE } from './shopRooms';
import { snapFacade } from './facade';
import type { Color } from 'three';
import { PASSAGE_PLASTER, PORTAL_SIDE, PORTAL_STONE } from './passageShape';

export interface PortalMesh {
  setColor(c: Color): void;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, e0: number, e1: number, e2: number, e3?: number): number;
  tri(a: number, b: number, c: number): void;
}
export type P = [s: number, y: number, d: number];
/** Portál má tři části: `body` se kreslí vždy a vrhá stín, `near` do vzdálenosti detailů fasád a `far` místo ní za touto hranicí.
 *  Tělo je celé uvnitř podrobného tvaru nebo je s ním společné, zblízka proto není poznat. */
/** `fine` = kulaté pásky mříží v Ultra, `plain` = tytéž pásky hrubší v ostatních úrovních; portál je mít nemusí. */
export type PortalPart = 'body' | 'near' | 'far' | 'fine' | 'plain';

/** Portál na líci domu mezi body `A` a `B`: osa s od středu k `B`, y nad patou, d od líce ven. Čelo míří doprava od směru A → B. */
export function portalParts(gb: PortalMesh, base: number, A: readonly number[], B: readonly number[]) {
  const len = Math.hypot(B[0] - A[0], B[1] - A[1]), ux = (B[0] - A[0]) / len, uz = (B[1] - A[1]) / len;
  const half = len / 2, nx = -uz, nz = ux, cx = (A[0] + B[0]) / 2, cz = (A[1] + B[1]) / 2;
  let stone = 0;
  let wallFinish: ((s: number, y: number) => number) | undefined;
  let glazing: [number, number, number, number] | undefined;
  const pane = (column: number, row: number, span: number, draw: () => void, marker = NIGHT_MODEL_PANE): void => {
    glazing = [Math.round(column), -row, marker, snapFacade(span)];
    draw();
    glazing = undefined;
  };
  /** druh povrchu dalších ploch: hladký díl, zdivo z kvádrů, nebo nic (kov, tma) */
  const surface = (kind?: keyof typeof PORTAL_STONE) => { stone = kind ? PORTAL_STONE[kind] : 0; };
  const surveyWall = (finish?: typeof wallFinish) => { wallFinish = finish; };
  const at = ([s, y, d]: P): P => [cx + ux * s + nx * d, base + y, cz + uz * s + nz * d];
  /** čtyřúhelník s lícem na straně, kam míří `out` (osa, výška, hloubka); `round` = vlastní normály rohů oblé plochy */
  const quad = (a: P, b: P, c: P, d: P, out: P, round?: readonly P[]) => {
    // normála z úhlopříček platí i tehdy, když dva sousední rohy splynou
    const w = [a, b, c, d].map(at), u = w[2].map((q, i) => q - w[0][i]), v = w[3].map((q, i) => q - w[1][i]);
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-9) return;
    const flip = n[0] * (ux * out[0] + nx * out[2]) + n[1] * out[1] + n[2] * (uz * out[0] + nz * out[2]) < 0;
    n = n.map((q) => (flip ? -q : q) / l);
    // značka omítky průjezdu: plocha bez oken, na kterou v noci svítí lampy
    // trojúhelník se zapisuje opakovaným posledním bodem
    const three = c.every((q, i) => q === d[i]);
    const k = (three ? w.slice(0, 3) : w).map((q, i) => {
      const m = round ? turn(round[i]) : n as P;
      // kámen nese i natočení k boku (0 čelo až PORTAL_SIDE bok): v noci bez lampy v dosahu by sloupy splynuly se zdí za nimi
      if (glazing) return gb.vert(...q, ...m, ...glazing);
      if (wallFinish) {
        const [s, y] = [a, b, c, d][i];
        return gb.vert(...q, ...m, ...PASSAGE_PLASTER, 0, wallFinish(s, y));
      }
      return gb.vert(q[0], q[1], q[2], ...m, ...PASSAGE_PLASTER, stone && PORTAL_SIDE * Math.abs(m[0] * ux + m[2] * uz), stone && stone + q[1] - base);
    });
    if (flip) gb.tri(k[0], k[2], k[1]); else gb.tri(k[0], k[1], k[2]);
    if (!three) { if (flip) gb.tri(k[0], k[3], k[2]); else gb.tri(k[0], k[2], k[3]); }
  };
  const turn = ([s, y, d]: P): P => { const l = Math.hypot(s, y, d); return [(ux * s + nx * d) / l, y / l, (uz * s + nz * d) / l]; };
  /** kvádr bez zadní stěny, která leží na domě nebo ve zdivu */
  const box = (s0: number, s1: number, y0: number, y1: number, d0: number, d1: number, under = true) => {
    quad([s0, y0, d1], [s1, y0, d1], [s1, y1, d1], [s0, y1, d1], [0, 0, 1]);
    quad([s0, y0, d0], [s0, y0, d1], [s0, y1, d1], [s0, y1, d0], [-1, 0, 0]);
    quad([s1, y0, d0], [s1, y0, d1], [s1, y1, d1], [s1, y1, d0], [1, 0, 0]);
    quad([s0, y1, d0], [s1, y1, d0], [s1, y1, d1], [s0, y1, d1], [0, 1, 0]);
    if (under) quad([s0, y0, d0], [s1, y0, d0], [s1, y0, d1], [s0, y0, d1], [0, -1, 0]);
  };
  /** rotační těleso z dvojic poloměr–výška; `smooth` = po obvodu bez hran */
  const lathe = (s: number, d: number, profile: readonly (readonly [number, number])[], sides = 10, smooth = false) => {
    for (let k = 0; k + 1 < profile.length; k++) for (let i = 0; i < sides; i++) {
      const [r0, y0] = profile[k], [r1, y1] = profile[k + 1], a = i / sides * Math.PI * 2, b = (i + 1) / sides * Math.PI * 2, m = (a + b) / 2;
      const p = (r: number, y: number, t: number): P => [s + r * Math.cos(t), y, d + r * Math.sin(t)];
      if (r1 < 1e-6) quad(p(r0, y0, a), p(r0, y0, b), p(r1, y1, b), p(r1, y1, a), [Math.cos(m), 1, Math.sin(m)]);
      else quad(p(r0, y0, a), p(r0, y0, b), p(r1, y1, b), p(r1, y1, a), [Math.cos(m), Math.sign(r0 - r1) * 1e-3, Math.sin(m)],
        smooth ? [a, b, b, a].map((t): P => [Math.cos(t) * (y1 - y0), r0 - r1, Math.sin(t) * (y1 - y0)]) : undefined);
    }
  };
  /** jednoduchý kvádr do dálky: čelo, boky a podle potřeby vršek */
  const block = (s0: number, s1: number, y0: number, y1: number, d0: number, d1: number, top = true) => {
    quad([s0, y0, d1], [s1, y0, d1], [s1, y1, d1], [s0, y1, d1], [0, 0, 1]);
    quad([s0, y0, d0], [s0, y0, d1], [s0, y1, d1], [s0, y1, d0], [-1, 0, 0]);
    quad([s1, y0, d0], [s1, y0, d1], [s1, y1, d1], [s1, y1, d0], [1, 0, 0]);
    if (top) quad([s0, y1, d0], [s1, y1, d0], [s1, y1, d1], [s0, y1, d1], [0, 1, 0]);
  };
  /** přední polovina sloupu o třech stěnách, poloměry dole a nahoře */
  const shaft = (s: number, d: number, y0: number, y1: number, r0: number, r1: number) => {
    const p = (k: number, y: number, r: number): P => [s + r * Math.cos(k / 3 * Math.PI), y, d + r * Math.sin(k / 3 * Math.PI)];
    for (let k = 0; k < 3; k++) quad(p(k, y0, r0), p(k + 1, y0, r0), p(k + 1, y1, r1), p(k, y1, r1), [Math.cos((k + 0.5) / 3 * Math.PI), 0, Math.sin((k + 0.5) / 3 * Math.PI)]);
  };
  /** plocha v rovině průčelí */
  const flat = (s0: number, s1: number, y0: number, y1: number, d: number) => quad([s0, y0, d], [s1, y0, d], [s1, y1, d], [s0, y1, d], [0, 0, 1]);
  /** ostění oblouku do dálky: lomená čára těsně za zdivem, takže do otvoru nezasahuje */
  const intrados = (r: number, spring: number, d0: number, d1: number) => {
    const n = 4, q = r / Math.cos(Math.PI / 2 / n) + 0.01, p = (k: number, d: number): P => [-q * Math.cos(k / n * Math.PI), spring + q * Math.sin(k / n * Math.PI), d];
    for (let k = 0; k < n; k++) quad(p(k, d0), p(k + 1, d0), p(k + 1, d1), p(k, d1), [Math.cos((k + 0.5) / n * Math.PI), -Math.sin((k + 0.5) / n * Math.PI), 0]);
  };
  return { half, surface, surveyWall, pane, quad, box, lathe, block, shaft, flat, intrados };
}
