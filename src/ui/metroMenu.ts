import type { MetroStation } from '../data/types';
import { fmtNum, t } from '../i18n';
import { stationsOnLine } from '../transit/metroClosures';
import { tripSeconds, type MetroTrip } from '../transit/metroRoutes';
import type { HUD } from './HUD';

export const stationSearch = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

export function metroMenu(hud: HUD, stations: MetroStation[], from: MetroStation, target: MetroStation | undefined,
  closed: ReadonlySet<string>, ticket: string, plan: (to: MetroStation) => MetroTrip | null, choose: (to: MetroStation) => void): void {
  const trips = new Map(stations.map(s => [s, plan(s)]));
  const nearest = stations.filter(s => trips.get(s))
    .sort((a, b) => tripSeconds(trips.get(a)!) - tripSeconds(trips.get(b)!)).slice(0, 9);
  // Zkratky obsluhuje stejně jako u ostatních dialogů HUD, tlačítka seřadíme podle linek.
  hud.dialog(t('metro.title', { station: from.name }), ticket, nearest.map(s => ({ label: s.name, action: () => choose(s) })));
  const dialog = document.getElementById('dialog')!;
  const opts = dialog.querySelector<HTMLElement>('.opts')!;
  opts.classList.add('metro-picker');
  const buttons = Array.from(opts.querySelectorAll('button'));
  const close = buttons.pop()!;
  const list = document.createElement('div');
  list.className = 'metro-stations';
  opts.replaceChildren();
  const heading = (name: string) => {
    const h = document.createElement('h3');
    h.textContent = name;
    return h;
  };
  const rows = new Map<string, HTMLElement[]>();
  function row(s: MetroStation | { name: string }): HTMLElement {
    if (!('id' in s) || closed.has(s.name)) {
      const works = document.createElement('div');
      works.className = 'metro-unavailable';
      works.textContent = t('metro.works', { station: s.name });
      return works;
    }
    const trip = trips.get(s);
    if (!trip) {
      const unavailable = document.createElement('div');
      unavailable.className = 'metro-unavailable';
      unavailable.textContent = t(s.id === from.id ? 'metro.here' : 'metro.missed', { station: s.name });
      return unavailable;
    }
    const key = nearest.indexOf(s);
    const button = buttons[key] ?? document.createElement('button');
    if (key >= 0) delete buttons[key];
    if (!button.onclick) button.onclick = () => { hud.closeDialog(false); choose(s); };
    button.className = 'metro-destination';
    button.replaceChildren();
    const name = document.createElement('strong');
    name.textContent = s.name;
    if (key >= 0) {
      const shortcut = document.createElement('span');
      shortcut.className = 'opt-key';
      shortcut.textContent = (key + 1) + '. ';
      name.prepend(shortcut);
    }
    const total = document.createElement('span');
    total.className = 'metro-total';
    total.textContent = t(trip.approximate ? 'metro.about' : 'metro.duration', { min: fmtNum(Math.ceil(tripSeconds(trip) / 60)) });
    const details = document.createElement('span');
    const [a, b] = trip.lines;
    details.textContent = trip.transfer
      ? t('metro.transfer', { a, b, station: trip.transfer, min: trip.walk / 60 })
      : t('metro.direct', { line: a });
    if (trip.wait > 0) details.textContent += t('metro.wait', { min: fmtNum(Math.ceil(trip.wait / 60)) });
    details.className = 'metro-detail';
    button.append(name, total, details);
    return button;
  }
  if (target) opts.append(heading(t('metro.nearTarget')), row(target));
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = t('metro.search');
  search.setAttribute('aria-label', search.placeholder);
  const empty = document.createElement('p');
  empty.textContent = t('metro.empty');
  empty.setAttribute('role', 'status');
  empty.hidden = true;
  const groups = ['A', 'B', 'C'].map(line => {
    const group = heading(t('metro.line', { line }));
    group.dataset.line = line;
    list.append(group);
    const members = stationsOnLine(stations, line, closed);
    for (const s of members) {
      const item = row(s);
      rows.set(s.name, [...rows.get(s.name) ?? [], item]);
      list.append(item);
    }
    return { group, members };
  });
  search.oninput = () => {
    const query = stationSearch(search.value);
    for (const [name, items] of rows) for (const item of items) item.hidden = !stationSearch(name).includes(query);
    for (const { group, members } of groups) group.hidden = members.every(s => rows.get(s.name)![0].hidden);
    empty.hidden = groups.some(g => !g.group.hidden);
    list.scrollTop = 0;
  };
  opts.onkeydown = e => {
    // Filtr může skrýt cíl zkratky. Při hledání cestu potvrzuje jen výběr výsledku.
    if (search.value.trim() && /^Digit[1-9]$/.test(e.code)) e.stopPropagation();
  };
  search.onkeydown = e => {
    if (e.isComposing || (e.key !== 'Enter' && e.key !== 'ArrowDown')) return;
    const first = list.querySelector<HTMLButtonElement>('button:not([hidden])');
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter' && search.value.trim()) first?.click();
    else first?.focus();
  };
  const note = document.createElement('small');
  note.textContent = t('metro.scooters');
  list.append(note);
  opts.append(search, empty, list, close);
  const title = dialog.querySelector('h2')!;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
  (dialog.querySelector('.dialog-scroll') ?? dialog).scrollTop = 0;
}
