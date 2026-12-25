// Skupiny společné procházky (#1226): kdo je v které skupině a komu se co pošle. Bez sítě, časovačů a závislostí;
// WebSocket k tomu připojuje server.mjs. Nic neukládá: skupina zmizí s posledním účastníkem.
//
// Správce skupiny má tajný klíč, kód skupiny v odkazu je jeho otisk. Server proto pozná správce i po restartu bez uložených
// dat, z odkazu se klíč zjistit nedá a prázdnou skupinu smí otevřít jen správce.
import { createHash } from 'node:crypto';
import {
  F, MAX_CONTROL_BYTES, MAX_PEOPLE, MAX_STATE_BYTES, MAX_WEATHER_BYTES, PROTOCOL_VERSION, ZERO_STATE,
  cleanKey, cleanName, cleanRoom, decodeState, encodePerson, encodeSnapshot, isPrivateRoom, packWeather, parseControl, readWeather,
} from '../../src/multiplayer/protocol.mjs';

export const MAX_ROOMS = 100;
/** zpráv za sekundu, které účastník smí poslat, a zásoba na dohnání zdržené cesty (15 s po 20 zprávách) */
const RATE = 40, BURST = 300;
/** převlečení za sekundu a zásoba: každé stojí ostatní novou postavu; klient posílá nejvýš jedno za 2 s */
const LOOK_RATE = 1, LOOK_BURST = 5;
/** nedoručených bajtů, od kterých se účastníkovi rozesílka vynechává a později pošle celá */
const MAX_BUFFERED = 32 * 1024;
/** po takové době nepřetržitého zahlcení se spojení ukončí (ms) */
export const STUCK_MS = 10_000;
/** společné počasí smí jeden člověk měnit nejvýš takhle často (ms) */
const WEATHER_MS = 10_000;
/** důvody ukončení spojení (4000–4999 patří aplikaci) */
export const CLOSE = Object.freeze({
  protocol: 4000, version: 4001, room: 4002, full: 4003, busy: 4004, absent: 4005, removed: 4006, replaced: 4007, rate: 4008, stuck: 4009,
});

/** kód skupiny z klíče správce */
export const roomOf = (key) => createHash('sha256').update(key).digest('hex').slice(0, 32);

export const LOOK_KEYS = ['body', 'cut', 'hair', 'skin', 'hairColor', 'top', 'bottom', 'shoes', 'accent', 'sleeves', 'legs', 'uniform',
  'fabric', 'pattern', 'under', 'underPattern', 'front', 'trousers', 'skirt', 'footwear', 'sock', 'head', 'glasses', 'bag', 'beard',
  'underColor', 'sockColor', 'headColor', 'scarf', 'gloves', 'bagColor', 'eyes', 'traits'];
/** vzhled propustí jen známé jednoduché položky; platnost hodnot ověřuje klient (`sanitizeLook`) */
function cleanLook(raw) {
  const look = {};
  if (raw && typeof raw === 'object') for (const k of LOOK_KEYS) {
    const v = raw[k];
    if (Number.isInteger(v) || (typeof v === 'string' && v.length <= 24)) look[k] = v;
  }
  return look;
}
const info = (p) => ({ id: p.id, name: p.name, look: p.look, ...(p.idle ? { idle: true } : {}) });
/** okno na pozadí nekreslí snímky, takže počasí neobnovuje */
const needsSource = (room) => !room.source || room.source.idle;
const tell = (people, message, except) => {
  const text = JSON.stringify(message);
  for (const p of people) if (p !== except) p.conn.send(text);
};

/** `conn` = { send(text | bytes), close(code), buffered() } */
export class Hub {
  rooms = new Map();
  members = new Map();
  /** ukončená spojení: než druhá strana zavření potvrdí, mohou od ní ještě chodit zprávy */
  #ended = new WeakSet();

  /** `clock` = skutečný čas pro srovnání hodin (ms), `mayOpen(conn, now)` = smí tahle adresa založit další skupinu? */
  constructor({ clock = Date.now, mayOpen = () => true } = {}) { this.clock = clock; this.mayOpen = mayOpen; }

