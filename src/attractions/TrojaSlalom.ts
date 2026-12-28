import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { Polyline, clamp } from '../core/util';
import { disposeObject } from './common';
import { t, fmtNum } from '../i18n';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import {
  TROJA_CHANNEL_AXIS, TROJA_CHANNEL_DROP_M, TROJA_CHANNEL_LENGTH_M, TROJA_CHANNEL_WIDTH_M,
  TROJA_COMPETITION_LENGTH_M, trojaCurrentSpeed, trojaWaveHeight,
} from '../world/river';
import { RAPID_GLSL, rapidsMaterial, ultraFoam } from '../world/ultra/water/rapids';
import { gateCrossing, gateMissPenalty, gateTouchPenalty, isTrojaSlalomSeason, slalomResult, type SlalomGate, type SlalomPoint } from './slalomLogic';

const DOCK = { x: 80.8, z: -2904.2 }; // OSM: bod Loděnice UK / USK Praha – vodní slalom
const START_S = 24;
const GATE_COUNT = 18;
const POLE_RADIUS = 0.75;
const KAYAK_GATE_SPAN = 1.35;
const RAFT_GATE_SPAN = 2.5;
const GATE_POLE_LENGTH = 2.7;
const GATE_HANG_HEIGHT = 2.95;
const CABLE_SPAN = TROJA_CHANNEL_WIDTH_M + 3.2;
const FRAME_STEP_LIMIT = 9;

/** vlna v peřejích, stejná jako trojaWaveHeight v river.ts */
const WAVE_GLSL = `uniform float uTime;
float waveHeightAt(float distance, float time) {
  float crest = 0.0;
  float d0 = (distance - 48.0 - time * 0.55) / 5.2;
  float d1 = (distance - 101.0 - time * 0.575) / 5.2;
  float d2 = (distance - 166.0 - time * 0.6) / 5.2;
  float d3 = (distance - 229.0 - time * 0.625) / 5.2;
  float d4 = (distance - 286.0 - time * 0.65) / 5.2;
  float d5 = (distance - 352.0 - time * 0.675) / 5.2;
  crest = max(crest, exp(-d0*d0) * 0.14);
  crest = max(crest, exp(-d1*d1) * 0.18);
  crest = max(crest, exp(-d2*d2) * 0.14);
  crest = max(crest, exp(-d3*d3) * 0.18);
  crest = max(crest, exp(-d4*d4) * 0.14);
  crest = max(crest, exp(-d5*d5) * 0.18);
  return crest + sin(distance * 1.8 - time * 3.2) * 0.025;
}`;

export type SlalomState = 'idle' | 'countdown' | 'racing' | 'finished';

/** Půjčený kajak na trojském kanálu; sezóna, branky a výsledek jsou součástí herního průběhu. */
export class TrojaSlalom {
  state: SlalomState = 'idle';
  best: number | null = null;
  private raftBest: number | null = null;
  private gateSpan = KAYAK_GATE_SPAN;
  private readonly line = new Polyline(TROJA_CHANNEL_AXIS.flatMap(([x, z]) => [x, z]));
  private gates: SlalomGate[] = [];
  private polePairs: { a: SlalomPoint; b: SlalomPoint }[] = [];
  private sceneGroup: THREE.Group | null = null;
  private foamMaterial: THREE.ShaderMaterial | null = null;
  private foamMesh: THREE.Mesh | null = null;
  /** peřeje pro Ultra; vzniknou, až když řeku kreslí Ultra */
  private rapids: THREE.ShaderMaterial | null = null;
  private river: THREE.Object3D | undefined;
  private boat: Vehicle | null = null;
  private last: SlalomPoint | null = null;
  private touched = new Set<number>();
  private gateIndex = 0;
  private countdown = 0;
  private elapsed = 0;
  private penalty = 0;

  constructor(private readonly ctx: GameCtx, private readonly vehicles: VehicleManager) {}

