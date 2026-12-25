import type { DroneVector } from '../vehicles/droneModel';

export interface OrbitPlan { kind: 'orbit'; center: DroneVector; radius: number; height: number; angle: number; travelled: number; started: boolean; label: string }
export interface RoutePlan { kind: 'route'; points: { x: number; z: number }[]; next: number; height: number }
export interface FollowPlan { kind: 'follow' }
export type DronePlan = OrbitPlan | RoutePlan | FollowPlan;
export interface PlanStep { target: DroneVector; look: DroneVector | null; speed: number; done: boolean }

export const ORBIT = { minRadius: 35, maxRadius: 90, speed: 6, lead: 14 } as const;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const headingTo = (from: DroneVector, to: { x: number; z: number }): number => Math.atan2(to.x - from.x, to.z - from.z);
/** Povel k otočení −1..1 směrem k žádanému kurzu (kladný = doprava, stejně jako droneModel). */
export const yawCommand = (yaw: number, wanted: number): number => Math.max(-1, Math.min(1, -wrap(wanted - yaw) * 1.6));

export function createOrbit(position: DroneVector, subject: { x: number; z: number; ground: number; top: number; label: string }, ceiling: number): OrbitPlan {
  const dx = position.x - subject.x, dz = position.z - subject.z, tall = Math.max(6, subject.top - subject.ground);
  return { kind: 'orbit', label: subject.label, center: { x: subject.x, y: subject.ground + tall * 0.6, z: subject.z },
    radius: Math.min(ORBIT.maxRadius, Math.max(ORBIT.minRadius, tall * 1.05, Math.hypot(dx, dz))),
    height: subject.ground + Math.min(ceiling - 5, Math.max(25, tall * 0.85)),
    angle: Math.atan2(dx, dz), travelled: 0, started: false };
}

/** Jeden krok obletu: cílový bod běží po kružnici kousek před dronem, takže kurz zůstává plynulý. */
export function stepOrbit(plan: OrbitPlan, position: DroneVector): PlanStep {
  const angle = Math.atan2(position.x - plan.center.x, position.z - plan.center.z);
  const distance = Math.hypot(position.x - plan.center.x, position.z - plan.center.z);
  if (!plan.started && Math.abs(distance - plan.radius) < 5 && Math.abs(position.y - plan.height) < 5) { plan.started = true; plan.angle = angle; }
  if (plan.started) { plan.travelled += Math.max(-0.5, Math.min(0.5, wrap(angle - plan.angle))); plan.angle = angle; }
  const ahead = angle + (plan.started ? ORBIT.lead / plan.radius : 0);
  return { target: { x: plan.center.x + Math.sin(ahead) * plan.radius, y: plan.height, z: plan.center.z + Math.cos(ahead) * plan.radius },
    look: plan.center, speed: ORBIT.speed, done: plan.travelled >= Math.PI * 2 };
}

export function stepRoute(plan: RoutePlan, position: DroneVector): PlanStep {
  const last = plan.points.length - 1;
  while (plan.next < last && Math.hypot(plan.points[plan.next].x - position.x, plan.points[plan.next].z - position.z) < 5) plan.next++;
  const p = plan.points[Math.min(plan.next, last)];
  const left = p ? Math.hypot(p.x - position.x, p.z - position.z) : 0;
  return { target: p ? { x: p.x, y: plan.height, z: p.z } : position, look: null, speed: 8, done: !p || (plan.next >= last && left < 2) };
}

/** Místo za sledovaným podle směru pohledu hráče. */
export function followStep(subject: DroneVector, yaw: number, fast: boolean): PlanStep {
  const back = fast ? 11 : 6, up = fast ? 5 : 3.2;
  return { target: { x: subject.x - Math.sin(yaw) * back, y: subject.y + up, z: subject.z - Math.cos(yaw) * back },
    look: { x: subject.x, y: subject.y + 1.3, z: subject.z }, speed: 18, done: false };
}
