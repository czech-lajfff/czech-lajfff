import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';
import { AutoQuality } from '../../src/core/autoQuality';
import { readAutoMemory, writeAutoMemory } from '../../src/core/autoMemory';
import { QUALITY_PRESETS, type GraphicsSettings } from '../../src/settings/Settings';

afterEach(() => { vi.unstubAllGlobals(); });

/** Základ, kde jediným účinným stupněm je č. 4 (chodci 1 → 0,5), stejně jako v podkladu revize Auta. */
const onlyPedStepBase: GraphicsSettings = {
  ...QUALITY_PRESETS.low,
  pedDensity: 1,
  trafficCars: 20,
  particles: 0.5,
  drawDistance: 1200,
  treeDensity: 0.75,
  pixelRatio: 0.5,
  shadows: false,
  houseEconomy: true,
};

/** Přidá jedno zadané okno po `frames` snímcích (ms). */
function pushWindow(q: AutoQuality, ms: number, count: number, cpu: number, base: GraphicsSettings, outdoors = true): boolean {
  let changed = false;
  for (let i = 0; i < count; i++) if (q.add(ms, cpu, base, 2, outdoors)) changed = true;
  return changed;
}

describe('auto-stabilita (4 body z revize dávky 122)', () => {
  it('1. interiér a metro nezvyšují ani nepočítají economy, neubírají a změna scény nuluje série', () => {
    const data = new Map<string, string>();
    const localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
    vi.stubGlobal('window', { localStorage, devicePixelRatio: 2 });
    vi.stubGlobal('document', { hidden: false });

    // 1a) S uloženým posledním účinným stupněm 4 v levném interiéru/metru se nesmí vrátit.
    const q = new AutoQuality();
    q.restore([4]);
    writeAutoMemory(localStorage, { machine: 'm', taken: [4], economy: true, good: 0 });
    const game = Object.assign(Object.create(Game.prototype), {
      settings: { ...onlyPedStepBase, autoQuality: true },
      autoLight: true,
      autoCounted: false,
      autoQuality: q,
      autoMemory: readAutoMemory(localStorage, 'm'),
      autoHeld: 0,
      autoBuild: 0,
      autoWait: 0,
      autoFrom: { x: 0, z: 0 },
      player: { pos: { x: 0, z: 0 } },
      world: { lodPending: 0 },
      view: { preparing: false },
      started: true,
      fading: false,
      fullForPhoto: false,
      strained: false,
      lastCpu: 8,
      autoScene: 'interior',
      lastAutoScene: null,
      pauseMenu: { open: false },
      settingsMenu: { open: false },
      lookMenu: { open: false },
      photoMode: { active: false },
      applyGraphics() {},
      god: { onSettingsChanged() {} },
    }) as Game;
    Object.defineProperty(game, 'autoBase', { value: onlyPedStepBase, configurable: true });
    Object.defineProperty(game, 'autoEconomy', { value: true, configurable: true });
    Object.defineProperty(game, 'photographing', { value: false, configurable: true });

    // 3 přechodová + 15 rychlých oken po 20 ms v interiéru: nesmí vrátit stupeň 4 ani zapsat removal.
    for (let w = 0; w < 18; w++) {
      for (let i = 0; i < 50; i++) game['adaptQuality'](20);
    }
    expect(q.taken).toEqual([4]);
    expect(readAutoMemory(localStorage, 'm').taken).toEqual([4]);

    // Stejně v metru při prázdných taken nesmí započítat economy (good zůstává 0).
    q.restore([]);
    (game as unknown as { autoScene: string }).autoScene = 'metro';
    for (let w = 0; w < 70; w++) {
      for (let i = 0; i < 50; i++) game['adaptQuality'](20);
    }
    expect(q.spare).toBe(false);
    expect(readAutoMemory(localStorage, 'm').good).toBe(0);

    // 1b) Změna scény (město -> interiér -> město) vynuluje nasbíranou sérii i rozpracované okno.
    q.restore([4]);
    (game as unknown as { autoScene: string; lastAutoScene: string }).autoScene = 'city';
    (game as unknown as { lastAutoScene: string }).lastAutoScene = 'city';
    // 3 settle + 8 rychlých venku -> ještě [4].
    for (let w = 0; w < 3 + 8; w++) {
      for (let i = 0; i < 50; i++) game['adaptQuality'](20);
    }
    expect(q.taken).toEqual([4]);
    // Rozpracované okno + přechod do interiéru a zpět ven: série 8 rychlých oken se nesmí přenést.
    game['adaptQuality'](20);
    (game as unknown as { autoScene: string }).autoScene = 'interior';
    game['adaptQuality'](20);
    (game as unknown as { autoScene: string }).autoScene = 'city';
    for (let w = 0; w < 2; w++) {
      for (let i = 0; i < 50; i++) game['adaptQuality'](20);
    }
    expect(q.taken).toEqual([4]);

    // 1c) Ani drahý interiér venkovní kvalitu neubírá.
    const qDrop = new AutoQuality();
    (game as unknown as { autoQuality: AutoQuality; autoScene: string; lastCpu: number }).autoQuality = qDrop;
    (game as unknown as { autoScene: string }).autoScene = 'interior';
    (game as unknown as { lastCpu: number }).lastCpu = 30;
    for (let w = 0; w < 5; w++) {
      for (let i = 0; i < 25; i++) game['adaptQuality'](40);
    }
    expect(qDrop.taken).toEqual([]);
  });

  it('2. stupeň, který se po vrácení dvakrát neudržel (i pozdně po 15 oknech), se v téže relaci už nevrací', () => {
    const q = new AutoQuality();
    q.restore([4]);

    // 3 settle okna
    for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase);

    // 1. vrácení po 10 rychlých oknech, pád až v 16. okně po zvýšení (> PROBATION = 15)
    for (let w = 0; w < 10; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase);
    expect(q.taken).toEqual([]);
    for (let w = 0; w < 3 + 15; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase);
    pushWindow(q, 125, 8, 30, onlyPedStepBase);
    expect(q.taken).toEqual([4]);

    // 2. vrácení po 3 settle + 10 rychlých (backoff zůstal 1), pád opět až v 16. okně
    for (let w = 0; w < 3 + 10; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase);
    expect(q.taken).toEqual([]);
    for (let w = 0; w < 3 + 15; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase);
    pushWindow(q, 125, 8, 30, onlyPedStepBase);
    expect(q.taken).toEqual([4]);

    // Po 2 neúspěších už se v téže relaci nesmí vrátit ani po 200 rychlých oknech.
    for (let w = 0; w < 200; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase);
    expect(q.taken).toEqual([4]);

    // Po novém spuštění (nový AutoQuality + restore) se pokus znovu povolí.
    const fresh = new AutoQuality();
    fresh.restore([4]);
    for (let w = 0; w < 3 + 10; w++) pushWindow(fresh, 20, 50, 8, onlyPedStepBase);
    expect(fresh.taken).toEqual([]);
  });

  it('3. okno 7×16 + 888 ms se nepočítá jako rychlé pro zvýšení ani rezervu, ale samo neubírá', () => {
    const spiky = (q: AutoQuality, base: GraphicsSettings) => {
      for (let i = 0; i < 7; i++) expect(q.add(16, 8, base)).toBe(false);
      expect(q.add(888, 8, base)).toBe(false);
    };

    // Nevrací škrtnutý stupeň ani po 30 oknech 7×16 + 888 ms (průměr 125 ms) a neubírá.
    const qRaise = new AutoQuality();
    qRaise.restore([4]);
    for (let w = 0; w < 30; w++) spiky(qRaise, onlyPedStepBase);
    expect(qRaise.taken).toEqual([4]);

    // Nesbírá rezervu (spare) ani po 70 oknech 7×16 + 888 ms.
    const qSpare = new AutoQuality();
    for (let w = 0; w < 70; w++) spiky(qSpare, QUALITY_PRESETS.ultra);
    expect(qSpare.spare).toBe(false);
    expect(qSpare.level).toBe(0);
  });

  it('4. vzorek po nevykresleném čekacím snímku (preparingStreet) se vyřadí jako u velké mapy', () => {
    const q = new AutoQuality();
    q.restore([4]);
    const hold = vi.spyOn(q, 'hold');
    const add = vi.spyOn(q, 'add');

    const game = Object.assign(Object.create(Game.prototype), {
      covered: false,
      waitingStreet: false,
      manualFrames: false,
      lastFrameAt: 1,
      lastCpu: 8,
      lastCallbackAt: 0,
      framePeriod: 16.7,
      autoQuality: q,
      syncDeviceRatio() {},
      resolution: { hold() {} },
      telemetry: { frames: { push() {} } },
      perfPrompt: { observe() {} },
      fps: { frame() {} },
      adaptResolution() {},
      adaptQuality: (ms: number) => q.add(ms, 8, onlyPedStepBase),
      started: true,
      director: null,
      settings: { ...onlyPedStepBase, autoQuality: true },
      view: { ultra: null },
      startGuard: null,
      arrivalUntil: 0,
      syncTouch() {},
      loretaBells: {},
      floodScenario: { active: true },
      god: { frame: () => false },
      photoMode: { active: false },
      pauseMenu: { open: false },
      settingsMenu: { open: false },
      lookMenu: { open: false },
      vehicles: { setGuestView() {} },
      input: { pressed: () => false, discardLook() {}, endFrame() {} },
      peds: { chat: { hide() {} } },
      offerKeys: { e: false, f: false },
      preparingStreet: () => true,
      interiors: {}, metro: {}, player: { pos: { x: 0, z: 0 } }, landmarks: { placeNear() {} },
    }) as unknown as Game;

    // 1. snímek: preparingStreet vrátí true (nevykreslí se)
    game['frame'](100, 0.016);
    expect(add).toHaveBeenCalledTimes(1); // první volání měří předchozí snímek (před čekáním)

    // 2. snímek: vzorek po čekacím snímku se musí vyřadit (hold, bez volání add)
    game['frame'](2000, 0.016);
    expect(hold).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('5. (Revize 1) po dvou neúspěších se stupeň znovu povolí po 300 souvislých rychlých oknech, pak ×2 až do 1200', () => {
    const base: GraphicsSettings = { ...onlyPedStepBase, drawDistance: 1700 };
    const q = new AutoQuality();
    q.restore([7, 4]);

    // Přesná posloupnost Revize kódu:
    // 13 oken (3 settle + 10 rychlých) -> vrátí se 4 -> [7]
    for (let w = 0; w < 13; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7]);
    // 3 přechodová + 1 pomalé (8×125 ms, CPU 30) -> [7, 4] (1. neúspěch kroku 4)
    for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, base);
    pushWindow(q, 125, 8, 30, base);
    expect(q.taken).toEqual([7, 4]);
    // 23 rychlých (3 settle + 20 s backoffem 2) -> vrátí se 4 -> [7]
    for (let w = 0; w < 23; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7]);
    // 4 pomalá -> [7, 4] (2. neúspěch kroku 4)
    for (let w = 0; w < 4; w++) pushWindow(q, 125, 8, 30, base);
    expect(q.taken).toEqual([7, 4]);

    // Pomalé/zásekové okno uprostřed řady ji přeruší (7×16 + 888 ms má neosekaný průměr 125 ms).
    for (let w = 0; w < 3 + 200; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);
    for (let i = 0; i < 7; i++) q.add(16, 8, base);
    q.add(888, 8, base);
    for (let w = 0; w < 299; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);

    // 300. souvislé rychlé okno -> stupeň 4 se vrátí (pořadí zásobníku zůstává zachované)!
    pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7]);

    // 3. neúspěch -> čekání se zdvojnásobí na 600 souvislých rychlých oken
    for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, base);
    pushWindow(q, 125, 8, 30, base);
    expect(q.taken).toEqual([7, 4]);
    for (let w = 0; w < 3 + 599; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);
    pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7]);

    // 4. neúspěch -> zdvojnásobení na 1200 oken (strop)
    for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, base);
    pushWindow(q, 125, 8, 30, base);
    expect(q.taken).toEqual([7, 4]);
    for (let w = 0; w < 3 + 1199; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);
    pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7]);

    // 5. neúspěch -> strop zůstává na 1200 (ne 2400)
    for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, base);
    pushWindow(q, 125, 8, 30, base);
    expect(q.taken).toEqual([7, 4]);
    for (let w = 0; w < 3 + 1199; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);
    pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7]);
  });

  it('6. (Revize 2) městský pokus o vrácení kroku 4 přežije sceneChanged() a selže po venkovním pomalém okně', () => {
    const q = new AutoQuality();
    q.restore([4]);

    const cycleViaInterior = () => {
      for (let w = 0; w < 13; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase, true);
      expect(q.taken).toEqual([]);
      // Přechod do interiéru -> 1 rychlé okno -> zpět ven
      q.sceneChanged();
      pushWindow(q, 20, 50, 8, onlyPedStepBase, false);
      q.sceneChanged();
      // 3 přechodová + 1 pomalé městské okno 8×125 ms
      for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase, true);
      pushWindow(q, 125, 8, 30, onlyPedStepBase, true);
      expect(q.taken).toEqual([4]);
    };

    // 1. selhání přes interiér -> zvýší backoff na 2, takže 13 oken už podruhé nestačí!
    cycleViaInterior();
    for (let w = 0; w < 13; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase, true);
    expect(q.taken).toEqual([4]);
    // Doplnit zbývajících 10 oken (celkem 3 settle + 20 rychlých) -> 2. vrácení
    for (let w = 0; w < 10; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase, true);
    expect(q.taken).toEqual([]);
    q.sceneChanged();
    pushWindow(q, 20, 50, 8, onlyPedStepBase, false);
    q.sceneChanged();
    for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase, true);
    pushWindow(q, 125, 8, 30, onlyPedStepBase, true);
    expect(q.taken).toEqual([4]);

    // Po 2 selháních přes interiér musí čekat 300 souvislých rychlých oken (na 200 ještě nevrátí).
    for (let w = 0; w < 3 + 299; w++) pushWindow(q, 20, 50, 8, onlyPedStepBase, true);
    expect(q.taken).toEqual([4]);
    pushWindow(q, 20, 50, 8, onlyPedStepBase, true);
    expect(q.taken).toEqual([]);
  });

  it('7. (Revize 3) pauza (interrupt) i 6s spánek (wake) nulují cooloffRun, ale drží počty selhání a identitu pokusu', () => {
    const base: GraphicsSettings = { ...onlyPedStepBase, drawDistance: 1700 };
    const q = new AutoQuality();
    q.restore([7, 4]);

    // 2 neúspěchy kroku 4 -> potřebuje 300 souvislých rychlých oken
    for (let w = 0; w < 13; w++) pushWindow(q, 20, 50, 8, base);
    for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, base);
    pushWindow(q, 125, 8, 30, base);
    for (let w = 0; w < 23; w++) pushWindow(q, 20, 50, 8, base);
    for (let w = 0; w < 4; w++) pushWindow(q, 125, 8, 30, base);
    expect(q.taken).toEqual([7, 4]);

    // 299 rychlých oken + pauza (interrupt) + 1 rychlé -> nesmí vrátit!
    for (let w = 0; w < 3 + 299; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);
    q.interrupt();
    pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);

    // 299 rychlých oken + 6s spánek (wake) + 8 settle + 1 rychlé -> nesmí vrátit!
    for (let w = 0; w < 298; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);
    q.add(6000, 8, base);
    for (let w = 0; w < 8 + 1; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);

    // Teprve po celých dalších 299 rychlých oknech (celkem 300 po spánku) se vrátí.
    for (let w = 0; w < 298; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);
    pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7]);

    // A identita pokusu (lastRaised/sinceRaise) přežije i pauzu (interrupt).
    q.interrupt();
    for (let w = 0; w < 3; w++) pushWindow(q, 20, 50, 8, base);
    pushWindow(q, 125, 8, 30, base);
    expect(q.taken).toEqual([7, 4]);
    // 3. neúspěch musí znamenat 600 (ne 300!) oken.
    for (let w = 0; w < 3 + 599; w++) pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7, 4]);
    pushWindow(q, 20, 50, 8, base);
    expect(q.taken).toEqual([7]);
  });
});

