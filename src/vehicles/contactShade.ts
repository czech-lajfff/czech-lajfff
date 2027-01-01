// Kontaktní stíny se počítají na přijímající ploše, ne na druhém polygonu nad ní.
// Mřížka odkazuje jen na karoserie zasahující do dané buňky; stejné souřadnice XZ na
// mostě a pod ním rozliší výška podvozku. Žádný průchod ani geometrie navíc.
// Lidé mají v týchž dvou texturách vlastní jemnější mřížku a řádek poloh: skvrna je nejtmavší pod nohama a k okraji slábne.
import * as THREE from 'three';
import { CAR_POSES, CAR_ROWS, EXTRA_ROWS, FEET_ROW, groundTable, TABLE_ROW, TABLE_ROWS } from '../world/groundTable';
import type { CarSpec } from './carSpecs';

/** strana mřížky aut (texely) */
export const CAR_GRID = 256;
const GRID = CAR_GRID, CELL = 3, ROW = TABLE_ROW, CAP = ROW * CAR_ROWS / 2;
// Dvě dávky (49 vozů provozu a 64 k použití) a obsazená vozidla mimo dávky.
const MOVING = 160;
/** lidé: buňky po 1 m, opakují se po FEET m; nejvýš ROW − 1 nejbližších do FEET_REACH m od kamery */
const FEET = 64, FEET_REACH = 28, FEET_CELLS = GRID * GRID * 4;
/** řádky mřížky aut a lidí; za nimi může táž textura nést cizí stálá data (`append`) */
const LIVE = GRID + FEET * FEET / GRID;
export const WALL_ROW = LIVE;
const tex = (data: Float32Array | Uint16Array, w: number, h: number, integer = false) => {
  const t = new THREE.DataTexture(data, w, h, integer ? THREE.RGBAIntegerFormat : THREE.RGBAFormat, integer ? THREE.UnsignedShortType : THREE.FloatType);
  t.needsUpdate = true;
  return t;
};

export class ContactShade {
  private cells = new Uint16Array(FEET_CELLS + FEET * FEET * 4);
  /** vozidla po dvou texelech, za nimi řádky z groundTable a řádek lidí */
  private cars = new Float32Array(TABLE_ROWS * ROW * 4);
  private readonly seen = new Uint32Array(EXTRA_ROWS);
  private bounds = new Int32Array(CAP * 4);
  private grid = tex(this.cells, GRID, LIVE, true);
  private poses = tex(this.cars, ROW, TABLE_ROWS);
  readonly uniforms = { uCarGrid: { value: this.grid }, uCarPoses: { value: this.poses }, uCarShade: { value: 0 }, uFeet: { value: new THREE.Vector3() } };
  private moving = 0;
  private parking = false;
  private active = true;
  private tiles = new Set<number>();
  private fixed = 0;
  private prev = -1;
  private dirty = true;
  /** řádky tabulky poloh, které se od posledního nahrání změnily */
  private rows = new Set<number>();

  beginParking(): void { this.parking = true; this.fixed = 0; this.dirty = true; }
  endParking(): void { this.parking = false; }
  beginMoving(active: boolean): void { this.active = active; this.moving = 0; }

  // Jeden řádek textury = blok 16 × 16 buněk. Pohyb auta přes hranici buňky pak
  // nahraje zpravidla jediný řádek, nikoli půl megabajtu celé mřížky.
  private mark(x0: number, x1: number, z0: number, z1: number): void {
    for (let z = z0 >> 4; z <= z1 >> 4; z++) for (let x = x0 >> 4; x <= x1 >> 4; x++) this.tiles.add((z & 15) * 16 + (x & 15));
  }

  /**
   * Tabulky, které se musí nahrát celé: před prvním nahráním a po obnově kontextu. three.js novou texturu jen založí
   * a s `updateRanges` by do ní poslal pouhou část. Ruší až skutečné nahrání, změny před ním rozsah nezúží.
   */
  private readonly whole = new Set<THREE.Texture>();
  /** řádků textury mřížky i s připojenými daty */
  private height = LIVE;
  constructor() {
    for (const t of [this.grid, this.poses]) t.onUpdate = () => {
      this.whole.delete(t);
      // připojená data už na GPU jsou a nemění se: další nahrání celé mřížky je vynechá
      if (t === this.grid) this.grid.image.height = LIVE;
    };
    this.reload();
  }
  /** textury na GPU nejsou (začátek, obnovený kontext): příště nahrát celé */
  reload(): void { this.grid.image.height = this.height; for (const t of [this.grid, this.poses]) { this.whole.add(t); t.clearUpdateRanges(); } }

