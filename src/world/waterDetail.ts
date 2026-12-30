// Přibližná osa hlavního koryta od jižního okraje mapy přes meandr u Holešovic k Podbabě (x, z v metrech).
// Slouží jen k orientaci vlnek, ne k rozhodování, kde je voda nebo jak vysoko je hladina.
// Z obrysů OSM ve world/base.bin (© přispěvatelé OpenStreetMap, ODbL): cesta napříč maskou po 20 m
// s předností buněk dál od břehů, zjednodušená s odchylkou 65 m. Vedlejší ramena sdílejí směr hlavního.
const axis = [[-1318, 5876], [-1178, 5756], [-878, 5056], [-358, 3296], [-718, 1216],
  [-698, 56], [-578, -324], [-118, -684], [662, -784], [1082, -1044], [2022, -1124],
  [2362, -1284], [2682, -1584], [2802, -2164], [2642, -2524], [2182, -2844], [1462, -2864],
  [482, -2684], [-298, -3004], [-878, -2904], [-1338, -3004], [-1558, -3184],
  [-1778, -3744], [-1438, -4664], [-2078, -5424]];
const lengths = axis.slice(1).map(([x, z], i) => Math.hypot(x - axis[i][0], z - axis[i][1]));
const stations = [0];
for (const len of lengths) stations.push(stations[stations.length - 1] + len);

/** Podélná souřadnice roste po proudu; počítá se jen při vytvoření vrcholů hladiny. */
export function riverFlow(x: number, z: number): [number, number, number] {
  let nearest = Infinity, station = 0, east = 0, south = 0;
  lengths.forEach((len, i) => {
    const [ax, az] = axis[i], dx = (axis[i + 1][0] - ax) / len, dz = (axis[i + 1][1] - az) / len;
    const s = Math.min(len, Math.max(0, (x - ax) * dx + (z - az) * dz));
    const d = (x - ax - dx * s) ** 2 + (z - az - dz * s) ** 2;
    if (d < nearest) { nearest = d; station = stations[i] + s; east = dx; south = dz; }
  });
  return [station, east, south];
}

export type WaterSurvey = {
  floorAt(x: number, z: number): number; deckAt(x: number, z: number): number | null;
  shoreSurfaceAt?(x: number, z: number): number;
  stairDeckAt?(x: number, z: number, id: number): number | null;
  /** výška kreslených trojúhelníků terénu; na ní leží stojatá voda ve svahu */
  drawnHeightAt?(x: number, z: number): number;
  /** zeď, náplavka nebo obruba na břehu (island = břeh ostrova) */
  walledAt?(x: number, z: number, island: boolean): boolean;
  /** vzdálenost od řezu terénu u nábřežní zdi (quayCut.ts), před ním je záporná */
  quayAt?(x: number, z: number): number;
  /** lem u zdi s chybějícím terénem cesty nestáhnou */
  keepShoreAt?(x: number, z: number): boolean;
  /** ořez svahu, pod nímž terén chybí stejně jako před nábřežní zdí */
  cutAt?(x: number, z: number): boolean;
};
type Mask = { labels: Uint8Array; nx: number; nz: number; cell: number; bbox: { minX: number; minZ: number }; levels: Float32Array };

const NEAR = 2;
/** Rozšíří jedničky o `r` políček do čtverce (dva průchody po osách). */
function dilate(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const rows = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    if (!mask[j * width + i]) continue;
    rows.fill(1, j * width + Math.max(0, i - r), j * width + Math.min(width, i + r + 1));
  }
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    if (!rows[j * width + i]) continue;
    for (let y = Math.max(0, j - r); y < Math.min(height, j + r + 1); y++) out[y * width + i] = 1;
  }
  return out;
}

/** Statická dvoukanálová mapa: relativní mělčina a zakrytí oblohy mostovkou. Jen obdélník řeky,
 * jeden texel na 2 × 2 buňky masky (8 m); interpolaci na GPU zajistí lineární filtr. */
