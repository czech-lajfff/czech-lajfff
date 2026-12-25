import { describe, expect, it } from 'vitest';
import { F, MAX_CONTROL_BYTES, MAX_PEOPLE, MSG, PROTOCOL_VERSION, ZERO_STATE, applySnapshot, encodeState } from '../../src/multiplayer/protocol.mjs';
import { CLOSE, Hub, MAX_ROOMS, STUCK_MS, roomOf } from '../../server/spolu/room.mjs';
import { Rate } from '../../server/spolu/limits.mjs';

const connection = () => {
  const c = { texts: [], frames: [], closed: 0, waiting: 0,
    send: (d) => { if (typeof d === 'string') c.texts.push(JSON.parse(d)); else c.frames.push(d); },
    close: (code) => { c.closed = code; }, buffered: () => c.waiting };
  return c;
};
const hello = (o = {}) => JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, room: 'most-1', name: 'Eva', look: { body: 'woman', top: 0xff0000 }, ...o });
const state = (o) => { const s = ZERO_STATE.slice(); for (const [k, v] of Object.entries(o)) s[F[k]] = v; return s; };
const join = (hub, o) => { const c = connection(); hub.receive(c, hello(o), 0); return c; };

describe('skupiny společné procházky', () => {
  it('nový dostane seznam, ostatní oznámení, a stav vidí jen vlastní skupina', () => {
    const hub = new Hub(), a = join(hub), b = join(hub, { name: 'Jan' }), other = join(hub, { room: 'jina-1' });
    expect(a.texts.filter((m) => m.type !== 'source')).toEqual([{ type: 'welcome', id: 1, room: 'most-1', owner: false, people: [] }, { type: 'join', id: 2, name: 'Jan', look: { body: 'woman', top: 0xff0000 } }]);
    expect(b.texts[0].people).toHaveLength(1);
    const s = state({ t: 50, x: 700, pose: 1 });
    hub.receive(a, encodeState(ZERO_STATE, s), 50);
    hub.tick();
    const seen = new Map();
    expect(applySnapshot(b.frames[0], seen)).toEqual([1]);
    expect(seen.get(1)).toEqual(s);
    expect(a.frames).toHaveLength(0);
    expect(other.frames).toHaveLength(0);
    hub.tick();
    expect(b.frames).toHaveLength(1); // beze změny se nic neposílá
  });
  it('pozdější účastník a účastník po vynechané rozesílce dostanou celý stav', () => {
    const hub = new Hub(), a = join(hub), b = join(hub), s1 = state({ t: 50, x: 1 }), s2 = state({ t: 100, x: 2 }), s3 = state({ t: 150, x: 3 });
    const seenB = new Map(), seenC = new Map();
    hub.receive(a, encodeState(ZERO_STATE, s1), 50); hub.tick();
    applySnapshot(b.frames[0], seenB);
    const c = join(hub);
    b.waiting = 1e6;
    hub.receive(a, encodeState(s1, s2), 100); hub.tick();
    expect(b.frames).toHaveLength(1);
    expect(c.frames[0][0]).toBe(MSG.full);
    applySnapshot(c.frames[0], seenC);
    b.waiting = 0;
    hub.receive(a, encodeState(s2, s3), 150); hub.tick();
    expect(b.frames[1][0]).toBe(MSG.full);
    expect(c.frames[1][0]).toBe(MSG.changes);
    applySnapshot(b.frames[1], seenB); applySnapshot(c.frames[1], seenC);
    expect(seenB.get(1)).toEqual(s3);
    expect(seenC.get(1)).toEqual(s3);
  });
  it('odchod oznámí a prázdnou skupinu zahodí', () => {
    const hub = new Hub(), a = join(hub), b = join(hub);
    hub.leave(b);
    expect(a.texts.at(-1)).toEqual({ type: 'leave', id: 2 });
    hub.leave(a); hub.leave(a);
    expect(hub.rooms.size).toBe(0);
    expect(hub.members.size).toBe(0);
  });
  it('odmítne jinou verzi, špatný kód, plnou skupinu a příliš mnoho skupin', () => {
    const hub = new Hub();
    expect(join(hub, { v: 99 }).closed).toBe(CLOSE.version);
    expect(join(hub, { room: 'x' }).closed).toBe(CLOSE.room);
    for (let i = 0; i < MAX_PEOPLE; i++) expect(join(hub).closed).toBe(0);
    const late = join(hub);
    expect(late.closed).toBe(CLOSE.full);
    expect(late.texts).toEqual([{ type: 'error', code: 'full' }]);
    for (let i = 1; i < MAX_ROOMS; i++) join(hub, { room: `skupina-${i}` });
    expect(join(hub, { room: 'jeste-jedna' }).closed).toBe(CLOSE.busy);
  });
  it('ukončí spojení s nesmyslnými daty, časem zpět a záplavou zpráv', () => {
    const hub = new Hub(), raw = connection();
    hub.receive(raw, Uint8Array.from([1, 2, 3]), 0);
    expect(raw.closed).toBe(CLOSE.protocol);
    for (const bad of [new Uint8Array(500), Uint8Array.from([1, 255, 255, 255]), 'x', '{"type":"hello"}']) {
      const c = join(hub);
      hub.receive(c, bad, 1);
      expect(c.closed).toBe(CLOSE.protocol);
    }
    const back = join(hub), s = state({ t: 100 });
    hub.receive(back, encodeState(ZERO_STATE, s), 1);
    hub.receive(back, encodeState(s, state({ t: 90 })), 2);
    expect(back.closed).toBe(CLOSE.protocol);
    const flood = join(hub);
    for (let i = 0; i < 500 && !flood.closed; i++) hub.receive(flood, '{"type":"ping","n":1}', 5);
    expect(flood.closed).toBe(CLOSE.rate);
    expect(hub.members.size).toBe(0);
  });
  it('ze vzhledu a jména propustí jen známé jednoduché položky', () => {
    const hub = new Hub(), a = join(hub);
    join(hub, { name: 'A\u202Eb', look: { body: 'man', top: 1.5, email: 'x@y', hair: { a: 1 }, cut: 'x'.repeat(99) } });
    expect(a.texts.at(-1)).toEqual({ type: 'join', id: 2, name: 'Ab', look: { body: 'man' } });
  });
});

