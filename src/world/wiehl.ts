// Čp. 792 na rohu Václavského náměstí a Vodičkovy. Rozměry členění jsou
// odhady z fotografií, viz docs/visuals/wiehl.md. Hlavní krov zůstává z IPR.
import { wallPieces } from './passageShape';
import { MODEL_PANE } from './shopRooms';
import { packShopFront } from './shopFrontPlan';
import { snapFacade, bayCount, type WallRect } from './facade';
import { Color } from 'three';
import { portalParts, type PortalMesh, type P } from './portalParts';

export const WIEHL = 27850912;
// Nejnižší okap z fitIprRoof nad vydaným záznamem 1235. Náhradní krov
// se před stažením IPR opírá ve stejné výšce jako podrobná střecha.
export const WIEHL_EAVE = 35.83436;
/** Domovní dveře do Vodičkovy (hrana 0): interval v metrech od prvního vrcholu hrany, vedle tabulky čp. 792/40. */
export const WIEHL_DOOR_EDGE = 0;
export const WIEHL_DOOR: readonly [number, number] = [8.20, 9.50];
const WIEHL_DOOR_FRAME: readonly [number, number] = [8.12, 9.58];
/** Výška přízemního obkladu pod římsou (m). Musí být za tabulkami čísel (ShopSigns: d = 0,025 m). */
export const WIEHL_GROUND_DEPTH = 0.005;
/** Hrany s nasazenými štíty v rámci `portalParts` (`p[i+2] → p[i]`): náměstí (6), nároží do Vodičkovy (4), konec Vodičkovy (0). */
export const WIEHL_GABLE_EDGES = [6, 4, 0] as const;

export interface WiehlGableSpec { centre: number; width: number; hs: number }
/** Sdílená poloha štítů v metrech od `p[i+2]` směrem k `p[i]` (pro kresbu i kolizi `wiehlGables`). */
export function wiehlGableSpecs(i: number, len: number): readonly WiehlGableSpec[] {
  if (i === 6) return [{ centre: len / 2, width: 5.3, hs: 1 }];
  if (i === 4) return [{ centre: len / 2, width: 6.0, hs: 1.08 }];
  if (i === 0) return [{ centre: len - 2.8, width: 5.3, hs: 1 }];
  return [];
}

/** Sdílené rozměry stupňů a tympanonu štítu (pro LOD0, LOD1 i kolizi `wiehlGables`). */
export function wiehlGableProfile(width: number, hs: number) {
  const u = width / 2, u2 = u * 0.64, u3 = u * 0.36;
  const y1 = 1.85 * hs, y2 = 3.85 * hs, y3 = 5.05 * hs;
  const yArch = y3 + 0.08, rArch = u3 * 0.86;
  return { u, u2, u3, y1, y2, y3, yArch, rArch, topLod1: y3 + 1.05 * hs };
}

/** Sdílené hloubky zadních stěn štítů (m). Nárožní štít (i = 4) je tenká štítová zeď před střešní rovinou náměstí. */
export const wiehlGableDepths = (i: number): readonly [number, number] =>
  i === 4 ? [-0.20, -0.20] : [-2.5, -4.0];

const trim = new Color('#eadbc1'), stone = new Color('#ab8f71'), pane = new Color('#3c464b');
const terracotta = new Color('#934e3b'), ochre = new Color('#c28c61'), green = new Color('#79a49b');
const metal = new Color('#524c49'), shadow = new Color('#6f523d');
// Vlastní barvy štítů a přízemí (zbytek fasády dál používá `stone`/`ochre`/`terracotta`).
const groundStone = new Color('#8c8578');
const gableTrim = new Color('#ddd5c4'), gableField = new Color('#c4b493'), gableLip = new Color('#a6967f');
const wood = new Color('#4a3527'), woodDark = new Color('#34241a'), brass = new Color('#b39452');
const front = (mesh: PortalMesh, base: number, p: ArrayLike<number>, i: number) =>
  portalParts(mesh, base, [p[i+2], p[i+3]], [p[i], p[i+1]]);

