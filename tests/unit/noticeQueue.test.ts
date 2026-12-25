import { describe, expect, it } from 'vitest';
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

  it('potíže předběhnou ostatní, stejný text nečeká dvakrát', () => {
    const queue = new NoticeQueue();
    for (const n of [note('a'), note('x', 'bad'), note('a'), note('y', 'bad'), note('b', 'good')]) queue.add(n);
    expect([1, 2, 3, 4].map(() => queue.next(0)?.text)).toEqual(['x', 'y', 'a', 'b']);
    expect(queue.next(0)).toBeNull();
  });

  it('při čekání zkrátí dobu jen na dobu čtení a krátkou zprávu nikdy neprodlouží', () => {
    expect(noticeTime(note('a'), false)).toBe(3500);
    expect(noticeTime(note('a'), true)).toBe(2200);
    expect(noticeTime({ text: 'x'.repeat(80), ms: 7000 }, true)).toBe(4400);
    expect(noticeTime({ text: 'x'.repeat(80), ms: 1000 }, true)).toBe(1000);
  });
});