const says = (hub, c, m, now = 1) => hub.receive(c, JSON.stringify(m), now);
const last = (c, type) => c.texts.filter((m) => m.type === type).at(-1);

describe('ukončené a zahlcené spojení', () => {
  it('po odmítnutí se stejným spojením nejde vrátit ani zaplavit skupinu', () => {
    const hub = new Hub(), a = join(hub), bad = join(hub), before = a.texts.length;
    for (let i = 0; i < 1000; i++) { hub.receive(bad, 'nesmysl', 0); hub.receive(bad, hello(), 0); }
    expect(bad.closed).toBe(CLOSE.protocol);
    expect(a.texts.length - before).toBe(1);
    expect(hub.members.size).toBe(1);
  });
  it('stejný čas, `still` po čase stavu ani jeho návrat neprojde', () => {
    for (const [first, second] of [[{ t: 100 }, { t: 100, x: 5 }], [{ t: 100 }, { t: 150, still: 151 }], [{ t: 100, still: 90 }, { t: 150, still: 80 }]]) {
      const hub = new Hub(), c = join(hub), s = state(first);
      hub.receive(c, encodeState(ZERO_STATE, s), 1);
      expect(c.closed).toBe(0);
      hub.receive(c, encodeState(s, state(second)), 2);
      expect(c.closed).toBe(CLOSE.protocol);
    }
  });
  it('chvilkové zahlcení přečká, dlouhé spojení ukončí a ostatních se netýká', () => {
    const hub = new Hub(), a = join(hub), b = join(hub);
    b.waiting = 1e6;
    hub.tick(0); hub.tick(STUCK_MS - 1);
    expect(b.closed).toBe(0);
    b.waiting = 0; hub.tick(STUCK_MS);
    b.waiting = 1e6; hub.tick(STUCK_MS + 1); hub.tick(2 * STUCK_MS);
    expect(b.closed).toBe(0);
    hub.tick(2 * STUCK_MS + 1);
    expect(b.closed).toBe(CLOSE.stuck);
    expect(a.closed).toBe(0);
    expect(hub.members.size).toBe(1);
  });
  it('po zdržení sítě přijme 15 s stavů naráz', () => {
    const hub = new Hub(), c = join(hub);
    let sent = ZERO_STATE.slice();
    for (let i = 1; i <= 290; i++) { const s = state({ t: i * 50, x: i }); hub.receive(c, encodeState(sent, s), 15_000); sent = s; }
    expect(c.closed).toBe(0);
  });
  it('okno na pozadí oznámí ostatním i nově příchozím, jen při změně', () => {
    const hub = new Hub(), a = join(hub), b = join(hub);
    says(hub, a, { type: 'idle', on: true }); says(hub, a, { type: 'idle', on: true });
    expect(b.texts.filter((m) => m.type === 'idle')).toEqual([{ type: 'idle', id: 1, on: true }]);
    expect(last(join(hub), 'welcome').people[0].idle).toBe(true);
    says(hub, a, { type: 'idle', on: false });
    expect(last(b, 'idle').on).toBe(false);
  });
  it('převlečení rozešle očištěné, jen při změně, a příchozí dostane nový vzhled', () => {
    const hub = new Hub(), a = join(hub), b = join(hub);
    const look = { body: 'man', top: 0x00ff00 };
    says(hub, a, { type: 'look', look: { ...look, hack: '<b>', hair: { x: 1 } } }); says(hub, a, { type: 'look', look });
    expect(b.texts.filter((m) => m.type === 'look')).toEqual([{ type: 'look', id: 1, look }]);
    expect(a.texts.some((m) => m.type === 'look')).toBe(false);
    expect(last(join(hub), 'welcome').people[0].look).toEqual(look);
    says(hub, a, { type: 'look', look: 'nesmysl' });
    expect(last(b, 'look').look).toEqual({});
    expect(a.closed).toBe(0);
  });
  it('převlékání po 2 s snese libovolně dlouho, záplavu změn vzhledu ukončí', () => {
    const hub = new Hub(), a = join(hub), b = join(hub), looks = () => b.texts.filter((m) => m.type === 'look').length;
    for (let i = 1; i <= 100; i++) says(hub, a, { type: 'look', look: { top: i } }, i * 2000);
    expect([a.closed, looks()]).toEqual([0, 100]);
    for (let i = 1; i <= 6; i++) says(hub, a, { type: 'look', look: { top: 1000 + i } }, 200_000);
    expect([a.closed, looks()]).toEqual([CLOSE.rate, 104]);
  });
});