  /** nekreslí-li se delší dobu nic, co tabulky čte, nahrají se pak celé místo dlouhého seznamu řádků */
  private trim(t: THREE.DataTexture): void {
    if (t.updateRanges.length > 48) this.whole.add(t);
    if (this.whole.has(t)) t.clearUpdateRanges();
  }

  /** změněné řádky; jedoucí auta jsou v prvních dvou, celá tabulka má 84 kB */
  private upload(): void {
    if (!this.rows.size) return;
    for (const r of this.rows) this.poses.addUpdateRange(r * ROW * 4, ROW * 4);
    this.trim(this.poses);
    this.poses.needsUpdate = true; this.rows.clear();
  }

  /** hřiště a střechy z groundTable; volá se těsně před kreslením, aby seděly k uniformům z téhož snímku */
  flush(): void {
    for (let r = 0; r < EXTRA_ROWS; r++) if (this.seen[r] !== groundTable.versions[r]) {
      this.seen[r] = groundTable.versions[r];
      this.cars.set(groundTable.data.subarray(r * ROW * 4, (r + 1) * ROW * 4), (CAR_ROWS + r) * ROW * 4);
      this.rows.add(CAR_ROWS + r);
    }
    this.upload();
  }

  /** Připojí za mřížky aut a lidí stálá data, která čte terén: ušetří mu samostatnou texturu. Celočíselné texely, jen texelFetch. */
  append(data: Uint16Array): void {
    const rows = Math.ceil(data.length / (GRID * 4)), all = new Uint16Array((LIVE + rows) * GRID * 4);
    all.set(this.cells.subarray(0, LIVE * GRID * 4)); all.set(data, LIVE * GRID * 4);
    this.cells = all.subarray(0, LIVE * GRID * 4);
    this.height = LIVE + rows;
    this.grid.image = { data: all, width: GRID, height: this.height };
    // textura na GPU má pevnou velikost, založí se znovu
    this.grid.dispose(); this.whole.add(this.grid); this.grid.clearUpdateRanges(); this.grid.needsUpdate = true;
  }

  add(x: number, y: number, z: number, h: number, spec: Pick<CarSpec, 'width' | 'length'>): void {
    if (this.parking ? this.fixed >= CAP - MOVING - 1 : !this.active || this.moving >= MOVING) return;
    const id = this.parking ? MOVING + ++this.fixed : ++this.moving, j = id * 8, a = this.cars;
    const w = spec.width / 2 + 0.56, l = spec.length / 2 + 0.48;
    if (a[j] === Math.fround(x) && a[j + 1] === Math.fround(y) && a[j + 2] === Math.fround(z) &&
        a[j + 3] === Math.fround(h) && a[j + 6] === Math.fround(w) && a[j + 7] === Math.fround(l)) return;
    this.rows.add(Math.floor(j / (ROW * 4)));
    const s = Math.sin(h), c = Math.cos(h);
    a[j] = x; a[j + 1] = y; a[j + 2] = z; a[j + 3] = h;
    a[j + 4] = s; a[j + 5] = c; a[j + 6] = w; a[j + 7] = l;
    const dx = Math.abs(c) * w + Math.abs(s) * l, dz = Math.abs(s) * w + Math.abs(c) * l;
    const b = this.bounds, k = id * 4;
    const x0 = Math.floor((x - dx) / CELL), x1 = Math.floor((x + dx) / CELL);
    const z0 = Math.floor((z - dz) / CELL), z1 = Math.floor((z + dz) / CELL);
    if (!this.dirty && (b[k] !== x0 || b[k + 1] !== x1 || b[k + 2] !== z0 || b[k + 3] !== z1)) {
      this.mark(b[k], b[k + 1], b[k + 2], b[k + 3]); this.mark(x0, x1, z0, z1);
    }
    b[k] = x0; b[k + 1] = x1; b[k + 2] = z0; b[k + 3] = z1;
  }