  get nextGate(): number { return this.gateIndex; }
  get gateCount(): number { return this.gates.length; }
  get time(): number { return this.elapsed; }
  get penaltySeconds(): number { return this.penalty; }
  get currentBoat(): Vehicle | null { return this.boat; }

  private get inSeason(): boolean { return isTrojaSlalomSeason(this.ctx.time.date.getMonth() + 1); }

  private offer(): void {
    if (!this.ctx.outdoors || this.ctx.player.mode !== 'foot' || this.state !== 'idle') return;
    const d = Math.hypot(this.ctx.player.pos.x - DOCK.x, this.ctx.player.pos.z - DOCK.z);
    if (d < 8) this.ctx.offerInteraction({
      key: 'KeyE', dist: d,
      label: t(this.inSeason ? 'troja.slalom.offerChoice' : 'troja.slalom.closedOffer'),
      action: () => this.dialog(),
    });
  }

  private dialog(): void {
    const record = this.best === null ? '' : t('troja.slalom.record', { result: fmtNum(this.best, 1, 1) });
    this.ctx.hud.dialog(t('troja.slalom.title'), this.inSeason
      ? t('troja.slalom.info', {
        length: fmtNum(TROJA_COMPETITION_LENGTH_M), total: fmtNum(TROJA_CHANNEL_LENGTH_M),
        width: fmtNum(TROJA_CHANNEL_WIDTH_M), drop: fmtNum(TROJA_CHANNEL_DROP_M, 1, 1), record,
      })
      : t('troja.slalom.closed', { record }), this.inSeason
        ? [{ label: t('troja.slalom.rent'), action: () => this.start() },
          { label: t('troja.slalom.rentRaft'), action: () => this.start('raft') }]
        : []);
  }

  /** Spustí jízdu jen v doložené sezoně a z pěšího stavu u loděnice. */
  start(craft: 'kayak' | 'raft' = 'kayak'): boolean {
    if (!this.ctx.canTravel || this.state !== 'idle') return false;
    if (!this.inSeason) { this.ctx.hud.notify(t('troja.slalom.closedShort'), 'bad'); return false; }
    const [cx, cz] = this.line.sample(START_S + TROJA_COMPETITION_LENGTH_M / 2);
    if (!this.ctx.world.isAreaLoaded(DOCK.x, DOCK.z, 450) || !this.ctx.world.isAreaLoaded(cx, cz, 220)) {
      this.ctx.hud.notify(t('troja.slalom.loading'), 'info');
      return false;
    }
    if (this.vehicles.tooDrunk()) { this.ctx.hud.notify(t('veh.drunk'), 'bad'); return false; }
    void this.ctx.fade(() => {
      if (!this.ctx.outdoors || this.ctx.player.mode !== 'foot' || this.state !== 'idle' || !this.inSeason) return;
      const span = craft === 'raft' ? RAFT_GATE_SPAN : KAYAK_GATE_SPAN;
      if (span !== this.gateSpan) { this.disposeVisuals(); this.gateSpan = span; }
      this.ensureVisuals();
      const [x, z, heading] = this.line.sample(START_S);
      const v = new Vehicle('kayak', x, z, heading, craft === 'raft' ? '#e3b63e' : '#df573b', true, undefined, undefined, craft === 'raft');
      // Kajak vzniká pouze pro tento pokus a do save se neukládá jako běžně půjčené vozidlo.
      v.paid = true;
      v.currentAt = (px, pz, now) => {
        const along = this.line.project(px, pz).s;
        const [, , h] = this.line.sample(along);
        const progress = clamp((along - START_S) / TROJA_COMPETITION_LENGTH_M, 0, 1);
        return {
          x: Math.sin(h) * trojaCurrentSpeed(progress),
          z: Math.cos(h) * trojaCurrentSpeed(progress),
          y: this.ctx.terrain.waterLevelAt(px, pz) + 0.04 + trojaWaveHeight(along, now),
        };
      };
      this.vehicles.addVehicle(v);
      this.boat = v;
      this.vehicles.enter(v);
      if (this.vehicles.current !== v) { this.vehicles.removeVehicle(v); this.boat = null; return; }
      this.state = 'countdown';
      this.countdown = 3;
      this.elapsed = 0;
      this.penalty = 0;
      this.gateIndex = 0;
      this.touched.clear();
      this.last = { x, z };
      this.ctx.hud.notify(t('troja.slalom.controls'), 'info', 9000);
    });
    return true;
  }

