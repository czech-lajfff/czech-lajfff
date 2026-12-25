import * as THREE from 'three';
import { mergeParts, part } from '../attractions/common';
import { t, type TKey } from '../i18n';
import type { GameCtx } from '../core/ctx';
import type { BuiltInterior, InteriorBuilder, InteriorSpot } from './Interiors';
import { dayOfYear } from '../world/seasons';
import type { InteriorCast } from './interiorPeople';
import { InteriorCollision, type Box } from './InteriorCollision';
import { CHURCH, CHURCH_WINDOW, conventChurch, conventCourt, conventMaterial } from './conventSimple';
import { TOMB, TOMB_PLATE } from './conventPlan';

const ROOM: Box = { x0: -20, x1: 20, z0: -19, z1: 19 };
const UP = new THREE.Vector3(0, 1, 0);
type Point3 = [number, number, number];
type Axis = 'x' | 'z';
type Rotation3 = [number, number, number];
interface VaultCell { x0: number; x1: number; z0: number; z1: number; spring: number; rise: number }

/**
 * Vlastní schematická architektura a nově namalovaná gotická desková malba; žádné fotografie ani kopie děl.
 * Dispozice vychází z plánu areálu NGP: ambit a rajský dvůr, dvoulodí/presbyterium sv. Františka a galerie.
 */
