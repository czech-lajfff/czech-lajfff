import { lightMaterial } from './regionMaterials';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { AirportData } from '../data/regionTypes';
import type { BuildingInfo } from '../world/Buildings';
import type { BuildingRec } from '../data/types';
import type { VehicleManager } from '../vehicles/Vehicles';
import { Vehicle } from '../vehicles/Vehicles';
import { toLocal } from '../geo/proj';
import { formatKc, mulberry32 } from '../core/util';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pavementMesh, runwayMesh, buildingsMesh, towerCab, lightPoints, airlinerGeometry, planeHeight, type HeightFn, type AirportParts } from './airportGeometry';
import { zonesFromAirport, onPavement, pickApproach, ilsReading, type LandingZones, type IlsReading, type Strip } from './landing';
import { AIRPORT_ARRIVAL, CITY_STOPS, travelPrice, type TravelMode } from './travel';
import { terminalDoor, runwayStrips, inStrip, pushOutOfStrip, nearestStand, type Door, type RunwayStrip } from './ground';
import { RunwayTraffic } from './traffic';
import { terminalInterior, TERMINAL_INTERIOR } from './terminalInterior';
import type { Interiors } from '../interiors/Interiors';
import type { Waypoint } from '../activities/Activities';
import { t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';

/** odbavovací plocha mezi prsty Terminálu 1/2: dveře na letištní straně jsou na obrysu terminálu nejblíž tomuto bodu */
const AIRSIDE_REF = { lat: 50.109257, lon: 14.266756 };
/** Letenská pláň: travnatý pruh vyhlídkového letadla (z Vehicles.spawnFixed, 900 m k jihu) */
function letnaStrip(): Strip {
  const [x, z] = toLocal(50.09928, 14.4185);
  return { ax: x, az: z - 30, bx: x, bz: z + 900, w: 120 };
}

/**
 * Letiště Václava Havla: geometrie z OSM (dráhy 06/24 a 12/30, pojezdové dráhy, plochy, terminály, věž),
 * noční osvětlení, stojící letadla, kolize budov, vodítko ILS, pronájem letadla a cesty z/do města.
 */
export class Airport {
  readonly group = new THREE.Group();
  readonly zones: LandingZones;
  readonly height: HeightFn;
  readonly arrival: { x: number; z: number };
  private lights: THREE.ShaderMaterial;
  private bmat: THREE.MeshStandardMaterial;
  private cab: THREE.Group | null;
  rental: Vehicle | null = null;
  /** poslední odečet ILS (pro HUD) */
  ils: IlsReading | null = null;

  /** dveře terminálu: k zastávce MHD (landside) a na odbavovací plochu (airside) */
  readonly doors: { city: Door | null; apron: Door | null };
  readonly strips: RunwayStrip[];
  readonly traffic: RunwayTraffic | null;
  private trafficMesh: THREE.Mesh | null = null;
  private enterSide: 'city' | 'apron' = 'city';
  private warnAt = 0;
  private warnKind = '';
  /** letadlo hráče: bylo ve vzduchu (po dosednutí na letišti navigace k terminálu) */
  private wasAirborne = false;
  private guided = false;

  /**
   * `parts` = předem postavená geometrie (AirportSystem ji staví po krocích přes více snímků), `lights` = materiál
   * světel předkompilovaný při načítání hry (core/shaderWarmup).
   */
  constructor(private ctx: GameCtx, readonly data: AirportData, private vehicles: VehicleManager, private travel: (mode: TravelMode, dir: 'airport' | 'city') => Promise<void>, private interiors: Interiors, private setWaypoint: (w: Waypoint | null) => void, parts: AirportParts = {}, lights: THREE.ShaderMaterial = lightMaterial()) {
    this.group.name = 'airport';
    this.height = planeHeight(data);
    this.zones = zonesFromAirport(data, [letnaStrip()]);
    const [ax, az] = toLocal(AIRPORT_ARRIVAL.lat, AIRPORT_ARRIVAL.lon);
    this.arrival = { x: ax, z: az };
    const h = this.height;
    this.group.add(parts.pavement ?? pavementMesh(data, h), parts.runway ?? runwayMesh(data, h));
    const b = parts.buildings ?? buildingsMesh(data, h);
    this.bmat = b.material;
    this.group.add(b.mesh);
    this.cab = parts.cab !== undefined ? parts.cab : towerCab(data, h);
    if (this.cab) this.group.add(this.cab);
    const ls = parts.lights ?? lightPoints(data, h);
    this.lights = lights;
    const pts = new THREE.Points(ls.geometry, this.lights);
    pts.frustumCulled = false;
    pts.name = 'airport:lights';
    this.group.add(pts);
    const airliner = parts.airliner ?? airlinerGeometry();
    this.planes = this.parkedPlanes(airliner);
    this.group.add(this.planes);
    // pěší cesta: dveře terminálu, zastávka, pásy drah, provoz na dráze 06/24
    const [rx, rz] = toLocal(AIRSIDE_REF.lat, AIRSIDE_REF.lon);
    this.doors = { city: terminalDoor(data.buildings, ax, az), apron: terminalDoor(data.buildings, rx, rz) };
    this.strips = runwayStrips(data.runways);
    this.group.add(this.groundMarkers());
    const rw = data.runways.find((r) => r.ref === '06/24');
    this.traffic = rw ? new RunwayTraffic(rw, h) : null;
    if (this.traffic) {
      const m = new THREE.Mesh(airliner, this.planes.material as THREE.Material);
      m.name = 'airport:traffic';
      m.castShadow = true;
      m.visible = false;
      this.trafficMesh = m;
      this.group.add(m);
    }
    vehicles.onExit.push((v) => this.onPlaneExit(v));
    interiors.custom.set(TERMINAL_INTERIOR, terminalInterior({
      desk: () => this.desk(),
      exitCity: () => void this.leaveTerminal('city'),
      exitApron: () => void this.leaveTerminal('apron'),
      side: () => this.enterSide,
    }));
    ctx.scene.add(this.group);
    this.addCollision();
    this.spawnRental();
  }

  /** svítící dveře terminálu a označník zastávky (1 mesh) */
  private groundMarkers(): THREE.Mesh {
    const parts: THREE.BufferGeometry[] = [];
    const paint = (g: THREE.BufferGeometry, c: string) => {
      const col = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.toArray(a, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      g.deleteAttribute('uv');
      return g.index ? g.toNonIndexed() : g;
    };
    for (const [d, c] of [[this.doors.city, '#f0c419'], [this.doors.apron, '#3fa9f5']] as const) {
      if (!d) continue;
      const g = new THREE.BoxGeometry(4, 3.2, 0.4);
      g.rotateY(Math.atan2(d.nx, d.nz));
      g.translate(d.x + d.nx * 0.25, this.height(d.x, d.z) + 1.6, d.z + d.nz * 0.25);
      parts.push(paint(g, c));
    }
    // označník zastávky: sloup a cedule
    const { x, z } = this.arrival, y = this.height(x, z);
    const pole = new THREE.CylinderGeometry(0.06, 0.06, 2.8, 6); pole.translate(x, y + 1.4, z); parts.push(paint(pole, '#555'));
    const sign = new THREE.BoxGeometry(0.7, 0.5, 0.06); sign.translate(x, y + 2.6, z); parts.push(paint(sign, '#e8c400'));
    const shelter = new THREE.BoxGeometry(5, 0.12, 1.6); shelter.translate(x + 2.5, y + 2.5, z); parts.push(paint(shelter, '#6d7a84'));
    const merged = mergeGeometries(parts.map((p) => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'color'].includes(k)) p.deleteAttribute(k); return p; }))!;
    const m = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.12 }));
    m.name = 'airport:markers';
    return m;
  }

  /** vstup do haly terminálu */
  enterTerminal(side: 'city' | 'apron'): void {
    const d = this.doors[side];
    if (!d) return;
    this.enterSide = side;
    this.interiors.enter(TERMINAL_INTERIOR, t('air.term.name'), d.sx, d.sz, 0);
  }

  /** odchod z haly: k zastávce MHD, nebo na odbavovací plochu */
  leaveTerminal(side: 'city' | 'apron'): Promise<void> {
    const d = this.doors[side];
    if (!d) return this.interiors.exit();
    return this.interiors.exit({ x: d.sx + d.nx, z: d.sz + d.nz, heading: Math.atan2(d.nx, d.nz) });
  }

  /** stojící letadla na stáních u terminálů (instancovaná, rozestup ≥ 48 m) */
  private parkedPlanes(geo: THREE.BufferGeometry): THREE.InstancedMesh {
    const rnd = mulberry32(2026);
    const chosen: { x: number; z: number; h: number }[] = [];
    const [tx, tz] = toLocal(50.1065, 14.2665); // terminály 1 a 2
    const stands = [...this.data.stands].sort((p, q) => Math.hypot(p.x - tx, p.z - tz) - Math.hypot(q.x - tx, q.z - tz));
    for (const s of stands) {
      if (chosen.length >= 18) break;
      if (rnd() < 0.3) continue;
      if (chosen.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < 48)) continue;
      chosen.push(s);
    }
    this.parked = chosen;
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }), Math.max(1, chosen.length));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
    chosen.forEach((s, i) => {
      // nos u terminálu: letadlo míří proti směru „ven ze stání“
      const heading = s.h + Math.PI;
      const cx = s.x + Math.sin(s.h) * 19, cz = s.z + Math.cos(s.h) * 19;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
      m.compose(new THREE.Vector3(cx, this.height(cx, cz), cz), q, sc);
      mesh.setMatrixAt(i, m);
    });
    mesh.count = chosen.length;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    mesh.name = 'airport:planes';
    return mesh;
  }
  private parked: { x: number; z: number; h: number }[] = [];
  private planes: THREE.InstancedMesh;

  /** stěny budov a trupy stojících letadel do kolizní mřížky (jako jedna „dlaždice“) */
  private addCollision(): void {
    const infos: BuildingInfo[] = [];
    let id = -1;
    const add = (p: number[], hgt: number) => {
      const base = this.height(p[0], p[1]);
      const rec: BuildingRec = { id: id--, p: new Float32Array(p), h: hgt };
      infos.push({ rec, base, top: base + hgt });
    };
    for (const b of this.data.buildings) add(b.p, b.h);
    for (const s of this.parked) {
      const fx = Math.sin(s.h), fz = Math.cos(s.h), rx = fz, rz = -fx;
      const c = [s.x + fx * 19, s.z + fz * 19];
      const pts: number[] = [];
      for (const [a, w] of [[-18, -2.2], [18, -2.2], [18, 2.2], [-18, 2.2]]) pts.push(c[0] + fx * a + rx * w, c[1] + fz * a + rz * w);
      add(pts, 6);
    }
    this.ctx.collision.addTile('airport', infos);
  }

  /** pronajímatelné letadlo u prahu dráhy 24 (vzlet na západ) */
  private spawnRental(): void {
    const rw = this.data.runways.find((r) => r.ref === '06/24') ?? this.data.runways[0];
    if (!rw) return;
    const end = rw.ends[1]; // práh 24
    const hx = Math.sin(end.course), hz = -Math.cos(end.course);
    const x = end.x + hx * 40, z = end.z + hz * 40;
    // Vehicle.heading: 0 = +z; kurz přistání 24 → směr pohybu (sin c, −cos c)
    const heading = Math.atan2(hx, hz);
    const v = new Vehicle('plane', x, z, heading, '#fff', true);
    this.vehicles.addVehicle(v);
    this.rental = v;
  }

  /** vrátí pronajaté letadlo na práh (po havárii se letadlo vrací domů samo) */
  resetRental(): void {
    const v = this.rental;
    if (!v || v.occupied) return;
    v.pos.set(v.home.x, this.height(v.home.x, v.home.z), v.home.z);
    v.heading = v.home.h;
    v.vel.set(0, 0, 0);
    v.paid = false;
  }

  /** zpevněná plocha (pro letový model) */
  paved(x: number, z: number): boolean { return onPavement(this.zones, x, z); }

  /** true, když je bod v areálu letiště */
  near(x: number, z: number, r = 2500): boolean {
    return Math.hypot(x - this.arrival.x, z - this.arrival.z) < r;
  }

  update(dt: number, night: number, camera: THREE.PerspectiveCamera, viewportH: number): void {
    const cam = camera.position;
    const d = Math.hypot(cam.x - this.arrival.x, cam.z - this.arrival.z);
    // z dálky stačí dráhy a budovy, stojící letadla jen do 6 km
    this.group.visible = d < 20000;
    this.planes.visible = d < 6000;
    this.lights.uniforms.uNight.value = night;
    this.lights.uniforms.uScale.value = viewportH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    this.bmat.emissiveIntensity = night * 0.9;
    if (this.cab) ((this.cab.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity = night * 1.2;
    // ILS pro letadlo ve vzduchu
    const v = this.vehicles.current;
    this.ils = null;
    if (v && v.kind === 'plane') {
      const heading = Math.atan2(v.vel.x, -v.vel.z) || 0;
      const course = heading < 0 ? heading + Math.PI * 2 : heading;
      const pick = pickApproach(this.data.runways, v.pos.x, v.pos.z, v.vel.lengthSq() > 4 ? course : Math.atan2(Math.sin(v.heading), -Math.cos(v.heading)));
      if (pick) this.ils = ilsReading(pick.runway, pick.end, this.height(pick.end.x, pick.end.z), v.pos.x, v.pos.y, v.pos.z);
    }
    this.updateTraffic(dt, cam);
    this.updateGround(v);
  }

  /** provoz na dráze 06/24; čeká, když je hráč v pásu dráhy nebo jeho letadlo na dráze či na přiblížení */
  private updateTraffic(dt: number, cam: THREE.Vector3): void {
    const tr = this.traffic, m = this.trafficMesh;
    if (!tr || !m) return;
    const p = this.ctx.player.pos, v = this.vehicles.current;
    const strip = this.strips.find((s) => s.ref === tr.runway.ref);
    const px = v ? v.pos.x : p.x, pz = v ? v.pos.z : p.z;
    let hold = !!strip && inStrip(strip, px, pz);
    if (v && v.kind === 'plane' && v.airborne && this.ils && this.ils.dist < 9000) hold = true;
    tr.update(dt, hold);
    m.visible = tr.visible && Math.hypot(tr.x - cam.x, tr.z - cam.z) < 12000;
    if (m.visible) {
      m.position.set(tr.x, tr.y, tr.z);
      m.rotation.set(-tr.pitch, tr.heading, 0, 'YXZ');
    }
  }

  /** pěší pohyb po letišti: hlídání drah, dveře terminálu, zastávka, navigace po přistání, parkování letadla */
  private updateGround(v: Vehicle | null): void {
    const { player, hud } = this.ctx;
    const p = player.pos;
    const now = performance.now();
    // po dosednutí letadla na letišti: navigace k terminálu
    if (v && v.kind === 'plane') {
      if (v.airborne) { this.wasAirborne = true; this.guided = false; }
      else if (this.wasAirborne && !this.guided && this.near(v.pos.x, v.pos.z, 5000) && v.vel.length() < 30) {
        this.guided = true;
        this.wasAirborne = false;
        this.guideToTerminal();
        hud.notify(t('air.landedHint', helpKeys(this.ctx.input.bindings)), 'info', 9000);
      }
      return;
    }
    if (v || player.mode !== 'foot') return;
    // pás dráhy: varování, při provozu na dráze nepustit dál
    for (const s of this.strips) {
      if (!inStrip(s, p.x, p.z)) continue;
      const busy = this.traffic?.active && s.ref === this.traffic.runway.ref;
      if (busy) {
        const q = pushOutOfStrip(s, p.x, p.z);
        p.x = q.x; p.z = q.z;
        player.sync();
      }
      // stejné hlášení nejvýš jednou za 6 s, změna (provoz začal) hned
      const kind = busy ? 'air.rwyBlocked' : 'air.rwyWarn';
      if (now > this.warnAt || kind !== this.warnKind) {
        this.warnAt = now + 6000;
        this.warnKind = kind;
        hud.notify(t(kind, { ref: s.ref }), 'bad', 4000);
      }
    }
    // dveře terminálu
    for (const side of ['city', 'apron'] as const) {
      const d = this.doors[side];
      if (!d) continue;
      const dist = Math.hypot(p.x - d.sx, p.z - d.sz);
      if (dist < 3.5) this.ctx.offerInteraction({ key: 'KeyE', label: t('air.enterTerminal'), dist, action: () => this.enterTerminal(side) });
    }
    // zastávka Letiště před terminálem
    const ds = Math.hypot(p.x - this.arrival.x, p.z - this.arrival.z);
    if (ds < 8) this.ctx.offerInteraction({ key: 'KeyE', label: t('air.stopLabel'), dist: ds, action: () => this.stop() });
  }

  /** navigace (šipka na mapě) k dveřím terminálu na letištní straně */
  guideToTerminal(): void {
    const d = this.doors.apron;
    if (!d) return;
    this.setWaypoint({ x: d.sx, z: d.sz, get label() { return t('air.wpTerminal'); } });
  }

  /**
   * Výstup z letadla na odbavovací ploše: zastavené letadlo do 90 m od volného stání se na něj zaparkuje
   * (nosem k terminálu), hráč vystoupí vedle něj a navigace ukáže dveře terminálu.
   */
  private onPlaneExit(v: Vehicle): void {
    if (v.kind !== 'plane' || v.airborne || v.vel.length() > 3 || !this.near(v.pos.x, v.pos.z, 3000)) return;
    const st = nearestStand(this.data.stands, v.pos.x, v.pos.z, 90, this.parked);
    if (!st) return;
    const heading = st.h + Math.PI;
    const cx = st.x + Math.sin(st.h) * 19, cz = st.z + Math.cos(st.h) * 19;
    v.pos.set(cx, this.height(cx, cz), cz);
    v.heading = heading;
    v.vel.set(0, 0, 0);
    v.quat.setFromEuler(new THREE.Euler(0, heading, 0, 'YXZ'));
    v.throttle = 0;
    // hráč vystoupí u nosu, na straně terminálu (u stání)
    this.ctx.player.spawn(st.x + Math.cos(st.h) * 4, st.z - Math.sin(st.h) * 4, st.h);
    this.parked.push({ x: st.x, z: st.z, h: st.h });
    this.guideToTerminal();
    this.ctx.hud.notify(t('air.parked'), 'good', 6000);
  }

  /** zastávka MHD před terminálem: trolejbus 59, Airport Express, taxi */
  stop(): void {
    const { hud, economy } = this.ctx;
    const opts = (['bus', 'ae', 'taxi'] as TravelMode[]).map((m) => ({
      label: t('air.option', { label: t('air.toCity', { stop: CITY_STOPS[m].label }), price: formatKc(travelPrice(m, this.ctx.player.pos, 'city', economy.hasValidTicket())) }),
      action: () => { void this.travel(m, 'city'); },
    }));
    opts.push({ label: t('air.enterTerminal'), action: () => this.enterTerminal('city') });
    hud.dialog(t('air.stopTitle'), t('air.stop'), opts);
  }

  /** informační přepážka v hale: cesta do města (výstup k zastávce), pronájem letadla (výstup na plochu) */
  desk(): void {
    const { hud, economy } = this.ctx;
    const opts = (['bus', 'ae', 'taxi'] as TravelMode[]).map((m) => ({
      label: t('air.option', { label: t('air.toCity', { stop: CITY_STOPS[m].label }), price: formatKc(travelPrice(m, this.ctx.player.pos, 'city', economy.hasValidTicket())) }),
      action: () => { void this.leaveTerminal('city').then(() => this.travel(m, 'city')); },
    }));
    opts.unshift({ label: t('air.rent24', { price: formatKc(1500) }), action: () => { void this.leaveTerminal('apron').then(() => this.rentPlane()); } });
    hud.dialog(t('air.title'), t('air.desk'), opts);
  }

  rentPlane(): void {
    const v = this.rental;
    if (!v || !this.ctx.outdoors || this.ctx.player.mode !== 'foot') return;
    const { player, hud } = this.ctx;
    void this.ctx.fade(() => {
      // Během zatmívání mohl hráč nastoupit jinam, vstoupit do interiéru nebo být zadržen.
      if (!this.ctx.outdoors || player.mode !== 'foot' || v.occupied) return;
      this.resetRental();
      player.spawn(v.pos.x + 4, v.pos.z);
      this.vehicles.enter(v);
      if (this.vehicles.current === v) hud.notify(t('air.runwayClear', helpKeys(this.ctx.input.bindings)), 'info', 9000, 'vehicle-hint');
    });
  }
}
