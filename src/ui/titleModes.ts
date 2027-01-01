import { modeRegistry, type ModeId, type ModeMenuState } from '../core/gameMode';
import { TITLE_FOCUS } from '../core/titleScene';
import type { TKey } from '../i18n';

export type TitleModeState = ModeMenuState;

export interface TitleMode {
  readonly id: ModeId;
  readonly label: TKey;
  readonly detail: TKey;
  readonly state: TitleModeState;
  /** Obrysový piktogram 24 × 24 (jen `d` cesty, bez externí značky). */
  readonly icon: string;
  /** Nehotový režim místo obecného vysvětlení otevře vlastní představení. */
  readonly briefing?: boolean;
}

interface TitleArt {
  readonly icon: string;
  readonly briefing?: boolean;
}

/** Jen výtvarné údaje karet; id, popisky, dostupnost, adresu a slot drží registr gameMode.ts. */
const CARD_ART: Partial<Record<ModeId, TitleArt>> = {
  'real-life': {
    icon: 'M3 20h18M5 20V10h5v10M11 20V5h6v15M18 20v-7h3v7M13 8h2m-2 3h2m-2 3h2M7 13h1m-1 3h1',
  },
  multiplayer: {
    icon: 'M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 1a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3 20v-1a6 6 0 0 1 12 0v1H3Zm13-5a5 5 0 0 1 5 5h-4',
  },
  mmo: {
    icon: 'M12 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM5 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm14 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 21v-2a5 5 0 0 1 10 0v2H7Zm-6 0v-1a4 4 0 0 1 4-4m18 5v-1a4 4 0 0 0-4-4',
  },
  god: {
    icon: 'M12 3v2m0 14v2M3 12h2m14 0h2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42m0-12.72-1.42 1.42m-9.88 9.88-1.42 1.42M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  },
  simulation: {
    icon: 'M4 6h16M4 12h16M4 18h16M9 4v4m7 2v4m-5 2v4',
  },
  hero: {
    icon: 'M6 3v4l2 2-2 2 2 2-2 2 2 2v4m10-18v4l-2 2 2 2-2 2 2 2-2 2v4M4 21h16M5 3h2m10 0h2',
    briefing: true,
  },
  sports: {
    icon: 'M3 16h4l3-7 4 8 3-5h4M5 6h.01M19 6h.01M5 6l4 4m10-4-4 4',
  },
  'free-camera': {
    icon: 'M3 8V5h4m10 0h4v3M3 16v3h4m10 0h4v-3M8 9h6v6H8zM14 11l4-2v6l-4-2',
  },
  'bird-view': {
    icon: 'M2 7c5 0 8 2 10 5 2-3 5-5 10-5-2 5-5 8-8 9l-2 3-2-3c-3-1-6-4-8-9z',
  },
  ride: {
    icon: 'M3 16v-4l2-5h14l2 5v4H3Zm0 0v3m18-3v3M3 12h18M6 14h2m8 0h2',
  },
  tour: {
    icon: 'M12 3 20 20l-8-4-8 4 8-17Zm0 0v13m0-7 4 2',
  },
};

/** Karty úvodní nabídky: pořadí a metadata z registru, jen piktogram a briefing z tohoto souboru. */
export const modes: readonly TitleMode[] = modeRegistry
  .filter((entry) => entry.title.menu !== false)
  .map((entry) => {
    const art = CARD_ART[entry.id];
    if (!art) throw new Error(`Chybí piktogram režimu ${entry.id}`);
    return {
      id: entry.id,
      label: entry.title.labelKey,
      detail: entry.title.detailKey,
      state: entry.title.state,
      icon: art.icon,
      ...(art.briefing ? { briefing: true } : {}),
    };
  });

export type TitleModeAction = 'focus-start' | 'switch-session' | 'navigate' | 'briefing' | 'notice';

/** Co udělá výběr karty režimu; nový dostupný režim se načte přes `?mode=`. */
export function modeAction(mode: Pick<TitleMode, 'id' | 'state' | 'briefing'>, activeMode: string): TitleModeAction {
  if (mode.state !== 'title.available') return mode.briefing ? 'briefing' : 'notice';
  if (mode.id === activeMode) return 'focus-start';
  if (mode.id === 'god' || (activeMode === 'god' && mode.id === 'real-life')) return 'switch-session';
  return 'navigate';
}

export function orbit(seconds: number) {
  const angle = seconds * Math.PI / 75;
  return { x: TITLE_FOCUS.x + Math.sin(angle) * 540, z: TITLE_FOCUS.z - Math.cos(angle) * 680 };
}
