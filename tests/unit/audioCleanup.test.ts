import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioFx } from '../../src/audio/AudioFx';

class FakeParam {
  value = 0;
  setValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
  exponentialRampToValueAtTime(): void {}
  setTargetAtTime(): void {}
  cancelScheduledValues(): void {}
}

class FakeNode {
  connections: FakeNode[] = [];
  disconnectCount = 0;
  connect(destination: FakeNode): FakeNode {
    this.connections.push(destination);
    return destination;
  }
  disconnect(): void { this.disconnectCount++; }
}

class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  onended: (() => void) | null = null;
  startCalls: number[] = [];
  stopCalls: number[] = [];
  start(t = 0): void { this.startCalls.push(t); }
  stop(t = 0): void { this.stopCalls.push(t); }
}

class FakeOscillator extends FakeSource {
  type = 'sine';
  frequency = new FakeParam();
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeBiquad extends FakeNode {
  type = 'lowpass';
  frequency = new FakeParam();
  Q = new FakeParam();
}

class FakePanner extends FakeNode {
  panningModel = 'HRTF';
  distanceModel = 'linear';
  refDistance = 1;
  maxDistance = 100_000;
  rolloffFactor = 0;
  positionX = new FakeParam();
  positionY = new FakeParam();
  positionZ = new FakeParam();
}

class FakeDelay extends FakeNode {
  delayTime = new FakeParam();
}

class FakeContext {
  currentTime = 0;
  sampleRate = 48_000;
  destination = new FakeNode();
  created: FakeNode[] = [];
  createOscillator(): FakeOscillator { const n = new FakeOscillator(); this.created.push(n); return n; }
  createGain(): FakeGain { const n = new FakeGain(); this.created.push(n); return n; }
  createBufferSource(): FakeSource { const n = new FakeSource(); this.created.push(n); return n; }
  createBiquadFilter(): FakeBiquad { const n = new FakeBiquad(); this.created.push(n); return n; }
  createPanner(): FakePanner { const n = new FakePanner(); this.created.push(n); return n; }
  createDelay(): FakeDelay { const n = new FakeDelay(); this.created.push(n); return n; }
  createBuffer(_channels: number, length: number, rate: number): { sampleRate: number; getChannelData(): Float32Array } {
    const data = new Float32Array(length);
    return { sampleRate: rate, getChannelData: () => data };
  }
}

function setup() {
  const ctx = new FakeContext();
  const audio = new AudioFx();
  (audio as unknown as { ctx: AudioContext }).ctx = ctx as unknown as AudioContext;
  return { ctx, audio };
}

const oscillators = (ctx: FakeContext) => ctx.created.filter((n): n is FakeOscillator => n instanceof FakeOscillator);

afterEach(() => vi.useRealTimers());

describe('úklid WebAudio uzlů', () => {
  it('po dohrání tónu odpojí oscilátor i zesilovač', () => {
    const { ctx, audio } = setup();
    audio.coin();
    const created = oscillators(ctx);
    expect(created).toHaveLength(2);
    for (const osc of created) {
      const gain = osc.connections[0] as FakeGain;
      expect(typeof osc.onended).toBe('function');
      osc.onended?.();
      expect(osc.disconnectCount).toBe(1);
      expect(gain.disconnectCount).toBe(1);
    }
  });

  it('po nárazu odpojí šumový buffer i zesilovač', () => {
    const { ctx, audio } = setup();
    audio.crash();
    const source = ctx.created.find((n): n is FakeSource => n instanceof FakeSource && !(n instanceof FakeOscillator));
    expect(source).toBeDefined();
    const gain = source!.connections[0] as FakeGain;
    expect(typeof source!.onended).toBe('function');
    source!.onended?.();
    expect(source!.disconnectCount).toBe(1);
    expect(gain.disconnectCount).toBe(1);
  });

  it('po zastavení smyčky zásahu zastaví a odpojí běžící zdroje', () => {
    vi.useFakeTimers();
    const { ctx, audio } = setup();
    audio.fireCrackle({ x: 0, z: 0 }, 1, { x: 0, z: 0 });
    audio.wasteHydraulics({ x: 0, z: 0 }, { x: 0, z: 0 }, 0.5);
    const loopSources = ctx.created.filter((n): n is FakeSource => n instanceof FakeSource && n.loop);
    const pan = ctx.created.find((n): n is FakePanner => n instanceof FakePanner);
    expect(loopSources.length).toBeGreaterThanOrEqual(2);
    expect(pan).toBeDefined();
    audio.stopFireCrackle();
    audio.stopWasteHydraulics();
    vi.advanceTimersByTime(300);
    for (const source of loopSources) {
      expect(source.stopCalls.length).toBeGreaterThan(0);
      expect(source.disconnectCount).toBeGreaterThan(0);
    }
    expect(pan!.disconnectCount).toBeGreaterThan(0);
  });

  it('po zastavení motoru zastaví a odpojí jeho oscilátor, filtr i ozvěnu', () => {
    vi.useFakeTimers();
    const { ctx, audio } = setup();
    audio.engine('car', 0.4, true, 0.3);
    const osc = oscillators(ctx)[0];
    expect(osc).toBeDefined();
    const filter = ctx.created.find((n): n is FakeBiquad => n instanceof FakeBiquad);
    const gain = ctx.created.find((n): n is FakeGain => n instanceof FakeGain);
    const delay = ctx.created.find((n): n is FakeDelay => n instanceof FakeDelay);
    expect(filter).toBeDefined();
    expect(gain).toBeDefined();
    expect(delay).toBeDefined();
    audio.stopEngine();
    vi.advanceTimersByTime(400);
    expect(osc!.stopCalls.length).toBeGreaterThan(0);
    expect(osc!.disconnectCount).toBeGreaterThan(0);
    expect(filter!.disconnectCount).toBeGreaterThan(0);
    expect(gain!.disconnectCount).toBeGreaterThan(0);
    expect(delay!.disconnectCount).toBeGreaterThan(0);
    audio.engine('car', 0.4, true);
    expect(oscillators(ctx)).toHaveLength(2);
  });
});
