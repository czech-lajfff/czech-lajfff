// Kanonický kód používá simulace i dotyk. Překládá se pouze fyzická klávesnice.
export const actions = ['KeyW','KeyS','KeyA','KeyD','ShiftLeft','Space','KeyE','KeyF','KeyP','KeyM','Equal','Minus','KeyC','KeyV','KeyH','KeyX','KeyQ','KeyR','KeyG','Tab','KeyJ','KeyK','KeyU'] as const;
/** akce přidané později; starší nastavení je nemusí znát */
const added: readonly Action[] = ['KeyJ', 'KeyK', 'KeyU'];
export type Action = typeof actions[number];
export type Bindings = Partial<Record<Action, string>>;
export const keys = [...Array.from('ABCDEFGHIJKLMNPQRSTUVWXYZ', c => 'Key' + c),
  'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space','Tab','Equal','Minus'];
export const physical = (bindings: Bindings, action: Action) => bindings[action] ?? action;
export const logical = (bindings: Bindings, code: string) =>
  actions.find(a => physical(bindings, a) === code) ?? (actions.includes(code as Action) ? '' : code);

export function bind(bindings: Bindings, action: Action, code: string): Bindings {
  if (!keys.includes(code)) return bindings;
  const other = actions.find(a => physical(bindings, a) === code);
  const next = { ...bindings };
  if (other) next[other] = physical(bindings, action);
  next[action] = code;
  return next;
}

export function readBindings(raw: unknown): Bindings {
  if (!raw || typeof raw !== 'object') return {};
  const out: Bindings = {};
  for (const a of actions) {
    const code = (raw as Bindings)[a];
    if (code && keys.includes(code)) out[a] = code;
  }
  // Starší nastavení mohlo použít výchozí J, K nebo U u jiné akce. Zachovej její vazbu
  // a přesuň jen nové akce, které hráč ještě výslovně nenastavil.
  const reserved = actions.filter(a => !added.includes(a) || out[a] !== undefined);
  const used = new Set(reserved.map(a => physical(out, a)));
  if (used.size !== reserved.length) return {};
  for (const a of added) {
    if (out[a] !== undefined) continue;
    const free = !used.has(a) ? a : keys.find(k => k.startsWith('Key') && k !== 'KeyB' && !used.has(k) && !added.includes(k as Action));
    if (!free) return {};
    if (free !== a) out[a] = free;
    used.add(free);
  }
  return out;
}
