import { isServiceKind } from '../vehicles/beacons';
import { tunnelFloor } from './tunnels';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { Maps } from '../ui/Maps';
import type { VehicleManager } from '../vehicles/Vehicles';
import type { Transit } from '../transit/Transit';
import { openLines, openStations } from '../transit/openService';
import { metroOpen } from '../transit/schedule';
import type { Waypoint } from '../activities/Activities';
import type { RoadGraph, Route, TravelMode } from './RoadGraph';
import { iconizeDom, iconSvg } from '../ui/icons';
import { buildManeuvers, projectOnRoute, phrase, formatDistance, lastLegHtml, spokenDistance, announceDistances, pointAtS, type Maneuver } from './navLogic';
import { accessiblePalette, gpsStyle, UI_INK } from '../ui/a11yPalette';
import { t, speechLang, onLanguageChange } from '../i18n';

export type NavPref = 'auto' | TravelMode | 'transit';

const modeLabel = (m: TravelMode): string => t(`nav.mode.${m}`);
const REROUTE: Record<TravelMode, number> = { car: 28, bike: 20, foot: 16 };
const LINE_AHEAD: Record<TravelMode, number> = { car: 420, bike: 260, foot: 160 };
const MAX_LINE = 320;
const NO_CLOSURES = { edges: new Set<number>(), version: 0 };

/**
 * GPS navigace k cíli z velké mapy (maps.waypoint): trasa A* po silničním grafu podle způsobu dopravy
 * (auto, kolo, pěšky; pro MHD doporučení zastávek), vykreslení na minimapě, velké mapě a jako čára se
 * šipkami ve světě, přepočet při sjetí z trasy a hlasová navigace v jazyce rozhraní (speechSynthesis, hlasitost hlasu).
 */
export class Navigation {
  route: Route | null = null;
  maneuvers: Maneuver[] = [];
  mode: TravelMode | null = null;
  pref: NavPref = 'auto';
  /** hlasové pokyny (hlasitost řídí nastavení zvuku: hlas) */
  voice = true;
  progress = 0;
  /** doporučení MHD (text) */
  transitHint: string | null = null;
  /** statistiky pro testy */
  readonly stats = { plans: 0, reroutes: 0, lastMs: 0, spoken: [] as string[] };
  private target: Waypoint | null = null;
  private dest = { x: 0, z: 0 };
  private nextIdx = 0;
  private said = { far: -1, near: -1 };
  private offTime = 0;
  private lastPlan = -1e9;
  private failedFor: Waypoint | null = null;
  private closureVersion = 0;
  private line: THREE.Mesh;
  private linePos: Float32Array;
  private lineUV: Float32Array;
  private lineAt = -1e9;
  private lineRoute: Route | null = null;
  private time = { value: 0 };
  private lineLen = { value: 100 };
  private panel = document.createElement('div');
  /** Panel navigace má co ukázat; na telefonu ho přesto může schovat karta průvodce. */
  get panelActive(): boolean { return !!this.lastPanel && !this.panel.classList.contains('hidden'); }
  private lastPanel = '';
  private wasTransit = false;

