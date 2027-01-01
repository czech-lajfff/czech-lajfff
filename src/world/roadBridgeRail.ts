// Zábradlí velkých silničních mostů: místo plné tmavé stěny sloupky a madla podle fotografií.
// Nuselský most: Wikimedia Commons File:Nuselský most, zábradlí.jpg (ŠJů, CC BY 4.0) a File:Fence on Nuselský bridge (1).jpg.
// Jižní spojka: File:Jižní spojka, křížení s D1.jpg (ŠJů, CC BY-SA 3.0). Barrandovský most: File:Barrandovský most, od Braníka k Barrandovu.jpg.
import * as THREE from 'three';
import type { DeckSeg } from './bridgeEdges';

/** Cyklostezky po stranách Nuselského mostu, v OSM bez jména mostu. */
export const NUSLE_CYCLEWAYS = new Set([118243395, 118243400]);
/** Mosty, kde fotografie ukazují ocelové svodidlo místo kamenného parapetu nebo plné stěny. */
export const HIGHWAY_RAIL_NAMES = new Set([
  'Jižní spojka', '5. května', 'Wilsonova', 'Dobříšská', 'Liberecká', 'Barrandovský most', 'K Barrandovu',
]);

export const NUSLE_POST = 2, NUSLE_TOP = 2.72, NUSLE_BEND = 2.18, NUSLE_IN = 0.42;
const HIGHWAY_POST = 2, HIGHWAY_TOP = 0.78;
const UP = new THREE.Vector3(0, 1, 0);

export function isNusleRail(name: string | undefined, id: number | undefined): boolean {
  return name === 'Nuselský most' || (id !== undefined && NUSLE_CYCLEWAYS.has(id));
}

export function isHighwayRail(name: string | undefined): boolean {
  return !!name && HIGHWAY_RAIL_NAMES.has(name);
}

/** Osa úseku, jednotková tečna a příčný posun zábradlí od osy. */
function frame(seg: DeckSeg, offset: number) {
  const length = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
  const ux = (seg.bx - seg.ax) / length, uz = (seg.bz - seg.az) / length;
  return { length, ux, uz, nx: uz * offset, nz: -ux * offset };
}

function railBox(seg: DeckSeg, offset: number, width: number, height: number, base: number, along = 0.03): THREE.BufferGeometry {
  const len = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
  const g = new THREE.BoxGeometry(width, height, len + along);
  const ang = Math.atan2(seg.bx - seg.ax, seg.bz - seg.az);
  const pitch = Math.atan2(seg.hb - seg.ha, len || 1);
  g.translate(offset, base + height / 2, 0);
  g.rotateX(-pitch);
  g.rotateY(ang);
  g.translate((seg.ax + seg.bx) / 2, (seg.ha + seg.hb) / 2, (seg.az + seg.bz) / 2);
  return g;
}

function post(x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, pitch: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).rotateX(-pitch).rotateY(yaw).translate(x, y, z);
}

/** Hranol mezi dvěma body; horní díl zábrany Nuselského mostu tak naváže na sloupek i madlo. */
function strut(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t = 0.05): THREE.BufferGeometry {
  const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz) || 1e-6;
  const g = new THREE.BoxGeometry(t, len, t);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(dx / len, dy / len, dz / len)));
  g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  return g;
}

/** Konce šikmého vršku v podílu t podél úseku: od osy sloupku k vnitřnímu madlu. */
export function nusleCrownEnds(seg: DeckSeg, offset: number, t: number): { from: [number, number, number]; to: [number, number, number] } {
  const { ax, az, bx, bz, ha, hb } = seg;
  const { ux, uz, nx, nz } = frame(seg, offset);
  const inward = -Math.sign(offset) || -1;
  const x = ax + (bx - ax) * t + nx, z = az + (bz - az) * t + nz, y = ha + (hb - ha) * t;
  return {
    from: [x, y + NUSLE_BEND, z],
    to: [x + uz * inward * NUSLE_IN, y + NUSLE_TOP, z - ux * inward * NUSLE_IN],
  };
}

/** Nuselský most: sloupky, vodorovná madla a vršek zahnutý nad chodník, výška podle zábrany z roku 2007. */
export function addNusleFence(out: THREE.BufferGeometry[], seg: DeckSeg, offset: number): void {
  const { ax, az, bx, bz, ha, hb } = seg;
  const { length, nx, nz } = frame(seg, offset);
  if (length < 1e-6) return;
  const yaw = Math.atan2(bx - ax, bz - az), pitch = Math.atan2(hb - ha, length);
  const inward = -Math.sign(offset) || -1;
  for (const [base, h] of [[0.42, 0.05], [1.08, 0.05], [1.72, 0.05], [NUSLE_BEND, 0.06]] as const) {
    out.push(railBox(seg, offset, 0.05, h, base));
  }
  out.push(railBox(seg, offset + inward * NUSLE_IN, 0.05, 0.05, NUSLE_TOP - 0.05));
  const posts = Math.max(1, Math.round(length / NUSLE_POST));
  for (let i = 0; i <= posts; i++) {
    const t = i / posts, x = ax + (bx - ax) * t + nx, z = az + (bz - az) * t + nz, y = ha + (hb - ha) * t;
    out.push(post(x, y + NUSLE_BEND / 2, z, 0.055, NUSLE_BEND, 0.055, yaw, pitch));
    const { from, to } = nusleCrownEnds(seg, offset, t);
    out.push(strut(from[0], from[1], from[2], to[0], to[1], to[2], 0.035));
  }
}

/** Dálniční svodidlo: sloupky a jeden pás. `blocked` vynechá místo, kde by vršek prorazil jinou desku; `drawn` dostane nakreslené díly. */
export function addHighwayGuard(out: THREE.BufferGeometry[], seg: DeckSeg, offset: number,
  blocked?: (x: number, z: number, base: number, top: number) => boolean, drawn?: (piece: DeckSeg) => void): void {
  const { ax, az, bx, bz, ha, hb } = seg;
  const { length, nx, nz } = frame(seg, offset);
  if (length < 1e-6) return;
  const yaw = Math.atan2(bx - ax, bz - az), pitch = Math.atan2(hb - ha, length);
  const n = Math.max(1, Math.round(length / HIGHWAY_POST));
  const open = (t: number) => {
    const y = ha + (hb - ha) * t;
    return !blocked?.(ax + (bx - ax) * t + nx, az + (bz - az) * t + nz, y, y + HIGHWAY_TOP);
  };
  let from = -1;
  for (let i = 0; i <= n; i++) {
    const t = i / n, ok = i < n && open((i + 0.5) / n);
    if (ok && from < 0) from = i;
    if (!ok && from >= 0) {
      const a = from / n, b = i / n;
      const piece = {
        ...seg,
        ax: ax + (bx - ax) * a, az: az + (bz - az) * a, ha: ha + (hb - ha) * a,
        bx: ax + (bx - ax) * b, bz: az + (bz - az) * b, hb: ha + (hb - ha) * b,
      };
      out.push(railBox(piece, offset, 0.08, 0.18, 0.52, 0.04));
      drawn?.(piece);
      from = -1;
    }
  }
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!open(t)) continue;
    out.push(post(ax + (bx - ax) * t + nx, ha + (hb - ha) * t + HIGHWAY_TOP / 2, az + (bz - az) * t + nz, 0.07, HIGHWAY_TOP, 0.07, yaw, pitch));
  }
}

export function railTriangles(geos: readonly THREE.BufferGeometry[]): number {
  return geos.reduce((n, g) => n + (g.index ? g.index.count : g.attributes.position.count) / 3, 0);
}
