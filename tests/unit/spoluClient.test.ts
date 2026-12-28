import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { inviteLink, keepOwnRoom, newKey, readInvite, serverUrl, soloHref } from '../../src/multiplayer/address';
import { walkTogether } from '../../src/multiplayer/client';
import { ServerClock } from '../../src/multiplayer/clock';
import { GroupApp, type GroupView } from '../../src/multiplayer/phoneApp';
import { GameTime } from '../../src/core/GameTime';
import { Phone } from '../../src/ui/Phone';
import { PauseMenu } from '../../src/ui/Menus';
import { BODIES, FLAG, POSES, VEHICLES, localState, type LocalPlayer, type LocalVehicle } from '../../src/multiplayer/localState';
import { F } from '../../src/multiplayer/protocol.mjs';
import { cs, en } from '../../src/multiplayer/strings';
import { RemotePerson, remoteVehicle } from '../../src/multiplayer/RemotePerson';
import type { RealWeather } from '../../src/city/realWeather';
import { CAR_BODIES } from '../../src/vehicles/carSpecs';

const player = (o: Partial<LocalPlayer> = {}): LocalPlayer => ({
  pos: { x: 12.345, y: 3, z: -7 }, heading: -Math.PI / 2, speed: 1.4, mode: 'foot', swimming: false, skating: false, onGround: true, moveState: 'walk', ...o,
});
const car: LocalVehicle = {
  kind: 'car', carSpec: { body: 'suv' }, pos: { x: 1, y: 2, z: 3 }, heading: 0, speed: -2, pitch: 0.01, lean: -0.02, steerAngle: 0.3,
  braking: true, blink: -1, raft: false, kneeling: false, damage: { hazards: false }, paint: { getHex: () => 0x123456 },
};

describe('převod hráče na stav protokolu', () => {
  it('pěší: poloha v cm, směr v dílcích a póza', () => {
    const s = localState(player(), null, true, false);
    expect([s[F.x], s[F.y], s[F.z], s[F.heading], s[F.speed], POSES[s[F.pose]], s[F.vehicle]]).toEqual([1235, 300, -700, 3072, 140, 'ground', 0]);
    expect(POSES[localState(player({ onGround: false }), null, true, false)[F.pose]]).toBe('air');
    expect(POSES[localState(player({ swimming: true, onGround: false }), null, true, false)[F.pose]]).toBe('swim');
  });
  it('vozidlo: druh, karoserie, lak a světla', () => {
    const s = localState(player({ mode: 'vehicle' }), car, true, true);
    expect([VEHICLES[s[F.vehicle]], BODIES[s[F.body]], s[F.paint], s[F.x], s[F.speed]]).toEqual(['car', 'suv', 0x123456, 100, -200]);
    expect(s[F.flags]).toBe(FLAG.braking | FLAG.right | FLAG.night);
  });
  it('prostor a číslo vlastního vozidla', () => {
    const s = localState(player({ mode: 'vehicle' }), car, true, false, 7);
    expect([s[F.space], s[F.unit], s[F.place]]).toEqual([1, 7, 0]);
    expect(localState(player(), null, true, false, 7)[F.unit]).toBe(0);
  });
  it('z interiéru, metra a tramvaje polohu neprozradí', () => {
    expect(localState(player(), null, false, false).every((v) => v === 0)).toBe(true);
    for (const mode of ['transit', 'cutscene', 'interior'] as const) expect(localState(player({ mode }), null, true, false).every((v) => v === 0)).toBe(true);
  });
  it('zná všechny karoserie', () => {
    expect([...CAR_BODIES].sort()).toEqual(BODIES.filter(Boolean).sort());
  });
  it('každý druh vozidla jde sestavit s viditelným modelem', () => {
    for (let vehicle = 1; vehicle < VEHICLES.length; vehicle++) {
      const kind = VEHICLES[vehicle], body = BODIES.indexOf(kind as (typeof BODIES)[number]);
      const v = remoteVehicle({ vehicle, body: Math.max(0, body), paint: 0x336699, flags: 0 });
      let meshes = 0;
      v.model.root.traverseVisible((o) => { if (o instanceof THREE.Mesh) meshes++; });
      expect(meshes, kind).toBeGreaterThan(0);
      v.dispose();
    }
  });
});

