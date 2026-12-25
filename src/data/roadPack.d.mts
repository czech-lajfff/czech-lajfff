export declare const ROAD_PACKED_VERSION: 5;
export declare function packRoads(buf: ArrayBuffer | Uint8Array): Uint8Array;
export declare function unpackRoadsSync(buf: ArrayBuffer | Uint8Array): Uint8Array;
export declare function unpackRoads(buf: ArrayBuffer | Uint8Array): Promise<Uint8Array>;