export function buildAnezskyConvent(ctx: GameCtx): InteriorBuilder {
  return (_name, exit): BuiltInterior => {
    const scene = new THREE.Scene();
    scene.name = 'anezsky-convent';
    const sky = new THREE.Color('#182844');
    scene.background = sky;

    const parts: THREE.BufferGeometry[] = [];
    const colliders: Box[] = [];
    const glassPositions: number[] = [];
    const glassColors: number[] = [];
    const artPositions: number[] = [];
    const artUvs: number[] = [];
    const vaultColor = '#eeeae2';
    const ribColor = '#aa9a7d';
    const wallColor = '#f3f0e9';
    const stone = '#c6bdac';
    const trim = '#9b8868';
    const warmStone = '#b4a389';
    const wood = '#65472f';
    const darkWood = '#473225';

    const addPart = (geometry: THREE.BufferGeometry, color: string, pos: Point3 = [0, 0, 0], rot: Rotation3 = [0, 0, 0]) => {
      parts.push(part(geometry, { color, pos, rot }));
    };
    const box = (w: number, h: number, d: number, p: Point3, color: string, solid = false, rot: Rotation3 = [0, 0, 0]) => {
      addPart(new THREE.BoxGeometry(w, h, d), color, p, rot);
      if (solid) colliders.push({ x0: p[0] - w / 2, x1: p[0] + w / 2, z0: p[2] - d / 2, z1: p[2] + d / 2 });
    };
    const wallBox = (x0: number, x1: number, z0: number, z1: number, height: number, color = wallColor, y0 = 0, solid = y0 === 0) => {
      box(x1 - x0, height, z1 - z0, [(x0 + x1) / 2, y0 + height / 2, (z0 + z1) / 2], color, solid);
    };
    const cylinder = (top: number, bottom: number, h: number, p: Point3, color: string, segments = 10) => {
      addPart(new THREE.CylinderGeometry(top, bottom, h, segments), color, p);
    };
    const sphere = (r: number, p: Point3, color: string, scale: Point3 = [1, 1, 1], rot: Rotation3 = [0, 0, 0]) => {
      addPart(new THREE.SphereGeometry(r, 10, 7), color, p, rot);
      const g = parts[parts.length - 1]!;
      if (scale[0] !== 1 || scale[1] !== 1 || scale[2] !== 1) {
        // Geometry is already transformed by `part`; apply only the local ellipsoid scale around its centre.
        const c = new THREE.Vector3(...p);
        g.translate(-c.x, -c.y, -c.z).scale(...scale).translate(c.x, c.y, c.z);
        g.computeVertexNormals();
      }
    };
    const torus = (radius: number, tube: number, p: Point3, color: string, rot: Rotation3 = [0, 0, 0], segments = 18) => {
      addPart(new THREE.TorusGeometry(radius, tube, 6, segments), color, p, rot);
    };
    const tube = (curve: THREE.Curve<THREE.Vector3>, color: string, radius = 0.11, segments = 20) => {
      addPart(new THREE.TubeGeometry(curve, segments, radius, 6, false), color);
    };
    const curvedLine = (points: THREE.Vector3[], color: string, radius = 0.11, segments = Math.max(12, points.length * 3)) => {
      tube(new THREE.CatmullRomCurve3(points), color, radius, segments);
    };
    const beam = (a: THREE.Vector3, b: THREE.Vector3, radius: number, color: string, segments = 7) => {
      const dir = b.clone().sub(a);
      const length = dir.length();
      if (length < 1e-4) return;
      const geometry = new THREE.CylinderGeometry(radius, radius, length, segments, 1, false);
      geometry.translate(0, length / 2, 0);
      geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
      addPart(geometry, color, [a.x, a.y, a.z]);
    };
    const wallPoint = (axis: Axis, plane: number, along: number, y: number): THREE.Vector3 => axis === 'x'
      ? new THREE.Vector3(plane, y, along)
      : new THREE.Vector3(along, y, plane);
    const pointedArch = (axis: Axis, plane: number, along: number, baseY: number, span: number, rise: number,
      color: string, radius = 0.105, offset = 0, segments = 14) => {
      const half = span / 2;
      const left = wallPoint(axis, plane + offset, along - half, baseY);
      const apex = wallPoint(axis, plane + offset, along, baseY + rise);
      const right = wallPoint(axis, plane + offset, along + half, baseY);
      const leftControl = wallPoint(axis, plane + offset, along - half * 0.19, baseY + rise * 0.92);
      const rightControl = wallPoint(axis, plane + offset, along + half * 0.19, baseY + rise * 0.92);
      tube(new THREE.QuadraticBezierCurve3(left, leftControl, apex), color, radius, segments);
      tube(new THREE.QuadraticBezierCurve3(apex, rightControl, right), color, radius, segments);
    };

    /** A gently groined cap bounded by the same arch on all four sides. */
    const addVaultCell = (x0: number, x1: number, z0: number, z1: number, spring: number, rise: number): VaultCell => {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const hw = (x1 - x0) / 2, hd = (z1 - z0) / 2;
      const n = 7;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const positions: number[] = [], indices: number[] = [];
        for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
          const u = i / n, v = j / n;
          const y = spring + rise * Math.sqrt(Math.max(0, 1 - (u * v) ** 2));
          positions.push(cx + sx * hw * u, y, cz + sz * hd * v);
          if (i < n && j < n) {
            const a = i * (n + 1) + j, b = a + n + 1;
            indices.push(a, a + 1, b, a + 1, b + 1, b);
          }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        addPart(geometry, vaultColor);

        // Four diagonal ribs run from the corner capitals into the common boss.
        const rib: THREE.Vector3[] = [];
        for (let k = 0; k <= 10; k++) {
          const u = 1 - k / 10;
          rib.push(new THREE.Vector3(cx + sx * hw * u, spring + rise * Math.sqrt(Math.max(0, 1 - u ** 4)), cz + sz * hd * u));
        }
        curvedLine(rib, ribColor, 0.105, 20);
      }
      box(0.25, 0.14, 0.25, [cx, spring + rise - 0.055, cz], trim);
      sphere(0.10, [cx, spring + rise + 0.01, cz], '#b9a176', [1, 0.62, 1]);
      return { x0, x1, z0, z1, spring, rise };
    };
    /** Transverse and longitudinal pasy; shared field edges are generated only once. */
    const addVaultEdgeRibs = (cells: VaultCell[], color = ribColor, radius = 0.13) => {
      const seen = new Set<string>();
      for (const c of cells) {
        const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
        const edges: { axis: Axis; plane: number; start: number; end: number }[] = [
          { axis: 'x', plane: c.x0, start: c.z0, end: c.z1 }, { axis: 'x', plane: c.x1, start: c.z0, end: c.z1 },
          { axis: 'z', plane: c.z0, start: c.x0, end: c.x1 }, { axis: 'z', plane: c.z1, start: c.x0, end: c.x1 },
        ];
        for (const edge of edges) {
          const key = `${edge.axis}:${edge.plane.toFixed(3)}:${edge.start.toFixed(3)}:${edge.end.toFixed(3)}:${c.spring.toFixed(2)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const points: THREE.Vector3[] = [];
          for (let i = 0; i <= 16; i++) {
            const t = i / 16, along = edge.start + (edge.end - edge.start) * t;
            const q = (along - (edge.axis === 'x' ? cz : cx)) / ((edge.end - edge.start) / 2);
            points.push(wallPoint(edge.axis, edge.plane, along, c.spring + c.rise * Math.sqrt(Math.max(0, 1 - q * q))));
          }
          curvedLine(points, color, radius, 20);
        }
      }
    };

    /** Half-metre-scale flagstones as one vertex-coloured mesh (no thousands of separate draw calls). */
    const tileSize = 0.42, grout = 0.028;
    const floorPositions: number[] = [], floorColors: number[] = [], floorNormals: number[] = [];
    const pale = new THREE.Color('#ddd9d1'), paleAlt = new THREE.Color('#d3cfc7');
    for (let x = ROOM.x0; x < ROOM.x1 - 1e-4; x += tileSize) for (let z = ROOM.z0; z < ROOM.z1 - 1e-4; z += tileSize) {
      const x1 = Math.min(ROOM.x1, x + tileSize), z1 = Math.min(ROOM.z1, z + tileSize);
      const mx = (x + x1) / 2, mz = (z + z1) / 2;
      if ((mx > -6.17 && mx < 6.17 && mz > -6.02 && mz < 6.02) || x1 <= CHURCH.x1) continue;
      const ix = Math.round((x - ROOM.x0) / tileSize), iz = Math.round((z - ROOM.z0) / tileSize);
      const col = ((ix + iz) % 2 ? pale : paleAlt).clone().multiplyScalar(0.985 + ((ix * 13 + iz * 7) % 5) * 0.008);
      const xa = x + grout / 2, xb = x1 - grout / 2, za = z + grout / 2, zb = z1 - grout / 2;
      for (const [px, pz] of [[xa, za], [xa, zb], [xb, zb], [xa, za], [xb, zb], [xb, za]]) {
        floorPositions.push(px, 0.022, pz); floorNormals.push(0, 1, 0); floorColors.push(col.r, col.g, col.b);
      }
    }
    const floorTiles = new THREE.BufferGeometry();
    floorTiles.setAttribute('position', new THREE.Float32BufferAttribute(floorPositions, 3));
    floorTiles.setAttribute('normal', new THREE.Float32BufferAttribute(floorNormals, 3));
    floorTiles.setAttribute('color', new THREE.Float32BufferAttribute(floorColors, 3));
    floorTiles.computeBoundingSphere();
    parts.push(floorTiles);
    box(40, 0.18, 38, [0, -0.09, 0], '#aaa59b');

    // Rajský dvůr: lawn and two paths forming a cross; walls, roof, stone ring and the old fruit tree come from conventSimple.ts.
    box(12.25, 0.035, 12.05, [0, 0.018, 0], '#63805a');
    box(0.92, 0.055, 12.0, [0, 0.062, 0], '#d2cabb');
    box(12.2, 0.055, 0.92, [0, 0.062, 0], '#d2cabb');
    parts.push(...conventCourt(dayOfYear(ctx.time?.date ?? new Date())));

    // The outer shell and the true entrance; the closed door leaf prevents rays into a dark void.
    wallBox(-20, -19.66, -18.85, 18.85, 8.2);
    wallBox(19.66, 20, -18.85, 18.85, 8.2);
    wallBox(-20, 20, -19.02, -18.68, 8.2);
    wallBox(-20, -1.62, 18.68, 19.02, 8.2);
    wallBox(1.62, 20, 18.68, 19.02, 8.2);
    wallBox(-1.62, 1.62, 18.68, 19.02, 4.1, wallColor, 4.1, false);
    for (const x of [-1.62, 1.62]) {
      box(0.28, 4.05, 0.4, [x, 2.025, 18.50], trim, true);
      box(0.42, 0.22, 0.54, [x, 4.18, 18.48], warmStone);
    }
    // Closed oak leaves and simple brass handles: the visit still exits through the existing interaction point.
    box(1.47, 3.85, 0.12, [-0.75, 1.94, 18.48], '#533a2a');
    box(1.47, 3.85, 0.12, [0.75, 1.94, 18.48], '#60432e');
    box(0.07, 3.75, 0.04, [0, 1.92, 18.39], '#a78b5e');
    sphere(0.07, [-0.20, 1.96, 18.34], '#c9aa66', [0.55, 1, 0.55]);
    sphere(0.07, [0.20, 1.96, 18.34], '#c9aa66', [0.55, 1, 0.55]);
    pointedArch('z', 18.25, 0, 4.15, 3.45, 0.85, trim, 0.10);

    // The church is deliberately taller than the cloister; plaster, stone ribs and windows are separate tones.
    wallBox(-19.85, -19.66, -13.7, 13.7, 4.4, wallColor, 8.2, false);
    wallBox(-19.85, -10.7, -13.87, -13.53, 12.6);
    wallBox(-19.85, -10.7, 13.53, 13.87, 12.6);
    // Entry from the cloister, with a solid high wall above a 3.6 m opening.
    wallBox(-10.87, -10.53, -13.7, -1.8, 12.6);
    wallBox(-10.87, -10.53, 1.8, 13.7, 12.6);
    wallBox(-10.87, -10.53, -1.8, 1.8, 8.5, wallColor, 4.1, false);

    // Gallery walls and its open connection to the cloister.
    wallBox(10.53, 10.87, -13.7, -1.8, 8.2);
    wallBox(10.53, 10.87, 1.8, 13.7, 8.2);
    wallBox(10.53, 10.87, -1.8, 1.8, 4.1, wallColor, 4.1, false);
    wallBox(10.7, 19.85, -13.87, -13.53, 8.2);
    wallBox(10.7, 19.85, 13.53, 13.87, 8.2);

    // Four-by-four cloister ring; the central 3 × 3 fields are the open garden, never roofed over.
    const xs = [-10.7, -6.15, -2.05, 2.05, 6.15, 10.7];
    const zs = [-10, -6, -2, 2, 6, 10];
    const ambitCells: VaultCell[] = [];
    for (let ix = 0; ix + 1 < xs.length; ix++) for (let iz = 0; iz + 1 < zs.length; iz++) {
      const x0 = xs[ix]!, x1 = xs[ix + 1]!, z0 = zs[iz]!, z1 = zs[iz + 1]!;
      const courtCell = x0 >= -6.15 && x1 <= 6.15 && z0 >= -6 && z1 <= 6;
      if (!courtCell) ambitCells.push(addVaultCell(x0, x1, z0, z1, 4.82, 1.42));
    }
    // The south approach is itself vaulted, joining the ring to the front door without an uncovered seam.
    const vestibuleXs = [...xs];
    const vestibuleZs = [10, 14.35, 18.66];
    for (let ix = 0; ix + 1 < vestibuleXs.length; ix++) for (let iz = 0; iz + 1 < vestibuleZs.length; iz++) {
      ambitCells.push(addVaultCell(vestibuleXs[ix]!, vestibuleXs[ix + 1]!, vestibuleZs[iz]!, vestibuleZs[iz + 1]!, 4.82, 1.42));
    }
    addVaultEdgeRibs(ambitCells);

    // The public court edge has a knee-high parapet, a row of pointed glazed openings and carved stone tracery.
    wallBox(-10.7, 10.7, -10.17, -9.83, 8.2); // north closure of the ring
    wallBox(-10.87, -10.53, 13.7, 18.68, 8.2); // high, closed sides of the entry approach
    wallBox(10.53, 10.87, 13.7, 18.68, 8.2);
    const courtWindows: { axis: Axis; plane: number; center: number; span: number; into: number }[] = [];
    for (const z of [-6, 6]) for (const x of [-4.1, 0, 4.1]) {
      courtWindows.push({ axis: 'z', plane: z, center: x, span: 4.0, into: z < 0 ? 1 : -1 });
    }
    for (const x of [-6.15, 6.15]) for (const z of [-4, 0, 4]) {
      courtWindows.push({ axis: 'x', plane: x, center: z, span: 4.1, into: x < 0 ? 1 : -1 });
    }
    for (const w of courtWindows) {
      if (w.axis === 'x') box(0.36, 0.92, w.span, [w.plane, 0.46, w.center], stone, true);
      else box(w.span, 0.92, 0.36, [w.center, 0.46, w.plane], stone, true);
      const panePlane = w.plane + w.into * 0.19;
      const bottom = 0.94, topY = 6.19, half = w.span / 2 - 0.42;
      const panePoint = (s: number, y: number) => w.axis === 'x'
        ? [panePlane, y, w.center + s] as Point3
        : [w.center + s, y, panePlane] as Point3;
      const lb = panePoint(-half, bottom), rb = panePoint(half, bottom);
      const lt = panePoint(-half, topY), rt = panePoint(half, topY);
      const tris: Point3[] = [lb, rb, rt, lb, rt, lt];
      for (const p of tris) { glassPositions.push(...p); glassColors.push(0.78, 0.86, 0.84); }
      const jambTop = 4.20, archRise = topY - jambTop - 0.08;
      const framePlane = panePlane + w.into * 0.035;
      beam(wallPoint(w.axis,framePlane,w.center-half,bottom),wallPoint(w.axis,framePlane,w.center-half,jambTop),0.105,warmStone);
      beam(wallPoint(w.axis,framePlane,w.center+half,bottom),wallPoint(w.axis,framePlane,w.center+half,jambTop),0.105,warmStone);
      pointedArch(w.axis, panePlane, w.center, jambTop, half * 2, archRise, warmStone, 0.115, w.into * 0.035);
      const middle = wallPoint(w.axis, panePlane + w.into * 0.04, w.center, bottom);
      const middleTop = wallPoint(w.axis, panePlane + w.into * 0.04, w.center, topY - 0.03);
      beam(middle, middleTop, 0.055, stone);
      const crossLeft = wallPoint(w.axis, panePlane + w.into * 0.04, w.center - half, 2.70);
      const crossRight = wallPoint(w.axis, panePlane + w.into * 0.04, w.center + half, 2.70);
      beam(crossLeft, crossRight, 0.04, stone);
      const rose = wallPoint(w.axis, panePlane + w.into * 0.045, w.center, 4.62);
      const yaw = w.axis === 'z' ? (w.plane < 0 ? 0 : Math.PI) : (w.plane < 0 ? Math.PI / 2 : -Math.PI / 2);
      torus(0.19, 0.045, [rose.x, rose.y, rose.z], stone, [0, yaw, 0], 14);
      // The posts rise from the parapet and capitals receive the diagonal ribs; none is a loose column on the floor.
    }
    const innerSupports = new Set<string>();
    for (const w of courtWindows) {
      const a = w.axis === 'x' ? [w.plane, w.center - w.span / 2] : [w.center - w.span / 2, w.plane];
      const b = w.axis === 'x' ? [w.plane, w.center + w.span / 2] : [w.center + w.span / 2, w.plane];
      for (const [x, z] of [a, b]) innerSupports.add(`${x.toFixed(2)},${z.toFixed(2)}`);
    }
    for (const key of innerSupports) {
      const [x, z] = key.split(',').map(Number) as [number, number];
      const base = 0.9, spring = 4.82, h = spring - base;
      cylinder(0.27, 0.34, h, [x, base + h / 2, z], '#c3b9a8', 10);
      box(0.72, 0.18, 0.72, [x, base + 0.09, z], '#97866d');
      box(0.77, 0.22, 0.77, [x, spring - 0.04, z], warmStone);
      colliders.push({ x0: x - 0.39, x1: x + 0.39, z0: z - 0.39, z1: z + 0.39 });
    }
    // Outer wall corbels line up with the same vault grid, completing the perimeter supports.
    const corbels = new Set<string>();
    for (const c of ambitCells) for (const [x, z] of [[c.x0,c.z0],[c.x0,c.z1],[c.x1,c.z0],[c.x1,c.z1]]) {
      if (Math.abs(x) < 10.69 && Math.abs(z) < 9.99) continue;
      corbels.add(`${x.toFixed(2)},${z.toFixed(2)}`);
    }
    for (const key of corbels) {
      const [x, z] = key.split(',').map(Number) as [number, number];
      // v krajních zdech jen dovnitř ambitu, jinak by konzola trčela i do kostela a galerie
      box(0.62, 0.34, 0.62, [Math.abs(x) > 10.6 ? Math.sign(x) * 10.55 : x, 4.68, z], warmStone);
    }

    // The church's high presbytery: five closed groined bays, a solid apse and pale lancets.
    const churchCells: VaultCell[] = [];
    const churchBays = [-13.7, -1.5 * CHURCH.bay, -0.5 * CHURCH.bay, 0.5 * CHURCH.bay, 1.5 * CHURCH.bay, 13.7], churchZ = [-13.7, -9.13, -4.56, 0, 4.56, 9.13, 13.7];
    for (let i = 0; i + 1 < churchBays.length; i++) churchCells.push(addVaultCell(-19.66, -10.87, churchBays[i]!, churchBays[i + 1]!, 8.92, 2.62));
    addVaultEdgeRibs(churchCells, '#b3a589', 0.15);
    for (const z of churchBays) for (const x of [-19.62, -10.91]) {
      box(0.42, 8.95, 0.44, [x, 4.48, z], '#d1c7b6');
      box(0.78, 0.27, 0.78, [x, 8.85, z], warmStone);
    }
    // Light glass and tracery on both long walls; the plaster behind it stays solid, so there are no voids.
    const churchWindowSpots: THREE.PointLight[] = [];
    for (const z of [-13.52, 13.52]) for (const x of [-18.1, -15.3, -12.5]) {
      const insidePlane = z < 0 ? z + 0.04 : z - 0.04;
      addFixedLancet('z', insidePlane, x, z < 0 ? 0 : Math.PI);
      const light = new THREE.PointLight('#fff2d5', 0, 18, 2);
      light.position.set(x, 7.0, z < 0 ? z + 0.55 : z - 0.55);
      scene.add(light);
      churchWindowSpots.push(light);
    }
    // Pět oken v dlouhé zdi, jedno v každém poli klenby. Kostel je prázdný jako ve skutečnosti, v dlažbě leží jen náhrobek Václava I.
    for (const i of [-2, -1, 0, 1, 2]) addFixedLancet('x', -19.60, i * CHURCH.bay, Math.PI / 2);
    parts.push(...conventChurch());
    box(TOMB.wide * 2, 0.03, TOMB.half * 2, [TOMB.x, 0.015, TOMB.z], '#b3a58a');
    box(TOMB.wide * 2 - 0.5, 0.008, TOMB.half * 2 - 0.5, [TOMB.x, 0.032, TOMB.z], '#d2c5a8');
    box(TOMB_PLATE.wide * 2, 0.008, TOMB_PLATE.half * 2, [TOMB.x, 0.038, TOMB.z], '#5a3a2c');

    // Six matching cross-vaulted gallery fields: white plaster, warmer ribs and no open end walls.
    const galleryCells: VaultCell[] = [];
    for (let i = 0; i + 1 < churchZ.length; i++) galleryCells.push(addVaultCell(10.87, 19.66, churchZ[i]!, churchZ[i + 1]!, 6.35, 1.52));
    addVaultEdgeRibs(galleryCells, '#ad9e84', 0.13);
    for (const z of churchZ) for (const x of [10.91, 19.62]) {
      box(0.42, 6.35, 0.44, [x, 3.18, z], '#d6cebf');
      box(0.75, 0.25, 0.75, [x, 6.30, z], warmStone);
    }

    // Procedural painted panels: eight independent saints and three wings of one original altarpiece.
    const atlas = makePaintingsAtlas();
    const paintingMaterial = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.88, side: THREE.DoubleSide });
    paintingMaterial.userData.shared = true; // vlastní úklid v built.dispose níže
    const wallPanel = (axis: Axis, plane: number, along: number, y: number, yaw: number, index: number,
      width = 0.86, height = 1.34, localOffset = 0, depth = 0.23) => {
      const horizontal = new THREE.Vector3(localOffset, 0, depth).applyAxisAngle(UP, yaw);
      const center = new THREE.Vector3(axis === 'x' ? plane : along, y, axis === 'x' ? along : plane).add(horizontal);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const local = (x: number, yy: number) => new THREE.Vector3(center.x + x * c, center.y + yy, center.z - x * s);
      const bl = local(-width / 2, -height / 2), br = local(width / 2, -height / 2);
      const tr = local(width / 2, height / 2), tl = local(-width / 2, height / 2);
      const points = [bl, br, tr, bl, tr, tl];
      const col = index % 4, row = Math.floor(index / 4);
      const iw = 192, ih = 256, inset = 5;
      const u0 = (col * iw + inset) / (iw * 4), u1 = ((col + 1) * iw - inset) / (iw * 4);
      const vTop = 1 - (row * ih + inset) / (ih * 3), vBottom = 1 - ((row + 1) * ih - inset) / (ih * 3);
      const uv = [[u0,vBottom],[u1,vBottom],[u1,vTop],[u0,vBottom],[u1,vTop],[u0,vTop]];
      for (let i = 0; i < points.length; i++) { const p = points[i]!; artPositions.push(p.x,p.y,p.z); artUvs.push(uv[i]![0]!,uv[i]![1]!); }
    };
    const pictureFrame = (axis: Axis, plane: number, along: number, y: number, yaw: number,
      width: number, height: number, gable: number, centerOffset = 0) => {
      const horizontal = new THREE.Vector3(centerOffset, 0, 0).applyAxisAngle(UP, yaw);
      const c = new THREE.Vector3(axis === 'x' ? plane : along, y, axis === 'x' ? along : plane).add(horizontal);
      const localPoint = (x: number, yy: number, z: number) => new THREE.Vector3(x, yy, z).applyAxisAngle(UP, yaw).add(c);
      const localBox = (x: number, yy: number, z: number, w: number, h: number, d: number, color: string) => {
        const p = localPoint(x, yy, z);
        addPart(new THREE.BoxGeometry(w, h, d), color, [p.x,p.y,p.z], [0,yaw,0]);
      };
      // Dark oak backing and stepped gilded mouldings.
      localBox(0, 0, 0, width + 0.22, height + 0.22, 0.18, darkWood);
      localBox(-width / 2 - 0.035, 0, 0.12, 0.12, height + 0.16, 0.16, wood);
      localBox(width / 2 + 0.035, 0, 0.12, 0.12, height + 0.16, 0.16, wood);
      localBox(0, -height / 2 - 0.035, 0.12, width + 0.18, 0.12, 0.16, wood);
      localBox(-width / 2 + 0.02, 0, 0.19, 0.035, height, 0.035, '#c5a35f');
      localBox(width / 2 - 0.02, 0, 0.19, 0.035, height, 0.035, '#c5a35f');
      localBox(0, -height / 2 + 0.02, 0.19, width, 0.035, 0.035, '#c5a35f');
      const left = localPoint(-width / 2, height / 2, 0.16);
      const apex = localPoint(0, height / 2 + gable, 0.16);
      const right = localPoint(width / 2, height / 2, 0.16);
      beam(left, apex, 0.055, wood); beam(apex, right, 0.055, wood);
      beam(localPoint(-width / 2 + 0.10, height / 2 - 0.02, 0.19), localPoint(0, height / 2 + gable - 0.10, 0.19), 0.022, '#d2b268');
      beam(localPoint(0, height / 2 + gable - 0.10, 0.19), localPoint(width / 2 - 0.10, height / 2 - 0.02, 0.19), 0.022, '#d2b268');
      sphere(0.065, [apex.x, apex.y + 0.04, apex.z], '#c9a75f', [1,1,1]);
    };

    const east = { axis: 'x' as const, plane: 19.66, yaw: -Math.PI / 2 };
    const west = { axis: 'x' as const, plane: 10.87, yaw: Math.PI / 2 };
    // Panels hang in the middle of the vault bays, clear of the wall piers.
    const altarZ = 2.28;
    for (const [i, z] of [-11.4, -6.85, 6.85, 11.4].entries()) {
      pictureFrame(east.axis, east.plane, z, 3.45, east.yaw, 1.02, 1.62, 0.42);
      wallPanel(east.axis, east.plane, z, 3.43, east.yaw, i, 0.76, 1.30);
      pictureFrame(west.axis, west.plane, z, 3.45, west.yaw, 1.02, 1.62, 0.42);
      wallPanel(west.axis, west.plane, z, 3.43, west.yaw, i + 4, 0.76, 1.30);
    }
    // One broad, three-wing altarpiece with carved vimperg, gold moulding and three separate painted panels.
    pictureFrame(east.axis, east.plane, altarZ, 3.58, east.yaw, 3.74, 2.35, 0.62);
    for (const [wing, offset] of [[8, -1.22], [9, 0], [10, 1.22]] as const) {
      const localAngle = offset < 0 ? 0.12 : offset > 0 ? -0.12 : 0;
      wallPanel(east.axis, east.plane, altarZ, 3.47, east.yaw + localAngle, wing, 1.10, 1.83, offset, 0.26);
    }
    for (const offset of [-0.62, 0.62]) {
      const a = new THREE.Vector3(offset, 2.45 / 2 - 0.1, 0.22).applyAxisAngle(UP, east.yaw).add(new THREE.Vector3(19.66,3.58,altarZ));
      const b = new THREE.Vector3(offset, -2.45 / 2 + 0.1, 0.22).applyAxisAngle(UP, east.yaw).add(new THREE.Vector3(19.66,3.58,altarZ));
      beam(a,b,0.035,'#c9a760');
    }

    // Five distinct hand-carved wooden figures, with S-curved robes, heads, hands and visible folds.
    const robeColors = ['#8b623b','#72543a','#986e43','#7c5940','#a07749'];
    const handColors = ['#c39a68','#ad835c','#c8a16e','#b98d60','#c29a69'];
    const poseSets: [Point3,Point3,Point3,Point3,Point3,Point3][] = [
      [[-0.24,1.42,0],[-0.47,1.10,0.18],[-0.62,0.84,0.30],[0.24,1.42,0],[0.43,1.62,0.17],[0.53,1.83,0.24]],
      [[-0.24,1.42,0],[-0.40,1.18,0.25],[-0.11,1.13,0.39],[0.24,1.42,0],[0.40,1.18,0.25],[0.11,1.13,0.39]],
      [[-0.24,1.42,0],[-0.38,1.12,0.34],[-0.17,1.00,0.43],[0.24,1.42,0],[0.38,1.12,0.34],[0.17,1.00,0.43]],
      [[-0.24,1.42,0],[-0.43,1.24,0.18],[-0.56,0.92,0.30],[0.24,1.42,0],[0.40,1.76,0.25],[0.42,2.00,0.28]],
      [[-0.24,1.42,0],[-0.45,1.61,0.20],[-0.64,1.76,0.30],[0.24,1.42,0],[0.14,1.15,0.32],[0.06,1.24,0.40]],
    ];
    const makeRobe = (index: number) => {
      const profile: [number,number,number,number][] = [
        [0.02,0.39,0.31,0.00],[0.18,0.42,0.33,0.05],[0.52,0.35,0.28,0.18],
        [0.90,0.26,0.22,0.29],[1.22,0.29,0.23,0.18],[1.52,0.36,0.26,0.04],[1.68,0.32,0.24,-0.07],
      ];
      const radial = 14, positions: number[] = [], indices: number[] = [];
      for (const [y,rx,rz,off] of profile) for (let j=0;j<radial;j++) {
        const a=j/radial*Math.PI*2, ripple=0.025*Math.cos(a*6+index*0.7)*(1-y/2.5);
        positions.push(off+(rx+ripple)*Math.cos(a),y,(rz+ripple)*Math.sin(a));
      }
      for(let i=0;i+1<profile.length;i++) for(let j=0;j<radial;j++) {
        const a=i*radial+j,b=i*radial+(j+1)%radial,c=(i+1)*radial+j,d=(i+1)*radial+(j+1)%radial;
        indices.push(a,c,b,b,c,d);
      }
      const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3)); g.setIndex(indices); g.computeVertexNormals();
      return g;
    };
    const sculpture = (index: number, x: number, z: number, yaw: number, inCase: boolean) => {
      const baseY = 0.78, origin = new THREE.Vector3(x, baseY, z);
      const quat = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
      const statuePart = (g: THREE.BufferGeometry, color: string) => {
        g.applyMatrix4(new THREE.Matrix4().compose(origin, quat, new THREE.Vector3(1,1,1)));
        addPart(g,color);
      };
      const localPoint = (p: Point3) => new THREE.Vector3(...p).applyQuaternion(quat).add(origin);
      const localTube = (points: Point3[], color: string, radius: number) => {
        const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
        statuePart(new THREE.TubeGeometry(path,16,radius,6,false),color);
      };
      box(1.05,0.16,1.05,[x,0.08,z],darkWood,true);
      box(0.82,0.48,0.82,[x,0.40,z],index%2?'#8b7658':'#927c5d',true);
      box(1.14,0.16,1.14,[x,0.72,z],'#b49b70');
      if (inCase) {
        const hx=0.67,hz=0.69,lo=0.82,hi=3.46;
        const a=[x-hx,lo,z-hz] as Point3,b=[x+hx,lo,z-hz] as Point3,c=[x+hx,hi,z-hz] as Point3,d=[x-hx,hi,z-hz] as Point3;
        const e=[x-hx,lo,z+hz] as Point3,f=[x+hx,lo,z+hz] as Point3,g=[x+hx,hi,z+hz] as Point3,h=[x-hx,hi,z+hz] as Point3;
        pushGlassQuad(a,b,c,d); pushGlassQuad(f,e,h,g); pushGlassQuad(a,e,f,b); pushGlassQuad(d,c,g,h); pushGlassQuad(a,d,h,e);
        box(1.42,0.11,1.46,[x,hi,z],'#7d674b');
        for(const sx of [-1,1])for(const sz of [-1,1]) box(0.045,hi-lo,0.045,[x+sx*(hx-0.025),(hi+lo)/2,z+sz*(hz-0.025)],'#b39a67');
      }
      statuePart(makeRobe(index),robeColors[index]!);
      // Carved fold ridges follow the S-curve of the mantle down to its hem.
      const foldY=[0.10,0.28,0.52,0.82,1.12,1.42,1.62];
      for(let i=0;i<7;i++) {
        const theta=Math.PI/2+(i-3)*0.34;
        const path:Point3[]=foldY.map(y=>{
          const p=profileAt(y,index), ripple=0.045;
          return [p.off+(p.rx+ripple)*Math.cos(theta),y,(p.rz+ripple)*Math.sin(theta)] as Point3;
        });
        localTube(path,i%2?'#60432e':'#d1a664',0.024);
      }
      // Neck, carved hair/veil, warm wooden face and a small turned nose.
      statuePart(new THREE.CylinderGeometry(0.11,0.13,0.22,8).translate(0,1.75,0), '#9b744c');
      const headX=[-0.02,0.04,-0.06,0.07,-0.03][index]!;
      statuePart(new THREE.SphereGeometry(1,12,9).scale(0.25,0.30,0.24).translate(headX,2.05,0),handColors[index]!);
      statuePart(new THREE.SphereGeometry(1,10,8).scale(0.28,0.33,0.25).translate(headX,2.11,-0.045),darkWood);
      statuePart(new THREE.ConeGeometry(0.055,0.13,5).rotateX(Math.PI/2).translate(headX,2.03,0.22),handColors[index]!);
      for(const s of [-1,1]) statuePart(new THREE.SphereGeometry(0.018,6,5).translate(headX+s*0.075,2.10,0.205),'#473528');
      statuePart(new THREE.TorusGeometry(0.31,0.045,6,20).translate(headX,2.10,-0.20),index%2?'#a98a50':'#b79a5c');
      const pose=poseSets[index]!;
      for(const [shoulder,elbow,hand] of [[pose[0],pose[1],pose[2]],[pose[3],pose[4],pose[5]]] as [Point3,Point3,Point3][]) {
        localTube([shoulder,elbow,hand],robeColors[index]!,0.085);
        const hp=localPoint(hand);
        sphere(0.09,[hp.x,hp.y,hp.z],handColors[index]!,[1,1,0.92]);
      }
      if(index===2) {
        const book=new THREE.BoxGeometry(0.36,0.29,0.10).translate(0.10,1.02,0.34);
        statuePart(book,'#593a28');
        statuePart(new THREE.BoxGeometry(0.035,0.27,0.12).translate(0.10,1.02,0.405),'#c6a56a');
      }
      if(index===4) {
        const staff=new THREE.CylinderGeometry(0.035,0.04,1.25,7).translate(-0.47,1.17,0.20);
        statuePart(staff,'#69472c');
        statuePart(new THREE.SphereGeometry(0.08,8,6).translate(-0.47,1.82,0.20),'#c6a76c');
      }
    };
    const profileAt=(y:number,index:number)=>{
      const profile:[number,number,number,number][]=[[0.02,0.39,0.31,0],[0.18,0.42,0.33,0.05],[0.52,0.35,0.28,0.18],[0.90,0.26,0.22,0.29],[1.22,0.29,0.23,0.18],[1.52,0.36,0.26,0.04],[1.68,0.32,0.24,-0.07]];
      let i=0;while(i+1<profile.length&&profile[i+1]![0]<y)i++;
      const a=profile[i]!,b=profile[Math.min(i+1,profile.length-1)]!,u=(y-a[0])/Math.max(1e-4,b[0]-a[0]);
      return {rx:a[1]+(b[1]-a[1])*u,rz:a[2]+(b[2]-a[2])*u,off:a[3]+(b[3]-a[3])*u+Math.sin(y*2.6+index)*0.02};
    };
    sculpture(0,15.15,-7.1,Math.PI/2,true);
    sculpture(1,15.15,0,Math.PI/2,true);
    sculpture(2,15.15,7.1,Math.PI/2,true);
    sculpture(3,14.1,-10.8,-Math.PI/2,false);
    sculpture(4,14.1,10.8,-Math.PI/2,false);

    // Continuous shallow skylight glass on the arcade and transparent vitrines; ray tests still hit these surfaces.
    const glassGeometry = new THREE.BufferGeometry();
    glassGeometry.setAttribute('position',new THREE.Float32BufferAttribute(glassPositions,3));
    glassGeometry.setAttribute('color',new THREE.Float32BufferAttribute(glassColors,3));
    glassGeometry.computeVertexNormals();

    // Wall-mounted carved frames, then a single atlas-mapped mesh for all original paintings.
    const architecture = new THREE.Mesh(mergeParts(parts),conventMaterial());
    architecture.name='anezsky:architecture-and-original-art';
    architecture.frustumCulled=false;
    architecture.receiveShadow=true;
    scene.add(architecture);
    const windowMaterial = new THREE.MeshBasicMaterial({color:'#d7e8e5',transparent:true,opacity:0.17,depthWrite:false,side:THREE.DoubleSide,vertexColors:true});
    windowMaterial.userData.shared = true; // vlastní úklid v built.dispose níže
    const windowGlass = new THREE.Mesh(glassGeometry,windowMaterial);
    windowGlass.name='anezsky:cloister-and-vitrine-glass';
    windowGlass.renderOrder=2;
    windowGlass.frustumCulled=false;
    scene.add(windowGlass);
    const artGeometry = new THREE.BufferGeometry();
    artGeometry.setAttribute('position',new THREE.Float32BufferAttribute(artPositions,3));
    artGeometry.setAttribute('uv',new THREE.Float32BufferAttribute(artUvs,2));
    artGeometry.computeVertexNormals();
    const paintings = new THREE.Mesh(artGeometry,paintingMaterial);
    paintings.name='anezsky:canvas-paintings';
    paintings.frustumCulled=false;
    scene.add(paintings);

    const hemisphere = new THREE.HemisphereLight('#f1f5f8','#837c70',0.95);
    scene.add(hemisphere);
    const sunlight = new THREE.DirectionalLight('#fff0d2',0.8);
    sunlight.position.set(-14,18,7);
    scene.add(sunlight);
    const churchFill = churchWindowSpots;
    const gallerySpots: THREE.SpotLight[]=[];
    const addSpot=(position:Point3,target:Point3,intensity:number,distance:number,angle:number)=>{
      const light=new THREE.SpotLight('#fff0d4',intensity,distance,angle,0.55,1.45);
      light.position.set(...position);light.target.position.set(...target);scene.add(light,light.target);gallerySpots.push(light);return light;
    };
    addSpot([15.35,7.42,-7.5],[19.25,3.25,-7],26,12,Math.PI/4);
    addSpot([15.35,7.42,2.28],[19.2,3.65,2.28],30,13,Math.PI/4);
    addSpot([15.35,7.42,7.5],[19.25,3.25,7],26,12,Math.PI/4);
    // Slim ceiling rail and small bronze heads, aimed at panels rather than hanging like shelves.
    box(0.055,0.055,18.5,[15.55,7.68,0],'#665640');
    for(const z of [-7.5,0,7.5]) cylinder(0.105,0.14,0.18,[15.55,7.48,z],'#9b8058',8);

    const clearDay=new THREE.Color('#74b5e5'), cloudDay=new THREE.Color('#b5c0c5');
    const clearNight=new THREE.Color('#14233f'), cloudNight=new THREE.Color('#353842');
    const dusk=new THREE.Color('#d58f71'), daytimeSky=new THREE.Color();
    const updateLight=(cloud:number,elevation:number)=>{
      const solar=Math.sin(elevation);
      const day=THREE.MathUtils.smoothstep(solar,-0.08,0.27);
      const twilight=Math.exp(-(((solar-0.035)/0.19)**2))*(1-day*0.52);
      sky.copy(clearNight).lerp(cloudNight,Math.min(1,cloud*0.75));
      daytimeSky.copy(clearDay).lerp(cloudDay,Math.min(1,cloud*0.82));
      sky.lerp(daytimeSky,day);
      sky.lerp(dusk,twilight*0.5);
      hemisphere.intensity=0.34+day*0.82;
      sunlight.intensity=day*(1-cloud*0.68)*1.05;
      churchFill.forEach(light=>{light.intensity=day*(1-cloud*0.45)*20;});
      // Gallery spots remain on after hours; exterior sky and church window light follow game time/weather.
      gallerySpots.forEach((light,i)=>{light.intensity=[26,30,26][i]??24;});
    };
    updateLight(0.08,Math.PI/2);

    // v Ultra jsou místo vlastních maleb a plastik reprodukce a skeny odlitků, popisek patří k tomu, co je právě vidět
    const stop=(x:number,z:number,label:TKey,note:TKey,ultra=note,ultraLabel=label):InteriorSpot=>({x,z,label:()=>t(paintings.visible?label:ultraLabel),action:()=>ctx.hud.notify(t(paintings.visible?note:ultra),'info',7000)});
    const spots:InteriorSpot[]=[
      {x:0,z:17.1,label:()=>t('interior.leave'),action:exit},
      stop(8.7,8.6,'anezh.ambit','anezh.ambitInfo'),
      stop(-13.0,0,'anezh.church','anezh.churchInfo'),
      stop(13.3,0,'anezh.gallery','anezh.galleryInfo','anezh.galleryUltra'),
      stop(15.1,-5.3,'anezh.sculpture','anezh.sculptureInfo','anezh.sculptureUltra','anezh.castsUltra'),
      stop(13.7,-11.2,'anezh.lapidary','anezh.lapidaryInfo','anezh.ecclesiaUltraInfo','anezh.ecclesiaUltra'),
    ];
    const cast:InteriorCast={
      kind:'museum',uniform:0x464a52,
      staff:[{x:11.75,z:0,heading:-Math.PI/2}],
      seats:[],routes:[],
      stands:[
        {x:17.15,z:-11.2,heading:Math.PI/2},{x:17.15,z:-6.6,heading:Math.PI/2},
        {x:17.15,z:6.6,heading:Math.PI/2},{x:17.15,z:11.2,heading:Math.PI/2},
        {x:12.95,z:-11.2,heading:-Math.PI/2},{x:12.95,z:-6.6,heading:-Math.PI/2},
        {x:12.95,z:6.6,heading:-Math.PI/2},{x:12.95,z:11.2,heading:-Math.PI/2},
        {x:16.9,z:1.3,heading:Math.PI/2},{x:16.9,z:3.2,heading:Math.PI/2},
      ],
    };
    const built:BuiltInterior={
      scene,collision:new InteriorCollision(ROOM,colliders),spots,spawn:{x:0,z:16.3},cast,updateLight,
      ultra:{type:'convent',W:40,D:38,H:12.2,seed:1231,day:dayOfYear(ctx.time?.date ?? new Date()),tables:[],furniture:architecture,hemi:hemisphere,
        replaced:[windowGlass,paintings,sunlight,...churchWindowSpots,...gallerySpots]},
      dispose:()=>{atlas.dispose();paintingMaterial.dispose();windowMaterial.dispose();},
    };
    return built;

    function pushGlassQuad(a:Point3,b:Point3,c:Point3,d:Point3){
      for(const p of [a,b,c,a,c,d]){glassPositions.push(...p);glassColors.push(0.80,0.88,0.86);}
    }

    /** Church window with the same pointed outline as in the detailed version: two lights, a rose and a stone frame. */
    function addFixedLancet(axis:Axis,plane:number,along:number,yaw:number){
      const {half,foot,spring,rise}=CHURCH_WINDOW,front=plane+(plane<0?0.035:-0.035),at=(s:number,y:number)=>wallPoint(axis,front,along+s,y);
      const shape=new THREE.Shape().moveTo(-half,foot).lineTo(half,foot).lineTo(half,spring).quadraticCurveTo(half*0.19,spring+rise*0.92,0,spring+rise).quadraticCurveTo(-half*0.19,spring+rise*0.92,-half,spring);
      addPart(new THREE.ShapeGeometry(shape,4),'#c9d8d6',axis==='x'?[plane,0,along]:[along,0,plane],[0,yaw,0]);
      for(const e of [-half,half])beam(at(e,foot),at(e,spring),0.075,trim,5);
      pointedArch(axis,front,along,spring,half*2,rise,trim,0.085,0,8);
      for(const e of [-half/2,half/2])for(const k of [-half/2,half/2])beam(at(e+k,spring-0.25),at(e,spring+0.35),0.035,trim,4);
      beam(at(0,foot),at(0,spring+0.3),0.045,trim,5);
      for(const y of [4.4,5.6,6.8])beam(at(-half,y),at(half,y),0.02,'#4b4a46',4);
      const rose=at(0,spring+0.62);torus(0.2,0.035,[rose.x,rose.y,rose.z],trim,[0,yaw,0],12);
      const sill=at(0,foot-0.05);box(axis==='x'?0.16:half*2+0.3,0.1,axis==='x'?half*2+0.3:0.16,[sill.x,sill.y,sill.z],trim);
    }
  };
}

/** A small original tempera-like atlas, procedurally painted at runtime on one CanvasTexture. */
function makePaintingsAtlas():THREE.CanvasTexture{
  const cellW=192,cellH=256,canvas=document.createElement('canvas');
  canvas.width=cellW*4;canvas.height=cellH*3;
  const g=canvas.getContext('2d');
  if(!g)throw new Error('Canvas 2D není dostupné pro malby Anežského kláštera.');
  const palettes=[
    ['#345b5b','#743f36','#4f5f83'],['#3d6350','#825239','#5d537a'],['#38586c','#92503e','#5f6544'],
    ['#6a5140','#3e625b','#764e63'],['#4e5d7b','#71533e','#426257'],['#7c4c39','#405f6d','#655238'],
    ['#3d665d','#725046','#4f5b83'],['#76513a','#3f6170','#5b6245'],['#435e78','#87503c','#526c57'],
    ['#795341','#446467','#63507a'],['#45675a','#7d4e3d','#4d5d80'],['#70513a','#425f58','#77505a'],
  ];
  const skin=['#e5c39a','#d5aa7f','#efcca0','#d9b58c','#e4bf90','#d1a17c','#e9c59d','#dcb18a','#edc99d','#d5ad82','#e2bd91','#d5ac83'];
  for(let i=0;i<12;i++){
    const x=(i%4)*cellW,y=Math.floor(i/4)*cellH,colors=palettes[i]!;
    let seed=(0x7f4a7c15^(i*0x9e3779b9))>>>0;
    const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    g.save();g.translate(x,y);
    const gold=g.createLinearGradient(0,0,cellW,cellH);gold.addColorStop(0,'#d7b65c');gold.addColorStop(.46,'#bb9141');gold.addColorStop(1,'#e4c86e');
    g.fillStyle=gold;g.fillRect(0,0,cellW,cellH);
    // Pounced ground: tiny repoussé dots, cross flowers and faint scratched diamonds.
    for(let py=11;py<cellH-7;py+=13)for(let px=8+(Math.floor(py/13)%2)*6;px<cellW-7;px+=13){
      const r=0.55+rnd()*0.85;g.fillStyle=rnd()>.5?'rgba(255,231,147,.72)':'rgba(112,74,25,.34)';
      g.beginPath();g.arc(px,py,r,0,Math.PI*2);g.fill();
      if((Math.round(px+py)+i)%5===0){g.strokeStyle='rgba(246,221,138,.52)';g.lineWidth=.7;g.beginPath();g.moveTo(px-2,py);g.lineTo(px+2,py);g.moveTo(px,py-2);g.lineTo(px,py+2);g.stroke();}
    }
    g.strokeStyle='#efd787';g.lineWidth=3;g.strokeRect(5,5,cellW-10,cellH-10);
    g.strokeStyle='rgba(112,75,29,.62)';g.lineWidth=1;g.strokeRect(10,10,cellW-20,cellH-20);
    const cx=96+((i%3)-1)*3,haloY=72+(i%2)*4;
    // Beaded halo with stamped rays.
    g.strokeStyle='#8d642b';g.lineWidth=8;g.beginPath();g.arc(cx,haloY,31,0,Math.PI*2);g.stroke();
    g.strokeStyle='#ffe69b';g.lineWidth=4;g.beginPath();g.arc(cx,haloY,31,0,Math.PI*2);g.stroke();
    g.strokeStyle='rgba(255,239,171,.95)';g.lineWidth=2;
    for(let k=0;k<16;k++){const a=k*Math.PI/8;g.beginPath();g.moveTo(cx+Math.cos(a)*35,haloY+Math.sin(a)*35);g.lineTo(cx+Math.cos(a)*40,haloY+Math.sin(a)*40);g.stroke();}
    // Veil and hair behind the face.
    g.fillStyle=colors[1];g.beginPath();g.ellipse(cx,haloY+9,19,27,0,0,Math.PI*2);g.fill();
    g.fillStyle=skin[i]!;g.beginPath();g.ellipse(cx,haloY+7,13.5,18,0,0,Math.PI*2);g.fill();
    g.fillStyle='rgba(91,55,37,.78)';g.beginPath();g.arc(cx-4,haloY+7,1.1,0,Math.PI*2);g.arc(cx+4,haloY+7,1.1,0,Math.PI*2);g.fill();
    g.strokeStyle='rgba(126,70,52,.78)';g.lineWidth=1.4;g.beginPath();g.moveTo(cx-4,haloY+17);g.quadraticCurveTo(cx,haloY+19,cx+4,haloY+17);g.stroke();
    g.fillStyle=skin[i]!;g.fillRect(cx-6,haloY+22,12,13);
    // Underdress, long mantle and independent sleeves.
    const robe=g.createLinearGradient(cx-48,105,cx+42,235);robe.addColorStop(0,colors[0]);robe.addColorStop(.52,colors[1]);robe.addColorStop(1,colors[2]);
    g.fillStyle=robe;g.beginPath();g.moveTo(cx-23,105);g.quadraticCurveTo(cx-39,112,cx-43,137);g.lineTo(cx-50,232);
    g.quadraticCurveTo(cx-4,246,cx+50,232);g.lineTo(cx+42,137);g.quadraticCurveTo(cx+37,112,cx+22,105);
    g.quadraticCurveTo(cx+6,118,cx,117);g.quadraticCurveTo(cx-8,118,cx-23,105);g.closePath();g.fill();
    // Fold shadows and highlights follow a subtle S-curve from shoulder to hem.
    for(let f=0;f<8;f++){
      const fx=cx-38+f*10+(i%2?3:-2),bend=(f-3.5)*2.2;
      g.strokeStyle=f%2?'rgba(242,209,132,.74)':'rgba(53,42,37,.56)';g.lineWidth=f%2?2.1:2.7;
      g.beginPath();g.moveTo(cx+(f-3.5)*5,119);g.bezierCurveTo(fx+bend,144,fx-bend,185,cx+(f-3.5)*8,231);g.stroke();
    }
    g.strokeStyle='#dfbd69';g.lineWidth=3;g.beginPath();g.moveTo(cx-31,220);g.quadraticCurveTo(cx,231,cx+34,220);g.stroke();
    // One lifted hand, one hand near the heart; the twelve panels have distinct gestures and colours.
    const gesture=i%4;
    g.strokeStyle=colors[1];g.lineWidth=11;g.lineCap='round';
    g.beginPath();
    if(gesture===0){g.moveTo(cx-21,119);g.quadraticCurveTo(cx-39,143,cx-28,171);g.moveTo(cx+19,119);g.quadraticCurveTo(cx+32,138,cx+10,156);}
    else if(gesture===1){g.moveTo(cx-21,119);g.quadraticCurveTo(cx-7,137,cx+11,151);g.moveTo(cx+20,119);g.quadraticCurveTo(cx+35,100,cx+33,81);}
    else if(gesture===2){g.moveTo(cx-21,119);g.quadraticCurveTo(cx-36,135,cx-15,154);g.moveTo(cx+20,119);g.quadraticCurveTo(cx+31,137,cx+14,158);}
    else{g.moveTo(cx-21,119);g.quadraticCurveTo(cx-36,132,cx-39,151);g.moveTo(cx+20,119);g.quadraticCurveTo(cx+39,133,cx+39,154);}g.stroke();
    g.fillStyle=skin[i]!;g.beginPath();g.ellipse(cx+(gesture===3?-40:gesture===1?33:-20),gesture===1?79:154,6,8,0,0,Math.PI*2);g.fill();
    if(i%3===0){g.fillStyle='#51372b';g.fillRect(cx+7,145,23,28);g.fillStyle='#d7b65c';g.fillRect(cx+8,145,3,28);g.strokeStyle='#edd187';g.lineWidth=1;g.strokeRect(cx+7,145,23,28);}
    else if(i%3===1){g.strokeStyle='#dfbd68';g.lineWidth=3;g.beginPath();g.moveTo(cx+34,85);g.lineTo(cx+34,192);g.stroke();g.beginPath();g.arc(cx+34,81,6,0,Math.PI*2);g.stroke();}
    else{g.fillStyle='#e8cf82';g.beginPath();g.arc(cx-40,150,4,0,Math.PI*2);g.arc(cx+38,153,4,0,Math.PI*2);g.fill();}
    // Small triangular canopy above the saint; the wooden vimperg is also modelled in relief in 3D.
    g.strokeStyle='rgba(100,66,31,.78)';g.lineWidth=3;g.beginPath();g.moveTo(14,50);g.lineTo(cx,13);g.lineTo(178,50);g.stroke();
    g.strokeStyle='rgba(249,224,145,.8)';g.lineWidth=1.2;g.beginPath();g.moveTo(22,49);g.lineTo(cx,20);g.lineTo(170,49);g.stroke();
    g.restore();
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  texture.generateMipmaps=true;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  return texture;
}