describe('druhý člověk', () => {
  afterEach(() => vi.unstubAllGlobals());
  const person = () => {
    const paint = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 50 }) : () => undefined), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint }) });
    return new RemotePerson(1, {}, 'Eva');
  };
  const at = (t: number, vehicle: string, paint = 0) => {
    const s = localState(player({ mode: vehicle ? 'vehicle' : 'foot' }), { ...car, kind: vehicle as 'car', carSpec: vehicle === 'car' ? { body: 'suv' } : null, paint: { getHex: () => paint } }, true, false);
    s[F.t] = t;
    return s;
  };
  it('po vystoupení z člunu a letadla je zase vidět', () => {
    for (const kind of ['boat', 'plane']) {
      const p = person();
      p.track.push(at(100, kind), 100); p.update(1000, 0.016, true);
      expect(p.avatar.root.visible, kind).toBe(false);
      p.track.push(at(2000, ''), 2000); p.update(4000, 0.016, true);
      expect([p.root.visible, p.avatar.root.visible], kind).toEqual([true, true]);
      p.dispose();
    }
  });
  it('rychlé střídání laku nesestavuje vozidlo v každém snímku', () => {
    const p = person(), roots = new Set<unknown>();
    for (let i = 1; i <= 120; i++) {
      p.track.push(at(i * 50, 'car', i), i * 50);
      p.update(i * 50 + 5, 0.05, true);
      roots.add(p.root.children.find((c) => c !== p.avatar.root && !(c instanceof THREE.Sprite)));
    }
    expect(roots.size).toBeLessThanOrEqual(14);
    p.dispose();
  });
});

describe('převlečení druhého člověka', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('přestrojí se nejvýš dvakrát za sekundu, zůstane v posledním oblečení a skrytý počká, až bude vidět', () => {
    const paint = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 50 }) : () => undefined), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint }) });
    const p = new RemotePerson(1, {}, 'Eva'), dress = vi.spyOn(p.avatar, 'setLook');
    const here = localState(player(), null, true, false);
    here[F.t] = 100;
    p.redress({ body: 'woman', top: 7 }); p.update(500, 0.02, true); // ještě neposlal polohu
    p.track.push(here, 600); p.update(990, 0.02, false); // pozorovatel je v interiéru
    expect(dress).not.toHaveBeenCalled();
    for (let i = 0; i < 100; i++) { p.redress({ body: 'woman', top: i }); p.update(1000 + i * 20, 0.02, true); }
    expect(dress.mock.calls.length).toBeGreaterThan(1);
    expect(dress.mock.calls.length).toBeLessThanOrEqual(5);
    p.update(4000, 0.02, true); p.update(5000, 0.02, true);
    const count = dress.mock.calls.length, same = new RemotePerson(1, { body: 'woman', top: 99 }, 'Eva');
    p.update(6000, 0.02, true);
    expect(dress.mock.calls.length).toBe(count);
    const worn = (r: RemotePerson) => (r.avatar as unknown as { lookHex: number[] }).lookHex;
    expect(worn(p)).toEqual(worn(same));
    p.dispose(); same.dispose();
  });
});

