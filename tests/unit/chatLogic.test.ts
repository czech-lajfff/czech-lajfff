import { describe, expect, it } from 'vitest';
import { VISITOR_ORIGINS, VISITOR_SHARE_TOTAL } from '../../src/data/visitorOrigins';
import { advanceChat, captionPlace, captionSideOf, chatTopics, chatWeather, chooseExchange, chooseVisitorOrigin, createChatGroup, touristProbability, type ChatContext } from '../../src/city/chatLogic';
import { generatePerson, type DressWeather, type PersonLook } from '../../src/people/generator';
import { temperatureAt } from '../../src/city/weatherModel';

const residential: ChatContext = { place: { kind: 'residential' }, month: 8, hour: 10, temp: 22, weather: 'clear' };

describe('výběr původu a rozhovorů', () => {
  it('během 10 000 výběrů odpovídá normalizovaným podílům nerezidentů do jednoho procentního bodu', () => {
    let seed = 123456789;
    const counts = new Map<string, number>();
    for (let i = 0; i < 10_000; i++) {
      const choice = chooseVisitorOrigin(seed); seed = choice.seed;
      counts.set(choice.value.id, (counts.get(choice.value.id) ?? 0) + 1);
    }
    expect(VISITOR_SHARE_TOTAL).toBeCloseTo(100.1, 8);
    for (const origin of VISITOR_ORIGINS) {
      const measured = (counts.get(origin.id) ?? 0) / 10_000;
      expect(Math.abs(measured - origin.share / VISITOR_SHARE_TOTAL), origin.id).toBeLessThanOrEqual(0.01);
    }
  });
  it('sídliště je téměř celé české; turistické oblasti převažují i v zimě', () => {
    let seed = 1984, locals = 0;
    for (let i = 0; i < 10_000; i++) {
      const choice = createChatGroup(residential, 3, seed); seed = choice.seed;
      if (choice.value.language === 'cs') locals++;
    }
    expect(locals).toBeGreaterThan(9600);
    expect(touristProbability({ kind: 'castle' }, 1)).toBeGreaterThan(0.5);
    expect(touristProbability({ kind: 'street', streetName: 'Karlova', historicCore: true }, 7)).toBeGreaterThan(0.5);
    expect(touristProbability({ kind: 'street', streetName: 'Karlova', historicCore: false }, 7)).toBeLessThan(0.5);
    expect(touristProbability({ kind: 'hotel' }, 7)).toBeGreaterThan(touristProbability({ kind: 'hotel' }, 1));
    expect(touristProbability({ kind: 'hotel' }, 12)).toBeGreaterThan(touristProbability({ kind: 'hotel' }, 2));
  });
  it('skupina střídá mluvčí a po celý rozhovor zachová jazyk', () => {
    let group = createChatGroup({ ...residential, place: { kind: 'hotel' } }, 3, 5).value;
    const language = group.language, speakers = [];
    for (let i = 0; i < 9; i++) { const next = advanceChat(group); speakers.push(next.speaker); group = next.group; expect(group.language).toBe(language); }
    expect(speakers).toEqual([0, 1, 2, 0, 1, 2, 0, 1, 2]);
  });
  it('téma nabízí závislost na místě, hodině, počasí a ročním období', () => {
    expect(chatTopics({ place: { kind: 'hotel' }, month: 12, hour: 20, temp: -2, weather: 'snow' })).toEqual(['hotel', 'weather', 'winter', 'evening']);
    expect(chatTopics({ place: { kind: 'transit' }, month: 7, hour: 10, temp: 27, weather: 'clear' })).toEqual(['commute', 'summer', 'morning']);
  });
  it('o vedru se mluví jen za skutečného tepla ve dne a bez deště, o zimě jen v chladu', () => {
    const street = (month: number, hour: number, temp: number, rain = 0, snow = 0) => chatTopics({ place: { kind: 'street' }, month, hour, temp, weather: chatWeather(rain, snow) });
    // červnový déšť v noci
    expect(street(6, 23, 15, 0.8)).toEqual(['weather', 'evening']);
    // teplé poledne, i mimo letní měsíce
    expect(street(7, 12, 29)).toEqual(['summer']);
    expect(street(5, 14, 27)).toEqual(['summer']);
    // horká noc, horko s mrholením a s deštěm
    expect(street(7, 23, 27)).toEqual(['evening']);
    expect(street(7, 14, 27, 0.1)).toEqual(['neighbourhood']);
    expect(street(7, 14, 27, 0.6)).toEqual(['weather']);
    // chladný srpnový večer a chladné letní poledne
    expect(street(8, 21, 14)).toEqual(['evening']);
    expect(street(7, 12, 18)).toEqual(['neighbourhood']);
    // prosinec: mráz, sníh a obleva
    expect(street(12, 12, 1)).toEqual(['winter']);
    expect(street(12, 12, -3, 0, 0.7)).toEqual(['weather', 'winter']);
    expect(street(12, 12, 10)).toEqual(['neighbourhood']);
    // mrazivé říjnové ráno
    expect(street(10, 7, 1)).toEqual(['winter', 'morning']);
  });
  it('oblečení se řídí teplotou v danou hodinu a počasím', () => {
    const share = (w: DressWeather, f: (l: PersonLook) => boolean) => { let n = 0; for (let i = 0; i < 2000; i++) if (f(generatePerson(i, w))) n++; return n / 2000; };
    const warm = (l: PersonLook) => l.outfit.top === 'jacket' || l.outfit.top === 'coat', light = (l: PersonLook) => l.outfit.top === 'tshirt' || l.outfit.top === 'shirt';
    const shorts = (l: PersonLook) => l.outfit.bottom === 'shorts', june = temperatureAt(5, 23, 1, 0), august = temperatureAt(7, 22, 0, -3);
    expect(june).toBeLessThan(18); expect(august).toBeLessThan(18);
    // červnový déšť v noci
    expect(share({ temp: june, rain: 0.8, month: 6 }, warm)).toBeGreaterThan(0.6);
    expect(share({ temp: june, rain: 0.8, month: 6 }, shorts)).toBe(0);
    // teplé poledne
    expect(share({ temp: 29, month: 7 }, light)).toBe(1);
    expect(share({ temp: 29, month: 7 }, shorts)).toBeGreaterThan(0.2);
    // chladný srpnový večer: víc bund než v poledne
    expect(share({ temp: 13, month: 8 }, warm)).toBeGreaterThan(0.5);
    // prosinec
    expect(share({ temp: 1, month: 12 }, warm)).toBeGreaterThan(0.95);
    expect(share({ temp: 1, month: 12 }, (l) => l.outfit.winter)).toBeGreaterThan(0.2);
  });
  it('v okolí hráče nezopakuje výměnu po dobu deseti minut ani mezi skupinami', () => {
    const first = chooseExchange(['a'], [], { x: 0, z: 0 }, 100, 1);
    expect(first.value.id).toBe('a');
    const blocked = chooseExchange(['a'], first.value.memory, { x: 100, z: 0 }, 699.9, first.seed);
    expect(blocked.value.id).toBeNull();
    const released = chooseExchange(['a'], blocked.value.memory, { x: 100, z: 0 }, 700, blocked.seed);
    expect(released.value.id).toBe('a');
    const elsewhere = chooseExchange(['a'], first.value.memory, { x: 151, z: 0 }, 101, first.seed);
    expect(elsewhere.value.id).toBe('a');
  });
});

