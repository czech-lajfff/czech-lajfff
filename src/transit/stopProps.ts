// Označníky zastávek MHD (sloupek s tabulí v barvě druhu dopravy a vitrínou s jízdními řády) a pontony přívozů
// ve společné geometrii mobiliáře (StreetFurniture `addSource`): u kamery jeden draw call pro všechno, dřív jeden
// sloučený mesh na dlaždici 500 m (na rozhraní dlaždic až čtyři draw cally). Přístřešky jsou z OSM (StreetFurniture).
import * as THREE from 'three';
import type { MergeMesh, MergeSource } from '../city/StreetFurniture';
import { coloredBox, mergeColored, orientedBox } from './models';
import { routeColors, TRANSIT_PAPER } from './routePalette';
import { rightOf } from './trackGeom';

/** dosah vykreslení označníku (m od kamery): tabule 0,6 m je ve 200 m kolem tří pixelů */
export const STOP_POLE_DRAW_M = 200;
/** ponton přívozu je velký a na řece ho vidíš zdálky */
export const PONTOON_DRAW_M = 450;

function toMesh(geos: THREE.BufferGeometry[]): MergeMesh {
  const g = mergeColored(geos);
  const pos = g.getAttribute('position').array as Float32Array, nrm = g.getAttribute('normal').array as Float32Array;
  const col = g.getAttribute('color').array as Float32Array;
  const m = { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), verts: pos.length / 3 };
  g.dispose();
  return m;
}

/** vzhled označníku podle jeho modelu (úroveň Ultra ho nahradí podrobným, city/ultra/streetDetail.ts) */
export const stopPoleLook = new WeakMap<MergeMesh, { color: string; schedule: boolean }>();

/** Deska se seříznutým horním rohem, ve světlé ploše ji odlišuje okraj v barvě druhu dopravy. */
export function stopPlateShape(width: number, height: number): THREE.Shape {
  const x = width / 2, y = height / 2, cut = 0.11;
  return new THREE.Shape([
    new THREE.Vector2(-x, -y), new THREE.Vector2(x, -y), new THREE.Vector2(x, y - cut),
    new THREE.Vector2(x - cut, y), new THREE.Vector2(-x, y),
  ]);
}

/** Silueta vozu a světlé sklo pro označníky v obou úrovních detailu. */
export function stopPlateIcon(): [THREE.PlaneGeometry, THREE.BufferGeometry] {
  const glass = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
    -0.122, 0.109, 0, 0, -0.018, 0, 0.122, 0.109, 0,
  ], 3));
  glass.computeVertexNormals();
  return [new THREE.PlaneGeometry(0.31, 0.33), glass];
}

/** Dva líce včetně piktogramu využijí dvanáct trojúhelníků původní desky. */
function stopPlate(geos: THREE.BufferGeometry[], color: string): void {
  for (const side of [-1, 1]) {
    const painted = (geometry: THREE.BufferGeometry, tint: string, z: number) => {
      geometry.rotateY(side < 0 ? Math.PI : 0).translate(0, 2.5, side * z - 0.02);
      const n = geometry.getAttribute('position').count, c = new THREE.Color(tint);
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geos.push(geometry);
    };
    const board = new THREE.ShapeGeometry(stopPlateShape(0.6, 0.6));
    painted(board.toNonIndexed(), TRANSIT_PAPER, 0.028);
    board.dispose();
    const [body, glass] = stopPlateIcon();
    painted(body.toNonIndexed(), color, 0.029);
    body.dispose();
    painted(glass, TRANSIT_PAPER, 0.030);
    // svislý pruh u levého kraje desky (rovný roh), jako u podrobného označníku v Ultra
    const stripe = new THREE.PlaneGeometry(0.08, 0.54).translate(-0.26, 0.03, 0);
    painted(stripe.toNonIndexed(), color, 0.029);
    stripe.dispose();
  }
}

