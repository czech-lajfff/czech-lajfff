/**
 * Safe boundary between the phone UI and a simulated city device. Device owners keep the
 * authoritative state and revalidate every action; a terminal never holds a render mesh.
 */
import { smoothstep } from '../core/util';

export interface HackAction {
  id: string;
  /** Simulated seconds until the action takes effect. */
  duration: number;
  /** Simulated seconds before the owner restores its normal behaviour. */
  effectDuration: number;
}

export interface HackableState {
  active: boolean;
  remaining: number;
  actions: readonly HackAction[];
  reasonKey?: string;
  blockedRemaining?: number;
}

/** Cameras from G44 can join this contract without depending on lamp, building, or UI internals. */
export interface Hackable {
  readonly id: string;
  readonly kind: string;
  readonly labelKey: string;
  readonly x: number;
  readonly z: number;
  state(now: number): HackableState;
  activate(actionId: string, now: number): boolean;
}

export interface TimedHackEffect {
  readonly actionId: string;
  readonly startedAt: number;
  readonly until: number;
}

/** Pure clock rules shared by temporary devices; expired effects are inert even before cleanup. */
export function effectRemaining(effect: TimedHackEffect | null | undefined, now: number): number {
  return effect ? Math.max(0, effect.until - now) : 0;
}

export function effectActive(effect: TimedHackEffect | null | undefined, now: number): boolean {
  return effectRemaining(effect, now) > 0;
}

export function startHackEffect(actionId: string, now: number, duration: number): TimedHackEffect | null {
  if (!Number.isFinite(now) || !Number.isFinite(duration) || duration <= 0) return null;
  return { actionId, startedAt: now, until: now + duration };
}

export function actionFor(device: Hackable, actionId: string, now: number): HackAction | null {
  return device.state(now).actions.find((action) => action.id === actionId) ?? null;
}

/** Smoothly moves a physical prop into its temporary state and back before restoration. */
export function motionProgress(effect: TimedHackEffect, now: number, transitionSeconds = 2.2): number {
  const duration = effect.until - effect.startedAt;
  if (!Number.isFinite(now) || duration <= 0 || transitionSeconds <= 0) return 0;
  const elapsed = Math.max(0, now - effect.startedAt), travel = Math.min(transitionSeconds, duration * 0.16);
  if (elapsed < travel) return smoothstep(0, 1, elapsed / travel);
  if (elapsed > duration - travel) return 1 - smoothstep(0, 1, (elapsed - (duration - travel)) / travel);
  return 1;
}
