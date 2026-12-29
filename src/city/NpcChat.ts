import { Vector3 } from 'three';
import { loadLate } from '../core/loadLate';
import type { GameCtx } from '../core/ctx';
import { getLanguage } from '../i18n';
import type { Ped } from './Pedestrians';
import type { ChatCast } from './chatCzech';
import { LANG_TAG, textDirection } from './chatLanguage';
import { captionPlace, captionSideOf, chatTopics, chatWeather, chooseExchange, type CaptionSide, type ChatContext, type ChatTopic, type UsedExchange } from './chatLogic';
import { groupTogether, type PedGroup } from './pedGroups';

type Texts = typeof import('./chatTexts');
interface Exchange { id: string; lines: readonly string[]; gloss: readonly string[] | null }
export interface Conversation {
  group: PedGroup; speakers: readonly Ped[]; exchange: Exchange; started: number; ends: readonly number[];
  /** Místo rozhovoru; čte ho i zvuk (tlumený hovor skupiny). */
  x: number; y: number; z: number;
  /** Strana titulku v právě zobrazené větě; mění se, až když současná zakryje hlavu. */
  captionSide?: CaptionSide | null; captionLine?: number; captionSpeaker?: Ped;
}
const MAX_TALKS = 16;
/** Plochy na obrazovce, přes které se titulek neklade (dotykové zóny přes půl displeje mezi ně nepatří). */
const PANELS = '#hud > :not(#hud-crosshair, #hud-top-left, #hud-top-right, #hud-captions, #hud-captions-live), #hud-top-left > *, #hud-top-right > *, #hud-captions > *, #stream-status, #touch .touch-stick-base, #touch .touch-btn';
const HEAR_RANGE = 40;
/** Stojící skupina gestikuluje i dál, než kam je ji slyšet. */
const SEE_RANGE = 90;
/** Bez textů (vypnuto nebo se ještě stahují) si lidé povídají jen gesty. */
const SILENT: Exchange = { id: '', lines: ['', '', ''], gloss: null };
const lineSeconds = (line: string) => Math.max(2.4, 1.5 + line.length * 0.055);

/** Kdo může výměnu říct, v pořadí replik: dítě s dospělým začíná dítě, jinak se střídají dospělí. */
export function chatSpeakers<T extends { kind: string }>(members: readonly T[], cast: ChatCast): T[] | null {
  const grown = members.filter((p) => p.kind !== 'child'), child = members.find((p) => p.kind === 'child');
  if (cast === 'family') return child && grown.length ? [child, grown[0]] : null;
  if (grown.length < 2) return null;
  return cast === 'seniors' && !grown.every((p) => p.kind === 'senior') ? null : grown;
}

/** Rozhovory skupin v okolí. Nikoho nepřidává ani nepřesouvá, jen určuje, kdo mluví, a píše titulky. */
export class NpcChat {
  readonly active: Conversation[] = [];
  private texts: Texts | null = null;
  private loading = false;
  private retryAt = 0;
  private memory: UsedExchange[] = [];
  private seed = 193723;
  private nextScan = 0;
  private now = 0;
  private root: HTMLDivElement | null = null;
  private readonly bubbles: { el: HTMLDivElement; text: HTMLSpanElement; gloss: HTMLElement; shown: string }[] = [];
  private readonly point = new Vector3();
  constructor(private readonly ctx: GameCtx, private readonly load: () => Promise<Texts> = () => loadLate(() => import('./chatTexts'))) {}

