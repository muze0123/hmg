import { projects } from './projects';
import { effectiveChildStatus, isWithdrawnLocked } from '../../../shared/taskSuspension';

/** 主任务撤回是下级唯一的只读来源；descendantsPaused 仅兼容历史数据。 */
export function mainTaskWithdrawn(projectId: string): boolean {
  const task = projects.value.find(task => task.id === projectId);
  return !!task && (task.status === 'withdrawn' || !!task.descendantsPaused);
}

/** 主任务终局（已驳回 / 已作废）是下级除撤回外的另一种「被上级关闭」状态：
 *  上级驳回后下级无法继续审批/执行流转，展示层统一显示主任务终局状态，与业务直觉一致
 *  （2026-12-18 用户纠偏：主任务已驳回时，分项/子任务不应仍显示进行中）。 */
export function mainTaskClosed(projectId: string): string | null {
  const task = projects.value.find(task => task.id === projectId);
  if (!task) return null;
  if (task.status === 'withdrawn' || task.descendantsPaused) return 'withdrawn';
  if (task.status === 'rejected' || task.status === 'voided') return task.status;
  return null;
}

/** 下级只读判定：父任务撤回或父任务驳回（未重提）时仅保留详情入口。
 *  上级驳回关闭下级流转（2026-12-21 用户裁决）：主任务已驳回时下级不可执行/编辑/审批/撤回，
 *  待负责人在主任务层【编辑】重提后恢复（重提后下级统一进入新一轮审批，见 PRD 3.3.6）。 */
export function childLocked(projectId: string, status: string): boolean {
  if (isWithdrawnLocked(status, mainTaskWithdrawn(projectId))) return true;
  return mainTaskClosed(projectId) === 'rejected';
}

/** 下级展示状态：父任务撤回显示已撤回、父任务驳回/作废显示对应终局；否则显示原业务状态。 */
export function childDisplayStatus(projectId: string, status: string): string {
  const closed = mainTaskClosed(projectId);
  if (closed && closed !== 'withdrawn') return closed;
  return effectiveChildStatus(status, mainTaskWithdrawn(projectId));
}

export function requireTaskAvailable(projectId: string, status: string) {
  if (childLocked(projectId, status)) throw new Error('Parent task withdrawn; task is read-only');
}
