import * as THREE from 'three';
import { Avatar } from '../player/Avatar';
import type { GameCtx, Interaction } from '../core/ctx';
import type { SportRun } from '../missions/sportRun';
import type { Maps } from '../ui/Maps';
import type { PhoneApp } from '../ui/Phone';
import type { SportGhost } from '../save/sportRecords';
import type { SportSession } from './SportSession';
import { RUNNING_ROUTES, buildRunningCourse, pointOnRunningPath, runningProgress, type RunningCourse } from './runningLogic';
import { fmtDist, fmtNum, t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';

const START_RADIUS = 4.5;
const PREVIEW_RADIUS = 90;
const SAMPLE_EVERY_SECONDS = 1;
const LINE_STEP_METERS = 3;

export function formatRunningTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60), whole = Math.floor(safe) % 60, hundredths = Math.floor((safe % 1) * 100);
  return `${fmtNum(minutes).padStart(2, '0')}:${fmtNum(whole).padStart(2, '0')}.${fmtNum(hundredths).padStart(2, '0')}`;
}

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface RunSample { seconds: number; x: number; y: number; z: number }
interface CourseView { group: THREE.Group; courseLine: THREE.Mesh; splits: THREE.LineSegments }

/** Player-facing timed park and riverside routes backed by the released pedestrian graph. */
export class RunningRoutes {
  readonly app: PhoneApp;
  private courses = new Map<string, RunningCourse>();
  private views = new Map<string, CourseView>();
  private graphReady = false;
  private activeCourse: RunningCourse | null = null;
  private recordedBeforeRun: number | undefined;
  private samples: RunSample[] = [];
  private nextSample = SAMPLE_EVERY_SECONDS;
  private distance = 0;
  private ghost: SportGhost | null = null;
  private readonly ghostAvatar = new Avatar({ shirt: '#74ffe2', pants: '#56ab9f', skin: '#a5ffeb' });
  private ghostTime = 0;

  constructor(
    private readonly ctx: GameCtx,
    private readonly sport: SportSession,
    private readonly maps: Maps,
    private readonly closePhone: () => void,
  ) {
    this.app = {
      id: 'running', icon: '🏃', get label() { return t('running.app'); }, first: true,
      open: () => this.page(), refresh: () => this.page(), act: (action, value) => this.act(action, value),
    };
    const { mesh, root } = this.ghostAvatar;
    mesh.material.transparent = true;
    mesh.material.opacity = 0.62;
    mesh.material.depthWrite = false;
    mesh.castShadow = false;
    mesh.renderOrder = 14;
    root.name = 'personal-best-running-ghost';
    root.visible = false;
    this.ctx.scene.add(root);
  }

  get active(): boolean { return this.activeCourse !== null && this.sport.active; }
  get ready(): boolean { return this.graphReady; }
  get routeList(): readonly RunningCourse[] { return [...this.courses.values()]; }

  /** Called after the graph is decoded; all race geometry is made once, not in the frame loop. */
  setGraph(graph: import('../roads/RoadGraph').RoadGraph | null): void {
    this.clearViews();
    this.courses.clear();
    this.graphReady = !!graph;
    if (!graph) return;
    for (const definition of RUNNING_ROUTES) {
      const course = buildRunningCourse(graph, definition, (x, z, hint) => this.ctx.collision.groundAt(x, z, hint).y);
      if (!course) continue;
      this.courses.set(course.id, course);
      this.views.set(course.id, this.makeCourseView(course));
    }
  }

  /** Runs before interaction resolution each frame. */
  offer(): Interaction | null {
    if (this.active) {
      const offer: Interaction = { key: 'KeyE', label: t('running.cancel'), onButton: true, dist: 0, action: () => this.cancel() };
      this.ctx.offerInteraction(offer);
      return offer;
    }
    if (!this.ctx.canTravel || !this.graphReady) return null;
    const p = this.ctx.player.pos;
    let best: { course: RunningCourse; dist: number } | null = null;
    for (const course of this.courses.values()) {
      const dist = Math.hypot(course.start.x - p.x, course.start.z - p.z);
      if (dist <= START_RADIUS && (!best || dist < best.dist)) best = { course, dist };
    }
    if (!best) return null;
    const label = t('running.interaction', { route: t(best.course.title) });
    const offer: Interaction = { key: 'KeyE', label, dist: best.dist, action: () => { this.start(best!.course.id); } };
    this.ctx.offerInteraction(offer);
    return offer;
  }