describe('dlouhé snímky (Revize Auta, c37f5e0e19)', () => {
  const ultra = QUALITY_PRESETS.ultra;
  const feed = (q: AutoQuality, ms: number, count: number): void => { for (let i = 0; i < count; i++) q.add(ms, 20, ultra); };

  it('48 snímků po 1 250 ms v řadě ubere víc stupňů a nakonec ohlásí dno', () => {
    const q = new AutoQuality();
    q.reset();
    // dva snímky řady se ignorují, tři okna se po zapnutí neměří; šestý ubere dva stupně naráz (7,5 s)
    feed(q, 1250, 6);
    expect(q.level).toBeGreaterThanOrEqual(2);
    feed(q, 1250, 42);
    expect(q.level).toBeGreaterThanOrEqual(9);
    feed(q, 1250, 200);
    expect(q.stuck).toBe(true);
  });

  it('ojedinělý zásek 3 s ani dva po sobě nic neuberou', () => {
    const q = new AutoQuality();
    q.reset();
    for (let cycle = 0; cycle < 5; cycle++) {
      feed(q, 16, 400);
      feed(q, 3000, cycle % 2 ? 2 : 1);
    }
    expect(q.level).toBe(0);
  });

  it('po návratu na kartu neměří dlouhý snímek ani uspání', () => {
    const q = new AutoQuality();
    q.reset();
    feed(q, 16, 400);
    q.add(600_000, 20, ultra);
    feed(q, 1250, 9);
    expect(q.level).toBe(0);
    q.wake();
    feed(q, 1250, 9);
    expect(q.level).toBe(0);
    feed(q, 16, 1000);
    expect(q.level).toBe(0);
  });

  it('přerušení řady (hold) a střídání 900 a 1 100 ms: řada se počítá jen souvislá', () => {
    const q = new AutoQuality();
    q.reset();
    for (let i = 0; i < 20; i++) { feed(q, 1250, 2); q.hold(); }
    expect(q.level).toBe(0);
    for (let i = 0; i < 20; i++) { feed(q, 900, 1); feed(q, 1100, 1); }
    expect(q.level).toBeGreaterThan(0);
  });
});
