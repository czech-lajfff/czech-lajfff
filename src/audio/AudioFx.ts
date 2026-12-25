// Syntetizované zvuky (WebAudio), nahrávky ruchu města (sampleBank.ts) a hlášení přes speechSynthesis.
import { sirenFreq } from './siren';
import { SoundCaptions, type SoundPoint } from './soundCaptions';
import { SoundMixer, soundOut, type SoundGroup } from './mixer';
import { SampleBank } from './sampleBank';
import { WorldSounds } from './WorldSounds';
import { distanceAttenuation, fireCrackleGain, hydraulicGain, waterHissGain } from './soundLogic';
import type { Params, TKey } from '../i18n';
import type { EmergencyKind } from '../vehicles/models';

type IncidentLoopKind = 'fire' | 'water' | 'hydraulic';
interface IncidentLoopNodes {
  gain: GainNode;
  panner: PannerNode;
  requestedGain: number;
  popBuffer?: AudioBuffer;
  oscillator?: OscillatorNode;
  nextPopAt?: number;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  releaseTimer?: ReturnType<typeof setTimeout>;
}

function whiteNoise(c: AudioContext, seconds: number, transient = false): AudioBuffer {
  const length = Math.max(1, Math.floor(c.sampleRate * seconds));
  const buffer = c.createBuffer(1, length, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const t = i / length;
    data[i] = (Math.random() * 2 - 1) * (transient ? Math.exp(-t * 13) : 1);
  }
  return buffer;
}

function panner(c: AudioContext): PannerNode {
  const node = c.createPanner();
  node.panningModel = 'HRTF';
  // Polohu a hlasitost řídí hra: listener je hráč a útlum je společná, testovatelná logika.
  node.distanceModel = 'linear';
  node.refDistance = 1;
  node.maxDistance = 100_000;
  node.rolloffFactor = 0;
  return node;
}

export class AudioFx {
  readonly captions = new SoundCaptions();
  readonly samples = new SampleBank();
  /** zvuky na konkrétním místě ve světě: zvířata, dron, sport */
  readonly world = new WorldSounds(this);
  /** společný výstup po první interakci; prohlížeč bez potřebných uzlů hraje bez něj */
  mixer: SoundMixer | null = null;
  /** směr pohledu posluchače, viz setListener */
  yaw = 0;
  /** poloha posluchače, viz setListener */
  readonly ear = { x: 0, y: 0, z: 0 };
  private bedScale = 1;
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private ambient: GainNode | null = null;
  private incidentNoise: AudioBuffer | null = null;
  private firePop: AudioBuffer | null = null;
  private dumpNoise: AudioBuffer | null = null;
  private engineOn = false;
  private engineFilter: BiquadFilterNode | null = null;
  private engineEcho: GainNode | null = null;
  private engineDelay: DelayNode | null = null;
  private engineReleaseTimer?: ReturnType<typeof setTimeout>;
  private echoTarget = 0;
  private ambientBedLevel = 0.05;
  private ambientBedTarget = Number.NaN;
  /** siréna IZS (jediné vozidlo): oscilátor → dolní propust → hlasitost → panoráma; null = vypnutá */
  private sirenNodes: { osc: OscillatorNode; gain: GainNode; pan: StereoPannerNode | null } | null = null;
  /** cílová hlasitost sirény po ztlumení a hlasitosti efektů (0 = ticho; čtou ji testy i bez AudioContextu) */
  sirenLevel = 0;
  private playerNodes: { osc: OscillatorNode; gain: GainNode } | null = null;
  private incidentLoops = new Map<IncidentLoopKind, IncidentLoopNodes>();
  private silent = false;
  get muted() { return this.silent; }
  set muted(value: boolean) {
    if (value && !this.silent) this.cancelSpeech();
    this.silent = value;
    this.updateIncidentLoopGains();
    this.updateAmbientBed();
  }
  private cancelSpeech(): void {
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }
  /** efektivní hlasitosti 0–1 (master × kategorie) z nastavení */
  private levels = { effects: 1, ambient: 1, voice: 1 };
  get volumes() { return this.levels; }
  set volumes(next: typeof this.levels) {
    if (!this.muted && next.voice <= 0 && this.levels.voice > 0) this.cancelSpeech();
    this.levels = next;
    this.updateIncidentLoopGains();
    this.updateAmbientBed();
  }
  /** hlasitost ambientu města 0–1 (alias volumes.ambient); vrstvy ambientu jsou v src/city/Ambience.ts */
  get ambientVolume(): number { return this.volumes.ambient; }
  set ambientVolume(v: number) { this.volumes.ambient = v; }