describe('pozvánka', () => {
  const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
  const u = (s: string) => new URL(`http://localhost:5174/${s}`), code = '0f'.repeat(16), key = 'a1'.repeat(16);
  it('vlastní skupina drží klíč po obnovení stránky, cizí pozvánka ho nahradí', () => {
    const store = memory();
    expect(readInvite(u('?spolu=nova'), store, () => key)).toEqual({ key });
    expect(readInvite(u('?spolu=nova'), store, () => 'jiny')).toEqual({ key });
    expect(readInvite(u('?spolu'), store)).toEqual({ key });
    expect(readInvite(u(`?spolu#skupina=${code}`), store)).toEqual({ room: code });
    expect(readInvite(u('?spolu'), store)).toEqual({ room: code });
  });
  it('správce, který si otevře vlastní odkaz, zůstane správcem', () => {
    const store = memory();
    readInvite(u('?spolu=nova'), store, () => key);
    keepOwnRoom(store, code);
    expect(readInvite(u(`?spolu#skupina=${code}`), store)).toEqual({ key });
    expect(readInvite(u('?spolu=nova'), store)).toEqual({ key });
    expect(readInvite(u(`?spolu#skupina=${code}`), store)).toEqual({ key });
    expect(readInvite(u(`?spolu#skupina=${'ab'.repeat(16)}`), store)).toEqual({ room: 'ab'.repeat(16) });
    expect(readInvite(u('?spolu'), store)).toEqual({ room: 'ab'.repeat(16) });
  });
  it('kód v dotazu, krátký kód v pozvánce a prázdnou adresu odmítne, místní kód pustí', () => {
    for (const bad of [`?spolu=${code}`, '?spolu#skupina=most-1', '?spolu', '?spolu=x', '?spolu#skupina=']) expect(readInvite(u(bad), memory()), bad).toBeNull();
    expect(readInvite(u('?spolu=karluv-most'), null)).toEqual({ room: 'karluv-most' });
  });
  it('odkaz má kód až za # a nepřenáší přezdívku ani režim', () => {
    const link = new URL(inviteLink('http://localhost:5174/?spolu=nova&jmeno=Eva&mode=sports&server=ws%3A%2F%2Flocalhost%3A9000', code));
    expect([link.hash, link.searchParams.has('jmeno'), link.searchParams.has('mode'), link.searchParams.get('server')]).toEqual([`#skupina=${code}`, false, false, 'ws://localhost:9000']);
    expect(link.search).not.toContain(code);
    expect(readInvite(link, memory())).toEqual({ room: code });
    expect(newKey((b) => b.fill(10))).toBe('0a'.repeat(16));
  });
});

describe('hodiny', () => {
  it('malý rozdíl nechá, velký opraví podle nejrychlejší odpovědi a nekolísá', () => {
    const fine = new ServerClock();
    for (let i = 0; i < 9; i++) expect(fine.add(80, 1_000_900, 1_000_000)).toBe(0);
    const off = new ServerClock();
    expect([off.add(900, 600_000, 0), off.add(40, 600_000, 0), off.add(500, 600_000, 0)]).toEqual([0, 0, 600_020]);
    expect(off.add(30, 600_100, 0)).toBe(600_020);
    expect(off.add(NaN, 5, 0)).toBe(600_020);
  });
  it('oprava posune skutečný čas, ručně nastavený ne', () => {
    const now = Date.UTC(2026, 11, 23, 11), time = new GameTime(undefined, () => now), was = time.abs;
    time.skew = 600_000; time.update(0.016);
    expect(time.abs - was).toBeCloseTo(600, 3);
    expect(time.live).toBe(true);
    time.seconds = 3600; time.skew = 0; time.update(1);
    expect(time.seconds).toBe(3601);
  });
});

