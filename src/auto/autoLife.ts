import { fitnessEnergy } from '../player/fitness';
import type { Effort, Energy } from '../player/energy';

/** Activities normalized by a world adapter. The core never queries the scene, clock, network, or RNG. */
export type AutoKind = 'sleep' | 'work' | 'meal' | 'walk' | 'transit' | 'leisure' | 'wait';

export interface AutoOpportunity {
  /** Stable fact ID; one opportunity can be committed at most once. */
  id: string;
  kind: AutoKind;
  effort: Effort;
  /** Half-open availability window [availableFromMs, availableUntilMs). */
  availableFromMs: number;
  availableUntilMs: number;
  durationMs: number;
  /** Higher values are preferred; ties are broken deterministically from the saved seed. */
  priority: number;
  costCents?: number;
  /** Paid only when the whole activity completes. */
  incomeCents?: number;
  distanceMeters?: number;
  /** Applied only when the whole activity completes. */
  energyDelta?: number;
}

export interface ActiveAutoBlock {
  id: string;
  opportunity: AutoOpportunity;
  fromMs: number;
  toMs: number;
}

export interface AutoCheckpoint {
  atMs: number;
  energy: Energy;
  fitnessPoints: number;
  moneyCents: number;
  spentCents: number;
  seed: number;
  decision: number;
  usedOpportunityIds: string[];
  active: ActiveAutoBlock | null;
}

export interface AutoLimits {
  allowedKinds: readonly AutoKind[];
  maxTransactionCents: number;
  maxSpendCents: number;
  /** Leave this balance untouched; the core never creates debt. */
  protectedBalanceCents: number;
  /** Defensive bound against malformed or unexpectedly dense facts. */
  maxBlocks?: number;
  weights?: Partial<Record<AutoKind, number>>;
}

export interface AutoBlock {
  id: string;
  opportunityId: string;
  kind: AutoKind;
  fromMs: number;
  toMs: number;
  complete: boolean;
  distanceMeters: number;
}

export interface AutoEvent {
  id: string;
  blockId: string;
  atMs: number;
  kind: 'started' | 'completed' | 'interrupted';
  activity: AutoKind;
  deltaMoneyCents: number;
  deltaEnergy: number;
  distanceMeters: number;
}

export interface AutoAdvance {
  checkpoint: AutoCheckpoint;
  blocks: AutoBlock[];
  events: AutoEvent[];
  /** True when a defensive work bound stopped the advance before `untilMs`. */
  limited: boolean;
}