  /** Update course visibility, stopwatch samples and the personal-best ghost after SportSession samples movement. */
  update(): void {
    const run = this.sport.current;
    const active = this.activeCourse;
    if (active && run?.state === 'active') {
      this.distance = runningProgress(active, this.ctx.player.pos.x, this.ctx.player.pos.z, this.distance);
      if (run.seconds + 1e-4 >= this.nextSample) {
        this.samples.push({ seconds: run.seconds, x: this.ctx.player.pos.x, y: this.ctx.player.pos.y, z: this.ctx.player.pos.z });
        this.nextSample = run.seconds + SAMPLE_EVERY_SECONDS;
      }
      this.updateGhost(run.seconds);
    } else if (active && run?.state === 'done') {
      const result = run.result;
      const final = this.ctx.player.pos;
      if (this.samples.length && result.seconds > this.samples[this.samples.length - 1].seconds + 1e-4)
        this.samples.push({ seconds: result.seconds, x: final.x, y: final.y, z: final.z });
      const isPersonalBest = this.recordedBeforeRun === undefined || result.seconds < this.recordedBeforeRun;
      if (isPersonalBest) {
        this.sport.recordGhost(active.id, {
          seconds: result.seconds, samples: this.flattenSamples(this.samples), splits: result.splits ?? [],
        });
      }
      this.ctx.hud.notify(t(isPersonalBest ? 'running.newRecord' : 'running.finished', {
        route: t(active.title), time: formatRunningTime(result.seconds),
      }), 'good', 7000);
      this.activeCourse = null;
      this.ghost = null;
      this.ghostAvatar.root.visible = false;
      this.samples = [];
    } else if (active && run?.state === 'failed') {
      this.ctx.hud.notify(t(run.reason === 'mode' ? 'running.stopped' : 'running.cancelled'), 'info');
      this.activeCourse = null;
      this.ghost = null;
      this.ghostAvatar.root.visible = false;
      this.samples = [];
    }
    const player = this.ctx.player.pos;
    for (const [id, view] of this.views) {
      const course = this.courses.get(id)!;
      view.group.visible = this.ctx.outdoors && (this.activeCourse?.id === id ||
        Math.hypot(course.start.x - player.x, course.start.z - player.z) < PREVIEW_RADIUS);
    }
    this.ghostAvatar.root.visible = !!this.activeCourse && !!this.ghost;
  }

  /** Plain, localized line for HUD; splits are the elapsed crossing times, not an accelerated reward. */
  panel(): { full: string; compact: string } | null {
    const run = this.sport.current, course = this.activeCourse;
    if (!course || run?.state !== 'active') return null;
    const nextSplit = course.sportRoute.splitMeters?.[run.splits.length];
    const splitLine = run.splits.length
      ? run.splits.slice(-2).map(split => `${fmtDist(split.distanceMeters)} ${formatRunningTime(split.seconds)}`).join(' · ')
      : t('running.noSplits');
    const pace = nextSplit === undefined ? t('running.finishAhead') : t('running.nextSplit', { distance: fmtDist(nextSplit - this.distance) });
    const best = this.recordedBeforeRun === undefined ? t('running.noBest') : t('running.bestTime', { time: formatRunningTime(this.recordedBeforeRun) });
    const time = formatRunningTime(run.seconds), distance = fmtDist(this.distance);
    return {
      full: `${t('running.hud', { route: t(course.title), time, distance, total: fmtDist(course.distanceMeters) })}\n${pace} · ${splitLine}\n${best}`,
      compact: `${time}\n${distance}`,
    };
  }

  dispose(): void { this.clearViews(); this.ghostAvatar.dispose(); }

