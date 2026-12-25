// Mapa stop (#1408): čtvercové okno před kamerou v jediné textuře. R = stlačení, G = vyhrnutý okraj. Nové otisky se přikreslí,
// celé okno se kreslí znovu, jen když z něj hráč vyjde nebo starší stopy zapadnou sněhem.
import * as THREE from 'three';
import { printUniforms } from '../groundTread';
import { PRINT_FIELDS, type PrintLog, type PrintRing } from '../printLog';

/** hrana okna (m) a textury (px): 2,3 cm na bod */
const SIZE = 48, RES = 2048;
/** okno se posune, když se záběr vzdálí od středu o víc metrů; dál než JUMP hned, jinak nejdřív po PERIOD */
const SHIFT = 7, JUMP = 16;
const BATCH = 4096;
/** o kolik musí přibýt sněhu, aby se okno překreslilo */
const REFRESH = 0.04;
/** zmenšené úrovně textury; přepočítají se jen pod novými otisky, automatické by pokaždé počítaly celou mapu */
const LEVELS = 7;
/** textura potřebuje všechny úrovně až po 1 × 1, jinak do nich nejde kreslit; zbylé se nečtou */
const chain = (res: number): THREE.CompressedTextureMipmap[] => Array.from({ length: Math.log2(res) + 1 }, (_, l) => ({ width: res >> l, height: res >> l }) as THREE.CompressedTextureMipmap);
const layer = (res: number): THREE.WebGLRenderTarget => {
  const t = new THREE.WebGLRenderTarget(res, res, {
    format: THREE.RGFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace,
  });
  t.texture.mipmaps = chain(res);
  return t;
};
/** nové otisky se přikreslují nejvýš jednou za tuto dobu (s) */
const PERIOD = 0.1;
/** kamera těsně u výšky mostovky vrstvy nepřepíná (m) */
const EDGE = 0.3;

const vertexShader = /* glsl */ `
attribute vec4 iAt; attribute vec4 iKind; // x, z, směr, délka | šířka, druh, strana, síla
uniform vec3 uWindow;
varying vec2 vP; varying vec4 vK; varying float vLen;
void main() {
  vec2 half_ = vec2(iKind.x, iAt.w) * 0.5 + 0.05 + 0.2 * iAt.w * max(0.0, abs(iKind.z) - 1.0); // okraj na vyhrnutý sníh a ujetou patu
  vP = position.xy * half_; vK = iKind; vLen = iAt.w;
  float s = sin(iAt.z), c = cos(iAt.z);
  vec2 w = iAt.xy + vec2(c, -s) * vP.x + vec2(s, c) * vP.y;
  gl_Position = vec4((w - uWindow.xy) * 2.0 / uWindow.z, 0.0, 1.0);
}`;
const fragmentShader = /* glsl */ `
varying vec2 vP; varying vec4 vK; varying float vLen;
float ell(vec2 p, vec2 r) { return (length(p / r) - 1.0) * min(r.x, r.y); }
void main() {
  vec2 half_ = vec2(vK.x, vLen) * 0.5; float d, deep = 1.0;
  if (vK.y < 0.5) { // bota: špička, užší klenba a podpatek
    vec2 p = vec2(vP.x * sign(vK.z), vP.y); float slip = max(0.0, abs(vK.z) - 1.0);
    float sole = ell(p - vec2(-0.004, 0.24 * vLen), vec2(half_.x, 0.27 * vLen)), heel = ell(p - vec2(0.004, (-0.33 - 0.16 * slip) * vLen), vec2(half_.x * 0.78, (0.17 + 0.2 * slip) * vLen)); // kdo uklouzl, protáhl patu
    float arch = max(abs(p.x - 0.004) - half_.x * 0.62, abs(p.y + 0.05 * vLen) - 0.22 * vLen);
    d = min(min(sole, heel), arch);
    deep = arch < min(sole, heel) ? 0.72 : 0.86 + 0.14 * step(0.0, sin(p.y * 210.0)) * step(0.45, vK.w); // dezén zavátého otisku zmizí
  } else if (vK.y < 1.5) { // pneumatika: dezén příčně, konce dílů se překryjí
    d = abs(vP.x) - half_.x; if (abs(vP.y) > half_.y + 0.03) discard;
    deep = 0.80 + 0.20 * step(0.0, sin((vP.y + abs(vP.x) * 0.7) * 130.0)) * step(0.012, abs(vP.x));
  } else if (vK.y > 4.5) { // vpich hole: hluboký bod a mělký kruh od košíčku
    float r = length(vP); d = r - half_.x; deep = mix(1.0, 0.6, smoothstep(0.010, 0.022, r));
  } else if (vK.y > 3.5) { // lyže: hladká rýha, konce dílů se překryjí
    d = abs(vP.x) - half_.x; if (abs(vP.y) > half_.y + 0.03) discard;
  } else if (vK.y > 2.5) { // udusaný pás: měkká skvrna bez okraje
    vec2 q = vP / half_; float a = 1.0 - smoothstep(0.25, 1.0, dot(q, q));
    if (a <= 0.0) discard;
    gl_FragColor = vec4(a * vK.w, 0.0, 0.0, 1.0); return;
  } else { // tlapka: polštářek a čtyři prsty
    d = ell(vP + vec2(0.0, 0.018), vec2(0.024, 0.019));
    for (int i = 0; i < 4; i++) { float a = (float(i) - 1.5) * 0.55; d = min(d, length(vP - vec2(sin(a) * 0.034, cos(a) * 0.036 - 0.014)) - 0.011); }
  }
  float soft = 0.022 * (1.0 - smoothstep(0.25, 0.75, vK.w)); // starší otisk má zaoblené hrany
  float press = (1.0 - smoothstep(-0.012 - soft, 0.010 + soft * 0.5, d)) * deep, rim = smoothstep(-0.004, 0.012, d) * (1.0 - smoothstep(0.012, 0.045, d));
  gl_FragColor = vec4(press * vK.w, rim * vK.w, 0.0, 1.0);
}`;

