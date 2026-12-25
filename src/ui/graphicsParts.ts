// Seznam prvků Ultra v nastavení grafiky: skupiny, hledání a návrat k výchozímu stavu (docs/ROZHRANI.md).
import { fmtNum, t, type TKey } from '../i18n';
import { safeStorage } from '../settings/device';
import type { Settings } from '../settings/Settings';
import { demandOf, heaviest, OPTION_DEMAND, PART_GROUPS, PART_IDS, partName, partNote, partsOf, readCosts, switchPart, type Demand, type UltraPart } from '../settings/graphicsParts';

/** text pro hledání bez diakritiky a velikosti písmen */
export const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const count = (s: Settings): string => t('parts.count', { n: PART_IDS.length - s.ultraOff.length, total: PART_IDS.length });

const DEMAND: Record<Demand, TKey> = { 1: 'demand.1', 2: 'demand.2', 3: 'demand.3' };
const demand = (n: Demand, ms?: number): string => `<small class="set-demand">${ms === undefined ? t(DEMAND[n]) : ms < 0.1 ? t('demand.tiny') : t('demand.ms', { ms: fmtNum(ms, 1) })}</small>`;
/** náročnost pod názvem volby mimo Ultra */
export const optionDemand = (key: string): string => key in OPTION_DEMAND ? demand(OPTION_DEMAND[key as keyof typeof OPTION_DEMAND]) : '';

/** Hledání nad celým podrobným nastavením grafiky, i bez Ultra. */
export const findHtml = (): string => `<input type="search" id="set-parts-find" placeholder="${t('parts.search')}" aria-label="${t('parts.search')}" autocomplete="off">
  <p class="menu-hint" id="set-parts-none" role="status" hidden>${t('parts.none')}</p>`;

export function partsHtml(s: Settings): string {
  const times = readCosts(safeStorage()), measured = Object.keys(times).length > 0, top = heaviest(times);
  const row = (id: UltraPart): string => `<label class="set-row set-part"><span>${t(partName(id))}<small>${t(partNote(id))}</small>${demand(demandOf(id), times[id])}</span>
    <input type="checkbox" data-part="${id}" ${s.ultraOff.includes(id) ? '' : 'checked'}></label>`;
  const group = (title: string, ids: UltraPart[]): string => ids.length ? `<fieldset><legend>${title}</legend>${ids.map(row).join('')}</fieldset>` : '';
  return `<div id="set-parts" ${s.ultraEffects ? '' : 'hidden'}>
    <p id="set-parts-count" role="status">${count(s)}</p>
    ${group(t('partGroup.heaviest'), top)}
    ${PART_GROUPS.map((g) => group(t(`partGroup.${g}`), partsOf(g).filter((id) => !top.includes(id)))).join('')}
    <p class="menu-hint" data-no-find>${t(measured ? 'demand.note.measured' : 'demand.note')}</p>
    <p class="menu-hint" data-no-find>${t('parts.slow')}</p>
    <button class="secondary" id="set-parts-reset" data-no-find ${s.ultraOff.length ? '' : 'disabled'}>${t('parts.reset')}</button>
  </div>`;
}

export function bindParts(root: HTMLElement, get: () => Settings, set: (patch: Partial<Settings>) => void): void {
  const boxes = [...root.querySelectorAll<HTMLInputElement>('[data-part]')], find = root.querySelector<HTMLInputElement>('#set-parts-find')!;
  const reset = root.querySelector<HTMLButtonElement>('#set-parts-reset')!;
  // nabídka se kvůli jednomu prvku nepřekresluje, hledaný text a místo v seznamu zůstanou
  const change = (ultraOff: UltraPart[]): void => {
    set({ ultraOff });
    for (const box of boxes) box.checked = !ultraOff.includes(box.dataset.part as UltraPart);
    root.querySelector<HTMLElement>('#set-parts-count')!.textContent = count(get());
    reset.disabled = !ultraOff.length;
  };
  for (const box of boxes) box.onchange = () => change(switchPart(get().ultraOff, box.dataset.part as UltraPart, box.checked));
  reset.onclick = () => { change([]); boxes[0].focus(); };
  const details = root.querySelector<HTMLElement>('#set-graphics-details')!;
  find.oninput = () => {
    const words = plain(find.value).split(/\s+/).filter(Boolean);
    let any = false;
    for (const row of details.querySelectorAll<HTMLElement>('.set-row')) {
      // vysvětlivka pod řádkem patří k němu: hledá se i v ní a schová se s ním
      const hint = row.nextElementSibling instanceof HTMLParagraphElement ? row.nextElementSibling : null;
      const text = plain(`${row.querySelector('span')!.textContent} ${hint?.textContent ?? ''}`);
      row.hidden = !words.every((w) => text.includes(w));
      if (hint) hint.hidden = row.hidden;
      if (!row.hidden && !row.closest('[hidden]:not(fieldset)')) any = true;
    }
    for (const group of details.querySelectorAll<HTMLElement>('fieldset')) group.hidden = !group.querySelector('.set-row:not([hidden])');
    for (const el of details.querySelectorAll<HTMLElement>('[data-no-find]')) el.hidden = words.length > 0;
    details.querySelector<HTMLElement>('#set-parts-none')!.hidden = any;
  };
  // Esc v hledání nejdřív smaže text, teprve prázdné pole zavře nastavení
  find.onkeydown = (e) => { if (e.key === 'Escape' && find.value) { e.stopPropagation(); find.value = ''; find.oninput!(e); } };
}