  constructor(private ctx: GameCtx, private maps: Maps, private vehicles: VehicleManager, private transit: Transit, private graph: () => RoadGraph | null,
    private closures: () => { edges: ReadonlySet<number>; version: number } = () => NO_CLOSURES) {
    // čára trasy ve světě (pás s posuvnými šipkami), předalokovaný buffer
    this.linePos = new Float32Array(MAX_LINE * 2 * 3);
    this.lineUV = new Float32Array(MAX_LINE * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < MAX_LINE - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.lineUV, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      uniforms: { uTime: this.time, uLen: this.lineLen, uColor: { value: new THREE.Color('#6a2fb8') } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uLen; uniform vec3 uColor;
void main(){
  float u = vUv.x, v = vUv.y;
  // samostatné šipky po čtyřech metrech, pomalu plynou ve směru trasy; mezi nimi zůstává vidět dlažba
  float d = fract((v - uTime * 1.6) / 4.0);
  float shape = abs(abs(u) * 0.24 - (0.62 - d));
  float side = 1.0 - smoothstep(0.80, 0.90, abs(u));
  float px = fwidth(v) / 4.0;
  float core = (1.0 - smoothstep(0.075 - px, 0.075 + px, shape)) * side;
  float rim = (1.0 - smoothstep(0.12 - px, 0.12 + px, shape)) * (1.0 - smoothstep(0.90, 1.0, abs(u)));
  // v dálce, kde šipky splývají, přejde trasa do klidné linky
  float far = smoothstep(0.12, 0.3, px);
  core = mix(core, 0.45 * side, far); rim = mix(rim, 0.55 * side, far);
  float fade = smoothstep(1.0, 5.0, v) * (1.0 - smoothstep(uLen - 40.0, uLen, v));
  gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.9), max(core * 0.95, rim * 0.8) * fade);
  #include <display_color>
}`,
    });
    this.line = new THREE.Mesh(geo, mat);
    this.line.name = 'nav-line';
    this.line.frustumCulled = false;
    this.line.renderOrder = 2;
    this.line.visible = false;
    ctx.scene.add(this.line);
    this.panel.id = 'nav-panel';
    this.panel.className = 'hidden';
    document.getElementById('hud')?.appendChild(this.panel);
    maps.overlays.push((g, toS, scale, mini) => this.drawOverlay(g, toS, scale, mini));
    maps.legendHooks.push(() => this.legendHtml());
    // po přepnutí jazyka přepočítat doporučení MHD a panel (bez hlášení)
    onLanguageChange.push(() => { this.lastPanel = ''; if (this.target) { this.plan('mode'); this.updatePanel(); } });
    maps.legendEl.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-nav]') as HTMLElement | null;
      if (!b) return;
      e.stopPropagation();
      this.pref = b.dataset.nav as NavPref;
      if (this.target) this.plan('mode');
      maps.drawBig();
    });
  }

  /** způsob dopravy podle stavu hráče (null = loď, letadlo: bez trasy) */
  currentMode(): TravelMode | null {
    const p = this.ctx.player;
    if (p.mode === 'vehicle') {
      if (this.target?.walk) return null;
      const k = this.vehicles.current?.kind;
      if (k === 'car' || k === 'taxi' || k === 'van' || isServiceKind(k ?? null)) return 'car';
      if (k === 'ebike' || k === 'cargoBike' || k === 'escooter') return 'bike';
      return null;
    }
    if (!this.target?.walk && (this.pref === 'car' || this.pref === 'bike' || this.pref === 'foot')) return this.pref;
    return 'foot';
  }

  private hidePanel(): void { this.lastPanel = ''; if (!this.panel.classList.contains('hidden')) this.panel.classList.add('hidden'); }

  update(dt: number): void {
    this.time.value += dt;
    const wp = this.maps.waypoint;
    const g = this.graph();
    if (wp !== this.target) { this.target = wp; this.failedFor = null; this.route = null; if (wp) this.plan('new'); }
    if (!wp) { this.clear(); return; }
    if (wp.quiet) { this.offTime = 0; this.line.visible = false; this.lastPanel = ''; this.hidePanel(); return; }
    const pm = this.ctx.player.mode;
    // v MHD navigace čeká, po výstupu se trasa přepočítá
    if (pm === 'transit' || pm === 'cutscene' || pm === 'interior') { this.wasTransit = true; this.line.visible = false; this.hidePanel(); return; }
    if (this.maps.hideTripTarget(wp)) { this.line.visible = false; this.hidePanel(); return; }
    if (this.wasTransit) { this.wasTransit = false; if (this.pref === 'transit') this.pref = 'auto'; this.plan('mode'); }
    if (!this.route && g && (!wp.walk || this.mode) && this.failedFor !== wp) this.plan('new');
    const mode = this.currentMode();
    if (mode !== this.mode && (mode === null || g)) this.plan('mode');
    // nová uzavírka na trase: hlášená objížďka; jiná změna uzavírek trasu jen tiše přepočítá
    if (this.route && this.mode === 'car') {
      const { edges, version } = this.closures();
      if (version !== this.closureVersion) this.plan(this.route.steps.some((st) => edges.has(st.edge)) ? 'reroute' : 'mode');
    }
    const r = this.route;
    if (!r || !this.mode) { this.line.visible = false; this.updatePanel(); return; }
    const p = this.ctx.player.pos;
    const pr = projectOnRoute(r.points, r.cum, p.x, p.z, this.progress, 250,
      r.underground ? i=>r.underground!.get(i)?.tube===this.ctx.player.bore?.id : undefined);
    if (pr.dist < 60) this.progress = Math.max(this.progress - 20, pr.s);
    // sjetí z trasy → přepočet
    if (pr.dist > REROUTE[this.mode]) this.offTime += dt; else this.offTime = 0;
    const now = performance.now();
    if (this.offTime > 1.5 && now - this.lastPlan > 4000) { this.stats.reroutes++; this.plan('reroute'); return; }
    if (!this.atMissionPoint) this.announce(pr.dist);
    this.updateLine();
    this.updatePanel();
  }

  /** naplánuje trasu k aktuálnímu cíli */
  plan(reason: 'new' | 'mode' | 'reroute'): void {
    const wp = this.target, g = this.graph();
    this.lastPlan = performance.now();
    this.offTime = 0;
    this.mode = this.currentMode();
    this.route = null; this.maneuvers = []; this.nextIdx = 0; this.progress = 0; this.said = { far: -1, near: -1 };
    this.transitHint = null;
    if (!wp || !g || !this.mode) return;
    const p = this.ctx.player.pos;
    let tx = wp.x, tz = wp.z;
    if (!wp.walk && this.pref === 'transit' && this.ctx.player.mode === 'foot') {
      const rec = this.transitAdvice(p.x, p.z, wp.x, wp.z);
      if (rec) { tx = rec.x; tz = rec.z; this.transitHint = rec.text; }
    }
    const t0 = performance.now();
    let mode = this.mode;
    const closures = this.closures();
    this.closureVersion = closures.version;
    let route = g.routeXZ(p.x, p.z, tx, tz, mode, 500, this.ctx.player.bore?.id, mode === 'car' ? closures.edges : undefined, p.y);
    if (!route && mode === 'bike') { route = g.routeXZ(p.x, p.z, tx, tz, 'foot', 500); if (route) mode = 'foot'; }
    this.stats.lastMs = performance.now() - t0;
    this.stats.plans++;
    if (!route) {
      this.failedFor = wp;
      if (reason !== 'mode') this.ctx.hud.notify(t('nav.noRoute'), 'info');
      return;
    }
    // dojezd z konce sítě k cíli (cíl mimo silnici)
    const n = route.points.length;
    const ex = route.points[n - 2], ez = route.points[n - 1];
    const tail = Math.hypot(tx - ex, tz - ez);
    if (tail > (wp.walk ? 0.05 : 3) && tail < 400) { route.points.push(tx, tz); route.cum.push(route.length + tail); route.length += tail; }
    this.route = route;
    this.dest = { x: tx, z: tz };
    this.maneuvers = buildManeuvers(route.points, route.cum, this.junctions(route, g, mode));
    const first = this.maneuvers[0];
    if (reason === 'reroute') this.say(t('nav.say.reroute'));
    else if (reason === 'new' && !wp.quiet) this.say(`${t('nav.say.route', { dist: spokenDistance(Math.max(50, route.length)) })}${first && first.type !== 'arrive' && first.s < 300 ? ' ' + phrase(first, first.s) : ''}`);
    if (first && first.s < 300) this.said.far = 0;
    if (first && first.s < announceDistances(mode).near * 1.5) this.said.near = 0;
    this.lineAt = -1e9;
  }

  /** křižovatky na trase (uzly mezi kroky) s informací, zda je tam volba směru */
  private junctions(r: Route, g: RoadGraph, mode: TravelMode) {
    const out: { s: number; choice: boolean; street?: string; prevStreet?: string }[] = [];
    let s = 0;
    for (let i = 0; i < r.steps.length - 1; i++) {
      const st = r.steps[i];
      s += Math.abs(st.s1 - st.s0);
      const node = st.forward ? g.d.edges.b[st.edge] : g.d.edges.a[st.edge];
      let deg = 0;
      for (let k = g.adjStart[node]; k < g.adjStart[node + 1]; k++) {
        const e = g.adjEdge[k];
        if (g.allowed(e, g.d.edges.a[e] === node, mode)) deg++;
      }
      const next = r.steps[i + 1];
      out.push({ s, choice: deg >= 3, street: g.nameOf(next.edge), prevStreet: g.nameOf(st.edge) });
    }
    return out;
  }

  /** nejbližší zastávka MHD u startu a u cíle (doporučení) */
  transitAdvice(x0: number, z0: number, x1: number, z1: number): { x: number; z: number; text: string } | null {
    const { closure } = this.transit;
    // zastávky, kam kvůli závodu nic nedojede, se vynechají stejně jako zavřené stanice metra
    const all = this.transit.stops.map((s) => ({ s, lines: openLines(s, closure) })), open = all.filter((o) => o.lines.size);
    const stops = open.length ? open : all;
    if (!stops.length) return null;
    const near = (x: number, z: number) => {
      let best = stops[0], bd = Infinity;
      for (const o of stops) { const d = Math.hypot(o.s.x - x, o.s.z - z); if (d < bd) { bd = d; best = o; } }
      return { ...best, d: bd };
    };
    const a = near(x0, z0), b = near(x1, z1);
    // metro: nejbližší stanice (vstup) u startu, když je blíž než povrchová zastávka
    let metro: { name: string; lines: string[]; x: number; z: number; d: number } | null = null;
    const { time, transit } = this.ctx;
    if (metroOpen(transit, time.seconds, time.date).open) {
      for (const st of openStations(transit.metroStations, time.date, time.seconds)) {
        for (const e of st.entrances.length ? st.entrances : [st]) {
          const d = Math.hypot(e.x - x0, e.z - z0);
          if (!metro || d < metro.d) metro = { name: st.name, lines: st.lines, x: e.x, z: e.z, d };
        }
      }
    }
    const direct = Math.hypot(x1 - x0, z1 - z0);
    if (direct < 600) return { x: x1, z: z1, text: t('nav.walkInstead') };
    const common = [...a.lines].filter((l) => b.lines.has(l));
    if (metro && metro.d < a.d * 0.8 && metro.d < 700) {
      return { x: metro.x, z: metro.z, text: t('nav.metroHint', { lines: metro.lines.join(', '), station: metro.name, dist: formatDistance(metro.d), stop: b.s.name }) };
    }
    const lines = common.length ? t('nav.lineDirect', { lines: common.slice(0, 3).join(', '), stop: b.s.name }) : t('nav.lineTransfer', { lines: [...a.lines].slice(0, 4).join(', '), stop: b.s.name });
    return { x: a.s.x, z: a.s.z, text: t('nav.stopHint', { stop: a.s.name, dist: formatDistance(a.d), lines }) };
  }

  private announce(offRoute: number): void {
    const r = this.route!;
    while (this.nextIdx < this.maneuvers.length - 1 && this.progress > this.maneuvers[this.nextIdx].s + 6) {
      this.nextIdx++;
      this.said = { far: -1, near: -1 };
    }
    const m = this.maneuvers[this.nextIdx];
    if (!m) return;
    const dist = m.s - this.progress;
    const { far, near } = announceDistances(this.mode!);
    if (m.type === 'arrive') {
      const straight = Math.hypot(this.dest.x - this.ctx.player.pos.x, this.dest.z - this.ctx.player.pos.z);
      if (((dist < 18 && offRoute < 25) || straight < 18) && this.said.near !== this.nextIdx) { this.said.near = this.nextIdx; this.say(t('nav.say.arrived')); }
      return;
    }
    if (dist < near && this.said.near !== this.nextIdx) { this.said.near = this.nextIdx; this.say(phrase(m, null)); }
    else if (dist < far && dist > near * 1.6 && this.said.far !== this.nextIdx && this.said.near !== this.nextIdx) { this.said.far = this.nextIdx; this.say(phrase(m, dist)); }
    void r;
  }

  private say(text: string): void {
    this.stats.spoken.push(text);
    if (this.stats.spoken.length > 20) this.stats.spoken.shift();
    // hlasová navigace mluví jazykem rozhraní (en-GB, jinak jiný anglický hlas; bez hlasu zůstane text v panelu)
    if (this.voice) this.ctx.audio.say(text, speechLang());
  }

  /** při focení šipky na zemi do záběru nepatří; `visible` řídí trasa, proto se skrývají vrstvou a po zavření fotoaparátu se vrátí */
  conceal(photo: boolean): void {
    if (photo === this.concealed) return; // jen při změně: skripty snímků si čáru skrývají samy
    this.concealed = photo;
    this.line.layers.mask = photo ? 0 : 1;
  }
  private concealed = false;

  /** čára trasy ve světě od aktuálního postupu dopředu */
  private updateLine(): void {
    const r = this.route!, mode = this.mode!;
    const show = (this.ctx.player.mode === 'foot' || this.ctx.player.mode === 'vehicle') && !this.atMissionPoint;
    this.line.visible = show;
    if (!show) return;
    if (this.lineRoute === r && Math.abs(this.progress - this.lineAt) < 3) return;
    this.lineRoute = r;
    this.lineAt = this.progress;
    const step = mode === 'car' ? 2 : 1.5;
    const s0 = Math.max(0, this.progress - 2);
    const s1 = Math.min(r.length, s0 + LINE_AHEAD[mode]);
    const hw = mode === 'car' ? 0.9 : 0.55;
    const col = this.ctx.collision;
    let yPrev = this.ctx.player.pos.y + 1;
    let n = 0;
    for (let s = s0; n < MAX_LINE; s += step) {
      const ss = Math.min(s, s1);
      const [x, z] = pointAtS(r.points, r.cum, ss);
      const [xb, zb] = pointAtS(r.points, r.cum, Math.max(0, ss - 1));
      const [xf, zf] = pointAtS(r.points, r.cum, Math.min(r.length, ss + 1));
      let dx = xf - xb, dz = zf - zb;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      const segment=r.underground ? lowerIndex(r.cum,ss) : -1;
      const span=r.underground?.get(segment);
      const graph = span ? this.graph() : null;
      const segLen = span ? r.cum[segment + 1] - r.cum[segment] : 0;
      const frac = segLen > 1e-6 ? Math.max(0, Math.min(1, (ss - r.cum[segment]) / segLen)) : 0;
      const undergroundY = span && graph ? tunnelFloor(graph.d, span.edge, true, span.s0 + (span.s1 - span.s0) * frac) : undefined;
      const floor = undergroundY ?? col.groundAt(x, z, yPrev + 1.5).y;
      const y = floor + (mode === 'car' ? 0.32 : 0.26);
      yPrev = y;
      const rx = -dz * hw, rz = dx * hw;
      const o = n * 6;
      this.linePos[o] = x - rx; this.linePos[o + 1] = y; this.linePos[o + 2] = z - rz;
      this.linePos[o + 3] = x + rx; this.linePos[o + 4] = y; this.linePos[o + 5] = z + rz;
      const t = n * 4;
      this.lineUV[t] = -1; this.lineUV[t + 1] = ss - s0;
      this.lineUV[t + 2] = 1; this.lineUV[t + 3] = ss - s0;
      n++;
      if (ss >= s1) break;
    }
    this.lineLen.value = Math.max(41, s1 - s0);
    const geo = this.line.geometry;
    geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
    (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
  }

  /**
   * U služebního cíle na dosah stačí krok v panelu mise, „0 m cíl“ by jen překážel. Zásah si dosah rozšíří (`near`):
   * chodí se kolem něj i po vozovce, kde by pěší trasa vedla oklikou.
   */
  private get atMissionPoint(): boolean {
    const at = this.maps.missionPoint, p = this.ctx.player.pos;
    return !!at && at === this.target && Math.hypot(at.x - p.x, at.z - p.z) < (at.near ?? 5);
  }

  private updatePanel(): void {
    let html = '';
    const r = this.atMissionPoint ? null : this.route;
    if (r && this.mode) {
      const m = this.maneuvers[this.nextIdx], target = this.target;
      const tripTarget = target && this.maps.isTripTarget(target) ? target : null;
      const { x, z } = this.ctx.player.pos;
      // Konec navržené trasy může ležet blíž než skutečný cíl po opuštění chodníku.
      const direct = tripTarget ? Math.hypot(tripTarget.x - x, tripTarget.z - z) : 0;
      const left = Math.max(direct, r.length - this.progress);
      const eta = r.time * (left / Math.max(1, r.length));
      const hasNextTurn = m && m.type !== 'arrive';
      const dist = formatDistance(hasNextTurn ? Math.max(0, m.s - this.progress) : left);
      const min = Math.max(1, Math.round(eta / 60));
      const tripName = tripTarget && this.ctx.input.touchMode ? escapeHtml(tripTarget.label) : '';
      // Vedle pojmenovaného cíle by holá vzdálenost vypadala jako druhá vzdálenost k cíli.
      const distance = tripName && hasNextTurn ? t('nav.turnIn', { dist }) : dist;
      const info = m?.type === 'arrive' && !tripName
        ? lastLegHtml(escapeHtml(target?.label ?? ''), modeLabel(this.mode), left, min)
        : `${tripName ? `<span class="nav-trip-target">${tripName}</span>` : ''}<b>${distance}</b><span class="nav-more"> ${escapeHtml(m?.street ?? '')}<br><small>${t('nav.left', { mode: modeLabel(this.mode), dist: formatDistance(left), min })}</small></span>`;
      html = `<div class="nav-turn">${iconSvg(m?.type ?? 'straight')}</div><div class="nav-info">${info}${this.transitHint ? `<br><small class="nav-line">${escapeHtml(this.transitHint)}</small>` : ''}</div>`;
    } else if (this.target && !this.mode && !this.atMissionPoint) {
      html = `<div class="nav-turn">${iconSvg('arrive')}</div><div class="nav-info nav-off"><span class="nav-name">${escapeHtml(this.target.label)}</span><span class="nav-more"><br><small>${t('nav.offRoad')}</small></span></div>`;
    }
    if (html !== this.lastPanel) {
      this.lastPanel = html;
      this.panel.innerHTML = html;
      iconizeDom(this.panel);
      this.panel.classList.toggle('hidden', !html);
    }
  }

  private drawOverlay(g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], _scale: number, mini: boolean): void {
    const r = this.route;
    if (!r) return;
    const startIdx = mini ? Math.max(0, lowerIndex(r.cum, this.progress) - 1) : 0;
    g.save();
    const palette = accessiblePalette(this.ctx.settings.colorVision, this.ctx.settings.highContrast);
    const style = palette ? gpsStyle(palette, this.maps.waypointIsMission) : null;
    const color = style?.color ?? (this.maps.missionPoint ? '#ffb52e' : '#8b45e0');
    g.lineCap = style ? 'butt' : 'round';
    g.lineJoin = 'round';
    // V tunelu přerušit i obrys. Na povrchu má přístupná trasa vlastní vzor GPS.
    for (const outline of [true, false]) {
      g.strokeStyle = outline ? (style ? UI_INK : 'rgba(255,255,255,.95)') : color;
      g.lineWidth = outline ? (style ? 8 : mini ? 8 : 9) : (style ? 5 : mini ? 5 : 5.5);
      const surface = !outline && style ? style.dash : [];
      let underground: boolean | undefined;
      for (let i = startIdx + 1; i < r.points.length / 2; i++) {
        const next = r.underground?.has(i - 1) ?? false;
        if (next !== underground) {
          if (underground !== undefined) g.stroke();
          underground = next;
          g.beginPath();
          g.setLineDash(underground ? [5, 5] : surface);
          g.moveTo(...toS(r.points[2 * i - 2], r.points[2 * i - 1]));
        }
        g.lineTo(...toS(r.points[2 * i], r.points[2 * i + 1]));
      }
      if (underground !== undefined) g.stroke();
    }
    g.restore();
  }

  private legendHtml(): string {
    const btn = (p: NavPref, label: string, name = label) => {
      const active = this.pref === p;
      return `<button data-nav="${p}" aria-pressed="${active}" aria-label="${escapeHtml(name)}" class="map-nav-button">${label}</button>`;
    };
    const r = this.route;
    const info = r ? `<span class="map-nav-route">${t('nav.route', { dist: formatDistance(r.length), min: Math.max(1, Math.round(r.time / 60)) })}${this.mode ? ' ' + modeLabel(this.mode) : ''}</span>` : `<span class="map-nav-route">${t(this.target ? 'nav.routeNone' : 'nav.clickMap')}</span>`;
    const controls = this.maps.waypoint?.walk ? modeLabel('foot') :
      btn('auto', t('nav.byVehicle')) + btn('foot', '🚶', modeLabel('foot')) + btn('bike', '🚲', modeLabel('bike')) + btn('car', '🚗', modeLabel('car')) + btn('transit', t('nav.transit'));
    return `<div class="map-nav">${info}<div class="map-nav-modes" role="group" aria-label="${escapeHtml(t('nav.title'))}">${controls}</div>${this.transitHint ? `<small>${escapeHtml(this.transitHint)}</small>` : ''}</div>`;
  }

  clear(): void {
    if (!this.route && !this.line.visible && !this.lastPanel) return;
    this.route = null; this.maneuvers = []; this.mode = null; this.transitHint = null;
    this.line.visible = false;
    this.lastPanel = '';
    this.panel.innerHTML = '';
    this.panel.classList.add('hidden');
  }
}

function lowerIndex(cum: number[], s: number): number {
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  return lo;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}