  update(dt: number, peds: readonly Ped[], now: number, rain: number): void {
    this.now = now;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const talk = this.active[i], { group } = talk, lead = group.members[0];
      const over = now - talk.started >= talk.ends[talk.ends.length - 1];
      if (over || !lead || talk.speakers.some((p) => p.group !== group) || !groupTogether(group, 6)) {
        group.speaker = null;
        // kdo stojí, povídá si dál; za chůze jsou mezi řečmi pauzy
        group.quietUntil = now + (group.standUntil > now + 3 ? 0.8 : 6 + (lead ? lead.seed % 14 : 0));
        this.active.splice(i, 1);
        continue;
      }
      group.speaker = talk.speakers[this.line(talk) % talk.speakers.length];
      talk.x = lead.x; talk.y = lead.y; talk.z = lead.z;
    }
    this.nextScan -= dt;
    if (this.nextScan > 0 || this.active.length >= MAX_TALKS) return;
    this.nextScan = 1;
    const on = this.ctx.settings.ambientChat !== 'off', player = this.ctx.player.pos;
    if (on) this.fetch();
    for (const ped of peds) {
      const group = ped.group;
      if (!group || group.members[0] !== ped || group.quietUntil > now || group.speaker) continue;
      const distance = Math.hypot(ped.x - player.x, ped.z - player.z);
      if (distance > (group.standUntil > now ? SEE_RANGE : HEAR_RANGE) || !groupTogether(group, 5)) continue;
      const pick = on && this.texts && distance <= HEAR_RANGE ? this.choose(group, rain) : null;
      const speakers = pick?.speakers ?? group.members, exchange = pick?.exchange ?? SILENT;
      const ends: number[] = [];
      for (const line of exchange.lines) ends.push((ends[ends.length - 1] ?? 0) + lineSeconds(line));
      group.speaker = speakers[0];
      this.active.push({ group, speakers, exchange, started: now, ends, x: ped.x, y: ped.y, z: ped.z });
      if (this.active.length >= MAX_TALKS) return;
    }
  }

  private fetch(): void {
    if (this.texts || this.loading || this.now < this.retryAt) return;
    this.loading = true;
    this.load().then((texts) => { this.texts = texts; }, () => { this.retryAt = this.now + 30; }).finally(() => { this.loading = false; });
  }

  private choose(group: PedGroup, rain: number): { speakers: readonly Ped[]; exchange: Exchange } | null {
    const texts = this.texts!, player = this.ctx.player.pos, today = this.ctx.time.today;
    const context: ChatContext = { place: group.place, month: today.m, day: today.d, hour: this.ctx.time.hours,
      temp: this.ctx.weather.temp, weather: chatWeather(rain, this.ctx.weather.p.snow) };
    const topics = chatTopics(context), speakers = new Map<ChatCast, Ped[] | null>();
    for (const cast of ['adults', 'family', 'seniors'] as const) speakers.set(cast, chatSpeakers(group.members, cast));
    const czech = group.language === 'cs';
    const all: readonly { id: string; topic: ChatTopic; cast: ChatCast }[] = czech ? texts.CZECH_EXCHANGES : texts.VISITOR_EXCHANGES;
    const possible = all.filter((e) => speakers.get(e.cast));
    // napřed co patří k místu, hodině a počasí, a když už to v okolí zaznělo, běžné řeči
    for (const fits of [(topic: ChatTopic) => topics.includes(topic), (topic: ChatTopic) => topic === 'neighbourhood']) {
      const ids = possible.filter((e) => fits(e.topic)).map((e) => `${group.language}:${e.id}`);
      const selection = chooseExchange(ids, this.memory, { x: player.x, z: player.z }, this.now, this.seed);
      this.seed = selection.seed; this.memory = selection.value.memory;
      const id = selection.value.id?.slice(group.language.length + 1);
      if (!id) continue;
      const own = czech ? texts.CZECH_EXCHANGES.find((e) => e.id === id) : undefined;
      const visitor = own ? undefined : texts.VISITOR_EXCHANGES.find((e) => e.id === id);
      const cast = (own ?? visitor)!.cast, ui = getLanguage();
      const gloss = group.language === ui ? null : own ? own.en : visitor!.lines[ui];
      return { speakers: speakers.get(cast)!, exchange: { id, lines: own?.lines ?? visitor!.lines[group.language], gloss } };
    }
    return null;
  }

  private line(talk: Conversation): number {
    const at = this.now - talk.started, i = talk.ends.findIndex((end) => at < end);
    return i < 0 ? talk.ends.length - 1 : i;
  }

  hide(): void { if (this.root?.firstChild) this.root.replaceChildren(); }

  /** Titulky se mezi snímky nezahazují: stavět je znovu by stálo přepočet stylů a rozložení. */
  render(visible: boolean): void {
    const count = this.place(visible);
    // co zbylo od minula (titulek navíc, nic ke zobrazení) zmizí
    while (this.root && this.root.children.length > count) this.root.lastElementChild!.remove();
  }

  /** Umístí titulky do prvních míst vrstvy a vrátí jejich počet. */
  private place(visible: boolean): number {
    const mode = this.ctx.settings.ambientChat;
    if (visible === false || mode === 'off' || !this.active.length || this.ctx.hud.dialogOpen) return 0;
    const prompt = document.querySelector('#hud-prompt.show');
    const notice = document.querySelector('#hud-notify')?.children.length ?? 0;
    if (notice > 0) return 0;
    const p = this.ctx.player.pos;
    const nearest = this.active.filter((talk) => talk.exchange !== SILENT)
      .map((talk) => ({ talk, distance: Math.hypot(talk.x - p.x, talk.y - p.y, talk.z - p.z) }))
      .filter((item) => item.distance <= 12).sort((a, b) => a.distance - b.distance).slice(0, 2);
    if (nearest.length === 0) return 0;
    if (this.root === null) {
      this.root = document.createElement('div');
      this.root.id = 'npc-chat'; this.root.setAttribute('aria-live', 'off');
      // před panely HUD v dokumentu a bez vlastního z-indexu: panel, který vyskočí mezi snímky, zůstane navrchu
      const hud = document.querySelector('#hud');
      if (hud) hud.before(this.root);
      else document.body.append(this.root);
    }
    const touch = document.body.classList.contains('touch');
    // checkVisibility chybí v Safari před 17.4; tam se skrytý panel s rozměry bere jako obsazené místo
    const panels = [...document.querySelectorAll(PANELS)].filter((el) => el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const view = { width: innerWidth, height: innerHeight };
    let count = 0;
    for (const { talk } of nearest) {
      const index = this.line(talk), ped = talk.speakers[index % talk.speakers.length];
      this.point.set(ped.x, ped.y + ped.look.height + 0.35, ped.z).project(this.ctx.camera);
      if (this.point.z < -1 || this.point.z > 1 || Math.abs(this.point.x) > 0.9 || Math.abs(this.point.y) > 0.75) continue;
      const x = (this.point.x + 1) / 2 * view.width;
      const y = (1 - this.point.y) / 2 * view.height;
      // výzva k akci (u lidí skoro pořád „Oslovit chodce“) má svůj pruh, na počítači dole a na dotyku nahoře
      if (prompt && Math.abs(x / view.width - 0.5) < 0.3 && (touch ? y < view.height * 0.28 : y > view.height * 0.74)) continue;
      const line = this.bubble(count, talk, index, mode === 'translated' ? talk.exchange.gloss?.[index] : undefined);
      // bod je uprostřed spodní hrany titulku; mimo panely, mimo postavu a celý na obrazovce
      const width = line.offsetWidth, height = line.offsetHeight;
      const box = { left: x - width / 2, right: x + width / 2, top: y - height, bottom: y };
      const speaker = this.bodyBox(ped.x, ped.y, ped.z, ped.look.height, view);
      const player = this.playerBox(view);
      if (talk.captionLine !== index || talk.captionSpeaker !== ped) {
        talk.captionSide = null; talk.captionLine = index; talk.captionSpeaker = ped;
      }
      const move = captionPlace(box, panels, view, 6, speaker, player, talk.captionSide);
      if (!move) continue;
      line.style.left = `${x + move.dx}px`; line.style.top = `${y + move.dy}px`;
      if (speaker) talk.captionSide = captionSideOf({ left: box.left + move.dx, right: box.right + move.dx, top: box.top + move.dy, bottom: box.bottom + move.dy }, speaker);
      // další titulek se vyhne i tomuhle, mluvčímu a hráči
      panels.push({ left: box.left + move.dx, right: box.right + move.dx, top: box.top + move.dy, bottom: box.bottom + move.dy } as DOMRect);
      if (speaker) panels.push(speaker as DOMRect);
      if (player) panels.push(player as DOMRect);
      count++;
    }
    return count;
  }

  /** Obraz hráče od paty k temeni; titulek nesmí ležet na jeho hlavě, i když mluvčí stojí před ním. */
  private playerBox(view: { width: number; height: number }): { left: number; right: number; top: number; bottom: number } | null {
    const p = this.ctx.player.pos, height = this.ctx.player.avatar?.height ?? 1.75;
    return this.bodyBox(p.x, p.y, p.z, height, view);
  }

  /** Obraz postavy od paty k temeni; titulek se jí vyhne, i když uhýbá panelu. */
  private bodyBox(x: number, y: number, z: number, height: number, view: { width: number; height: number }): { left: number; right: number; top: number; bottom: number } | null {
    this.point.set(x, y, z).project(this.ctx.camera);
    if (this.point.z < -1 || this.point.z > 1) return null;
    const feetX = (this.point.x + 1) / 2 * view.width, feetY = (1 - this.point.y) / 2 * view.height;
    this.point.set(x, y + height, z).project(this.ctx.camera);
    const headX = (this.point.x + 1) / 2 * view.width, headY = (1 - this.point.y) / 2 * view.height;
    const top = Math.min(feetY, headY), bottom = Math.max(feetY, headY);
    const tall = Math.max(24, bottom - top), wide = Math.max(28, tall * 0.42);
    const cx = (feetX + headX) / 2;
    return { left: cx - wide / 2, right: cx + wide / 2, top: top - 4, bottom: bottom + 4 };
  }

  /** Titulek na daném místě vrstvy; obsah se přepíše, jen když se změnil. */
  private bubble(slot: number, talk: Conversation, index: number, translated: string | undefined): HTMLElement {
    let bubble = this.bubbles[slot];
    if (!bubble) {
      const el = document.createElement('div');
      el.className = 'npc-chat-line';
      const text = document.createElement('span');
      el.append(text);
      bubble = this.bubbles[slot] = { el, text, gloss: document.createElement('small'), shown: '' };
    }
    const { el, text, gloss } = bubble, language = talk.group.language;
    const shown = JSON.stringify([language, talk.exchange.lines[index], translated]);
    if (shown !== bubble.shown) {
      bubble.shown = shown;
      text.lang = LANG_TAG[language]; text.dir = textDirection(language);
      text.textContent = talk.exchange.lines[index];
      if (translated) { gloss.textContent = translated; el.append(gloss); } else gloss.remove();
    }
    if (this.root!.children[slot] !== el) this.root!.insertBefore(el, this.root!.children[slot] ?? null);
    return el;
  }
}
