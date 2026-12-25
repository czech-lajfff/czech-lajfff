import { describe, expect, it } from 'vitest';
import { browserErrors } from '../lib/browser-log.mjs';

describe('výpis prohlížeče při ztrátě kontextu', () => {
  it('najde konec GPU procesu i předchozí hlášku ovladače a vynechá ostatní řádky', () => {
    const { gpu, tail } = browserErrors([
      '2026-12-23T09:00:00.000Z pw:browser <launching> /chrome --use-gl=angle',
      '2026-12-23T09:00:01.000Z pw:browser [pid=7][err] LLVM ERROR: out of memory',
      '2026-12-23T09:00:02.000Z pw:browser [pid=7][err] [7:7:ERROR:gpu_process_host.cc(951)] GPU process exited unexpectedly: exit_code=134',
      '2026-12-23T09:00:02.500Z pw:browser [pid=7][err] [7:9:ERROR:dbus/bus.cc:408] Failed to connect to the bus',
      '2026-12-23T09:00:03.000Z pw:browser [pid=7][out] nic',
    ].join('\n'));
    expect(gpu).toEqual(['[pid=7][err] [7:7:ERROR:gpu_process_host.cc(951)] GPU process exited unexpectedly: exit_code=134']);
    expect(tail).toHaveLength(2);
    expect(tail[0]).toBe('[pid=7][err] LLVM ERROR: out of memory');
  });

  it('omezí počet řádků a zvládne prázdný výpis', () => {
    expect(browserErrors(Array.from({ length: 50 }, (_, i) => `[pid=1][err] ${i}`).join('\n'), 5).tail.at(-1)).toBe('[pid=1][err] 49');
    expect(browserErrors('')).toEqual({ gpu: [], tail: [] });
  });
});
