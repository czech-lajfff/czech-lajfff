// Prototyp společné procházky (#1226): dva a více lidí se ve městě vidí. Modul se stahuje jen s ?spolu=<kód skupiny>.
//   ?spolu=nova                 založí vlastní skupinu, odkaz pro přátele je v telefonu
//   ?spolu#skupina=<kód>        pozvánka od správce skupiny
//   ?spolu=karluv-most          krátký kód jen pro místní zkoušení, bez správce
//   &jmeno=Eva                  nepovinná přezdívka, ukládá se jen v paměti serveru po dobu spojení
//   &server=ws://localhost:8787 místní server (server/spolu); jiný počítač prototyp odmítne
// Do simulace nezasahuje: čte polohu hráče, ostatní kreslí jako samostatné postavy bez kolizí. Postup se s přepínačem neukládá.
import * as THREE from 'three';
import type { Game } from '../core/Game';
import { fmtDist, fmtNum, onLanguageChange } from '../i18n';
import { sharedPieces } from '../player/playerWear';
import { vehicleLights } from '../world/skyLight';
import { inviteLink, keepInvite, keepOwnRoom, newKey, readInvite, serverUrl, soloHref, type Invite } from './address';
import { ServerClock } from './clock';
import { localState, type LocalVehicle } from './localState';
import './panel.css';
import { groupLook } from './groupLook';
import { GroupApp } from './phoneApp';
import {
  PROTOCOL_VERSION, applySnapshot, cleanName, isPrivateRoom, packWeather, parseControl, readWeather, type NetState, type PersonInfo, type ServerMessage,
} from './protocol.mjs';
import { RemotePerson } from './RemotePerson';
import { Sender } from './sender';
import { tt, type TogetherKey } from './strings';

/** po takové odmlce se člověk v seznamu označí (ms); stojící posílá známku života každou sekundu */
const SILENT_MS = 4000;
const PING_MS = 2000;
/** po tolika měřeních bez odpovědi je spojení mrtvé, i když ho prohlížeč ještě drží (10 s) */
const LOST_PINGS = 5;
const RETRY_MS = [1000, 2000, 4000, 8000, 15_000];
const FATAL: Record<string, TogetherKey> = { version: 'version', room: 'refused', full: 'full', busy: 'busy', removed: 'removed', replaced: 'replaced' };

type Phase = 'connecting' | 'reconnecting' | 'online' | 'stopped';

export class Together {
  readonly people = new Map<number, RemotePerson>();
  private readonly infos = new Map<number, PersonInfo>();
  private states = new Map<number, readonly number[]>();
  private socket: WebSocket | null = null;
  private sender = new Sender();
  phase: Phase = 'connecting';
  private problem: TogetherKey | null = null;
  private attempts = 0;
  private lastFrame = 0;
  private pingAt = 0;
  private unanswered = 0;
  private room = '';
  private owner = false;
  /** skupina zatím neexistuje: zkouší se dál, ale s jiným vysvětlením */
  private absent = false;
  private readonly clock = new ServerClock();
  /** server od nás čeká společné počasí; `sentWeather` = poslední odeslané */
  private weatherSource = false;
  /** skutečná data nemá nikdo a společné počasí má počítat naše simulace */
  private modelling = false;
  private sentWeather: unknown;
  /** poslední odeslaný vzhled jako text */
  private sentLook = '';
  /** čísla vozidel, která jsme přivedli (`unit`) */
  private readonly units = new WeakMap<object, number>();
  private lastUnit = 0;
  private readonly app: GroupApp;
  /** poslední naměřená odezva serveru (ms) */
  rtt = NaN;
  /** přijaté a odeslané bajty zpráv bez režie WebSocketu, pro měření */
  readonly traffic = { in: 0, out: 0, messagesIn: 0, messagesOut: 0 };
  private readonly panel = document.createElement('div');
  private panelText = '';
  private readonly text = document.createElement('div');
  /** jen když spojení není: otevře běžnou simulaci z posledního uloženého postupu */
  private readonly solo = document.createElement('button');
  /** na ztrátu spojení se upozorní jednou, ne při každém pokusu */
  private warned = false;
  private animation = 0;
  private retry = 0;
  private readonly euler = new THREE.Euler();

