import { t, type TKey } from '../i18n';
import { UI_MUTED, type AccessiblePalette } from './a11yPalette';
import { KIND_ICON, MAP, marker, playerArrow, STOP_SIGN, targetMarker } from './mapSymbols';

/** Položka vysvětlivek; `draw` kreslí kolem 0, 0 stejnou funkcí jako mapa, takže se značky nemohou rozejít. */
export interface LegendKey { label: TKey; draw(g: CanvasRenderingContext2D): void }

const PLACES: readonly [string, TKey][] = [['landmark', 'map.key.landmark'], ['viewpoint', 'map.key.viewpoint'], ['museum', 'map.key.museum'],
  ['church', 'map.key.church'], ['park', 'map.key.park'], ['activity', 'map.key.activity'], ['transport', 'map.key.transport']];
const STOPS: readonly [string, TKey][] = [['metro', 'map.key.metro'], ['tram', 'map.key.tram'], ['bus', 'map.key.bus'], ['trolleybus', 'map.key.trolleybus'],
  ['rail', 'map.key.rail'], ['funicular', 'map.key.funicular'], ['ferry', 'map.key.ferry']];

export function legendKeys(palette: AccessiblePalette | null, ink: string): LegendKey[] {
  const target = (mission: boolean) => (g: CanvasRenderingContext2D) => {
    const m = targetMarker(palette, mission);
    marker(g, 0, 0, 9, m.fill, m.sign, m.shape, ink, 0, 0);
  };
  const place = palette ? UI_MUTED : MAP.place;
  return [
    { label: 'map.key.player', draw: g => playerArrow(g, 0, 0, Math.PI, ink) },
    { label: 'map.key.goal', draw: target(false) },
    { label: 'map.key.mission', draw: target(true) },
    { label: 'map.key.taken', draw: g => marker(g, 0, 0, 8, palette?.done ?? MAP.taken, '✓', 'disc', ink, 0, 0) },
    ...PLACES.map(([kind, label]) => ({ label, draw: (g: CanvasRenderingContext2D) => marker(g, 0, 0, 8, place, KIND_ICON[kind], 'disc', ink, 0, 0) })),
    ...STOPS.map(([mode, label]) => ({ label, draw: (g: CanvasRenderingContext2D) => marker(g, 0, 0, 7, palette ? UI_MUTED : MAP.stop, STOP_SIGN[mode], 'square', ink, 0, 0) })),
  ];
}

const SIZE = 26;
export const legendHtml = (keys: readonly LegendKey[]): string =>
  `<ul class="map-key-list">${keys.map(({ label }) => `<li><canvas width="${SIZE * 2}" height="${SIZE * 2}" aria-hidden="true"></canvas>${t(label)}</li>`).join('')}</ul>`;

export function paintLegend(root: HTMLElement, keys: readonly LegendKey[]): void {
  root.querySelectorAll<HTMLCanvasElement>('.map-key-list canvas').forEach((canvas, i) => {
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(2, 0, 0, 2, SIZE, SIZE);
    keys[i].draw(g);
  });
}
