import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const kod = readFileSync(new URL('../../web/web.js', import.meta.url), 'utf8');
const dobeh = () => new Promise((ok) => { setTimeout(ok, 0); });

/** Spustí web.js s náhradou DOM: jedno viditelné video, tlačítko pohybu a fetch, který dokončí až test. */
function stranka() {
  const posluchace = () => {
    const mapa = new Map();
    return { addEventListener: (typ, f) => mapa.set(typ, f), vysli: (typ, e = {}) => mapa.get(typ)?.(e) };
  };
  const trida = () => ({ add() {}, remove() {}, toggle() {} });
  const video = {
    ...posluchace(), dataset: { sirka: 'test' }, classList: trida(), children: [], paused: true, error: null,
    closest: () => null, canPlayType: () => 'probably', load() {}, removeAttribute() { delete this.src; },
    replaceChildren() { this.children = []; }, pause() { this.paused = true; }, async play() { this.paused = false; },
    set innerHTML(html) { this.children = [...html.matchAll(/type='([^']+)'/g)].map(([, type]) => ({ type })); },
  };
  const tlacitko = { ...posluchace(), dataset: {} }, stazeni = [], bloby = new Set();
  const document = {
    ...posluchace(), documentElement: { classList: trida() }, readyState: 'complete', hidden: false,
    querySelector: (q) => (q === '.pohyb' ? tlacitko : null), querySelectorAll: (q) => (q.startsWith('video') ? [video] : []),
  };
  let pruseciky;
  vm.runInNewContext(kod, {
    document, navigator: {}, AbortController, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    IntersectionObserver: class { constructor(f) { pruseciky = f; } observe() {} },
    URL: { createObjectURL: () => { bloby.add('blob:1'); return 'blob:1'; }, revokeObjectURL: (u) => bloby.delete(u) },
    fetch: (url, { signal } = {}) => new Promise((ok, chyba) => {
      signal?.addEventListener('abort', () => chyba(new Error('přerušeno')));
      stazeni.push({ url, signal, dokonci: () => ok({ ok: true, blob: async () => ({}) }) });
    }),
  });
  pruseciky([{ target: video, intersectionRatio: 1, isIntersecting: true }]);
  return {
    video, stazeni, bloby,
    selzou: () => video.vysli('error', { target: video.children.at(-1) }),
    prepni: () => tlacitko.vysli('click'),
    skryj: (ano) => { document.hidden = ano; document.vysli('visibilitychange'); },
  };
}

describe('náhradní přehrání videa na webu', () => {
  it('stáhne video až po selhání zdrojů a jen jednou', async () => {
    const s = stranka();
    expect(s.stazeni).toHaveLength(0);
    s.selzou();
    expect(s.stazeni.map((x) => x.url)).toEqual(['/video/test-h264.mp4']);
    s.stazeni[0].dokonci();
    await dobeh();
    expect(s.video.src).toBe('blob:1');
    s.video.error = {};
    s.video.vysli('error', { target: s.video });
    await dobeh();
    expect(s.stazeni).toHaveLength(1);
  });

  const zpusoby = [
    ['vypnutí pohybu', (s) => s.prepni(), (s) => s.prepni()],
    ['skrytí stránky', (s) => s.skryj(true), (s) => s.skryj(false)],
  ];
  it.each(zpusoby)('%s před chybou zdroje: stahuje se až po návratu', (_, pryc, zpet) => {
    const s = stranka();
    pryc(s);
    s.selzou();
    expect(s.stazeni).toHaveLength(0);
    zpet(s);
    expect(s.stazeni).toHaveLength(1);
  });

  it.each(zpusoby)('%s při stahování: přeruší ho a blob nevznikne', async (_, pryc, zpet) => {
    const s = stranka();
    s.selzou();
    pryc(s);
    expect(s.stazeni[0].signal?.aborted).toBe(true);
    s.stazeni[0].dokonci();
    await dobeh();
    expect(s.bloby.size).toBe(0);
    zpet(s);
    expect(s.stazeni).toHaveLength(2);
    s.stazeni[1].dokonci();
    await dobeh();
    expect(s.video.src).toBe('blob:1');
  });
});
