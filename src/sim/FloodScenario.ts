import type { GameCtx } from '../core/ctx';
import type { TerrainData } from '../data/types';
import { floodScenario } from '../data/scenarios/floodCatalog';
import { toLocal } from '../geo/proj';
import { fmtNum, locale, onLanguageChange, t } from '../i18n';
import type { PhoneApp } from '../ui/Phone';
import { floodPoolLevels, interpolateFlow } from './floodStage';
import type { FloodGridResult } from './floodModel';
import { FloodLayer } from '../world/FloodLayer';
import { retryDelay } from '../world/tileRetry';
import type { RiverMask } from '../world/river';
import type { createWater } from '../world/Environment';
import type { WeatherSave } from '../city/Weather';

const HISTORY = floodScenario(2002);
const QH = HISTORY.hydro.tsList.find((series) => series.tsConID === 'QH')!;
const FLOW = QH.tsData.data.values.map(([utc, flow]) => ({ utc, flow }));
const START = Date.parse(FLOW[0].utc);
const END = Date.parse(FLOW[FLOW.length - 1].utc);
const HOUR = 3_600_000;
const KAMPA_START = toLocal(50.083759, 14.4083727);

interface SavedPosition { x: number; y: number; z: number; heading: number }
interface SavedClock { instant: number; live: boolean; paused: boolean }
interface SavedCamera { yaw: number; pitch: number; distance: number; targetDistance: number; height: number; follow: boolean; followYaw: number; firstPerson: boolean }
interface PendingFlood { id: number; levels: number[] }
interface ScenarioWeather {
  capture(): WeatherSave;
  useAugustClimate(): void;
  restore(saved: WeatherSave, live: boolean): void;
}

/** A temporary, non-persisted historical session with a worker-computed floodplain. */
export class FloodScenario {
  readonly app: PhoneApp;
  active = false;
  currentFlow: number | null = null;
  currentInstant = START;
  layer: FloodLayer | null = null;
  result: FloodGridResult | null = null;

  private panel: HTMLElement | null = null;
  private worker: Worker | null = null;
  private workerBusy = false;
  private nextRequestId = 0;
  private latestRequestId = 0;
  private pending: PendingFlood | null = null;
  private lastRequest: PendingFlood | null = null;
  private workerFails = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private previousPosition: SavedPosition | null = null;
  private previousCamera: SavedCamera | null = null;
  private previousClock: SavedClock | null = null;
  private previousWeather: WeatherSave | null = null;
  private releaseWorldPin: (() => void) | null = null;
  private panelStatus = '';

  constructor(
    private readonly ctx: GameCtx,
    private readonly terrainData: TerrainData,
    private readonly river: RiverMask,
    private readonly water: ReturnType<typeof createWater>,
    private readonly closePhone: () => void,
    private readonly setPeopleVisible: (visible: boolean) => void,
    private readonly weather: ScenarioWeather,
    private readonly canStart: () => boolean,
    private readonly onStart: () => void,
    private readonly onEnd: () => void,
  ) {
    this.app = {
      id: 'flood-2002', icon: '🌊',
      get label() { return t('flood2002.app'); },
      open: () => this.introduction(),
      act: (action) => {
        // Cizí akce vrací undefined, jinak by je telefon nepředal dalším aplikacím.
        if (action === 'flood:start') this.start();
        return undefined;
      },
    };
    onLanguageChange.push(() => this.renderPanel());
  }

  private introduction(): [string, string] {
    return [t('flood2002.title'), `<p class="flood-warning">${t('flood2002.warning')}</p>
      <p>${t('flood2002.intro')}</p>
      <p class="flood-source">${t('flood2002.source')}<br><a href="${HISTORY.source.url}" target="_blank" rel="noopener">ČHMÚ · Praha-Chuchle · CC BY 4.0</a></p>
      <button data-a="flood:start">${t('flood2002.start')}</button>`];
  }

