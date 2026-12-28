// Stopy překážek na hladině v Ultra: pěna a zvlnění u pilířů mostů a pod jezy. Kreslí se shora do mapy kolem kamery,
// shader vody z ní bere pěnu, sklon a rozrušení. Místa se berou z postavených mostů a z river.json, nic se neumisťuje ručně.
import * as THREE from 'three';
import { weirEdges, type RiverMask } from '../../river';
import { riverFlow } from '../../waterDetail';

export const MARKS_SPAN = 640, MARKS_SIZE = 1280;
/** mapa se posune, až když je kamera od jejího středu dál (m) */
const MOVE = 40;

interface WallSeg { ax: number; az: number; bx: number; bz: number; base: number; top: number }
export interface Pier { x: number; z: number; /** poloviční rozměr po proudu a napříč */ along: number; across: number; fx: number; fz: number }

/** Uzavřené obrysy z navazujících stěn, které stojí ve vodě a sahají nad hladinu; rozměry ve směru proudu. */
export function piersInWater(walls: readonly WallSeg[], river: Pick<RiverMask, 'pool' | 'levelAt'>, flow: typeof riverFlow = riverFlow): Pier[] {
  const out: Pier[] = [], near = (a: number, b: number) => Math.abs(a - b) < 0.02;
  for (let i = 0; i < walls.length; i++) {
    const start = walls[i], ring = [start];
    let j = i;
    while (j + 1 < walls.length && ring.length < 40 && !(near(walls[j].bx, start.ax) && near(walls[j].bz, start.az))
      && near(walls[j + 1].ax, walls[j].bx) && near(walls[j + 1].az, walls[j].bz)) ring.push(walls[++j]);
    if (ring.length < 4 || !near(walls[j].bx, start.ax) || !near(walls[j].bz, start.az)) continue;
    i = j;
    const x = ring.reduce((s, w) => s + w.ax, 0) / ring.length, z = ring.reduce((s, w) => s + w.az, 0) / ring.length;
    if (!river.pool(x, z)) continue;
    const level = river.levelAt(x, z);
    if (start.base > level - 0.2 || start.top < level + 0.3) continue;
    const [, fx, fz] = flow(x, z);
    let along = 0, across = 0;
    for (const w of ring) {
      along = Math.max(along, Math.abs((w.ax - x) * fx + (w.az - z) * fz));
      across = Math.max(across, Math.abs((w.ax - x) * -fz + (w.az - z) * fx));
    }
    if (!out.some((p) => Math.hypot(p.x - x, p.z - z) < 2)) out.push({ x, z, along, across, fx, fz });
  }
  return out;
}

/** nad skutečnými hodnotami (nejvýš asi 2,3), jen pojistka */
const MARK_MAX = 8;
const PIER_TAIL = 42, WEIR_TAIL = 80;

