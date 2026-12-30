// Texturovaná dávka uličního mobiliáře: jedna společná geometrie, žádný stínový průchod.
// Z grafu a obrysů použitých ke stavbě fasád, bez změny formátu dlaždic nebo datové pipeline.
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { applyLampLight } from '../world/lampLight';
import { withNightVariant } from '../world/nightVariant';
import { isHiddenBuilding } from '../world/landmarkRules';
import { isOpenCanopy } from '../world/openCanopy';
import { arcadeOpenings } from '../world/arcades';
import type { BuildingInfo } from '../world/Buildings';
import type { RoadGraph } from './RoadGraph';
import {
  CORNER_REACH, PLAQUE_CENTER, PLAQUE_HEIGHT, PLAQUE_OFFSET, PLAQUE_WIDTH, cornerWalls, pastPortal, placeStreetPlaques,
  plaqueDistrict, plaqueHitsAddress, plaqueHitsShop, plaquesOverlap, streetJunctions, streetNameLines,
  type AddressPlate, type CornerWall, type StreetPlaque,
} from './streetNameLayout';
import { atRichterPortico } from '../world/richterPortico';

const DRAW = 40, STEP = 2, CELL = 64;
const INSET_MARGIN = 2;
const OWNER_MARGIN = 110; // budova je uložená v jedné dlaždici, ale její zeď smí přesahovat
const COLS = 8, ROWS = 8, W = 128, H = 64, CAP = COLS * ROWS;
type MountedPlaque = StreetPlaque & { y: number; label: string };
type TileCell = { x: number; z: number; rev: number; signs: MountedPlaque[]; buildings: ReturnType<GameCtx['world']['tilesNear']> };

function paintPlaque(c: CanvasRenderingContext2D, slot: number, label: string): void {
  const [name, district] = label.split('\n');
  c.save();
  c.translate(slot % COLS * W, Math.floor(slot / COLS) * H);
  c.fillStyle = '#9b2024'; c.fillRect(0, 0, W, H);
  c.strokeStyle = '#192c51'; c.lineWidth = 5; c.strokeRect(4, 4, W - 8, H - 8);
  c.strokeStyle = '#f8f2e7'; c.lineWidth = 1.3;
  c.strokeRect(2.4, 2.4, W - 4.8, H - 4.8);
  c.strokeRect(6.7, 6.7, W - 13.4, H - 13.4);
  c.fillStyle = '#f8f2e7';
  for (const x of [4.5, W - 4.5]) for (const y of [4.5, H - 4.5]) {
    c.beginPath(); c.moveTo(x, y - 2); c.lineTo(x + 2, y); c.lineTo(x, y + 2); c.lineTo(x - 2, y); c.fill();
  }
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.font = '25px PragueStreetName';
  const lines = streetNameLines(name, (s) => c.measureText(s).width, W - 20);
  if (lines.length === 2) c.font = district ? '16px PragueStreetName' : '19px PragueStreetName';
  for (const [i, line] of lines.entries()) {
    const y = lines.length === 2 ? (district ? 22 + i * 16 : 28 + i * 22) : (district ? 34 : 41);
    c.fillText(line, W / 2, y, W - 20);
  }
  if (district) {
    c.font = '13px PragueStreetName';
    c.fillText(district, W / 2, 52, W - 20);
  }
  c.restore();
}

export class StreetNameSigns {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private canvas = document.createElement('canvas');
  private texture: THREE.CanvasTexture;
  private labels: string[] = [];
  private fontReady = false;
  private readonly passageWays: ReadonlySet<number>;
  private graph: RoadGraph | null = null;
  private cells = new Map<string, TileCell>();
  private rev = -1;
  private pending = true;
  private last = new THREE.Vector3(Infinity, Infinity, Infinity);
  /** Tabule skutečně odeslané do dávky (testy). */
  drawn: readonly MountedPlaque[] = [];

