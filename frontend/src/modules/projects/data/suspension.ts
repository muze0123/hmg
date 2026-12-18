import { projects } from './projects';
import { effectiveChildStatus, isWithdrawnLocked } from '../../../shared/taskSuspension';

/** 主任务撤回是下级唯一的只读来源；descendantsPaused 仅兼容历史数据。 */
export function mainTaskWithdrawn(projectId: string): boolean {
  const task = projects.value.find(task => task.id === projectId);
  return !!task && (task.status === 'withdrawn' || !!task.descendantsPaused);
}

/** 下级只读判定：父任务撤回后仅保留详情入口。 */
export function childLocked(projectId: string, status: string): boolean {
  return isWithdrawnLocked(status, mainTaskWithdrawn(projectId));
}

/** 下级展示状态：父任务撤回显示已撤回；否则显示原业务状态。 */
export function childDisplayStatus(projectId: string, status: string): string {
  return effectiveChildStatus(status, mainTaskWithdrawn(projectId));
}

export function requireTaskAvailable(projectId: string, status: string) {
  if (childLocked(projectId, status)) throw new Error('Parent task withdrawn; task is read-only');
}
