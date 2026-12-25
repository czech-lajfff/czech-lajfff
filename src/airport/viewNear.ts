import type { Collision } from '../world/Collision';
import { nearModel } from '../world/modelBox';

/** blízká rovina kamery z místa řidiče v kabině Ultra a ze sedadla MHD (m); metro má stejnou ve vlastní kameře */
export const CABIN_NEAR = 0.1;
/** běžná blízká rovina a rovina pro volný pohled z výšky: třikrát jemnější hloubka v dálce */
export const NEAR = 0.3, OPEN_NEAR = 1;

/** vůle kolem očí na sedadle (m): houpání, náklon a rozhlížení */
const SEAT_REACH = 3;

type Point = { readonly x: number; readonly y: number; readonly z: number };

/**
 * Meze (m) pro volný pohled: od které hodnoty začne platit a pod kterou skončí. Mezera mezi nimi drží rovinu v klidu.
 * `height` nad zemí a mostovkou je nad stromy a lampami, `gap` od střech a stěn je víc než roh blízkého obdélníku (1,6 m)
 * i s posunem rychlého dronu za snímek. `body` od hráče je víc než nejdelší rameno kamery (60 m): rameno se zkracuje
 * o překážky podle blízké roviny, větší rovina by je u zdi rozkmitala. Hráči ve vzduchu (`flying`) stačí `airborne`: vršek obalu balonu je 22 m nad košem a i přímo nad ním zbývá přes 1,6 m.
 */
export const OPEN_VIEW = { height: [40, 36], gap: [6, 4], body: [68, 64], flying: [24, 20], airborne: [27, 24] } as const;

type Solids = Pick<Collision, 'terrain' | 'bridges' | 'buildingSurfaceAt' | 'resolve' | 'modelBoxes'>;
const hit = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };
const ground = (c: Solids, { x, z }: Point): number => Math.max(c.terrain.heightAt(x, z), c.bridges.deckAt(x, z) ?? -Infinity);
const roof = (c: Solids, { x, z }: Point): number => c.buildingSurfaceAt(x, z) ?? -Infinity;

/** Nemá kamera blízko sebe nic, co by vzdálenější rovina uřízla? `open` = volný pohled platil i v minulém snímku. */
export function openView(eye: Point, body: Point, solids: Solids, open: boolean): boolean {
  const i = open ? 1 : 0, { x, y, z } = eye, gap = OPEN_VIEW.gap[i], away = Math.hypot(x - body.x, y - body.y, z - body.z);
  if (away < OPEN_VIEW.airborne[i] || y - ground(solids, eye) < OPEN_VIEW.height[i] || y - roof(solids, eye) < gap) return false;
  if (away < OPEN_VIEW.body[i] && body.y - Math.max(ground(solids, body), roof(solids, body)) < OPEN_VIEW.flying[i]) return false;
  return !nearModel(solids.modelBoxes.values(), eye, gap) && !solids.resolve(x, z, gap, y - gap, 2 * gap, hit).hit;
}

/**
 * Dívá se kamera opravdu ze sedadla? Volná kamera režimu God z kabiny odletí, i když rig drží pohled první osoby.
 * Mez se řídí skutečným posunem očí od středu vozu, proto platí i v dlouhé soupravě.
 */
export const atSeat = (eye: Point, rig: { readonly target: Point; readonly firstPersonOffset: Point }): boolean =>
  Math.hypot(eye.x - rig.target.x, eye.y - rig.target.y, eye.z - rig.target.z)
    < Math.hypot(rig.firstPersonOffset.x, rig.firstPersonOffset.y, rig.firstPersonOffset.z) + SEAT_REACH;