describe('správce a odkaz', () => {
  const KEY = 'a1'.repeat(16), NEXT = 'b2'.repeat(16), code = roomOf(KEY);
  it('skupinu otevře jen správce, kód je otisk klíče a klíč se nikomu nepošle', () => {
    const hub = new Hub(), early = join(hub, { room: code });
    expect([early.closed, early.texts[0].code]).toEqual([CLOSE.absent, 'absent']);
    const me = join(hub, { room: undefined, key: KEY }), friend = join(hub, { room: code });
    expect(last(me, 'welcome')).toMatchObject({ room: code, owner: true });
    expect(last(friend, 'welcome')).toMatchObject({ room: code, owner: false });
    expect(JSON.stringify([me.texts, friend.texts])).not.toContain(KEY);
    expect(join(hub, { key: 'kratky' }).closed).toBe(CLOSE.room);
  });
  it('odebrání změní odkaz: zbylí zůstanou, starý odkaz neplatí ani po restartu serveru', () => {
    let hub = new Hub();
    const me = join(hub, { key: KEY }), friend = join(hub, { room: code }), out = join(hub, { room: code });
    says(hub, me, { type: 'renew', key: NEXT, remove: 3 });
    expect([out.closed, last(out, 'error').code]).toEqual([CLOSE.removed, 'removed']);
    expect(last(out, 'room')).toBeUndefined();
    for (const c of [me, friend]) expect([c.closed, last(c, 'room').room, last(c, 'leave').id]).toEqual([0, roomOf(NEXT), 3]);
    expect(join(hub, { room: code }).closed).toBe(CLOSE.absent);
    expect(join(hub, { room: roomOf(NEXT) }).closed).toBe(0);
    hub = new Hub();
    expect(join(hub, { room: code }).closed).toBe(CLOSE.absent);
    expect(join(hub, { room: roomOf(NEXT) }).closed).toBe(CLOSE.absent);
    join(hub, { key: NEXT });
    expect(join(hub, { room: roomOf(NEXT) }).closed).toBe(0);
  });
  it('kdo není správce, odkaz nezmění', () => {
    const hub = new Hub(), me = join(hub, { key: KEY }), friend = join(hub, { room: code });
    says(hub, friend, { type: 'renew', key: NEXT, remove: 1 });
    expect([friend.closed, me.closed]).toEqual([CLOSE.protocol, 0]);
    expect(hub.rooms.has(code)).toBe(true);
  });
  it('správce se vrátí i do plné skupiny a nahradí své staré spojení', () => {
    const hub = new Hub(), me = join(hub, { key: KEY });
    for (let i = 1; i < MAX_PEOPLE; i++) expect(join(hub, { room: code }).closed).toBe(0);
    const again = join(hub, { key: KEY });
    expect([me.closed, last(me, 'error').code, again.closed]).toEqual([CLOSE.replaced, 'replaced', 0]);
    expect(last(again, 'welcome').people).toHaveLength(MAX_PEOPLE - 1);
    expect(hub.rooms.get(code).people.size).toBe(MAX_PEOPLE);
    hub.leave(again);
    expect(join(hub, { room: code }).closed).toBe(CLOSE.full); // místo čeká na správce
    expect(join(hub, { key: KEY }).closed).toBe(0);
  });
  it('omezí zakládání skupin na adresu a zapomene ji, když limit nepotřebuje', () => {
    const rate = new Rate(60, 2), hub = new Hub({ mayOpen: (conn, now) => rate.take(conn.address, now) });
    const opened = ['x1', 'x2', 'x3'].map((r) => join(hub, { room: `mistnost-${r}` }).closed);
    expect(opened).toEqual([0, 0, CLOSE.busy]);
    expect(join(hub, { room: 'mistnost-x1' }).closed).toBe(0); // vstup do existující se nepočítá
    expect([rate.take(undefined, 500), rate.take('jina', 500), rate.take(undefined, 1500)]).toEqual([false, true, true]);
    rate.sweep(500_000);
    expect(rate.size).toBe(0);
  });
});

