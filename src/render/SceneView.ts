// Jediné místo, kudy hra kreslí hlavní pohled: přímo na plátno, v Ultra přes řetězec efektů (docs/ULTRA.md).
import type { Camera, Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { loadLate } from '../core/loadLate';
import type { UltraPart } from '../settings/graphicsParts';
import type { UltraPipeline } from './UltraPipeline';
import type { UltraWorld, UltraWorldContext } from './UltraWorld';

export class SceneView {
  private wanted = false;
  private pipeline: UltraPipeline | null = null;
  private world: UltraWorld | null = null;
  /** řetězec kreslí až po přípravě shaderů pro HDR cíl; do té doby se kreslí přímo */
  private live = false;
  private off: readonly UltraPart[] = [];
  private titleDepth = 0;
  private pending: Promise<void> = Promise.resolve();
  /** právě běží celoobrazovkové průchody (Game podle toho nepřepíše počty stínového průchodu) */
  composing = false;

  constructor(private renderer: WebGLRenderer) {
    // Klíč programu závisí na cíli kreslení (tone mapping a barevný prostor). V Ultra proto všechny předkompilace
    // hlavního pohledu musí proběhnout pro HDR cíl, jinak by se shadery překládaly až při prvním vykreslení.
    const compile = renderer.compile.bind(renderer);
    renderer.compile = (scene, camera, targetScene) => {
      if (!this.pipeline || renderer.getRenderTarget()) return compile(scene, camera, targetScene);
      renderer.setRenderTarget(this.pipeline.sceneTarget);
      try { return compile(scene, camera, targetScene); } finally { renderer.setRenderTarget(null); }
    };
  }

  /** kreslí se právě přes řetězec Ultra */
  get ultra(): boolean { return this.live; }
  /** řetězec se teprve načítá; po neúspěchu už ne */
  get preparing(): boolean { return this.wanted && !this.live; }
  /** popis průchodů a velikostí cílů pro ladění; mimo Ultra null */
  get info(): ReturnType<UltraPipeline['describe']> | null { return this.live ? this.pipeline!.describe() : null; }
  /** počká, až je řetězec načtený a připravený */
  get ready(): Promise<void> { return this.pending; }
  /** kaskádová světla Ultry, která musí zůstat viditelná i na úvodní obrazovce */
  get cascadeLights(): readonly Object3D[] { return this.world?.shadows.lights ?? []; }

  /** pozastaví kaskádové stíny během úvodní obrazovky bez změny počtu světel v klíči programů */
  setTitleLayers(on: boolean): void {
    this.titleDepth = Math.max(0, this.titleDepth + (on ? 1 : -1));
    this.world?.setTitleLayers(this.titleDepth > 0);
  }

  /** shadery města se nejdřív přeloží pro HDR cíl a s odlesky, teprve pak se obraz přepne */
  setUltra(on: boolean, context: () => UltraWorldContext, off: readonly UltraPart[] = []): void {
    this.off = off;
    this.pipeline?.setParts(off);
    this.world?.setParts(off);
    if (on === this.wanted) return;
    this.wanted = on;
    const attempt = ++this.attempt;
    if (!on) {
      this.stop();
      return;
    }
    this.pending = this.start(context(), attempt);
  }

  private stop(): void {
    this.live = false;
    this.world?.dispose();
    this.pipeline?.dispose();
    this.world = this.pipeline = null;
  }

  /** pořadí přepnutí: pozdě dokončený nebo selhaný starý pokus nesmí zasáhnout do novějšího */
  private attempt = 0;

  private async start(context: UltraWorldContext, attempt: number): Promise<void> {
    try {
      const [{ UltraPipeline }, { UltraWorld }] = await Promise.all([
        loadLate(() => import('./UltraPipeline')), loadLate(() => import('./UltraWorld')),
      ]);
      if (attempt !== this.attempt || !this.wanted || this.pipeline) return;
      const pipeline = this.pipeline = new UltraPipeline(this.renderer, this.off);
      const world = this.world = new UltraWorld(this.renderer, context);
      world.setTitleLayers(this.titleDepth > 0);
      world.setParts(this.off);
      await world.prepare().catch(() => {});
      // hráč mohl Ultra mezitím vypnout
      if (this.pipeline !== pipeline) return;
      world.enable();
      this.live = true;
    } catch (error) {
      if (attempt !== this.attempt) return;
      // Bez modulu se hraje dál s běžným obrazem; příští přepnutí na Ultra to zkusí znovu.
      this.wanted = false;
      this.stop();
      console.warn('Efekty Ultra se nepodařilo načíst.', error);
    }
  }

  /** 0 = den, 1 = noc (`Game.applyViewLighting`) */
  night = 0;

  /** zrcadlí teď něco venku (mokrá zem, led)? Nový lesklý povrch, který zapisuje zápornou alfu, sem musí přibýt (docs/ULTRA.md). */
  reflective: () => boolean = () => true;

  render(scene: Scene, camera: Camera): void {
    if (!this.live) { this.renderer.render(scene, camera); return; }
    this.world!.update();
    this.pipeline!.night = this.night;
    this.pipeline!.sky = scene.environment;
    this.pipeline!.reflective = this.reflective();
    const restore = scene.environment ? this.world!.light() : null;
    this.pipeline!.air = scene.environment ? this.world!.air() : null;
    this.pipeline!.ambient = scene.environment ? this.world!.ambient : (scene.userData.ambient as number | undefined) ?? 0;
    this.pipeline!.time = performance.now() / 1000 % 1000;
    try { this.pipeline!.renderScene(scene, camera); } finally { restore?.(); }
    this.composing = true;
    try { this.pipeline!.compose(camera as PerspectiveCamera); } finally { this.composing = false; }
  }
}