  /** AudioContext po první interakci (null do té doby) */
  get context(): AudioContext | null { return this.ctx; }

  resume(): void {
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return; }
      try { this.mixer = new SoundMixer(this.ctx); } catch (e) { console.warn('Zvuk bez omezovače a dozvuku', e); }
      this.prepareIncidentBuffers();
      this.startAmbient();
    }
    void this.ctx.resume().catch((e: unknown) => {
      // Firefox při odchodu do hlavní nabídky odmítne dosud čekající obnovení zvuku.
      if (!(e instanceof DOMException && e.name === 'InvalidStateError')) console.warn(e);
    });
  }

  /** Pozastaví celý WebAudio kontext při skrytí karty; resume() naváže stejné smyčky bez jejich přehrání od začátku. */
  suspend(): void {
    const c = this.ctx;
    if (!c || c.state === 'suspended' || c.state === 'closed') return;
    void c.suspend().catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'InvalidStateError')) console.warn(e);
    });
  }

  private startAmbient(): void {
    const c = this.ctx!;
    // hnědý šum = vzdálený ruch města
    const len = c.sampleRate * 3;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3; }
    const src = c.createBufferSource();
    src.buffer = buf; src.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    this.ambient = c.createGain(); this.ambient.gain.value = 0;
    src.connect(lp).connect(this.ambient).connect(soundOut(c, 'city'));
    src.start();
    this.updateAmbientBed();
  }

  /** Připraví vlastní šumové vzorky při prvním odemčení zvuku, nikoli při prvním zobrazení zásahu. */
  private prepareIncidentBuffers(): void {
    const c = this.ctx;
    if (!c || this.incidentNoise) return;
    this.incidentNoise = whiteNoise(c, 2.4);
    this.firePop = whiteNoise(c, 0.055, true);
    this.dumpNoise = whiteNoise(c, 0.72, true);
  }

  /** vzdálený hukot města (základ pod vrstvami Ambience) */
  setAmbient(v: number): void {
    this.ambientBedLevel = Math.max(0, Math.min(1, v));
    this.updateAmbientBed();
  }

  /** Nahrávka ulice zastoupí většinu syntetického hukotu. */
  setSampledBed(on: boolean): void {
    this.bedScale = on ? 0.25 : 1;
    this.updateAmbientBed();
  }

  private updateAmbientBed(): void {
    const c = this.ctx, bed = this.ambient;
    if (!c || !bed) return;
    const target = this.muted ? 0 : this.ambientBedLevel * 0.5 * this.bedScale * this.volumes.ambient;
    if (Math.abs(target - this.ambientBedTarget) < 1e-6) return;
    this.ambientBedTarget = target;
    // One automation event per actual target change: the menu-to-game hand-off is gentle without
    // adding a new AudioParam event every frame while the game keeps the same ambience level.
    bed.gain.setTargetAtTime(target, c.currentTime, 0.45);
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.2, delay = 0, category: 'effects' | 'ambient' = 'effects', group: SoundGroup = 'people'): void {
    const c = this.ctx; if (!c || this.muted || this.volumes[category] <= 0) return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    const t = c.currentTime + delay;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0011, vol * this.volumes[category]), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(soundOut(c, group));
    o.onended = () => { o.disconnect(); g.disconnect(); };
    o.start(t); o.stop(t + dur + 0.05);
  }

  fanfare(): void { [392, 523.25, 659.25, 784].forEach((f,i) => this.tone(f, i === 3 ? 0.65 : 0.22, "triangle", 0.12, i * 0.24, 'effects', 'ui')); }
  bell(vol = 0.18): void { for (const delay of [0, 0.28]) this.tone(1568, 0.5, 'triangle', vol, delay, 'effects', 'vehicles'); }
  tramBell(source?: SoundPoint, vol = 0.18): void {
    if (this.captions.enabled) this.captions.emit('tram', 'caption.tram', performance.now(), { source });
    this.bell(vol);
  }
  horn(): void {
    if (this.volumes.effects <= 0) return;
    this.tone(415, 0.25, 'triangle', 0.16, 0, 'effects', 'vehicles');
    this.tone(523, 0.24, 'triangle', 0.12, 0, 'effects', 'vehicles');
  }
  coin(): void { this.tone(988, 0.12, 'square', 0.08, 0, 'effects', 'ui'); this.tone(1319, 0.3, 'square', 0.08, 0.1, 'effects', 'ui'); }
  squelch(): void { this.tone(105, 0.09, 'triangle', 0.12); this.tone(68, 0.13, 'sawtooth', 0.05, 0.04); }
  shutter(): void { this.tone(3000, 0.05, 'square', 0.1, 0, 'effects', 'ui'); this.tone(1200, 0.08, 'square', 0.08, 0.06, 'effects', 'ui'); }
  crash(): void {
    const c = this.ctx; if (!c || this.muted) return;
    const len = c.sampleRate * 0.4, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = c.createBufferSource(); s.buffer = buf;
    const g = c.createGain(); g.gain.value = 0.3 * this.volumes.effects;
    s.connect(g).connect(soundOut(c, 'vehicles'));
    s.onended = () => { s.disconnect(); g.disconnect(); };
    s.start();
  }
  droneBeep(): void { for (const delay of [0, 0.16]) this.tone(2350, 0.09, 'sine', 0.05, delay, 'effects', 'ui'); }
  chime(): void { [784, 659, 523].forEach((f, i) => this.tone(f, 0.6, 'sine', 0.15, i * 0.35, 'effects', 'city')); }
  boxingGong(): void { this.tone(470, 0.7, 'sine', 0.17); this.tone(710, 0.35, 'triangle', 0.06); }
  boxingHit(blocked = false): void { this.tone(blocked ? 105 : 72, 0.11, 'triangle', blocked ? 0.08 : 0.14); }

  private createIncidentLoop(kind: IncidentLoopKind): IncidentLoopNodes | null {
    const c = this.ctx;
    if (!c) return null;
    const gain = c.createGain(), pan = panner(c);
    gain.gain.value = 0;
    gain.connect(pan).connect(soundOut(c, 'vehicles'));
    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [gain, pan];
    const loop: IncidentLoopNodes = { gain, panner: pan, requestedGain: 0, sources, nodes };

    if (kind === 'fire') {
      const source = c.createBufferSource(), high = c.createBiquadFilter(), band = c.createBiquadFilter();
      source.buffer = this.incidentNoise ?? whiteNoise(c, 2.4); source.loop = true;
      high.type = 'highpass'; high.frequency.value = 130;
      band.type = 'bandpass'; band.frequency.value = 720; band.Q.value = 0.55;
      source.connect(high).connect(band).connect(gain);
      source.start();
      sources.push(source); nodes.push(source, high, band);
      loop.popBuffer = this.firePop ?? whiteNoise(c, 0.055, true);
      loop.nextPopAt = c.currentTime;
    } else if (kind === 'water') {
      const source = c.createBufferSource(), high = c.createBiquadFilter(), low = c.createBiquadFilter();
      source.buffer = this.incidentNoise ?? whiteNoise(c, 2.4); source.loop = true;
      high.type = 'highpass'; high.frequency.value = 900;
      low.type = 'lowpass'; low.frequency.value = 3900;
      source.connect(high).connect(low).connect(gain);
      source.start();
      sources.push(source); nodes.push(source, high, low);
    } else {
      const pump = c.createOscillator(), pumpGain = c.createGain(), low = c.createBiquadFilter();
      pump.type = 'sawtooth'; pump.frequency.value = 57;
      low.type = 'lowpass'; low.frequency.value = 240; pumpGain.gain.value = 0.1;
      pump.connect(low).connect(pumpGain).connect(gain); pump.start();
      const whine = c.createOscillator(), whineGain = c.createGain(), mid = c.createBiquadFilter();
      whine.type = 'triangle'; whine.frequency.value = 136;
      mid.type = 'bandpass'; mid.frequency.value = 520; mid.Q.value = 0.8; whineGain.gain.value = 0.025;
      whine.connect(mid).connect(whineGain).connect(gain); whine.start();
      const source = c.createBufferSource(), filter = c.createBiquadFilter(), noiseGain = c.createGain();
      source.buffer = this.incidentNoise ?? whiteNoise(c, 2.4); source.loop = true;
      filter.type = 'bandpass'; filter.frequency.value = 850; filter.Q.value = 0.7; noiseGain.gain.value = 0.025;
      source.connect(filter).connect(noiseGain).connect(gain); source.start();
      sources.push(pump, whine, source);
      nodes.push(pump, pumpGain, low, whine, whineGain, mid, source, filter, noiseGain);
      loop.oscillator = pump;
    }
    this.incidentLoops.set(kind, loop);
    return loop;
  }

  private releaseIncidentLoop(kind: IncidentLoopKind, loop: IncidentLoopNodes): void {
    if (loop.releaseTimer !== undefined) { clearTimeout(loop.releaseTimer); loop.releaseTimer = undefined; }
    if (this.incidentLoops.get(kind) === loop) this.incidentLoops.delete(kind);
    for (const source of loop.sources) {
      try { source.stop(); } catch { /* už skončil */ }
    }
    for (const node of loop.nodes) node.disconnect();
  }

  private scheduleIncidentRelease(kind: IncidentLoopKind, loop: IncidentLoopNodes): void {
    if (loop.releaseTimer !== undefined) return;
    loop.releaseTimer = setTimeout(() => {
      loop.releaseTimer = undefined;
      this.releaseIncidentLoop(kind, loop);
    }, 250);
  }

  private getIncidentLoop(kind: IncidentLoopKind): IncidentLoopNodes | null {
    return this.incidentLoops.get(kind) ?? this.createIncidentLoop(kind);
  }

  /** Posluchač stojí u hráče a dívá se směrem kamery; podle toho HRTF rozliší strany. */
  setListener(at: SoundPoint & { y?: number }, yaw: number): void {
    this.yaw = yaw;
    this.ear.x = at.x; this.ear.y = (at.y ?? 0) + 1.6; this.ear.z = at.z;
    const c = this.ctx;
    if (!c) return;
    const l = c.listener, x = Math.sin(yaw), z = Math.cos(yaw);
    // Firefox nemá AudioParam posluchače, jen starší metody.
    if (!l.positionX) {
      l.setPosition(at.x, 1.7, at.z);
      l.setOrientation(x, 0, z, 0, 1, 0);
      return;
    }
    const now = c.currentTime;
    l.positionX.setTargetAtTime(at.x, now, 0.04);
    l.positionY.setTargetAtTime(1.7, now, 0.04);
    l.positionZ.setTargetAtTime(at.z, now, 0.04);
    l.forwardX.setTargetAtTime(x, now, 0.04);
    l.forwardY.setTargetAtTime(0, now, 0.04);
    l.forwardZ.setTargetAtTime(z, now, 0.04);
  }

  private setSoundPosition(pan: PannerNode, source: SoundPoint): void {
    const c = this.ctx;
    if (!c) return;
    const now = c.currentTime;
    pan.positionX.setTargetAtTime(source.x, now, 0.04);
    pan.positionY.setTargetAtTime(1.3, now, 0.04);
    pan.positionZ.setTargetAtTime(source.z, now, 0.04);
  }

  private updateIncidentLoopGains(): void {
    const c = this.ctx;
    if (!c) return;
    for (const loop of this.incidentLoops.values()) {
      loop.gain.gain.setTargetAtTime(this.muted ? 0 : loop.requestedGain * this.volumes.effects, c.currentTime, 0.06);
    }
  }

  private syncIncidentLoop(kind: IncidentLoopKind, source: SoundPoint | null, level: number): void {
    const existing = this.incidentLoops.get(kind);
    if (!source && level <= 0) {
      if (!existing) return;
      const c = this.ctx;
      if (existing.requestedGain > 0) {
        existing.requestedGain = 0;
        if (c) existing.gain.gain.setTargetAtTime(0, c.currentTime, 0.06);
      }
      this.scheduleIncidentRelease(kind, existing);
      return;
    }
    const loop = this.getIncidentLoop(kind), c = this.ctx;
    if (!loop || !c) return;
    if (loop.releaseTimer !== undefined) { clearTimeout(loop.releaseTimer); loop.releaseTimer = undefined; }
    loop.requestedGain = level;
    if (source) this.setSoundPosition(loop.panner, source);
    loop.gain.gain.setTargetAtTime(this.muted ? 0 : level * this.volumes.effects, c.currentTime, 0.06);
  }

  /** Oheň má spojitý šum a řídké krátké prasknutí; intenzita ovládá obojí. */
  fireCrackle(source: SoundPoint | null, intensity: number, listener: SoundPoint): void {
    if (!source || intensity <= 0) {
      this.captions.stopLoop('incident-fire');
      this.syncIncidentLoop('fire', null, 0);
      return;
    }
    if (this.captions.enabled) this.captions.setLoop('incident-fire', 'fire', 'caption.fire', source);
    const distance = Math.hypot(source.x - listener.x, source.z - listener.z);
    this.syncIncidentLoop('fire', source, fireCrackleGain(intensity, distance, 1, this.muted));
    const c = this.ctx, loop = c && this.getIncidentLoop('fire');
    if (c && loop?.popBuffer && intensity >= 0.12 && c.currentTime >= (loop.nextPopAt ?? 0)) {
      const pop = c.createBufferSource();
      pop.buffer = loop.popBuffer;
      pop.connect(loop.gain);
      pop.onended = () => { pop.disconnect(); };
      pop.start(c.currentTime + 0.005);
      loop.nextPopAt = c.currentTime + (0.13 + Math.random() * 0.42) / (0.45 + intensity);
    }
  }

  stopFireCrackle(): void {
    this.captions.stopLoop('incident-fire');
    this.syncIncidentLoop('fire', null, 0);
  }

  /** Vysokotlaký proud syčí jen při otevřené proudnici. */
  waterHiss(source: SoundPoint | null, listener: SoundPoint): void {
    if (!source) {
      this.stopWaterHiss();
      return;
    }
    if (this.captions.enabled) this.captions.setLoop('incident-water', 'water', 'caption.water', source);
    const distance = Math.hypot(source.x - listener.x, source.z - listener.z);
    this.syncIncidentLoop('water', source, waterHissGain(distance, 1, this.muted));
  }

  stopWaterHiss(): void {
    this.captions.stopLoop('incident-water');
    this.syncIncidentLoop('water', null, 0);
  }

  /** Hydraulické čerpadlo pracuje pouze během cyklu vyklápění; activity ztiší krátkou výdrž. */
  wasteHydraulics(source: SoundPoint | null, listener: SoundPoint, activity = 0): void {
    if (!source || activity <= 0) {
      this.stopWasteHydraulics();
      return;
    }
    if (this.captions.enabled) this.captions.setLoop('incident-hydraulic', 'hydraulic', 'caption.hydraulic', source);
    const distance = Math.hypot(source.x - listener.x, source.z - listener.z);
    this.syncIncidentLoop('hydraulic', source, hydraulicGain(activity, distance, 1, this.muted));
    const loop = this.incidentLoops.get('hydraulic');
    if (loop?.oscillator && this.ctx) loop.oscillator.frequency.setTargetAtTime(49 + Math.min(1, activity) * 21, this.ctx.currentTime, 0.12);
  }

  stopWasteHydraulics(): void {
    this.captions.stopLoop('incident-hydraulic');
    this.syncIncidentLoop('hydraulic', null, 0);
  }

  /** Kovový doraz nádoby a krátký pád materiálu při skutečném vysypání. */
  dumpWaste(source: SoundPoint, listener: SoundPoint): void {
    if (this.captions.enabled)
      this.captions.emit('dump', 'caption.wasteTip', performance.now(), { source, duration: 2400 });
    const c = this.ctx;
    if (!c || this.muted || this.volumes.effects <= 0) return;
    const distance = Math.hypot(source.x - listener.x, source.z - listener.z);
    const level = 0.31 * this.volumes.effects * distanceAttenuation(distance, 8, 95);
    if (level <= 0) return;
    const now = c.currentTime, pan = panner(c), out = c.createGain();
    this.setSoundPosition(pan, source);
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(level, now + 0.012);
    out.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    out.connect(pan).connect(soundOut(c, 'vehicles'));
    const noise = c.createBufferSource(), clang = c.createBiquadFilter();
    noise.buffer = this.dumpNoise ?? whiteNoise(c, 0.72, true);
    clang.type = 'bandpass'; clang.frequency.value = 1150; clang.Q.value = 0.55;
    noise.connect(clang).connect(out);
    const thud = c.createOscillator(), thudGain = c.createGain();
    thud.type = 'sine'; thud.frequency.setValueAtTime(116, now); thud.frequency.exponentialRampToValueAtTime(48, now + 0.32);
    thudGain.gain.value = 0.48; thud.connect(thudGain).connect(out);
    noise.start(now); noise.stop(now + 0.74); thud.start(now); thud.stop(now + 0.35);
    noise.onended = () => { noise.disconnect(); clang.disconnect(); thud.disconnect(); thudGain.disconnect(); out.disconnect(); pan.disconnect(); };
  }

  /** Zastaví pouze smyčky zásahů, například při otevření pauzy; po návratu je systémy znovu nastaví. */
  stopIncidentSounds(): void {
    this.stopFireCrackle();
    this.stopWaterHiss();
    this.stopWasteHydraulics();
  }

  /** Krátké tlumené dvojtóny na celou; abstraktní syntéza, ne kopie konkrétní pražské zvonkohry. */
  distantHourBell(): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.muted || this.volumes.ambient <= 0) return;
    const notes = [{ frequency: 523.25, delay: 0 }, { frequency: 392, delay: 0.42 }];
    const partials = [[1, 0.65], [2.01, 0.22], [2.76, 0.11], [4.08, 0.04]] as const;
    for (const note of notes) {
      const start = c.currentTime + note.delay;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1900;
      const master = c.createGain(); master.gain.value = 0.035 * this.volumes.ambient;
      lp.connect(master).connect(soundOut(c, 'city'));
      let remaining = partials.length;
      for (const [ratio, level] of partials) {
        const osc = c.createOscillator(), envelope = c.createGain();
        osc.type = 'sine'; osc.frequency.setValueAtTime(note.frequency * ratio, start);
        envelope.gain.setValueAtTime(level, start);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + 1.45);
        osc.connect(envelope).connect(lp);
        osc.onended = () => {
          osc.disconnect(); envelope.disconnect();
          if (--remaining === 0) { lp.disconnect(); master.disconnect(); }
        };
        osc.start(start); osc.stop(start + 1.5);
      }
    }
  }

  orlojChime(source: SoundPoint): void {
    if (this.captions.enabled) this.captions.emit('orloj', 'caption.orloj', performance.now(), { source });
    this.chime();
  }

  engine(kind: string, load: number, on: boolean, enclosure = 0): void {
    const c = this.ctx; if (!c) return;
    if (this.engineReleaseTimer !== undefined) { clearTimeout(this.engineReleaseTimer); this.engineReleaseTimer = undefined; }
    if (!this.engineOsc) {
      this.engineOsc = c.createOscillator();
      this.engineOsc.type = 'sawtooth';
      const lp = this.engineFilter = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400;
      this.engineGain = c.createGain(); this.engineGain.gain.value = 0;
      this.engineOsc.connect(lp).connect(this.engineGain).connect(soundOut(c, 'vehicles'));
      this.engineOsc.start();
    }
    // Jeden krátký odraz od stěn bez zpětné vazby. Vznikne až při prvním
    // vjezdu a bere signál za hlasitostí motoru (respektuje ztlumení i efekty).
    if (enclosure > 0 && !this.engineEcho) {
      const delay = this.engineDelay = c.createDelay(0.1);
      delay.delayTime.value = 0.075;
      this.engineEcho = c.createGain(); this.engineEcho.gain.value = 0;
      this.engineGain!.connect(delay).connect(this.engineEcho).connect(soundOut(c, 'vehicles'));
    }
    const echo = this.muted || !on ? 0 : enclosure * 0.26;
    if (this.engineEcho && echo !== this.echoTarget) {
      this.engineEcho.gain.setTargetAtTime(echo, c.currentTime, 0.16);
      this.echoTarget = echo;
    }
    this.engineOn = on;
    const electric = kind === 'ebike' || kind === 'cargoBike' || kind === 'escooter' || kind === 'paddle';
    const base = kind === 'plane' ? 70 : kind === 'boat' ? 45 : electric ? 300 : 38;
    this.engineOsc.frequency.setTargetAtTime(base + load * (electric ? 500 : 140), c.currentTime, 0.1);
    this.engineGain!.gain.setTargetAtTime(this.muted || !on ? 0 : (electric ? 0.01 + load * 0.015 : 0.035 + load * 0.04) * this.volumes.effects, c.currentTime, 0.1);
  }

  /**
   * Siréna IZS na tento snímek: gain = hlasitost podle vzdálenosti (před ztlumením a hlasitostí efektů), doppler =
   * poměr kmitočtů, pan = strana −1 až 1, t = čas (s) pro průběh tónu. Volá ji provoz každý snímek, kdy vozidlo jede;
   * kde se provoz nepočítá (pauza, interiér, metro), ji Game vypne přes stopSiren().
   */
  siren(kind: EmergencyKind, gain: number, doppler: number, pan: number, t: number, source?: SoundPoint): void {
    if (this.captions.enabled) {
      // Stejný práh jako u zvuku, ale před volbou hlasitosti či ztlumení.
      if (source && gain >= 0.0005) this.captions.setSiren(`caption.siren.${kind}`, source);
      else this.captions.stopSiren();
    }
    const level = this.muted ? 0 : gain * this.volumes.effects;
    this.sirenLevel = level;
    const c = this.ctx;
    if (!c) return;
    if (level < 0.0005) { this.silenceSiren(); return; }
    let n = this.sirenNodes;
    if (!n) {
      const osc = c.createOscillator();
      osc.type = 'square';
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
      const g = c.createGain(); g.gain.value = 0;
      const pan = typeof c.createStereoPanner === 'function' ? c.createStereoPanner() : null;
      osc.connect(lp).connect(g);
      if (pan) g.connect(pan).connect(soundOut(c, 'vehicles')); else g.connect(soundOut(c, 'vehicles'));
      osc.start();
      n = this.sirenNodes = { osc, gain: g, pan };
    }
    const now = c.currentTime;
    n.osc.frequency.setTargetAtTime(sirenFreq(kind, t) * doppler, now, 0.006);
    n.gain.gain.setTargetAtTime(level, now, 0.05);
    n.pan?.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.05);
  }

  /** vypne sirénu (pauza, interiér, metro, ztlumení, zánik vozidla); opakované volání nic nedělá */
  stopSiren(): void {
    this.captions.stopSiren();
    this.sirenLevel = 0;
    this.silenceSiren();
  }

  private silenceSiren(): void {
    const n = this.sirenNodes, c = this.ctx;
    if (!n || !c) return;
    this.sirenNodes = null;
    const now = c.currentTime;
    n.gain.gain.setTargetAtTime(0, now, 0.03);
    n.osc.stop(now + 0.25);
    n.osc.onended = () => { n.osc.disconnect(); n.gain.disconnect(); n.pan?.disconnect(); };
  }

  /** Vlastní kanál řidiče, nezávislý na prostorové siréně provozu. */
  playerSiren(kind: EmergencyKind): void {
    const c = this.ctx;
    if (!c || this.muted || !this.volumes.effects) { this.stopPlayerSiren(); return; }
    if (!this.playerNodes) {
      const osc = c.createOscillator(), gain = c.createGain();
      osc.type = 'triangle'; gain.gain.value = 0;
      osc.connect(gain).connect(soundOut(c, 'vehicles')); osc.start();
      this.playerNodes = { osc, gain };
    }
    const { osc, gain } = this.playerNodes;
    osc.frequency.setTargetAtTime(sirenFreq(kind, c.currentTime), c.currentTime, 0.01);
    gain.gain.setTargetAtTime(0.13 * this.volumes.effects, c.currentTime, 0.03);
  }

  stopPlayerSiren(): void {
    const n = this.playerNodes, c = this.ctx;
    if (!n || !c) return;
    this.playerNodes = null;
    n.gain.gain.setTargetAtTime(0, c.currentTime, 0.02);
    n.osc.stop(c.currentTime + 0.15);
    n.osc.onended = () => { n.osc.disconnect(); n.gain.disconnect(); };
  }

  get playerSirenPlaying(): boolean { return this.playerNodes !== null; }

  /** Na rozdíl od umlčení samotného provozu (Traffic) při pauze umlknou oba kanály. */
  stopSirens(): void { this.stopPlayerSiren(); this.stopSiren(); }

  /** siréna právě hraje (uzly existují) */
  get sirenPlaying(): boolean { return this.sirenNodes !== null; }

  stopEngine(): void {
    this.stopPlayerSiren();
    this.engineOn = false;
    const c = this.ctx;
    if (!c || !this.engineGain) return;
    this.engineGain.gain.setTargetAtTime(0, c.currentTime, 0.1);
    if (this.engineEcho) this.engineEcho.gain.setTargetAtTime(0, c.currentTime, 0.16);
    this.echoTarget = 0;
    if (this.engineReleaseTimer !== undefined) return;
    this.engineReleaseTimer = setTimeout(() => {
      this.engineReleaseTimer = undefined;
      this.releaseEngine();
    }, 300);
  }

  private releaseEngine(): void {
    const osc = this.engineOsc, filter = this.engineFilter, gain = this.engineGain, delay = this.engineDelay, echo = this.engineEcho;
    this.engineOsc = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.engineDelay = null;
    this.engineEcho = null;
    this.engineOn = false;
    this.echoTarget = 0;
    if (osc) {
      try { osc.stop(); } catch { /* už skončil */ }
      osc.disconnect();
    }
    filter?.disconnect();
    gain?.disconnect();
    delay?.disconnect();
    echo?.disconnect();
  }
  get engineRunning(): boolean { return this.engineOn; }

  /** Hlášení MHD: stejný český hlas, text v HUD v jazyce rozhraní. */
  announce(text: string, key: TKey, params?: Params): void {
    if (this.captions.enabled) this.captions.emit('speech', key, performance.now(), { params });
    this.say(text);
  }

  /**
   * Syntetický hlas. Výchozí cs-CZ (hlášení v MHD jsou vždy česky, autentický pražský prvek);
   * hlasová navigace předává jazyk rozhraní (speechLang() z src/i18n). Bez hlasu daného jazyka
   * se použije libovolný hlas stejného jazyka (en-GB → en-US apod.).
   */
  say(text: string, lang = 'cs-CZ'): void {
    if (this.muted || this.volumes.voice <= 0 || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang; u.rate = 1.0; u.volume = 0.8 * this.volumes.voice;
      const voices = speechSynthesis.getVoices();
      const v = voices.find((x) => x.lang === lang) ?? voices.find((x) => x.lang.startsWith(lang.slice(0, 2)));
      if (v) u.voice = v;
      // speak řadí hlášení do nativní fronty, nepřerušuje vysílačku ani MHD.
      speechSynthesis.speak(u);
    } catch { /* ignore */ }
  }
}
