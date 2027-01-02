import { describe, expect, it, vi } from 'vitest';
import { HUD } from '../../src/ui/HUD';
import { freeSpace, wholeSpace } from '../../src/ui/touchNotices';
import { NoticeQueue, noticeTime, readingTime } from '../../src/ui/noticeQueue';

const note = (text: string, kind: 'info' | 'good' | 'bad' = 'info') => ({ text, kind, ms: 3500 });

describe('fronta oznámení', () => {
  it('ukáže nejvýš dvě najednou a ostatní vydá postupně, žádné neztratí', () => {
    const queue = new NoticeQueue();
    for (const text of ['a', 'b', 'c', 'd', 'e']) queue.add(note(text));
    expect(queue.next(0)?.text).toBe('a');
    expect(queue.next(1)?.text).toBe('b');
    expect(queue.next(2)).toBeNull();
    // telefon má místo jen na jedno
    expect(queue.next(1, 1)).toBeNull();
    expect(queue.size).toBe(3);
    expect([queue.next(1), queue.next(1), queue.next(1), queue.next(1)].map((n) => n?.text)).toEqual(['c', 'd', 'e', undefined]);
  });

  it('po změně jazyka sloučí čekající shodu, pustí další zprávu a uklidí všechny uzly', () => {
    const queue = new NoticeQueue(), nodes = new Set<object>();
    const hud = Object.assign(Object.create(HUD.prototype), {
      noticeQueue: queue, shownNotices: new Map(), phone: { matches: false },
      touchNotices: { update() {} },
      noticeTimer: setInterval(() => {}, 60000), notifyBox: { append: (el: object) => nodes.add(el) },
      noticeElement: () => ({ isConnected: true, remove() { nodes.delete(this); } }),
    });
    let text = 'Uloženo';
    queue.add(note('A'));
    queue.add(note('Saved'));
    queue.add({ ...note(''), get text() { return text; } });
    queue.add(note('D'));
    hud.pumpNotices();
    text = 'Saved';
    hud.shownNotices.get('A').until = 0;
    hud.pumpNotices();
    expect([...hud.shownNotices.keys()]).toEqual(['Saved', 'D']);
    expect(nodes.size).toBe(2);
    for (const shown of hud.shownNotices.values()) shown.until = 0;
    hud.pumpNotices();
    expect(nodes.size).toBe(0);
    expect(hud.noticeTimer).toBe(0);
  });

  /** HUD v malém okně s klávesnicí; `fits` říká, kolik oznámení se do volného místa vejde celých. */
  function smallWindow(fits: number, mode = 'foot', texts = ['a', 'b', 'c']) {
    const queue = new NoticeQueue(), nodes = new Set<object>(), placed: boolean[] = [];
    vi.stubGlobal('document', { body: { classList: { contains: () => false } } });
    vi.stubGlobal('innerHeight', 568);
    vi.stubGlobal('innerWidth', 320);
    vi.stubGlobal('getComputedStyle', () => ({ lineHeight: '18px' }));
    const hud = Object.assign(Object.create(HUD.prototype), {
      noticeQueue: queue, shownNotices: new Map(), phone: { matches: true }, noticeReadingUntil: new WeakMap(), noNoticeRoom: '', streamLoading: false,
      touchNotices: { update: (on: boolean) => placed.push(on) },
      noticeTimer: setInterval(() => {}, 60000),
      notifyBox: {
        append: (el: object) => nodes.add(el), hasAttribute: () => false, parentElement: { dataset: { mode } },
        style: { getPropertyValue: () => '100px' }, clientHeight: fits * 45, get scrollHeight() { return nodes.size * 45; },
      },
      noticeElement: ({ text }: { text: string }) => ({ isConnected: true, lastElementChild: { scrollHeight: text.startsWith('dlouhé') ? 72 : 18 }, remove() { nodes.delete(this); } }),
    });
    for (const text of texts) queue.add(note(text));
    hud.pumpNotices();
    const shown = () => [...hud.shownNotices.keys()];
    const end = () => { clearInterval(hud.noticeTimer); vi.unstubAllGlobals(); };
    return { hud, queue, shown, placed, end };
  }

  it('v malém okně s klávesnicí hledá volné místo a ukáže nejvýš dvě', () => {
    const { queue, shown, placed, end } = smallWindow(3);
    expect(shown()).toEqual(['a', 'b']);
    expect(queue.size).toBe(1);
    expect(placed).toEqual([true]);
    end();
  });

  it('druhé oznámení, které by se ořízlo, počká ve frontě a nestárne', () => {
    const { hud, queue, shown, end } = smallWindow(1);
    hud.pumpNotices();
    expect(shown()).toEqual(['a']);
    expect(queue.size).toBe(2);
    hud.shownNotices.get('a').until = 0;
    hud.pumpNotices();
    expect(shown()).toEqual(['b']);
    end();
  });

  it('v letadle na nízkém okně je jedno a ostatní čekají', () => {
    const { queue, shown, end } = smallWindow(3, 'flight');
    expect(shown()).toEqual(['a']);
    expect(queue.size).toBe(2);
    end();
  });

  it('oznámení delší než dva řádky je na obrazovce samo, ať stojí první, nebo druhé', () => {
    for (const texts of [['dlouhé', 'b'], ['a', 'dlouhé']]) {
      const { queue, shown, end } = smallWindow(3, 'foot', texts);
      expect(shown()).toEqual([texts[0]]);
      expect(queue.size).toBe(1);
      end();
    }
  });

  it('dlouhý text dostane čas na přečtení, krátký si nechá svůj', () => {
    expect(readingTime(note('x'.repeat(200)))).toBe(9200);
    expect(readingTime(note('a'))).toBe(3500);
  });

  it('pátrání, chyba a stav za letu předběhnou uvítání i informaci', () => {
    const queue = new NoticeQueue();
    queue.add(note('vítej'));
    queue.add(note('informace'));
    queue.add({ ...note('pátrání'), source: 'urgent' });
    queue.add(note('nehoda', 'bad'));
    queue.add({ ...note('podvozek'), source: 'urgent' });
    expect([1, 2, 3, 4, 5].map(() => queue.next(0)?.text)).toEqual(['pátrání', 'nehoda', 'podvozek', 'vítej', 'informace']);
  });

  it('krátké oznámení vezme i úzký pruh, dlouhé potřebuje širší a zkrácené se nikam nedá', () => {
    const screen = { left: 8, right: 836, top: 8, bottom: 382 };
    // volný jen pruh 240 px
    const strip = [{ left: 248, right: 836, top: 8, bottom: 382 }];
    expect(wholeSpace(strip, screen, () => 40)).toMatchObject({ left: 8, right: 248 });
    // nízké místo přes celou šířku: ve 300 px se nevejde, ve 360 ano
    const low = [{ left: 8, right: 836, top: 88, bottom: 382 }];
    expect(wholeSpace(low, screen, width => width >= 360 ? 70 : 100)).toMatchObject({ top: 8, bottom: 88, right: expect.any(Number) });
    expect(wholeSpace(low, screen, () => 100)).toBeUndefined();
    // jediná mezera 280 × 80: mezi zkoušenými 300 a 240 px, celé se vejde až od 260
    const gap = [{ left: 288, right: 836, top: 8, bottom: 382 }, { left: 8, right: 288, top: 88, bottom: 382 }];
    expect(wholeSpace(gap, screen, width => width >= 260 ? 70 : 100)).toMatchObject({ left: 8, right: 288, top: 8, bottom: 88 });
  });

  it('rady k opuštěnému vozidlu vyhodí z fronty a jiné nechá', () => {
    const queue = new NoticeQueue();
    queue.add({ ...note('majáky'), source: 'vehicle-hint' });
    queue.add(note('uloženo'));
    queue.add({ ...note('klapky'), source: 'vehicle-hint' });
    queue.removeSource('vehicle-hint');
    expect(queue.size).toBe(1);
    expect(queue.next(0)?.text).toBe('uloženo');
  });

  it('do mezery nižší než první oznámení ho nedá', () => {
    const screen = { left: 8, right: 312, top: 8, bottom: 560 };
    // jediná volná mezera má 50 px
    const blocked = [{ left: 8, right: 312, top: 8, bottom: 200 }, { left: 8, right: 312, top: 250, bottom: 560 }];
    expect(freeSpace([...blocked], screen)).toMatchObject({ top: 200, bottom: 250 });
    expect(freeSpace([...blocked], screen, 54)).toBeUndefined();
  });

  it('potíže předběhnou ostatní, stejný text nečeká dvakrát', () => {
    const queue = new NoticeQueue();
    for (const n of [note('a'), note('x', 'bad'), note('a'), note('y', 'bad'), note('b', 'good')]) queue.add(n);
    expect([1, 2, 3, 4].map(() => queue.next(0)?.text)).toEqual(['x', 'y', 'a', 'b']);
    expect(queue.next(0)).toBeNull();
  });

  it('přerušená zpráva pokračuje před čekajícími zprávami stejné priority', () => {
    const queue = new NoticeQueue();
    queue.add(note('C'));
    queue.add(note('potíž', 'bad'));
    queue.add(note('B'), true);
    expect([1, 2, 3].map(() => queue.next(0)?.text)).toEqual(['potíž', 'B', 'C']);
  });

  it('při čekání zkrátí dobu jen na dobu čtení a krátkou zprávu nikdy neprodlouží', () => {
    expect(noticeTime(note('a'), false)).toBe(3500);
    expect(noticeTime(note('a'), true)).toBe(2200);
    expect(noticeTime({ text: 'x'.repeat(80), ms: 7000 }, true)).toBe(4400);
    expect(noticeTime({ text: 'x'.repeat(80), ms: 1000 }, true)).toBe(1000);
  });
});

it('odvolání rady k předchozímu záběru nechá ostatní zprávy ve frontě', () => {
  const queue = new NoticeQueue();
  queue.add(note('jízdné'));
  queue.add(note('namiř výš'));
  queue.add(note('fotopas', 'good'));
  queue.remove('namiř výš');
  queue.remove('už zmizela');
  expect([queue.next(0)?.text, queue.next(0)?.text, queue.next(0)]).toEqual(['jízdné', 'fotopas', null]);
});

it('pozvánka počká na okolí a neblokuje důležitou hlášku', () => {
  const queue = new NoticeQueue();
  const invite = { text: 'Pozvánka', kind: 'good', ms: 7000, source: 'seasonal-invite' } as const;
  const trouble = { text: 'Okolí se nepodařilo načíst', kind: 'bad', ms: 8000, source: 'stream-trouble' } as const;
  queue.add(invite);
  queue.add(trouble);
  expect(queue.hasReady(true)).toBe(true);
  expect(queue.next(0, 1, true)).toEqual(trouble);
  expect(queue.hasReady(true)).toBe(false);
  expect(queue.hasReady(false)).toBe(true);
  expect(queue.next(0, 1, true)).toBeNull();
  expect(queue.next(0, 1, false)).toEqual(invite);
});
