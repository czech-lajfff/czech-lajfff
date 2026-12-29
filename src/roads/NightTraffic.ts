import * as THREE from 'three';
import { GLOW_BLENDING } from '../render/displaySpace';
import type { GameCtx } from '../core/ctx';
import type { WeatherType } from '../city/weatherModel';
import { lightInFogGLSL } from '../world/fogLight';
import { NIGHT_LIGHTS } from './TrafficRender';
import {
  fillFarHeights, selectFarRanges, farDensity, farIntensity,
  FAR_STRIDE, FAR_FADE, FAR_RANGE, FAR_REFRESH, FAR_EDGE_FADE, type FarGrid,
} from './nightTrafficLogic';

/** perioda herních sekund pro uTime (přesnost float32 ve shaderu); při přetočení auta jednou poskočí */
const TIME_WRAP = 7200;

/**
 * Vzdálený provoz v noci (F5 A4): mimo dosah simulace aut proudy světel na hlavních silnicích (FAR_SPACING: trunk,
 * primary, secondary, tertiary). Jeden `Points` (1 draw call, ve dne skrytý): každý úsek proudu má dva vrcholy (přední bílé a zadní
 * červené světlo), polohu auta na úseku počítá vertex shader z času (`uTime`), rozestupu a rychlosti, takže CPU jen
 * po posunu kamery o FAR_REFRESH m zkopíruje vrcholy z okolních buněk mřížky. Úseky a mřížku připraví worker silnic
 * (roadsPrep.ts), výšky (terén, na mostech deska) se po načtení grafu doplní po částech v několika snímcích.
 */
export class NightTraffic {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  private geo: THREE.BufferGeometry;
  private buffer: THREE.InterleavedBuffer;
  /** mřížka úseků z workeru; `ready` až po doplnění výšek */
  private grid: FarGrid | null = null;
  private heightsDone = 0;
  private bridgeEnds = new Float32Array(0);
  private isReady = false;
  /** má buffer velikost pro graf? Alokuje se až s prvními světly: ve dne by pole (přes 5 MB) jen leželo v paměti */
  private sized = false;
  private ranges = new Uint32Array(256);
  private lastX = NaN;
  private lastZ = NaN;
  private time = 0;
  private viewSize = new THREE.Vector2();
  /** CPU čas update() (ms, klouzavý průměr a maximum za ~2 s), poslední výběr, příprava dat, počet vrcholů */
  readonly perf = { avgMs: 0, maxMs: 0, frames: 0, refreshMs: 0, refreshMaxMs: 0, refreshes: 0, heightMs: 0, heightMaxMs: 0, heightFrames: 0, vertices: 0, selected: 0 };

  constructor(private ctx: GameCtx, private weather: () => WeatherType, private night: () => number = () => 0) {
    this.material = nightTrafficMaterial();
    this.buffer = new THREE.InterleavedBuffer(new Float32Array(FAR_STRIDE * 2), FAR_STRIDE);
    this.geo = new THREE.BufferGeometry();
    this.bind(this.buffer);
    this.points = new THREE.Points(this.geo, this.material);
    this.points.name = 'night-traffic';
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.points.visible = false;
    this.points.onBeforeRender = (renderer) => {
      this.material.uniforms.uViewH.value = renderer.getDrawingBufferSize(this.viewSize).y;
    };
  }

  /** mřížka úseků z přípravy grafu; výšky po částech v update() */
  setGraph(far: FarGrid): void {
    this.grid = far;
    this.heightsDone = 0;
    this.bridgeEnds = new Float32Array(far.streams * 2);
    this.isReady = false;
    this.sized = false;
    this.perf.vertices = far.vertices;
  }

  /** hotovo (i výšky), světla se mohou kreslit */
  get ready(): boolean { return this.isReady; }