  private feet = 0;
  /** řádky textury se skvrnami (bit = řádek): teď a při posledním nahrání */
  private feetRows = 0;
  private hadRows = 0;
  private feetOn = false;
  /** `on` = mimo Ultra, která má kouty u bot z vlastního zastínění; `castX`, `castZ` = kam se skvrna protáhne od Slunce (m), v zataženu a v noci 0 */
  beginFeet(on: boolean, castX: number, castZ: number): void {
    this.feet = this.feetRows = 0; this.cells.fill(0, FEET_CELLS); this.feetOn = on && this.active;
    this.uniforms.uFeet.value.set(castX, castZ, 0);
  }
  /** bere tabulka v tomto snímku skvrny? (po `beginFeet`) */
  get feetEnabled(): boolean { return this.feetOn; }
  /** skvrna pod člověkem; `solid` 0–1 podle toho, jak je postava plná, `radius` v m */
  addFeet(x: number, y: number, z: number, radius: number, solid: number): void {
    if (!this.feetOn || this.feet >= ROW - 1 || solid <= 0) return;
    const id = ++this.feet, j = FEET_ROW * ROW * 4 + id * 4, a = this.cars, r = Math.round(radius * 100), wide = r / 100, { x: tx, y: tz } = this.uniforms.uFeet.value;
    a[j] = x; a[j + 1] = y; a[j + 2] = z; a[j + 3] = r + Math.min(0.99, solid);
    const x1 = Math.floor(x + wide + Math.max(0, tx)), z1 = Math.floor(z + wide + Math.max(0, tz));
    for (let cz = Math.floor(z - wide + Math.min(0, tz)); cz <= z1; cz++) {
      this.feetRows |= 1 << Math.floor((cz & (FEET - 1)) * FEET / GRID);
      for (let cx = Math.floor(x - wide + Math.min(0, tx)); cx <= x1; cx++) {
        const p = FEET_CELLS + ((cz & (FEET - 1)) * FEET + (cx & (FEET - 1))) * 4;
        for (let n = 0; n < 4; n++) if (!this.cells[p + n]) { this.cells[p + n] = id; break; }
      }
    }
  }
  endFeet(strength: number): void {
    this.uniforms.uFeet.value.z = this.feet ? strength : 0;
    const rows = this.feetRows | this.hadRows; this.hadRows = this.feetRows;
    if (!rows) return;
    // three nahraje každý rozsah jako jediný řádek textury, přes víc řádků by skončil chybou GL
    for (let r = 0; r < FEET * FEET / GRID; r++) if (rows & 1 << r) this.grid.addUpdateRange(FEET_CELLS + r * GRID * 4, GRID * 4);
    this.trim(this.grid); this.grid.needsUpdate = true;
    if (this.feet) { this.poses.addUpdateRange(FEET_ROW * ROW * 4, (this.feet + 1) * 4); this.trim(this.poses); this.poses.needsUpdate = true; }
  }

  end(strength: number): void {
    this.uniforms.uCarShade.value = this.active && (this.moving || this.fixed) ? strength : 0;
    if (!this.active) return;
    this.upload();
    // vozidlo přibylo nebo ubylo: jen bloky, na které zasahuje
    if (!this.dirty) for (let id = Math.min(this.prev, this.moving) + 1; id <= Math.max(this.prev, this.moving); id++) {
      const k = id * 4, b = this.bounds;
      this.mark(b[k], b[k + 1], b[k + 2], b[k + 3]);
    }
    if (this.prev !== this.moving || this.dirty || this.tiles.size) {
      this.cells.fill(0, 0, FEET_CELLS);
      for (let id = 1; id <= MOVING + this.fixed; id++) {
        if (id > this.moving && id <= MOVING) continue;
        const k = id * 4, b = this.bounds;
        for (let z = b[k + 2]; z <= b[k + 3]; z++) for (let x = b[k]; x <= b[k + 1]; x++) {
          const p = ((((z >> 4) & 15) * 16 + ((x >> 4) & 15)) * GRID + (z & 15) * 16 + (x & 15)) * 4;
          for (let n = 0; n < 4; n++) if (!this.cells[p + n]) { this.cells[p + n] = id; break; }
        }
      }
      if (!this.dirty) for (const tile of this.tiles) this.grid.addUpdateRange(tile * GRID * 4, GRID * 4);
      else this.whole.add(this.grid);
      this.trim(this.grid);
      this.grid.needsUpdate = true; this.prev = this.moving; this.dirty = false; this.tiles.clear();
    }
  }
}

