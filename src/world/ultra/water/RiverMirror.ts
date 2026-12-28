// Zrcadlový obraz pro hladinu v Ultra: město se nakreslí ještě jednou z kamery překlopené pod hladinu. Na rozdíl od
// zrcadlení v obraze (UltraPipeline) obsahuje i to, co je mimo záběr nebo zakryté: podhledy mostů, střechy, oblohu.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** o kolik je zrcadlový záběr širší: vlnky odrážejí i to, co je kousek za okrajem obrazu */
const MARGIN = 0.88;
/** rozlišení proti plátnu */
const SCALE = 0.6;

/**
 * Nejvyšší jas bodu, než z obrazu vzniknou mipmapy. Jediný přepálený nebo neplatný bod (NaN, Inf) by se v nich jinak
 * rozlil a na rozčeřené hladině by z něj byla bílá skvrna přes půl řeky.
 */
export const MIRROR_MAX = 30;
const CLEAN_VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** neplatný bod nahradí průměr platných sousedů; pozná se podle bitů, porovnání s NaN smí překladač vynechat */
const CLEAN_FRAGMENT = /* glsl */ `
uniform highp sampler2D tScene;
bool valid(vec3 c) { return all(notEqual(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(tScene, 0) - 1;
  highp vec3 c = texelFetch(tScene, p, 0).rgb;
  if (!valid(c)) {
    highp vec4 sum = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      highp vec3 q = texelFetch(tScene, clamp(p + ivec2(i < 2 ? i * 2 - 1 : 0, i < 2 ? 0 : i * 2 - 5), ivec2(0), last), 0).rgb;
      if (valid(q)) sum += vec4(clamp(q, 0.0, ${MIRROR_MAX.toFixed(1)}), 1.0);
    }
    c = sum.rgb / max(sum.a, 1.0);
  }
  gl_FragColor = vec4(clamp(c, 0.0, ${MIRROR_MAX.toFixed(1)}), 1.0);
}`;

/** Překlopí polohu a směr kamery podle vodorovné roviny y = level. */
export function mirrorCamera(camera: THREE.PerspectiveCamera, level: number, out: THREE.PerspectiveCamera): void {
  const m = camera.matrixWorld.elements, p = out.position;
  p.set(m[12], 2 * level - m[13], m[14]);
  out.up.set(m[4], -m[5], m[6]);
  // osa −z kamery je směr pohledu; svislá složka se otočí
  out.lookAt(p.x - m[8], p.y + m[9], p.z - m[10]);
  out.near = camera.near;
  out.far = camera.far;
  out.updateMatrixWorld();
  out.projectionMatrix.copy(camera.projectionMatrix);
  const e = out.projectionMatrix.elements;
  for (const i of [0, 5, 8, 9]) e[i] *= MARGIN;
}

/** Přední ořezovou rovinu projekce položí do hladiny, dno ani pilíře pod ní se tak nezrcadlí (Lengyel 2005). */
export function clipBelow(camera: THREE.PerspectiveCamera, level: number): void {
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -level).applyMatrix4(camera.matrixWorldInverse);
  const e = camera.projectionMatrix.elements, c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  c.multiplyScalar(2 / c.dot(q));
  e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