/** sloupek bez čel: spodní leží na zemi a horní je nad okem za deskou; ušetřené trojúhelníky platí pruhy na desce */
function pole(geos: THREE.BufferGeometry[]): void {
  const box = new THREE.BoxGeometry(0.08, 2.25, 0.08).translate(0, 1.125, 0);
  // BoxGeometry: stěny v pořadí +x, −x, +y, −y, +z, −z po šesti indexech
  box.setIndex(Array.from(box.getIndex()!.array).filter((_, i) => i < 12 || i >= 24));
  const sides = box.toNonIndexed(), colors = new Float32Array(sides.getAttribute('position').count * 3), c = new THREE.Color('#555');
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  sides.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geos.push(sides);
  box.dispose();
}

/** model označníku v lokálních souřadnicích (pohled na +z = směr jízdy); vitrína vpravo od směru jízdy */
export function stopPoleMesh(mode: string): MergeMesh {
  const geos: THREE.BufferGeometry[] = [];
  const { color } = routeColors(mode);
  // Sloupek končí za spodní částí desky, takže z obou stran zůstane celý piktogram vidět.
  pole(geos);
  stopPlate(geos, color);
  if (mode !== 'ferry') {
    const [rx, rz] = rightOf(0);
    orientedBox(geos, rx * 0.07, 1.45, rz * 0.07, 0, 0.05, 0.9, 0.55, '#e9ecec');
  }
  const mesh = toMesh(geos);
  stopPoleLook.set(mesh, { color, schedule: mode !== 'ferry' });
  return mesh;
}

export function pontoonMesh(): MergeMesh {
  const geos: THREE.BufferGeometry[] = [];
  coloredBox(geos, 3.2, 0.5, 3.2, 0, 0.15, 0, '#6b6f72');
  return toMesh(geos);
}

interface Piece { x: number; y: number; z: number; h: number; m: MergeMesh; r: number; mode: string; level?: number }

export class StopProps implements MergeSource {
  dirty = true;
  private pieces: Piece[] = [];
  /** kreslené kusy při poslední přestavbě (testy) */
  drawn = 0;

  /**
   * `ground` = výška paty (most, terén), `water` = hladina u přívozu
   */
  constructor(stops: readonly { x: number; z: number; h: number; mode: string; level?: number }[], private readonly ground: (x: number, z: number, level?: number) => number, water: (x: number, z: number) => number,
    /** místo mimo průjezdný profil tramvají, (ox, oz) = směr od koleje; koleje z OSM se načítají po dlaždicích */
    private readonly fit: (x: number, z: number, ox: number, oz: number, mode: string) => { x: number; z: number } | null = (x, z) => ({ x, z })) {
    const meshes = new Map<string, MergeMesh>();
    const pontoon = pontoonMesh();
    for (const st of stops) {
      const gy = ground(st.x, st.z, st.level);
      let m = meshes.get(st.mode);
      if (!m) { m = stopPoleMesh(st.mode); meshes.set(st.mode, m); }
      if (st.mode === 'ferry') {
        const wl = water(st.x, st.z);
        this.pieces.push({ x: st.x, y: Math.max(wl, gy), z: st.z, h: st.h, m, r: STOP_POLE_DRAW_M, mode: st.mode });
        this.pieces.push({ x: st.x, y: wl, z: st.z, h: 0, m: pontoon, r: PONTOON_DRAW_M, mode: st.mode });
      } else {
        this.pieces.push({ x: st.x, y: gy, z: st.z, h: st.h, m, r: STOP_POLE_DRAW_M, mode: st.mode, level: st.level });
      }
    }
  }

  get count(): number { return this.pieces.length; }

  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    let n = 0;
    for (const p of this.pieces) {
      const r = p.r + margin, dx = p.x - cx, dz = p.z - cz;
      if (dx * dx + dz * dz > r * r) continue;
      const [ox, oz] = rightOf(p.h), at = p.r === STOP_POLE_DRAW_M ? this.fit(p.x, p.z, ox, oz, p.mode) : p;
      if (!at) continue;
      // posunutý označník stojí na zemi svého nového místa (na svahu i o decimetry jinde)
      add(p.m, at.x, at.x === p.x && at.z === p.z ? p.y : this.ground(at.x, at.z, p.level), at.z, p.h);
      n++;
    }
    this.drawn = n;
  }
}