  update(dt: number): void {
    const t0 = performance.now();
    this.time = (this.time + dt) % TIME_WRAP;
    if (this.grid && !this.isReady) this.prepare();
    const intensity = this.isReady ? farIntensity(this.night(), NIGHT_LIGHTS) : 0;
    this.points.visible = intensity > 0;
    if (intensity > 0) {
      if (!this.sized) this.allocate(this.grid!.vertices);
      const cam = this.ctx.camera.position;
      if (!(Math.hypot(cam.x - this.lastX, cam.z - this.lastZ) < FAR_REFRESH)) this.refresh(cam.x, cam.z);
      const u = this.material.uniforms;
      const time = this.ctx.time;
      u.uTime.value = this.time;
      u.uIntensity.value = intensity;
      u.uDensity.value = farDensity(time.hour + time.minute / 60, this.weather());
    }
    const ms = performance.now() - t0;
    const p = this.perf;
    p.avgMs += (ms - p.avgMs) * 0.05;
    p.maxMs = ++p.frames % 120 === 0 ? ms : Math.max(p.maxMs, ms);
  }

  /** výšky po částech (~1 ms na snímek) */
  private prepare(): void {
    const g = this.grid!;
    const t0 = performance.now();
    const terrain = this.ctx.terrain, collision = this.ctx.collision, bridges = collision.bridges;
    // v zářezu železnice a před portálem tunelu leží vozovka pod terénem, stejně jako v Collision.groundAt
    const ground = (x: number, z: number) => collision.trenchFloor?.(x, z) ?? collision.portalFloor?.(x, z) ?? terrain.heightAt(x, z);
    this.heightsDone = fillFarHeights(g, this.bridgeEnds, this.heightsDone, ground, (x, z) => bridges.deckAt(x, z), () => performance.now() - t0 < 1);
    const ms = performance.now() - t0;
    this.perf.heightMs += ms;
    this.perf.heightMaxMs = Math.max(this.perf.heightMaxMs, ms);
    this.perf.heightFrames++;
    if (this.heightsDone < g.vertices / 2) return;
    this.isReady = true;
  }

  /** GPU buffer na všechny vrcholy (výběr ho nikdy nepřekročí), nahrává se jen vybraná část */
  private allocate(vertices: number): void {
    this.buffer = new THREE.InterleavedBuffer(new Float32Array(Math.max(1, vertices) * FAR_STRIDE), FAR_STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.bind(this.buffer);
    this.lastX = this.lastZ = NaN;
    this.sized = true;
  }

  private bind(buf: THREE.InterleavedBuffer): void {
    const g = this.geo;
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0));
    g.setAttribute('aB', new THREE.InterleavedBufferAttribute(buf, 3, 3));
    g.setAttribute('aS', new THREE.InterleavedBufferAttribute(buf, 4, 6));
    g.setAttribute('aK', new THREE.InterleavedBufferAttribute(buf, 4, 10));
    g.setDrawRange(0, 0);
  }

  /** vrcholy z buněk kolem kamery do bufferu (jen při posunu o FAR_REFRESH m) */
  private refresh(x: number, z: number): void {
    const t0 = performance.now();
    const g = this.grid!, out = this.buffer.array as Float32Array, R = this.ranges;
    const n = selectFarRanges(g, x, z, FAR_RANGE, R);
    let v = 0;
    for (let i = 0; i < n; i++) {
      const a = R[i * 2], b = R[i * 2 + 1];
      out.set(g.data.subarray(a * FAR_STRIDE, b * FAR_STRIDE), v * FAR_STRIDE);
      v += b - a;
    }
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, Math.max(1, v) * FAR_STRIDE);
    this.buffer.needsUpdate = true;
    this.geo.setDrawRange(0, v);
    this.lastX = x; this.lastZ = z;
    this.perf.selected = v;
    this.perf.refreshes++;
    this.perf.refreshMs = performance.now() - t0;
    this.perf.refreshMaxMs = Math.max(this.perf.refreshMaxMs, this.perf.refreshMs);
  }
}