export function waterAtlas(mask?: Mask, survey?: WaterSurvey) {
  const empty = { width: 1, height: 1, data: new Uint8Array(2), x: 0, z: 0, cell: 1 };
  if (!mask || !survey) return empty;
  const { labels, nx, nz } = mask;
  let left = nx, right = -1, top = nz, bottom = -1;
  // bloky 2 × 2 s vodou; obdélník řeky je z velké části souš, kterou shader nikdy nečte
  const tw = Math.ceil(nx / 2), th = Math.ceil(nz / 2), wet = new Uint8Array(tw * th);
  for (let j = 0; j < nz; j += 2) for (let i = 0; i < nx; i += 2) {
    // Do atlasu patří celý blok, i když voda protíná jen jeho lichý řádek či sloupec.
    const k = j * nx + i;
    if (!(labels[k] || (i + 1 < nx && labels[k + 1]) ||
          (j + 1 < nz && (labels[k + nx] || (i + 1 < nx && labels[k + nx + 1]))))) continue;
    wet[(j / 2) * tw + i / 2] = 1;
    left = Math.min(i, left); right = Math.max(i, right); top = Math.min(j, top); bottom = Math.max(j, bottom);
  }
  if (right < left) return empty;
  const width = (right - left) / 2 + 1, height = (bottom - top) / 2 + 1;
  const cell = mask.cell * 2, data = new Uint8Array(width * height * 2);
  const x = mask.bbox.minX + left * mask.cell, z = mask.bbox.minZ + top * mask.cell;
  // počítá se jen do NEAR texelů (16 m) kolem bloků s vodou; hodnota filtrované textury tak k nule doběhne do 20 m
  const near = dilate(wet, tw, th, NEAR);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    if (!near[(top / 2 + j) * tw + left / 2 + i]) continue;
    const k = (j * width + i) * 2;
    for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
      const col = left + i * 2 + a, row = top + j * 2 + b;
      const pool = col < nx && row < nz ? labels[row * nx + col] : 0;
      const px = mask.bbox.minX + (col + 0.5) * mask.cell, pz = mask.bbox.minZ + (row + 0.5) * mask.cell;
      // U zdi se svah nekreslí, pod průhlednou vodou by nebylo nic. Rezerva 1,5 texelu je kvůli filtru.
      const cut = (survey.quayAt?.(px, pz) ?? Infinity) < cell * 1.5 || !!survey.cutAt?.(px, pz);
      if (!pool) { if (!cut) data[k] += 63; continue; } // sucho těsně za břehem: plynulý doběh mělčiny
      const depth = mask.levels[pool] - survey.floorAt(px, pz);
      if (!cut) data[k] += Math.round(63 * Math.max(0, Math.min(1, 1 - depth / 3)));
      if ((survey.deckAt(px, pz) ?? -Infinity) > mask.levels[pool]) data[k + 1] += 63;
    }
  }
  return { width, height, data, x, z, cell };
}

// Čistá odezva hladiny: x = amplituda větrných vlnek, y = zesílení stínu, z = bílé čepičky.
// coverage je již bilineárně filtrované G atlasu. Vítr tlumí půdorys, nikoli posunutý stín;
// ztmavení naopak posílí i penumbru vedle mostu. Při soumraku přejdeme na původní noční odraz.
export const riverSurfaceStyle = `
  vec3 riverStyle(float surface, float night, float coverage, float shade, float windWave) {
    float day = surface == 0.0 ? 1.0 - night : 0.0;
    float shelter = day * coverage;
    // uWave.z = 0.26 + 0.03 * min(16, vítr v m/s); od 8 m/s v otevřeném proudu nic netlumíme.
    float lightAir = day * (1.0 - smoothstep(0.26, 0.50, windWave));
    return vec3((1.0 - 0.22 * lightAir) * (1.0 - 0.65 * shelter),
                0.30 * max(shelter, day * shade), 1.0 - shelter);
  }
`;

// Polární mapa kolem oka: úhel roste od +x k +z, vzdálenost má logaritmickou osu,
// aby se neztratily první metry odrazu. RG = lampy / fasády. Vždy nejjasnější příspěvek.
export const LIGHT_COLS = 1024, LIGHT_ROWS = 48, LOG_RANGE = 11;
export function stampReflection(data: Uint8Array, dx: number, dz: number, eye: number,
  height: number, width: number, strength: number, channel: 0 | 1) {
  const d = Math.hypot(dx, dz);
  if (d < 1 || d > 1900) return;
  const mid = Math.atan2(dz, dx) * LIGHT_COLS / (2 * Math.PI) - 0.5;
  const span = Math.max(1.25, Math.atan2(width, d) * LIGHT_COLS / (2 * Math.PI));
  // Drsná hladina zrcadlí světlo na obě strany od průsečíku s paprskem od virtuálního oka.
  const range = d * eye / (height + eye);
  const row = (m: number) => Math.log2(1 + m) * LIGHT_ROWS / LOG_RANGE - 0.5;
  const lo = row(range * 0.42), peak = row(range), hi = row(Math.min(d, range * 2.5));
  for (let j = Math.max(0, Math.ceil(lo)); j <= Math.min(LIGHT_ROWS - 1, hi); j++) {
    const y = j < peak ? (peak - j) / (peak - lo) : (j - peak) / Math.max(0.01, hi - peak);
    const k = strength * (1 - y * y) / (1 + d * 0.001);
    for (let i = Math.ceil(mid - span); i <= mid + span; i++) {
      const t = (i - mid) / span, idx = (j * LIGHT_COLS + (i & (LIGHT_COLS - 1))) * 2 + channel;
      data[idx] = Math.max(data[idx], 255 * k * (1 - t * t));
    }
  }
}
