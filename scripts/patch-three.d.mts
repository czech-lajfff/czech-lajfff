export declare const THREE_VERSION: string;
export declare const EXTENSION_PATCHES: readonly (readonly [string, string])[];
export declare const MORPH_PATCHES: readonly (readonly [string, string])[];
export declare const HALF_PATCHES: readonly (readonly [string, string])[];
export declare function patchThree(code: string, version: string, patches?: readonly (readonly [string, string])[]): string;