/** Sdílené intervaly výloh v ose průčelí `front()` (`[lo, hi]` v metrech od středu hrany). */
function wiehlShopSpans(length: number, edge: number, openings?: readonly [number, number][]): [number, number][] {
  if (edge !== 0 && edge !== 2 && edge !== 3) return [];
  const half = length / 2, n = edge === 3 ? 4 : edge === 0 ? 6 : 2, bay = length / n;
  const solid = wallPieces(length, openings ? [...openings] : []).filter(([, , open]) => !open)
    .map(([a, b]) => [half - b + (b < length ? 0.16 : 0), half - a - (a > 0 ? 0.16 : 0)]);
  const spans: [number, number][] = [];
  for (let j = 0; j < n; j++) {
    // Na Vodičkově (edge 0, j=3) nahrazuje úzký zbytek výlohy u průchodu plný pilíř pro tabulku čp. 792/40 a dveře.
    if (edge === 0 && j === 3) continue;
    const x = -half + bay * (j + 0.5);
    const minLo = edge === 0 && j === 4 ? half - 7.95 : x - 0.38 * bay;
    for (const [left, right] of solid) {
      const lo = Math.max(left, minLo), hi = Math.min(right, x + 0.38 * bay);
      if (hi - lo > 0.8) spans.push([lo, hi]);
    }
  }
  return spans;
}

/** Sdílené obálky výloh a domovních dveří Wiehlova domu (v metrech od prvního vrcholu hrany `edge`). */
export function wiehlGroundOpenings(length: number, edge: number, openings?: readonly [number, number][]): WallRect[] {
  const half = length / 2;
  const out: WallRect[] = wiehlShopSpans(length, edge, openings)
    .map(([lo, hi]) => ({ u0: half - hi, u1: half - lo, y0: 0.15, y1: 5.0 }));
  if (edge === WIEHL_DOOR_EDGE) out.push({ u0: WIEHL_DOOR_FRAME[0], u1: WIEHL_DOOR_FRAME[1], y0: -0.5, y1: 3.72 });
  return out;
}