/** materiál proudů: kulaté body s aditivním mícháním, poloha aut ve vertex shaderu */
export function nightTrafficMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsLib.fog,
      uTime: { value: 0 },
      uDensity: { value: 1 },
      uIntensity: { value: 1 },
      uViewH: { value: 720 },
      uFade: { value: new THREE.Vector2(FAR_FADE[0], FAR_FADE[1]) },
      uFar: { value: FAR_RANGE - FAR_REFRESH },
    },
    fog: true,
    transparent: true,
    depthWrite: false,
    ...GLOW_BLENDING,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uDensity;
      uniform float uIntensity;
      uniform float uViewH;
      uniform vec2 uFade;
      uniform float uFar;
      attribute vec3 aB;
      attribute vec4 aS; // s0, s1, délka hrany, rychlost
      attribute vec4 aK; // rozestup, seed, strana (+1 přední, -1 zadní)
      varying vec3 vColor;
      varying float vAlpha;
      #include <fog_pars_vertex>
      void main() {
        float s0 = aS.x, s1 = aS.y, L = aS.z, v = aS.w;
        float D = aK.x, seed = aK.y, side = aK.z;
        // auta proudu na pozicích k * D + off (k = identita auta), viz carOnPiece v nightTrafficLogic.ts
        float off = uTime * v + seed * D;
        float k = ceil((s0 - off) / D);
        float s = k * D + off;
        float a = 1.0 - step(s1, s);
        // hustota podle hodiny: auto k jede, když jeho náhodné číslo je pod hustotou (měkký přechod)
        float h = fract(sin(mod(k, 1031.0) * 12.9898 + seed * 78.233) * 43758.5453);
        a *= clamp((uDensity - h) * 12.0, 0.0, 1.0);
        a *= smoothstep(0.0, ${FAR_EDGE_FADE.toFixed(1)}, s) * smoothstep(0.0, ${FAR_EDGE_FADE.toFixed(1)}, L - s);
        vec3 seg = aB - position;
        vec3 fwd = normalize(vec3(seg.x, 0.0, seg.z) + vec3(1e-5, 0.0, 0.0));
        vec3 p = mix(position, aB, clamp((s - s0) / max(s1 - s0, 1e-3), 0.0, 1.0)) + fwd * (side * 2.0);
        vec3 toCam = cameraPosition - p;
        float dh = length(toCam.xz);
        // prolnutí se skutečnými auty a konec dohledu
        a *= smoothstep(uFade.x, uFade.y, dh) * (1.0 - smoothstep(uFar * 0.85, uFar, dh));
        // světlomety jsou vidět zepředu, zadní světla zezadu (z boku obojí slabě)
        float f = dot(fwd, normalize(toCam));
        a *= smoothstep(-0.2, 0.35, f * side);
        vColor = side > 0.0 ? vec3(1.0, 0.94, 0.8) : vec3(1.0, 0.14, 0.08);
        // posun k kameře (0,3 % vzdálenosti + 0,5 m): poloha na obrazovce stejná, jen hloubka, aby světla
        // z dálky nezapadla do hrubšího terénu
        p += toCam * 0.003 + normalize(toCam) * 0.5;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        // velikost: světla 1,6 m (přední) a 1,3 m (zadní) jako záře, ale aspoň ~2,9 px na 720p; menší body slabší
        float px = (side > 0.0 ? 1.6 : 1.3) * projectionMatrix[1][1] * uViewH * 0.5 / max(-mvPosition.z, 1.0);
        float minPx = max(2.0, uViewH / 250.0);
        a *= clamp(px / minPx, 0.75, 1.0);
        vAlpha = a * uIntensity;
        gl_PointSize = max(px, minPx);
        gl_Position = projectionMatrix * mvPosition;
        if (vAlpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      #include <fog_pars_fragment>
      void main() {
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float a = vAlpha * (1.0 - smoothstep(0.45, 1.0, dot(c, c)));
        #ifdef USE_FOG
          a *= ${lightInFogGLSL('vFogDepth', 0.5)};
        #endif
        gl_FragColor = vec4(vColor, a);
        #include <display_color>
      }`,
  });
}
