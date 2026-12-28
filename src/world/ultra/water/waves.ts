// Vlnové pole hladiny v Ultra: tři opakovatelné dlaždice, v každé se na GPU sečte 32 vln se skutečnou rychlostí šíření.
// Textura nese sklon, jeho druhou mocninu a výšku. Mipmapy tak samy řeknou, kolik drobných vln pixel shrnul, a shader
// jimi rozšíří odraz místo toho, aby se hladina v dálce třpytila nebo zplacatěla (LEAN mapping, Olano a Baker 2010).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { mulberry32 } from '../../../core/util';

export const WAVES = 32, WAVE_SIZE = 256;
/** strany dlaždic (m); nesoudělné, aby se jejich opakování nikdy nesešlo */
export const WAVE_TILES = [3.7, 17.9, 73.3] as const;
/** v každé dlaždici vlny s 2 až 20 periodami na stranu */
const PERIODS = [2, 20] as const;
const G = 9.81;
/** povrchové napětí vody dělené hustotou */
const CAPILLARY = 7.4e-5;

/** úhlová rychlost vlny s vlnovým číslem k na hluboké vodě (gravitace a povrchové napětí) */
export const waveSpeed = (k: number): number => Math.sqrt(G * k + CAPILLARY * k ** 3);

/** délka nejvyšších vln (m) za větru `wind` (m/s) na řece s rozběhem kolem 1 km (JONSWAP) */
export function peakLength(wind: number, fetch = 1000): number {
  const u = Math.max(0.5, wind), f = 3.5 * (G / u) * (G * fetch / (u * u)) ** -0.33;
  return G / (2 * Math.PI * f * f);
}

/** celkový rozptyl sklonu hladiny: naměřený na moři (Cox a Munk 1954), na chráněné řece slabší */
export const slopeVariance = (wind: number): number => 0.0022 + 0.0034 * Math.max(0, wind);

export interface Wave { x: number; z: number; k: number; angle: number; phase: number; omega: number }

/** vlny jedné dlaždice: celočíselné periody (dlaždice navazuje), rovnoměrně v logaritmu délky, do všech směrů */
export function tileWaves(tile: number, seed: number): Wave[] {
  const rnd = mulberry32(seed), out: Wave[] = [], used = new Set<string>();
  while (out.length < WAVES) {
    const i = out.length, n = PERIODS[0] * (PERIODS[1] / PERIODS[0]) ** ((i + rnd()) / WAVES);
    const a = (i * 2.39996 + rnd() * 0.6) % (2 * Math.PI);
    const x = Math.round(Math.cos(a) * n), z = Math.round(Math.sin(a) * n), key = `${x},${z}`;
    if ((!x && !z) || used.has(key)) { if (rnd() < 0.02) used.clear(); continue; }
    used.add(key);
    const k = Math.hypot(x, z) * 2 * Math.PI / tile;
    out.push({ x, z, k, angle: Math.atan2(z, x), phase: rnd() * 2 * Math.PI, omega: waveSpeed(k) });
  }
  return out;
}

/** sklony (amplituda × k) vln dlaždice za větru; součet druhých mocnin / 2 = rozptyl sklonu, který dlaždice nese */
export function waveSlopes(waves: readonly Wave[], wind: number, angle: number, share: number): number[] {
  const kp = 2 * Math.PI / peakLength(wind);
  // malý základ do všech stran a délek: dozvuk lodí, jezů a odrazů od nábřeží, na řece je i za bezvětří
  const w = waves.map((v) => {
    const c = Math.cos(v.angle - angle);
    // po větru nejvíc, trochu i napříč a proti (odražené od nábřeží)
    return Math.exp(-1.25 * (kp / v.k) ** 2) * (0.12 + (c > 0 ? c ** 3 : 0) + 0.12 * c * c) + 0.035;
  });
  // plný spektrální pás by dal součet jako rovnoměrná řada; delší vlny než vrchol spektra tak dlaždici zeslabí
  const full = WAVES * 0.33, total = slopeVariance(wind) * share;
  return w.map((x) => Math.sqrt(2 * total * x / full));
}

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec4 uWaves[${WAVES}]; // periody x, z; sklon; fáze
uniform float uTile;
void main() {
  vec2 slope = vec2(0.0);
  float h = 0.0;
  for (int i = 0; i < ${WAVES}; i++) {
    vec4 w = uWaves[i];
    float a = 6.2831853 * dot(w.xy, vUv) + w.w, len = length(w.xy), s = sin(a), c = cos(a);
    // druhá harmonická zostří hřebeny, žlaby zůstanou ploché
    slope -= w.xy / len * w.z * (s + 2.6 * w.z * s * c);
    h += w.z * uTile / (6.2831853 * len) * c;
  }
  gl_FragColor = vec4(slope, dot(slope, slope), h);
}`;

/** podíl dlaždic na rozptylu sklonu; zbytek jsou vlnky pod rozlišením a dává je shader jako drsnost */
const SHARES = [0.46, 0.40, 0.14];

export class WaveField {
  readonly targets = WAVE_TILES.map((_, i) => {
    const t = new THREE.WebGLRenderTarget(WAVE_SIZE, WAVE_SIZE, {
      type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 16,
    });
    t.texture.name = `ultra:vlny ${i}`;
    return t;
  });
  private waves = WAVE_TILES.map((tile, i) => tileWaves(tile, 71 + i));
  private data = this.waves.map((list) => list.map((w) => new THREE.Vector4(w.x, w.z, 0, w.phase)));
  private material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uWaves: { value: this.data[0] }, uTile: { value: 1 } },
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  private quad = new FullScreenQuad(this.material);
  private at = NaN;
  private wind = -1;
  private angle = 0;

  /** spočítá vlny pro čas hry; při zastaveném čase nic nedělá */
  render(renderer: THREE.WebGLRenderer, time: number, wind: number, angle: number): void {
    const turned = Math.abs(Math.atan2(Math.sin(angle - this.angle), Math.cos(angle - this.angle)));
    if (time === this.at && Math.abs(wind - this.wind) < 0.05 && turned < 0.01) return;
    if (Math.abs(wind - this.wind) >= 0.05 || turned >= 0.01) {
      this.wind = wind; this.angle = angle;
      this.waves.forEach((list, i) => waveSlopes(list, wind, angle, SHARES[i]).forEach((s, j) => { this.data[i][j].z = s; }));
    }
    this.at = time;
    this.targets.forEach((target, i) => {
      // fáze se zkracuje na CPU, aby po hodinách hry nedošla přesnost
      this.waves[i].forEach((w, j) => { this.data[i][j].w = (w.phase - w.omega * time) % (2 * Math.PI); });
      this.material.uniforms.uWaves.value = this.data[i];
      this.material.uniforms.uTile.value = WAVE_TILES[i];
      this.material.uniformsNeedUpdate = true;
      renderer.setRenderTarget(target);
      this.quad.render(renderer);
    });
  }

  /** vrátí paměť na kartě; další `render` cíle založí a spočítá znovu */
  release(): void {
    for (const t of this.targets) t.dispose();
    this.at = NaN;
  }

  dispose(): void {
    for (const t of this.targets) t.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