export class RiverMirror {
  /** obraz města, jak ho nakreslí scéna */
  readonly target = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType, samples: 4, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
  });
  /** týž obraz bez neplatných bodů a s mipmapami, z něj čte hladina */
  readonly clean = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private readonly quad = new FullScreenQuad(new THREE.ShaderMaterial({
    name: 'ultra:zrcadlo řeky bez vadných bodů', uniforms: { tScene: { value: this.target.texture } }, vertexShader: CLEAN_VERTEX, fragmentShader: CLEAN_FRAGMENT,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
  }));
  /** bod světa → souřadnice v zrcadlovém obraze */
  readonly matrix = new THREE.Matrix4();
  /** souřadnice a hloubka v zrcadlovém obraze (0–1) → bod světa */
  readonly inverse = new THREE.Matrix4();
  /** draw cally a trojúhelníky posledního zrcadlového obrazu (měření) */
  readonly stats = { calls: 0, triangles: 0 };
  private camera = new THREE.PerspectiveCamera();
  private size = new THREE.Vector2();

  constructor() { this.target.texture.name = 'ultra:zrcadlo řeky (scéna)'; this.clean.texture.name = 'ultra:zrcadlo řeky'; }

  /** vrátí paměť na kartě; další `render` cíle založí znovu */
  release(): void { this.target.setSize(4, 4); this.clean.setSize(4, 4); }

  /** `hidden` se po dobu kreslení schová; stíny a uniformy scény zůstávají z hlavního průchodu */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, level: number, hidden: readonly THREE.Object3D[]): void {
    const { x, y } = renderer.getDrawingBufferSize(this.size);
    const w = Math.max(4, Math.round(x * SCALE)), h = Math.max(4, Math.round(y * SCALE));
    if (this.target.width !== w || this.target.height !== h) { this.target.setSize(w, h); this.clean.setSize(w, h); }
    mirrorCamera(camera, level, this.camera);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(this.camera.projectionMatrix).multiply(this.camera.matrixWorldInverse);
    clipBelow(this.camera, level - 0.12);
    this.inverse.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(this.camera.projectionMatrix).multiply(this.camera.matrixWorldInverse).invert();
    const shown = hidden.map((o) => o.visible), info = renderer.info.render, calls = info.calls, triangles = info.triangles;
    const autoMatrix = scene.matrixWorldAutoUpdate;
    hidden.forEach((o) => { o.visible = false; });
    scene.matrixWorldAutoUpdate = false;
    try {
      renderer.setRenderTarget(this.target);
      renderer.state.buffers.depth.setMask(true);
      renderer.render(scene, this.camera);
      renderer.setRenderTarget(this.clean);
      this.quad.render(renderer);
    } finally {
      scene.matrixWorldAutoUpdate = autoMatrix;
      hidden.forEach((o, i) => { o.visible = shown[i]; });
      this.stats.calls = info.calls - calls;
      this.stats.triangles = info.triangles - triangles;
    }
  }

  dispose(): void { this.target.depthTexture?.dispose(); this.target.dispose(); this.clean.dispose(); (this.quad.material as THREE.Material).dispose(); this.quad.dispose(); }
}

/**
 * Je hladina vidět? Ptá se karty (occlusion query), kolik jejích pixelů prošlo v minulých snímcích, a v ulici, kde ji
 * zakrývají domy, se zrcadlový obraz vůbec nekreslí. Odpověď chodí o snímek až dva později.
 */
export class VisibleQuery {
  /** Výsledek přijde nejdřív o snímek později; do té doby platí, že vidět je, jinak by první snímky četly prázdné zrcadlo a vlny. */
  visible = true;
  private query: WebGLQuery | null = null;
  private readonly view = new THREE.Matrix4();
  private pending = false;
  private open = false;

  begin(gl: WebGL2RenderingContext): void {
    if (this.pending && gl.getQueryParameter(this.query!, gl.QUERY_RESULT_AVAILABLE)) {
      this.visible = !!gl.getQueryParameter(this.query!, gl.QUERY_RESULT);
      this.pending = false;
    }
    if (this.pending) return;
    this.query ??= gl.createQuery();
    if (!this.query) return;
    gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, this.query);
    this.open = true;
  }

  end(gl: WebGL2RenderingContext): void {
    if (!this.open) return;
    gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
    this.open = false;
    this.pending = true;
  }

  /** Střih kamery (skok přes 5 m nebo 20°): výsledek patří minulému záběru a zrcadlo by ukázalo odraz z jiného místa. */
  look(view: THREE.Matrix4): void {
    const a = this.view.elements, b = view.elements;
    const jump = Math.hypot(b[12] - a[12], b[13] - a[13], b[14] - a[14]), turn = a[8] * b[8] + a[9] * b[9] + a[10] * b[10];
    if (jump > 5 || turn < Math.cos(Math.PI / 9)) this.reset();
    this.view.copy(view);
  }

  /** zapomene starý výsledek i rozběhnutý dotaz */
  reset(): void {
    this.visible = true;
    this.pending = false;
  }
}
