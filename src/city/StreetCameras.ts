import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameCtx } from '../core/ctx';
import { clamp } from '../core/util';
import { EDGE } from '../data/roadCodec.mjs';
import { box, cyl } from '../physics/propModels';
import type { MergeMesh, MergeSource } from './StreetFurniture';
import {
  CAMERA_EFFECT_DURATION, CAMERA_HACK_RANGE, cameraSeesPoint, cameraState, selectJunctionCameras, selectMetroCameras,
  visibleCameraTargets, type CameraAction, type CameraEffect, type CameraSite, type CameraState, type CameraTarget,
} from './cameraHackLogic';
import type { RoadGraph } from '../roads/RoadGraph';
import { edgeDist } from '../roads/signs';

const MAX_DRAW = 125;
/** gap between the pole and the edge of a carriageway (m) */
const KERB_GAP = 0.6;
/** gap between the pole and the tram clearance profile (m) */
const TRACK_GAP = 0.3;

/** Whether a pole at the point stands off every carriageway of the graph. */
export const offRoads = (g: RoadGraph) => (x: number, z: number): boolean => !g.edgesNear(x, z, 16, (e) =>
  (g.d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0 && edgeDist(g.d, e, x, z) < g.d.ways.w[g.d.edges.way[e]] / 2 + KERB_GAP).length;

function model(led: string): MergeMesh {
  const parts = [
    cyl(0.055, 0.07, 4.15, 6, 0, 2.075, 0, '#666b6c'),
    box(0.045, 0.055, 0.5, 0, 4.04, 0.22, '#555b5e'),
    box(0.24, 0.16, 0.29, 0, 4.04, 0.52, '#3c4348'),
    box(0.28, 0.035, 0.3, 0, 4.135, 0.5, '#62696c'),
    box(0.1, 0.085, 0.025, 0, 4.035, 0.675, '#171d22'),
    box(0.028, 0.028, 0.025, 0.09, 4.035, 0.678, led),
  ];
  const merged = mergeGeometries(parts)!;
  merged.computeVertexNormals();
  const geo = merged.index ? merged.toNonIndexed() : merged;
  return {
    pos: Float32Array.from(geo.getAttribute('position').array as Float32Array),
    nrm: Float32Array.from(geo.getAttribute('normal').array as Float32Array),
    col: Float32Array.from(geo.getAttribute('color').array as Float32Array),
    verts: geo.getAttribute('position').count,
  };
}

const MODELS: Record<CameraState, MergeMesh> = {
  active: model('#5a9692'),
  disabled: model('#353a3d'),
  loop: model('#bd8d43'),
};

interface Site extends CameraSite { y: number }
interface ActiveView { id: string; yaw: number; pitch: number; baseYaw: number }

/**
 * Fictional CCTV props, sampled from the road graph and modeled metro entrances. The synthetic placements do not map
 * actual police cameras. The low-poly units are merged into StreetFurniture's existing batch/draw call.
 */
export class StreetCameras implements MergeSource {
  dirty = true;
  private list: Site[] = [];
  private effects = new Map<string, CameraEffect>();
  private view: ActiveView | null = null;
  private lastNow = 0;

  constructor(private ctx: GameCtx) {
    this.setMetroStations(ctx.transit.metroStations);
  }

  get sites(): readonly Site[] { return this.list; }
  get viewId(): string | null { return this.view?.id ?? null; }
  get viewState(): Readonly<ActiveView> | null { return this.view; }

  private append(sites: readonly CameraSite[]): void {
    const known = new Set(this.list.map((s) => s.id));
    for (const site of sites) {
      if (known.has(site.id)) continue;
      known.add(site.id);
      this.list.push({ ...site, y: this.ctx.collision.standAt(site.x, site.z) });
    }
    this.list.sort((a, b) => a.id.localeCompare(b.id));
    this.dirty = true;
  }

  setMetroStations(stations: readonly { id: string; name: string; x: number; z: number; entrances: readonly { x: number; z: number }[] }[]): void {
    this.append(selectMetroCameras(stations));
  }

  setGraph(graph: RoadGraph): void {
    const nodes = Array.from({ length: graph.nodeCount }, (_, i) => ({
      x: graph.d.nodes.x[i], z: graph.d.nodes.z[i], degree: graph.carDegree[i],
    }));
    const road = offRoads(graph), tram = this.ctx.world.tramClear;
    const free = (x: number, z: number) => !tram?.blocked(x, z, TRACK_GAP) && road(x, z);
    this.append(selectJunctionCameras(nodes, undefined, free));
  }

  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    const radius = MAX_DRAW + margin, r2 = radius * radius, now = this.lastNow;
    for (const site of this.list) {
      const dx = site.x - cx, dz = site.z - cz;
      if (dx * dx + dz * dz > r2) continue;
      add(MODELS[cameraState(this.effects.get(site.id), now).state], site.x, site.y, site.z, site.heading);
    }
  }

  /** Clear expired effects in simulation time and rebuild only when a visible status LED changes. */
  update(now: number): void {
    this.lastNow = now;
    let changed = false;
    for (const [id, effect] of this.effects) {
      if (effect.until <= now) { this.effects.delete(id); changed = true; }
    }
    if (changed) this.dirty = true;
  }

  state(id: string, now = this.lastNow): { state: CameraState; remaining: number } {
    return cameraState(this.effects.get(id), now);
  }

  targets(x: number, z: number, now: number): CameraTarget[] {
    const all = this.list.map((site) => ({ ...site, ...this.state(site.id, now) }));
    const d = (site: CameraTarget) => Math.hypot(site.x - x, site.z - z);
    return visibleCameraTargets(all, x, z, (site) => {
      const dist = d(site);
      return dist < 0.01 || this.ctx.collision.rayDistance(x, z, site.x, site.z, this.ctx.player.pos.y + 2.7) >= dist - 0.25;
    }, CAMERA_HACK_RANGE);
  }

  apply(id: string, action: CameraAction, now: number): boolean {
    if (!this.list.some((site) => site.id === id) || this.state(id, now).state !== 'active') return false;
    this.effects.set(id, { action, until: now + CAMERA_EFFECT_DURATION });
    this.dirty = true;
    return true;
  }

  /** Game-clock witness check used by the existing traffic-offence evidence log. */
  observes(x: number, z: number, targetY: number, now: number): boolean {
    const point = { x, z };
    return this.list.some((site) => {
      if (this.state(site.id, now).state !== 'active') return false;
      const cameraY = site.y + 4.1;
      return cameraSeesPoint(site, point, () => {
        const distance = Math.hypot(site.x - x, site.z - z);
        const sampleY = targetY + (cameraY - targetY) * 0.45;
        return this.ctx.collision.rayDistance(site.x, site.z, x, z, sampleY) >= distance - 0.25;
      });
    });
  }

  startView(id: string, now: number): boolean {
    const site = this.list.find((s) => s.id === id);
    if (!site || this.state(id, now).state !== 'active') return false;
    this.view = { id, yaw: site.heading, pitch: 0.16, baseYaw: site.heading };
    this.applyView(site);
    document.body.classList.add('camera-feed-active');
    return true;
  }

  rotateView(horizontal: number, vertical: number): boolean {
    const view = this.view;
    if (!view) return false;
    view.yaw = view.baseYaw + clamp(view.yaw - view.baseYaw + horizontal, -1.2, 1.2);
    view.pitch = clamp(view.pitch + vertical, -0.12, 0.72);
    const site = this.list.find((s) => s.id === view.id);
    if (site) this.applyView(site);
    return true;
  }

  stopView(): void {
    if (!this.view) return;
    this.view = null;
    this.ctx.rig.clearRemoteView();
    document.body.classList.remove('camera-feed-active');
  }

  private applyView(site: Site): void {
    const view = this.view!;
    // Place the eye just beyond the lens so the rendered mesh cannot obscure its own view.
    this.ctx.rig.setRemoteView({ x: site.x + Math.sin(site.heading) * 0.82, y: site.y + 4.1,
      z: site.z + Math.cos(site.heading) * 0.82, yaw: view.yaw, pitch: view.pitch });
  }
}
