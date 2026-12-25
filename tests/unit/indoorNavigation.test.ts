import { expect, it } from 'vitest';
import { HUD } from '../../src/ui/HUD';

it('interiér skryje starou vzdálenost, zachová úlohu uvnitř a po návratu obnoví i stejný údaj', () => {
  const mission = { textContent: '', replaceChildren(...text: string[]) { this.textContent = text.join(''); } };
  const el = { dataset: { mode: 'foot' } };
  const hud: HUD = Object.assign(Object.create(HUD.prototype), { el, mission, orderTitle: {} });
  const distance = 'Vložit letáky do schránek · 2/4: 29 m';
  hud.setMission(distance, true);
  expect(mission.textContent).toBe(distance);
  hud.setMode('indoor');
  expect(el.dataset.mode).toBe('indoor');
  expect(mission.textContent).toBe('');
  hud.setMission('Prohlédni si výstavu');
  hud.setMode('indoor');
  expect(mission.textContent).toBe('Prohlédni si výstavu');
  hud.setMode('foot');
  hud.setMission(distance, true);
  expect(mission.textContent).toBe(distance);
  hud.setMode('indoor');
  hud.setMode('foot');
  hud.setMission(distance, true);
  expect(mission.textContent).toBe(distance);
});
