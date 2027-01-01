import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordPageState } from '../lib/page-record.mjs';

const fakePage = (evaluate) => {
  const handlers = {};
  return { handlers, evaluate, on: (name, fn) => { handlers[name] = fn; } };
};
const response = (status, url) => ({ status: () => status, url: () => url });

afterEach(() => vi.useRealTimers());

describe('záznam stavu stránky při selhání', () => {
  it('sbírá stav po 10 s a posledních deset odpovědí 4xx', async () => {
    vi.useFakeTimers();
    const page = fakePage(async () => ({ raf: 12, visibility: 'visible', started: true, simTime: 3 }));
    const record = recordPageState(page);
    for (let i = 0; i < 12; i++) page.handlers.response(response(404, `https://example.test/assets/${i}.js?x=1`));
    page.handlers.response(response(200, 'https://example.test/ok.js'));
    await vi.advanceTimersByTimeAsync(20_000);
    const text = await record.report();
    expect(text.match(/"raf":12/g)).toHaveLength(3);
    expect(text).toContain('404 /assets/11.js');
    expect(text).not.toContain('/assets/1.js');
    expect(text).not.toContain('ok.js');
  });

  it('zapíše, že stránka neodpovídá', async () => {
    vi.useFakeTimers();
    const record = recordPageState(fakePage(() => new Promise(() => {})));
    const report = record.report();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await report).toContain('"noAnswer":true');
  });
});
