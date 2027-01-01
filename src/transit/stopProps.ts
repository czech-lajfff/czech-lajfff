// Označníky zastávek MHD (sloupek s tabulí v barvě druhu dopravy a vitrínou s jízdními řády) a pontony přívozů
// ve společné geometrii mobiliáře (StreetFurniture `addSource`): u kamery jeden draw call pro všechno, dřív jeden
// sloučený mesh na dlaždici 500 m (na rozhraní dlaždic až čtyři draw cally). Přístřešky jsou z OSM (StreetFurniture).
import * as THREE from 'three';
import type { MergeMesh, MergeSource } from '../city/StreetFurniture';
import { coloredBox, mergeColored, orientedBox } from './models';
import { rightOf } from './trackGeom';

/** dosah vykreslení označníku (m od kamery): tabule 0,6 m je ve 200 m kolem tří pixelů */
export const STOP_POLE_DRAW_M = 200;
/** ponton přívozu je velký a na řece ho vidíš zdálky */
export const PONTOON_DRAW_M = 450;

const MODE_COLOR: Record<string, string> = { tram: '#c8102e', funicular: '#8f6e4e', ferry: '#00b3cb', trolleybus: '#80166f' };
const BUS_COLOR = '#007da8';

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

/** model označníku v lokálních souřadnicích (pohled na +z = směr jízdy); vitrína vpravo od směru jízdy */
export function stopPoleMesh(mode: string): MergeMesh {
  const geos: THREE.BufferGeometry[] = [];
  coloredBox(geos, 0.08, 2.6, 0.08, 0, 1.3, 0, '#555');
  // Tabule je na přední straně sloupku (−z, proti směru jízdy); rub (+z) i hrany jsou šedý plech.
  coloredBox(geos, 0.6, 0.6, 0.06, 0, 2.5, -0.02, MODE_COLOR[mode] ?? BUS_COLOR);
  const plate = geos[geos.length - 1], nrm = plate.getAttribute('normal'), col = plate.getAttribute('color'), back = new THREE.Color('#8b9094');
  for (let i = 0; i < nrm.count; i++) if (nrm.getZ(i) > -0.5) col.setXYZ(i, back.r, back.g, back.b);
  if (mode !== 'ferry') {
    const [rx, rz] = rightOf(0);
    orientedBox(geos, rx * 0.07, 1.45, rz * 0.07, 0, 0.05, 0.9, 0.55, '#e9ecec');
  }
  const mesh = toMesh(geos);
  stopPoleLook.set(mesh, { color: MODE_COLOR[mode] ?? BUS_COLOR, schedule: mode !== 'ferry' });
  return mesh;
}

export function pontoonMesh(): MergeMesh {
  const geos: THREE.BufferGeometry[] = [];
  coloredBox(geos, 3.2, 0.5, 3.2, 0, 0.15, 0, '#6b6f72');
  return toMesh(geos);
}

interface Piece { x: number; y: number; z: number; h: number; m: MergeMesh; r: number; mode: string }

export class StopProps implements MergeSource {
  dirty = true;
  private pieces: Piece[] = [];
  /** kreslené kusy při poslední přestavbě (testy) */
  drawn = 0;

  /**
   * `ground` = výška paty (most, terén), `water` = hladina u přívozu
   */
  constructor(stops: readonly { x: number; z: number; h: number; mode: string }[], private readonly ground: (x: number, z: number) => number, water: (x: number, z: number) => number,
    /** místo mimo průjezdný profil tramvají, (ox, oz) = směr od koleje; koleje z OSM se načítají po dlaždicích */
    private readonly fit: (x: number, z: number, ox: number, oz: number, mode: string) => { x: number; z: number } | null = (x, z) => ({ x, z })) {
    const meshes = new Map<string, MergeMesh>();
    const pontoon = pontoonMesh();
    for (const st of stops) {
      const gy = ground(st.x, st.z);
      let m = meshes.get(st.mode);
      if (!m) { m = stopPoleMesh(st.mode); meshes.set(st.mode, m); }
      if (st.mode === 'ferry') {
        const wl = water(st.x, st.z);
        this.pieces.push({ x: st.x, y: Math.max(wl, gy), z: st.z, h: st.h, m, r: STOP_POLE_DRAW_M, mode: st.mode });
        this.pieces.push({ x: st.x, y: wl, z: st.z, h: 0, m: pontoon, r: PONTOON_DRAW_M, mode: st.mode });
      } else {
        this.pieces.push({ x: st.x, y: gy, z: st.z, h: st.h, m, r: STOP_POLE_DRAW_M, mode: st.mode });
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
      add(p.m, at.x, at.x === p.x && at.z === p.z ? p.y : this.ground(at.x, at.z), at.z, p.h);
      n++;
    }
    this.drawn = n;
  }
}
