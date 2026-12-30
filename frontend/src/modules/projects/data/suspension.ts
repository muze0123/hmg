import { computed } from 'vue';
import { projects } from './projects';
import { effectiveChildStatus, isWithdrawnLocked } from '../../../shared/taskSuspension';

/** OpenData 整单撤回覆盖下级显示；HMG 执行返工仅冻结办理，不覆盖原状态。 */
const byId = computed(() => new Map(projects.value.map(task => [task.id, task])));
export function mainTaskWithdrawn(projectId: string): boolean {
  const task = byId.value.get(projectId);
  return !!task && (task.status === 'withdrawn' || (!!task.descendantsPaused && !task.executionRework));
}

/** 主任务终局（已驳回 / 已作废）是下级除撤回外的另一种「被上级关闭」状态：
 *  上级驳回后下级无法继续审批/执行流转，展示层统一显示主任务终局状态，与业务直觉一致
 *  （2026-12-18 用户纠偏：主任务已驳回时，分项/子任务不应仍显示进行中）。 */
export function mainTaskClosed(projectId: string): string | null {
  const task = byId.value.get(projectId);
  if (!task) return null;
  if (task.status === 'withdrawn' || (task.descendantsPaused && !task.executionRework)) return 'withdrawn';
  if (task.status === 'rejected' || task.status === 'voided') return task.status;
  return null;
}

/** 下级只读判定：父任务撤回或父任务驳回（未重提）时仅保留详情入口。
 *  上级驳回关闭下级流转（2026-12-21 用户裁决）：主任务已驳回时下级不可执行/编辑/审批/撤回，
 *  待负责人在主任务层【编辑】重提后恢复（重提后下级统一进入新一轮审批，见 PRD 3.3.6）。 */
export function childLocked(projectId: string, status: string): boolean {
  const parent = byId.value.get(projectId);
  if (parent?.executionRework) return true;
  if (isWithdrawnLocked(status, mainTaskWithdrawn(projectId))) return true;
  return ['rejected', 'voided'].includes(mainTaskClosed(projectId) || '');
}

/** 下级展示状态：父任务撤回显示已撤回、父任务驳回/作废显示对应终局；否则显示原业务状态。 */
export function childDisplayStatus(projectId: string, status: string): string {
  const closed = mainTaskClosed(projectId);
  if (closed && closed !== 'withdrawn') return closed;
  return effectiveChildStatus(status, mainTaskWithdrawn(projectId));
}

/** 分项 / 子任务「撤回提交」返工态的辅助展示标识判定（2026-12-25 建议方案）：
 *  自身撤回后 returnedFromReview=true、展示状态仍为进行中且未被上级闩锁时显示「进行中 · 待修改」；
 *  仅影响展示文案与排序，不新增状态，状态筛选仍按 childDisplayStatus 归入「进行中」。 */
export function isReturnedForRevision(projectId: string, status: string, returnedFromReview?: boolean): boolean {
  return !!returnedFromReview && !childLocked(projectId, status) && childDisplayStatus(projectId, status) === 'active';
}

export function requireTaskAvailable(projectId: string, status: string) {
  if (childLocked(projectId, status)) throw new Error('Parent task withdrawn; task is read-only');
}
