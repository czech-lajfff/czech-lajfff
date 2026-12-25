// Kdy klient společné procházky odešle svůj stav (#1226): nejvýš jednou za TICK_MS, a když se nic neděje, jen známku života.
import { F, KEEPALIVE_MS, TICK_MS, ZERO_STATE, clampState, encodeState, stateChanged, type NetState } from './protocol.mjs';

/** delší přestávka snímků (karta na pozadí): postava mezitím stála */
const PAUSE_MS = 500;

export class Sender {
  /** poslední odeslaný stav; server má tentýž, proto stačí rozdíl */
  private sent: NetState = ZERO_STATE.slice();
  private nextAt = -Infinity;
  private seenAt = NaN;
  private still = 0;

  /** zpráva k odeslání, nebo null. `now` = místní hodiny (ms), jen rostou */
  next(state: NetState, now: number): Uint8Array<ArrayBuffer> | null {
    const changed = stateChanged(this.sent, state);
    if (now - this.seenAt > PAUSE_MS) this.still = now - TICK_MS;
    // dokud se nic nemění, posouvá se okamžik, do kterého člověk určitě stál
    else if (!changed) this.still = now;
    this.seenAt = now;
    if (now < this.nextAt || (!changed && now - this.sent[F.t] < KEEPALIVE_MS)) return null;
    const out = state.slice();
    out[F.t] = Math.max(1, now);
    // při známce života a za pohybu zůstává starý údaj, posílá se jen při rozchodu
    out[F.still] = changed && this.still > this.sent[F.t] ? this.still : this.sent[F.still];
    const next = clampState(out);
    if (next[F.t] <= this.sent[F.t]) return null;
    const message = encodeState(this.sent, next);
    this.sent = next;
    this.nextAt = Math.max(this.nextAt + TICK_MS, now + TICK_MS / 2);
    return message;
  }
}
