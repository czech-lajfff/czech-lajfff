import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameCtx, Interaction } from '../core/ctx';
import type { SportPosition, SportRoute } from '../missions/sportRun';
import type { PhoneApp } from '../ui/Phone';
import { fmtNum, onLanguageChange, t, type TKey } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { SportSession } from './SportSession';
import { FIXED_PARKOUR_COURSES, buildFixedParkourCourse, gateAtPosition, type BuiltParkourCourse } from './parkourCourses';
import { decodeParkourCourse, encodeParkourCourse, PARKOUR_CODE_MAX_GATES, PARKOUR_CODE_MAX_LENGTH, validateParkourNetwork, type ParkourCourseCode } from './parkourCode';

const MARKER_RADIUS = 190;
const MAX_INSTANCES = FIXED_PARKOUR_COURSES.reduce((sum, course) => sum + course.points.length - 1, 0) + PARKOUR_CODE_MAX_GATES;
const GATE_HEIGHT = 2.5;
/** vzdálenost od startu, ve které se ukážou brány pevné trasy (m) */
const START_PREVIEW = 12;

interface CustomCourse extends ParkourCourseCode { readonly id: string; readonly validated: boolean }
interface PhoneContext { readonly root: HTMLElement }

/** Fixed city time trials, custom routes, and one instanced batch of non-physical gate markers. */
export class ParkourTrails {
  private readonly fixed: readonly BuiltParkourCourse[];
  private readonly markers: THREE.InstancedMesh;
  private readonly markerObject = new THREE.Object3D();
  private custom: CustomCourse | null = null;
  private status: { key: TKey; params?: Record<string, string | number> } | null = null;
  private lastMarkerAt = { x: Infinity, z: Infinity };
  private lastMarkerState = '';
  private lastHud = '';
  private lastHudLanguage = '';
  private readonly runHud: HTMLElement;

  readonly app: PhoneApp = {
    id: 'parkour', icon: '🤸', get label() { return t('parkour.app'); },
    open: () => [t('parkour.title'), this.page()],
    refresh: () => [t('parkour.title'), this.page()],
    act: (action, value, context) => this.act(action, context, value),
  };