  private page(): [string, string] {
    const rows = RUNNING_ROUTES.map(definition => {
      const course = this.courses.get(definition.id);
      const record = this.sport.serialize().routeTimes[definition.id];
      const ghost = this.sport.serialize().routeGhosts[definition.id];
      const stats = course ? `${fmtDist(course.distanceMeters)} · ${record === undefined ? t('running.noBest') : t('running.bestTime', { time: formatRunningTime(record) })}` : t(this.graphReady ? 'running.unavailable' : 'running.loading');
      const splitRows = ghost?.splits.map(split => `${fmtDist(split.distanceMeters)} ${formatRunningTime(split.seconds)}`).join(' · ');
      return `<section class="run-course" data-route="${definition.id}"><h3>${escape(t(definition.title))}</h3><p>${escape(stats)}</p>
        ${splitRows ? `<small>${escape(t('running.personalSplits', { splits: splitRows }))}</small>` : ''}
        ${course ? `<div class="row"><button data-a="running:mark" data-v="${definition.id}">${t('running.mark')}</button><button data-a="running:begin" data-v="${definition.id}" ${this.active ? 'disabled' : ''}>${t('running.begin')}</button></div>` : ''}</section>`;
    }).join('');
    const active = this.activeCourse ? `<p>${escape(t('running.active', { route: t(this.activeCourse.title) }))}</p><button data-a="running:cancel">${t('running.cancel')}</button>` : '';
    return [t('running.title'), `<p>${t('running.hint')}</p>${active}${rows}<p class="run-controls">${t('running.controls', helpKeys(this.ctx.input.bindings))}</p>`];
  }

  private act(action: string, value?: string): [string, string] | void {
    if (action === 'running:mark' && value) {
      const course = this.courses.get(value);
      if (course) {
        this.maps.waypoint = { x: course.start.x, z: course.start.z, get label() { return t(course.title); } };
        this.ctx.hud.notify(t('running.marked', { route: t(course.title) }), 'info');
      }
      return this.page();
    }
    if (action === 'running:begin' && value) {
      if (this.start(value)) return;
      return this.page();
    }
    if (action === 'running:cancel') { this.cancel(); return this.page(); }
  }

  private start(id: string): boolean {
    const course = this.courses.get(id);
    if (!course || this.sport.active || !this.ctx.canTravel || this.ctx.player.mode !== 'foot' || this.ctx.player.godMode) return false;
    if (Math.hypot(course.start.x - this.ctx.player.pos.x, course.start.z - this.ctx.player.pos.z) > START_RADIUS) {
      this.maps.waypoint = { x: course.start.x, z: course.start.z, get label() { return t(course.title); } };
      this.ctx.hud.notify(t('running.goToStart', { route: t(course.title) }), 'info');
      return false;
    }
    if (!this.sport.start(course.sportRoute)) return false;
    this.activeCourse = course;
    this.recordedBeforeRun = this.sport.serialize().routeTimes[id];
    this.ghostTime = 0;
    this.ghost = this.sport.serialize().routeGhosts[id] ?? null;
    this.samples = [{ seconds: 0, x: this.ctx.player.pos.x, y: this.ctx.player.pos.y, z: this.ctx.player.pos.z }];
    this.nextSample = SAMPLE_EVERY_SECONDS;
    this.distance = 0;
    this.updateGhost(0);
    this.closePhone();
    this.ctx.hud.notify(t('running.started', { route: t(course.title) }), 'info', 6000);
    return true;
  }

  private cancel(): void {
    if (!this.activeCourse) return;
    this.sport.cancel();
    this.activeCourse = null;
    this.ghost = null;
    this.ghostAvatar.root.visible = false;
    this.samples = [];
    this.ctx.hud.notify(t('running.cancelled'), 'info');
  }

