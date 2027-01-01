import { routeColors } from '../transit/routePalette';
import { miniMeters } from '../settings/miniZoom';
import { entranceWaypoint } from '../missions/entranceAccess';
import { MapServices } from './mapServices';
import { nearestMapHit, transitTarget, type MapHit } from './mapTransitTarget';
import { KIND_ICON, MAP, STOP_SIGN, marker, outlineLabel, playerArrow, targetMarker, northDistance, NORTH_R } from './mapSymbols';
import { legendHtml, legendKeys, paintLegend } from './mapLegend';
import { accessiblePalette, transitDash, transitStyle, UI_CONTRAST_INK, UI_INK, UI_MUTED, type AccessiblePalette } from './a11yPalette';
import { accessibleLegend } from './a11yMap';
import { panelControls } from './a11y';
import { t } from '../i18n';
import type { GameCtx } from '../core/ctx';
import type { Transit } from '../transit/Transit';
import type { MetroStation } from '../data/types';
import { LANDMARKS } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import type { Waypoint } from '../activities/Activities';
import type { RoadGraph } from '../roads/RoadGraph';
import { dataPath } from '../data/dataPath';
import { easeView, fitLabel, markerCovered, markerInView, miniView, placeLabel, placeTargetLabel, wrapLabel, type LabelBox, type MapAnchor, type MapRect } from './mapGrid';
import { MAP_COLORS, type MapTheme } from './mapStyle';
import { MapLabels } from './mapLabels';
import { MapTiles } from './MapTiles';
import { iconizeDom, iconSvg } from './icons';

const LANDMARK_AT = LANDMARKS.map((lm) => toLocal(lm.lat, lm.lon));
const tynMarker = LANDMARK_AT[LANDMARKS.findIndex(lm => lm.id === 'tyn')];
const MAX_ZOOM = 24;
const clampZoom = (zoom: number): number => Math.max(1, Math.min(MAX_ZOOM, zoom));
const pixelRatio = (max: number): number => Math.min(max, window.devicePixelRatio || 1);

