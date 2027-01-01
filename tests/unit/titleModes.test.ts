import { describe, expect, it } from 'vitest';
import { modeEntry, modeRegistry, selectedMode, sessionMode, titleEntry } from '../../src/core/gameMode';
import { modeAction, modes, orbit, type TitleMode } from '../../src/ui/titleModes';

describe('úvodní nabídka', () => {
  it('nabídne dostupné režimy a jedinečné klíče', () => {
    expect(new Set(modes.map(m => m.id)).size).toBe(modes.length);
    expect(modes.filter(m => m.state === 'title.available').map(m => m.id)).toEqual(['real-life', 'god', 'sports', 'free-camera', 'bird-view', 'ride']);
  });

  it('každému dostupnému režimu přiřadí vlastní obrázek', () => {
    const images = modes.filter(mode => mode.state === 'title.available').map(mode => mode.image);
    expect(images.every(image => typeof image === 'string' && image.endsWith('.webp'))).toBe(true);
    expect(new Set(images).size).toBe(images.length);
  });

  it('nové režimy mají samostatné sloty a rozpracované karty zůstávají skryté', () => {
    expect(modeEntry('free-camera').saveKey).toBe('prague-life-free-camera-save');
    expect(modeEntry('bird-view').saveKey).toBe('prague-life-bird-view-save');
    expect(modes.some(mode => mode.id === 'bird-view')).toBe(true);
    expect(sessionMode('?mode=bird-view&title=1')).toBe('bird-view');
    expect(modeEntry('ride').saveKey).toBe('prague-life-ride-save');
    expect(modes.some(mode => mode.id === 'ride')).toBe(true);
    expect(selectedMode('?mode=ride')).toBe('ride');
    expect(titleEntry('?mode=ride', false)).toBe('direct');
    expect(sessionMode('?mode=free-camera')).toBe('free-camera');
    expect(titleEntry('?mode=free-camera', false)).toBe('direct');
  });

  it('každá dostupná karta má režim v registru a naopak', () => {
    const carded = modeRegistry.filter((entry) => entry.title.menu !== false);
    expect(modes.map((mode) => mode.id)).toEqual(carded.map((entry) => entry.id));
    for (const card of modes) {
      const entry = modeEntry(card.id);
      expect(card.label).toBe(entry.title.labelKey);
      expect(card.detail).toBe(entry.title.detailKey);
      expect(card.state).toBe(entry.title.state);
    }
    expect(modes.filter((mode) => mode.state === 'title.available').map((mode) => mode.id))
      .toEqual(carded.filter((entry) => entry.title.state === 'title.available').map((entry) => entry.id));
    expect(modes.some((mode) => mode.id === 'flood')).toBe(false);
    expect(modeEntry('flood').title.menu).toBe(false);
  });

  it('každý režim nese vlastní piktogram a štítek stavu', () => {
    expect(new Set(modes.map(m => m.icon)).size).toBe(modes.length);
    for (const mode of modes) {
      expect(mode.icon.startsWith('M')).toBe(true);
      expect(mode.label.startsWith('title.')).toBe(true);
      expect(mode.detail.startsWith('title.')).toBe(true);
      expect(['title.available', 'title.soon', 'title.v2', 'title.v3']).toContain(mode.state);
    }
    const byId = (id: string) => modes.find((mode) => mode.id === id)!;
    expect(byId('hero').state).toBe('title.soon');
    expect(byId('hero').briefing).toBe(true);
  });

  it('výběr karty řídí jen stav a druh režimu, nový dostupný režim se načte přes ?mode=', () => {
    const byId = (id: string) => modes.find(mode => mode.id === id)!;
    expect(modeAction(byId('real-life'), 'real-life')).toBe('focus-start');
    expect(modeAction(byId('god'), 'real-life')).toBe('switch-session');
    expect(modeAction(byId('real-life'), 'god')).toBe('switch-session');
    expect(modeAction(byId('sports'), 'real-life')).toBe('navigate');
    expect(modeAction(byId('sports'), 'god')).toBe('navigate');
    expect(modeAction(byId('multiplayer'), 'real-life')).toBe('notice');
    expect(modeAction(byId('simulation'), 'real-life')).toBe('notice');
    expect(modeAction(byId('hero'), 'real-life')).toBe('briefing');
    const future: TitleMode = {
      id: 'tour', label: 'title.tour', detail: 'title.tourInfo', state: 'title.available', icon: 'M0 0h1',
    };
    expect(modeAction(future, 'real-life')).toBe('navigate');
  });

  it('nechá automatizaci přeskočit průlet, ale výslovná volba má přednost', () => {
    expect(titleEntry('', true)).toBe('legacy');
    expect(titleEntry('?title=1', true)).toBe('title');
    expect(titleEntry('?title=0', false)).toBe('legacy');
    expect(titleEntry('?mode=real-life', false)).toBe('direct');
    expect(titleEntry('?mode=sports', false)).toBe('direct');
    expect(titleEntry('?mode=sports&title=1', true)).toBe('title');
    expect(sessionMode('?mode=sports&title=1')).toBe('sports');
    expect(titleEntry('?mode=god', false)).toBe('direct');
    expect(titleEntry('?mode=god&title=1', true)).toBe('title');
    expect(sessionMode('?mode=god&title=1')).toBe('god');
    expect(sessionMode('?mode=mmo')).toBe('real-life');
    expect(titleEntry('?mode=mmo', false)).toBe('title');
    expect(selectedMode('?mode=god')).toBe('god');
    expect(selectedMode('?mode=simulation')).toBeNull();
    expect(titleEntry('?mode=hero', false)).toBe('title');
    expect(titleEntry('?mode=hero', true)).toBe('legacy');
    expect(selectedMode('?mode=hero')).toBeNull();
    expect(selectedMode('?mode=flood')).toBeNull();
    expect(titleEntry('?mode=flood', false)).toBe('title');
    expect(sessionMode('?mode=flood')).toBe('real-life');
    expect(titleEntry('?heroTrial=1', false)).toBe('direct');
    expect(titleEntry('?heroTrial=1&title=1', true)).toBe('direct');
  });

  it('uzavře okruh po 150 s bez skoku', () => {
    expect(orbit(150).x).toBeCloseTo(orbit(0).x);
    expect(orbit(150).z).toBeCloseTo(orbit(0).z);
  });
});