export function wiehlFront(gb: PortalMesh, base: number, p: ArrayLike<number>, i: number, eave: number, openings?: [number, number][]) {
  // Jen sklo dostává kód okna. Výlohy nesou vzdálenost podél zdi pro addShopRooms.
  const a = i * 2, dx = p[a]-p[a+2], dz = p[a+1]-p[a+3], length = Math.hypot(dx,dz);
  const len = snapFacade(length), shop = packShopFront(len, []);
  let row = 0, column = 0;
  const { flat, quad, box, half } = front({
    setColor: c => gb.setColor(c), tri: (a,b,c) => gb.tri(a,b,c),
    vert(x,y,z,nx,ny,nz,...extra) {
      if (!row) return gb.vert(x,y,z,nx,ny,nz,...extra);
      const u = ((x-p[a+2])*dx+(z-p[a+3])*dz)/length;
      return row === 1 ? gb.vert(x,y,z,nx,ny,nz,u, MODEL_PANE-column, shop, len)
        : gb.vert(x,y,z,nx,ny,nz,column, -row, MODEL_PANE, len);
    },
  }, base, p, a);
  const h = eave - base, square = i === 3, n = square ? 4 : i === 0 ? 6 : 2;
  const bay = 2 * half / n;
  const window = (x: number, y: number, r: number, height: number, d: number, arch = false, middle = true) => {
    const opening = (w: number, down: number, depth: number, color: Color) => {
      gb.setColor(color);
      const top = y + height - (arch ? r : down);
      flat(x-w, x+w, y+down, top, depth);
      if (!arch) return;
      const at = (a: number): P => [x + w * Math.cos(a), top + w * Math.sin(a), depth];
      for (let k = 0; k < 10; k++) {
        const tip = at((k+1) * Math.PI / 10);
        quad([x,top,depth], at(k * Math.PI / 10), tip, tip, [0,0,1]);
      }
    };
    opening(r, 0, d, trim);
    row = y < 1 ? 1 : 2 + Math.round(y/h*10);
    column = row === 1 ? Math.floor((x+half)/length*bayCount(len)) : Math.round((x+half)*10);
    opening(r-0.15, 0.13, d+0.03, pane);
    row = 0;
    gb.setColor(stone);
    if (middle) flat(x-0.045, x+0.045, y+0.12, y+height-0.16, d+0.055);
    flat(x-r+0.12, x+r-0.12, y+height*0.68, y+height*0.68+0.08, d+0.06);
  };
  const door = (s0: number, s1: number) => {
    const l = half - s1, r = half - s0, m = (l + r) / 2;
    // Kamenné ostění, práh a římsa nadpraží
    gb.setColor(groundStone);
    box(l - 0.08, l + 0.02, -0.1, 3.56, 0, 0.06, false);
    box(r - 0.02, r + 0.08, -0.1, 3.56, 0, 0.06, false);
    box(l - 0.10, r + 0.10, 3.52, 3.72, 0, 0.095);
    // Práh má jemný spád 5 mm od zdi ven (bez vodorovného krytu pod úrovní kamery v pásech).
    quad([l - 0.08, -0.25, 0.09], [r + 0.08, -0.25, 0.09], [r + 0.08, 0.095, 0.09], [l - 0.08, 0.095, 0.09], [0, 0, 1]);
    quad([l - 0.08, -0.25, 0], [l - 0.08, -0.25, 0.09], [l - 0.08, 0.095, 0.09], [l - 0.08, 0.10, 0], [-1, 0, 0]);
    quad([r + 0.08, -0.25, 0], [r + 0.08, -0.25, 0.09], [r + 0.08, 0.095, 0.09], [r + 0.08, 0.10, 0], [1, 0, 0]);
    quad([l - 0.08, 0.10, 0], [r + 0.08, 0.10, 0], [r + 0.08, 0.095, 0.09], [l - 0.08, 0.095, 0.09], [0, 1, 0]);
    // Dřevěná dvoukřídlá vrata s kazetami a klikami
    gb.setColor(wood);
    flat(l + 0.02, r - 0.02, 0.10, 2.75, 0.022);
    gb.setColor(woodDark);
    flat(m - 0.025, m + 0.025, 0.10, 2.75, 0.034);
    for (const side of [-1, 1]) {
      const cx = m + side * 0.31;
      flat(cx - 0.21, cx + 0.21, 0.30, 1.05, 0.033);
      flat(cx - 0.21, cx + 0.21, 1.25, 2.52, 0.033);
    }
    gb.setColor(brass);
    for (const side of [-1, 1]) flat(m + side * 0.09 - 0.025, m + side * 0.09 + 0.025, 1.13, 1.21, 0.044);
    // Poutec a nadsvětlík (row = 0, nemění noční výlohy)
    gb.setColor(trim);
    box(l + 0.01, r - 0.01, 2.74, 2.86, 0.01, 0.055);
    gb.setColor(pane);
    flat(l + 0.05, r - 0.05, 2.86, 3.48, 0.028);
    gb.setColor(trim);
    flat(m - 0.025, m + 0.025, 2.86, 3.48, 0.040);
  };
  gb.setColor(groundStone);
  // Plán začíná na opačném konci hrany než osa průčelí. Nechat volné i ostění.
  // Obklad zůstává za tabulkami čísel (ShopSigns: d = 0,025 m).
  const ground = wallPieces(length, openings ?? []).filter(([, ,open]) => !open)
    .map(([a,b]) => [half-b+(b < length ? 0.16 : 0), half-a-(a > 0 ? 0.16 : 0)]);
  for (const [left,right] of ground) flat(left, right, -0.5, 0.21*h, WIEHL_GROUND_DEPTH);
  gb.setColor(trim);
  flat(-half, half, 0.21*h, 0.44*h, 0.025);
  for (const y of [0.21, 0.44, 0.81, 0.975]) box(-half, half, y*h-0.13, y*h+0.06, 0, 0.24);
  gb.setColor(stone);
  for (let row = 1; row < 12; row++) {
    const y = h*(0.21 + row*0.019);
    flat(-half, half, y, y+0.033, 0.042);
  }
  for (const [lo, hi] of wiehlShopSpans(length, i, openings)) {
    window((lo + hi) / 2, 0.15, (hi - lo) / 2, 0.19 * h, 0.075);
  }
  /** Balkon nad římsou: deska na dvou krakorcích a zábradlí, železná mříž nebo kamenné kuželky. */
  const balcony = (w: number, y: number, depth: number, iron: boolean) => {
    gb.setColor(trim);
    box(-w, w, y-0.16, y, 0, depth);
    for (const s of [-1, 1]) box(s*(w-0.35)-0.12, s*(w-0.35)+0.12, y-0.55, y-0.16, 0, depth*0.6);
    gb.setColor(iron ? metal : trim);
    const post = iron ? 0.018 : 0.055, step = iron ? 0.17 : 0.3, count = Math.floor((2*w-0.1) / step);
    for (let k = 0; k <= count; k++) {
      const s = -w+0.05 + k*(2*w-0.1)/count;
      flat(s-post, s+post, y, y+0.9, depth-0.03);
    }
    box(-w, w, y+0.9, y+0.98, depth-0.08, depth);
    for (const s of [-1, 1]) box(s*w-0.04, s*w+0.04, y+0.9, y+0.98, 0, depth-0.08);
    if (iron) flat(-w, w, y+0.42, y+0.47, depth-0.02);
  };
  /** Bosované nároží od patra po korunní římsu: střídavě delší a kratší kvádry. */
  const quoins = (side: -1 | 1) => {
    gb.setColor(trim);
    const from = 0.44*h+0.08, rows = Math.floor((0.975*h-0.15 - from) / 0.42), step = (0.975*h-0.15 - from) / rows;
    for (let k = 0; k < rows; k++) {
      const s = side*(half - (k % 2 ? 0.5 : 0.75));
      box(Math.min(s, side*half), Math.max(s, side*half), from+k*step, from+(k+1)*step-0.05, 0, 0.07);
    }
  };
  // Krátké křídlo do Vodičkovy hned za rohem má jedinou osu: balkon s mříží nad přízemím, dvě patra s trojdílným oknem
  // mezi malbami, ve 4. patře okno s kamenným balkonem a po obou stranách bosáž (fotografie Wikimedia Commons).
  const narrow = i === 2;
  if (narrow) {
    window(0, 0.215*h, 1.35, 0.2*h, 0.08, true);
    balcony(1.95, 0.21*h+0.08, 0.8, true);
    for (const y of [0.47, 0.65]) {
      window(0, y*h, 1.15, 0.139*h, 0.06, false, false); // trojdílné: místo středové dvě příčky
      gb.setColor(stone);
      for (const side of [-1, 1]) flat(side*0.42-0.04, side*0.42+0.04, y*h+0.12, y*h+0.139*h-0.16, 0.115);
      // Sgrafito tlumené hnědookrové: stejná barva jako příčky a okolní pole.
      for (const side of [-1, 1]) flat(Math.min(side*1.4, side*(half-0.9)), Math.max(side*1.4, side*(half-0.9)), y*h-0.1, (y+0.139)*h+0.1, 0.024);
    }
    window(0, 0.82*h, 0.75, 0.135*h, 0.06);
    balcony(1.3, 0.81*h+0.07, 0.6, false);
    quoins(-1); quoins(1);
  }
  if (square) quoins(1);
  for (let j = 0; !narrow && j < n; j++) {
    const x = -half + bay*(j+0.5);
    const oriel = square && j === n-1;
    window(x, 0.23*h, 0.43*bay, 0.18*h, 0.08, square && j > 0);
    gb.setColor(j % 2 ? stone : ochre);
    flat(x-0.475*bay, x-0.33*bay, 0.455*h, 0.795*h, 0.024);
    if (oriel) {
      gb.setColor(trim);
      box(x-1.6,x+1.6,0.44*h,0.81*h,0,1.08);
      gb.setColor(terracotta);
      const peak: P = [x,0.86*h,0];
      quad([x-1.7,0.81*h,1.18],[x+1.7,0.81*h,1.18],peak,peak,[0,1,1]);
      for (const side of [-1,1]) {
        const s = x+side*1.7;
        quad([s,0.81*h,0],[s,0.81*h,1.18],peak,peak,[side,1,0]);
      }
    }
    for (const y of [0.47, 0.65]) {
      if (oriel) for (const side of [-1,1]) window(x+side*0.68, y*h, 0.68, 0.146*h, 1.105, true);
      else window(x, y*h, 0.27*bay, 0.139*h, 0.06);
    }
    for (const side of [-1,1]) window(x+side*bay*0.24, 0.83*h, 0.17*bay, 0.122*h, 0.06);
  }
  if (i === WIEHL_DOOR_EDGE) door(WIEHL_DOOR[0], WIEHL_DOOR[1]);
}

