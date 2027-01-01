import { t, type TKey } from '../i18n';
import { escapeHtml } from './phoneHome';
import './helpContent.css';

export function helpContent(keys: Record<string, string>, touch: boolean): string {
  if (touch) return t('phone.help.touchBody');
  const labels = Object.fromEntries(Object.entries(keys).map(([key, value]) => [key, escapeHtml(value)]));
  const rows = (...keys: TKey[]) => `<ul>${keys.map(key => `<li>${t(key, labels)}</li>`).join('')}</ul>`;
  return `<div class="help-content">
    <div class="help-basics">
      <section><h3>${t('help.group.movement')}</h3>${rows('help.row.walk', 'help.row.run', 'help.row.jump', 'help.row.look', 'help.row.zoom')}</section>
      <section><h3>${t('help.group.interaction')}</h3>${rows('help.row.interact', 'help.row.enterVehicle', 'help.row.vehicles')}</section>
      <section><h3>${t('help.group.tools')}</h3>${rows('help.row.phone', 'help.row.map', 'help.row.minimap', 'help.row.photo', 'help.row.view', 'help.row.performance', 'help.row.close', 'help.row.gps')}</section>
    </div>
    <details data-help-section="activities"><summary>${t('help.group.activities')}</summary>
      ${rows('help.row.transit', 'help.row.rail', 'help.row.airport', 'help.row.courier', 'help.row.route')}
    </details>
    <details data-help-section="advanced"><summary>${t('help.group.advanced')}</summary>
      ${rows('help.row.flight', 'help.row.drone', 'help.row.tram', 'help.row.bmx')}
    </details>
  </div>`;
}

/** Při překladu nebo změně kláves zachová rozečtené sekce i fokus jejich ovladače. */
export function rememberHelp(root: Pick<HTMLElement, 'querySelectorAll'>): () => void {
  const selector = 'details[data-help-section]';
  const sections = [...root.querySelectorAll<HTMLDetailsElement>(selector)];
  const expanded = new Set(sections.filter(section => section.open).map(section => section.dataset.helpSection));
  const focused = sections.find(section => section.querySelector('summary:focus'))?.dataset.helpSection;
  return () => {
    for (const section of root.querySelectorAll<HTMLDetailsElement>(selector)) {
      section.open = expanded.has(section.dataset.helpSection);
      if (focused && section.dataset.helpSection === focused) section.querySelector('summary')?.focus();
    }
  };
}