const DEFAULT_MAX_BLOCKS = 1024;
const validInt = (n: number) => Number.isSafeInteger(n) && n >= 0;
const validTime = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Small stable hash used only to order equal-score choices; no frame count or global RNG is involved. */
function tieKey(seed: number, decision: number, id: string): number {
  let h = (seed ^ Math.imul(decision + 1, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15;
  return h >>> 0;
}

function validOpportunity(a: AutoOpportunity): boolean {
  return typeof a.id === 'string' && a.id.length > 0 && Number.isFinite(a.priority)
    && validTime(a.availableFromMs) && validTime(a.availableUntilMs)
    && a.availableUntilMs > a.availableFromMs && validInt(a.durationMs) && a.durationMs > 0
    && validInt(a.costCents ?? 0) && validInt(a.incomeCents ?? 0)
    && Number.isFinite(a.distanceMeters ?? 0) && (a.distanceMeters ?? 0) >= 0
    && Number.isFinite(a.energyDelta ?? 0) && Math.abs(a.energyDelta ?? 0) <= 100;
}

function canAfford(a: AutoOpportunity, s: AutoCheckpoint, limits: AutoLimits): boolean {
  const cost = a.costCents ?? 0;
  return cost <= limits.maxTransactionCents
    && s.spentCents + cost <= limits.maxSpendCents
    && s.moneyCents - cost >= limits.protectedBalanceCents
    && validInt(s.moneyCents - cost + (a.incomeCents ?? 0));
}

function choose(opportunities: readonly AutoOpportunity[], s: AutoCheckpoint, limits: AutoLimits): AutoOpportunity | null {
  const used = new Set(s.usedOpportunityIds);
  const allow = new Set(limits.allowedKinds);
  let best: AutoOpportunity | null = null, bestScore = -Infinity, bestTie = -1;
  for (const a of opportunities) {
    if (!validOpportunity(a) || used.has(a.id) || !allow.has(a.kind) || !canAfford(a, s, limits)
      || s.decision >= Number.MAX_SAFE_INTEGER) continue;
    if (a.availableFromMs > s.atMs || a.availableUntilMs < s.atMs + a.durationMs) continue;
    const score = a.priority + (limits.weights?.[a.kind] ?? 0);
    const tie = tieKey(s.seed, s.decision, a.id);
    if (score > bestScore || (score === bestScore && tie > bestTie)) {
      best = a; bestScore = score; bestTie = tie;
    }
  }
  return best;
}

function nextFactTime(opportunities: readonly AutoOpportunity[], now: number, until: number, usedIds: ReadonlySet<string>): number {
  let next = until;
  for (const a of opportunities) {
    if (validOpportunity(a) && !usedIds.has(a.id) && a.availableFromMs > now && a.availableFromMs < next) next = a.availableFromMs;
  }
  return next;
}

function appendBlock(out: AutoBlock[], block: AutoBlock): void {
  if (block.toMs <= block.fromMs) return;
  const last = out[out.length - 1];
  if (last && last.id === block.id && last.toMs === block.fromMs && last.complete === false && !block.complete) {
    last.toMs = block.toMs;
    last.distanceMeters += block.distanceMeters;
  } else if (last && last.id === block.id && last.toMs === block.fromMs && last.complete === false && block.complete) {
    last.toMs = block.toMs;
    last.complete = true;
    last.distanceMeters += block.distanceMeters;
  } else out.push(block);
}

/**
 * Advances one deterministic auto-life checkpoint. Adapters provide opportunities from pinned world facts;
 * both live following and offline catch-up call this function. Costs commit at start, income at completion.
 */
export function advanceAutoLife(
  source: AutoCheckpoint,
  untilMs: number,
  opportunities: readonly AutoOpportunity[],
  limits: AutoLimits,
): AutoAdvance {
  const checkpoint: AutoCheckpoint = {
    ...source,
    energy: { ...source.energy },
    usedOpportunityIds: [...source.usedOpportunityIds],
    active: source.active ? { ...source.active, opportunity: { ...source.active.opportunity } } : null,
  };
  const blocks: AutoBlock[] = [], events: AutoEvent[] = [];
  const requestedMax = limits.maxBlocks ?? DEFAULT_MAX_BLOCKS;
  const maxBlocks = Number.isFinite(requestedMax) ? Math.max(1, Math.min(4096, Math.floor(requestedMax))) : DEFAULT_MAX_BLOCKS;
  if (!validTime(untilMs) || !validTime(checkpoint.atMs) || untilMs <= checkpoint.atMs || !validInt(checkpoint.moneyCents)
    || !validInt(checkpoint.spentCents) || !validInt(checkpoint.decision) || !validInt(checkpoint.seed)
    || !Number.isFinite(checkpoint.fitnessPoints) || checkpoint.fitnessPoints < 0
    || !Number.isFinite(checkpoint.energy.level) || checkpoint.energy.level < 0 || checkpoint.energy.level > 100
    || !Number.isFinite(checkpoint.energy.at) || checkpoint.energy.at < 0
    || !['awake', 'sleep', 'off'].includes(checkpoint.energy.rest)
    || !validInt(limits.maxTransactionCents) || !validInt(limits.maxSpendCents)
    || !validInt(limits.protectedBalanceCents)) return { checkpoint, blocks, events, limited: false };

  if (checkpoint.active && (!checkpoint.active.id || !validOpportunity(checkpoint.active.opportunity)
    || !validTime(checkpoint.active.fromMs) || !validTime(checkpoint.active.toMs)
    || checkpoint.active.fromMs > checkpoint.atMs || checkpoint.active.toMs <= checkpoint.atMs
    || checkpoint.active.toMs <= checkpoint.active.fromMs
    || !validInt(checkpoint.moneyCents + (checkpoint.active.opportunity.incomeCents ?? 0)))) {
    return { checkpoint, blocks, events, limited: true };
  }
  const opportunityIds = new Set<string>();
  for (const a of opportunities) {
    if (!validOpportunity(a)) continue;
    if (opportunityIds.has(a.id)) return { checkpoint, blocks, events, limited: true };
    opportunityIds.add(a.id);
  }
  // The checkpoint's energy value is authoritative at its cursor. Keep elapsed time in the activity
  // currently being advanced, never accidentally charge the previous block for time before the cursor.
  checkpoint.energy.at = checkpoint.atMs;

  let starts = 0;
  while (checkpoint.atMs < untilMs) {
    if (checkpoint.active) {
      const active = checkpoint.active, a = active.opportunity;
      const end = Math.min(untilMs, active.toMs);
      const from = checkpoint.atMs;
      const energy = checkpoint.energy.at > 0 ? checkpoint.energy : { ...checkpoint.energy, at: from };
      checkpoint.energy = fitnessEnergy(energy, end, a.effort, checkpoint.fitnessPoints);
      checkpoint.atMs = end;
      const elapsed = end - from;
      const distance = (a.distanceMeters ?? 0) * elapsed / (active.toMs - active.fromMs);
      const complete = end === active.toMs;
      appendBlock(blocks, { id: active.id, opportunityId: a.id, kind: a.kind, fromMs: from, toMs: end, complete, distanceMeters: distance });
      if (complete) {
        const income = a.incomeCents ?? 0;
        const newBalance = checkpoint.moneyCents + income;
        if (!validInt(newBalance)) return { checkpoint, blocks, events, limited: true };
        checkpoint.moneyCents = newBalance;
        const deltaEnergy = a.energyDelta ?? 0;
        checkpoint.energy = { ...checkpoint.energy, level: Math.max(0, Math.min(100, checkpoint.energy.level + deltaEnergy)) };
        events.push({ id: `${active.id}:complete`, blockId: active.id, atMs: end, kind: 'completed', activity: a.kind, deltaMoneyCents: income, deltaEnergy, distanceMeters: a.distanceMeters ?? 0 });
        checkpoint.active = null;
      }
      continue;
    }

    if (starts >= maxBlocks) return { checkpoint, blocks, events, limited: true };
    const next = choose(opportunities, checkpoint, limits);
    if (next) {
      const id = `auto-${checkpoint.seed.toString(36)}-${checkpoint.decision.toString(36)}`;
      const cost = next.costCents ?? 0;
      checkpoint.moneyCents -= cost;
      checkpoint.spentCents += cost;
      checkpoint.usedOpportunityIds.push(next.id);
      checkpoint.decision++;
      starts++;
      const active: ActiveAutoBlock = { id, opportunity: { ...next }, fromMs: checkpoint.atMs, toMs: checkpoint.atMs + next.durationMs };
      checkpoint.active = active;
      events.push({ id: `${id}:start`, blockId: id, atMs: checkpoint.atMs, kind: 'started', activity: next.kind, deltaMoneyCents: -cost, deltaEnergy: 0, distanceMeters: 0 });
      continue;
    }

    const used = new Set(checkpoint.usedOpportunityIds);
    const end = nextFactTime(opportunities, checkpoint.atMs, untilMs, used);
    const from = checkpoint.atMs;
    const energy = checkpoint.energy.at > 0 ? checkpoint.energy : { ...checkpoint.energy, at: from };
    checkpoint.energy = fitnessEnergy(energy, end, 'awake', checkpoint.fitnessPoints);
    checkpoint.atMs = end;
    appendBlock(blocks, { id: `wait-${from}`, opportunityId: '', kind: 'wait', fromMs: from, toMs: end, complete: true, distanceMeters: 0 });
  }
  return { checkpoint, blocks, events, limited: false };
}

/** Ends a partially completed block at the current cursor when the player returns to manual control. */
export function interruptAutoLife(source: AutoCheckpoint): { checkpoint: AutoCheckpoint; event: AutoEvent | null } {
  const active = source.active;
  if (!active) return { checkpoint: source, event: null };
  const checkpoint: AutoCheckpoint = {
    ...source,
    energy: { ...source.energy, at: source.atMs, rest: 'awake' },
    usedOpportunityIds: [...source.usedOpportunityIds],
    active: null,
  };
  return {
    checkpoint,
    event: {
      id: `${active.id}:interrupted:${source.atMs}`,
      blockId: active.id,
      atMs: source.atMs,
      kind: 'interrupted',
      activity: active.opportunity.kind,
      deltaMoneyCents: 0,
      deltaEnergy: 0,
      distanceMeters: 0,
    },
  };
}