// Štíty a lucerna jsou nasazené na stávajícím sedle, bez další střešní desky.
// Nárožní štít leží uprostřed krátkého nárožního křídla do Vodičkovy (i = 4, hrana 2).
export function wiehlRoof(gb: PortalMesh, p: ArrayLike<number>, eave: number, tile?: [number, number]) {
  const mesh: PortalMesh = tile ? {
    setColor: c => gb.setColor(c), tri: (a,b,c) => gb.tri(a,b,c),
    vert: (x,y,z,nx,ny,nz) => gb.vert(x,y,z,nx,ny,nz,...tile,1),
  } : gb;
  for (const i of WIEHL_GABLE_EDGES) {
    const { flat, box, block, quad, lathe, half } = front(mesh, eave, p, i);
    for (const { centre, width, hs } of wiehlGableSpecs(i, 2 * half)) {
      const x = centre - half;
      const { u, u2, u3, y1, y2, y3, yArch, rArch, topLod1 } = wiehlGableProfile(width, hs);
      const [d1, d2] = wiehlGableDepths(i);
      const rIn = rArch * 0.56;
      const backWall = (s0: number, s1: number, y0: number, yTop: number, d: number) =>
        quad([s0, y0, d], [s1, y0, d], [s1, yTop, d], [s0, yTop, d], [0, 0, -1]);
      gb.setColor(gableTrim);
      if (tile) {
        block(x - u, x + u, 0, y1, d1, 0.08);
        block(x - u2, x + u2, y1, y2, d2, 0.08);
        block(x - u3, x + u3, y2, y3, d2, 0.08);
        if (i === 4) {
          backWall(x - u, x + u, 0, y1, d1);
          backWall(x - u2, x + u2, y1, y2, d2);
          backWall(x - u3, x + u3, y2, y3, d2);
        }
        const peak: P = [x, topLod1, 0.08];
        quad([x - u3, y3, 0.08], [x + u3, y3, 0.08], peak, peak, [0, 0, 1]);
        continue;
      }
      // 1. patro štítu se spodní římsou, pilastry a vlysem
      box(x - u, x + u, 0, y1, d1, 0.08, false);
      if (i === 4) backWall(x - u, x + u, 0, y1, d1);
      gb.setColor(gableTrim);
      box(x - u - 0.12, x + u + 0.12, -0.02, 0.14, 0.04, 0.24);
      gb.setColor(gableField);
      flat(x - u * 0.84, x + u * 0.84, 0.28 * hs, y1 - 0.22 * hs, 0.105);
      gb.setColor(gableTrim);
      for (const s of [-0.90, -0.40, 0.40, 0.90]) flat(x + u * s - 0.13, x + u * s + 0.13, 0.14, y1, 0.13);
      // Volutová křídla a nárožní pilířky s měděnými špicemi
      for (const side of [-1, 1]) {
        const sx0 = x + side * u2, sx1 = x + side * u * 0.90, sxm = (sx0 + sx1) / 2;
        const ym = y1 + 0.52 * hs;
        for (const d of [0.08, -0.18]) {
          quad([sx0, y1, d], [sx1, y1, d], [sx0, y1 + 1.15 * hs, d], [sx0, y1 + 1.15 * hs, d], [0, 0, d > 0 ? 1 : -1]);
        }
        quad([sx1, y1, -0.18], [sx1, y1, 0.08], [sxm, ym, 0.08], [sxm, ym, -0.18], [side, 1, 0]);
        quad([sxm, ym, -0.18], [sxm, ym, 0.08], [sx0, y1 + 1.15 * hs, 0.08], [sx0, y1 + 1.15 * hs, -0.18], [side, 1, 0]);
        gb.setColor(gableTrim);
        box(x + side * u * 0.90 - 0.18, x + side * u * 0.90 + 0.18, y1, y1 + 0.48 * hs, -0.26, 0.10);
        gb.setColor(green);
        lathe(x + side * u * 0.90, -0.08, [[0.19, y1 + 0.48 * hs], [0.06, y1 + 0.92 * hs], [0, y1 + 1.18 * hs]], 4);
        gb.setColor(gableTrim);
      }
      // 2. patro s párem podkrovních oken a římsou
      box(x - u2, x + u2, y1, y2, d2, 0.08, false);
      if (i === 4) backWall(x - u2, x + u2, y1, y2, d2);
      gb.setColor(gableTrim);
      box(x - u2 - 0.14, x + u2 + 0.14, y1 - 0.06, y1 + 0.11, 0, 0.24);
      gb.setColor(gableField);
      flat(x - u2 * 0.86, x + u2 * 0.86, y1 + 0.20 * hs, y2 - 0.22 * hs, 0.105);
      gb.setColor(gableTrim);
      for (const side of [-1, 1]) flat(x + side * u2 * 0.86 - 0.11, x + side * u2 * 0.86 + 0.11, y1 + 0.11, y2 - 0.08, 0.135);
      gb.setColor(pane);
      for (const side of [-1, 1]) flat(x + side * 0.36 - 0.27, x + side * 0.36 + 0.27, y1 + 0.42 * hs, y2 - 0.62 * hs, 0.125);
      gb.setColor(gableTrim);
      flat(x - 0.05, x + 0.05, y1 + 0.42 * hs, y2 - 0.62 * hs, 0.135);
      gb.setColor(gableTrim);
      box(x - u2 - 0.14, x + u2 + 0.14, y2 - 0.10, y2 + 0.09, 0, 0.24);
      gb.setColor(gableLip);
      box(x - u2 - 0.14, x + u2 + 0.14, y2 + 0.09, y2 + 0.17, 0.06, 0.27);
      // 3. patro se šikmými boky a římsou
      gb.setColor(gableTrim);
      box(x - u3, x + u3, y2 + 0.10, y3, d2, 0.08, false);
      if (i === 4) backWall(x - u3, x + u3, y2 + 0.10, y3, d2);
      for (const side of [-1, 1]) {
        const ax0 = x + side * u3, ax1 = x + side * u2 * 0.88;
        for (const d of [0.08, -0.14]) {
          quad([ax0, y2 + 0.10, d], [ax1, y2 + 0.10, d], [ax0, y2 + 0.80 * hs, d], [ax0, y2 + 0.80 * hs, d], [0, 0, d > 0 ? 1 : -1]);
        }
        quad([ax1, y2 + 0.10, -0.14], [ax1, y2 + 0.10, 0.08], [ax0, y2 + 0.80 * hs, 0.08], [ax0, y2 + 0.80 * hs, -0.14], [side, 1, 0]);
      }
      gb.setColor(gableField);
      flat(x - u3 * 0.78, x + u3 * 0.78, y2 + 0.26 * hs, y3 - 0.18 * hs, 0.105);
      gb.setColor(gableTrim);
      box(x - u3 - 0.10, x + u3 + 0.10, y3 - 0.08, y3 + 0.08, 0, 0.22);
      // Půlkruhový tympanon a vrcholová měděná špice
      gb.setColor(gableTrim);
      for (let k = 0; k < 8; k++) {
        const a0 = k * Math.PI / 8, a1 = (k + 1) * Math.PI / 8;
        const p0: P = [x + rArch * Math.cos(a0), yArch + rArch * Math.sin(a0), 0.08];
        const p1: P = [x + rArch * Math.cos(a1), yArch + rArch * Math.sin(a1), 0.08];
        quad([x, yArch, 0.08], p0, p1, p1, [0, 0, 1]);
        quad([x, yArch, -0.18], [p0[0], p0[1], -0.18], [p1[0], p1[1], -0.18], [p1[0], p1[1], -0.18], [0, 0, -1]);
        quad([p0[0], p0[1], -0.18], p0, p1, [p1[0], p1[1], -0.18], [(Math.cos(a0) + Math.cos(a1)) / 2, (Math.sin(a0) + Math.sin(a1)) / 2, 0]);
      }
      gb.setColor(gableField);
      for (let k = 0; k < 6; k++) {
        const a0 = k * Math.PI / 6, a1 = (k + 1) * Math.PI / 6;
        const p1: P = [x + rIn * Math.cos(a1), yArch + rIn * Math.sin(a1), 0.105];
        quad([x, yArch, 0.105], [x + rIn * Math.cos(a0), yArch + rIn * Math.sin(a0), 0.105], p1, p1, [0, 0, 1]);
      }
      gb.setColor(green);
      // Širší a mírnější špice drží sklon do 82° (stejně jako hlavní lucerna 81,25°).
      lathe(x, -0.05, [[0.20, yArch + rArch - 0.06], [0.08, yArch + rArch + 0.34 * hs], [0, yArch + rArch + 0.56 * hs]], 4);
    }
    if (i !== 4) {
      const dormers = i === 6 ? [-half * 0.62, half * 0.62] : [-6.72, 1.28];
      for (const x of dormers) {
        gb.setColor(trim);
        (tile ? block : box)(x-0.95,x+0.95,0.2,3.1,-3.3,-0.36);
        gb.setColor(pane);
        flat(x-0.65,x+0.65,0.8,2.8,-0.32);
        gb.setColor(green);
        lathe(x,-1.34,[[1.42,3.1],[0.43,3.85],[0,4.7]],4);
      }
    }
    if (i !== 6) continue;
    gb.setColor(metal);
    const x = -0.35, d = -5.15;
    if (tile) {
      // V LOD1 bez drobného zaškrcení kupole (0,91; 11,9): −12 trojúhelníků vyváží +6 horních ploch štítu i = 4 (celkem 259 vs 265).
      lathe(x,d,[[1.25,0],[1.25,7.6],[1.72,8.2],[0.92,8.2],[0.92,10.5],[1.44,10.5],[1.44,11.45],[1.13,12.34],[0,15]],6);
      continue;
    }
    lathe(x,d,[[1.25,0],[1.25,7.6],[1.72,7.95],[1.72,8.2],[0,8.2]],8);
    for (let j = 0; j < 8; j++) {
      const a = j*Math.PI/4;
      lathe(x+1.28*Math.cos(a),d+1.28*Math.sin(a),[[0.13,8.2],[0.13,10.5]],4);
    }
    lathe(x,d,[[0,10.5],[1.44,10.5],[1.44,11.45],[1.06,11.63],[0.91,11.9],[1.13,12.34],[1,12.8],[0.33,13.55],[0.1,14.4],[0,15]],8);
    gb.setColor(shadow);
    lathe(x,d,[[1.48,10.48],[1.48,10.62]],8);
  }
}
