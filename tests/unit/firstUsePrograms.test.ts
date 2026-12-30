import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { firstUsePrograms } from '../../src/core/shaderWarmup';
import { prepareUltra, prepareUltraStatus, programsLinked, programsLinkedStatus, ultraRenderer } from '../../src/world/ultra/prepare';

afterEach(() => {
  vi.useRealTimers();
  ultraRenderer.current = null;
});

it('firstUsePrograms přeskočí nehotový program a po dokončení ho dočte', () => {
  vi.useFakeTimers();
  let readyB = false;
  const a = { isReady: () => true, getUniforms: vi.fn() };
  const b = { isReady: () => readyB, getUniforms: vi.fn() };
  const renderer = {
    info: { programs: [a, b] },
    getContext: () => ({ isContextLost: () => false }),
  } as unknown as THREE.WebGLRenderer;

  firstUsePrograms(renderer);
  expect(a.getUniforms).toHaveBeenCalledTimes(1);
  expect(b.getUniforms).not.toHaveBeenCalled();

  vi.advanceTimersByTime(20);
  expect(b.getUniforms).not.toHaveBeenCalled();

  readyB = true;
  vi.advanceTimersByTime(10);
  expect(b.getUniforms).toHaveBeenCalledTimes(1);

  // žádný další opakovaný dotaz na už dočtený program
  vi.advanceTimersByTime(100);
  expect(b.getUniforms).toHaveBeenCalledTimes(1);
});

it('firstUsePrograms bez isReady (bez KHR_parallel_shader_compile) zachová okamžité volání', () => {
  const plain = { getUniforms: vi.fn() };
  const renderer = {
    info: { programs: [plain] },
    getContext: () => ({ isContextLost: () => false }),
  } as unknown as THREE.WebGLRenderer;

  firstUsePrograms(renderer);
  expect(plain.getUniforms).toHaveBeenCalledTimes(1);
});

it('firstUsePrograms zastaví čekání při ztrátě kontextu nebo odstranění programu', () => {
  vi.useFakeTimers();
  let lost = false;
  const removed = { isReady: () => false, getUniforms: vi.fn() };
  const stayed = { isReady: () => false, getUniforms: vi.fn() };
  const info = { programs: [removed, stayed] };
  const renderer = {
    info,
    getContext: () => ({ isContextLost: () => lost }),
  } as unknown as THREE.WebGLRenderer;

  firstUsePrograms(renderer);
  info.programs = [stayed];
  vi.advanceTimersByTime(10);
  lost = true;
  vi.advanceTimersByTime(10);
  expect(removed.getUniforms).not.toHaveBeenCalled();
  expect(stayed.getUniforms).not.toHaveBeenCalled();
});

it('programsLinked nevolá LINK_STATUS na nehotovém programu, ale chybu hotového programu ohlásí', () => {
  const m = new THREE.Material();
  const getProgramParameter = vi.fn((p: { ok: boolean }) => p.ok);
  const makeRenderer = (program: { ok: boolean; isReady?: () => boolean }, lost = false) => ({
    getContext: () => ({ LINK_STATUS: 1, isContextLost: () => lost, getProgramParameter }),
    properties: { get: () => ({ programs: new Map([['a', { program, isReady: program.isReady }]]) }) },
  }) as unknown as THREE.WebGLRenderer;

  // nehotový: LINK_STATUS se nevolá a neověřený program se nesmí prohlásit za platný
  expect(programsLinked(makeRenderer({ ok: false, isReady: () => false }), [m])).toBe(false);
  expect(programsLinkedStatus(makeRenderer({ ok: false, isReady: () => false }), [m])).toBe('pending');
  expect(getProgramParameter).not.toHaveBeenCalled();

  // hotový s chybou linkování: hlásí false / failed
  expect(programsLinked(makeRenderer({ ok: false, isReady: () => true }), [m])).toBe(false);
  expect(programsLinkedStatus(makeRenderer({ ok: false, isReady: () => true }), [m])).toBe('failed');
  expect(getProgramParameter).toHaveBeenCalledTimes(2);

  // bez rozšíření (bez isReady): chování jako dřív
  expect(programsLinked(makeRenderer({ ok: false }), [m])).toBe(false);
  expect(getProgramParameter).toHaveBeenCalledTimes(3);
});

it('prepareUltra po vypršení 30s lhůty vrátí false / pending bez dotazu LINK_STATUS', async () => {
  vi.useFakeTimers();
  const stuck = { program: { name: 'day' }, isReady: () => false };
  const mat = new THREE.MeshStandardMaterial();
  const getProgramParameter = vi.fn(() => true);
  ultraRenderer.current = {
    compileAsync: vi.fn(async () => {}),
    getContext: () => ({ LINK_STATUS: 1, isContextLost: () => false, getProgramParameter }),
    properties: { get: () => ({ programs: new Map([['day', stuck]]) }) },
  } as unknown as THREE.WebGLRenderer;

  const scene = new THREE.Scene();
  const geo = new THREE.BufferGeometry();
  const done = prepareUltra(geo, [mat], scene);
  await vi.advanceTimersByTimeAsync(30_010);
  expect(await done).toBe(false);
  const status = prepareUltraStatus(geo, [mat], scene);
  await vi.advanceTimersByTimeAsync(30_010);
  expect(await status).toBe('pending');
  expect(getProgramParameter).not.toHaveBeenCalled();
  geo.dispose();
  mat.dispose();
});

it('prepareUltra počká i na denní variantu přepsanou v currentProgram a odhalí její chybu linkování', async () => {
  vi.useFakeTimers();
  let dayReady = false;
  const day = { program: { name: 'day' }, isReady: () => dayReady };
  const night = { program: { name: 'night' }, isReady: () => true };
  const mat = new THREE.MeshStandardMaterial();
  (mat as unknown as { defines: Record<string, string> }).defines = { NIGHT_VARIANT: '' };
  const getProgramParameter = vi.fn((p: { name: string }) => p.name !== 'day');
  const map = new Map<string, typeof day>();
  ultraRenderer.current = {
    compileAsync: vi.fn(async () => {
      if (!map.has('day')) map.set('day', day);
      else map.set('night', night);
    }),
    getContext: () => ({ LINK_STATUS: 1, isContextLost: () => false, getProgramParameter }),
    properties: { get: () => ({ programs: map }) },
  } as unknown as THREE.WebGLRenderer;

  const scene = new THREE.Scene();
  const geo = new THREE.BufferGeometry();
  const done = prepareUltra(geo, [mat], scene);
  await Promise.resolve();
  await Promise.resolve();
  expect(getProgramParameter).not.toHaveBeenCalled();

  dayReady = true;
  await vi.advanceTimersByTimeAsync(20);
  expect(await done).toBe(false);
  expect(getProgramParameter).toHaveBeenCalledWith(day.program, 1);
  geo.dispose();
  mat.dispose();
});