  private buildGates(): void {
    const gates: SlalomGate[] = [], poles: { a: SlalomPoint; b: SlalomPoint }[] = [];
    const upstream = new Set([4, 10, 15]);
    for (let i = 0; i < GATE_COUNT; i++) {
      const station = START_S + 12 + (TROJA_COMPETITION_LENGTH_M - 24) * (i / (GATE_COUNT - 1));
      const [cx, cz, heading] = this.line.sample(station);
      const tx = Math.sin(heading), tz = Math.cos(heading), nx = -tz, nz = tx;
      const lane = (i % 4 === 1 ? 2.8 : i % 4 === 3 ? -2.8 : (i % 2 ? 1 : -1) * 1.4);
      const x = cx + nx * lane, z = cz + nz * lane;
      const gate: SlalomGate = { x, z, tx, tz, nx, nz, direction: upstream.has(i) ? -1 : 1, halfWidth: this.gateSpan / 2 };
      gates.push(gate);
      poles.push({ a: { x: x - nx * this.gateSpan / 2, z: z - nz * this.gateSpan / 2 }, b: { x: x + nx * this.gateSpan / 2, z: z + nz * this.gateSpan / 2 } });
    }
    this.gates = gates;
    this.polePairs = poles;
  }

  private buildVisuals(): THREE.Group {
    this.buildGates();
    const root = new THREE.Group();
    root.name = 'troja-slalom-course';

    // Pěna pokrývá skutečný profil kanálu. Vlnová výška je stejná funkce jako pod lodí.
    const visualLength = TROJA_CHANNEL_LENGTH_M - START_S;
    const rows = 192, sides = 12, positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let row = 0; row <= rows; row++) {
      const station = START_S + visualLength * (row / rows);
      const [cx, cz, heading] = this.line.sample(station);
      const nx = -Math.cos(heading), nz = Math.sin(heading);
      let level = this.ctx.terrain.waterLevelAt(cx, cz);
      if (!Number.isFinite(level) || !this.ctx.terrain.water.isWater(cx, cz)) {
        const [px, pz] = this.line.sample(Math.max(START_S, station - 4));
        level = this.ctx.terrain.waterLevelAt(px, pz);
      }
      for (let side = 0; side <= sides; side++) {
        const across = (side / sides - 0.5) * TROJA_CHANNEL_WIDTH_M * 0.98;
        positions.push(cx + nx * across, level + 0.04, cz + nz * across);
        uvs.push(side / sides, station);
      }
    }
    for (let row = 0; row < rows; row++) for (let side = 0; side < sides; side++) {
      const a = row * (sides + 1) + side, b = a + sides + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const waterGeo = new THREE.BufferGeometry();
    waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    waterGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    waterGeo.setIndex(indices);
    waterGeo.computeVertexNormals();
    this.foamMaterial = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), uTime: { value: this.ctx.simTime } }, lights: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        ${WAVE_GLSL}
        void main() {
          vUv = uv;
          vec3 p = position;
          p.y += waveHeightAt(uv.y, uTime);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        #include <common>
        #include <lights_pars_begin>
        uniform float uTime;
        varying vec2 vUv;
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float noise2(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        ${RAPID_GLSL}
        float vein(vec2 p) { return 1.0 - abs(2.0 * noise2(p) - 1.0); }
        void main() {
          // Barvu vody kreslí řeka pod pěnou, vlastní nádech by v kanálu svítil jako skvrna. Místa peřejí jsou stejná jako v Ultra.
          float along = vUv.y, lateral = abs(vUv.x - 0.5) * 2.0;
          vec2 q = vec2((vUv.x - 0.5) * ${(TROJA_CHANNEL_WIDTH_M * 0.98).toFixed(2)}, along - uTime * 1.7);
          float tongues = noise2(q * vec2(0.55, 0.14) + 9.0);
          float cover = min(0.8, rapidAt(along, lateral) * (0.3 + 0.6 * tongues) + 0.12 * smoothstep(0.55, 0.95, tongues) + 0.16 * smoothstep(0.72, 0.95, lateral) * tongues) * (1.0 - smoothstep(0.95, 1.0, lateral))
            * smoothstep(${START_S.toFixed(1)}, ${(START_S + 6).toFixed(1)}, along) * (1.0 - smoothstep(${(TROJA_CHANNEL_LENGTH_M - 8).toFixed(1)}, ${TROJA_CHANNEL_LENGTH_M.toFixed(1)}, along));
          // žilky dvou velikostí se skládají v krajku; čím hustší pěna, tím menší oka
          vec2 bent = q + 0.45 * sin(q.yx * vec2(1.3, 1.7) + 2.0);
          float veins = vein(mat2(0.8, -0.6, 0.6, 0.8) * bent * 1.25) * 0.55 + vein(mat2(0.45, 0.89, -0.89, 0.45) * bent * 2.9 + 4.0) * 0.45, need = 1.02 - 0.62 * cover;
          float film = smoothstep(need - 0.12, need + 0.08, veins) * smoothstep(0.0, 0.3, cover) * 0.9;
          // žilky menší než bod obrazu by se při proudění třpytily: z dálky z nich zbude průměr
          float blur = max(fwidth(bent.x), fwidth(bent.y));
          film = mix(film, pow(max(cover, 0.0), 1.25) * 0.85, smoothstep(0.25, 0.9, blur));
          if (film < 0.004) discard;
          vec3 sun = vec3(0.0), sky = ambientLightColor;
          #if NUM_DIR_LIGHTS > 0
            vec3 L = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
            sun = directionalLights[0].color * step(0.0, L.y) * (0.35 + 0.65 * max(L.y, 0.0));
          #endif
          #if NUM_HEMI_LIGHTS > 0
            sky += hemisphereLights[0].skyColor;
          #endif
          gl_FragColor = vec4(vec3(0.70, 0.71, 0.69) * RECIPROCAL_PI * (sky + sun), film);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.foamMaterial.userData.shared = false;
    const foam = new THREE.Mesh(waterGeo, this.foamMaterial);
    foam.name = 'troja-slalom-whitewater';
    foam.frustumCulled = true;
    foam.castShadow = false;
    foam.receiveShadow = false;
    root.add(foam);
    this.foamMesh = foam;

    const down = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.042, 0.042, GATE_POLE_LENGTH, 6),
      new THREE.MeshStandardMaterial({ color: '#16b76d', roughness: 0.55, emissive: '#06381f', emissiveIntensity: 0.18 }),
      GATE_COUNT * 2,
    );
    const up = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.042, 0.042, GATE_POLE_LENGTH, 6),
      new THREE.MeshStandardMaterial({ color: '#e24636', roughness: 0.55, emissive: '#45140e', emissiveIntensity: 0.18 }),
      GATE_COUNT * 2,
    );
    const stripe = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.047, 0.047, 0.28, 6),
      new THREE.MeshStandardMaterial({ color: '#f5f2e9', roughness: 0.65 }),
      GATE_COUNT * 2,
    );
    down.frustumCulled = up.frustumCulled = stripe.frustumCulled = false;
    const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3(1, 1, 1);
    let ni = 0, ui = 0, si = 0;
    for (let i = 0; i < this.gates.length; i++) {
      const gate = this.gates[i], pair = this.polePairs[i];
      const y = this.ctx.terrain.waterLevelAt(gate.x, gate.z);
      for (const p of [pair.a, pair.b]) {
        position.set(p.x, y + GATE_HANG_HEIGHT - GATE_POLE_LENGTH / 2, p.z);
        matrix.compose(position, quaternion, scale);
        (gate.direction > 0 ? down : up).setMatrixAt(gate.direction > 0 ? ni++ : ui++, matrix);
        position.y = y + 0.54;
        matrix.compose(position, quaternion, scale);
        stripe.setMatrixAt(si++, matrix);
      }
    }
    down.count = ni; up.count = ui; stripe.count = si;
    down.instanceMatrix.needsUpdate = up.instanceMatrix.needsUpdate = stripe.instanceMatrix.needsUpdate = true;
    root.add(down, up, stripe);

    // Tenké závěsné dráty napříč celým korytem; tyče visí z lana a končí nad hladinou.
    const cablePositions: number[] = [];
    for (const gate of this.gates) {
      const y = this.ctx.terrain.waterLevelAt(gate.x, gate.z);
      let prev: THREE.Vector3 | null = null;
      for (let i = 0; i <= 20; i++) {
        const u = i / 20;
        const across = (u - 0.5) * CABLE_SPAN;
        const sag = 0.12 * (1 - (u * 2 - 1) ** 2);
        const p = new THREE.Vector3(gate.x + gate.nx * across, y + GATE_HANG_HEIGHT + 0.12 - sag, gate.z + gate.nz * across);
        if (prev) cablePositions.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
        prev = p;
      }
    }
    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cablePositions, 3));
    const cables = new THREE.LineSegments(cableGeo, new THREE.LineBasicMaterial({ color: '#43484a', transparent: true, opacity: 0.88 }));
    cables.name = 'troja-slalom-suspension-wires';
    cables.frustumCulled = false;
    root.add(cables);
    root.add(this.buildGateNumbers());
    return root;
  }

  private buildGateNumbers(): THREE.Mesh {
    const columns = 6, rows = 3, cell = 64;
    const canvas = document.createElement('canvas');
    canvas.width = columns * cell; canvas.height = rows * cell;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Nelze vytvořit atlas čísel slalomových branek.');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 43px sans-serif';
    for (let i = 0; i < GATE_COUNT; i++) {
      const x = (i % columns) * cell, y = Math.floor(i / columns) * cell;
      ctx.fillStyle = '#f2f0e5'; ctx.fillRect(x + 5, y + 6, cell - 10, cell - 12);
      ctx.strokeStyle = '#41494b'; ctx.lineWidth = 3; ctx.strokeRect(x + 6.5, y + 7.5, cell - 13, cell - 15);
      ctx.fillStyle = '#27383d'; ctx.fillText(String(i + 1), x + cell / 2, y + cell / 2 + 1);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    for (let i = 0; i < this.gates.length; i++) {
      const gate = this.gates[i], y = this.ctx.terrain.waterLevelAt(gate.x, gate.z) + GATE_HANG_HEIGHT + 0.08;
      const halfW = 0.17, halfH = 0.14, base = positions.length / 3;
      const col = i % columns, row = Math.floor(i / columns);
      const u0 = col / columns + 0.08 / columns, u1 = (col + 1) / columns - 0.08 / columns;
      const v0 = 1 - (row + 1) / rows + 0.08 / rows, v1 = 1 - row / rows - 0.08 / rows;
      // cedulka má dvě strany a každá vlastní, nezrcadlené číslo
      for (const [side, at] of [[1, 0], [-1, 4]]) {
        for (const [across, up] of [[-halfW, -halfH], [halfW, -halfH], [halfW, halfH], [-halfW, halfH]])
          positions.push(gate.x + gate.nx * across * side, y + up, gate.z + gate.nz * across * side);
        uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
        indices.push(base + at, base + at + 1, base + at + 2, base + at, base + at + 2, base + at + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'troja-slalom-gate-numbers';
    mesh.frustumCulled = false;
    return mesh;
  }

  private ensureVisuals(): void {
    if (this.state !== 'idle') {
      if (!this.sceneGroup && this.inSeason) {
        this.showVisuals();
      }
      return;
    }
    const [x, z] = this.line.sample(START_S + TROJA_COMPETITION_LENGTH_M * 0.5);
    const near = Math.hypot(this.ctx.player.pos.x - x, this.ctx.player.pos.z - z);
    if (this.inSeason && near < 600 && this.ctx.world.isAreaLoaded(x, z, 220)) {
      if (!this.sceneGroup) {
        this.showVisuals();
      }
    } else if (this.sceneGroup) this.disposeVisuals();
  }

  /** V Ultra mají peřeje pěnu a světlo řeky; běžný materiál má jednodušší pěnu bez textury. */
  private updateFoam(): void {
    if (!this.foamMaterial || !this.foamMesh) return;
    const time = this.foamMaterial.uniforms.uTime;
    time.value = this.ctx.simTime;
    const foam = ultraFoam(this.river ??= this.ctx.scene.getObjectByName('water'));
    if (foam) this.rapids ??= rapidsMaterial(foam, WAVE_GLSL, time, START_S, TROJA_CHANNEL_LENGTH_M, TROJA_CHANNEL_WIDTH_M * 0.98);
    this.foamMesh.material = (foam && this.rapids) || this.foamMaterial;
  }

  private showVisuals(): void {
    this.sceneGroup = this.buildVisuals();
    this.ctx.scene.add(this.sceneGroup);
    // kamera se nad peřejemi drží nad hřebeny, které se právě kreslí
    this.ctx.rig.waves = (x, z) => {
      const { s, d } = this.line.project(x, z);
      return d <= TROJA_CHANNEL_WIDTH_M / 2 ? 0.04 + trojaWaveHeight(s, this.ctx.simTime) : 0;
    };
  }

  private disposeVisuals(): void {
    if (!this.sceneGroup) return;
    this.ctx.rig.waves = undefined;
    this.ctx.scene.remove(this.sceneGroup);
    // Instancované meshe i jejich geometrie a materiály uvolní disposeObject právě jednou.
    disposeObject(this.sceneGroup);
    this.sceneGroup = null;
    // z dvojice materiálů měla síť jen jeden, druhý se uvolní tady
    for (const m of [this.foamMaterial, this.rapids]) if (m && m !== this.foamMesh?.material) m.dispose();
    this.foamMaterial = this.rapids = this.foamMesh = null;
    this.gates = [];
    this.polePairs = [];
  }

  private recordStep(previous: SlalomPoint, current: SlalomPoint): void {
    if (this.state !== 'racing' || Math.hypot(current.x - previous.x, current.z - previous.z) > FRAME_STEP_LIMIT) return;
    const gate = this.gates[this.gateIndex];
    if (!gate) return;
    const pair = this.polePairs[this.gateIndex];
    const touchRadius = this.boat?.raft ? 0.93 : POLE_RADIUS;
    const touched = [pair.a, pair.b].some(p => Math.hypot(current.x - p.x, current.z - p.z) < touchRadius);
    if (touched) this.touched.add(this.gateIndex);
    const result = gateCrossing(previous, current, gate);
    if (!result) return;
    this.penalty += result === 'clear' ? gateTouchPenalty(this.touched.has(this.gateIndex)) : gateMissPenalty();
    const passed = this.gateIndex + 1;
    if (result === 'clear') {
      this.ctx.audio.bell(0.06);
      this.ctx.hud.notify(t('troja.slalom.gateClear', { n: passed }), 'good', 900);
    } else this.ctx.hud.notify(t('troja.slalom.gatePenalty', { n: passed, seconds: gateMissPenalty() }), 'bad', 1400);
    this.gateIndex++;
    this.touched.delete(this.gateIndex - 1);
  }

  private finish(): void {
    while (this.gateIndex < this.gates.length) {
      this.penalty += gateMissPenalty();
      this.gateIndex++;
    }
    const result = slalomResult(this.elapsed, this.penalty);
    const previousBest = this.boat?.raft ? this.raftBest : this.best;
    const record = previousBest === null || result < previousBest;
    if (record) {
      if (this.boat?.raft) this.raftBest = result;
      else this.best = result;
    }
    this.state = 'finished';
    this.ctx.hud.setMission(t('troja.slalom.finishMission', {
      time: fmtNum(this.elapsed, 1, 1), penalty: fmtNum(this.penalty), result: fmtNum(result, 1, 1),
    }));
    this.ctx.hud.notify(t('troja.slalom.finish', {
      time: fmtNum(this.elapsed, 1, 1), penalty: fmtNum(this.penalty), result: fmtNum(result, 1, 1),
      record: record ? t('troja.slalom.newRecord') : '',
    }), 'good', 8000);
  }

  update(dt: number): void {
    this.offer();
    this.ensureVisuals();
    this.updateFoam();
    if (this.state === 'idle') return;
    const boat = this.boat;
    if (!boat || this.vehicles.current !== boat) {
      if (this.state !== 'finished') this.ctx.hud.notify(t('troja.slalom.abandoned'), 'bad', 3500);
      this.state = 'idle';
      this.ctx.hud.setMission('');
      if (boat && this.vehicles.current !== boat) this.vehicles.removeVehicle(boat);
      this.boat = null;
      this.last = null;
      if (this.gateSpan !== KAYAK_GATE_SPAN) { this.disposeVisuals(); this.gateSpan = KAYAK_GATE_SPAN; }
      return;
    }
    if (this.state === 'finished') return;
    if (this.state === 'countdown') {
      this.countdown -= dt;
      this.ctx.hud.setMission(t('troja.slalom.countdown', { seconds: Math.max(1, Math.ceil(this.countdown)) }));
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.elapsed = 0;
        this.ctx.audio.bell(0.15);
        this.ctx.hud.notify(t('troja.slalom.go'), 'good', 1800);
      }
      this.last = { x: boat.pos.x, z: boat.pos.z };
      return;
    }
    this.elapsed += dt;
    const current = { x: boat.pos.x, z: boat.pos.z };
    if (this.last) this.recordStep(this.last, current);
    const [fx, fz, finishHeading] = this.line.sample(START_S + TROJA_COMPETITION_LENGTH_M);
    const finishGate: SlalomGate = {
      x: fx, z: fz, tx: Math.sin(finishHeading), tz: Math.cos(finishHeading),
      nx: -Math.cos(finishHeading), nz: Math.sin(finishHeading), direction: 1, halfWidth: 6,
    };
    if (this.last && gateCrossing(this.last, current, finishGate) !== null) {
      const direction = (current.x - this.last.x) * finishGate.tx + (current.z - this.last.z) * finishGate.tz;
      if (direction > 0) this.finish();
    }
    if ((this.state as SlalomState) === 'finished') return;
    const status = t('troja.slalom.status', {
      time: fmtNum(this.elapsed, 1, 1), penalty: fmtNum(this.penalty), gate: Math.min(this.gateIndex + 1, this.gates.length),
      total: this.gates.length,
    });
    this.ctx.hud.setMission(status);
    this.last = current;
  }

  serialize(): number | null { return this.best; }
  serializeRaft(): number | null { return this.raftBest; }
  load(value: unknown, raft?: unknown): void {
    const time = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    if (time(value)) this.best = value;
    if (time(raft)) this.raftBest = raft;
  }
}
