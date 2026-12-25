export function workerMessageSignal(): {
  notify(): boolean;
  waitFor<T>(read: () => T | undefined, timeout: number, label: string): Promise<T>;
};
