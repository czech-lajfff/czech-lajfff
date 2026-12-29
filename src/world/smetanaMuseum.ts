// Muzeum Bedřicha Smetany (býv. Staroměstské mlýny, Novotného lávka 201/1; OSM way/30619188, část way/511476569).
// Arch. Antonín Wiehl (1883–1884, † 1910), sgrafita podle návrhů Mikoláše Alše († 1913) a Františka Ženíška († 1916);
// volné dílo. Podklady a rozměry podle fotografií Wikimedia Commons (CC BY-SA 4.0):
// - File:Czech-2013-Prague-View from Charles Bridge of Smetana Museum & Water Tower.jpg (Godot13)
// - File:Museo Bedřich Smetana, Praga, República Checa, 2022-07-02, DD 222.jpg (Diego Delso)
// Do barevných polí přidává Ultra vlastní kresbu (ultra/smetanaSgraffito.ts).
// Hlavní střecha (sedlová terakota) i kolize zůstávají ze stávajícího obrysu části way/511476569.
import { Color } from 'three';
import { bayCount, snapFacade } from './facade';
import { MODEL_PANE } from './shopRooms';
import { portalParts, type P, type PortalMesh } from './portalParts';

export const SMETANA = 511476569;
/** Terakotová krytina strmé sedlové střechy podle fotografií z Karlova mostu. */
export const SMETANA_ROOF = '#9e4a32';
/** Výškové členění průčelí v poměru k výšce okapu nad patou (`h = eave - base`). */
export const SMETANA_LEVELS = { plinth: 0.16, f1: 0.44, f2: 0.75, cornice: 0.98 } as const;

const stonePlinth = new Color('#b5aea0');
const plinthBand = new Color('#958e80');
const ochre = new Color('#e0cea2');
const ochreBand = new Color('#bba57c');
const friezeBase = new Color('#e6e3da');
const trim = new Color('#ebe3ce');
const sgraffito = new Color('#d4d1c9');
const sgraffitoWarm = new Color('#cbb99c');
const friezeField = new Color('#dfddd6');
const friezeFrame = new Color('#b6b2a8');
const recess = new Color('#6a5f52');
const pane = new Color('#364045');
const roofTile = new Color(SMETANA_ROOF);
const finialCap = new Color('#8f887d');

/** Okrajový rámec hrany `i` obrysu `p` (CCW: vnější normála míří doprava od `p[i] → p[i+1]`). */
const edgeFrame = (mesh: PortalMesh, base: number, p: ArrayLike<number>, i: number) => {
  const n = p.length / 2, j = (i + 1) % n;
  return portalParts(mesh, base, [p[i * 2], p[i * 2 + 1]], [p[j * 2], p[j * 2 + 1]]);
};

/**
 * Novorenesanční průčelí Muzea Bedřicha Smetany na čtyřech hranách části way/511476569:
 * - hrana 0 (východ, 32,2 m): Novotného lávka / nádvoří
 * - hrana 1 (sever, 11,4 m): čelo ke Karlovu mostu s velkým figurálním pásem sgrafita a bosáží
 * - hrana 2 (západ, 32,0 m): hlavní říční průčelí (4 oblouková okna, tříoblouková lodžie, 6 oken ve vlysu)
 * - hrana 3 (jih, 11,3 m): jižní štítové čelo k jezu
 * Noční okna používají stejný kód `MODEL_PANE` jako okolní domy.
 */
