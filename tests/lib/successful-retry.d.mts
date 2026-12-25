export type RequestRecord = {
  sequence: number;
  generation: number;
  pathname: string;
  status: number | null;
};

export function canVerifyCanceledDownload(failed: RequestRecord): boolean;
export function hasSuccessfulRetry(failed: RequestRecord, completed: RequestRecord[]): boolean;
