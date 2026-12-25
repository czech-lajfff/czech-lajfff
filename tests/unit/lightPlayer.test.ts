import { readFileSync } from 'node:fs';
import { DirectionalLight, Frustum, type Group, Matrix4, Object3D, PerspectiveCamera, type SkinnedMesh, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { lightPlayer, releaseLightPlayer, setLightPlayer, setUltraPeople } from '../../src/people/ultra/ultraFlag';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { Avatar } from '../../src/player/Avatar';
import { avatarOpts } from '../../src/player/Player';
import { DEFAULT_LOOK } from '../../src/player/playerLook';
import { withTrait } from '../../src/player/playerTraits';

const loads = vi.fn();
/** kdo čeká na dokončení příští spuštěné přípravy podrobné postavy */
const prepared: (() => void)[] = [];
vi.mock('../../src/people/ultra/ultraAssets', async (original) => ({ ...await original<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
beforeAll(() => {
  const create = UltraFigure.create.bind(UltraFigure);
  vi.spyOn(UltraFigure, 'create').mockImplementation((...args) => {
    const waiting = prepared.splice(0), making = create(...args), done = () => { for (const go of waiting) go(); };
    making.then(done, done);
    return making;
  });
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) {
    loads(url);
    return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-'))}`)).buffer, '');
  });
});
/** oblečení, které zjednodušené sítě mají */
const SUMMER = { sleeves: 'short' } as const;
const made: Avatar[] = [];
const hero = (swap: 'now' | 'unseen', warm?: (o: Object3D) => Promise<unknown>) => { const a = new Avatar(avatarOpts({ ...DEFAULT_LOOK, ...SUMMER }), { swap, warm }); made.push(a); return a; };
const settle = () => new Promise((go) => setTimeout(go, 60));
/** Provede změnu a počká, až se podrobná postava, kterou změna spustila, připraví (nebo odmítne) a předá. Nezávisí na rychlosti stroje. */
async function built<T>(change: () => T): Promise<T> {
  const ready = new Promise<void>((go) => { prepared.push(go); }), out = change();
  await ready;
  await new Promise((go) => { setImmediate(go); }); // navazující kroky postavy (mikroúlohy)
  return out;
}
/** Kreslí se jen jednoduchá postava? Samotnou `detailed` do `expect` nedávej, její výpis při pádu trvá desítky sekund. */
const simple = (a: Avatar) => a.detailed === null;
const shown = (a: Avatar) => a.root.getObjectByName('avatar-ultra') as Group | undefined;
afterEach(() => { for (const a of made.splice(0)) a.dispose(); setLightPlayer(false); setUltraPeople(false); });
afterAll(() => vi.restoreAllMocks());

/** nakreslí se síť v obraze (i s nejdelším zoomem) a ve stínové mapě? Podle skutečných záběrů kamery a Slunce, na pořadí dotazů nezáleží. */
function drawn(m: SkinnedMesh): { shadow: boolean; view: boolean } {
  m.updateWorldMatrix(true, false);
  const sun = new DirectionalLight(); sun.position.set(30, 20, 10); sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); sun.shadow.camera.far = 100;
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.updateMatrices(sun);
  const seen = (f: Frustum) => !m.frustumCulled || m.intersectsFrustum(f);
  const views = [60, 5].map((fov) => {
    const cam = new PerspectiveCamera(fov, 1, 0.1, 50); cam.position.set(0, 1, 6); cam.updateMatrixWorld();
    // dotaz na `castShadow` mimo stínový průchod nesmí síť v obraze ukázat
    return m.layers.test(cam.layers) && m.castShadow && seen(new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)));
  });
  expect(views[0]).toBe(views[1]);
  return { shadow: m.layers.test(new PerspectiveCamera().layers) && m.castShadow && seen(sun.shadow.getFrustum()), view: views[0] };
}