describe('aplikace skupiny a dočasná relace', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('správce odebírá po potvrzení, ostatní tlačítko nemají a jméno se nevloží jako HTML', async () => {
    const view: GroupView = { online: true, owner: true, link: 'http://x/#skupina=1', people: [{ id: 2, name: '<img src=x>', where: '5 m' }] };
    const renew = vi.fn(), goSolo = vi.fn(), copy = vi.fn(async () => {}), redraw = vi.fn(), app = new GroupApp({ view: () => view, renew, copy, goSolo }, redraw);
    const html = app.open()[1];
    expect(html).toContain('data-a="spolu-ask" data-v="2"');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('skupina=1');
    expect(app.act('spolu-ask', '2')![1]).toContain('data-a="spolu-remove" data-v="2"');
    expect(renew).not.toHaveBeenCalled();
    app.act('spolu-remove', '2');
    expect(renew).toHaveBeenCalledWith(2);
    app.act('spolu-copy');
    await Promise.resolve(); await Promise.resolve();
    expect(redraw).toHaveBeenCalledOnce();
    expect(app.act('buy', '30')).toBeUndefined();
    view.owner = false;
    expect(app.open()[1]).not.toMatch(/spolu-(ask|renew)/);
    view.online = false;
    expect(app.open()[1]).toContain('data-a="spolu-solo"');
    expect(app.open()[1]).toContain(cs.solo);
    app.act('spolu-solo');
    expect(goSolo).toHaveBeenCalledOnce();
  });
  it('dočasná relace neuloží, nesmaže a neohlásí uložení', async () => {
    const { Game } = await import('../../src/core/Game');
    const notes: string[] = [], game = Object.create(Game.prototype) as InstanceType<typeof Game>;
    Object.assign(game, { heroTrial: false, temporaryNote: null, phone: {} as Phone, pauseMenu: {} as PauseMenu, hud: { notify: (s: string) => notes.push(s) }, started: true });
    const write = vi.fn(() => true);
    Object.assign(game, { writeSave: write });
    game.makeTemporary(() => 'neukládá se');
    expect([game.phone.transientSession, game.pauseMenu.transientSession, game.pauseMenu.transientNote()]).toEqual([true, true, 'neukládá se']);
    expect(game.save(true)).toBe(true);
    const own = game as unknown as { saveManual(): void; deleteSave(): void; autoSaveOff?: boolean };
    own.saveManual();
    own.deleteSave();
    expect(own.autoSaveOff).toBeUndefined();
    expect(notes).toEqual(['neukládá se']);
    const screen = await import('../../src/ui/CrashScreen');
    const show = vi.spyOn(screen, 'showCrash').mockImplementation(() => {});
    try {
      Object.assign(game, {
        telemetry: { frames: { stats: vi.fn() } }, renderer: { setAnimationLoop: vi.fn() },
        audio: { stopEngine: vi.fn(), stopSirens: vi.fn(), stopIncidentSounds: vi.fn() }, input: { unlock: vi.fn() }, reveal: vi.fn(), // reveal() sahá na document, ten v Node není
      });
      game['crash']('gpu');
      // neúplná simulace hlášení nesestaví, obrazovka pádu se s prostým odkazem ukáže i tak
      expect(show).toHaveBeenCalledWith('gpu', null, expect.any(Function), expect.objectContaining({ github: { url: expect.stringContaining('/issues/new'), filled: false } }), null);
    } finally { show.mockRestore(); }
    expect(write).not.toHaveBeenCalled();
  }, 60_000);
});

