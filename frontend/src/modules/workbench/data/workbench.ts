import { computed } from 'vue';
import { TASK_STATUSES, type TaskStatus } from '../../../shared/taskLifecycle';
import { projects as mainTasks, projectStatus, MOCK_CURRENT_USER } from '../../projects/data/projects';
import { items as sections } from '../../sections/data/items';
import { technicalTasks, withdrawTechnicalTask, syncTechnicalSections } from '../../technical/data/technical';
import { executionRecords, withdrawExecution, syncExecutionSections } from '../../task-execution/data/workspace';
import { vehicleRecords } from '../../vehicle/data/vehicle';
import { commitVehicleTask, syncConfiguredVehicles } from '../../vehicle/data/execution';
import { assignmentIsMine } from '../../vehicle/data/collaboration';
import type { FillingAssignment } from '../../vehicle/data/vehicle';
import { childDisplayStatus, childLocked } from '../../projects/data/suspension';

/**
 * 模块导入即完成种子同步（幂等，函数内按 sectionItemId/sectionEntryId/projectId 查重）：
 * 分项执行记录（vehicle / technical / testing / reports / certificates）由各执行页加载时生成，
 * 工作台作为独立入口直接进入或刷新时同样需要数据就绪，否则待办列表为空。
 */
try { syncTechnicalSections(); } catch { /* 种子失败不阻断工作台渲染 */ }
for (const module of ['testing', 'reports', 'certificates'] as const) { try { syncExecutionSections(module); } catch { /* 同上 */ } }
try { syncConfiguredVehicles(); } catch { /* 同上 */ }
export const STATUS_CODES = TASK_STATUSES;
export type Status = TaskStatus;
/** 待办任务类型（2026-12-16 用户裁决）：车型配置 / 技术资料 / 测试记录 / 报告 / 证书。 */
export const WORK_TASK_TYPES = ['vehicle', 'technical', 'testing', 'reports', 'certificates'] as const;
export type WorkTaskKind = typeof WORK_TASK_TYPES[number];
export const WORK_TYPE_KEYS: Record<WorkTaskKind, string> = {
  vehicle: 'sections.taskTypes.vehicle',
  technical: 'sections.taskTypes.technical',
  testing: 'sections.taskTypes.testing',
  reports: 'sections.taskTypes.report',
  certificates: 'sections.taskTypes.certificate',
};
export interface Metric { code: string; value: number; tone: string }
const tones: Record<TaskStatus, string> = { pending: 'neutral', submitting: 'neutral', active: 'primary', reviewing: 'primary', completed: 'success', rejected: 'danger', withdrawn: 'neutral', voided: 'danger' };
const metrics = (statuses: TaskStatus[]): Metric[] => TASK_STATUSES.map(code => ({ code, value: statuses.filter(status => status === code).length, tone: tones[code] }));
/** 任务状态：主任务（任务管理）派生状态。 */
export const taskMetrics = computed(() => metrics(mainTasks.value.map(projectStatus)).filter(row => TASK_STATUSES.some(status => status === row.code)));
/** 分项状态：分项记录自身状态。 */
export const sectionMetrics = computed(() => metrics(sections.map(row => row.status)));
/** 子任务状态取五类执行记录全量（含已完成），不受待办资格与法规字段过滤影响；主任务关闭时按展示口径派生。 */
const subtaskStatuses = (): TaskStatus[] => {
  const statuses: TaskStatus[] = [];
  for (const record of vehicleRecords.value) statuses.push(childDisplayStatus(record.projectId || '', record.status) as TaskStatus);
  for (const task of technicalTasks) statuses.push(childDisplayStatus(task.project, task.status) as TaskStatus);
  for (const module of ['testing', 'reports', 'certificates'] as const) {
    for (const record of executionRecords[module]) statuses.push(childDisplayStatus(record.project, record.status) as TaskStatus);
  }
  return statuses;
};
export const subtaskMetrics = computed(() => metrics(subtaskStatuses()));
export const materials = [{code:'technical',ready:72,pass:70},{code:'test',ready:89,pass:70},{code:'certificate',ready:30,pass:70},{code:'report',ready:12,pass:70}];
export const groups = [{code:'types',rows:[{code:'technical',value:3,tone:'primary'},{code:'report',value:2,tone:'success'},{code:'testRecord',value:1,tone:'warning'},{code:'certificate',value:1,tone:'danger'}]},{code:'priority',rows:[{code:'normal',value:3,tone:'neutral'},{code:'urgent',value:2,tone:'danger'},{code:'high',value:2,tone:'warning'}]},{code:'regions',rows:[{code:'europe',value:2,tone:'primary'},{code:'asia',value:1,tone:'success'}]}];
export interface WorkItem { id:string; projectId:string; project:string; name:string; regulation:string; type:WorkTaskKind; status:Status; date:string }
/**
 * 待办任务列表数据（2026-12-17 用户裁决）：按任务执行功能模块的子任务数据展示，五类齐全。
 * 车型配置取 vehicleRecords（法规列显示 - - 占位）；技术资料 / 测试记录 / 报告 / 证书取各执行记录；
 * 不含已完成后无需处理的子任务（completed）。
 */