export function smetanaFront(gb: PortalMesh, base: number, p: ArrayLike<number>, i: number, eave: number): void {
  const n = p.length / 2, j = (i + 1) % n;
  const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
  const length = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / length, dz = (bz - az) / length;
  const len = snapFacade(length);
  let row = 0, column = 0;
  // Zachovat značku průchodu kvůli lampám. Záporné z odliší omítku od
  // kamene portálů, z i w zůstávají uvnitř tolerance 0,5 ve všech kvalitách.
  let panel: { left: number; bottom: number; width: number; height: number; offset: number; repeats: number } | undefined;
  const { flat, box, quad, half } = portalParts({
    setColor: c => gb.setColor(c),
    tri: (a, b, c) => gb.tri(a, b, c),
    vert(x, y, z, nx, ny, nz, ...extra) {
      if (panel) {
        const s = (x - ax) * dx + (z - az) * dz - length / 2;
        const u = (s - panel.left) / panel.width;
        const v = (y - base - panel.bottom) / panel.height;
        return gb.vert(x, y, z, nx, ny, nz, extra[0], extra[1],
          panel.offset < 0 ? -0.1 : -0.2 - 0.04 * panel.repeats * u, panel.offset < 0 ? 0 : panel.offset + 0.2 * v);
      }
      if (!row) return gb.vert(x, y, z, nx, ny, nz, ...extra);
      const u = ((x - ax) * dx + (z - az) * dz) / length;
      return gb.vert(x, y, z, nx, ny, nz, column, -row, MODEL_PANE, len + u * 0);
    },
  }, base, [ax, az], [bx, bz]);

  // Záporný počet polí znamená čistou omítku, nula výjev na čele, kladný počet opakování kolem oken.
  const plaster = (left: number, right: number, bottom: number, top: number, depth: number, bays = -1) => {
    panel = { left, bottom, width: right - left, height: top - bottom, repeats: Math.max(1, bays), offset: bays < 0 ? -1 : bays ? 0 : 0.2 };
    flat(left, right, bottom, top, depth);
    panel = undefined;
  };

  const h = Math.max(10, eave - base);
  const yP = h * SMETANA_LEVELS.plinth;
  const y1 = h * SMETANA_LEVELS.f1;
  const y2 = h * SMETANA_LEVELS.f2;
  const yC = h * SMETANA_LEVELS.cornice;

  /** Okno v kamenném ostění (s půlkruhovým záklenkem nebo rovné), sklo nese kód pro noční svícení. */
  const win = (cx: number, y0: number, w: number, wh: number, d: number, arch = false, mullion = true) => {
    const hw = w / 2;
    const drawShape = (rw: number, down: number, topCut: number, z: number, color: Color) => {
      gb.setColor(color);
      const top = y0 + wh - (arch ? rw : topCut);
      if (top > y0 + down) flat(cx - rw, cx + rw, y0 + down, top, z);
      if (!arch) return;
      const at = (a: number): P => [cx + rw * Math.cos(a), top + rw * Math.sin(a), z];
      const segs = 8;
      for (let k = 0; k < segs; k++) {
        const p1 = at(((k + 1) * Math.PI) / segs);
        quad([cx, top, z], at((k * Math.PI) / segs), p1, p1, [0, 0, 1]);
      }
    };
    drawShape(hw + 0.14, 0, 0, d, trim);
    row = 2 + Math.round((y0 / h) * 10);
    column = Math.round(((cx + half) / length) * Math.max(1, bayCount(len)) * 10);
    drawShape(hw, 0.12, 0.12, d + 0.055, pane);
    row = 0;
    gb.setColor(trim);
    flat(cx - hw - 0.18, cx + hw + 0.18, y0 - 0.12, y0 + 0.04, d + 0.09);
    if (mullion) {
      flat(cx - 0.045, cx + 0.045, y0 + 0.1, y0 + wh - 0.16, d + 0.105);
      flat(cx - hw, cx + hw, y0 + wh * 0.64, y0 + wh * 0.64 + 0.075, d + 0.095);
    }
  };

  /** Rustikovaná bosáž (vodorovné pásy v omítce). */
  const bands = (s0: number, s1: number, y0: number, y1b: number, step: number, color: Color) => {
    gb.setColor(color);
    for (let y = y0 + step; y < y1b - 0.12; y += step) flat(s0, s1, y, y + 0.06, 0.045);
  };

  /** Nárožní bosáž (střídavě širší a užší kvádry). */
  const quoins = (side: -1 | 1, y0: number, y1q: number, d = 0.09) => {
    gb.setColor(trim);
    const rows = Math.max(2, Math.floor((y1q - y0) / 0.52)), step = (y1q - y0) / rows;
    for (let k = 0; k < rows; k++) {
      const w = k % 2 ? 0.45 : 0.68;
      const a = side < 0 ? -half : half - w, b = side < 0 ? -half + w : half;
      flat(a, b, y0 + k * step, y0 + (k + 1) * step - 0.06, d);
    }
  };

  // Kamenné podnoží od paty zdi (3 m pod terénem) až pod hladinu Vltavy.
  gb.setColor(stonePlinth);
  flat(-half, half, -3, yP, 0.02);
  bands(-half, half, -0.2, yP, 0.58, plinthBand);

  // Hlavní zdivo pater: přízemí a 1. patro teplý okr, 2. patro světlejší pás sgrafita.
  gb.setColor(ochre);
  plaster(-half, half, yP, y2, 0.01);
  gb.setColor(friezeBase);
  plaster(-half, half, y2, h, 0.01);

  // Kordonové a korunní římsy po celém obvodu.
  gb.setColor(trim);
  box(-half - 0.06, half + 0.06, yP - 0.14, yP + 0.1, 0, 0.22);
  box(-half - 0.06, half + 0.06, y1 - 0.16, y1 + 0.1, 0, 0.24);
  box(-half - 0.08, half + 0.08, y2 - 0.22, y2 + 0.1, 0, 0.34);
  box(-half - 0.1, half + 0.1, yC - 0.22, h + 0.06, 0, 0.42);
  gb.setColor(ochreBand);
  flat(-half, half, y2 - 0.42, y2 - 0.22, 0.06);
  flat(-half, half, yC - 0.42, yC - 0.22, 0.06);

  if (i === 2) {
    // Hlavní říční průčelí (západ, 32,0 m): nárožní rizality, 5 obloukových oken, tříoblouková lodžie, 6 oken ve vlysu.
    bands(-half, half, yP + 0.12, y1 - 0.16, 0.48, ochreBand);
    const wing = 5.4;
    for (const side of [-1, 1] as const) {
      const c = side * (half - wing / 2);
      // Nárožní rustikované pilastry a tmavé pole sgrafit v 1. patře.
      gb.setColor(sgraffitoWarm);
      plaster(side < 0 ? -half + 0.55 : half - wing + 0.4, side < 0 ? -half + wing - 0.4 : half - 0.55, y1 + 0.18, y2 - 0.44, 0.045);
      quoins(side, y1 + 0.12, y2 - 0.24, 0.085);
      win(c, y1 + 0.9, 1.35, (y2 - y1) * 0.58, 0.09);
      // 2. patro nároží: okno v pásu sgrafita.
      gb.setColor(sgraffito);
      plaster(side < 0 ? -half + 0.45 : half - wing + 0.35, side < 0 ? -half + wing - 0.35 : half - 0.45, y2 + 0.22, yC - 0.44, 0.045, 1);
      win(c, y2 + 0.55, 1.25, (yC - y2) * 0.62, 0.095);
    }

    // Středová část: přízemí s 5 obloukovými okny (podle fotografií).
    const inner = half - wing;
    for (let k = 0; k < 5; k++) {
      const cx = -inner + ((k + 0.5) / 5) * (2 * inner);
      win(cx, yP + 0.72, 1.48, (y1 - yP) * 0.7, 0.075, true, true);
    }

    // 1. patro: ikonická tříoblouková renesanční lodžie (hluboký stín + 3 oblouky + sloupy + balustráda).
    const logW = 5.4;
    gb.setColor(recess);
    flat(-logW, logW, y1 + 0.12, y2 - 0.44, 0.04);
    gb.setColor(ochre);
    // Spodní parapet / balustráda lodžie.
    box(-logW - 0.2, logW + 0.2, y1 + 0.1, y1 + 1.05, 0.04, 0.26);
    gb.setColor(trim);
    for (let k = -6; k <= 6; k++) flat(k * 0.8 - 0.07, k * 0.8 + 0.07, y1 + 0.22, y1 + 0.94, 0.28);
    // Pilíře a 3 půlkruhové oblouky nad lodžií.
    const archSpan = (2 * logW) / 3, springY = y2 - 1.95;
    gb.setColor(trim);
    for (let k = 0; k <= 3; k++) {
      const px = -logW + k * archSpan;
      box(px - 0.24, px + 0.24, y1 + 1.05, springY + 0.15, 0.06, 0.3);
    }
    for (let k = 0; k < 3; k++) {
      const cx = -logW + (k + 0.5) * archSpan, rIn = archSpan * 0.42, rOut = rIn + 0.32;
      for (let s = 0; s < 6; s++) {
        const a0 = (s * Math.PI) / 6, a1 = ((s + 1) * Math.PI) / 6;
        const p0: P = [cx + rIn * Math.cos(a0), springY + rIn * Math.sin(a0), 0.28];
        const p1: P = [cx + rIn * Math.cos(a1), springY + rIn * Math.sin(a1), 0.28];
        const q0: P = [cx + rOut * Math.cos(a0), springY + rOut * Math.sin(a0), 0.28];
        const q1: P = [cx + rOut * Math.cos(a1), springY + rOut * Math.sin(a1), 0.28];
        quad(p0, p1, q1, q0, [0, 0, 1]);
      }
      // Výplň nad obloukem po římsu 2. patra.
      gb.setColor(ochre);
      flat(cx - archSpan / 2, cx + archSpan / 2, springY + rOut * 0.88, y2 - 0.42, 0.22);
      gb.setColor(trim);
    }
    // Boční pole 1. patra vedle lodžie (po jednom okně).
    for (const side of [-1, 1]) {
      const bx = side * ((logW + inner) / 2);
      gb.setColor(sgraffitoWarm);
      plaster(Math.min(side * (logW + 0.45), side * (inner - 0.45)), Math.max(side * (logW + 0.45), side * (inner - 0.45)), y1 + 0.18, y2 - 0.44, 0.045);
      win(bx, y1 + 0.9, 1.35, (y2 - y1) * 0.58, 0.09);
    }

    // 2. patro střed: 4 okna střídaná s poli světlého šedobílého sgrafita s jemným členěním.
    gb.setColor(sgraffito);
    plaster(-inner + 0.25, inner - 0.25, y2 + 0.22, yC - 0.44, 0.045, 4);
    gb.setColor(friezeFrame);
    flat(-inner + 0.3, inner - 0.3, y2 + 0.46, y2 + 0.54, 0.06);
    flat(-inner + 0.3, inner - 0.3, yC - 0.76, yC - 0.68, 0.06);
    for (let k = 0; k < 4; k++) {
      const cx = -inner + ((k + 0.5) / 4) * (2 * inner);
      win(cx, y2 + 0.55, 1.25, (yC - y2) * 0.62, 0.095);
    }
    return;
  }

  if (i === 1) {
    // Severní čelo ke Karlovu mostu (11,4 m): sgrafitová stěna, 1 okno v 1. patře, velký pás sgrafita ve 2. patře.
    bands(-half, half, yP + 0.12, y1 - 0.16, 0.48, ochreBand);
    quoins(-1, y1 + 0.12, y2 - 0.24, 0.085);
    quoins(1, y1 + 0.12, y2 - 0.24, 0.085);
    gb.setColor(sgraffitoWarm);
    plaster(-half + 0.75, half - 0.75, y1 + 0.2, y2 - 0.44, 0.045);
    win(0, y1 + 0.9, 1.5, (y2 - y1) * 0.58, 0.095);
    // Velké horizontální pole sgrafita (zjednodušený klidný reliéfní tón, bez textu/loga).
    gb.setColor(sgraffito);
    flat(-half + 0.45, half - 0.45, y2 + 0.22, yC - 0.44, 0.045);
    gb.setColor(trim);
    box(-3.2, 3.2, y2 + 0.45, yC - 0.62, 0.045, 0.11);
    gb.setColor(friezeField);
    plaster(-3.0, 3.0, y2 + 0.62, yC - 0.78, 0.14, 0);
    gb.setColor(friezeFrame);
    flat(-2.85, 2.85, y2 + 0.76, y2 + 0.84, 0.155);
    flat(-2.85, 2.85, yC - 1.0, yC - 0.92, 0.155);
    for (const side of [-1, 1]) win(side * 4.25, y2 + 0.55, 1.05, (yC - y2) * 0.62, 0.095, false, false);
    return;
  }

  if (i === 3) {
    // Jižní štítové čelo (11,3 m): klidné členění se středovou osou a bosáží.
    bands(-half, half, yP + 0.12, y1 - 0.16, 0.48, ochreBand);
    quoins(-1, y1 + 0.12, y2 - 0.24, 0.085);
    quoins(1, y1 + 0.12, y2 - 0.24, 0.085);
    gb.setColor(sgraffitoWarm);
    plaster(-half + 0.75, half - 0.75, y1 + 0.2, y2 - 0.44, 0.045);
    win(0, y1 + 0.9, 1.45, (y2 - y1) * 0.58, 0.09);
    gb.setColor(sgraffito);
    plaster(-half + 0.45, half - 0.45, y2 + 0.22, yC - 0.44, 0.045, 2);
    win(0, y2 + 0.55, 1.25, (yC - y2) * 0.62, 0.095);
    return;
  }

  // Východní strana (hrana 0, Novotného lávka): rytmické okenní osy nad nízkou přístavbou.
  bands(-half, half, yP + 0.12, y1 - 0.16, 0.52, ochreBand);
  gb.setColor(sgraffito);
  plaster(-half + 0.45, half - 0.45, y2 + 0.22, yC - 0.44, 0.045, 6);
  for (let k = 0; k < 6; k++) {
    const cx = -half + ((k + 0.5) / 6) * length;
    win(cx, y1 + 0.9, 1.3, (y2 - y1) * 0.58, 0.085);
    win(cx, y2 + 0.55, 1.2, (yC - y2) * 0.62, 0.09);
  }
}

