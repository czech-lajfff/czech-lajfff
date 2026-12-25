import type { Hackable } from '../city/hackable';
import type { GameCtx } from '../core/ctx';
import type { Traffic } from './Traffic';
import { TERMINAL_SIGNAL_DURATION, type SignalAction } from './signalOverride';

export const SIGNAL_ACTIONS = ['direction', 'all-red', 'flash'] as const satisfies readonly SignalAction[];

export function terminalSignalTarget(ctx: GameCtx, traffic: Traffic, range: number): Hackable | null {
  const pos = ctx.cityPos;
  const junction = traffic.nearestSignalizedJunction(pos.x, pos.z, range);
  if (!junction) return null;
  const distance = Math.hypot(junction.x - pos.x, junction.z - pos.z);
  if (distance > 0.01 && ctx.collision.rayDistance(pos.x, pos.z, junction.x, junction.z, ctx.player.pos.y + 1.55) < distance - 0.25)
    return null;
  return {
    id: `signal:${junction.ctrl}`, x: junction.x, z: junction.z,
    kind: 'signal', labelKey: 'hack.signal.controller',
    state: () => {
      const unavailable = traffic.terminalSignalBusy() || traffic.manualControl?.ctrl === junction.ctrl;
      return {
        active: unavailable, remaining: traffic.terminalSignalRemaining(),
        reasonKey: unavailable ? 'hack.signal.busy' : undefined,
        actions: unavailable ? [] : SIGNAL_ACTIONS.map(id => ({ id, duration: 0, effectDuration: TERMINAL_SIGNAL_DURATION })),
      };
    },
    activate: (actionId) => {
      const action = SIGNAL_ACTIONS.find(id => id === actionId);
      return !!action && traffic.setTerminalSignal(junction, action, ctx.rig.forwardYaw);
    },
  };
}