interface SubtaskRow { id: string; project: string; name: string; regulation: string; status: Status; date: string; kind: WorkTaskKind; owner: string; ownerAccount?: string; reviewer?: string; assignments?: FillingAssignment[]; returnedFromReview?: boolean }
/** 参与判定与执行列表 canParticipate 同规则：执行人本人或任一协同分组归属本人（姓名或账号）。 */
const canParticipateRow = (row: SubtaskRow) => row.owner === MOCK_CURRENT_USER.name || (row.ownerAccount && row.ownerAccount === MOCK_CURRENT_USER.accountId) || !!row.assignments?.some(group => assignmentIsMine(group, MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId));
/** 审批人判定与执行列表 isReviewer 同规则：审批人字段存人名或账号 ID 均可识别。 */
const isReviewerRow = (row: SubtaskRow) => !!row.reviewer && (row.reviewer === MOCK_CURRENT_USER.name || row.reviewer === MOCK_CURRENT_USER.accountId);
const executionSubtasks = (): SubtaskRow[] => {
  const rows: SubtaskRow[] = [];
  for (const record of vehicleRecords.value) {
    if (record.status === 'completed') continue;
    rows.push({ id: record.id, project: record.projectId || '', name: record.name, regulation: '—', status: record.status, date: record.end || (record.createdAt || '').slice(0, 10), kind: 'vehicle', owner: record.executor, reviewer: record.reviewer, assignments: record.assignments, returnedFromReview: (record as { returnedFromReview?: boolean }).returnedFromReview });
  }
  for (const task of technicalTasks) {
    if (!task.regulation || task.status === 'completed') continue;
    rows.push({ id: task.id, project: task.project, name: task.name, regulation: task.regulation, status: task.status, date: task.end || task.createdAt.slice(0, 10), kind: 'technical', owner: task.owner, reviewer: task.reviewer, assignments: task.assignments, returnedFromReview: task.returnedFromReview });
  }
  for (const module of ['testing', 'reports', 'certificates'] as const) {
    for (const record of executionRecords[module]) {
      if (!record.regulation || record.status === 'completed') continue;
      rows.push({ id: record.id, project: record.project, name: record.name, regulation: record.regulation, status: record.status, date: record.end || (record.createdAt || '').slice(0, 10), kind: module, owner: record.owner, reviewer: record.reviewer, assignments: record.assignments, returnedFromReview: record.returnedFromReview });
    }
  }
  return rows;
};
/** 待办任务范围（2026-12-17 收尾裁决 + 2026-12-21 口径）：可参与执行的行（提交人视角）＋ 审批中且当前用户=审批人的行
 *  （审批人待办），两类身份共存；审批中行由 workRowActions 按身份同时给出撤回/审批。已撤回下级只读，不进入待办。 */
const mySubtasks = () => executionSubtasks().filter(row => row.status !== 'withdrawn' && (canParticipateRow(row) || (row.status === 'reviewing' && isReviewerRow(row))));
/** 待办任务行上下文（页面用于操作与任务类型展示）。 */
export interface WorkRow extends WorkItem { owner: string; assignments?: FillingAssignment[]; returnedFromReview?: boolean }
export const workRows = computed<WorkRow[]>(() => mySubtasks().map(row => ({ id: row.id, projectId: row.id, project: row.project, name: row.name, regulation: row.regulation, type: row.kind, status: row.status, date: row.date, owner: row.owner, assignments: row.assignments, returnedFromReview: row.returnedFromReview })));

/** 待办任务操作（2026-12-17 收尾裁决 + 2026-12-21 口径）：与任务执行功能模块行操作同一规则——
 *  pending/active→执行；审批中撤回后的 active→编辑；submitting/rejected→编辑；withdrawn→无操作（仅详情）；
 *  reviewing 按身份共存：可参与执行的给出撤回、当前用户=审批人的给出撤回与审批（同执行列表【撤回】【审批】口径）；
 *  主任务撤回的任务不渲染操作按钮。 */
