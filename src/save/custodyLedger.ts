import { activeSaveSlot } from './saveSlots';
import { readCustodyState, type CustodyState } from '../law/custodyLogic';

const MODE = activeSaveSlot().mode;
/** Každý režim má vlastní záznam, stejně jako vlastní uložení. */
export const CUSTODY_LEDGER_KEY = `prague-life-custody-v1${MODE === 'real-life' ? '' : `:${MODE}`}`;

/** Read the durable law record separately from the replaceable player-position save. */
export function readCustodyLedger(storage: Storage | null): CustodyState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CUSTODY_LEDGER_KEY);
    return raw === null ? null : readCustodyState(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Verify the exact bytes: a failed write must not silently create a reversible custody decision. */
export function writeCustodyLedger(storage: Storage | null, state: CustodyState): boolean {
  if (!storage) return false;
  try {
    const raw = JSON.stringify(state);
    storage.setItem(CUSTODY_LEDGER_KEY, raw);
    return storage.getItem(CUSTODY_LEDGER_KEY) === raw;
  } catch {
    return false;
  }
}
