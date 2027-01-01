import * as THREE from 'three';
import type { Collision, Seg } from './Collision';
import type { LandmarkBatches } from './Landmarks';
import type { LandmarkStep } from './landmarkQueue';
import { applyLampLight } from './lampLight';
import { applySnow } from './surfaceWeather';
import { pointInRing } from '../core/util';
import {
  cemeteryStoneCells, cemeteryStoneLod, cemeteryStones, cemeteryVisible, cemeteryWalls, CEMETERY_CENTER,
  type CemeteryLayout, type StoneCell,
} from './josefovCemeteryLayout';

const wallMat = new THREE.MeshStandardMaterial({ color: '#b5a99a' });
const capMat = new THREE.MeshStandardMaterial({ color: '#9e9082' });
const baseMat = new THREE.MeshStandardMaterial({ color: '#877b6b' });
const mouldingMat = new THREE.MeshStandardMaterial({ color: '#c4b8a6' });
const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
applyLampLight(stoneMat, 'object');
applySnow(stoneMat, 0.85);

function buildWalls(collision: Collision, data: ReturnType<typeof cemeteryWalls>, lod: number): THREE.Group {
  const g = new THREE.Group(), detail = lod === 0;
  function add(geo: THREE.BufferGeometry, mat: THREE.Material): void { g.add(new THREE.Mesh(geo, mat)); }
  for (const w of data) {
    const { ax, az, bx, bz } = w;
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), a = -Math.atan2(dz, dx);
    const n = Math.ceil(len / [5, 10, 17][lod]), size = len / n;
    const h = w.arcaded ? 3.78 : 2.58;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const x = ax + dx * t0, z = az + dz * t0;
      const by = collision.groundAt(x, z).y, delta = collision.groundAt(ax + dx * t1, az + dz * t1).y - by;
      const transform = (geo: THREE.BufferGeometry) => geo.rotateY(a).translate(x, by, z);
      const strip = (lo: number, hi: number, d: number, mat: THREE.Material) => {
        const s = new THREE.Shape([
          new THREE.Vector2(-0.15, lo), new THREE.Vector2(size + 0.15, lo + delta),
          new THREE.Vector2(size + 0.15, hi + delta), new THREE.Vector2(-0.15, hi),
        ]);
        add(transform(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2)), mat);
      };
      strip(-1, lod === 2 ? h : h - 0.12, 0.48, wallMat);
      if (lod < 2) strip(h - 0.16, h, 0.65, capMat);
      if (w.arcaded && detail) strip(-0.1, 0.6, 0.54, baseMat);
    }

    if (!detail || !w.arcaded) continue;
    // Slepé arkády po uliční straně: omítané pilastry, patky a mělký půlkruhový pás.
    const bays = Math.max(1, Math.round(len / 2.05)), width = len / bays;
    for (let i = 0; i < bays; i++) {
      const t = (i + 0.5) / bays, x = ax + dx * t, z = az + dz * t;
      const y = collision.groundAt(x, z).y;
      const r = Math.min(0.9, width * 0.42), spring = h - r - 0.45;
      const face = (geo: THREE.BufferGeometry) => geo.rotateY(a).translate(x, y, z);
      // Vně obrysu po směru normály doprava v lokální rovině (záporné z tohoto rámce).
      add(face(new THREE.RingGeometry(r - 0.13, r, 8, 1, 0, Math.PI).rotateY(Math.PI).translate(0, spring, -0.258)), mouldingMat);
      for (const sign of [-1, 1]) add(face(new THREE.BoxGeometry(0.13, spring - 0.59, 0.12)
        .translate(sign * (r - 0.065), (spring + 0.59) / 2, -0.26)), mouldingMat);
    }
  }
  return g;
}

// Trapezové a mírně asymetrické hranoly: 10 trojúhelníků bez zakrytého spodku.
const silhouettes = [
  [-0.48, 0.48, -0.43, 0.47, 1, 0.88], [-0.50, 0.50, -0.36, 0.40, 0.99, 1],
  [-0.49, 0.50, -0.52, 0.38, 0.91, 1], [-0.48, 0.48, -0.51, 0.53, 1, 0.89],
];
function stoneTemplates() {
  return silhouettes.map(([l, r, tl, tr, lh, rh]) => {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape([
      new THREE.Vector2(l, 0), new THREE.Vector2(r, 0), new THREE.Vector2(tr, rh), new THREE.Vector2(tl, lh),
    ]), { depth: 1, bevelEnabled: false }).translate(0, -0.07, -0.5);
    const { position, normal } = geo.attributes;
    const faces: number[] = [];
    for (let i = 0; i < position.count; i += 3) if (normal.getY(i) > -0.98) faces.push(i, i + 1, i + 2);
    return { geo, position, normal, faces };
  });
}

