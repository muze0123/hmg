import { migrateTaskStatus } from './taskLifecycle.ts';

/** Main-task withdrawal gates every associated child, including completed records. */
export function isWithdrawnLocked(_status: string, parentWithdrawn: boolean): boolean {
  return parentWithdrawn;
}

/** Display the withdrawal before consulting the child's own state. */
export function effectiveChildStatus(status: string, parentWithdrawn: boolean): string {
  if (isWithdrawnLocked(status, parentWithdrawn)) return 'withdrawn';
  return migrateTaskStatus(status);
}
