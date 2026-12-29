import { t } from '../i18n';
import { actions, physical, type Bindings } from '../settings/bindings';

export function keyLabel(code: string): string {
  if (code === 'Space') return t('set.space');
  return ({Equal:'+', Minus:'−', ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→', ShiftLeft:'⇧ L', ShiftRight:'⇧ R'} as Record<string,string>)[code] ?? code.replace(/^Key/, '');
}

export const helpKeys = (bindings: Bindings) =>
  Object.fromEntries(actions.map(a => [a, keyLabel(physical(bindings, a))]));