const VERTEX = /* glsl */ `
attribute vec4 aLocal; // u po proudu, v napříč, poloviční délka, poloviční šířka (0 = jez)
attribute vec2 aFlow;
varying vec4 vLocal; varying vec2 vFlow; varying vec2 vP;
uniform vec4 uRect;
void main() {
  vLocal = aLocal; vFlow = aFlow; vP = position.xz;
  gl_Position = vec4((position.xz - uRect.xy) * uRect.zw * 2.0 - 1.0, 0.0, 1.0);
}`;
/** výstup: sklon x, sklon z, rozrušení (sčítají se), pěna (platí ta silnější) */
const FRAGMENT = /* glsl */ `
varying vec4 vLocal; varying vec2 vFlow; varying vec2 vP;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
void main() {
  float u = vLocal.x, v = vLocal.y, foam, turb;
  vec2 slope; // po proudu, napříč
  if (vLocal.w > 0.0) {
    vec2 h = vLocal.zw, q = abs(vec2(u, v)) - h, c = max(q, 0.0);
    float d = length(c) + min(max(q.x, q.y), 0.0);
    vec2 g = d > 0.001 ? c / max(d, 0.001) * sign(vec2(u, v)) : vec2(0.0);
    float front = 1.0 - smoothstep(-h.x - 1.0, h.x * 0.6, u), x = max(0.0, u + h.x);
    float bow = exp(-max(d, 0.0) * 0.9) * front, side = exp(-max(d, 0.0) * 1.5) * (1.0 - smoothstep(h.x * 0.4, h.x + 9.0, u));
    float wander = (noise(vec2(u * 0.16, v * 0.05 + 9.0)) - 0.5) * 0.12 * x;
    float edge = h.y + 0.35 + 0.085 * x, off = abs(v + wander) - edge, wide = 0.55 + 0.055 * x;
    float line = exp(-off * off / (wide * wide)) * step(0.001, x) * exp(-x / 15.0);
    float inside = (1.0 - smoothstep(-0.6, 0.6, off)) * smoothstep(h.x - 1.0, h.x + 2.0, u) * exp(-(u - h.x) / 13.0);
    // za pilířem slábne plynule a trhá se, na rohu tak nekončí naráz
    float torn = 0.55 + 0.9 * noise(vec2(u * 0.35, v * 0.8 + 4.0));
    foam = (0.30 * bow + 0.14 * side + 0.22 * line + 0.14 * inside) * torn;
    turb = 0.7 * bow + 0.6 * line + inside;
    slope = g * cos(d * 2.4) * exp(-max(d, 0.0) * 0.3) * 0.12 * front;
    slope.y += sign(v) * cos(off * 2.2) * exp(-off * off / 14.0) * 0.07 * exp(-x / 26.0) * step(0.001, x);
    float border = smoothstep(0.0, 3.0, ${PIER_TAIL.toFixed(1)} + h.x - u) * smoothstep(0.0, 2.0, h.y + 9.0 - abs(v)) * smoothstep(0.0, 3.0, u + h.x + 9.0);
    foam *= border; turb *= border; slope *= border;
  } else {
    // pod jezem hustá pěna, dál se trhá do jazyků unášených proudem
    // proud se vlní, jazyky proto nejsou rovné čáry kolmé k jezu
    float w = v + (noise(vec2(u * 0.09, v * 0.045 + 3.0)) - 0.5) * 0.35 * u;
    float tongues = noise(vec2(u * 0.075, w * 0.13)) * 0.5 + noise(vec2(u * 0.17 + 7.0, w * 0.37)) * 0.3 + noise(vec2(u * 0.5, w * 0.9 + 5.0)) * 0.2;
    float far = exp(-u / 22.0) * smoothstep(0.34, 0.74, tongues);
    // vývar pod přepadem není souvislý pás: místy sahá dál, místy se skoro ztratí
    float reach = 2.6 + 5.5 * noise(vec2(w * 0.16, 2.0)) * noise(vec2(w * 0.6, 8.0)) * 1.6, boil = 0.55 + 0.75 * noise(vec2(u * 0.7, w * 0.55));
    foam = clamp(vLocal.z, 0.35, 1.2) * (0.95 * boil * exp(-u * u / (reach * reach)) + 0.75 * far);
    turb = exp(-u / 30.0);
    slope = vec2(cos(u * 1.5 + 2.0 * tongues) * exp(-u / 13.0) * 0.16, (tongues - 0.5) * 0.12 * turb);
    float border = smoothstep(0.0, 15.0, ${WEIR_TAIL.toFixed(1)} - u);
    foam *= border; turb *= border; slope *= border;
  }
  // jediný neplatný bod by se sčítáním a mipmapami rozlil po mapě a vydržel by v ní do dalšího překreslení
  highp vec4 mark = vec4(slope.x * vFlow + slope.y * vec2(-vFlow.y, vFlow.x), turb, foam);
  bool valid = all(notEqual(floatBitsToUint(mark) & 0x7f800000u, uvec4(0x7f800000u)));
  gl_FragColor = valid ? clamp(mark, -${MARK_MAX.toFixed(1)}, ${MARK_MAX.toFixed(1)}) : vec4(0.0);
}`;