describe('podrobná postava jen pro hráče', () => {
  it('bez přepínače se nic nestahuje ani nemění', async () => {
    setLightPlayer(true, false); releaseLightPlayer();
    const a = hero('now');
    await settle();
    expect(lightPlayer()).toBe(false); expect(simple(a)).toBe(true); expect(loads).not.toHaveBeenCalled(); expect(UltraFigure.create).not.toHaveBeenCalled();
    expect(drawn(a.mesh)).toEqual({ shadow: true, view: true });
  });

  it('ostatní postavy zůstávají jednoduché', async () => {
    setLightPlayer(true, true);
    const other = new Avatar(); made.push(other);
    await settle();
    expect(lightPlayer()).toBe(true); expect(simple(other)).toBe(true);
  });

  it('ve městě čeká na chvíli v klidu, stín vrhá dál jednoduchá síť a po vypnutí je vše jako dřív', async () => {
    setLightPlayer(true, true);
    const move = (s: number, speed: number) => { for (let t = 0; t < s; t += 0.1) a.animate(0.1, speed); };
    const a = await built(() => hero('unseen'));
    expect(loads).toHaveBeenCalled();
    move(3, 3);
    expect(simple(a)).toBe(true);
    move(1, 0); expect(simple(a)).toBe(true);
    move(1, 0); expect(simple(a)).toBe(false);
    const figure = shown(a)!, casting: string[] = [];
    figure.traverse((o) => { if (o.castShadow) casting.push(o.name); });
    expect(casting).toEqual([]);
    for (let i = 0; i < 3; i++) expect(drawn(a.mesh)).toEqual({ shadow: true, view: false });
    setLightPlayer(false);
    expect(simple(a)).toBe(true); expect(shown(a)).toBeUndefined();
    expect(drawn(a.mesh)).toEqual({ shadow: true, view: true });
    expect(Object.getOwnPropertyDescriptor(a.mesh, 'castShadow')).toMatchObject({ value: true, writable: true });
  });

  it('z očí hráče se vymění hned, i za chůze', async () => {
    setLightPlayer(true, true);
    const a = await built(() => { const b = hero('unseen'); b.firstPerson = true; return b; });
    a.animate(0.1, 3); expect(simple(a)).toBe(false);
  });

  it('postava, která se nestihla ukázat, se uvolní', async () => {
    setLightPlayer(true, true);
    let go = () => {}, group: Object3D | null = null;
    const a = await built(() => hero('now', (o) => { group = o; return new Promise<void>((r) => { go = r; }); }));
    expect(group).not.toBeNull();
    let freed = 0;
    group!.traverse((o) => { const m = (o as SkinnedMesh).material; if (m && !Array.isArray(m)) m.addEventListener('dispose', () => freed++); });
    a.dispose(); go();
    await settle();
    expect(freed).toBeGreaterThan(0); expect(simple(a)).toBe(true);
  });

  it('mimo Ultra se stahují jen zjednodušené sítě, stavba těla platí a podoba bez dílů spadne na jednoduchou postavu', async () => {
    setLightPlayer(true, true); // `loads` se nemaže: co stáhl dřívější test, je v mezipaměti a znovu by se neozvalo
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = await built(() => hero('now')), width = () => { const g = (shown(a)!.getObjectByName('ultra-tee') as SkinnedMesh).geometry; g.computeBoundingBox(); return g.boundingBox!.max.z - g.boundingBox!.min.z; };
    expect(simple(a)).toBe(false); expect(a.plain).toBe(false);
    const first = a.detailed, before = width();
    await built(() => a.setLook(avatarOpts({ ...DEFAULT_LOOK, ...SUMMER, traits: withTrait(undefined, 'build', 10) })));
    expect(a.detailed === first).toBe(false);
    expect(width()).toBeGreaterThan(before + 0.02);
    await built(() => a.setLook(avatarOpts({ ...DEFAULT_LOOK, sleeves: 'long' })));
    expect(a.plain).toBe(true);
    expect(simple(a)).toBe(true); expect(drawn(a.mesh)).toEqual({ shadow: true, view: true });
    await built(() => a.setLook(avatarOpts({ ...DEFAULT_LOOK, ...SUMMER })));
    expect(simple(a)).toBe(false);
    expect(a.plain).toBe(false);
    expect(loads.mock.calls.every(([url]) => String(url).includes('people-light/'))).toBe(true);
    expect(warn).not.toHaveBeenCalled(); warn.mockRestore();
  });

  // až za kontrolami mimo Ultra: jednou stažené plné tělo je v mezipaměti a jeho nežádoucí stažení by už nebylo vidět
  describe('s plným tělem', () => {
    beforeAll(async () => {
      setUltraPeople(true);
      const a = await built(() => hero('now'));
      expect(simple(a)).toBe(false);
      made.splice(0); a.dispose(); setUltraPeople(false);
    });

    it('v Ultra má přednost plná postava s vlastním stínem', async () => {
      setLightPlayer(true, true);
      const a = await built(() => hero('now')), light = a.detailed;
      expect(light === null).toBe(false);
      await built(() => { setUltraPeople(true); expect(lightPlayer()).toBe(false); });
      expect(simple(a)).toBe(false); expect(a.detailed === light).toBe(false);
      expect(drawn(a.mesh)).toEqual({ shadow: false, view: false });
      let casts = 0; shown(a)!.traverse((o) => { if (o.castShadow) casts++; });
      expect(casts).toBeGreaterThan(0);
    });
  });
});
