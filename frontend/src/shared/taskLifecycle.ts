/** Canonical business lifecycle shared by main, section and execution tasks. */
export const TASK_STATUSES = ['pending', 'submitting', 'active', 'reviewing', 'completed', 'rejected', 'withdrawn', 'voided'] as const;
export type TaskStatus = typeof TASK_STATUSES[number];
/** Main task filters share the approved lifecycle order. */
export const MAIN_TASK_STATUSES = TASK_STATUSES;
export const EDITABLE_TASK_STATUSES: readonly TaskStatus[] = ['pending', 'submitting', 'active', 'rejected', 'withdrawn'];
export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value);
}
/** Retain old locally saved records without retaining retired lifecycle codes. */
export function migrateTaskStatus(value: unknown): TaskStatus {
  if (value === 'notStarted') return 'pending';
  if (value === 'inProgress') return 'active';
  if (value === 'review') return 'reviewing';
  if (value === 'paused') return 'submitting';
  return isTaskStatus(value) ? value : 'pending';
}

export function aggregateTaskStatus(statuses: readonly TaskStatus[]): TaskStatus {
  if (!statuses.length) return 'pending';
  // 2026-12-17 用户裁决（三级状态机聚合口径）：上级状态只由下级「全部审批通过」推进——
  // 全部 completed 才向上传播 completed（主任务经 approveSection 置 sectionApprovalReady 进审批中）；
  // 全部 pending / 全部 withdrawn / 全部 voided 维持原全等语义；reviewing 不再作为全等聚合态
  // （下级在审 != 下级通过，上级保持进行中）；任一驳回或混合 -> active（返工不向上传染）。
  for (const status of ['completed', 'pending', 'withdrawn', 'voided'] as const) {
    if (statuses.every(value => value === status)) return status;
  }
  // Individual rejections need corrective work; they do not reject the parent approval.
  return 'active';
}