describe('místo titulku mimo panely', () => {
  const box = (left: number, top: number, w: number, h: number) => ({ left, right: left + w, top, bottom: top + h });
  const view = { width: 360, height: 740 };
  const placed = (b: ReturnType<typeof box>, panels: ReturnType<typeof box>[]) => {
    const move = captionPlace(b, panels, view);
    return move && box(b.left + move.dx, b.top + move.dy, b.right - b.left, b.bottom - b.top);
  };
  it('volné místo nemění a od kraje titulek přisune dovnitř', () => {
    expect(captionPlace(box(100, 300, 160, 60), [], view)).toEqual({ dx: 0, dy: 0 });
    expect(placed(box(-40, -10, 160, 60), [])).toEqual(box(6, 6, 160, 60));
  });
  it('nejdřív ustoupí pod panel, pak vedle něj', () => {
    const panel = box(0, 0, 360, 200);
    expect(placed(box(100, 160, 160, 60), [panel])).toEqual(box(100, 206, 160, 60));
    const tall = box(200, 0, 160, 740);
    expect(placed(box(150, 300, 160, 60), [tall])).toEqual(box(34, 300, 160, 60));
  });
  it('kam se celý nevejde, tam není', () => {
    expect(captionPlace(box(100, 300, 160, 60), [box(0, 0, 360, 740)], view)).toBeNull();
    expect(captionPlace(box(0, 300, 400, 60), [], view)).toBeNull();
  });
  it('postavu nepřekryje: uhne vedle hlavy, i když panel tlačí titulek dolů', () => {
    const clear = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
      a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
    const speaker = box(150, 300, 60, 180);
    const overHead = box(110, 250, 140, 90);
    const beside = captionPlace(overHead, [], view, 6, speaker);
    expect(beside).not.toBeNull();
    expect(clear(box(overHead.left + beside!.dx, overHead.top + beside!.dy, 140, 90), speaker)).toBe(true);
    const panel = box(12, 80, 200, 150);
    const underPanel = box(110, 200, 140, 90);
    const moved = captionPlace(underPanel, [panel], view, 6, speaker);
    expect(moved).not.toBeNull();
    const placed = box(underPanel.left + moved!.dx, underPanel.top + moved!.dy, 140, 90);
    expect(clear(placed, panel)).toBe(true);
    expect(clear(placed, speaker)).toBe(true);
  });
  it('hráče nepřekryje, i když mluvčí stojí před ním', () => {
    const clear = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
      a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
    const speaker = box(168, 210, 36, 90);
    const player = box(140, 280, 80, 220);
    const overHead = box(118, 250, 140, 90);
    const moved = captionPlace(overHead, [], view, 6, speaker, player);
    expect(moved).not.toBeNull();
    const placedBox = box(overHead.left + moved!.dx, overHead.top + moved!.dy, 140, 90);
    expect(clear(placedBox, speaker)).toBe(true);
    expect(clear(placedBox, player)).toBe(true);
  });
  it('během věty drží stranu, dokud současná nezakryje hlavu', () => {
    const wide = { width: 800, height: 360 };
    const at = (b: ReturnType<typeof box>, speaker: ReturnType<typeof box>, prefer?: 'left' | 'right' | null) => {
      const move = captionPlace(b, [], wide, 6, speaker, null, prefer);
      return move && box(b.left + move.dx, b.top + move.dy, b.right - b.left, b.bottom - b.top);
    };
    const nearEdge = box(640, 140, 40, 160);
    const overEdge = box(560, 80, 140, 70);
    const first = at(overEdge, nearEdge);
    expect(first).not.toBeNull();
    expect(captionSideOf(first!, nearEdge)).toBe('left');
    const stepped = box(600, 140, 40, 160);
    const overStepped = box(520, 80, 140, 70);
    const jumped = at(overStepped, stepped);
    expect(captionSideOf(jumped!, stepped)).toBe('right');
    const held = at(overStepped, stepped, 'left');
    expect(captionSideOf(held!, stepped)).toBe('left');
    const blocked = captionPlace(overStepped, [box(0, 60, 460, 200)], wide, 6, stepped, null, 'left');
    expect(blocked).not.toBeNull();
    const switched = box(overStepped.left + blocked!.dx, overStepped.top + blocked!.dy, 140, 70);
    expect(captionSideOf(switched, stepped)).toBe('right');
  });
});