/** V každé buňce je řídké LOD na začátku bufferu, bez další geometrie nebo průchodu. */
function buildGravestones(collision: Collision, { stones }: StoneCell, templates: ReturnType<typeof stoneTemplates>) {
  const palette = ['#9c9788', '#777970', '#aba18f', '#878777', '#938573', '#62655e'].map((c) => new THREE.Color(c));
  const ordered = [...stones.filter((s) => s.sparse), ...stones.filter((s) => !s.sparse)];
  const n = ordered.reduce((total, s) => total + templates[s.variant].faces.length, 0);
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), color = new Float32Array(n * 3);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), m = new THREE.Matrix4(), nm = new THREE.Matrix3();
  const rot = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Vector3();
  let ix = 0, sparse = 0;
  for (const s of ordered) {
    const t = templates[s.variant], tone = palette[s.tone], y = collision.groundAt(s.x, s.z).y;
    rot.setFromEuler(e.set(s.tx, s.yaw, s.tz, 'YXZ'));
    m.compose(p.set(s.x, y - 0.07, s.z), rot, q.set(s.w, s.h, s.d));
    nm.getNormalMatrix(m);
    for (const i of t.faces) {
      p.fromBufferAttribute(t.position, i).applyMatrix4(m).toArray(position, ix);
      q.fromBufferAttribute(t.normal, i).applyNormalMatrix(nm).toArray(normal, ix);
      const shade = t.position.getY(i) > 0.18 ? 1 : 0.78;
      c.set(tone.r, tone.g, tone.b).multiplyScalar(shade).toArray(color, ix);
      ix += 3;
    }
    if (s.sparse) sparse = ix / 3;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, stoneMat);
  mesh.receiveShadow = true;
  mesh.visible = false;
  return { mesh, full: n, sparse, level: 2 };
}

/** kolik kroků si rozdělí geometrie náhrobků */
const STONE_STEPS = 3;

/**
 * Stavba po krocích (`LandmarkStep`): plné zdi hned, pak hrubší úrovně a rozmístění kamenů, náhrobky po skupinách
 * buněk a nakonec zveřejnění naráz. Do posledního kroku není nic ve scéně, v dávkách ani v kolizích.
 */
export function buildJosefovCemetery(parent: THREE.Group, batches: LandmarkBatches, collision: Collision, layout: CemeteryLayout): LandmarkStep {
  const walls = cemeteryWalls(layout);
  const levels: THREE.Group[] = [];
  const cells: (ReturnType<typeof buildGravestones> & { x: number; z: number; y: number })[] = [];
  let templates: ReturnType<typeof stoneTemplates> = [];
  let todo: StoneCell[] = [];
  const dropTemplates = () => { for (const t of templates.splice(0)) t.geo.dispose(); };
  const drop = () => {
    for (const g of levels.splice(0)) g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const cell of cells.splice(0)) cell.mesh.geometry.dispose();
    dropTemplates();
    todo = [];
  };
  const step = (run: () => LandmarkStep | void): LandmarkStep => ({ finish: run, drop });

  const publish = (): void => {
    const segs: Seg[] = walls.map((w) => {
      const a = collision.groundAt(w.ax, w.az).y, b = collision.groundAt(w.bx, w.bz).y;
      return { ...w, base: Math.min(a, b) - 1, top: Math.max(a, b) + (w.arcaded ? 3.78 : 2.58), id: -1 };
    });
    // dávky jako první: když selžou, nic po sobě nenechají; co selže po nich, se tady vrátí
    const wall = batches.add(levels[0], levels.slice(1));
    const stones = new THREE.Group();
    stones.name = 'josefov:nahrobky';
    try {
      collision.addSegs('josefov:wall', segs);
      for (const cell of cells) stones.add(cell.mesh);
      parent.add(stones);

      const [x, z] = CEMETERY_CENTER, y = collision.groundAt(x, z).y;
      let visible = false;
      batches.setVisible(wall, false);
      stones.visible = false;
      wall.updateView = (cam) => {
        const show = cemeteryVisible(cam.x - x, cam.z - z, cam.y - y);
        if (show !== visible) {
          visible = show;
          batches.setVisible(wall, show);
          stones.visible = show;
        }
        if (!show) return;

        // Za zdí většinu kamenů stejně zakrývá ohrada; u výstupu stačí řídká varianta.
        const inside = pointInRing(cam.x, cam.z, layout.ring);
        for (const cell of cells) {
          const level = cemeteryStoneLod(cam.x - cell.x, cam.z - cell.z, cam.y - cell.y, inside);
          if (cell.level === level) continue;
          cell.level = level;
          const count = level === 0 ? cell.full : level === 1 ? cell.sparse : 0;
          cell.mesh.visible = count > 0;
          cell.mesh.geometry.setDrawRange(0, count);
        }
      };
    } catch (error) {
      parent.remove(stones);
      collision.retractSegs('josefov:wall');
      batches.remove(wall);
      throw error;
    }
  };

  /** náhrobky dalších buněk, dokud v kroku není aspoň `share` kamenů */
  const gravestones = (share: number): LandmarkStep | void => {
    for (let built = 0; todo.length && built < share;) {
      const cell = todo.shift()!;
      built += cell.stones.length;
      const draw = buildGravestones(collision, cell, templates);
      cells.push({ ...draw, x: cell.x, z: cell.z, y: draw.mesh.geometry.boundingSphere!.center.y });
    }
    if (todo.length) return step(() => gravestones(share));
    dropTemplates();
    return step(publish);
  };

  const prepare = (): LandmarkStep => {
    levels.push(buildWalls(collision, walls, 1), buildWalls(collision, walls, 2));
    templates = stoneTemplates();
    const stones = cemeteryStones(layout);
    todo = cemeteryStoneCells(stones);
    return step(() => gravestones(Math.ceil(stones.length / STONE_STEPS)));
  };

  levels.push(buildWalls(collision, walls, 0));
  return step(prepare);
}

export function placeJosefovCemetery(parent: THREE.Group, batches: LandmarkBatches, collision: Collision, layout: CemeteryLayout): void {
  for (let step: LandmarkStep | void = buildJosefovCemetery(parent, batches, collision, layout); step;) step = step.finish();
}