  constructor(
    private readonly ctx: GameCtx,
    private readonly sport: SportSession,
    private readonly setWaypoint: (x: number, z: number, label: string) => void,
    private readonly footPathLength: (from: SportPosition, to: SportPosition) => number | null,
    private readonly scores: () => string,
  ) {
    this.fixed = FIXED_PARKOUR_COURSES.map((definition) => buildFixedParkourCourse(
      definition, (x, z) => ctx.collision.groundAt(x, z, Infinity).y,
    ));
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, toneMapped: false });
    this.markers = new THREE.InstancedMesh(gateGeometry(), material, MAX_INSTANCES);
    this.markers.name = 'parkour-hologram-gates';
    this.markers.count = 0;
    this.markers.frustumCulled = false;
    this.markers.castShadow = false;
    this.markers.receiveShadow = false;
    this.markers.renderOrder = 8;
    this.markers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    ctx.scene.add(this.markers);
    this.runHud = document.getElementById('hud-sport') ?? this.createRunHud();
    onLanguageChange.push(() => {
      this.lastHud = '';
      this.syncHud();
      if (document.getElementById('phone')?.classList.contains('hidden') === false) this.lastMarkerState = '';
    });
  }

  get courses(): readonly BuiltParkourCourse[] { return this.fixed; }
  get currentCustom(): CustomCourse | null { return this.custom; }
  get visibleGateCount(): number { return this.markers.count; }
  get gateBatch(): THREE.InstancedMesh { return this.markers; }

  /** Called after player movement; gate instances rebuild only after movement or attempt-state changes. */
  update(): void {
    this.offerStarts();
    this.syncHud();
    const pos = this.ctx.player.pos;
    const run = this.sport.current?.state === 'active' && this.sport.current.route.discipline === 'parkour' ? this.sport.current : null;
    const state = `${run?.route.id ?? ''}:${run?.nextGate ?? -1}:${this.custom?.id ?? ''}:${this.ctx.outdoors}`;
    if (Math.hypot(pos.x - this.lastMarkerAt.x, pos.z - this.lastMarkerAt.z) < 3 && state === this.lastMarkerState) return;
    this.lastMarkerAt = { x: pos.x, z: pos.z };
    this.lastMarkerState = state;
    this.rebuildMarkers(pos.x, pos.z, run?.route.id ?? null, run?.nextGate ?? -1);
  }

  private offerStarts(): void {
    if (!this.ctx.canTravel || this.sport.active || this.ctx.player.godMode) return;
    const { x, z } = this.ctx.player.pos;
    for (const course of this.fixed) {
      const dist = Math.hypot(x - course.start.x, z - course.start.z);
      if (dist <= 5) this.ctx.offerInteraction(this.startOffer(course, dist));
    }
    const custom = this.custom;
    if (custom?.validated && custom.gates.length >= 2) {
      const dist = Math.hypot(x - custom.start.x, z - custom.start.z);
      if (dist <= 5) this.ctx.offerInteraction({
        key: 'KeyE', dist, label: t('parkour.startPrompt', { name: t('parkour.customName') }),
        action: () => this.startCourse(custom.id, custom),
      });
    }
  }

  private startOffer(course: BuiltParkourCourse, dist: number): Interaction {
    return {
      key: 'KeyE', dist, label: t('parkour.startPrompt', { name: t(course.nameKey) }),
      action: () => this.startCourse(course.id, course),
    };
  }

  private startCourse(id: string, course: ParkourCourseCode): void {
    if (this.sport.active) return;
    let routeId = id;
    if (id.startsWith('custom-')) {
      const decoded = decodeParkourCourse(encodeParkourCourse(course));
      if (decoded.ok) routeId = decoded.id;
    }
    const route: SportRoute = { id: routeId, discipline: 'parkour', gates: course.gates, maxStep: 8 };
    if (this.sport.start(route)) this.ctx.hud.notify(t('parkour.started', { count: course.gates.length }), 'good');
    else this.ctx.hud.notify(t('parkour.unavailable'), 'bad');
  }

  private rebuildMarkers(px: number, pz: number, activeId: string | null, nextGate: number): void {
    if (!this.ctx.outdoors) {
      this.markers.count = 0;
      this.markers.visible = false;
      return;
    }
    this.markers.visible = true;
    let count = 0;
    const add = (course: ParkourCourseCode, id: string, kind: 'fixed' | 'custom') => {
      for (let i = 0; i < course.gates.length && count < MAX_INSTANCES; i++) {
        const gate = course.gates[i];
        const x = (gate.a.x + gate.b.x) / 2, z = (gate.a.z + gate.b.z) / 2;
        if (Math.hypot(x - px, z - pz) > MARKER_RADIUS) continue;
        const width = Math.hypot(gate.b.x - gate.a.x, gate.b.z - gate.a.z);
        const yaw = Math.atan2(-(gate.b.z - gate.a.z), gate.b.x - gate.a.x);
        this.markerObject.position.set(x, (gate.minY + gate.maxY) / 2, z);
        this.markerObject.rotation.set(0, yaw, 0);
        this.markerObject.scale.set(width / 2, (gate.maxY - gate.minY) / GATE_HEIGHT, 1);
        this.markerObject.updateMatrix();
        this.markers.setMatrixAt(count, this.markerObject.matrix);
        const color = id === activeId ? (i === nextGate ? 0xffd166 : 0x66d98f) : kind === 'custom' ? 0xe878ff : 0x36f2e7;
        this.markers.setColorAt(count, new THREE.Color(color));
        count++;
      }
    };
    // Pevné trasy město trvale nezdobí: brány se ukážou až u startu a po celou dobu běhu.
    for (const course of this.fixed)
      if (course.id === activeId || (!activeId && Math.hypot(course.start.x - px, course.start.z - pz) <= START_PREVIEW)) add(course, course.id, 'fixed');
    if (this.custom) add(this.custom, this.custom.id, 'custom');
    // Keep an imported run's gate snapshot if the user replaces the editor draft while it is active.
    const active = this.sport.current?.state === 'active' && this.sport.current.route.discipline === 'parkour'
      ? this.sport.current.route : null;
    if (active && active.id !== this.custom?.id && !this.fixed.some(course => course.id === active.id)) {
      add({ start: this.ctx.player.pos, gates: active.gates }, active.id, 'custom');
    }
    this.markers.count = count;
    this.markers.instanceMatrix.needsUpdate = true;
    if (this.markers.instanceColor) this.markers.instanceColor.needsUpdate = true;
  }

  private syncHud(): void {
    const run = this.sport.current;
    if (run?.state !== 'active' || run.route.discipline !== 'parkour') {
      if (this.lastHud !== '') { this.runHud.hidden = true; this.runHud.textContent = ''; this.lastHud = ''; }
      return;
    }
    const fixed = this.fixed.find(course => course.id === run.route.id);
    const name = fixed ? t(fixed.nameKey) : t('parkour.customName');
    const language = document.documentElement.lang;
    const text = t('parkour.progress', {
      name, seconds: fmtNum(run.seconds, 2, 2), gate: Math.min(run.nextGate + 1, run.route.gates.length), total: run.route.gates.length,
    });
    if (text !== this.lastHud || language !== this.lastHudLanguage) {
      this.runHud.textContent = text;
      this.runHud.hidden = false;
      this.lastHud = text;
      this.lastHudLanguage = language;
    }
  }

  private page(): string {
    const records = this.sport.serialize().routeTimes;
    const rows = this.fixed.map((course) => {
      const best = records[course.id];
      return `<div class="row parkour-course"><span><b>${t(course.nameKey)}</b><br><small>${t(course.placeKey)} · ${best ? t('parkour.best', { seconds: fmtNum(best, 2, 2) }) : t('parkour.noBest')}</small></span><button class="secondary" data-a="parkour-mark" data-v="${course.id}">${t('parkour.markStart')}</button></div>`;
    }).join('');
    const custom = this.custom;
    const valid = custom?.validated === true;
    const draftStatus = custom
      ? t('parkour.draft', { count: custom.gates.length, maximum: PARKOUR_CODE_MAX_GATES })
      : t('parkour.noDraft');
    const rawCode = custom && valid ? encodeParkourCourse(custom) : '';
    const decoded = rawCode ? decodeParkourCourse(rawCode) : null;
    const customBest = decoded?.ok ? records[decoded.id] : undefined;
    const code = safeText(rawCode);
    const status = this.status ? t(this.status.key, this.status.params) : '';
    return `<p class="parkour-intro">${t('parkour.intro', helpKeys(this.ctx.input.bindings))}</p>
      <h3>${t('parkour.courses')}</h3>${rows}
      ${this.scores()}
      <h3>${t('parkour.editor')}</h3><p class="parkour-muted">${draftStatus}</p>
      <div class="parkour-actions">
        <button data-a="parkour-new">${t('parkour.new')}</button>
        <button data-a="parkour-add" ${!custom || !this.ctx.canTravel || custom.gates.length >= PARKOUR_CODE_MAX_GATES ? 'disabled' : ''}>${t('parkour.addGate')}</button>
        <button class="secondary" data-a="parkour-remove" ${!custom || !custom.gates.length ? 'disabled' : ''}>${t('parkour.removeGate')}</button>
        <button class="secondary" data-a="parkour-check" ${!custom ? 'disabled' : ''}>${t('parkour.check')}</button>
      </div>
      ${custom && valid ? `<label class="parkour-label" for="parkour-export">${t('parkour.code')}</label><textarea id="parkour-export" readonly maxlength="${PARKOUR_CODE_MAX_LENGTH}">${code}</textarea><button class="secondary" data-a="parkour-copy">${t('parkour.copy')}</button>
        <p class="parkour-muted">${customBest ? t('parkour.best', { seconds: fmtNum(customBest, 2, 2) }) : t('parkour.noBest')}</p>
        <button data-a="parkour-play" ${Math.hypot(this.ctx.player.pos.x - custom.start.x, this.ctx.player.pos.z - custom.start.z) > 5 || this.sport.active ? 'disabled' : ''}>${t('parkour.playCustom')}</button>
        <button class="secondary" data-a="parkour-mark-custom">${t('parkour.markCustom')}</button>` : ''}
      <label class="parkour-label" for="parkour-import">${t('parkour.importLabel')}</label><textarea id="parkour-import" maxlength="${PARKOUR_CODE_MAX_LENGTH}" placeholder="${t('parkour.codePlaceholder')}"></textarea>
      <button data-a="parkour-import">${t('parkour.import')}</button>
      ${this.sport.active ? `<button class="secondary" data-a="parkour-cancel">${t('parkour.cancel')}</button>` : ''}
      <p class="parkour-status" data-parkour-status role="status">${status}</p>
      <p class="parkour-muted">${t('parkour.visualNote')}</p>`;
  }

  private act(action: string, context?: PhoneContext, value?: string): [string, string] | void {
    const root = context?.root;
    const position = this.ctx.player.pos;
    switch (action) {
      case 'parkour-new':
        if (!this.ctx.canTravel || this.ctx.player.godMode) this.setStatus('parkour.error.standOutside');
        else {
          this.custom = { id: 'custom-draft', start: { ...position }, gates: [], validated: false };
          this.status = { key: 'parkour.newReady' };
          this.invalidateMarkers();
        }
        break;
      case 'parkour-add': {
        if (!this.custom || !this.ctx.canTravel) this.setStatus('parkour.error.standOutside');
        else if (this.custom.gates.length >= PARKOUR_CODE_MAX_GATES) this.setStatus('parkour.error.tooManyGates');
        else {
          const groundY = this.ctx.collision.groundAt(position.x, position.z, position.y).y;
          const gate = gateAtPosition(position, this.ctx.player.heading, groundY);
          const course = { start: this.custom.start, gates: [...this.custom.gates, gate] };
          const error = course.gates.length > 1 ? this.validateCourse(course) : null;
          if (error) this.setStatus(`parkour.error.${error}` as TKey);
          else {
            this.custom = { id: 'custom-draft', ...course, validated: course.gates.length >= 2 };
            this.status = { key: 'parkour.gateAdded', params: { count: course.gates.length } };
            this.invalidateMarkers();
          }
        }
        break;
      }
      case 'parkour-remove':
        if (this.custom?.gates.length) {
          this.custom = { ...this.custom, gates: this.custom.gates.slice(0, -1), id: 'custom-draft', validated: false };
          this.status = { key: 'parkour.gateRemoved' };
          this.invalidateMarkers();
        }
        break;
      case 'parkour-check':
        this.validateDraft();
        break;
      case 'parkour-mark': {
        const course = this.fixed.find(item => item.id === value);
        if (course) this.markCourse(course);
        break;
      }
      case 'parkour-play':
        if (this.custom) {
          const result = decodeParkourCourse(encodeParkourCourse(this.custom));
          if (result.ok && Math.hypot(position.x - result.course.start.x, position.z - result.course.start.z) <= 5)
            this.startCourse(result.id, result.course);
          else this.setStatus('parkour.error.tooFarFromStart');
        }
        break;
      case 'parkour-mark-custom':
        if (this.custom) this.setWaypoint(this.custom.start.x, this.custom.start.z, t('parkour.customName'));
        break;
      case 'parkour-copy': {
        if (!this.custom) break;
        const code = encodeParkourCourse(this.custom);
        const text = root?.querySelector<HTMLTextAreaElement>('#parkour-export');
        text?.select();
        const status = root?.querySelector<HTMLElement>('[data-parkour-status]');
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(code).then(() => { if (status) status.textContent = t('parkour.copied'); })
            .catch(() => { if (status) status.textContent = t('parkour.copySelect'); });
        } else if (status) status.textContent = t('parkour.copySelect');
        return;
      }
      case 'parkour-import': {
        const input = root?.querySelector<HTMLTextAreaElement>('#parkour-import')?.value ?? '';
        const result = decodeParkourCourse(input);
        if (!result.ok) this.setStatus(`parkour.error.${result.error}` as TKey);
        else {
          const error = this.validateCourse(result.course);
          if (error) this.setStatus(`parkour.error.${error}` as TKey);
          else {
            this.custom = { ...result.course, id: result.id, validated: true };
            this.status = { key: 'parkour.imported', params: { count: result.course.gates.length } };
            this.invalidateMarkers();
          }
        }
        break;
      }
      case 'parkour-cancel':
        this.sport.cancel();
        this.status = { key: 'parkour.cancelled' };
        break;
      default:
        if (action.startsWith('parkour-mark:')) {
          const course = this.fixed.find(item => item.id === action.slice('parkour-mark:'.length));
          if (course) this.markCourse(course);
        } else return;
    }
    return [t('parkour.title'), this.page()];
  }

  private markCourse(course: BuiltParkourCourse): void {
    this.setWaypoint(course.start.x, course.start.z, t(course.nameKey));
    this.status = { key: 'parkour.marked', params: { name: t(course.nameKey) } };
  }

  private validateDraft(): void {
    if (!this.custom) return;
    const error = this.validateCourse(this.custom);
    if (error) this.setStatus(`parkour.error.${error}` as TKey);
    else {
      const code = encodeParkourCourse(this.custom);
      const result = decodeParkourCourse(code);
      this.custom = { ...this.custom, id: result.ok ? result.id : 'custom-draft', validated: true };
      this.status = { key: 'parkour.checked', params: { count: this.custom.gates.length } };
      this.invalidateMarkers();
    }
  }

  private setStatus(key: TKey): void { this.status = { key }; }

  private validateCourse(course: ParkourCourseCode) {
    return validateParkourNetwork(course, this.footPathLength);
  }

  private invalidateMarkers(): void { this.lastMarkerState = ''; }

  private createRunHud(): HTMLElement {
    const el = document.createElement('div');
    el.id = 'hud-sport';
    el.hidden = true;
    document.getElementById('hud')?.append(el);
    return el;
  }
}

function safeText(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

function gateGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const addBox = (width: number, height: number, x: number, y: number) => {
    const box = new THREE.BoxGeometry(width, height, 0.09);
    box.translate(x, y, 0);
    parts.push(box);
  };
  // Four separated corner marks and a floating direction arrow: intentionally holographic, not city furniture.
  for (const x of [-0.88, 0.88]) for (const y of [-0.87, 0.87]) {
    addBox(0.09, 0.6, x, y);
    addBox(0.58, 0.09, x + (x < 0 ? 0.28 : -0.28), y + (y < 0 ? -0.19 : 0.19));
  }
  const arrow = new THREE.ConeGeometry(0.12, 0.2, 4);
  arrow.rotateX(Math.PI / 2);
  arrow.translate(0, 1.06, 0);
  parts.push(arrow);
  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error('Nelze vytvořit geometrii parkourové brány');
  geometry.computeBoundingSphere();
  return geometry;
}