  constructor(private readonly game: Game, private readonly url: string, private invite: Invite, private readonly name: string,
    private readonly store: Storage | null) {
    this.panel.id = 'spolu';
    this.text.setAttribute('role', 'status');
    this.solo.type = 'button';
    this.solo.hidden = true;
    this.solo.onclick = goSolo;
    this.panel.append(this.text, this.solo);
    (document.getElementById('hud-top-right') ?? document.getElementById('hud'))?.append(this.panel);
    this.app = new GroupApp({
      view: () => ({
        online: this.phase === 'online', owner: this.owner, link: isPrivateRoom(this.room) ? inviteLink(location.href, this.room) : null,
        people: [...this.people.values()].map((p) => ({ id: p.id, name: this.nameOf(p.id), where: this.whereIs(p) })),
      }),
      renew: (remove) => this.renew(remove),
      copy: (text) => navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error('schránka není dostupná')),
      goSolo,
    }, () => this.redrawApp());
    game.phone.extraApps.push(this.app);
    // skrytá karta nekreslí snímky, a tak ani neposílá pohyb; spojení drží prohlížeč
    document.addEventListener('visibilitychange', () => this.sendIdle());
    onLanguageChange.push(() => {
      for (const p of this.people.values()) p.rename(this.nameOf(p.id));
      this.drawPanel();
    });
    this.animation = requestAnimationFrame(this.frame);
    game.onTitleSuspended = suspended => {
      if (suspended) {
        cancelAnimationFrame(this.animation);
        clearTimeout(this.retry);
        const ws = this.socket;
        this.socket = null;
        ws?.close();
        this.owner = false;
        this.rtt = NaN;
        this.clear();
        this.phase = this.problem ? 'stopped' : 'connecting';
      } else {
        this.lastFrame = performance.now();
        this.animation = requestAnimationFrame(this.frame);
      }
    };
  }

  /** bez spojení: člověk chodí sám a musí to vědět */
  get alone(): boolean { return this.phase === 'reconnecting' || this.phase === 'stopped'; }

  private redrawApp(): void { if (this.app.shown) this.game.phone.refresh(); }
  private sendIdle(): void { if (this.phase === 'online') this.send(JSON.stringify({ type: 'idle', on: document.hidden })); }

  private renew(remove?: number): void {
    if (!this.owner || this.phase !== 'online') return;
    // Klíč se vymění hned: kdyby se spojení přerušilo, otevře správce raději novou prázdnou skupinu než tu se starým odkazem.
    const key = newKey();
    this.invite = { key };
    keepInvite(this.store, this.invite);
    this.send(JSON.stringify({ type: 'renew', key, remove }));
  }

  private nameOf(id: number): string { return cleanName(this.infos.get(id)?.name) || tt('guest', { id }); }

  private connect(): void {
    const ws = this.socket = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      if (this.socket !== ws) return;
      this.absent = false;
      const look = this.look();
      this.sentLook = JSON.stringify(look);
      this.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, ...this.invite, name: this.name, look }));
    };
    ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (this.socket !== ws) return;
      this.traffic.messagesIn++;
      this.traffic.in += typeof e.data === 'string' ? e.data.length : e.data.byteLength;
      try {
        if (typeof e.data === 'string') this.control(parseControl(e.data) as ServerMessage | null);
        else this.snapshot(new Uint8Array(e.data));
      } catch (error) {
        console.warn('Společná procházka: nesrozumitelná zpráva', error);
        ws.close();
      }
    };
    ws.onclose = () => { if (this.socket === ws) this.lost(); };
  }

  /** co má člověk na sobě, bez uložené hodnosti a bez čehokoli dalšího z uloženého postupu */
  private look(): object {
    return sharedPieces(this.game.player.worn);
  }

  /** změna oblečení v nabídce i přechod na zimní kabát; posílá se nejvýš jednou za `PING_MS`, tažení posuvníku tak síť nezahltí */
  private shareLook(): void {
    const look = this.look(), text = JSON.stringify(look);
    if (text === this.sentLook) return;
    this.sentLook = text;
    this.send(JSON.stringify({ type: 'look', look }));
  }

  private send(data: string | Uint8Array<ArrayBuffer>): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(data);
    this.traffic.messagesOut++;
    this.traffic.out += data.length;
  }

  private control(m: ServerMessage | null): void {
    if (!m) throw new Error('neplatný text');
    if (m.type === 'welcome') {
      this.clear();
      this.sender = new Sender();
      this.phase = 'online';
      this.attempts = 0;
      this.pingAt = 0;
      this.unanswered = 0;
      this.warned = false;
      this.room = m.room;
      this.owner = m.owner;
      if (m.owner) keepOwnRoom(this.store, m.room);
      this.weatherSource = this.modelling = false;
      this.sentWeather = undefined;
      this.game.player.setGuise((look) => groupLook(look, m.id));
      for (const p of m.people) this.add(p);
      if (document.hidden) this.sendIdle();
      this.redrawApp();
    } else if (m.type === 'join') {
      this.add(m);
      this.game.hud.notify(tt('joined', { name: this.nameOf(m.id) }), 'good');
      this.redrawApp();
    } else if (m.type === 'leave') {
      if (this.infos.has(m.id)) this.game.hud.notify(tt('left', { name: this.nameOf(m.id) }));
      this.remove(m.id);
      this.redrawApp();
    } else if (m.type === 'idle') {
      const info = this.infos.get(m.id);
      if (info) this.infos.set(m.id, { ...info, idle: m.on });
    } else if (m.type === 'look') {
      const info = this.infos.get(m.id);
      if (info) this.infos.set(m.id, { ...info, look: m.look });
      this.people.get(m.id)?.redress(m.look);
    } else if (m.type === 'room') {
      this.room = m.room;
      if (this.owner) keepOwnRoom(this.store, m.room);
      else keepInvite(this.store, this.invite = { room: m.room });
      this.redrawApp();
    } else if (m.type === 'source') {
      this.weatherSource = true;
      this.modelling = !!m.model;
      if (!m.model) this.sentWeather = undefined;
    } else if (m.type === 'weather') {
      this.modelling = false;
      // spočítané počasí skutečným datům, která dorazí později, nebrání
      if (!m.model) this.weatherSource = false;
      const shared = readWeather(m);
      if (shared) this.game.city.shareWeather(shared);
    } else if (m.type === 'pong') {
      this.unanswered = 0;
      this.rtt = performance.now() - m.n;
      this.game.time.skew = this.clock.add(this.rtt, m.time, Date.now());
    } else if (m.type === 'error') {
      if (m.code === 'absent') this.absent = true;
      else this.problem = FATAL[m.code] ?? 'refused';
    }
  }

  private snapshot(bytes: Uint8Array): void {
    const now = performance.now();
    for (const id of applySnapshot(bytes, this.states)) this.people.get(id)?.track.push(this.states.get(id) as NetState, now);
  }

  private add(info: PersonInfo): void {
    this.remove(info.id);
    this.infos.set(info.id, info);
    const person = new RemotePerson(info.id, info.look, this.nameOf(info.id));
    this.people.set(info.id, person);
    this.game.scene.add(person.root);
  }

  private remove(id: number): void {
    this.people.get(id)?.dispose();
    this.people.delete(id);
    this.infos.delete(id);
    this.states.delete(id);
  }

  private clear(): void {
    for (const id of [...this.people.keys()]) this.remove(id);
    this.states = new Map();
  }

  /** výpadek: ostatní zmizí, vlastní simulace běží dál a spojení se zkouší znovu; po odmítnutí serverem už ne */
  private lost(): void {
    this.owner = false;
    this.socket = null;
    this.rtt = NaN;
    this.clear();
    this.phase = this.problem ? 'stopped' : 'reconnecting';
    this.redrawApp();
    if (!this.warned) { this.warned = true; this.game.hud.notify(tt('solo'), 'bad', 12_000); }
    if (this.problem) return;
    this.retry = window.setTimeout(() => this.connect(), RETRY_MS[Math.min(this.attempts++, RETRY_MS.length - 1)] * (0.8 + Math.random() * 0.4));
  }

  /** vlastní smyčka: běží i v pauze, takže ostatní chodí dál a server ví, že jste zůstali stát */
  private readonly frame = (): void => {
    this.animation = requestAnimationFrame(this.frame);
    const now = performance.now(), dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const game = this.game;
    if (!game.simTime) return; // úvodní nabídka: připojit se až po vstupu do města
    if (!this.socket && this.phase === 'connecting') this.connect();
    if (this.phase === 'online') {
      const message = this.sender.next(this.own(), now);
      if (message) this.send(message);
      if (now >= this.pingAt) {
        this.pingAt = now + PING_MS;
        // tiché spojení prohlížeč sám nemusí poznat celé minuty
        if (this.unanswered++ >= LOST_PINGS) { const ws = this.socket; this.lost(); ws?.close(); return; }
        this.send(JSON.stringify({ type: 'ping', n: now }));
        this.shareLook();
        this.shareWeather();
      }
    }
    for (const p of this.people.values()) p.update(now, dt, game.outdoors);
    this.drawPanel();
  };

  /**
   * Počasí skupiny: stejná řada pro všechny, aby jednomu nepršelo a druhému ano. Bez vlastních dat přijde na řadu další člověk;
   * když je nemá nikdo, pošle server pověření `model` a společné počasí spočítá simulace jednoho z nich.
   */
  private shareWeather(): void {
    if (!this.weatherSource) return;
    const { city } = this.game, own = city.ownWeather;
    // hodnotu mimo meze by server odmítl ukončením spojení, a to po každém připojení znovu; taková data jako by nebyla
    const packed = own && packWeather(own), valid = packed && readWeather(packed);
    if (this.modelling && !valid) {
      const model = city.modelForGroup(), computed = model && packWeather(model), shared = computed && readWeather(computed);
      if (!shared) return;
      city.shareWeather(shared);
      this.send(JSON.stringify({ type: 'weather', model: true, ...computed }));
      return;
    }
    if (own === this.sentWeather) return;
    this.sentWeather = own;
    if (valid) { this.modelling = false; city.shareWeather(null); }
    this.send(JSON.stringify({ type: 'weather', ...(valid ? packed : { rows: null }) }));
  }

  private whereIs(p: RemotePerson): string {
    if (this.infos.get(p.id)?.idle) return tt('background');
    if (p.track.silence(performance.now()) > SILENT_MS) return tt('silent');
    const me = this.game.cityPos;
    return p.pose ? fmtDist(Math.hypot(p.pose.x - me.x, p.pose.z - me.z)) : tt('away');
  }

  private own(): NetState {
    const { player, vehicles, outdoors, sky, city } = this.game, v = vehicles.current;
    let vehicle: LocalVehicle | null = v;
    if (v?.kind === 'plane') {
      const e = this.euler.setFromQuaternion(v.quat, 'YXZ');
      vehicle = { ...v, attitude: { heading: e.y, pitch: e.x, roll: e.z } } as LocalVehicle;
    }
    if (v && !this.units.has(v)) this.units.set(v, this.lastUnit = (this.lastUnit % 0xffff) + 1);
    return localState(player, vehicle, outdoors, vehicleLights(sky.night, city.weather.type === 'fog') >= 0.3, v ? this.units.get(v) : 0);
  }

  private drawPanel(): void {
    // na dotyku jen to, co se mění: panel je malý mezi joystickem a tlačítky a vypnutí ukládání říká i pauza
    const brief = this.phase === 'online' && this.game.touch;
    const lines = brief ? [] : [tt('title')];
    if (this.phase === 'stopped') lines.push(tt(this.problem ?? 'refused'));
    else if (this.phase !== 'online') lines.push(tt(this.absent ? 'waiting' : this.phase));
    else {
      for (const p of this.people.values()) lines.push(`${this.nameOf(p.id)} · ${this.whereIs(p)}`);
      if (!this.people.size) lines.push(tt('alone'));
      if (Number.isFinite(this.rtt)) lines.push(tt('ping', { ms: fmtNum(this.rtt) }));
    }
    if (!brief) lines.push(tt(this.alone ? 'solo' : 'prototype'));
    const text = lines.join('\n');
    if (text === this.panelText) return;
    this.text.textContent = this.panelText = text;
    this.solo.textContent = tt('goSolo');
    this.solo.title = tt('goSoloHint');
    this.solo.hidden = !this.alone;
  }
}

