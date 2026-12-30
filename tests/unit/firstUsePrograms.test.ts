import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { firstUsePrograms, stepFirstUseWhen } from '../../src/core/shaderWarmup';
import { prepareUltra, prepareUltraStatus, programsLinked, programsLinkedStatus, ultraRenderer } from '../../src/world/ultra/prepare';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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

/** vykreslovač s běžící hrou; každé přečtení programu stojí `cost` ms */
function runningGame(count: number, cost = 3) {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const programs = Array.from({ length: count }, () => ({ ready: true, isReady() { return this.ready; }, getUniforms: vi.fn(() => { now += cost; }) }));
  let lost = false;
  const renderer = { info: { programs }, getContext: () => ({ isContextLost: () => lost }) } as unknown as THREE.WebGLRenderer;
  stepFirstUseWhen(renderer, () => true);
  const reads = () => programs.map((p) => p.getUniforms.mock.calls.length);
  return { renderer, programs, reads, lose: () => { lost = true; } };
}

it('za běhu hry rozdělí hotové programy do kroků, žádný neztratí ani nepřečte dvakrát', () => {
  vi.useFakeTimers();
  const { renderer, reads } = runningGame(7);
  firstUsePrograms(renderer);
  expect(reads()).toEqual([1, 1, 0, 0, 0, 0, 0]);
  firstUsePrograms(renderer); // další volání uprostřed čtení
  expect(reads()).toEqual([1, 1, 1, 1, 0, 0, 0]);
  vi.advanceTimersByTime(10);
  expect(reads()).toEqual([1, 1, 1, 1, 1, 1, 0]);
  vi.advanceTimersByTime(100);
  expect(reads()).toEqual([1, 1, 1, 1, 1, 1, 1]);
});

it('jeden pomalý program nezastaví ostatní a přečte se po dokončení', () => {
  vi.useFakeTimers();
  const { renderer, programs, reads } = runningGame(4, 10);
  programs[0].ready = false;
  firstUsePrograms(renderer);
  vi.advanceTimersByTime(100);
  expect(reads()).toEqual([0, 1, 1, 1]);
  programs[0].ready = true;
  vi.advanceTimersByTime(10);
  expect(reads()).toEqual([1, 1, 1, 1]);
});

it('po 30 s zahodí jen nehotové programy, hotové dočte po krocích', () => {
  vi.useFakeTimers();
  const { renderer, programs, reads } = runningGame(5, 10);
  programs[4].ready = false;
  firstUsePrograms(renderer);
  vi.setSystemTime(Date.now() + 31_000); // karta na pozadí: časovač se opozdí
  vi.advanceTimersByTime(100);
  expect(reads()).toEqual([1, 1, 1, 1, 0]);
  programs[4].ready = true;
  vi.advanceTimersByTime(100);
  expect(reads()).toEqual([1, 1, 1, 1, 0]);
});

it('ztráta kontextu zruší i hotové programy čekající na krok', () => {
  vi.useFakeTimers();
  const { renderer, reads, lose } = runningGame(3, 10);
  firstUsePrograms(renderer);
  lose();
  vi.advanceTimersByTime(100);
  expect(reads()).toEqual([1, 0, 0]);
});

it('při načítání (hra neběží) přečte hotové programy vcelku', () => {
  const { renderer, reads } = runningGame(5, 10);
  stepFirstUseWhen(renderer, () => false);
  firstUsePrograms(renderer);
  expect(reads()).toEqual([1, 1, 1, 1, 1]);
});

/** jako `runningGame`, ale dotaz `isReady` stojí `cost` ms */
function slowChecks(count: number, cost = 1) {
  const game = runningGame(count, 0);
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const checks = game.programs.map((p) => vi.spyOn(p, 'isReady').mockImplementation(() => { now += cost; return p.ready; }));
  const asked = () => checks.reduce((x, c) => x + c.mock.calls.length, 0);
  return { ...game, asked };
}

it('krok počítá i dotazy isReady a postupně se zeptá na všechny programy', () => {
  vi.useFakeTimers();
  const { renderer, programs, reads, asked } = slowChecks(40);
  for (const p of programs) p.ready = false;
  firstUsePrograms(renderer);
  expect(asked()).toBe(4);
  vi.advanceTimersByTime(10);
  expect(asked()).toBe(8);
  programs[39].ready = true; // poslední ve frontě se dočká, i když ostatní zůstávají nehotové
  vi.advanceTimersByTime(90);
  expect(asked()).toBe(44);
  expect(reads()[39]).toBe(1);
});

it('po 30 s s drahými dotazy zahodí jen nehotové programy a skončí', () => {
  vi.useFakeTimers();
  const { renderer, programs, reads, asked } = slowChecks(20);
  for (const p of programs.slice(0, 10)) p.ready = false;
  firstUsePrograms(renderer);
  vi.setSystemTime(Date.now() + 31_000);
  vi.advanceTimersByTime(200);
  expect(reads()).toEqual([...Array(10).fill(0), ...Array(10).fill(1)]);
  const before = asked();
  vi.advanceTimersByTime(1000);
  expect(asked()).toBe(before);
});

it('40 programů s dotazem za 0,25 ms: krok se vejde do 4 ms, řada přijde na všechny a hotový se neztratí', () => {
  vi.useFakeTimers();
  const { renderer, programs, reads, asked } = slowChecks(40, 0.25);
  for (let i = 0; i < 40; i += 2) programs[i].ready = false;
  firstUsePrograms(renderer);
  expect(asked()).toBe(16);
  let before = asked();
  for (let step = 0; step < 10; step++) {
    vi.advanceTimersByTime(10);
    expect(asked() - before).toBeLessThanOrEqual(16);
    before = asked();
  }
  expect(reads()).toEqual(programs.map((_, i) => i % 2));
  for (const p of programs) p.ready = true;
  vi.advanceTimersByTime(100);
  expect(reads()).toEqual(Array(40).fill(1));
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
