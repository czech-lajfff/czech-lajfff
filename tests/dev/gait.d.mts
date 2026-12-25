// Typy pro gait.mjs (klouzání chodidel, tests/dev/people.mjs).
export interface Sample { t: number; x: number; y: number; z: number }
export interface Slide { stanceSpeed: number; bodySpeed: number; slide: number; stanceFrac: number; samples: number }
export function footSlide(foot: Sample[], body: Sample[], opts?: { tol?: number }): Slide;
