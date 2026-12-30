export type RequestRecord = {
  sequence: number;
  generation: number;
  pathname: string;
  status: number | null;
  webkitCanceled?: boolean;
};

export function needsRoadRecovery(failed: RequestRecord): boolean;
export function canVerifyCanceledDownload(failed: RequestRecord): boolean;
export function hasSuccessfulRetry(failed: RequestRecord, completed: RequestRecord[], verifiedRoads?: ReadonlySet<number>): boolean;