  private start(): void {
    if (this.active) return;
    if (!this.ctx.canTravel) { this.ctx.hud.notify(t('flood2002.outside'), 'bad'); return; }
    if (!this.canStart()) { this.ctx.hud.notify(t('flood2002.busy'), 'bad'); return; }
    const p = this.ctx.player;
    this.previousPosition = { x: p.pos.x, y: p.pos.y, z: p.pos.z, heading: p.heading };
    const rig = this.ctx.rig;
    this.previousCamera = { yaw: rig.yaw, pitch: rig.pitch, distance: rig.distance, targetDistance: rig.targetDistance,
      height: rig.height, follow: rig.follow, followYaw: rig.followYaw, firstPerson: rig.firstPerson };
    this.previousClock = { instant: this.ctx.time.abs * 1000, live: this.ctx.time.live, paused: this.ctx.time.paused };
    this.previousWeather = this.weather.capture();
    // Save the regular game while the session is not active yet; saving is blocked afterwards.
    this.onStart();
    this.active = true;
    this.setPeopleVisible(false);
    this.ctx.time.paused = true;
    this.layer = new FloodLayer(this.river.bbox, this.river.cell, this.river.nx, this.river.nz);
    this.ctx.scene.add(this.layer.mesh);
    this.releaseWorldPin = this.ctx.world.pinFocus(...KAMPA_START);
    p.spawn(KAMPA_START[0], KAMPA_START[1], Math.PI / 2);
    rig.yaw = Math.PI;
    rig.pitch = 0.82;
    rig.height = 2;
    rig.distance = rig.targetDistance = 40;
    rig.follow = false;
    rig.firstPerson = false;
    this.ctx.rig.target.copy(p.pos);
    this.ctx.rig.snap();
    this.installWorker();
    this.currentInstant = START;
    this.seekTimestamp(START);
    this.weather.useAugustClimate();
    this.showPanel();
    this.closePhone();
  }