  constructor(private ctx: GameCtx) {
    this.passageWays = new Set(ctx.world.base.passages.map((r) => r.id));
    this.canvas.width = W * COLS; this.canvas.height = H * ROWS;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.62 });
    // Na rozdíl od shaderu fasád má celá tato dávka přibližně stejnou výšku nad ulicí.
    applyLampLight(mat, 'wall', PLAQUE_CENTER);
    withNightVariant(mat);
    // prázdné atributy jako u pozdějších tabulí: bez normál by příprava přeložila plochý stínovaný program
    const empty = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute([], 3))
      .setAttribute('normal', new THREE.Float32BufferAttribute([], 3))
      .setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
    this.mesh = new THREE.Mesh(empty, mat);
    this.mesh.name = 'street-name-signs';
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
    const font = new FontFace('PragueStreetName', `url("${import.meta.env.BASE_URL}fonts/prague-plaque-bold.woff2")`);
    void font.load().then((f) => {
      document.fonts.add(f);
      this.fontReady = true;
    }).catch(() => { /* S nenahraným fontem nevykresluj prázdné tabule ani systémové písmo. */ });
  }

  setGraph(graph: RoadGraph): void { this.graph = graph; this.cells.clear(); this.pending = true; }

  update(visible: boolean): void {
    const { world, terrain } = this.ctx, cam = this.ctx.camera.position;
    if (!visible || !this.graph || !this.fontReady || cam.y - terrain.heightAt(cam.x, cam.z) > 55) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = this.drawn.length > 0;
    if (!this.pending && this.rev === world.version && cam.distanceToSquared(this.last) < STEP ** 2) return;
    const changed = this.rev !== world.version;
    this.rev = world.version; this.last.copy(cam); this.pending = false;
    const r = DRAW + CORNER_REACH + INSET_MARGIN, needed = [];
    for (let z = Math.floor((cam.z - r) / CELL); z <= Math.floor((cam.z + r) / CELL); z++) {
      for (let x = Math.floor((cam.x - r) / CELL); x <= Math.floor((cam.x + r) / CELL); x++) {
        const d2 = Math.max(x * CELL - cam.x, cam.x - (x + 1) * CELL, 0) ** 2
          + Math.max(z * CELL - cam.z, cam.z - (z + 1) * CELL, 0) ** 2;
        if (d2 <= r * r) needed.push({ x, z, d2, key: `${x},${z}` });
      }
    }
    needed.sort((a, b) => a.d2 - b.d2);
    const near: MountedPlaque[] = [];
    let built = false;
    for (const { x, z, key } of needed) {
      let cell = this.cells.get(key);
      const tiles = !cell || cell.rev !== this.rev
        ? world.tilesNear((x + 0.5) * CELL, (z + 0.5) * CELL, OWNER_MARGIN).sort((a, b) => a.tx - b.tx || a.tz - b.tz)
        : cell.buildings;
      if (!cell || !same(tiles, cell.buildings)) {
        this.cells.delete(key);
        // Po instalaci dlaždice se její kolizní fasády registrují v dalším kroku streamingu.
        if (built || world.pendingApply) { this.pending = true; continue; }
        built = true;
        cell = { x, z, rev: this.rev, buildings: tiles, signs: this.buildCell(x * CELL, z * CELL, tiles) };
        this.cells.set(key, cell);
      }
      cell.rev = this.rev;
      for (const s of cell.signs) if (distanceSq(s, cam) <= DRAW ** 2) near.push(s);
    }
    // Cache jen v okolí kamery (ani po průjezdu celým městem nedrží odložené dlaždice).
    for (const [k, c] of this.cells) {
      if (Math.abs((c.x + 0.5) * CELL - cam.x) > r + CELL || Math.abs((c.z + 0.5) * CELL - cam.z) > r + CELL
        || (changed && c.buildings.some((tile) => world.tiles.get(tile.key) !== tile))) this.cells.delete(k);
    }
    near.sort((a, b) => distanceSq(a, cam) - distanceSq(b, cam) || a.x - b.x || a.z - b.z);
    const selected: MountedPlaque[] = [];
    for (const p of near) {
      if (!selected.some((q) => plaquesOverlap(p, q))) selected.push(p);
      if (selected.length >= CAP) break;
    }
    // Pohyb o malý krok obvykle nezmění množinu; neměň UV ani neposílej stejný atlas znovu.
    selected.sort((a, b) => a.x - b.x || a.z - b.z);
    if (!same(selected, this.drawn)) this.rebuild(selected);
  }

  private buildCell(x: number, z: number, tiles: TileCell['buildings']): MountedPlaque[] {
    const junctions = streetJunctions(this.graph!, x, z, CELL, this.passageWays);
    if (!junctions.length || !tiles.length) return [];
    const walls: (CornerWall & { building: BuildingInfo })[] = [];
    const a = CORNER_REACH, radius = a + 3;
    const localPoint = ({ x: px, z: pz }: { x: number; z: number }) =>
      px >= x - radius && px <= x + CELL + radius && pz >= z - radius && pz <= z + CELL + radius;
    const shops = tiles.flatMap((t) => t.signs?.filter(localPoint) ?? []);
    // #516 může dodat tabulky ze stejné dlaždice; dnešní dlaždice/WorldStream je ještě nemají.
    const addresses = tiles.flatMap((t: TileCell['buildings'][number] & { houseNumbers?: readonly AddressPlate[] }) =>
      t.houseNumbers?.filter(localPoint) ?? []);
    for (const t of tiles) for (const b of t.infos) {
      const { rec, arcades } = b;
      if (rec.h < PLAQUE_CENTER || (rec.minH ?? 0) > 2 || rec.t === 'city_wall' || isOpenCanopy(rec) || isHiddenBuilding(rec)) continue;
      const p = rec.p;
      let local = false;
      for (let k = 0; k < p.length && !local; k += 2)
        local = p[k] >= x - a && p[k] <= x + CELL + a && p[k + 1] >= z - a && p[k + 1] <= z + CELL + a;
      if (!local) continue;
      const openings = arcades?.length ? arcadeOpenings(p, arcades).spans : undefined;
      for (const wall of cornerWalls(p, (edge, lo, hi) => openings?.get(edge)?.some(([a, b]) => lo <= b && hi >= a) ?? false))
        for (const w of pastPortal(wall, atRichterPortico)) walls.push({ ...w, building: b });
    }
    const { collision } = this.ctx;
    const offsets = [-PLAQUE_WIDTH / 2, 0, PLAQUE_WIDTH / 2];
    const out: MountedPlaque[] = [];
    for (const j of junctions) {
      const heights = new Map<StreetPlaque, number>();
      const signs = placeStreetPlaques(j, walls, (p, w) => {
        // Spodek tabule musí ležet nad výlohami i na svažitém chodníku, a to po celé šířce.
        const y = PLAQUE_CENTER + Math.max(...offsets.map((d) => collision.standAt(p.x + p.nz * d, p.z - p.nx * d)));
        const b = w.building;
        if (y + PLAQUE_HEIGHT / 2 + 0.16 >= b.top) return false;
        const mounted = { ...p, y };
        if (shops.some((s) => plaqueHitsShop(mounted, s)) || addresses.some((s) => plaqueHitsAddress(mounted, s))) return false;
        for (const d of offsets) {
          const x = p.x + p.nz * d + p.nx * PLAQUE_OFFSET, z = p.z - p.nx * d + p.nz * PLAQUE_OFFSET;
          if (atRichterPortico(x, z)) return false;
          // Volno až k desce (ne jen k bodu před ní). Krátký paprsek přes obrys musí naopak
          // narazit do zdi: chybějící stěna průjezdu nebo přesah vyššího patra nejsou nosná fasáda.
          if (collision.rayDistance(p.roadX, p.roadZ, x, z, y) < Math.hypot(p.roadX - x, p.roadZ - z) - 0.01) return false;
          const probe = PLAQUE_OFFSET + 0.03;
          if (collision.rayDistance(x, z, x - p.nx * probe, z - p.nz * probe, y) >= probe - 0.005) return false;
        }
        heights.set(p, y);
        return true;
      });
      for (const s of signs) out.push({ ...s, y: heights.get(s)!, label: `${s.name}\n${plaqueDistrict(s)}` });
    }
    return out;
  }

  private rebuild(near: MountedPlaque[]): void {
    this.drawn = near;
    this.mesh.visible = near.length > 0;
    const labels = [...new Set(near.map((s) => s.label))].sort();
    if (labels.length && !same(labels, this.labels)) {
      const c = this.canvas.getContext('2d')!;
      labels.forEach((s, i) => paintPlaque(c, i, s));
      this.texture.needsUpdate = true;
      this.labels = labels;
    }
    const pos: number[] = [], norms: number[] = [], uv: number[] = [], idx: number[] = [];
    const slots = new Map(labels.map((label, i) => [label, i]));
    for (const { x, y, z, nx, nz, label } of near) {
      const slot = slots.get(label)!, col = slot % COLS, row = Math.floor(slot / COLS);
      const first = pos.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const w = (u - 0.5) * PLAQUE_WIDTH;
        pos.push(x + nz * w + nx * PLAQUE_OFFSET, y + (v - 0.5) * PLAQUE_HEIGHT, z - nx * w + nz * PLAQUE_OFFSET);
        norms.push(nx, 0, nz);
        uv.push((col + (1 + u * (W - 2)) / W) / COLS, 1 - (row + (1 + (1 - v) * (H - 2)) / H) / ROWS);
      }
      idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }
}

const same = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((t, i) => t === b[i]);
const distanceSq = (p: MountedPlaque, v: THREE.Vector3): number => (p.x - v.x) ** 2 + (p.y - v.y) ** 2 + (p.z - v.z) ** 2;
