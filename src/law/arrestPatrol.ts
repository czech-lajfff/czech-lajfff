/** Čistý stav pěší hlídky; ukládá se včetně ID již předaného případu. */
export type PatrolPhase = 'none' | 'approaching' | 'near' | 'caught' | 'leaving';
export interface PatrolState { phase: PatrolPhase; contactSeconds: number; handedOffIncident: string | null;
  /** hlídka hráče vyzvala, aby zastavil */
  ordered?: boolean;
  /** ID případu, u kterého už byl útěk ohlášen */
  evadedIncident?: string | null;
  /** po ztrátě hráče hlídka chvíli nehledá znovu, s */
  cooldown?: number;
}
export const PATROL_ORDER_RANGE = 14;
export const PATROL_EVADE_RANGE = 30;
export const PATROL_COOLDOWN_SECONDS = 60;
export interface PatrolInput {
  dt: number; wantedLevel: number; role: 'initiator' | 'defender' | null; fightsEnabled: boolean;
  outdoorsOnFoot: boolean; transferring: boolean; distance: number; incidentId: string | null;
  /** hlídku někdo přivolal a už měla čas dorazit (`patrolDue`); nejvyšší stupeň ji nepotřebuje */
  summoned?: boolean;
  visible?: boolean;
  /** hráč se vzdal: hlídka ho převezme i z několika kroků */
  surrendered?: boolean;
  /** dialog na ulici ještě běží: hlídka zůstane stát u hráče */
  talking?: boolean;
}
export interface PatrolResult { state: PatrolState; spawn: boolean; destination: 'player' | 'away' | null; caught: boolean; remove: boolean; ordered: boolean; evaded: boolean }
export const emptyPatrol = (): PatrolState => ({ phase: 'none', contactSeconds: 0, handedOffIncident: null });
/** Volající vykonává spawn i odchod a ukládá vrácený stav; odstranění nastává až mimo dohled. */
export function stepArrestPatrol(previous: PatrolState, input: PatrolInput): PatrolResult {
  let phase = previous.phase, contactSeconds = previous.contactSeconds;
  const eligible = input.fightsEnabled && input.wantedLevel >= 1 && (input.wantedLevel >= 4 || input.summoned === true) && input.role === 'initiator' && !!input.incidentId && input.incidentId !== previous.handedOffIncident;
  const safe = input.outdoorsOnFoot && !input.transferring;
  const distance = Number.isFinite(input.distance) && input.distance >= 0 ? input.distance : Infinity;
  const contact = input.surrendered ? 4 : 1.5;
  let ordered = previous.ordered ?? false, evadedIncident = previous.evadedIncident ?? null;
  let cooldown = Math.max(0, (previous.cooldown ?? 0) - (Number.isFinite(input.dt) ? Math.max(0, input.dt) : 0));
  let spawn = false, caught = false;
  let handedOffIncident = previous.handedOffIncident;
  if (phase === 'none' && eligible && safe && cooldown <= 0) { phase = 'approaching'; spawn = true; ordered = false; }
  else if (phase !== 'none' && phase !== 'leaving' && !(phase === 'caught' && input.talking) && (!eligible || distance > 80)) { phase = 'leaving'; contactSeconds = 0; if (eligible) cooldown = PATROL_COOLDOWN_SECONDS; }
  else if (phase === 'approaching' || phase === 'near') {
    if (!safe || distance > contact) { phase = 'approaching'; contactSeconds = 0; }
    else {
      phase = 'near'; contactSeconds += Number.isFinite(input.dt) ? Math.max(0, input.dt) : 0;
      if (contactSeconds >= 1.5) { phase = 'caught'; caught = true; handedOffIncident = input.incidentId; }
    }
  }
  const active = phase === 'approaching' || phase === 'near';
  const orders = active && !ordered && distance <= PATROL_ORDER_RANGE && input.visible === true;
  // Útěk se počítá jednou za případ a jen tomu, kdo výzvu slyšel.
  const evaded = ordered && !caught && input.outdoorsOnFoot && distance > PATROL_EVADE_RANGE && Number.isFinite(distance)
    && evadedIncident !== input.incidentId && previous.phase !== 'leaving';
  if (orders) ordered = true;
  if (evaded) evadedIncident = input.incidentId;
  const extra = { ...(ordered ? { ordered } : {}), ...(evadedIncident ? { evadedIncident } : {}), ...(cooldown > 0 ? { cooldown } : {}) };
  return { state: { phase, contactSeconds, handedOffIncident, ...extra }, ordered: orders, evaded, spawn, destination: phase === 'leaving' ? 'away' : phase === 'approaching' || phase === 'near' ? 'player' : null, caught, remove: phase === 'leaving' };
}
/** Zavolat po skutečném odstranění hlídky mimo dohled. */
export function patrolRemoved(state: PatrolState): PatrolState {
  const { ordered: _ordered, ...rest } = state;
  return { ...rest, phase: 'none', contactSeconds: 0 };
}

/** Strážník jde svižně, za utíkajícím hráčem běží; po 40 s běhu mu dochází dech. */
export const PATROL_WALK_SPEED = 2.6;
export function patrolSpeed(playerSpeed: number, visible: boolean, chaseSeconds: number): number {
  if (!visible || playerSpeed < 2.4) return PATROL_WALK_SPEED;
  return chaseSeconds < 40 ? 5.4 : Math.max(3.4, 5.4 - (chaseSeconds - 40) * 0.05);
}