  /** zpráva od spojení; `data` = text nebo Uint8Array, `now` v ms */
  receive(conn, data, now) {
    if (this.#ended.has(conn)) return;
    const me = this.members.get(conn);
    if (!me) return this.join(conn, data, now);
    me.tokens = Math.min(BURST, me.tokens + ((now - me.at) / 1000) * RATE);
    me.at = now;
    if (--me.tokens < 0) return this.reject(conn, CLOSE.rate);
    if (typeof data === 'string') return this.control(me, data, now);
    if (data.length > MAX_STATE_BYTES) return this.reject(conn, CLOSE.protocol);
    let next;
    try { next = decodeState(data, me.state); } catch { return this.reject(conn, CLOSE.protocol); }
    // Čas musí růst: příjemce stav se stejným časem zahodí, ale další rozdíl by z něj už vycházel.
    // Okamžik, do kterého člověk stál, nesmí být po něm ani se vracet.
    if (next[F.t] <= me.state[F.t] || next[F.still] > next[F.t] || next[F.still] < me.state[F.still]) return this.reject(conn, CLOSE.protocol);
    me.state = next;
    me.fresh = true;
  }

  control(me, data, now) {
    const m = data.length <= MAX_WEATHER_BYTES ? parseControl(data) : null;
    if (m?.type === 'weather') return this.weather(me, m, now);
    if (!m || data.length > MAX_CONTROL_BYTES) return this.reject(me.conn, CLOSE.protocol);
    if (m.type === 'ping' && Number.isFinite(m.n)) me.conn.send(JSON.stringify({ type: 'pong', n: m.n, time: this.clock() }));
    else if (m.type === 'idle' && typeof m.on === 'boolean') {
      if (m.on === me.idle) return;
      me.idle = m.on;
      tell(me.room.people, { type: 'idle', id: me.id, on: me.idle }, me);
      if (me.idle ? me.room.source === me || me.room.modeler === me : needsSource(me.room)) this.askWeather(me.room);
    } else if (m.type === 'look') {
      me.looks = Math.min(LOOK_BURST, me.looks + ((now - me.lookAt) / 1000) * LOOK_RATE);
      me.lookAt = now;
      // zahodit zprávu potichu nejde, ostatním by zůstal starý vzhled
      if (--me.looks < 0) return this.reject(me.conn, CLOSE.rate);
      const look = cleanLook(m.look);
      if (JSON.stringify(look) === JSON.stringify(me.look)) return;
      me.look = look;
      tell(me.room.people, { type: 'look', id: me.id, look }, me);
    } else if (m.type === 'renew' && me.owner && cleanKey(m.key)) this.renew(me, m);
    else this.reject(me.conn, CLOSE.protocol);
  }

  join(conn, data, now) {
    const m = typeof data === 'string' && data.length <= MAX_CONTROL_BYTES ? parseControl(data) : null;
    if (m?.type !== 'hello') return this.reject(conn, CLOSE.protocol);
    if (m.v !== PROTOCOL_VERSION) return this.reject(conn, CLOSE.version, 'version');
    const key = cleanKey(m.key), code = key ? roomOf(key) : m.key === undefined ? cleanRoom(m.room) : null;
    if (!code) return this.reject(conn, CLOSE.room, 'room');
    let room = this.rooms.get(code);
    if (!room) {
      if (isPrivateRoom(code) && !key) return this.reject(conn, CLOSE.absent, 'absent');
      if (this.rooms.size >= MAX_ROOMS || !this.mayOpen(conn, now)) return this.reject(conn, CLOSE.busy, 'busy');
      this.rooms.set(code, room = { code, people: new Set(), nextId: 1, source: null, modeler: null, weather: null });
    }
    // správce se vrátil dřív, než server poznal konec starého spojení, nebo skupinu otevřel ve druhém okně
    const old = key && [...room.people].find((p) => p.owner);
    // místo pro správce zůstává volné, jinak by se do vlastní skupiny nemusel vrátit
    const seats = key || !isPrivateRoom(code) || [...room.people].some((p) => p.owner) ? MAX_PEOPLE : MAX_PEOPLE - 1;
    if (!old && room.people.size >= seats) return this.reject(conn, CLOSE.full, 'full');
    const me = {
      conn, room, id: room.nextId++, name: cleanName(m.name), look: cleanLook(m.look), owner: !!key, idle: false,
      state: ZERO_STATE.slice(), sent: ZERO_STATE.slice(), fresh: false, full: true, stuckAt: null, tokens: BURST, at: now, looks: LOOK_BURST, lookAt: now,
      noWeather: false, weatherAt: -Infinity, modelAt: -Infinity,
    };
    // nový člen vstoupí dřív, než starý odejde, aby skupina mezitím nezanikla
    room.people.add(me);
    this.members.set(conn, me);
    conn.send(JSON.stringify({ type: 'welcome', id: me.id, room: room.code, owner: me.owner, people: [...room.people].filter((p) => p !== me && p !== old).map(info) }));
    if (old) this.reject(old.conn, CLOSE.replaced, 'replaced');
    tell(room.people, { type: 'join', ...info(me) }, me);
    if (room.weather) conn.send(room.weather);
    if (needsSource(room)) this.askWeather(room);
  }

  /** Nový odkaz, případně bez jednoho člověka. Starý odkaz přestane platit; kdo je právě odpojený, potřebuje nový. */
  renew(me, m) {
    const { room } = me, code = roomOf(m.key);
    if (this.rooms.has(code)) return this.reject(me.conn, CLOSE.protocol);
    const out = [...room.people].find((p) => p.id === m.remove && p !== me);
    this.rooms.delete(room.code);
    room.code = code;
    this.rooms.set(code, room);
    if (out) this.reject(out.conn, CLOSE.removed, 'removed');
    tell(room.people, { type: 'room', room: code });
  }

  /** počasí přijme jen od člověka, na kterém je řada; server ho sám nestahuje */
  weather(me, m, now) {
    const { room } = me;
    // počasí spočítané simulací platí, jen dokud skutečné nikdo nedodal
    const model = m.model === true;
    if (model ? room.modeler !== me || room.source?.weatherAt > -Infinity : room.source && room.source !== me) return;
    if (m.rows === null) {
      me.noWeather = true;
      if (room.source === me) this.askWeather(room);
      return;
    }
    const real = readWeather(m);
    if (!real) return this.reject(me.conn, CLOSE.protocol);
    const last = model ? 'modelAt' : 'weatherAt';
    if (now - me[last] < WEATHER_MS) return;
    me[last] = now;
    if (!model) { me.noWeather = false; room.source = me; room.modeler = null; }
    const message = { type: 'weather', ...(model ? { model } : {}), ...packWeather(real) };
    room.weather = JSON.stringify(message);
    tell(room.people, message, me);
  }

  /** počasí má na starosti nejdéle připojený člověk, který ho má a okno mu běží */
  askWeather(room) {
    const next = [...room.people].find((p) => !p.noWeather && !p.idle);
    if (!next && room.source && !room.source.noWeather && room.people.has(room.source)) return; // všichni ostatní jsou na tom hůř
    room.source = next ?? null;
    if (next) { next.conn.send('{"type":"source"}'); return; }
    // data nemá nikdo: ať společné počasí počítá jedna simulace, ne každá svoje
    if (room.modeler && !room.modeler.idle && room.people.has(room.modeler)) return;
    room.modeler = [...room.people].find((p) => !p.idle) ?? null;
    room.modeler?.conn.send('{"type":"source","model":true}');
  }

  reject(conn, code, reason) {
    if (reason) conn.send(JSON.stringify({ type: 'error', code: reason }));
    this.leave(conn);
    conn.close(code);
  }

  leave(conn) {
    this.#ended.add(conn);
    const me = this.members.get(conn);
    if (!me) return;
    const { room } = me;
    this.members.delete(conn);
    room.people.delete(me);
    tell(room.people, { type: 'leave', id: me.id });
    if (!room.people.size) this.rooms.delete(room.code);
    else if (room.source === me || room.modeler === me) { if (room.source === me) room.source = null; this.askWeather(room); }
  }

  /** jedna rozesílka: každý dostane změny ostatních v jediné zprávě */
  tick(now) {
    const stuck = [];
    for (const room of this.rooms.values()) {
      const changed = new Map(), whole = new Map();
      for (const p of room.people) if (p.fresh) changed.set(p, encodePerson(p.id, p.sent, p.state));
      for (const to of room.people) {
        // co už ve frontě je, z ní vzít nejde: člověk nejdřív dostane staré zprávy a celý stav až za nimi
        if (to.conn.buffered() > MAX_BUFFERED) {
          to.full = true;
          to.stuckAt ??= now;
          if (now - to.stuckAt >= STUCK_MS) stuck.push(to.conn);
          continue;
        }
        to.stuckAt = null;
        const parts = [];
        for (const p of room.people) {
          if (p === to) continue;
          if (!to.full) { if (changed.has(p)) parts.push(changed.get(p)); continue; }
          if (!p.state[F.t]) continue; // ještě nic neposlal
          if (!whole.has(p)) whole.set(p, encodePerson(p.id, ZERO_STATE, p.state));
          parts.push(whole.get(p));
        }
        if (parts.length) to.conn.send(encodeSnapshot(to.full, parts));
        to.full = false;
      }
      for (const p of changed.keys()) { p.sent = p.state; p.fresh = false; }
    }
    for (const conn of stuck) this.reject(conn, CLOSE.stuck);
  }
}