/** Minimapa (rotující s kamerou) a velká mapa (M) s nastavením cíle. */
export class Maps {
  private mini = document.getElementById('minimap') as HTMLCanvasElement;
  private mg = this.mini.getContext('2d')!;
  /** Podklad minimapy bez natočení: otočené dlaždice nechávají pruh podkladu. */
  private miniBase = document.createElement('canvas');
  private miniBg = this.miniBase.getContext('2d')!;
  private bigWrap = document.getElementById('bigmap')!;
  private big = document.getElementById('bigmap-canvas') as HTMLCanvasElement;
  private bg = this.big.getContext('2d')!;
  private legend = document.getElementById('bigmap-legend')!;
  private tools = document.createElement('div');
  private regionAttribution = document.getElementById('bigmap-attribution-region')!;
  /** doplňkové vrstvy (např. trasa navigace) v souřadnicích mapy; mini = minimapa (agent D) */
  readonly overlays: ((g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], scale: number, mini: boolean) => void)[] = [];
  /** doplňky legendy velké mapy (HTML) a element legendy pro jejich ovládání */
  readonly legendHooks: (() => string)[] = [];
  get legendEl(): HTMLElement { return this.legend; }
  /** Volá se po skutečném zavření velké mapy (i mimo klávesu Esc), např. pro návrat pozastaveného telefonu. */
  onBigClose: (() => void) | null = null;
  bigOpen = false;
  readonly services = new MapServices();
  private readonly bigMarkers: MapHit[] = [];
  private personalPoint: Waypoint | null = null;
  private service: { owner: string; point: Waypoint } | null = null;
  get missionPoint(): Waypoint | null { return this.service?.point ?? null; }
  setMissionPoint(owner: string, point: Waypoint | null): void {
    if (point) this.service = { owner, point };
    else if (this.service?.owner === owner) this.service = null;
  }
  get waypoint(): Waypoint | null { return this.missionPoint ?? this.personalPoint; }
  set waypoint(w: Waypoint | null) { this.personalPoint = w; }
  /** Osobní cíl bez cíle právě běžící mise; ten si mise po načtení nastaví sama. */
  get personalWaypoint(): Waypoint | null { return this.personalPoint; }
  /** Nástup u jiného vstupu téže stanice také splní osobní cíl. */
  enteredMetro(station: MetroStation): void {
    const point = this.personalPoint;
    if (!point || point.keep || point.ownMission || point === this.tripPoint) return;
    // Volný klik má stejnou toleranci jako zrušení bodu druhým klikem na mapě.
    // Pojmenovaná místa u stanice (třeba restaurace) musí zůstat.
    const custom = !point.label || point.label === t('map.customTarget');
    if (!custom && point.label !== station.name) return;
    const matches = (p: { x: number; z: number }) => custom
      ? Math.hypot(p.x - point.x, p.z - point.z) < 30
      : p.x === point.x && p.z === point.z;
    if (matches(station) || station.entrances.some(matches)) this.personalPoint = null;
  }
  private tripPoint: Waypoint | null = null;
  private tripTargetNear = false;
  isTripTarget(point: Waypoint): boolean { return point === this.tripPoint; }

  /** Na místě stačí karta s úkolem. Rezerva brání blikání při pohybu kolem hranice. */
  hideTripTarget(point: Waypoint): boolean {
    if (!this.isTripTarget(point)) return false;
    const { mode, pos } = this.ctx.player;
    const dist = Math.hypot(point.x - pos.x, point.z - pos.z);
    this.tripTargetNear = dist <= (this.tripTargetNear ? 14 : 10);
    return mode === 'transit' || this.tripTargetNear;
  }
  /** Výlet zůstává osobním cílem: dojezd i porovnání identity fungují jako dřív. */
  setTripWaypoint(w: Waypoint | null): void {
    this.tripTargetNear = false;
    this.tripPoint = this.waypoint = w;
  }
  private isMissionTarget(w: Waypoint): boolean {
    return w === this.missionPoint || w === this.tripPoint || (!!w.keep && !w.walk) || !!w.ownMission;
  }
  get waypointIsMission(): boolean {
    const point = this.waypoint;
    return point !== null && this.isMissionTarget(point);
  }
  private bbox;
  private zoom = 1;
  private pan = { x: 0, z: 0 };
  /** právě nakreslený výřez; při přiblížení kolečkem dojíždí k `pan` a `zoom` */
  private view = { x: 0, z: 0, zoom: 1 };
  private anchor: MapAnchor | null = null;
  private frame = 0;
  private frameAt = 0;
  private legendHtml = '';
  /** na malém displeji mají přednost trasa a mapa, vysvětlivky se rozbalí na požádání */
  private legendOpen = innerWidth > 760 && innerHeight > 480;
  /** první kresba ještě nemá rozměry legendy a tlačítek, proto se hned překreslí */
  private chromeReady = false;
  private tiles: MapTiles;
  private labels = new MapLabels();
  private miniStamp = '';
  private miniAt = 0;
  invalidateMini(): void { this.miniAt = -Infinity; }
  private miniSize = 0;
  private miniSizeAt = 0;
  /** noc a silniční síť dodá Game; bez nich je mapa denní a bez názvů ulic */
  night: () => number = () => 0;
  graph: () => RoadGraph | null = () => null;
  requestClose: () => void = () => this.toggleBig(false);
  private theme: MapTheme = 'day';
  private opener: HTMLElement | null = null;

  constructor(private ctx: GameCtx, private transit: Transit, private landmarkFilter: (id: string) => boolean) {
    this.bbox = ctx.world.bbox;
    this.big.tabIndex = 0;
    this.big.setAttribute('role', 'application');
    this.big.setAttribute('aria-label', t('map.title'));
    document.addEventListener('keydown', this.onBigKey);
    this.bindMapPointers();
    this.tiles = new MapTiles(this.bbox, () => new URL(dataPath, location.href).href);
    this.tiles.onTile = () => { if (this.bigOpen) this.schedule(); };
    this.big.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = this.big.getBoundingClientRect();
      const lines = e.deltaMode === 1 ? e.deltaY / 3 : e.deltaY / 100;
      this.zoomBy(1.35 ** -Math.max(-2, Math.min(2, lines)), e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
    }, { passive: false });
    window.addEventListener('resize', () => { if (this.bigOpen) this.drawBig(); });
    this.tools.id = 'bigmap-tools';
    this.tools.addEventListener('click', e => {
      const tool = (e.target as HTMLElement).closest<HTMLElement>('[data-map]')?.dataset.map;
      if (tool === 'me') { this.anchor = null; this.pan = { x: this.ctx.cityPos.x, z: this.ctx.cityPos.z }; this.glide(); }
      else if (tool === 'close') this.requestClose();
      else if (tool) this.zoomBy(tool === 'in' ? 1.6 : 1 / 1.6);
    });
    this.bigWrap.append(this.tools);
    this.big.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Jeden prst posouvá, dva drží bod pod středem gesta i při změně měřítka. */
  private bindMapPointers(): void {
    const canvas = this.big, points = new Map<number, [number, number]>();
    let dragged = false;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', e => {
      if ((e.button !== 0 && e.button !== 1 && e.button !== 2) || points.size >= 2) return;
      canvas.setPointerCapture(e.pointerId);
      // prostřední a pravé tlačítko jen posouvá, cíl nastaví levé
      dragged = points.size > 0 || e.button !== 0;
      points.set(e.pointerId, [e.clientX, e.clientY]);
    });
    canvas.addEventListener('pointermove', e => {
      const prev = points.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      if (!dragged) { this.settle(); canvas.classList.add('grabbing'); }
      dragged = true;
      const other = [...points].find(([id]) => id !== e.pointerId)?.[1];
      const rect = canvas.getBoundingClientRect();
      let x = prev[0], y = prev[1], mx = dx, my = dy;
      const old = this.scaleBig();
      if (other) {
        const d = Math.hypot(x - other[0], y - other[1]);
        if (d > 0) this.zoom = clampZoom(this.zoom * Math.hypot(e.clientX - other[0], e.clientY - other[1]) / d);
        x = (x + other[0]) / 2; y = (y + other[1]) / 2; mx /= 2; my /= 2;
      }
      const next = this.scaleBig(), factor = canvas.width / rect.width;
      x -= rect.left + rect.width / 2; y -= rect.top + rect.height / 2;
      this.pan.x += factor * (x / old - (x + mx) / next);
      this.pan.z += factor * (y / old - (y + my) / next);
      points.set(e.pointerId, [e.clientX, e.clientY]);
      this.settle();
    });
    canvas.addEventListener('pointerup', e => {
      const start = points.get(e.pointerId);
      points.delete(e.pointerId);
      canvas.classList.remove('grabbing');
      if (start && !dragged && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 5) this.onBigClick(e);
    });
    for (const type of ['pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(type, e => { points.delete(e.pointerId); canvas.classList.remove('grabbing'); });
    }
  }

  private get palette() { return accessiblePalette(this.ctx.settings.colorVision, this.ctx.settings.highContrast); }
  private get mapInk() {
    return this.ctx.settings.highContrast ? UI_CONTRAST_INK : this.palette ? UI_INK : MAP.ink;
  }

  /** Ztmaví texturu země pod noční nebo přístupnou mapou, než ji nahradí kreslené dlaždice. */
  private shadeGround(g: CanvasRenderingContext2D, view: MapRect, toS: (x: number, z: number) => [number, number], s: number): void {
    const [x, y] = toS(view.minX, view.minZ);
    g.save();
    g.globalAlpha = this.ctx.settings.highContrast ? .78 : .58;
    g.fillStyle = this.mapInk; g.fillRect(x, y, (view.maxX - view.minX) * s, (view.maxZ - view.minZ) * s);
    g.restore();
  }

  /** vykreslí podklad (přehled celého města + detailní okno kolem hráče) do obdélníku v metrech */
  private drawGround(g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], s: number): void {
    // okolí Prahy (po načtení při letu) pod mapou města
    for (const layer of [this.ctx.terrain.regionMap, this.ctx.terrain.overview, this.ctx.terrain.detail]) {
      if (!layer) continue;
      const r = layer.rect;
      const [x0, z0] = toS(r.minX, r.minZ);
      g.drawImage(layer.bitmap, x0, z0, (r.maxX - r.minX) * s, (r.maxZ - r.minZ) * s);
    }
  }

  /** Kreslená mapa; dokud se první dlaždice nedokreslí, poslouží textura země. */
  private drawBase(g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], s: number, dpr: number, view: MapRect, layer: 'mini' | 'big'): void {
    const night = this.night();
    if (this.palette) this.theme = 'night';
    else if (this.theme === 'day' ? night > .6 : night < .4) this.theme = night > .5 ? 'night' : 'day';
    const b = this.bbox, outside = view.minX < b.minX || view.minZ < b.minZ || view.maxX > b.maxX || view.maxZ > b.maxZ;
    const region = this.ctx.terrain.regionMap;
    if (outside && region) {
      const [x, z] = toS(region.rect.minX, region.rect.minZ);
      g.drawImage(region.bitmap, x, z, (region.rect.maxX - region.rect.minX) * s, (region.rect.maxZ - region.rect.minZ) * s);
      if (this.theme === 'night') this.shadeGround(g, view, toS, s);
    }
    // Worker mapy čte stejná data jako přehled města; začne až po něm, aby nezdržel start.
    if (!this.ctx.terrain.overview) {
      this.drawGround(g, toS, s);
      if (this.theme === 'night') this.shadeGround(g, view, toS, s);
      return;
    }
    if (this.tiles.draw(g, toS, s, dpr, view, this.theme, layer)) return;
    this.drawGround(g, toS, s);
    if (this.theme === 'night') this.shadeGround(g, view, toS, s);
    this.tiles.draw(g, toS, s, dpr, view, this.theme, layer);
  }

  /** slabý stroj (Auto na dně): minimapa se překreslí nejvýš pětkrát za sekundu */
  coarseMini = false;

  drawMini(): void {
    const palette = this.palette, ink = this.mapInk;
    const p = this.ctx.cityPos;
    const yaw = this.ctx.rig.yaw;
    const heading = this.ctx.player.heading;
    // Stojící hráč: stačí překreslit při změně, nové dlaždici a dvakrát za sekundu kvůli trase a uzavírkám.
    const now = performance.now(), wp = this.waypoint;
    const stamp = `${p.x.toFixed(1)},${p.z.toFixed(1)},${yaw.toFixed(3)},${heading.toFixed(2)},${this.tiles.version},${wp?.x},${wp?.z}`;
    if (now - this.miniAt < (stamp === this.miniStamp ? 500 : this.coarseMini ? 200 : 0)) return;
    this.miniStamp = stamp;
    this.miniAt = now;
    if (!this.miniSize || now - this.miniSizeAt > 1000) {
      this.miniSizeAt = now;
      const css = this.mini.clientWidth || 212, px = Math.round(css * pixelRatio(2));
      this.miniSize = css;
      if (this.mini.width !== px) this.mini.width = this.mini.height = px;
    }
    const g = this.mg, S = this.miniSize, dpr = this.mini.width / S;
    const speed = this.ctx.player.speed;
    const metersAcross = miniMeters(this.ctx.settings.miniZoom, speed);
    const k = S / metersAcross; // px na metr
    const reach = metersAcross / 2;
    const toS = (x: number, z: number): [number, number] => [(x - p.x) * k, (z - p.z) * k];
    // Výřez v metrech nezávisí na šířce plátna; větší písmo jen zvětší pixely.
    const view = miniView(p.x, p.z, reach);
    const px = this.mini.width;
    if (this.miniBase.width !== px) this.miniBase.width = this.miniBase.height = px;
    const bg = this.miniBg;
    bg.setTransform(dpr, 0, 0, dpr, 0, 0);
    bg.fillStyle = MAP_COLORS[this.theme].ground;
    bg.fillRect(0, 0, S, S);
    bg.save();
    bg.translate(S / 2, S / 2);
    this.drawBase(bg, toS, k, dpr, view, 'mini');
    bg.restore();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.save();
    g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = MAP_COLORS[this.theme].ground;
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    // kamera se dívá ve směru yaw (x=sin, z=cos); na minimapě chceme směr pohledu nahoru
    g.rotate(Math.PI + yaw);
    g.drawImage(this.miniBase, -S / 2, -S / 2, S, S);
    for (const o of this.overlays) o(g, toS, k, true);
    // Sever ustoupí cíli ke středu, metro, zastávky a památky pod ním se vynechají.
    const goals: { x: number; y: number; r: number }[] = [];
    for (const point of [this.personalPoint, this.missionPoint]) if (point) goals.push({ x: (point.x - p.x) * k, y: (point.z - p.z) * k, r: 11 });
    if (wp) {
      const ang = Math.atan2(wp.x - p.x, wp.z - p.z);
      for (const [d, r] of palette || this.waypointIsMission ? [[S / 2 - 10, 7], [S / 2 - 24, 8]] : [[S / 2 - 10, 7]]) goals.push({ x: Math.sin(ang) * d, y: Math.cos(ang) * d, r });
    }
    const north = this.north = northDistance(S, goals);
    // metro, zastávky, památky
    this.drawMarkers(g, toS, true, S, palette, ink, [], { x: p.x, z: p.z, r: reach + 1 }, undefined, undefined, dpr);
    g.restore();
    // hráč (šipka nahoru = směr postavy vůči kameře)
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(-(heading - yaw));
    g.fillStyle = '#fff'; g.strokeStyle = palette ? ink : '#000'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // směr k cíli na okraji
    if (this.waypoint) {
      const ang = Math.atan2(this.waypoint.x - p.x, this.waypoint.z - p.z) - yaw;
      g.save(); g.translate(S / 2, S / 2); g.rotate(-ang);
      const mission = this.waypointIsMission, target = targetMarker(palette, mission);
      g.fillStyle = target.fill; g.strokeStyle = ink; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, -S / 2 + 4); g.lineTo(6, -S / 2 + 16); g.lineTo(-6, -S / 2 + 16); g.closePath(); g.fill(); g.stroke();
      if (palette || mission) marker(g, 0, -S / 2 + (palette ? 25 : 23), palette ? 7 : 8, target.fill, target.sign, target.shape, ink, ang, dpr);
      g.restore();
    }
    g.fillStyle = '#fff'; g.font = '700 13px Signika, system-ui'; g.textAlign = 'center';
    // sever (cs „S“, en „N“)
    const nx = S / 2 - Math.sin(yaw) * north, ny = S / 2 + Math.cos(yaw) * north + 4;
    outlineLabel(g, t('map.north'), nx, ny, ink);
  }

  /** vzdálenost písmene severu od středu minimapy */
  private north = 0;

  private drawMarkers(g: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], mini: boolean, size: number,
    palette: AccessiblePalette | null, ink: string, taken: LabelBox[] = [], area: { x: number; z: number; r: number } | null = null,
    view?: { w: number; h: number }, holds?: ReadonlyMap<Waypoint, LabelBox>, dpr?: number): void {
    // minimapa se kreslí každý snímek: body mimo výřez vynechat dřív, než se přepočítají
    const skip = (x: number, z: number) => area !== null && (Math.abs(x - area.x) > area.r || Math.abs(z - area.z) > area.r);
    // Z dálky se značky nepřekrývají: metro a památky v pořadí katalogu, zbytek se ukáže po přiblížení.
    const far = !mini && this.view.zoom < 5, small = far ? 6 : 8;
    // Zblízka se ukážou všechny, místo si ale zaberou také, aby je nepřekryl název sousední.
    const fits = (x: number, y: number) => {
      const box = { x0: x - small, y0: y - small, x1: x + small, y1: y + small };
      if (far) return placeLabel(taken, box);
      if (!mini) taken.push(box);
      return true;
    };
    const rotation = mini ? -(Math.PI + this.ctx.rig.yaw) : 0;
    const half2 = (size / 2) ** 2, minNorth2 = (small + NORTH_R) ** 2;
    const visible = (x: number, y: number) => mini ? x * x + y * y < half2 && x * x + (y + this.north) ** 2 >= minNorth2 : !!view && x >= -10 && y >= -10 && x <= view.w + 10 && y <= view.h + 10;
    const names: [string, number, number][] = [];
    const label = (name: string, x: number, y: number) => { names.push([name, x, y]); };
    const cover = mini ? [] : this.chromeBoxes();
    const drawLabel = (name: string, x: number, y: number, target = false, own?: LabelBox) => {
      if (view && (!markerInView(x, y, view.w, view.h) || markerCovered(x, y, cover))) return;
      g.font = `600 ${Math.round(12 * this.textScale)}px Signika, system-ui`; g.textAlign = 'left'; g.textBaseline = 'middle';
      const lines = view ? wrapLabel(name, view.w - 16, text => g.measureText(text).width) : [name];
      const w = Math.max(...lines.map(line => g.measureText(line).width));
      const boxH = 8 + lines.length * 12;
      const at = view
        ? (target ? placeTargetLabel(x, y, w, view.w, view.h, boxH, taken, cover, own) : fitLabel(x, y, w, view.w, view.h, 8, 3, boxH, cover))
        : { tx: x + 11, ty: y, box: { x0: x + 9, y0: y - 8, x1: x + 13 + w, y1: y + 8 } };
      if (!at) return;
      if (palette) { lines.forEach((line, i) => outlineLabel(g, line, at.tx, at.box.y0 + 10 + i * 12, ink)); return; }
      const c = MAP_COLORS[this.theme];
      if (target) taken.push(at.box);
      else if (!placeLabel(taken, at.box)) return;
      g.lineJoin = 'round'; g.strokeStyle = c.halo; g.lineWidth = 3.5; g.fillStyle = c.text;
      lines.forEach((line, i) => {
        const ty = view ? at.box.y0 + 10 + i * 12 : at.ty;
        g.strokeText(line, at.tx, ty); g.fillText(line, at.tx, ty);
      });
    };
    const stopFill = palette ? UI_MUTED : MAP.stop;
    if (!mini) this.bigMarkers.length = 0;
    if (mini || this.view.zoom >= 7) for (const stop of this.transit.stops) {
      if (skip(stop.x, stop.z)) continue;
      const [x, y] = toS(stop.x, stop.z);
      if (!visible(x, y)) continue;
      marker(g, x, y, 7, stopFill, STOP_SIGN[stop.mode] ?? 'B', 'square', ink, rotation, dpr);
      if (!mini) this.bigMarkers.push({ stop, radius: 7 });
    }
    for (const [stations, sign] of [[this.ctx.transit.metroStations, 'M'], [this.ctx.transit.railStations ?? [], 'S']] as const) {
      for (const st of stations) {
        if (skip(st.x, st.z)) continue;
        const [x, y] = toS(st.x, st.z);
        if (!visible(x, y)) continue;
        if (!fits(x, y)) continue;
        marker(g, x, y, small, stopFill, sign, 'square', ink, rotation, dpr);
        if (!mini) this.bigMarkers.push({ stop: st, radius: small });
        if (!mini && this.view.zoom >= 3.5) label(sign === 'M' ? st.name + ' · ' + st.lines.join('/') : st.name, x, y);
      }
    }
    for (let i = 0; i < LANDMARKS.length; i++) {
      const lm = LANDMARKS[i], at = LANDMARK_AT[i];
      if (skip(at[0], at[1])) continue;
      const [x, y] = toS(at[0], at[1]);
      if (!visible(x, y)) continue;
      const done = this.landmarkFilter(lm.id);
      if (!fits(x, y)) continue;
      marker(g, x, y, small, done ? palette?.done ?? MAP.taken : palette ? UI_MUTED : MAP.place,
        done ? '✓' : KIND_ICON[lm.kind] ?? '•', 'disc', ink, rotation, dpr);
      if (!mini) this.bigMarkers.push({ landmark: at, radius: small });
      if (!mini && this.view.zoom >= 5) label(lm.name, x, y);
    }
    if (!mini) {
      this.services.chosen = this.waypoint;
      this.services.draw(g, toS, this.view.zoom >= 5, view, cover);
    }
    for (const [name, x, y] of names) drawLabel(name, x, y);
    if (!mini) {
      // zastávky místo pro názvy nezabírají, značka obchodu je ale zakrýt nesmí
      const stops = this.view.zoom >= 7 ? this.transit.stops.map(stop => toS(stop.x, stop.z)).filter(at => visible(...at)) : [];
      this.services.drawShops(g, toS, this.view.zoom, visible,
        [...taken, ...stops.map(([x, y]) => ({ x0: x - 7, y0: y - 7, x1: x + 7, y1: y + 7 }))]);
    }
    for (const point of [this.personalPoint, this.missionPoint]) {
      if (!point) continue;
      const [x, y] = toS(point.x, point.z);
      const target = targetMarker(palette, this.isMissionTarget(point));
      marker(g, x, y, 11, target.fill, target.sign, target.shape, ink, rotation, dpr);
      const text = point.mapLabel ?? point.label;
      // u služby už je jeden popisek; druhý delší by ho překryl a u kraje by se ořízl
      if (!mini && text && !(this.view.zoom >= 5 && this.services.covers(point))) drawLabel(text, x, y, true, holds?.get(point));
    }
  }

  /** Klávesnice nad velkou mapou: Tab drží fokus v mapě, šipky posouvají, +/− zoomují, Enter nastaví cíl ve středu. */
  private onBigKey = (e: KeyboardEvent): void => {
    if (!this.bigOpen) return;
    if (document.querySelector('dialog[open], #dialog:not(.hidden), .menu-overlay:not(.hidden), #phone:not(.hidden)')) return;
    const active = document.activeElement as HTMLElement | null;
    if (e.key === 'Tab') {
      const items = panelControls(this.bigWrap);
      if (!items.length) return;
      const i = items.indexOf(active as HTMLElement);
      const step = e.shiftKey ? -1 : 1;
      if (i >= 0 && i + step >= 0 && i + step < items.length) return;
      e.preventDefault();
      e.stopPropagation();
      items[i < 0 ? (step > 0 ? 0 : items.length - 1) : (i + step + items.length) % items.length].focus();
      return;
    }
    if (active !== this.big || e.altKey || e.ctrlKey || e.metaKey) return;
    const panStep = Math.max(80, this.big.width * 0.08) / this.scaleBig();
    if (e.key === 'ArrowLeft') this.pan.x -= panStep;
    else if (e.key === 'ArrowRight') this.pan.x += panStep;
    else if (e.key === 'ArrowUp') this.pan.z -= panStep;
    else if (e.key === 'ArrowDown') this.pan.z += panStep;
    else if (e.key === '+' || e.key === '=') this.zoom = clampZoom(this.zoom * 1.25);
    else if (e.key === '-' || e.key === '_') this.zoom = clampZoom(this.zoom / 1.25);
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      this.chooseWaypointAt(this.pan.x, this.pan.z);
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    this.anchor = null;
    this.glide();
  };

  toggleBig(force?: boolean): void {
    const wasOpen = this.bigOpen;
    this.bigOpen = force ?? !this.bigOpen;
    if (!this.bigOpen) this.chromeReady = false;
    this.bigWrap.classList.toggle('hidden', !this.bigOpen);
    if (this.bigOpen) {
      if (!wasOpen) {
        const active = document.activeElement;
        this.opener = active instanceof HTMLElement && active !== document.body
          && !this.bigWrap.contains(active) && active.getClientRects().length > 0 ? active : null;
      }
      this.pan = { x: this.ctx.cityPos.x, z: this.ctx.cityPos.z };
      this.zoom = 5;
      void this.services.open(() => { if (this.bigOpen) this.drawBig(); }, { ...this.pan });
      this.drawBig();
      this.big.focus();
    } else if (wasOpen) {
      cancelAnimationFrame(this.frame); this.frame = 0;
      this.tiles.close('big');
      const opener = this.opener;
      this.opener = null;
      if (opener?.isConnected && opener.getClientRects().length > 0 && !opener.closest('.hidden')) opener.focus();
      else {
        const active = document.activeElement;
        if (active instanceof HTMLElement && this.bigWrap.contains(active)) active.blur();
      }
      this.onBigClose?.();
    }
  }

  private get textScale(): number { return parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1; }
  private cssScale(zoom: number): number {
    const size = Math.min(window.innerWidth * 0.96, window.innerHeight * 0.92);
    return (size / (this.bbox.maxX - this.bbox.minX)) * zoom;
  }
  /** pixely plátna na metr pro cílové přiblížení */
  private scaleBig(): number { return this.cssScale(this.zoom) * (this.big.width / window.innerWidth); }

  /** Přiblížení kolem bodu `off` pixelů od středu; bez animace při omezeném pohybu. */
  private zoomBy(factor: number, offX = 0, offY = 0): void {
    const s = this.cssScale(this.view.zoom), at = { atX: this.view.x + offX / s, atZ: this.view.z + offY / s, offX, offY };
    this.zoom = clampZoom(this.zoom * factor);
    const to = this.cssScale(this.zoom);
    this.anchor = at;
    this.pan = { x: at.atX - offX / to, z: at.atZ - offY / to };
    this.glide();
  }
  private get still(): boolean { return document.body.classList.contains('calm-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches; }
  private glide(): void { if (this.still) this.settle(); else this.schedule(); }
  /** hned na cílovém místě, překreslí se v nejbližším snímku */
  private settle(): void { this.anchor = null; Object.assign(this.view, this.pan, { zoom: this.zoom }); this.schedule(); }
  private schedule(): void {
    if (this.frame || !this.bigOpen) return;
    this.frameAt = performance.now();
    const step = (now: number): void => {
      this.frame = 0;
      if (!this.bigOpen) return;
      const moving = easeView(this.view, { ...this.pan, zoom: this.zoom }, this.anchor, z => this.cssScale(z), Math.max(.001, (now - this.frameAt) / 1000));
      this.frameAt = now;
      this.renderBig();
      if (moving) this.frame = requestAnimationFrame(step); else this.anchor = null;
    };
    this.frame = requestAnimationFrame(step);
  }

  /** Překreslí mapu rovnou na cílovém výřezu. */
  drawBig(): void {
    this.anchor = null;
    Object.assign(this.view, this.pan, { zoom: this.zoom });
    this.renderBig();
  }

  private renderBig(): void {
    const w = window.innerWidth, h = window.innerHeight, dpr = pixelRatio(1.5);
    if (this.big.width !== Math.round(w * dpr) || this.big.height !== Math.round(h * dpr)) {
      this.big.width = Math.round(w * dpr); this.big.height = Math.round(h * dpr);
    }
    const g = this.bg, palette = this.palette, ink = this.mapInk, { view } = this;
    const s = this.cssScale(view.zoom);
    const toS = (x: number, z: number): [number, number] => [(x - view.x) * s + w / 2, (z - view.z) * s + h / 2];
    const rect: MapRect = { minX: view.x - w / 2 / s, minZ: view.z - h / 2 / s, maxX: view.x + w / 2 / s, maxZ: view.z + h / 2 / s };
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = this.theme === 'day' ? '#d9d3c7' : '#14181e'; g.fillRect(0, 0, w, h);
    this.drawBase(g, toS, s, dpr, rect, 'big');
    // V přístupném zobrazení zůstane metro čitelné nad tenčími povrchovými linkami.
    const routes = this.ctx.transit.routes;
    for (const r of palette ? [...routes.filter(r => r.mode !== 'metro'), ...routes.filter(r => r.mode === 'metro')] : routes) {
      // MHD (větev E): i vlaky, přívozy a trolejbusy; noční linky ne
      if (!['metro', 'tram', 'funicular', 'rail', 'ferry', 'trolleybus'].includes(r.mode) || r.night) continue;
      const v = r.variants[0];
      if (!v) continue;
      const style = palette ? transitStyle(palette, r.mode, r.short) : null;
      const metro = r.mode === 'metro';
      const display = routeColors(r.mode, r.short, this.theme);
      // zblízka stačí koleje v kresbě, z dálky by tramvaje překryly ulice
      if (!metro && !style && (s > 1.2 || (r.mode !== 'rail' && view.zoom < 2.5))) continue;
      const width = metro ? 4.5 : style || r.mode === 'rail' ? 2 : 1.4;
      g.setLineDash(style?.dash ?? transitDash(r.mode, r.short));
      g.beginPath();
      for (let i = 0; i < v.shape.length; i += 2) { const [sx, sz] = toS(v.shape[i], v.shape[i + 1]); i ? g.lineTo(sx, sz) : g.moveTo(sx, sz); }
      if (style || metro) {
        g.globalAlpha = 1; g.strokeStyle = style ? ink : display.outline ?? MAP_COLORS[this.theme].halo; g.lineWidth = width + 2;
        g.stroke();
      }
      g.strokeStyle = style?.color ?? display.color;
      g.lineWidth = width; g.globalAlpha = style || metro ? 1 : .55;
      g.stroke();
    }
    g.globalAlpha = 1;
    g.setLineDash([]);
    for (const o of this.overlays) o(g, toS, s, false);
    // místo pro služby, hráče a cíl s názvem; teprve kolem nich názvy čtvrtí, ulic a řeky
    const spot = ([x, z]: readonly [number, number]): LabelBox => {
      const [sx, sy] = toS(x, z);
      return { x0: sx - 9, y0: sy - 9, x1: sx + 9, y1: sy + 9 };
    };
    const cover = this.chromeBoxes();
    this.services.chosen = this.waypoint;
    const taken = [...this.services.boxes(g, toS, this.view.zoom >= 5, { w, h }, cover), spot([this.ctx.cityPos.x, this.ctx.cityPos.z])];
    const places = [...LANDMARKS.map(lm => spot(toLocal(lm.lat, lm.lon))),
      ...[...this.ctx.transit.metroStations, ...this.ctx.transit.railStations ?? []].map(st => spot([st.x, st.z]))];
    g.font = `600 ${Math.round(12 * this.textScale)}px Signika, system-ui`;
    const holds = new Map<Waypoint, LabelBox>();
    for (const point of [this.personalPoint, this.missionPoint]) if (point) {
      const [x, y] = toS(point.x, point.z);
      if (!markerInView(x, y, w, h) || markerCovered(x, y, cover)) continue;
      const text = point.mapLabel ?? point.label;
      const lines = text ? wrapLabel(text, w - 16, line => g.measureText(line).width) : [];
      const textW = lines.length ? Math.max(...lines.map(line => g.measureText(line).width)) : 0;
      const label = textW ? fitLabel(x, y, textW, w, h, 8, 3, 8 + lines.length * 12, cover)?.box : null;
      const box = label
        ? { x0: Math.min(x - 11, label.x0), y0: Math.min(y - 11, label.y0), x1: Math.max(x + 11, label.x1), y1: Math.max(y + 11, label.y1) }
        : { x0: x - 11, y0: y - 11, x1: x + 11, y1: y + 11 };
      holds.set(point, box);
      taken.push(box);
    }
    this.labels.draw(g, toS, s, rect, this.graph(), MAP_COLORS[this.theme], this.textScale, taken, places);
    this.drawMarkers(g, toS, false, Math.max(w, h), palette, ink, taken, null, { w, h }, holds);
    const p = this.ctx.cityPos;
    const [px, pz] = toS(p.x, p.z);
    playerArrow(g, px, pz, this.ctx.player.heading, ink);
    this.regionAttribution.hidden = !this.ctx.terrain.regionMap;
    const keys = [...legendKeys(palette, ink), ...this.services.legend()];
    const focused = document.activeElement instanceof HTMLElement && this.legend.contains(document.activeElement)
      ? document.activeElement : null;
    const focusedNav = focused?.dataset.nav ?? null;
    this.big.setAttribute('aria-label', t('map.title'));
    const html = `<h2>${t('map.title')}</h2>` + this.legendHooks.map(f => f()).join('') +
      `<details><summary>${t('map.legend.title')}</summary>${legendHtml(keys)}` +
      (palette ? `<p>${accessibleLegend(palette, this.waypointIsMission)}</p>` : '') +
      `</details><p class="map-keys">${t('map.controls')}</p>`;
    // barvy značek mění i paleta, ta v samotném textu být nemusí
    const stamp = `${html}|${ink}|${palette ? Object.values(palette).join() : ''}`;
    if (stamp === this.legendHtml) return;
    this.legendHtml = stamp;
    this.legend.innerHTML = html;
    iconizeDom(this.legend);
    paintLegend(this.legend, keys);
    const details = this.legend.querySelector('details')!;
    details.open = this.legendOpen;
    details.ontoggle = () => { this.legendOpen = details.open; if (this.bigOpen) this.schedule(); };
    this.tools.innerHTML = ([['in', 'plus'], ['out', 'minus'], ['me', 'locate'], ['close', 'close']] as const)
      .map(([id, icon]) => `<button data-map="${id}" aria-label="${t(`map.tool.${id}`)}" title="${t(`map.tool.${id}`)}">${iconSvg(icon)}</button>`).join('');
    if (focusedNav) [...this.legend.querySelectorAll<HTMLElement>('[data-nav]')]
      .find(button => button.dataset.nav === focusedNav)?.focus();
    if (!this.chromeReady) { this.chromeReady = true; this.schedule(); }
  }

  /** Panely a tlačítka nad kresbou; popisek pod nimi se nekreslí. */
  private chromeBoxes(): LabelBox[] {
    const canvas = this.big.getBoundingClientRect();
    const boxes: LabelBox[] = [];
    for (const el of [this.legend, this.tools, document.getElementById('bigmap-attribution')]) {
      if (!el || el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      boxes.push({ x0: r.left - canvas.left, y0: r.top - canvas.top, x1: r.right - canvas.left, y1: r.bottom - canvas.top });
    }
    return boxes;
  }

  private onBigClick(e: MouseEvent): void {
    const rect = this.big.getBoundingClientRect(), s = this.cssScale(this.view.zoom);
    const x = (e.clientX - rect.left - rect.width / 2) / s + this.view.x;
    const z = (e.clientY - rect.top - rect.height / 2) / s + this.view.z;
    this.chooseWaypointAt(x, z);
  }

  private chooseWaypointAt(x: number, z: number): void {
    const s = this.cssScale(this.view.zoom);
    const { hit, distance } = nearestMapHit(this.bigMarkers, x, z, s);
    // Služby se kreslí jako poslední, při stejné vzdálenosti mají přednost.
    const service = this.services.target(x, z, Math.min(distance, 10 / s));
    // Stávající značka chrámu nabízí doložený vstup stejně jako značka služby.
    const entrance = !service && tynMarker && this.ctx.canTravel &&
      (!hit || ('landmark' in hit && hit.landmark === tynMarker)) &&
      Math.hypot(x - tynMarker[0], z - tynMarker[1]) <= Math.min(distance, 20, 10 / s)
      ? entranceWaypoint('tyn') : undefined;
    if (entrance) {
      entrance.walk = true;
      entrance.pick = { kind: 'entrance', id: 'tyn' };
      Object.defineProperty(entrance, 'arrival', { get: () => t('interior.church'), enumerable: true });
    }
    const target = service ?? entrance ?? transitTarget(hit, this.ctx.cityPos);
    if (target) {
      const chosen = this.personalPoint?.x === target.x && this.personalPoint.z === target.z ? null : this.playerTarget(target, hit);
      this.waypoint = chosen;
      this.drawBig();
      return;
    }
    // U skutečně zasažené památky nezaměnit její název za jinou v okolí.
    let index = hit && 'landmark' in hit ? LANDMARK_AT.findIndex(at => at === hit.landmark) : -1;
    if (index < 0) {
      let best = 60;
      for (let i = 0; i < LANDMARK_AT.length; i++) {
        const [lx, lz] = LANDMARK_AT[i], d = Math.hypot(lx - x, lz - z);
        if (d < best) { index = i; best = d; }
      }
    }
    const landmark = LANDMARKS[index];
    // vlastní cíl: popisek přes getter, aby se přeložil i po přepnutí jazyka
    const wp: Waypoint = landmark
      ? { x, z, origin: 'player', pick: { kind: 'landmark', id: landmark.id }, get label() { return landmark.name; } }
      : { x, z, origin: 'player', pick: { kind: 'custom' }, get label() { return t('map.customTarget'); } };
    this.waypoint = this.personalPoint && Math.hypot(this.personalPoint.x - x, this.personalPoint.z - z) < 30 ? null : wp;
    this.drawBig();
  }

  /** Cíl z mapy si nese původ a identifikátor, aby se po načtení složil popisek znovu. */
  private playerTarget(target: Waypoint, hit: MapHit | undefined): Waypoint {
    const service = this.services.idOf(target);
    const station = hit && 'stop' in hit ? hit.stop.id : undefined;
    const pick = service ? { kind: 'service' as const, id: service }
      : station ? { kind: 'station' as const, id: station }
      : target.pick?.kind === 'entrance' ? target.pick
      : { kind: 'named' as const };
    return {
      x: target.x, z: target.z, origin: 'player', pick,
      ...(target.walk ? { walk: true as const } : {}),
      ...(target.keep ? { keep: true } : {}),
      ...(target.near ? { near: target.near } : {}),
      get label() { return target.label; },
      get mapLabel() { return target.mapLabel; },
      get arrival() { return target.arrival; },
    };
  }
}
