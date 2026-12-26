import type { Camera } from 'three';

/** Platí jen při synchronním vykreslení jednoho snímku oběhu, nikdy při letu do města. */
export const reuseTitleMirror = new WeakSet<Camera>();
