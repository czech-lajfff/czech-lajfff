// Příprava podrobných postav předem: textury na kartu a překlad shaderů už pod načítací obrazovkou. Jinak je nahrává
// a překládá až snímek, ve kterém se postava poprvé ukáže (kůže 2048² přes 100 ms). Jen Ultra, obraz se nemění.
import * as THREE from 'three';
import { firstUsePrograms } from '../../core/shaderWarmup';
import { uploadBudget } from '../../core/uploadBudget';
import { bodyDims, makeBones } from '../../player/avatarRig';
import { uploadSteps } from '../../render/uploadSteps';
import { personFeatures } from '../features';
import { generatePerson, type DressWeather } from '../generator';
import { ARCHETYPES } from '../archetypes';
import { ultraOutfit } from './ultraLook';
import { hurryUp, paced } from './ultraPace';
import { UltraFigure, ultraTextures, type UltraLookInput } from './UltraFigure';
import type { ReadyContext } from './ultraReady';

/** nejvýš tolik vzorových lidí; vybírají se z tolika náhodných chodců */
const SAMPLES = 5, POOL = 80;

const lookOf = (seed: number, weather: DressWeather): UltraLookInput => {
  const { arch, scale, palette, wear } = generatePerson(seed, weather), { hair, face, cloth } = personFeatures(arch, scale, palette, wear);
  return { arch, hair, palette, swim: wear?.swim !== undefined, face, cloth, wear };
};
/** čím se postava liší pro grafickou kartu: textury a druhy materiálů (drdol má texturu culíku) */
function kinds(look: UltraLookInput): string[] {
  const o = ultraOutfit(look.arch, look.hair, look.palette, look.swim, look.wear), sex = o.female ? 'f' : 'm';
  return [`skin-${o.senior ? 'o' : ''}${sex}`, `hair-${o.hair === 'bun' ? 'ponytail' : o.hair}`, ...o.garments.map((g) => `${g}-${sex}`), ...(o.scarf ? ['scarf'] : []),
    ...((look.face?.beard ?? 0) > 0.5 ? ['beard'] : []), ...(look.face?.glasses ? ['glasses'] : [])];
}
/**
 * Několik lidí oblečených podle dnešního počasí, kteří dohromady potřebují co nejvíc různých textur a shaderů. Každý další
 * přidá nejvíc nového; kdo nic nepřidá, se nebere.
 */
export function sampleLooks(weather: DressWeather, count = SAMPLES): UltraLookInput[] {
  const pool = Array.from({ length: POOL }, (_, i) => lookOf(i * 7919 + 13, weather)).map((look) => ({ look, kinds: kinds(look) }));
  // vzácné druhy (jeden člověk z osmdesáti) počkají, až je někdo potřebuje
  const often = new Map<string, number>(), seen = new Set<string>(), out: UltraLookInput[] = [];
  for (const p of pool) for (const k of p.kinds) often.set(k, (often.get(k) ?? 0) + 1);
  // kůže a vlasy mají největší textury, vousy nejdražší shader
  const worth = (k: string) => (/^(skin|hair|beard)/.test(k) ? 3 : 1) + often.get(k)! / POOL;
  const gain = (p: { kinds: string[] }) => p.kinds.reduce((s, k) => s + (seen.has(k) || often.get(k)! < 3 ? 0 : worth(k)), 0);
  while (out.length < count) {
    const best = pool.reduce((a, b) => (gain(b) > gain(a) ? b : a));
    if (!gain(best)) break;
    best.kinds.forEach((k) => seen.add(k));
    out.push(best.look);
  }
  return out;
}

/** strana, kterou stínový průchod kreslí (WebGLShadowMap) */
const SHADOW_SIDE: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
/**
 * Programy stínového průchodu dílů s kostrou, které `warmupDepthPrograms` vynechává. Vlasy vlastní stínový materiál nemají:
 * three.js jim ho vyrobí až při kreslení, tady ho zastoupí stejný. Vrácené materiály drží hotové programy v paměti.
 */