  private makeCourseView(course: RunningCourse): CourseView {
    const group = new THREE.Group();
    group.name = `running-course:${course.id}`;
    // Body cest a mezi nimi vzorky po 3 m, aby se čára na svahu nezanořila do terénu.
    const stops = [...course.cumulative];
    for (let s = LINE_STEP_METERS; s < course.distanceMeters; s += LINE_STEP_METERS) stops.push(s);
    stops.sort((a, b) => a - b);
    const pointCount = stops.length, positions = new Float32Array(pointCount * 2 * 3);
    for (let point = 0; point < pointCount; point++) {
      const p = pointOnRunningPath(course.path, course.cumulative, stops[point]);
      const nx = -p.tz * 0.12, nz = p.tx * 0.12, y = course.heightAt(stops[point]) + 0.12;
      const left = point * 6, right = left + 3;
      positions[left] = p.x + nx; positions[left + 1] = y; positions[left + 2] = p.z + nz;
      positions[right] = p.x - nx; positions[right + 1] = y; positions[right + 2] = p.z - nz;
    }
    const pathGeometry = new THREE.BufferGeometry();
    const indices: number[] = [];
    for (let i = 0; i + 1 < pointCount; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    pathGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pathGeometry.setIndex(indices); pathGeometry.computeVertexNormals();
    const pathLine = new THREE.Mesh(pathGeometry, new THREE.MeshBasicMaterial({
      color: 0x4fe8cf, transparent: true, opacity: 0.76, depthWrite: false, side: THREE.DoubleSide,
    }));
    pathLine.name = `running-line:${course.id}`; pathLine.renderOrder = 12; pathLine.frustumCulled = true;
    group.add(pathLine);
    const splitPositions: number[] = [];
    const finish = course.sportRoute.gates.at(-1);
    const marks = course.sportRoute.gates.filter(gate => gate.splitMeters !== undefined || gate === finish);
    for (const gate of marks) {
      const y = gate.minY + 0.92;
      splitPositions.push(gate.a.x, y, gate.a.z, gate.b.x, y, gate.b.z);
    }
    const splitGeometry = new THREE.BufferGeometry();
    splitGeometry.setAttribute('position', new THREE.Float32BufferAttribute(splitPositions, 3));
    const splits = new THREE.LineSegments(splitGeometry, new THREE.LineBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.95, depthWrite: false }));
    splits.name = `running-splits:${course.id}`; splits.renderOrder = 13; group.add(splits);
    this.ctx.scene.add(group);
    return { group, courseLine: pathLine, splits };
  }

  private updateGhost(seconds: number): void {
    if (!this.ghost || this.ghost.samples.length < 8) { this.ghostAvatar.root.visible = false; return; }
    const samples = this.ghost.samples;
    let i = 0;
    while (i + 7 < samples.length && samples[i + 4] < seconds) i += 4;
    const next = Math.min(samples.length - 4, i + 4), t0 = samples[i], t1 = samples[next];
    const f = t1 > t0 ? Math.max(0, Math.min(1, (seconds - t0) / (t1 - t0))) : 0;
    const x = samples[i + 1] + (samples[next + 1] - samples[i + 1]) * f;
    const y = samples[i + 2] + (samples[next + 2] - samples[i + 2]) * f;
    const z = samples[i + 3] + (samples[next + 3] - samples[i + 3]) * f;
    const dx = samples[next + 1] - samples[i + 1], dz = samples[next + 3] - samples[i + 3], length = Math.hypot(dx, dz);
    // A small lateral lane offset keeps the translucent ghost readable when the current runner is on the PB pace.
    const { root } = this.ghostAvatar;
    root.position.set(x + dz / (length || 1) * 0.26, y, z - dx / (length || 1) * 0.26);
    if (length > 0.05) root.rotation.y = Math.atan2(dx, dz);
    this.ghostAvatar.animate(Math.max(0, seconds - this.ghostTime), t1 > t0 ? length / (t1 - t0) : 0);
    this.ghostTime = seconds;
    this.ghostAvatar.root.visible = true;
  }

  private flattenSamples(samples: readonly RunSample[]): number[] {
    const stride = Math.max(1, Math.ceil(samples.length / 2400));
    const selected = samples.filter((_, i) => i % stride === 0 || i === samples.length - 1);
    return selected.flatMap(({ seconds, x, y, z }) => [seconds, x, y, z]);
  }

  private clearViews(): void {
    for (const { group, courseLine, splits } of this.views.values()) {
      this.ctx.scene.remove(group);
      courseLine.geometry.dispose(); (courseLine.material as THREE.Material).dispose();
      splits.geometry.dispose(); (splits.material as THREE.Material).dispose();
    }
    this.views.clear();
  }
}