// zmenšená úroveň: průměr čtyř bodů úrovně nad ní, jen v okolí otisku (uTexel = velikost bodu této úrovně v metrech), nebo celá
const mipVertex = /* glsl */ `
attribute vec4 iAt; attribute vec4 iKind;
uniform vec3 uWindow; uniform float uTexel; uniform float uAll;
void main() {
  vec2 p = position.xy * (vec2(iKind.x, iAt.w) * 0.5 + 0.05 + 0.2 * iAt.w * max(0.0, abs(iKind.z) - 1.0) + 1.5 * uTexel);
  float s = sin(iAt.z), c = cos(iAt.z);
  vec2 w = iAt.xy + vec2(c, -s) * p.x + vec2(s, c) * p.y;
  gl_Position = vec4(uAll > 0.5 ? position.xy : (w - uWindow.xy) * 2.0 / uWindow.z, 0.0, 1.0);
}`;
const mipFragment = /* glsl */ `
uniform sampler2D uAbove; uniform int uFrom; uniform float uHalve;
vec4 at(ivec2 p) { return texelFetch(uAbove, p, uFrom); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  gl_FragColor = uHalve < 0.5 ? at(p) : 0.25 * (at(p * 2) + at(p * 2 + ivec2(1, 0)) + at(p * 2 + ivec2(0, 1)) + at(p * 2 + ivec2(1)));
}`;

