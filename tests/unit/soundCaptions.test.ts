import { describe, expect, it } from 'vitest';
import { SoundCaptions, soundSector } from '../../src/audio/soundCaptions';
import { distanceAttenuation, fireCrackleGain, hydraulicGain, spatialEffectGain, waterHissGain } from '../../src/audio/soundLogic';
import { defaultSettings, migrateSettings } from '../../src/settings/Settings';

describe('titulky zvuků', () => {
  it('jsou volitelné i ve starším nebo neplatném nastavení', () => {
    expect(defaultSettings().soundCaptions).toBe(false);
    expect(migrateSettings({ v: 1 }).soundCaptions).toBe(false);
    expect(migrateSettings({ v: 1, soundCaptions: 'true' }).soundCaptions).toBe(false);
    expect(migrateSettings({ v: 1, soundCaptions: true }).soundCaptions).toBe(true);
  });

  it('vybírá nejvýš tři různé titulky, nejprve sirénu a důležitá hlášení', () => {
    const c = new SoundCaptions(); c.enabled = true;
    c.emit('orloj', 'caption.orloj', 0);
    c.emit('thunder', 'caption.thunder', 0);
    c.emit('tram', 'caption.tram', 0);
    c.emit('speech', 'transit.stop.other', 0, { params: { name: 'Anděl' } });
    c.emit('speech', 'transit.stop.other', 100, { params: { name: 'Újezd' } });
    c.setSiren('caption.siren.fire', { x: 8, z: 0 });
    const rows = c.current(100, true);
    expect(rows.map(r => r.kind)).toEqual(['siren', 'speech', 'tram']);
    expect(rows[1].params).toEqual({ name: 'Újezd' });
    c.stopSiren();
    expect(c.current(2500, true).map(r => r.kind)).toEqual(['speech', 'thunder', 'orloj']);
    expect(c.current(4700, true)).toEqual([]);
  });

  it('nové hlášení nahradí přerušenou řeč i s jiným klíčem', () => {
    const c = new SoundCaptions(); c.enabled = true;
    c.emit('speech', 'caption.metroDoors', 0);
    c.emit('speech', 'transit.next.train', 100, { params: { name: 'Můstek' } });
    expect(c.current(110, true).map(r => r.key)).toEqual(['transit.next.train']);
  });

  it('časuje hromy podle doručení, i když pozdější bližší hrom předběhne vzdálený', () => {
    const c = new SoundCaptions(); c.enabled = true;
    c.emit('thunder', 'caption.thunder', 0, { source: { x: 10, z: 50 }, delay: 5000, duration: 3000 });
    c.emit('thunder', 'caption.thunder', 2000, { source: { x: -7, z: 5 }, delay: 2000, duration: 3000 });
    expect(c.current(3999, true)).toEqual([]);
    expect(c.current(4000, true).map(r => r.source!.x)).toEqual([-7]);
    expect(c.current(5000, true).map(r => r.source!.x)).toEqual([10]);
    expect(c.current(5000, false)).toEqual([]);
    expect(c.current(8000, true)).toEqual([]);
  });

  it('při vypnutí zapomene i čekající události a neukládá další', () => {
    const c = new SoundCaptions(); c.enabled = true;
    c.emit('thunder', 'caption.thunder', 0, { delay: 2000 });
    c.setSiren('caption.siren.ambulance', { x: 0, z: 2 });
    c.enabled = false;
    c.emit('tram', 'caption.tram', 2000);
    c.enabled = true;
    expect(c.current(3000, true)).toEqual([]);
  });

  it('udržuje titulky aktivní zvukové smyčky bez opakovaného ohlášení a aktualizuje jejich směr', () => {
    const c = new SoundCaptions(); c.enabled = true;
    c.setLoop('incident-fire', 'fire', 'caption.fire', { x: 8, z: 0 });
    const first = c.current(0, true)[0];
    c.setLoop('incident-fire', 'fire', 'caption.fire', { x: -8, z: 0 });
    expect(c.current(50, true)).toHaveLength(1);
    expect(c.current(50, true)[0]).toBe(first);
    expect(first.source).toEqual({ x: -8, z: 0 });
    expect(c.current(50, false)).toEqual([]);
    c.stopLoop('incident-fire');
    expect(c.current(51, true)).toEqual([]);
  });

  it('rozezná osm směrů vůči kameře, při otočení se obrátí', () => {
    const points = [[0, -8], [8, -8], [8, 0], [8, 8], [0, 8], [-8, 8], [-8, 0], [-8, -8]];
    for (const [i, [x, z]] of points.entries()) {
      expect(soundSector(x, z, 0, -1)).toBe(i);
      expect(soundSector(x, z, 0, 1)).toBe((i + 4) % 8);
    }
    expect(soundSector(0, 0, 0, -1)).toBe(null);
    expect(soundSector(8, 0, 0, 0)).toBe(null);
  });

  it('útlum prostoru klesá plynule se vzdáleností a hlasitost respektuje efekty i ztlumení', () => {
    expect(distanceAttenuation(0)).toBe(1);
    expect(distanceAttenuation(10)).toBeCloseTo(0.5);
    expect(distanceAttenuation(80)).toBeLessThan(distanceAttenuation(40));
    expect(distanceAttenuation(150)).toBe(0);
    expect(spatialEffectGain(0.2, 0, 0.5)).toBeCloseTo(0.1);
    expect(spatialEffectGain(0.2, 0, 1, true)).toBe(0);
    expect(spatialEffectGain(0.2, 0, 4)).toBeCloseTo(0.2);
  });

  it('intenzita ovlivní praskání a pohyb výklopu hydrauliku; proud vody má kratší dosah', () => {
    expect(fireCrackleGain(0.8, 0, 1)).toBeGreaterThan(fireCrackleGain(0.2, 0, 1));
    expect(hydraulicGain(0.2, 0, 1)).toBeLessThan(hydraulicGain(1, 0, 1));
    expect(hydraulicGain(1, 0, 0.4)).toBeCloseTo(hydraulicGain(1, 0, 1) * 0.4);
    expect(waterHissGain(120, 1)).toBe(0);
  });
});
