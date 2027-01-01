import { describe, expect, it } from 'vitest';
import { HUD } from '../../src/ui/HUD';
import { NoticeQueue, noticeTime } from '../../src/ui/noticeQueue';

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