describe('chůze bez spojení', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });
  /** stránka, server a simulace nahrazené jen tím, čeho se klient dotkne */
  function setup(href = 'http://localhost:5174/?mode=sports&spolu=most-1&jmeno=Eva&server=ws%3A%2F%2Flocalhost%3A9') {
    vi.useFakeTimers();
    const element = () => ({ style: {}, children: [] as unknown[], hidden: false, textContent: '', onclick: null as (() => void) | null, setAttribute() {}, append(...c: unknown[]) { this.children.push(...c); } });
    const hud = element(), sockets: FakeSocket[] = [], frames: (() => void)[] = [], assign = vi.fn(), notes: string[] = [];
    class FakeSocket {
      static OPEN = 1; readyState = 0; sent: unknown[] = [];
      onopen!: () => void; onclose!: () => void; onmessage!: (e: { data: string }) => void;
      constructor() { sockets.push(this); }
      send(d: unknown) { this.sent.push(d); }
      close() { this.readyState = 3; }
      open() { this.readyState = 1; this.onopen(); this.onmessage({ data: JSON.stringify({ type: 'welcome', id: 1, room: 'most-1', owner: false, people: [] }) }); }
    }
    const events = new Map<string, () => void>(), reload = vi.fn(), save = vi.fn();
    vi.stubGlobal('window', {});
    vi.stubGlobal('addEventListener', (k: string, f: () => void) => events.set(k, f));
    vi.stubGlobal('document', { hidden: false, createElement: element, getElementById: () => hud, addEventListener() {} });
    const place = { href, hash: '', assign, reload };
    vi.stubGlobal('location', place);
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
    let note = () => '', leave = (): { label: string; run: () => void } | null => null;
    const game = {
      save, waitSim: () => Promise.resolve(), simTime: 1, outdoors: true, cityPos: { x: 0, z: 0 }, player: { ...player(), look: { top: 1 } as Record<string, unknown>, get worn(): Record<string, unknown> { return this.look; }, setGuise() {} }, peds: {}, vehicles: { current: null }, sky: { night: 0 },
      city: { weather: { type: 'clear' }, ownWeather: null as RealWeather | null, shareWeather: vi.fn(), modelForGroup: (): RealWeather | null => null }, time: { skew: 0 }, phone: { extraApps: [], refresh() {} },
      hud: { notify: (s: string) => notes.push(s) }, makeTemporary: (n: typeof note, l: typeof leave) => { note = n; leave = l; },
    };
    walkTogether(game as unknown as Parameters<typeof walkTogether>[0]);
    const step = () => { for (const f of frames.splice(0)) f(); };
    step();
    const [text, button] = ((hud.children[0] as ReturnType<typeof element> | undefined)?.children ?? []) as ReturnType<typeof element>[];
    const goTo = (hash: string) => { place.hash = hash; events.get('hashchange')!(); };
    return { sockets, city: game.city, me: game.player, reload, save, goTo, step, text, button, assign, notes, note: () => note(), leave: () => leave() };
  }
  it('nepodařené připojení řekne, že chodíte sami a neukládá se, a nabídne návrat k uloženému postupu', () => {
    const s = setup();
    expect(s.button.hidden).toBe(true);
    s.sockets[0].onclose(); s.step();
    expect(s.text.textContent).toContain(cs.solo);
    expect(s.notes).toEqual([cs.solo]);
    expect([s.button.hidden, s.button.textContent]).toEqual([false, cs.goSolo]);
    expect(s.note()).toContain(cs.goSoloHint);
    expect(s.leave()!.label).toBe(cs.goSolo);
    s.button.onclick!();
    expect(s.assign).toHaveBeenCalledWith('http://localhost:5174/?mode=sports');
    // další nepodařené pokusy už znovu neupozorňují
    vi.advanceTimersByTime(2000); s.sockets[1].onclose(); s.step();
    expect(s.notes).toHaveLength(1);
  });
  it('spadlé spojení upozorní, po obnovení nabídka zmizí a další pád upozorní znovu', () => {
    const s = setup();
    s.sockets[0].open(); s.step();
    expect([s.button.hidden, s.leave()]).toEqual([true, null]);
    expect(s.text.textContent).toContain(cs.prototype);
    s.sockets[0].onclose(); s.step();
    expect([s.button.hidden, s.notes.length]).toEqual([false, 1]);
    vi.advanceTimersByTime(2000);
    s.sockets[1].open(); s.step();
    expect([s.button.hidden, s.leave()]).toEqual([true, null]);
    s.sockets[1].onclose(); s.step();
    expect(s.notes).toHaveLength(2);
  });
  it('převlečení pošle jednou a bez uložené hodnosti, po novém připojení ho nese přihlášení', () => {
    const s = setup();
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
    const sent = (i: number, type: string) => s.sockets[i].sent.filter((m): m is string => typeof m === 'string').map((m) => JSON.parse(m)).filter((m) => m.type === type);
    const wait = () => { vi.advanceTimersByTime(2100); s.step(); };
    s.sockets[0].open(); wait();
    expect(sent(0, 'look')).toEqual([]);
    s.me.look = { top: 2 }; s.step(); s.me.look = { top: 3, uniform: 'police' };
    wait(); wait();
    expect(sent(0, 'look')).toEqual([{ type: 'look', look: { top: 3 } }]);
    s.sockets[0].onclose(); vi.advanceTimersByTime(2000);
    s.sockets[1].open(); wait();
    expect(sent(1, 'hello')[0].look).toEqual({ top: 3 });
    expect(sent(1, 'look')).toEqual([]);
  });
  it('neplatná vlastní data o počasí nebrání spočítat společné, platná ho později nahradí', () => {
    const s = setup(), [ws] = s.sockets;
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
    const series = (temp: number): RealWeather => ({ fetchedAt: 1000, samples: [0, 3600].map((t) => ({ t: 1000 + t, temp, cloud: 0.5, code: 2, rain: 0, snow: 0, depth: 0, wind: 3, gust: 5, dir: 90, vis: 10_000 })) });
    const sent = () => ws.sent.filter((m): m is string => typeof m === 'string').map((m) => JSON.parse(m)).filter((m) => m.type === 'weather');
    const ask = (o: object) => { ws.onmessage({ data: JSON.stringify({ type: 'source', ...o }) }); vi.advanceTimersByTime(2100); s.step(); };
    s.city.ownWeather = series(NaN);
    s.city.modelForGroup = () => series(5);
    ws.open(); s.step();
    ask({});
    expect(sent()).toEqual([{ type: 'weather', rows: null }]);
    ask({ model: true });
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toMatchObject({ model: true, rows: [expect.anything(), expect.anything()] });
    expect(s.city.shareWeather).toHaveBeenLastCalledWith(expect.objectContaining({ fetchedAt: 1000 }));
    s.city.ownWeather = series(7);
    vi.advanceTimersByTime(2100); s.step();
    expect(sent()).toHaveLength(3);
    expect(sent()[2].model).toBeUndefined();
    expect(s.city.shareWeather).toHaveBeenLastCalledWith(null);
  });
  it('odmítnutí serverem je pád se stejnou nabídkou', () => {
    const s = setup();
    s.sockets[0].onmessage({ data: '{"type":"error","code":"full"}' }); s.sockets[0].onclose(); s.step();
    expect(s.text.textContent).toContain(cs.full);
    expect(s.text.textContent).toContain(cs.solo);
    expect(s.button.hidden).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(s.sockets).toHaveLength(1);
  });
  it('další pozvánka v téže kartě stránku načte znovu, i po neplatném odkazu', () => {
    for (const href of [undefined, 'http://localhost:5174/?spolu=x']) {
      const s = setup(href);
      s.goTo('#jinam');
      expect(s.reload).not.toHaveBeenCalled();
      s.goTo(`#skupina=${'0f'.repeat(16)}`);
      expect([s.save.mock.calls.length, s.reload.mock.calls.length]).toEqual([1, 1]);
      vi.useRealTimers();
    }
  });
  it('adresa bez skupiny zachová ostatní volby', () => {
    expect(soloHref('http://localhost:5174/?spolu&lang=en#skupina=1')).toBe('http://localhost:5174/?lang=en');
  });
});

describe('adresa serveru a texty', () => {
  it('připojí se jen k tomuto počítači', () => {
    expect(serverUrl(null)).toBe('ws://localhost:8787/');
    expect(serverUrl('ws://127.0.0.1:9000')).toBe('ws://127.0.0.1:9000/');
    for (const bad of ['ws://example.com', 'http://localhost', 'ws://localhost.example.com', 'ws://a:b@localhost', 'nic']) expect(serverUrl(bad)).toBeNull();
  });
  it('mají stejné parametry v obou jazycích', () => {
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const k of Object.keys(cs) as (keyof typeof cs)[]) expect(params(en[k]), k).toEqual(params(cs[k]));
  });
});