export class PrintMap {
  private readonly target = layer(RES);
  /** zmenšené úrovně nejdřív sem: číst a kreslit různé úrovně téže textury najednou WebGL spolehlivě neumí */
  private readonly half = layer(RES / 2);
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(BATCH * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly kind = new THREE.InstancedBufferAttribute(new Float32Array(BATCH * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly window = new THREE.Vector3(1e9, 1e9, SIZE);
  private readonly material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms: { uWindow: { value: this.window } }, depthTest: false, depthWrite: false, transparent: true,
    side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  private readonly mip = new THREE.ShaderMaterial({
    vertexShader: mipVertex, fragmentShader: mipFragment, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NoBlending,
    uniforms: { uWindow: { value: this.window }, uTexel: { value: 0 }, uAll: { value: 0 }, uAbove: { value: null as THREE.Texture | null }, uFrom: { value: 0 }, uHalve: { value: 1 } },
  });
  private readonly mesh: THREE.Mesh;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly clearColor = new THREE.Color();
  private drawn = [0, 0, 0];
  /** kolikrát se který záznam vyprázdnil, když se z něj naposledy kreslilo */
  private cleared = [0, 0, 0];
  /** výška mostovky v okně a zda je kamera nad ní: pod mostem platí stopy na zemi, na mostě stopy na mostovce */
  private deck = NaN;
  private above = true;
  private cover = 0;
  private wait = 0;
  private eye = Infinity;
  /** kolikrát se kreslilo celé okno a kolik otisků celkem (měření a testy) */
  readonly stats = { full: 0, prints: 0 };

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly log: PrintLog) {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry.setAttribute('iAt', this.at); this.geometry.setAttribute('iKind', this.kind);
    const mesh = this.mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    this.scene.add(mesh); this.scene.matrixWorldAutoUpdate = false;
    this.target.texture.name = 'stopy';
    this.target.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  }

  /** `real` = skutečná doba snímku, běží i v pauze a ve fotorežimu */
  update(x: number, z: number, on: boolean, real: number, eye = Infinity): void {
    this.wait -= real;
    const u = printUniforms, rings = [this.log.boots, this.log.tyres, this.log.past];
    if (!on) { u.uPrintAt.value.w = 0; this.drawn = [0, 0, 0]; this.window.x = 1e9; return; }
    const off = Math.max(Math.abs(x - this.window.x), Math.abs(z - this.window.y)), moved = off > JUMP || (off > SHIFT && this.wait <= 0);
    const crossed = !Number.isNaN(this.deck) && (this.above ? eye < this.deck - EDGE : eye > this.deck + EDGE);
    // vyprázdněný záznam se mohl mezitím znovu naplnit, přepsaný kruh se pozná podle počtu
    const stale = rings.some((r, i) => r.cleared !== this.cleared[i] || r.total - this.drawn[i] > r.capacity);
    this.eye = eye;
    if (moved || crossed || stale || this.log.cover - this.cover > REFRESH || this.log.cover < this.cover) {
      if (moved) this.window.set(Math.round(x), Math.round(z), SIZE);
      this.cover = this.log.cover; this.drawn = [0, 0, 0]; this.cleared = rings.map((r) => r.cleared); this.deck = NaN;
      this.draw(rings, true); this.stats.full++; this.wait = PERIOD;
    } else if (this.wait <= 0 && rings.some((r, i) => r.total > this.drawn[i])) { this.draw(rings, false); this.wait = PERIOD; }
    u.uPrints.value = this.target.texture;
    u.uPrintAt.value.set(this.window.x, this.window.y, 1 / SIZE, 1);
  }

  private draw(rings: PrintRing[], full: boolean): void {
    const r = this.renderer, old = r.getRenderTarget(), auto = r.autoClear, shadows = r.shadowMap.autoUpdate, alpha = r.getClearAlpha();
    r.getClearColor(this.clearColor);
    r.autoClear = false; r.shadowMap.autoUpdate = false;
    this.level(this.target, 0);
    if (full) { r.setClearColor(0x000000, 0); r.clear(true, false, false); }
    const a = this.at.array as Float32Array, k = this.kind.array as Float32Array, reach = SIZE / 2 + 2;
    let n = 0;
    const flush = (): void => {
      if (!n) return;
      for (const attr of [this.at, this.kind]) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * 4); attr.needsUpdate = true; }
      this.geometry.instanceCount = n; this.stats.prints += n; n = 0;
      r.render(this.scene, this.camera);
      if (!full) { this.shrink(false); this.level(this.target, 0); }
    };
    rings.forEach((ring, ri) => {
      for (let i = Math.max(this.drawn[ri], ring.total - ring.capacity); i < ring.total; i++) {
        const o = (i % ring.capacity) * PRINT_FIELDS, d = ring.data, power = 1 - (this.log.cover - d[o + 7]);
        if (power < 0.05 || Math.abs(d[o] - this.window.x) > reach || Math.abs(d[o + 1] - this.window.y) > reach) continue;
        if (d[o + 8]) {
          if (Number.isNaN(this.deck)) { this.deck = d[o + 9]; this.above = this.eye > this.deck; }
          if (this.eye > d[o + 9] + (this.above ? -EDGE : EDGE) !== d[o + 8] > 0) continue;
        }
        a[n * 4] = d[o]; a[n * 4 + 1] = d[o + 1]; a[n * 4 + 2] = d[o + 2]; a[n * 4 + 3] = d[o + 3];
        k[n * 4] = d[o + 4]; k[n * 4 + 1] = d[o + 5]; k[n * 4 + 2] = d[o + 6]; k[n * 4 + 3] = power;
        if (++n === BATCH) flush();
      }
      this.drawn[ri] = ring.total;
    });
    flush();
    if (full) { this.geometry.instanceCount = 1; this.shrink(true); }
    this.target.viewport.set(0, 0, RES, RES);
    r.setRenderTarget(old); r.setClearColor(this.clearColor, alpha); r.autoClear = auto; r.shadowMap.autoUpdate = shadows;
  }

  /** kreslí se do úrovně `l` */
  private level(target: THREE.WebGLRenderTarget, l: number): void {
    target.viewport.set(0, 0, target.width >> l, target.height >> l);
    this.renderer.setRenderTarget(target, 0, l);
  }

  /** přepočítá zmenšené úrovně pod právě nakreslenými otisky (`all` = celé): každá vznikne v `half` a zkopíruje se zpět */
  private shrink(all: boolean): void {
    const u = this.mip.uniforms, pass = (from: THREE.WebGLRenderTarget, lod: number, to: THREE.WebGLRenderTarget, l: number, halve: number): void => {
      u.uAbove.value = from.texture; u.uFrom.value = lod; u.uHalve.value = halve;
      this.level(to, l);
      this.renderer.render(this.scene, this.camera);
    };
    u.uAll.value = all ? 1 : 0;
    this.mesh.material = this.mip;
    for (let l = 1; l < LEVELS; l++) {
      u.uTexel.value = SIZE / (RES >> l);
      pass(this.target, l - 1, this.half, l - 1, 1);
      pass(this.half, l - 1, this.target, l, 0);
    }
    this.mesh.material = this.material;
  }

  dispose(): void {
    printUniforms.uPrintAt.value.w = 0; printUniforms.uPrints.value = noPrints;
    this.target.dispose(); this.half.dispose(); this.geometry.dispose(); this.material.dispose(); this.mip.dispose();
  }
}
const noPrints = printUniforms.uPrints.value;
