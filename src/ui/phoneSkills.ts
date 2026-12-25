import { t } from '../i18n';
import type { Player } from '../player/Player';
import { fitnessLevel, fitnessRank, PRACTICES } from '../player/skills';
import type { PhoneApp } from './Phone';

const ROWS = ['strength', 'boxing', ...PRACTICES] as const;
const share = (points: number, level: number): number => level === 10 ? 1 : fitnessRank(points) - level;

export function phoneSkills(player: Player): PhoneApp {
  return {
    id: 'skills', icon: '🏃', get label() { return t('skills.title'); },
    open() {
      const points = player.skills.fitness, level = fitnessLevel(points);
      const label = t('skills.level', { level });
      const rows = ROWS.map(skill => {
        const p = player.skills[skill] ?? 0, n = fitnessLevel(p), name = t(`skills.${skill}`), row = t('skills.row', { level: n });
        return `<li><b>${name}</b><span>${row}</span><progress aria-label="${name}: ${row}" max="1" value="${share(p, n)}"></progress><small>${t(`skills.${skill}.how`)}</small></li>`;
      }).join('');
      return [this.label, `<p><b>${label}</b></p><progress aria-label="${label}" max="1" value="${share(points, level)}"></progress><p>${t('skills.hint')}</p><ul class="skill-list">${rows}</ul>`];
    },
  };
}