declare global {
  interface Window { spolu?: Together }
}

const goSolo = (): void => location.assign(soloHref(location.href));

function tabStorage(): Storage | null {
  try { return sessionStorage; } catch { return null; }
}

/** Zapne prototyp podle adresy; s neplatným odkazem nebo serverem jen vysvětlí proč a simulace běží sama i s ukládáním. */
export function walkTogether(game: Game): void {
  const here = new URL(location.href), store = tabStorage();
  const invite = readInvite(here, store), url = serverUrl(here.searchParams.get('server'));
  // pozvánka nemá zůstat v adresním řádku ani v historii karty
  if (here.hash) history.replaceState(history.state, '', here.pathname + here.search);
  // Další pozvánka vložená do téže karty se liší jen částí za #, stránka by se kvůli ní sama nenačetla.
  addEventListener('hashchange', () => {
    if (!new URLSearchParams(location.hash.slice(1)).has('skupina')) return;
    game.save(); // s neplatným odkazem se ukládá jako obvykle, v dočasné relaci se nic nestane
    location.reload();
  });
  if (!invite || !url) {
    // v úvodní nabídce není oznámení vidět
    void game.waitSim(0.5).then(() => game.hud.notify(tt(invite ? 'badServer' : 'badRoom'), 'bad', 12_000));
    return;
  }
  // Relace je dočasná od začátku, ne až po připojení: jinak by se uložila jen její část podle toho, kdy se server ozval.
  const together: Together = window.spolu = new Together(game, url, invite, cleanName(here.searchParams.get('jmeno')), store);
  game.makeTemporary(() => together.alone ? `${tt('solo')} ${tt('goSoloHint')}` : tt('prototype'),
    () => together.alone ? { label: tt('goSolo'), run: goSolo } : null);
}