export const contactShade = new ContactShade();

/** Používá již interpolovanou polohu povrchu; na většině pixelů jediný texel prázdné buňky. */
export function applyContactShade(mat: THREE.MeshStandardMaterial, worldPos: string): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + ':car-contact:' + worldPos;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, contactShade.uniforms);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform highp usampler2D uCarGrid;
${CAR_POSES}uniform float uCarShade;
uniform vec3 uFeet;
// up = svislá složka normály plochy ke kameře, dy = výška bodu nad koly (nad chodidly). Podhled mostovky stín nemá, bok
// desky a jiná strmá plocha jen od úrovně kol nahoru (obrubník a zeď vedle vozu ano), rovina a svah vždy.
float carFacing(float up, float dy) {
  if (up < -.5) return 0.;
  return up < .5 ? smoothstep(-.1, -.02, dy) : 1.;
}
float carContact(vec3 p) {
  if (uCarShade <= 0. && uFeet.z <= 0.) return 1.;
  // Rozdíl výšek do 1,4 m jinak pustí stín skrz desku mostu. Normála z derivací polohy míří ke kameře, derivace patří
  // před smyčky s větvením.
  vec3 face = cross(dFdx(p), dFdy(p));
  float up = face.y / max(length(face), 1e-20);
  if (up < -.5) return 1.;
  ivec2 cell = ivec2(floor(p.xz / ${CELL}.)) & ivec2(${GRID - 1});
  uvec4 ids = texelFetch(uCarGrid, ivec2((cell.y & 15)*16 + (cell.x & 15), (cell.y >> 4)*16 + (cell.x >> 4)), 0);
  float shade = 0.;
  for (int i = 0; i < 4; i++) {
    int id = int(ids[i]); if (id == 0) break;
    ivec2 uv = ivec2((2*id) % ${ROW}, (2*id) / ${ROW});
    vec3 d = p - texelFetch(uCarPoses, uv, 0).xyz;
    vec4 shape = texelFetch(uCarPoses, uv + ivec2(1,0), 0);
    vec2 local = abs(vec2(dot(d.xz, vec2(shape.y,-shape.x)), dot(d.xz,shape.xy)));
    vec2 edge = max(local - shape.zw + vec2(.85), 0.);
    shade = max(shade, (1. - smoothstep(0., .85, length(edge))) * (1. - smoothstep(.5, 1.4, abs(d.y))) * carFacing(up, d.y));
  }
  float lit = 1. - shade * uCarShade;
  vec3 eye = p - cameraPosition;
  if (uFeet.z > 0. && dot(eye, eye) < ${(FEET_REACH + 1) ** 2}.) {
    ivec2 at = ivec2(floor(p.xz)) & ivec2(${FEET - 1});
    int slot = at.y * ${FEET} + at.x;
    ids = texelFetch(uCarGrid, ivec2(slot % ${GRID}, ${GRID} + slot / ${GRID}), 0);
    float feet = 0.;
    for (int i = 0; i < 4; i++) {
      int id = int(ids[i]); if (id == 0) break;
      vec4 who = texelFetch(uCarPoses, ivec2(id, ${FEET_ROW}), 0);
      vec3 d = p - who.xyz;
      float along = clamp(dot(d.xz, uFeet.xy) / (dot(uFeet.xy, uFeet.xy) + 1e-4), 0., 1.), radius = floor(who.w) * .01;
      float spot = 1. - smoothstep(.25, 1., length(d.xz - uFeet.xy * along) / radius);
      feet = max(feet, spot * (1. - .6 * along) * fract(who.w) * (1. - smoothstep(.2, .45, abs(d.y))) * carFacing(up, d.y));
    }
    lit *= 1. - feet * uFeet.z;
  }
  return lit;
}`).replace('#include <opaque_fragment>', `outgoingLight *= carContact(${worldPos});\n#include <opaque_fragment>`);
  };
}
