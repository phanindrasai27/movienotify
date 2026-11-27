export function runMonitorCycle(options?: {
  city?: string;
  dryRun?: boolean;
  usePlaywright?: boolean;
  forceNotify?: boolean;
}): Promise<Record<string, unknown>>;
