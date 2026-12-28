import { describe, expect, it, vi } from 'vitest';
import { keepAudio } from '../../src/audio/keepAudio';

function setup() {
  const listeners = new Map<string, () => void>();
  const add = (type: string, f: unknown) => { listeners.set(type, f as () => void); };
  const doc = { hidden: false, addEventListener: add };
  const context = { state: 'suspended' };
  const audio = { context: context as unknown as AudioContext, resume: vi.fn(), suspend: vi.fn() };
  let started = false;
  keepAudio(audio, () => started, new AbortController().signal, doc, { addEventListener: add });
  return { audio, doc, context, start: () => { started = true; }, fire: (type: string) => listeners.get(type)!() };
}

describe('zvuk bez úvodní nabídky a po skrytí stránky', () => {
  it('po startu ho probudí první dotek i klávesa, běžící nechá být', () => {
    const s = setup();
    s.fire('pointerdown');
    expect(s.audio.resume).not.toHaveBeenCalled();
    s.start();
    s.fire('touchend');
    s.fire('keydown');
    expect(s.audio.resume).toHaveBeenCalledTimes(2);
    s.context.state = 'running';
    s.fire('pointerdown');
    expect(s.audio.resume).toHaveBeenCalledTimes(2);
  });

  it('skrytí pozastaví, návrat po startu obnoví', () => {
    const s = setup();
    s.doc.hidden = true;
    s.fire('visibilitychange');
    expect(s.audio.suspend).toHaveBeenCalledTimes(1);
    s.doc.hidden = false;
    s.fire('visibilitychange');
    expect(s.audio.resume).not.toHaveBeenCalled();
    s.start();
    s.fire('visibilitychange');
    expect(s.audio.resume).toHaveBeenCalledTimes(1);
  });
});