/**
 * Vysoké novorenesanční stupňovité/volutové štíty Muzea Bedřicha Smetany na stávajícím sedle střechy.
 * Tenká štítová zeď (`d ∈ [-0.45, +0.12]`) s explicitní zadní stěnou neproniká protější rovinou krytiny.
 * Při `tile` (LOD1) se kreslí jen jednoduchá silueta.
 */
export function smetanaRoof(gb: PortalMesh, p: ArrayLike<number>, eave: number, tile?: [number, number]): void {
  const mesh: PortalMesh = tile ? {
    setColor: c => gb.setColor(c),
    tri: (a, b, c) => gb.tri(a, b, c),
    vert: (x, y, z, nx, ny, nz) => gb.vert(x, y, z, nx, ny, nz, ...tile, 1),
  } : gb;

  const drawGable = (i: number, cx: number, width: number, height: number, small = false) => {
    const { flat, box, quad, half } = edgeFrame(mesh, eave, p, i);
    const u = width / 2, u2 = u * 0.58, y1 = height * 0.48, y2 = height * 0.86;
    const dBack = -0.45, dFront = 0.12;
    const back = (s0: number, s1: number, ya: number, yb: number) =>
      quad([cx + s0, ya, dBack], [cx + s1, ya, dBack], [cx + s1, yb, dBack], [cx + s0, yb, dBack], [0, 0, -1]);

    if (tile) {
      gb.setColor(ochre);
      box(cx - u, cx + u, 0, y1, dBack, dFront, false);
      back(-u, u, 0, y1);
      box(cx - u2, cx + u2, y1, y2, dBack, dFront, false);
      back(-u2, u2, y1, y2);
      const peak: P = [cx, height, dFront], peakB: P = [cx, height, dBack];
      quad([cx - u2, y2, dFront], [cx + u2, y2, dFront], peak, peak, [0, 0, 1]);
      quad([cx - u2, y2, dBack], [cx + u2, y2, dBack], peakB, peakB, [0, 0, -1]);
      void half;
      return;
    }

    // Spodní patro štítu se sgrafitovým polem a římsou.
    gb.setColor(ochre);
    box(cx - u, cx + u, -0.04, y1, dBack, dFront, false);
    back(-u, u, -0.04, y1);
    gb.setColor(sgraffito);
    flat(cx - u * 0.86, cx + u * 0.86, 0.35, y1 - 0.25, dFront + 0.05);
    gb.setColor(trim);
    box(cx - u - 0.14, cx + u + 0.14, y1 - 0.14, y1 + 0.08, dBack - 0.04, dFront + 0.14);
    // Pilastry v dolním patře štítu.
    for (const s of [-0.9, -0.35, 0.35, 0.9]) flat(cx + u * s - 0.11, cx + u * s + 0.11, 0.06, y1 - 0.14, dFront + 0.085);

    // Šikmá volutová křídla po stranách horního patra.
    gb.setColor(trim);
    for (const side of [-1, 1]) {
      const s0 = cx + side * u2, s1 = cx + side * u * 0.94;
      quad([s0, y1, dFront], [s1, y1, dFront], [s0, y2 * 0.82, dFront], [s0, y2 * 0.82, dFront], [0, 0, 1]);
      quad([s0, y1, dBack], [s1, y1, dBack], [s0, y2 * 0.82, dBack], [s0, y2 * 0.82, dBack], [0, 0, -1]);
      quad([s1, y1, dBack], [s1, y1, dFront], [s0, y2 * 0.82, dFront], [s0, y2 * 0.82, dBack], [side, 1, 0]);
    }

    // Horní patro štítu se sgrafitovým polem (u většího štítu okno) a segmentovým zakončením.
    gb.setColor(ochre);
    box(cx - u2, cx + u2, y1 + 0.04, y2, dBack, dFront, false);
    back(-u2, u2, y1 + 0.04, y2);
    gb.setColor(sgraffito);
    flat(cx - u2 * 0.8, cx + u2 * 0.8, y1 + 0.25, y2 - 0.22, dFront + 0.05);
    if (!small) {
      gb.setColor(trim);
      flat(cx - 0.52, cx + 0.52, y1 + 0.45, y2 - 0.36, dFront + 0.085);
      gb.setColor(pane);
      flat(cx - 0.38, cx + 0.38, y1 + 0.56, y2 - 0.48, dFront + 0.125);
    }
    gb.setColor(trim);
    box(cx - u2 - 0.12, cx + u2 + 0.12, y2 - 0.1, y2 + 0.1, dBack - 0.04, dFront + 0.14);

    // Obloukový tympanon a drobné obeliskové špice po stranách i na vrcholu.
    const r = u2 * 0.72;
    for (let k = 0; k < 6; k++) {
      const a0 = (k * Math.PI) / 6, a1 = ((k + 1) * Math.PI) / 6;
      const q0: P = [cx + r * Math.cos(a0), y2 + 0.08 + r * Math.sin(a0) * 0.55, dFront];
      const q1: P = [cx + r * Math.cos(a1), y2 + 0.08 + r * Math.sin(a1) * 0.55, dFront];
      quad([cx, y2 + 0.08, dFront], q0, q1, q1, [0, 0, 1]);
      quad([cx, y2 + 0.08, dBack], [q0[0], q0[1], dBack], [q1[0], q1[1], dBack], [q1[0], q1[1], dBack], [0, 0, -1]);
      quad([q0[0], q0[1], dBack], q0, q1, [q1[0], q1[1], dBack], [Math.cos((a0 + a1) / 2), 1, 0]);
    }
    gb.setColor(finialCap);
    for (const [fx, fy, fh] of [[cx - u * 0.9, y1 + 0.08, 0.72], [cx + u * 0.9, y1 + 0.08, 0.72], [cx, y2 + 0.08 + r * 0.55, 0.65]] as const) {
      box(fx - 0.14, fx + 0.14, fy, fy + fh * 0.55, -0.22, 0.02);
      const tip: P = [fx, fy + fh, -0.1];
      quad([fx - 0.1, fy + fh * 0.55, 0.02], [fx + 0.1, fy + fh * 0.55, 0.02], tip, tip, [0, 0.5, 1]);
      quad([fx + 0.1, fy + fh * 0.55, -0.22], [fx - 0.1, fy + fh * 0.55, -0.22], tip, tip, [0, 0.5, -1]);
    }
    void roofTile;
  };

  // Severní čelo ke Karlovu mostu (hrana 1): monumentální štít.
  drawGable(1, 0, 10.6, 6.2, false);
  // Jižní štítové čelo (hrana 3).
  drawGable(3, 0, 9.2, 5.5, false);
  // Říční průčelí (hrana 2): hlavní středový štít a dva menší nárožní štítky.
  drawGable(2, 0, 7.6, 5.2, false);
  drawGable(2, -13.1, 4.2, 3.8, true);
  drawGable(2, 13.1, 4.2, 3.8, true);

  // Dvojice malých vikýřů na říčním svahu střechy mezi štíty (jen LOD0).
  if (tile) return;
  const { box, quad } = edgeFrame(mesh, eave, p, 2);
  for (const dx of [-6.8, 6.8]) {
    gb.setColor(trim);
    box(dx - 0.72, dx + 0.72, 0.3, 2.05, -2.5, -1.05);
    gb.setColor(pane);
    mesh.setColor(pane);
    const w0 = dx - 0.45, w1 = dx + 0.45;
    quad([w0, 0.55, -1.0], [w1, 0.55, -1.0], [w1, 1.85, -1.0], [w0, 1.85, -1.0], [0, 0, 1]);
    gb.setColor(roofTile);
    const peak: P = [dx, 2.75, -1.75];
    quad([dx - 0.85, 2.05, -0.92], [dx + 0.85, 2.05, -0.92], peak, peak, [0, 0.6, 1]);
  }
}