export class RiverMarks {
  readonly target = new THREE.WebGLRenderTarget(MARKS_SIZE, MARKS_SIZE, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4,
  });
  /** levý horní roh a převrácené strany mapy (m) */
  readonly rect = new THREE.Vector4(0, 0, 1 / MARKS_SPAN, 1 / MARKS_SPAN);
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private material: THREE.ShaderMaterial;
  private geometry = new THREE.BufferGeometry();
  private center = new THREE.Vector2(Infinity, 0);

  constructor(piers: readonly Pier[], weirs: ReturnType<typeof weirEdges>) {
    this.target.texture.name = 'ultra:stopy na hladině';
    const pos: number[] = [], local: number[] = [], flow: number[] = [], index: number[] = [];
    const quad = (corners: [x: number, z: number, u: number, v: number][], a: number, b: number, fx: number, fz: number): void => {
      const n = pos.length / 3;
      for (const [x, z, u, v] of corners) { pos.push(x, 0, z); local.push(u, v, a, b); flow.push(fx, fz); }
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    for (const p of piers) {
      const u0 = -p.along - 9, u1 = p.along + PIER_TAIL, w = p.across + 9;
      quad(([[u0, -w], [u1, -w], [u1, w], [u0, w]] as const).map(([u, v]) => [p.x + p.fx * u - p.fz * v, p.z + p.fz * u + p.fx * v, u, v]), p.along, p.across, p.fx, p.fz);
    }
    let run = 0;
    // o bod mapy dál od hrany, jinak by pěna přetekla na klidnou vodu nad jezem
    const start = MARKS_SPAN / MARKS_SIZE * 1.5;
    for (const e of weirs) {
      const len = Math.hypot(e.bx - e.ax, e.bz - e.az), at = (x: number, z: number, u: number, v: number): [number, number, number, number] => [x + e.nx * u, z + e.nz * u, u, v];
      quad([at(e.ax, e.az, start, run), at(e.ax, e.az, WEIR_TAIL, run), at(e.bx, e.bz, WEIR_TAIL, run + len), at(e.bx, e.bz, start, run + len)], 0.15 + e.drop * 0.35, 0, e.nx, e.nz);
      run += len;
    }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geometry.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 4));
    this.geometry.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
    this.geometry.setIndex(index);
    // v překryvu dvou stop platí silnější pěna, součet by na lomech jezu udělal jasné klíny
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uRect: { value: this.rect } }, side: THREE.DoubleSide,
      depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendEquationAlpha: THREE.MaxEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** překreslí mapu, jen když se kamera vzdálila od jejího středu */
  update(renderer: THREE.WebGLRenderer, x: number, z: number): void {
    if (Math.max(Math.abs(x - this.center.x), Math.abs(z - this.center.y)) < MOVE) return;
    const texel = MARKS_SPAN / MARKS_SIZE;
    this.center.set(Math.round(x / texel) * texel, Math.round(z / texel) * texel);
    this.rect.set(this.center.x - MARKS_SPAN / 2, this.center.y - MARKS_SPAN / 2, 1 / MARKS_SPAN, 1 / MARKS_SPAN);
    const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
    // kreslí se sčítáním uprostřed cizího průchodu, starý obsah proto nesmí zůstat bez ohledu na jeho nastavení
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);
    try {
      renderer.setRenderTarget(this.target);
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.autoClear = auto;
      renderer.setClearColor(color, alpha);
    }
  }

  /** vrátí paměť na kartě; další `update` mapu založí a nakreslí znovu */
  release(): void { this.target.dispose(); this.center.set(Infinity, 0); }

  dispose(): void { this.target.dispose(); this.material.dispose(); this.geometry.dispose(); }
}