export const WORK_ACTION_KEYS = ['execute', 'edit', 'withdraw', 'review'] as const;
export type WorkAction = typeof WORK_ACTION_KEYS[number];
export const workRowActions = computed<{ id: string; kind: WorkTaskKind; actions: WorkAction[] }[]>(() => mySubtasks().map(row => {
  let actions: WorkAction[] = [];
  if (childLocked(row.project, row.status)) actions = [];
  else if (row.status === 'active' && row.returnedFromReview) actions = ['edit'];
  else if (row.status === 'pending' || row.status === 'active') actions = ['execute'];
  else if (row.status === 'submitting' || row.status === 'rejected') actions = ['edit'];
  else if (row.status === 'reviewing') {
    if (canParticipateRow(row) || isReviewerRow(row)) actions.push('withdraw');
    if (isReviewerRow(row)) actions.push('review');
  }
  return { id: row.id, kind: row.kind, actions };
}));
/** 撤回待办任务：与各执行模块的撤回逻辑一致（仅审批中、提交人视角可撤回）。 */
export function withdrawWorkTask(kind: WorkTaskKind, id: string): boolean {
  if (kind === 'vehicle') {
    const record = vehicleRecords.value.find(row => row.id === id);
    if (!record || record.status !== 'reviewing') return false;
    try { commitVehicleTask({ ...JSON.parse(JSON.stringify(record)), status: 'active', returnedFromReview: true }, 'withdraw'); return true; } catch { return false; }
  }
  if (kind === 'technical') { try { return withdrawTechnicalTask(id); } catch { return false; } }
  try { return withdrawExecution(kind, id, 'submitter'); } catch { return false; }
}

/** 动态动作是系统枚举，记录只存 code，文案走 wb.<code>；内容动词走 wb.activityVerb.<code>（DESIGN.md / FRONTEND-RULES §6）。 */
export const ACTIVITY_ACTION_CODES = ['started', 'template', 'filled', 'submitted'] as const;
export type ActivityAction = typeof ACTIVITY_ACTION_CODES[number];
/** 功能模块枚举，复用各模块 i18n 标题键（与 navigation.ts 同源），避免重复录入文案。 */
export type ActivityModule = 'workbench' | 'projects' | 'sections' | 'vehicle' | 'technical' | 'testing' | 'reports' | 'certificates' | 'templates' | 'archive' | 'tags';
export const ACTIVITY_MODULE_KEYS: Record<ActivityModule, string> = {
  workbench: 'wb.title',
  projects: 'projects.title',
  sections: 'sections.title',
  vehicle: 'vehicle.title',
  technical: 'tech.title',
  testing: 'testing.title',
  reports: 'reports.title',
  certificates: 'cert.title',
  templates: 'templates.title',
  archive: 'archive.title',
  tags: 'tags.title',
};
export interface Activity {
  id: string;
  /** 功能模块（决定【XXX】第一列）。 */
  module: ActivityModule;
  /** 操作功能（第二列，系统枚举，文案走 wb.<code>）。 */
  action: ActivityAction;
  /** 操作人名称，专有名词，各语言原样显示（§112）。 */
  actor: string;
  /** 操作内容对象（ID / 业务名称等专有名词，原样显示）。 */
  target: string;
  /** 完整年月日时分秒，时间戳原样显示。 */
  time: string;
}
/** 工作台最近动态，按时间倒序；页面只展示前 10 条。
 *  结构：【功能模块】操作功能  操作内容（操作人名称 + 动作 + 内容）  时间。
 *  说明：数据来自模块内的类型化业务记录，接入动态接口时替换本数组即可。 */
export const activities: Activity[] = [
  { id: 'ACT-0010', module: 'projects', action: 'started', actor: '张三', target: 'PROJ-0001 智能网联汽车数据安全合规自评项目', time: '2026-11-12 14:22:08' },
  { id: 'ACT-0009', module: 'testing', action: 'filled', actor: '李四', target: 'TEST-0003 排放测试记录', time: '2026-11-12 11:06:42' },
  { id: 'ACT-0008', module: 'templates', action: 'template', actor: '王五', target: 'TPL-0001 车型配置模板', time: '2026-11-12 09:41:15' },
  { id: 'ACT-0007', module: 'projects', action: 'started', actor: '张三', target: 'PROJ-0012 动力电池合规项目', time: '2026-11-11 17:33:50' },
  { id: 'ACT-0006', module: 'reports', action: 'submitted', actor: '李四', target: 'RPT-0002 数据安全合规报告', time: '2026-11-11 15:18:07' },
];