function compileShadows(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene, figures: readonly UltraFigure[]): { done: Promise<unknown>; keep: THREE.Material[] } {
  const probe = new THREE.Scene(), keep: THREE.Material[] = [];
  for (const f of figures) f.group.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || !m.castShadow) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    let depth = m.customDepthMaterial as THREE.MeshDepthMaterial | undefined;
    if (!depth) keep.push(depth = new THREE.MeshDepthMaterial());
    depth.side = mat.shadowSide ?? SHADOW_SIDE[mat.side];
    depth.alphaMap = mat.alphaMap ?? null; depth.alphaTest = mat.alphaToCoverage ? 0.5 : mat.alphaTest; depth.map = mat.map ?? null;
    const p = new THREE.SkinnedMesh(m.geometry, depth);
    p.bind(m.skeleton, m.bindMatrix);
    p.receiveShadow = m.receiveShadow;
    probe.add(p);
  });
  const { fog } = scene, before = renderer.getRenderTarget(), target = new THREE.WebGLRenderTarget(1, 1);
  scene.fog = null;
  renderer.setRenderTarget(target);
  try { return { done: renderer.compileAsync(probe, camera, scene).finally(() => target.dispose()), keep }; } finally { renderer.setRenderTarget(before); scene.fog = fog; }
}

const nextFrame = () => new Promise<void>((go) => requestAnimationFrame((at) => { uploadBudget.frame(at); go(); }));
async function upload(renderer: THREE.WebGLRenderer, textures: readonly THREE.Texture[], alive: () => boolean): Promise<void> {
  const steps = uploadSteps(renderer, [], textures);
  try {
    for (;;) {
      await nextFrame();
      if (!alive()) return;
      const r = steps.next();
      if (r.done) return;
      if (r.value) await r.value;
    }
  } finally { steps.return(); }
}


export interface ReadyData { looks: UltraLookInput[]; textures: THREE.Texture[] }
/** vybere vzorové lidi a stáhne jejich těla a textury */
export async function loadReady(weather: DressWeather): Promise<ReadyData> {
  const looks = sampleLooks(weather), textures = new Set((await Promise.all(looks.map(ultraTextures))).flat());
  const size = (t: THREE.Texture) => (t.image as { width: number }).width;
  return { looks, textures: [...textures].sort((a, b) => size(b) - size(a)) };
}

/**
 * Nahraje textury a přeloží shadery. Hotové programy three.js smaže s posledním materiálem, který je používá: vzoroví lidé
 * proto zůstávají v paměti, dokud je `dispose` neuvolní, jen se nikdy nekreslí.
 */
export class ReadyPeople {
  private figures: UltraFigure[] = [];
  private keep: THREE.Material[] = [];
  private alive = true;
  readonly done: Promise<void>;

  constructor(private readonly ctx: ReadyContext, { looks, textures }: ReadyData) {
    this.done = Promise.all([upload(ctx.renderer, textures, () => this.alive), this.compile(looks)]).then(() => {});
  }

  private async compile(looks: readonly UltraLookInput[]): Promise<void> {
    const { renderer, camera, scene } = this.ctx, alive = () => this.alive;
    hurryUp(true);
    try {
      await Promise.all(looks.map(async (look) => {
        const dims = bodyDims(ARCHETYPES[look.arch].body);
        const f = await UltraFigure.create(look, makeBones(dims), look.palette.map((c) => new THREE.Color(c)), dims, alive);
        if (!f) return;
        this.figures.push(f);
        await paced(f.shadeSteps(), 0, () => !this.alive);
      }));
    } finally { hurryUp(false); }
    await this.ctx.ready();
    if (!this.alive) return;
    const jobs = this.figures.map((f) => renderer.compileAsync(f.group, camera, scene)), shadows = compileShadows(renderer, camera, scene, this.figures);
    this.keep.push(...shadows.keep);
    await Promise.all([...jobs, shadows.done]);
    if (this.alive) firstUsePrograms(renderer);
  }

  dispose(): void {
    this.alive = false;
    for (const f of this.figures.splice(0)) f.dispose();
    for (const m of this.keep.splice(0)) m.dispose();
  }
}
