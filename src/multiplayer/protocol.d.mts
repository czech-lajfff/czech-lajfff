import type { RealWeather } from '../city/realWeather';

export type NetState = number[];
export type FieldName = 't' | 'x' | 'y' | 'z' | 'heading' | 'speed' | 'pose' | 'vehicle' | 'body' | 'paint'
  | 'pitch' | 'roll' | 'steer' | 'flags' | 'still' | 'space' | 'place' | 'unit' | 'seat';
/** `idle` = člověk má okno na pozadí: spojení žije, ale neposílá pohyb */
export interface PersonInfo { id: number; name: string; look: unknown; idle?: boolean }
export interface PackedWeather { at: number; rows: number[][] }
export type ServerMessage =
  | { type: 'welcome'; id: number; room: string; owner: boolean; people: PersonInfo[] }
  | ({ type: 'join' } & PersonInfo)
  | { type: 'leave'; id: number }
  | { type: 'idle'; id: number; on: boolean }
  | { type: 'look'; id: number; look: unknown }
  | { type: 'room'; room: string }
  | { type: 'source'; model?: true }
  | ({ type: 'weather'; model?: true } & PackedWeather)
  | { type: 'pong'; n: number; time: number }
  | { type: 'error'; code: 'version' | 'room' | 'full' | 'busy' | 'absent' | 'removed' | 'replaced' };

export const PROTOCOL_VERSION: number;
export const TICK_MS: number;
export const KEEPALIVE_MS: number;
export const MAX_PEOPLE: number;
export const MAX_NAME: number;
export const MAX_STATE_BYTES: number;
export const MAX_CONTROL_BYTES: number;
export const MAX_WEATHER_BYTES: number;
export const SPACES: readonly ['', 'city', 'interior', 'vehicle', 'transit', 'metro'];
export function placeId(...parts: (string | number)[]): number;
export function vehicleId(person: number, unit: number): number;
export const FIELDS: readonly FieldName[];
export const F: Readonly<Record<FieldName, number>>;
export const TURN: number;
export const ZERO_STATE: readonly number[];
export const MSG: Readonly<{ state: 1; changes: 2; full: 3 }>;
export function clampState(raw: readonly number[]): NetState;
export function packAngle(rad: number): number;
export function unpackAngle(n: number): number;
export class Reader { constructor(bytes: Uint8Array); readonly done: boolean; byte(): number; varint(): number }
export function writeDelta(out: number[], from: readonly number[], to: readonly number[]): void;
export function readDelta(reader: Reader, from: readonly number[]): NetState;
export function stateChanged(a: readonly number[], b: readonly number[]): boolean;
export function encodeState(from: readonly number[], to: readonly number[]): Uint8Array<ArrayBuffer>;
export function decodeState(bytes: Uint8Array, from: readonly number[]): NetState;
export function encodePerson(id: number, from: readonly number[], to: readonly number[]): number[];
export function encodeSnapshot(full: boolean, people: readonly number[][]): Uint8Array<ArrayBuffer>;
export function applySnapshot(bytes: Uint8Array, states: Map<number, readonly number[]>): number[];
export function cleanName(raw: unknown): string;
export function cleanRoom(raw: unknown): string | null;
export function cleanKey(raw: unknown): string | null;
export function isPrivateRoom(code: string): boolean;
export function packWeather(real: RealWeather): PackedWeather;
export function readWeather(raw: unknown): RealWeather | null;
export function parseControl(text: unknown): (Record<string, unknown> & { type: string }) | null;