describe('společné počasí a hodiny', () => {
  const rows = (temp) => [0, 3600].map((t) => [1.7e9 + t, temp, 0.5, 0, 0, 0, 20000, 3, 5, 270, 2]);
  const weather = (temp) => ({ type: 'weather', at: 1.7e9, rows: rows(temp) });
  it('vyžádá si je od prvního, rozešle ostatním a pošle i příchozím; cizí ignoruje', () => {
    const hub = new Hub(), a = join(hub), b = join(hub);
    expect([!!last(a, 'source'), !!last(b, 'source')]).toEqual([true, false]);
    says(hub, a, weather(-3)); says(hub, b, weather(30));
    expect(last(b, 'weather')).toEqual(weather(-3));
    expect(last(a, 'weather')).toBeUndefined();
    expect(last(join(hub), 'weather')).toEqual(weather(-3));
    says(hub, a, weather(9), 2); // příliš brzy
    expect(last(b, 'weather')).toEqual(weather(-3));
    says(hub, a, weather(9), 20_000);
    expect(last(b, 'weather')).toEqual(weather(9));
  });
  it('bez dat, na pozadí a po odchodu přejde na dalšího, poslední známé zůstane', () => {
    const hub = new Hub(), a = join(hub), b = join(hub), c = join(hub);
    says(hub, a, { type: 'weather', rows: null });
    says(hub, b, weather(1));
    says(hub, b, { type: 'idle', on: true });
    expect(last(c, 'source')).toBeTruthy();
    hub.leave(c);
    expect(last(join(hub), 'weather')).toEqual(weather(1));
    const alone = new Hub(), only = join(alone);
    says(alone, only, { type: 'weather', rows: null });
    says(alone, only, weather(4)); // data dorazila později
    expect(last(join(alone), 'weather')).toEqual(weather(4));
  });
  it('zdroj na pozadí vystřídá první, komu okno běží, i když se vrátí nebo přijde později', () => {
    const hub = new Hub(), a = join(hub), b = join(hub), idle = (c, on) => says(hub, c, { type: 'idle', on });
    says(hub, a, weather(1));
    idle(b, true); idle(a, true);
    expect(last(b, 'source')).toBeUndefined();
    idle(b, false);
    expect(last(b, 'source')).toBeTruthy();
    says(hub, b, weather(2));
    expect(last(a, 'weather')).toEqual(weather(2));
    idle(b, true);
    const c = join(hub);
    expect(last(c, 'source')).toBeTruthy();
    says(hub, c, weather(3));
    expect(last(b, 'weather')).toEqual(weather(3));
  });
  it('když data nemá nikdo, počítá počasí jeden člověk a skutečná data ho nahradí', () => {
    const hub = new Hub(), a = join(hub), b = join(hub), none = { type: 'weather', rows: null }, model = { model: true, ...weather(-5) };
    says(hub, a, model); // nikdo ho o to nežádal
    says(hub, a, none);
    expect(last(a, 'source')).toEqual({ type: 'source' });
    says(hub, b, none);
    expect([last(a, 'source'), last(b, 'source')]).toEqual([{ type: 'source', model: true }, { type: 'source' }]);
    says(hub, b, { model: true, ...weather(7) });
    expect(last(a, 'weather')).toBeUndefined();
    says(hub, a, model);
    expect(last(b, 'weather')).toEqual(model);
    const c = join(hub);
    expect([last(c, 'weather'), last(c, 'source')]).toEqual([model, { type: 'source' }]);
    says(hub, c, none);
    says(hub, a, { type: 'idle', on: true });
    expect(last(b, 'source')).toEqual({ type: 'source', model: true });
    hub.leave(b);
    expect(last(c, 'source')).toEqual({ type: 'source', model: true });
    says(hub, a, weather(2)); // skutečná data dorazila později
    expect(last(c, 'weather')).toEqual(weather(2));
    says(hub, c, model, 20_000);
    expect(last(a, 'weather')).not.toEqual(weather(2));
  });
  it('nesmyslné počasí a dlouhou jinou zprávu odmítne', () => {
    for (const bad of [{ type: 'weather' }, { ...weather(1), rows: rows(900) }, { ...weather(1), rows: rows(1).reverse() }, { type: 'ping', n: 1, x: 'x'.repeat(MAX_CONTROL_BYTES) }]) {
      const hub = new Hub(), c = join(hub);
      says(hub, c, bad);
      expect(c.closed).toBe(CLOSE.protocol);
    }
  });
  it('odpověď na měření odezvy nese čas serveru', () => {
    const hub = new Hub({ clock: () => 1234 }), a = join(hub);
    says(hub, a, { type: 'ping', n: 7 });
    expect(last(a, 'pong')).toEqual({ type: 'pong', n: 7, time: 1234 });
  });
});