  private installWorker(): void {
    const worker = this.worker = new Worker(new URL('../world/floodWorker.ts', import.meta.url), { type: 'module' });
    const terrain = { ...this.terrainData, heights: this.terrainData.heights.slice() };
    const labels = this.river.labels.slice();
    const input = {
      terrain,
      river: { bbox: this.river.bbox, cell: this.river.cell, nx: this.river.nx, nz: this.river.nz, labels },
      levels: Array.from(this.river.levels),
    };
    worker.postMessage({ t: 'init', input }, [terrain.heights.buffer as ArrayBuffer, labels.buffer as ArrayBuffer]);
    worker.onmessage = (event: MessageEvent<{ t: string; id?: number; result?: FloodGridResult; message?: string }>) => {
      const message = event.data;
      if (message.t === 'error') {
        this.restartWorker();
        return;
      }
      if (message.t !== 'result' || message.id === undefined || !message.result) return;
      this.workerBusy = false;
      this.workerFails = 0;
      if (message.id === this.latestRequestId && this.active) {
        this.result = message.result;
        this.layer?.apply(message.result);
        this.panelStatus = '';
        this.renderPanel();
      }
      if (this.pending) {
        const pending = this.pending;
        this.pending = null;
        this.sendFlood(pending);
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.restartWorker();
    };
  }

  private restartWorker(): void {
    this.worker?.terminate();
    this.worker = null;
    this.workerBusy = false;
    this.panelStatus = t('flood2002.workerError');
    this.renderPanel();
    if (!this.active || this.retryTimer !== null) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.active) return;
      this.installWorker();
      const request = this.pending ?? this.lastRequest;
      this.pending = null;
      if (request) this.sendFlood(request);
    }, retryDelay(++this.workerFails));
  }

  /** Called by the frame loop; the worker handles the expensive 4 m flood fill off-thread. */
  update(dt: number): void { this.layer?.update(dt); }

  seekIndex(index: number): void {
    const bounded = Math.max(0, Math.min(FLOW.length - 1, Math.round(index)));
    this.seekTimestamp(START + bounded * HOUR);
  }

  private seekTimestamp(instant: number): void {
    if (!this.active) return;
    this.currentInstant = Math.max(START, Math.min(END, instant));
    this.ctx.time.setInstant(this.currentInstant);
    const flow = interpolateFlow(FLOW, this.currentInstant);
    this.currentFlow = flow;
    if (flow === null) return;
    const levels = floodPoolLevels(flow, this.river.pools, this.terrainData.waterLevelAsl);
    for (let i = 0; i < this.river.pools.length; i++) this.river.levels[i + 1] = levels[i + 1];
    this.water.setRiverLevels(levels);
    const request = { id: ++this.nextRequestId, levels: Array.from(levels) };
    this.latestRequestId = request.id;
    this.lastRequest = request;
    if (this.workerBusy || !this.worker) this.pending = request;
    else this.sendFlood(request);
    this.updateReadout();
  }

  private sendFlood(request: PendingFlood): void {
    if (!this.worker || !this.active) return;
    this.workerBusy = true;
    this.worker.postMessage({ t: 'compute', id: request.id, levels: request.levels });
    this.panelStatus = t('flood2002.calculating');
    this.updateReadout();
  }

  private pointChecks(): string {
    if (!this.result || (this.currentFlow ?? 0) < 5100 || !this.layer) return t('flood2002.check.pending');
    const checks = HISTORY.spatial.controls.map((control) => {
      const [x, z] = toLocal(control.point[0], control.point[1]);
      const wet = !!this.layer?.depthAt(x, z);
      return wet === (control.expected === 'wet');
    });
    const correct = checks.filter(Boolean).length;
    return t('flood2002.check.result', { correct: fmtNum(correct), total: fmtNum(checks.length) });
  }

  private renderPanel(): void {
    if (!this.active || !this.panel) return;
    this.panel.innerHTML = `<div class="flood-panel-head"><strong>${t('flood2002.title')}</strong><button type="button" data-action="exit" aria-label="${t('flood2002.exit')}">×</button></div>
      <label class="flood-time-label" for="flood-time">${t('flood2002.time')}</label>
      <input id="flood-time" type="range" min="0" max="${FLOW.length - 1}" step="1" value="${Math.round((this.currentInstant - START) / HOUR)}" aria-label="${t('flood2002.time')}" />
      <div class="flood-readout"><b id="flood-date"></b><span id="flood-flow"></span></div>
      <p class="flood-estimate" id="flood-note"></p><p class="flood-check" id="flood-check"></p>
      <small>${t('flood2002.weatherNote')}</small>`;
    this.panel.querySelector<HTMLButtonElement>('[data-action="exit"]')?.addEventListener('click', () => this.end());
    this.panel.querySelector<HTMLInputElement>('#flood-time')?.addEventListener('input', (event) => {
      this.seekIndex(Number((event.currentTarget as HTMLInputElement).value));
    });
    this.updateReadout();
  }

  private updateReadout(): void {
    if (!this.panel) return;
    const date = new Intl.DateTimeFormat(locale(), { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(this.currentInstant));
    const dateEl = this.panel.querySelector<HTMLElement>('#flood-date');
    const flowEl = this.panel.querySelector<HTMLElement>('#flood-flow');
    const noteEl = this.panel.querySelector<HTMLElement>('#flood-note');
    const checkEl = this.panel.querySelector<HTMLElement>('#flood-check');
    if (dateEl) dateEl.textContent = date;
    if (flowEl) flowEl.textContent = this.currentFlow === null ? t('flood2002.flowUnavailable') : t('flood2002.flow', { value: fmtNum(this.currentFlow) });
    if (noteEl) noteEl.textContent = this.panelStatus || t('flood2002.estimate');
    if (checkEl) checkEl.textContent = this.pointChecks();
  }

  private showPanel(): void {
    this.panel = document.createElement('section');
    this.panel.id = 'flood-panel';
    this.panel.setAttribute('aria-label', t('flood2002.title'));
    document.body.appendChild(this.panel);
    this.renderPanel();
  }

  private hidePanel(): void { this.panel?.remove(); this.panel = null; }

  end(): void {
    if (!this.active) return;
    this.active = false;
    this.hidePanel();
    this.pending = null;
    this.lastRequest = null;
    this.workerFails = 0;
    if (this.retryTimer !== null) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.worker?.terminate();
    this.worker = null;
    this.workerBusy = false;
    this.result = null;
    if (this.layer) {
      this.ctx.scene.remove(this.layer.mesh);
      this.layer.dispose();
      this.layer = null;
    }
    const baseline = new Float32Array(256);
    this.river.pools.forEach((pool, i) => { baseline[i + 1] = pool.level; this.river.levels[i + 1] = pool.level; });
    this.water.setRiverLevels(baseline);
    const clock = this.previousClock;
    if (clock) {
      if (clock.live) this.ctx.time.resumeLive();
      else this.ctx.time.setInstant(clock.instant);
      this.ctx.time.paused = clock.paused;
    }
    if (this.previousWeather && clock) this.weather.restore(this.previousWeather, clock.live);
    const position = this.previousPosition;
    if (position) {
      this.ctx.player.spawn(position.x, position.z, position.heading);
      this.ctx.rig.target.copy(this.ctx.player.pos);
      const camera = this.previousCamera;
      if (camera) Object.assign(this.ctx.rig, camera);
      this.ctx.rig.snap();
    }
    this.previousClock = null;
    this.previousWeather = null;
    this.previousPosition = null;
    this.previousCamera = null;
    this.releaseWorldPin?.();
    this.releaseWorldPin = null;
    this.setPeopleVisible(true);
    this.onEnd();
  }
}
