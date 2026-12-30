import { PENDING_EXECUTION_EXAMPLES, pendingExampleTypes } from '../../task-execution/data/pendingExamples';
import { MAIN_TASK_STATUSES, aggregateTaskStatus, type TaskStatus } from '../../../shared/taskLifecycle';
import { computed, reactive, ref } from 'vue';
import { fixtureRegulationScope } from './regulationCatalog';
import { sectionSeeds, ensureSectionSeeds, downstreamScenarios, scenarioTypes } from '../../sections/data/fixtures';

/** 任务类型：分项任务（由子项审批状态派生父任务状态）/ 独立任务（状态手动维护） */
export type ProjectType = 'section' | 'standalone';

/** 任务状态机（需求4）：待处理 / 待提交 / 进行中 / 审批中 / 已驳回 / 已完成 / 已撤回 / 已作废 */
export type ProjectStatus = TaskStatus;

/** 任务优先级（与自评「新建任务」抽屉一致：紧急 / 高 / 中 / 低） */
export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low';

export const STATUS_CODES = MAIN_TASK_STATUSES;
export const PRIORITY_CODES = ['urgent', 'high', 'medium', 'low'] as const;
export const TASK_CODES = ['vehicle', 'technical', 'testing', 'certificate', 'report'] as const;
export const people = ['张三', '李四', '王五'];

/**
 * 分项任务的子项审批状态（与父任务状态机区分：子项含「审批驳回 rejected」）。
 * rejected=审批驳回 / completed=审批通过 / active=进行中 / reviewing=审批中 / pending=待处理。
 */
export type SubTaskStatus = TaskStatus;

/** 分项任务的子项（审批节点）：其审批状态 drive 父分项任务的派生状态（需求4） */
export interface SubTask {
  code: string;
  status: SubTaskStatus;
  target: string;
  executor: string;
  reviewer: string;
  template: string;
  /** 审批中撤回后返回进行中返工；重新提交审批后清除。 */
  returnedFromReview?: boolean;
}

export interface Attachment { name: string; size: number; file?: File }

export interface TaskExecutionDraft {
  regulationRegion?: string;
  regulationCountry?: string;
  regulations?: string[];
  brand: string;
  series: string;
  model: string;
  tasks: { code: string; enabled: boolean; target: string; template: string; executor?: string; reviewer?: string }[];
}

export interface TaskWithdrawal {
  source: 'hmg' | 'opendata';
  scope: 'execution' | 'task';
  actor: string; time: string; reason: string; round: number;
}

export interface TaskHistoryEvent {
  withdrawal?: TaskWithdrawal;
  round?: number;
  id: string;
  action: 'create' | 'draft' | 'execute' | 'review' | 'resubmit' | 'approve' | 'reject' | 'complete' | 'pause' | 'withdraw' | 'void';
  actor: string; time: string; taskCodes: string[];
  comment?: string; sourceId?: string;
  // Snapshot event context; later task edits must not rewrite historical content.
  taskName?: string; nextActor?: string;
  regulations?: { region: string; country: string; laws: string[] };
  vehicle?: { brand: string; series: string; model: string };
  taskConfigs?: { code: string; target: string; template: string }[];
}

export interface Project {
  regulationReferences?: { id: string; code: string; name: string; version: string; region: string; country: string }[];
  regulationRegion?: string;
  regulationCountry?: string;
  regulations?: string[];
  descendantsPaused?: boolean;
  /** HMG execution recall keeps the task active and gates child writes until resubmission. */
  executionRework?: boolean;
  executionRound?: number;
  withdrawal?: TaskWithdrawal;
  /** All section approvals finished; the main task awaits its own approval. */
  sectionApprovalReady?: boolean;
  executionDraft?: TaskExecutionDraft;
  history?: TaskHistoryEvent[];
  handledBy?: string[];
  ccUsers?: string[];
  id: string;
  name: string;
  /** 任务类型：分项任务 / 独立任务（任务执行阶段设置，需求2/3） */
  type: ProjectType;
  brand: string;
  series: string;
  model: string;
  priority: TaskPriority;
  status: ProjectStatus;
  owner: string;
  /** 主任务审批人（2026-12-17 用户裁决）：主任务由 OpenData 平台下发，审批人取自 OpenData 流程配置快照，
   *  HMG 只读展示；演示数据统一模拟为李四，审批示例按场景覆盖。与 owner 共同决定审批中行的操作：
   *  负责人可撤回、审批人可审批，两者可共存。 */
  reviewer?: string;
  /** 审计字段：系统自动填充且只读（需求3） */
  creator: string;
  createdAt: string;
  deadline: string;
  actualEnd: string;
  updater: string;
  updatedAt: string;
  /** 分项任务的子项集合，驱动派生状态 */
  subTasks: SubTask[];
  description?: string;
  orchestrationId?: string;
  attachments?: Attachment[];
}

/** 当前登录用户（mock，待接入权限接口）：新建 / 编辑自动记入创建人、更新人 */
export const MOCK_CURRENT_USER = reactive({ accountId: 'demo-wang', name: '王建国', role: 'compliance' as const });

/** 系统设置「任务编排」演示数据（暂无系统设置模块，内置 mock 供新建任务选择） */
export interface TaskOrchestrationNode { kind: 'submit' | 'review' | 'end'; label: string; detail: string }
export interface TaskOrchestration { id: string; name: string; nodes: TaskOrchestrationNode[] }
export const TASK_ORCHESTRATIONS: TaskOrchestration[] = [
  {
    id: 'ORC-001', name: '合规自评标准编排',
    nodes: [
      { kind: 'submit', label: '提交', detail: '提交人：全部成员' },
      { kind: 'review', label: '审核', detail: '指定成员：合规专员' },
      { kind: 'end', label: '结束', detail: '流程已结束' },
    ],
  },
  {
    id: 'ORC-002', name: '量产前快速评估编排',
    nodes: [
      { kind: 'submit', label: '提交', detail: '提交人：功能负责人' },
      { kind: 'review', label: '审核', detail: '指定成员：数据安全委员会' },
      { kind: 'review', label: '复核', detail: '指定成员：合规专员' },
      { kind: 'end', label: '结束', detail: '流程已结束' },
    ],
  },
];

function nowText(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function nextProjectId(records: Project[] = projects.value): string {
  const max = records.reduce((current, record) => Math.max(current, (/^PROJ-\d+$/.test(record.id) ? Number(record.id.slice(5)) : 0)), 0);
  return `PROJ-${String(max + 1).padStart(4, '0')}`;
}

/**
 * 分项类型任务：由子项审批状态派生父任务状态。
 * 2026-12-17 三级状态机（用户裁决）：上级只有在下级全部审批通过（completed）后才进入自己的
 * 审批流程；下级在审（reviewing）不等同于通过，上级保持「进行中」。
 */
export function deriveSectionStatus(subTasks: SubTask[]): ProjectStatus {
  return aggregateTaskStatus(subTasks.map(task => task.status));
}

/**
 * 主任务状态（2026-12-17 用户裁决）：
 * - 终态（已撤回 / 已作废 / 已驳回 / 已完成）保持业务结果；
 * - 任一主任务下所有分项任务全部审批通过（completed）→ 主任务进入「审批中」；
 * - 其余分项类型任务按子项聚合（下级在审 / 进行中 / 未通过都保持进行中，不提前进审批中）。
 */
export function projectStatus(record: Project): ProjectStatus {
  if (record.status === 'withdrawn' || record.status === 'voided' || record.status === 'rejected' || record.status === 'completed') return record.status;
  if (record.executionRework) return 'active';
  if (record.sectionApprovalReady) return 'reviewing';
  if (record.subTasks.length && record.subTasks.every(task => task.status === 'completed')) return 'reviewing';
  if (record.type !== 'section') return record.status;
  const derived = deriveSectionStatus(record.subTasks);
  if (derived === 'completed') return 'reviewing';
  // A submitted parent remains active while child tasks await their own configuration.
  return derived === 'pending' && record.status === 'active' ? 'active' : derived;
}

/** 分项/子项状态变化后同步主任务聚合状态：全部分项通过 → 审批中；退回返工 → 回到进行中。 */
export function syncProjectApproval(record: Project) {
  if (!record || record.executionRework || ['withdrawn', 'voided', 'rejected', 'completed'].includes(record.status)) return;
  if (record.subTasks.length && record.subTasks.every(task => task.status === 'completed')) {
    // 进入审批中时必须存在审批人（OpenData 流程配置快照；历史/缺省记录按演示默认值补齐）。
    record.reviewer ||= '李四';
    record.sectionApprovalReady = true;
    record.status = 'reviewing';
    return;
  }
  if (record.sectionApprovalReady) {
    record.sectionApprovalReady = false;
    if (record.status === 'reviewing') record.status = 'active';
  }
}

/** Local transition until the task API contract is available. Guard again at confirmation.
 *  数据层复核：仅审批中且当前用户为负责人可撤回（列表/详情入口已按身份收敛，此处防直达调用）。 */
export function withdrawProject(id: string): boolean {
  const record = projects.value.find(task => task.id === id);
  if (!record || projectStatus(record) !== 'reviewing' || ![MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.owner)) return false;
  const time = nowText();
  record.status = 'active';
  record.executionRework = true;
  record.sectionApprovalReady = false;
  record.descendantsPaused = true;
  record.withdrawal = { source: 'hmg', scope: 'execution', actor: MOCK_CURRENT_USER.name, time, reason: 'executionRecall', round: record.executionRound ?? 1 };
  record.updater = MOCK_CURRENT_USER.name;
  record.updatedAt = time;
  record.history ??= [];
  record.history.push({ id: crypto.randomUUID(), action: 'withdraw', actor: MOCK_CURRENT_USER.name, time, taskCodes: [], taskName: record.name, withdrawal: { ...record.withdrawal }, round: record.withdrawal.round });
  return true;
}

/** 主任务审批决定（2026-12-17）：审批中 → 已完成（通过）/ 已驳回（驳回），意见写入处理时间线。
 *  - 数据层复核：仅审批中且当前用户为主任务审批人可裁决（防直达越权）；
 *  - 审批通过：写实际结束日期，追加「审批通过（含意见）」与「任务完成」两条时间线事件；
 *  - 审批驳回：状态置已驳回，下一处理人为负责人；审批人记入处理人记录（handledBy），
 *    执行提交由执行抽屉把提交人记入处理人记录。 */
export function decideProject(id: string, result: 'completed' | 'rejected', opinion: string): boolean {
  const record = projects.value.find(task => task.id === id);
  if (!record || projectStatus(record) !== 'reviewing' || ![MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.reviewer || '')) return false;
  const time = nowText();
  record.status = result;
  record.sectionApprovalReady = false;
  if (result === 'completed') record.actualEnd = time.slice(0, 10);
  record.updater = MOCK_CURRENT_USER.name;
  record.updatedAt = time;
  record.handledBy = Array.from(new Set([...(record.handledBy ?? []), MOCK_CURRENT_USER.name]));
  record.history ??= [];
  record.history.push({
    id: crypto.randomUUID(), action: result === 'completed' ? 'approve' : 'reject',
    actor: MOCK_CURRENT_USER.name, time, taskCodes: [], taskName: record.name, comment: opinion,
    nextActor: result === 'rejected' ? record.owner : undefined,
  });
  if (result === 'completed') {
    record.history.push({ id: crypto.randomUUID(), action: 'complete', actor: MOCK_CURRENT_USER.name, time, taskCodes: [], taskName: record.name });
  }
  return true;
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  priority: TaskPriority;
  deadline?: string;
  orchestrationId: string;
  attachments?: Attachment[];
  type?: ProjectType;
}

/** 新建任务（需求2/3）：初始状态「待处理」，系统自动写入创建人 / 创建时间 / 更新人 / 更新时间，置顶写入列表 */
export function createProject(input: CreateProjectInput): Project {
  const now = nowText();
  const record: Project = {
    id: nextProjectId(),
    name: input.name,
    type: input.type ?? 'standalone',
    brand: '', series: '', model: '',
    priority: input.priority,
    status: 'pending',
    owner: MOCK_CURRENT_USER.name,
    /** 审批人模拟 OpenData 流程配置下发快照；HMG 只读展示。 */
    reviewer: '李四',
    creator: MOCK_CURRENT_USER.name,
    createdAt: now.slice(0, 16),
    deadline: input.deadline ?? '',
    actualEnd: '',
    updater: MOCK_CURRENT_USER.name,
    updatedAt: now,
    subTasks: [],
    ...(input.description ? { description: input.description } : {}),
    orchestrationId: input.orchestrationId,
    ...(input.attachments?.length ? { attachments: input.attachments.map((item) => ({ ...item })) } : {}),
  };
  record.history = [{ id: crypto.randomUUID(), action: 'create', actor: record.creator, time: now, taskCodes: [], taskName: record.name }];
  projects.value.unshift(record);
  return record;
}

/** 编辑任务（需求2）：仅更新抽屉内的基础字段，系统自动刷新更新人 / 更新时间 */
export function updateProject(id: string, patch: Partial<Pick<Project, 'name' | 'description' | 'priority' | 'deadline' | 'orchestrationId' | 'attachments'>>): void {
  const record = projects.value.find((item) => item.id === id);
  if (!record || record.status === 'withdrawn') return;
  Object.assign(record, patch, { updater: MOCK_CURRENT_USER.name, updatedAt: nowText() });
}

/** 执行任务（需求4）：待处理 → 进行中，系统自动刷新更新人 / 更新时间 */
export function executeProject(id: string): void {
  const record = projects.value.find((item) => item.id === id);
  if (!record || record.status !== 'pending') return;
  record.status = 'active';
  record.updatedAt = nowText();
  record.updater = MOCK_CURRENT_USER.name;
}

function sub(code: string, status: SubTaskStatus, executor = '张三', reviewer = '李四'): SubTask {
  return { code, status, target: '2026-12-15', executor, reviewer, template: 'TPL-0001' };
}

function build(seedIndex: number, overrides: Partial<Project>): Project {
  const status = (overrides.status ?? 'pending') as ProjectStatus;
  const type = (overrides.type ?? 'standalone') as ProjectType;
  const base: Project = {
    id: `PROJ-${String(seedIndex + 1).padStart(4, '0')}`,
    name: overrides.name ?? `任务${seedIndex + 1}`,
    type,
    brand: overrides.brand ?? (['pending', 'submitting'].includes(status) ? '' : `品牌${(seedIndex % 2) + 1}`),
    series: overrides.series ?? (['pending', 'submitting'].includes(status) ? '' : seedIndex % 2 ? 'S3' : 'S1'),
    model: overrides.model ?? (['pending', 'submitting'].includes(status) ? '' : seedIndex % 2 ? 'M4' : 'M1'),
    priority: (overrides.priority ?? PRIORITY_CODES[seedIndex % 4]) as TaskPriority,
    status,
    owner: overrides.owner ?? people[seedIndex % 3]!,
    // 主任务由 OpenData 平台下发，审批人取 OpenData 流程配置快照；演示数据统一模拟为李四（审批示例按场景覆盖）。
    reviewer: overrides.reviewer ?? '李四',
    creator: overrides.creator ?? '王建国',
    createdAt: overrides.createdAt ?? '2026-11-01 09:00',
    deadline: overrides.deadline ?? '2026-12-31',
    actualEnd: overrides.actualEnd ?? '',
    updater: overrides.updater ?? '王建国',
    updatedAt: overrides.updatedAt ?? '2026-11-10 18:30:00',
    subTasks: overrides.subTasks ?? [],
    regulationRegion: overrides.regulationRegion, regulationCountry: overrides.regulationCountry,
    regulations: overrides.regulations, regulationReferences: overrides.regulationReferences,
    ...(overrides.description ? { description: overrides.description } : {}),
    ...(overrides.orchestrationId ? { orchestrationId: overrides.orchestrationId } : {}),
    ...(overrides.attachments ? { attachments: overrides.attachments } : {}),
  };
  return base;
}

/* 种子数据：覆盖 8 态 + 分项任务四条派生规则演示 */
const seeds: Project[] = [
  build(0, { name: '智能网联汽车数据安全合规自评', status: 'pending', priority: 'urgent', type: 'standalone', owner: '张三' }),
  build(1, { name: '动力电池合规自评', status: 'submitting', priority: 'high', type: 'standalone', owner: '李四' }),
  build(2, { name: '车机系统隐私合规评估', status: 'active', priority: 'medium', type: 'standalone', owner: '王五', brand: '品牌1', series: 'S1', model: 'M1', subTasks: TASK_CODES.map(code => ({ ...sub(code, code === 'vehicle' ? 'active' : 'pending', '王五'), target: '2026-11-30', template: code === 'vehicle' ? 'vehicle-TPL-1' : '' })) }),
  build(3, { name: 'OTA 升级安全评估', status: 'reviewing', priority: 'high', type: 'standalone', owner: '张三', brand: '品牌2', series: 'S3', model: 'M4', subTasks: TASK_CODES.map(code => ({ ...sub(code, 'reviewing'), target: '2026-11-30', template: code === 'vehicle' ? 'vehicle-TPL-1' : '' })) }),
  build(4, { name: '数据出境安全评估', status: 'completed', priority: 'urgent', type: 'standalone', owner: '李四', actualEnd: '2026-11-06', brand: '品牌1', series: 'S1', model: 'M1', subTasks: TASK_CODES.map(code => ({ ...sub(code, 'completed'), target: '2026-11-05' })) }),
  build(5, { name: '用户画像合规整改', status: 'withdrawn', priority: 'low', type: 'standalone', owner: '王五' }),
  // 已作废示例（2026-12-17 用户裁决：作废仅在 OpenData 平台操作，HMG 只读展示同步状态）：
  // 保留完整执行配置（车辆信息 / 法规范围由 fixtureRegulationScope 注入 / 车型子项已作废），
  // 时间线含作废事件与作废原因，用于演示终态只读（行操作仅【详情】、详情顶部无操作）。
  build(6, { name: '座舱摄像头合规评估', status: 'voided', priority: 'medium', type: 'standalone', owner: '张三', brand: '品牌1', series: 'S1', model: 'M1', description: '座舱摄像头采集范围、存储期限与脱敏措施合规评估（流程由 OpenData 平台终止）。', subTasks: [{ ...sub('vehicle', 'voided', '张三', '李四'), target: '2026-11-30', template: 'TPL-1-3' }] }),
  // 分项任务：子项都审批通过 → 已完成
  build(7, { name: '整车合规分项任务', type: 'section', status: 'completed', brand: '品牌2', series: 'S3', model: 'M4', subTasks: [sub('vehicle', 'completed'), sub('technical', 'completed'), sub('testing', 'completed')] }),
  // 分项任务：有驳回、有通过、有进行中 → 进行中
  build(8, { name: '三电系统分项任务', type: 'section', status: 'active', subTasks: [sub('vehicle', 'rejected'), sub('technical', 'completed'), sub('testing', 'active')] }),
  // 分项任务：有驳回、有通过（无进行中）→ 进行中
  build(9, { name: '智能驾驶分项任务', type: 'section', status: 'active', subTasks: [sub('certificate', 'rejected'), sub('report', 'completed')] }),
  // 分项任务：无驳回、都在审批中、无进行中 → 审批中
  build(10, { name: '座舱娱乐分项任务', type: 'section', status: 'reviewing', subTasks: [sub('vehicle', 'reviewing'), sub('technical', 'reviewing')] }),
  // 2026-12-21 数据修正：两项主任务初始按待处理 / 待提交创建时未写车型参数，但其分项已提交执行
  // （PROJ-0012 技术资料 / 测试记录、PROJ-0013 技术资料）并触发主任务升为进行中，车辆配置须与主任务状态一致。
  build(11, { name: '充电接口合规评估', status: 'pending', priority: 'low', type: 'standalone', owner: '李四', brand: '品牌1', series: 'S1', model: 'M2' }),
  build(12, { name: '定位数据采集合规', status: 'submitting', priority: 'medium', type: 'standalone', owner: '王五', brand: '品牌2', series: 'S3', model: 'M3' }),
  build(13, { name: '云端服务数据合规', status: 'active', priority: 'high', type: 'standalone', owner: '张三', brand: '品牌2', series: 'S3', model: 'M4', subTasks: TASK_CODES.map(code => ({ ...sub(code, code === 'vehicle' ? 'completed' : code === 'technical' ? 'active' : 'pending'), target: '2026-11-30', template: code === 'vehicle' ? 'vehicle-TPL-2' : code === 'technical' ? 'technical-TPL-1' : '' })) }),
  build(14, { name: '车联网通信安全评估', status: 'withdrawn', priority: 'urgent', type: 'section', owner: '李四', brand: '品牌1', series: 'S1', model: 'M2', subTasks: ['vehicle', 'testing', 'report'].map(code => ({ ...sub(code, 'reviewing', '李四', '王五'), target: '2026-11-30', template: code === 'vehicle' ? 'vehicle-TPL-2' : '' })) }),
  build(15, { name: '供应商数据合规审计', status: 'completed', priority: 'medium', type: 'standalone', owner: '王五', actualEnd: '2026-11-09', brand: '品牌2', series: 'S3', model: 'M5', subTasks: ['technical', 'certificate', 'report'].map(code => ({ ...sub(code, 'completed'), target: '2026-11-08' })) }),
  build(16, { name: '历史数据清理专项', status: 'withdrawn', priority: 'low', type: 'standalone', owner: '张三' }),
  // 已驳回返工示例（2026-12-17 用户裁决：已驳回计入待办、可编辑重新提交）：携带完整执行配置
  // （车型/法规信息由 fixtureRegulationScope 按 PROJ-0018 注入；仅车型子项，不派生分项管理额外种子行），
  // 保证「待处理的 → 编辑 → 提交」可闭环回到进行中。
  build(17, { name: '车辆数据分类分级评估', status: 'rejected', priority: 'high', owner: MOCK_CURRENT_USER.name, brand: '品牌1', series: 'S1', model: 'M1', subTasks: [{ ...sub('vehicle', 'active', MOCK_CURRENT_USER.name, '李四'), target: '2026-12-15', template: 'TPL-1-3' }] }),
  // 2026-12-17 主任务聚合示例：全部分项任务审批通过（completed）→ 主任务状态「审批中」。
  build(18, { name: '整车电子电气分项任务', type: 'section', status: 'active', priority: 'high', subTasks: [sub('vehicle', 'completed'), sub('technical', 'completed'), sub('testing', 'completed')] }),
];

// Linked example generated through the same section, template and execution-record owners.
seeds.push(build(40, {
  name: 'M1 整车认证全链路任务',
  type: 'section',
  status: 'active',
  priority: 'high',
  owner: MOCK_CURRENT_USER.name,
  brand: '品牌1',
  series: 'S1',
  model: 'M1',
  description: '车型配置已审批通过，技术资料待执行，后续关联测试记录、报告及证书。',
  subTasks: ['vehicle', 'technical', 'testing', 'report', 'certificate'].map(code => ({
    ...sub(code, code === 'vehicle' ? 'completed' : 'active', MOCK_CURRENT_USER.name, '李四'),
    target: '2026-12-30',
    template: code === 'vehicle' ? 'TPL-1-3' : '',
  })),
}));

seeds.push(build(42, {
  name: 'M1 技术资料执行中任务',
  type: 'section',
  status: 'active',
  priority: 'high',
  owner: MOCK_CURRENT_USER.name,
  brand: '品牌1',
  series: 'S1',
  model: 'M1',
  description: '车型配置已审批通过，技术资料已开始填写，等待补充其余参数并提交审批。',
  subTasks: [
    { ...sub('vehicle', 'completed', MOCK_CURRENT_USER.name), template: 'TPL-1-3' },
    { ...sub('technical', 'active', MOCK_CURRENT_USER.name), template: '' },
  ],
}));

for (const scenario of downstreamScenarios) {
  seeds.push(build(Number(scenario.project.replace('PROJ-', '')) - 1, {
    name: scenario.name,
    type: 'section',
    status: 'active',
    priority: 'high',
    owner: MOCK_CURRENT_USER.name,
    brand: '品牌1',
    series: 'S1',
    model: 'M1',
    description: scenario.project==='PROJ-0083'?'同一报告分项合并法规001、002、003的报告模版，分别引用对应法规已审批通过的技术资料及测试记录；公共字段只填写一次。':scenario.project==='PROJ-0082'?'多法规共同填写与逐法规审批，车型配置已通过，技术资料和测试记录可并行执行。':'已关联同一主任务下审批通过的上游数据，继续完成本任务填写与审批。',
    subTasks: scenarioTypes(scenario.type).map(type => ({
      ...sub(type === 'test' ? 'testing' : type, scenario.project==='PROJ-0082' && type!=='vehicle'?'active':type === scenario.type ? 'active' : 'completed', MOCK_CURRENT_USER.name),
      template: type === 'vehicle' ? 'TPL-1-3' : '',
    })),
  }));
}

// Templates for non-vehicle types belong to section execution entries, not main task configuration.
for (const task of seeds) for (const child of task.subTasks) if (child.code !== 'vehicle') child.template = '';
// 主任务撤回闩锁种子（2026-12-16 用户裁决演示数据）：撤回的分项型主任务，其下级统一显示已撤回并只读。
for (const task of seeds) if (task.status === 'withdrawn' && task.type === 'section') task.descendantsPaused = true;

// Local historical fixtures exercise the lifecycle. These are not recovered server audit records.
for (const task of seeds) {
  const stage = task.type === 'section' ? deriveSectionStatus(task.subTasks) : task.status;
  const event = (action: NonNullable<Project['history']>[number]['action'], hour: string, code?: string): NonNullable<Project['history']>[number] => ({
    id: `${task.id}-${action}-${code || 'task'}-${hour}`, action,
    actor: action === 'approve' || action === 'reject' ? '李四' : task.owner,
    time: `2026-11-05 ${hour}:00:00`, taskCodes: code ? [code] : [], taskName: task.name,
    nextActor: action === 'review' ? '李四' : action === 'approve' && hour === '10' ? task.owner : undefined,
  });
  task.history = [{ id: `${task.id}-create`, action: 'create', actor: task.creator, time: task.createdAt, taskCodes: [], taskName: task.name, nextActor: '李四' }, event('review', '09')];
  if (stage === 'submitting') continue;
  if (stage === 'rejected') {
    task.history.push({ ...event('reject', '10'), nextActor: task.creator, comment: '请补充任务范围及评估依据。' });
    continue;
  }
  task.history.push(event('approve', '10'));
  if (stage === 'pending') continue;
  if (stage === 'withdrawn' || stage === 'voided') {
    task.history.push(event(stage === 'withdrawn' ? 'withdraw' : 'void', '11'));
    continue;
  }
  task.history.push(event('execute', '11'));
  for (const subtask of task.subTasks) {
    task.history.push(event(subtask.status === 'pending' ? 'create' : 'execute', '12', subtask.code));
    if (['reviewing', 'completed', 'rejected'].includes(subtask.status)) task.history.push(event('review', '13', subtask.code));
    if (subtask.status === 'rejected') task.history.push(event('reject', '14', subtask.code));
    if (subtask.status === 'completed') task.history.push(event('approve', '14', subtask.code));

  }
  if (stage === 'reviewing' || stage === 'completed') task.history.push(event('review', '15'));
  if (stage === 'completed') task.history.push(event('approve', '16'), event('complete', '17'));
}

// Rebuild missing linked section fixtures and main scopes from a shared deterministic catalog.
for (const task of seeds) {
  if (task.subTasks.length) Object.assign(task, fixtureRegulationScope(task.id));
  ensureSectionSeeds(task.id, task.subTasks);
}
for (const task of seeds.filter(task => task.status === 'withdrawn')) {
  task.withdrawal = { source: 'opendata', scope: 'task', actor: task.updater, time: task.updatedAt, reason: 'platformRecall', round: 1 };
}
// Section fixtures are linked before exporting task state, so direct loads of either module agree.
for (const task of seeds) {
  const sections = sectionSeeds.filter(row => row.project === task.id);
  if (!sections.length) continue;
  const personName = (id: string) => id === MOCK_CURRENT_USER.accountId ? MOCK_CURRENT_USER.name : id === 'section-executor' ? people[0]! : people[1]!;
  for (const section of sections) {
    const code = section.type === 'test' ? 'testing' : section.type;
    const child = task.subTasks.find(child => child.code === code);
    const configured = { code, status: section.status, target: section.end, executor: personName(section.executor), reviewer: personName(section.reviewer), template: code === 'vehicle' ? child?.template ?? 'vehicle-TPL-1' : '' };
    if (child) Object.assign(child, configured); else task.subTasks.push(configured);
  }
  if (task.id === 'PROJ-0004' || task.id === 'PROJ-0010') {
    const vehicle = { code: 'vehicle', status: 'completed' as const, target: '2026-11-05', executor: people[0]!, reviewer: people[1]!, template: 'TPL-1-3' };
    const configured = task.subTasks.find(child => child.code === 'vehicle');
    if (configured) Object.assign(configured, vehicle); else task.subTasks.unshift(vehicle);
  }
  if (task.brand === '品牌2' && task.series !== 'S3') { task.series = 'S3'; task.model = 'M4'; }
  for (const child of task.subTasks) child.template = child.code === 'vehicle' ? 'TPL-1-3' : '';
  // 终态保真（2026-12-16 修复）：主任务撤回/作废/驳回是明确业务结果，
  // 不得被 section 种子回写覆盖为 active（撤回闩锁依赖 status='withdrawn' + descendantsPaused）。
  if (!['withdrawn', 'voided', 'rejected', 'completed'].includes(task.status)) task.status = 'active';
  if (task.status === 'completed') task.actualEnd = '2026-11-12';
  const history: TaskHistoryEvent[] = [];
  const event = (id: string, action: TaskHistoryEvent['action'], time: string, actor: string, taskCodes: string[] = [], nextActor?: string) => {
    const entry: TaskHistoryEvent = { id: `${task.id}-${id}`, action, time, actor, taskCodes, taskName: task.name, nextActor };
    history.push(entry);
    return entry;
  };
  event('create', 'create', task.createdAt, task.creator, [], people[1]);
  event('review', 'review', '2026-11-02 09:00:00', task.creator, [], people[1]);
  event('approve', 'approve', '2026-11-02 10:00:00', people[1]!, [], task.owner);
  const execution = event('execute', 'execute', '2026-11-05 09:00:00', task.owner);
  execution.vehicle = { brand: task.brand, series: task.series, model: task.model };
  execution.taskConfigs = task.subTasks.map(({ code, target, template }) => ({ code, target, template }));
  for (const section of sections) {
    const code = section.type === 'test' ? 'testing' : section.type;
    const executor = personName(section.executor);
    const reviewer = personName(section.reviewer);
    event(`${section.id}-create`, 'create', '2026-11-06 09:00:00', task.owner, [code]);
    if (section.status === 'pending') continue;
    event(`${section.id}-draft`, 'draft', '2026-11-07 09:00:00', executor, [code]);
    if (section.status === 'submitting') continue;
    event(`${section.id}-execute`, 'execute', '2026-11-08 09:00:00', executor, [code]);
    if (['reviewing', 'completed', 'rejected', 'withdrawn'].includes(section.status)) event(`${section.id}-review`, 'review', '2026-11-09 09:00:00', executor, [code], reviewer);
    if (section.status === 'completed') event(`${section.id}-approve`, 'approve', '2026-11-10 09:00:00', reviewer, [code]);
    if (section.status === 'rejected') event(`${section.id}-reject`, 'reject', '2026-11-10 09:00:00', reviewer, [code], executor);
    if (section.status === 'withdrawn') event(`${section.id}-withdraw`, 'withdraw', '2026-11-10 09:00:00', executor, [code]);
    if (section.status === 'voided') event(`${section.id}-void`, 'void', '2026-11-10 09:00:00', task.owner, [code]);
  }
  for (const child of task.subTasks.filter(child => !sections.some(section => (section.type === 'test' ? 'testing' : section.type) === child.code))) {
    const day = child.code === 'vehicle' ? '2026-11-05' : '2026-11-08';
    event(`${child.code}-create`, 'create', `${day} 10:00:00`, task.owner, [child.code]);
    if (child.status === 'pending') continue;
    event(`${child.code}-execute`, 'execute', `${day} 11:00:00`, child.executor, [child.code]);
    if (['reviewing', 'completed', 'rejected'].includes(child.status)) event(`${child.code}-review`, 'review', `${day} 12:00:00`, child.executor, [child.code], child.reviewer);
    if (child.status === 'completed') event(`${child.code}-approve`, 'approve', `${day} 13:00:00`, child.reviewer, [child.code]);
    if (child.status === 'rejected') event(`${child.code}-reject`, 'reject', `${day} 13:00:00`, child.reviewer, [child.code], child.executor);
  }
  if (task.status === 'completed') {
    event('final-review', 'review', '2026-11-11 09:00:00', task.owner, [], people[1]);
    event('final-approve', 'approve', '2026-11-12 09:00:00', people[1]!);
    event('complete', 'complete', '2026-11-12 10:00:00', task.owner);
  }
  for (const entry of history) if (entry.action === 'withdraw' && !entry.taskCodes.length && task.withdrawal) entry.withdrawal = { ...task.withdrawal };
  task.history = history.sort((a, b) => a.time.localeCompare(b.time));
  task.updatedAt = task.history[task.history.length - 1]!.time;
  task.updater = task.history[task.history.length - 1]!.actor;
}

// Relationship fixtures for the current account, pending backend task/CC contracts.
seeds[4]!.handledBy = [MOCK_CURRENT_USER.name];
seeds[7]!.handledBy = [MOCK_CURRENT_USER.name];
seeds[15]!.handledBy = [MOCK_CURRENT_USER.name];
seeds[2]!.ccUsers = [MOCK_CURRENT_USER.name];
seeds[8]!.ccUsers = [MOCK_CURRENT_USER.name];
// Linked vehicle execution scenarios cover drafts, withdrawals, cancellation and reviewer access.
const vehicleScenarios = [
  { name: 'M2 车型基础参数核对', status: 'pending' },
  { name: 'M3 车型配置资料填写', status: 'submitting' },
  { name: 'M4 车型配置补充核对', status: 'withdrawn' },
  { name: 'M5 车型配置变更终止', status: 'voided' },
  { name: 'M1 车型配置参数审批', status: 'reviewing' as const, reviewIdentity: 'reviewer' as const },
  { name: 'M6 车型配置复核审批', status: 'reviewing' as const, reviewIdentity: 'submitter' as const },
  // 2026-12-17 终版裁决：审批中三态示例——仅审批人（详情/审批）、仅提交人（详情/撤回）、提交人=审批人（三键）。
  { name: 'M7 车型配置终审复核', status: 'reviewing' as const, reviewIdentity: 'both' as const },
  // 2026-12-21 补充（用户纠偏）：驳回示例——执行人=当前用户，验证已驳回行操作【详情】【编辑】
  // 且归集到「待处理的」页签（返工重提）。执行人非当前用户的驳回行为只读演示。
  { name: 'M8 车型配置驳回返工', status: 'rejected' as const },
] as const;
for (const [index, scenario] of vehicleScenarios.entries()) {
  // 审批身份：reviewer=仅当前用户为审批人（张三提交/王建国审批）；submitter=仅当前用户为提交人；both=同一人。
  const vehiclePeople = scenario.status === 'reviewing'
    ? scenario.reviewIdentity === 'reviewer' ? { executor: people[0]!, reviewer: MOCK_CURRENT_USER.name }
      : scenario.reviewIdentity === 'submitter' ? { executor: MOCK_CURRENT_USER.name, reviewer: people[1]! }
      : { executor: MOCK_CURRENT_USER.name, reviewer: MOCK_CURRENT_USER.name }
    : { executor: MOCK_CURRENT_USER.name, reviewer: people[1]! };
  const task = build(19 + index, { name: scenario.name, status: 'active', owner: MOCK_CURRENT_USER.name,
    brand: index === 2 || index === 3 ? '品牌2' : '品牌1', series: index === 1 ? 'S2' : index === 2 || index === 3 ? 'S3' : 'S1', model: ['M2', 'M3', 'M4', 'M5', 'M1', 'M6', 'M7', 'M8'][index]!, priority: 'medium',
    subTasks: [{ code: 'vehicle', status: scenario.status, target: '2026-12-30', template: 'TPL-1-3',
      executor: vehiclePeople.executor, reviewer: vehiclePeople.reviewer }],
  });
  const add = (action: TaskHistoryEvent['action'], day: string, actor: string, taskCodes: string[]) => {
    task.history!.push({ id: `${task.id}-${action}-${task.history!.length}`, action, actor, time: `2026-11-${day} 09:00:00`, taskCodes, taskName: task.name });
  };
  task.history = [];
  add('create', '01', task.creator, []);
  add('review', '02', task.creator, []);
  add('approve', '03', people[1]!, []);
  add('execute', '04', task.owner, []);
  add('create', '04', task.owner, ['vehicle']);
  if (scenario.status !== 'pending') add('draft', '05', task.subTasks[0]!.executor, ['vehicle']);
  if (['withdrawn', 'reviewing', 'rejected'].includes(scenario.status)) add('review', '06', task.subTasks[0]!.executor, ['vehicle']);
  if (scenario.status === 'withdrawn') add('withdraw', '07', task.subTasks[0]!.executor, ['vehicle']);
  if (scenario.status === 'voided') add('void', '07', task.owner, ['vehicle']);
  if (scenario.status === 'rejected') add('reject', '07', task.subTasks[0]!.reviewer, ['vehicle']);
  task.updatedAt = task.history[task.history.length - 1]!.time;
  seeds.push(task);
}

// 作废示例（2026-12-17 用户裁决）：主任务作废由 OpenData 平台操作并同步状态到 HMG；
// HMG 侧不提供作废入口，仅展示同步后的「已作废」终态、作废事件与作废原因。
const voidedSample = seeds.find(task => task.id === 'PROJ-0007');
if (voidedSample) {
  const voidEvent = voidedSample.history?.find(event => event.action === 'void');
  const history = (voidedSample.history ?? []).filter(event => ['create', 'review', 'approve'].includes(event.action));
  history.push({
    id: 'PROJ-0007-execute', action: 'execute', actor: voidedSample.owner, time: '2026-11-05 10:30:00', taskCodes: [], taskName: voidedSample.name,
    vehicle: { brand: voidedSample.brand, series: voidedSample.series, model: voidedSample.model },
    taskConfigs: voidedSample.subTasks.map(({ code, target, template }) => ({ code, target, template })),
  });
  if (voidEvent) history.push({ ...voidEvent, time: '2026-11-06 10:00:00', actor: '李四', comment: 'OpenData 平台流程配置调整，该任务流程终止。' });
  voidedSample.history = history;
  voidedSample.updatedAt = '2026-11-06 10:00:00';
  voidedSample.updater = '李四';
}

// Source approval precedes the next stage's execution in each linked workflow.
for (const scenario of downstreamScenarios) {
  const task = seeds.find(task => task.id === scenario.project)!;
  const sections = sectionSeeds.filter(section => section.project === task.id);
  const types = scenarioTypes(scenario.type);
  for (const section of sections) {
    const firstDay = 6 + types.indexOf(section.type) * 5;
    for (const event of task.history || []) {
      if (!event.id.startsWith(`${task.id}-${section.id}-`)) continue;
      const offset = event.action === 'create' ? 0 : event.action === 'draft' ? 1
        : event.action === 'execute' ? 2 : event.action === 'review' ? 3 : 4;
      event.time = `2026-11-${String(firstDay + offset).padStart(2, '0')} 09:00:00`;
    }
  }
  task.history?.sort((left, right) => left.time.localeCompare(right.time));
  task.updatedAt = task.history!.at(-1)!.time;
}

// Vehicle fixtures reference the actual completed templates used by the execution workflow.
for (const task of seeds) {
  const child = task.subTasks.find(child => child.code === 'vehicle');
  if (!child) continue;
  // Preserve the approved version referenced by the existing GB-2024-001 technical draft.
  child.template = task.id === 'PROJ-0013' ? 'TPL-1-3' : task.brand === '品牌2' ? 'TPL-1-7' : 'TPL-1-3';
  task.brand ||= '品牌1'; task.series ||= 'S1'; task.model ||= 'M1';
  for (const event of task.history || []) {
    for (const config of event.taskConfigs || []) if (config.code === 'vehicle') config.template = child.template;
  }
}
for (const task of seeds) {
  if (task.subTasks.length && !task.regulations?.length) Object.assign(task, fixtureRegulationScope(task.id));
  for (const event of task.history ?? []) {
    if (task.regulations?.length && ['execute', 'draft'].includes(event.action) && !event.regulations) event.regulations = {
      region: task.regulationRegion!, country: task.regulationCountry!, laws: [...task.regulations],
    };
  }
}
/* 主任务审批示例（2026-12-17 用户裁决）：审批中 × 当前用户身份的三种组合，
   分别演示操作列【详情·撤回】/【详情·审批】/【详情·撤回·审批】。
   owner=当前用户→可撤回，reviewer=当前用户→可审批，两者可共存（身份共存口径）。 */
const approvalScenarios = [
  { name: '整车数据安全终审', owner: MOCK_CURRENT_USER.name, reviewer: people[1]! },
  { name: '车联网服务数据终审', owner: people[0]!, reviewer: MOCK_CURRENT_USER.name },
  { name: '智能座舱数据终审', owner: MOCK_CURRENT_USER.name, reviewer: MOCK_CURRENT_USER.name },
] as const;
const approvalSeedBase = Math.max(...seeds.map(task => Number(task.id.replace('PROJ-', '')) || 0));
for (const [index, scenario] of approvalScenarios.entries()) {
  const task = build(approvalSeedBase + index, {
    name: scenario.name, status: 'reviewing', type: 'standalone', priority: 'high',
    owner: scenario.owner, reviewer: scenario.reviewer,
    brand: '品牌1', series: 'S1', model: 'M1',
  });
  // 审批中前置事实补全（2026-12-18 用户纠偏）：能进入审批中，说明主任务已执行配置、
  // 且全部子项（车型配置）审批通过（sectionApprovalReady 聚合口径）。补齐：
  // ① 审批聚合标记 + 子项已完成；② 法规范围（法规夹具按任务编号注入：偶数德国 / 奇数中国）；
  // ③ 完整处理时间线（新建 → 提交审批（执行配置）→ 审批通过 → 执行任务 → 子项送审 →
  //    子项审批通过 → 聚合升入审批中）。审批人快照由 build/reviewer 承载。
  task.sectionApprovalReady = true;
  task.subTasks = [{ code: 'vehicle', status: 'completed', target: '2026-12-15', executor: scenario.owner, reviewer: scenario.reviewer, template: 'TPL-1-3' }];
  Object.assign(task, fixtureRegulationScope(task.id));
  task.history = [
    { id: `${task.id}-create`, action: 'create', actor: task.creator, time: task.createdAt, taskCodes: [], taskName: task.name, nextActor: scenario.reviewer },
    { id: `${task.id}-execute`, action: 'execute', actor: scenario.owner, time: '2026-12-08 10:00:00', taskCodes: [], taskName: task.name,
      vehicle: { brand: task.brand, series: task.series, model: task.model },
      regulations: { region: task.regulationRegion!, country: task.regulationCountry!, laws: [...task.regulations!] },
      taskConfigs: [{ code: 'vehicle', target: '2026-12-15', template: 'TPL-1-3' }] },
    { id: `${task.id}-vehicle-create`, action: 'execute', actor: scenario.owner, time: '2026-12-08 10:00:00', taskCodes: ['vehicle'], taskName: task.name },
    { id: `${task.id}-vehicle-draft`, action: 'draft', actor: scenario.owner, time: '2026-12-09 09:00:00', taskCodes: ['vehicle'], taskName: task.name },
    { id: `${task.id}-vehicle-review`, action: 'review', actor: scenario.owner, time: '2026-12-09 15:00:00', taskCodes: ['vehicle'], taskName: task.name, nextActor: scenario.reviewer },
    { id: `${task.id}-vehicle-approve`, action: 'approve', actor: scenario.reviewer, time: '2026-12-10 09:30:00', taskCodes: ['vehicle'], taskName: task.name },
    { id: `${task.id}-review`, action: 'review', actor: scenario.owner, time: '2026-12-10 10:00:00', taskCodes: [], taskName: task.name, nextActor: scenario.reviewer },
  ];
  // The main task waits for its own approval only after the vehicle section's separate approval.
  const sectionId = `${task.id}-vehicle-section`;
  const childDecision = task.history.find(event => event.id === `${task.id}-vehicle-approve`);
  if (childDecision) childDecision.sourceId = `${task.id}-vehicle`;
  task.history.splice(task.history.length - 1, 0, { id: `${task.id}-vehicle-section-approve`, sourceId: sectionId,
    action: 'approve', actor: scenario.reviewer, time: '2026-12-10 09:45:00', taskCodes: ['vehicle'], taskName: task.name, comment: '车型配置分项核对通过' });
  sectionSeeds.push({ id: sectionId, project: task.id, type: 'vehicle', status: 'completed', law: '',
    start: '2026-12-08', end: '2026-12-15', actual: '2026-12-10', executor: scenario.owner, reviewer: scenario.reviewer,
    entries: [], executionSubmitted: true });
  task.updatedAt = '2026-12-10 10:00:00';
  task.updater = scenario.owner;
  seeds.push(task);
}
/* 待办示例（2026-12-17 用户纠偏）：「待处理的」页签只纳入待我办理的状态，补齐当前用户名下的
   待处理（【详情·执行】）与待提交（【详情·编辑】），与审批中三种组合共同覆盖待办操作列全集。 */
const todoScenarios = [
  { name: '车载网络数据合规评估', status: 'pending' as const },
  { name: '用户数据导出合规核查', status: 'submitting' as const },
];
const todoSeedBase = Math.max(...seeds.map(task => Number(task.id.replace('PROJ-', '')) || 0));
for (const [index, scenario] of todoScenarios.entries()) {
  const task = build(todoSeedBase + index, { name: scenario.name, status: scenario.status, type: 'standalone', priority: 'medium', owner: MOCK_CURRENT_USER.name });
  task.history = [{ id: `${task.id}-create`, action: 'create', actor: task.creator, time: task.createdAt, taskCodes: [], taskName: task.name }];
  seeds.push(task);
}
for (const task of seeds) if (task.withdrawal) for (const entry of task.history ?? []) {
  if (entry.action === 'withdraw' && !entry.taskCodes.length) entry.withdrawal ??= { ...task.withdrawal };
}
// Four dispatched main tasks, each with five unconfigured pending sections.
for (let index = 0; index < 4; index++) {
  const task = build(9299 + index, { name: `整车认证协同任务${index + 1}`, status: 'active', owner: MOCK_CURRENT_USER.name,
    brand: '品牌1', series: 'S1', model: 'M1' });
  Object.assign(task, fixtureRegulationScope(task.id));
  task.subTasks = TASK_CODES.map(code => ({ code, status: 'pending', target: '2026-12-31', executor: MOCK_CURRENT_USER.name,
    reviewer: '李四', template: code === 'vehicle' ? 'TPL-1-3' : '' }));
  task.history = [{ id: `${task.id}-execute`, action: 'execute', actor: MOCK_CURRENT_USER.name, time: task.updatedAt, taskCodes: [], taskName: task.name }];
  for (const child of task.subTasks) {
    const type = (child.code === 'testing' ? 'test' : child.code) as typeof sectionSeeds[number]['type'];
    sectionSeeds.push({ id: `${task.id}-${type}-section`, project: task.id, type, status: 'pending', law: '',
      start: task.updatedAt.slice(0, 10), end: child.target, actual: '', executor: MOCK_CURRENT_USER.accountId, reviewer: 'section-reviewer',
      entries: type === 'vehicle' ? [] : task.regulations!.map((law, row) => ({ id: `${task.id}-${type}-${row}`, law, template: '', externalReview: type === 'technical' ? false : undefined, approval: 'pending' })), executionSubmitted: false });
    task.history.push({ id: `${task.id}-${type}-create`, action: 'create', actor: MOCK_CURRENT_USER.name, time: task.updatedAt, taskCodes: [child.code], taskName: task.name });
  }
  seeds.push(task);
}
// Authored pending main tasks contain only platform task facts; execution configuration starts empty.
const pendingExampleNames = [
  '智能网联乘用车数据合规初审', '纯电动乘用车认证资料准备',
  '插电式混合动力车型法规核查', '轻型商用车车型认证评估',
  '城市客车认证执行配置', '车载语音交互数据合规核查',
  '驾驶员监测系统认证准备', '车外摄像头数据采集合规评估',
  '远程车辆诊断服务法规核查', '车载地图服务数据安全评估',
  '车辆软件升级合规资料核查', '新能源汽车充电数据合规评估',
  '车联网远程控制功能认证准备', '座舱乘员监测合规执行配置',
  '车辆紧急呼叫系统法规核查', '智能泊车系统认证资料准备',
  '车载无线通信模块合规评估', '新能源汽车电池数据法规核查',
  '车辆行驶数据记录功能认证准备', '跨境车型认证执行配置',
] as const;
const pendingExampleBase = Math.max(...seeds.map(task => Number(task.id.replace('PROJ-', '')) || 0));
export const PENDING_TASK_EXAMPLES: Project[] = pendingExampleNames.map((name, index) => {
  const time = `2026-12-25 09:${String(index + 1).padStart(2, '0')}:00`;
  const task = build(pendingExampleBase + index, {
    name, status: 'pending', type: 'standalone', owner: MOCK_CURRENT_USER.name,
    priority: PRIORITY_CODES[index % PRIORITY_CODES.length], creator: '张三',
    createdAt: time, updatedAt: time, updater: '张三', deadline: `2027-01-${String(index + 5).padStart(2, '0')}`,
    description: `请完成${name}的车型车辆、法规范围和分项信息执行配置。`,
  });
  task.history = [{ id: `${task.id}-create`, action: 'create', actor: task.creator, time,
    taskCodes: [], taskName: task.name }];
  return task;
});
seeds.push(...PENDING_TASK_EXAMPLES);
// Independent pending execution examples preserve existing record IDs and workflow scenarios.
for (const example of PENDING_EXECUTION_EXAMPLES) {
  const scope = fixtureRegulationScope(example.project);
  const law = scope.regulations[0]!;
  const task = build(Number(example.project.slice(5)) - 1, {
    name: example.name, status: 'active', type: 'section', owner: MOCK_CURRENT_USER.name,
    brand: '品牌1', series: 'S1', model: 'M1', priority: PRIORITY_CODES[Number(example.project.slice(5)) % 4],
    createdAt: '2026-11-20 09:00:00', updatedAt: '2026-11-25 10:00:00', deadline: '2026-12-31',
    ...scope, regulations: [law], regulationReferences: scope.regulationReferences.filter(row => row.code === law),
    subTasks: pendingExampleTypes(example.type).map(type => ({
      code: type === 'test' ? 'testing' : type, status: type === example.type ? 'pending' : 'completed',
      target: '2026-12-31', executor: MOCK_CURRENT_USER.name, reviewer: '李四', template: type === 'vehicle' ? 'TPL-1-3' : '',
    })),
  });
  task.history = [{ id: `${task.id}-dispatch`, action: 'execute', actor: task.owner, time: '2026-11-20 10:00:00', taskCodes: [], taskName: task.name }];
  for (const child of task.subTasks) {
    task.history.push({ id: `${task.id}-${child.code}-create`, action: 'create', actor: task.owner,
      time: child.status === 'pending' ? '2026-11-25 09:00:00' : '2026-11-21 09:00:00', taskCodes: [child.code], taskName: task.name });
    task.history.push({ id: `${task.id}-${child.code}-configured`, action: 'execute', actor: child.executor,
      time: child.status === 'pending' ? '2026-11-25 10:00:00' : '2026-11-21 10:00:00', taskCodes: [child.code], taskName: task.name });
    if (child.status === 'completed') {
      task.history.push({ id: `${task.id}-${child.code}-review`, action: 'review', actor: child.executor,
        time: '2026-11-24 09:00:00', taskCodes: [child.code], taskName: task.name });
      task.history.push({ id: `${task.id}-${child.code}-approve`, action: 'approve', actor: child.reviewer,
        time: '2026-11-24 10:00:00', taskCodes: [child.code], taskName: task.name, comment: '上游配置核对通过' });
    }
  }
  seeds.push(task);
}

// Stable ranges keep existing local tasks and their approval history intact on refresh.
const taskBatches: { status: ProjectStatus; firstId: number; subject: string }[] = [
  { status: 'pending', firstId: 9600, subject: '新车型准入核查' },
  { status: 'submitting', firstId: 9612, subject: '年度认证资料准备' },
  { status: 'active', firstId: 9624, subject: '选装配置一致性核查' },
  { status: 'reviewing', firstId: 9636, subject: '量产车型配置复核' },
  { status: 'completed', firstId: 9648, subject: '整车参数一致性验证' },
  { status: 'rejected', firstId: 9660, subject: '改款车型参数复核' },
  { status: 'withdrawn', firstId: 9672, subject: '车型变更影响评估' },
  { status: 'voided', firstId: 9684, subject: '试制车型认证核查' },
];
const productLines = [
  '纯电轿车', '插电混动轿车', '增程式轿车', '紧凑型 SUV', '中型 SUV', '纯电 SUV',
  '混动 MPV', '纯电 MPV', '两厢轿车', '跨界旅行车', '四驱 SUV', '长续航轿车',
];

function buildStatusExample(batch: typeof taskBatches[number], product: string, index: number): Project {
  const { status, firstId, subject } = batch;
  const day = (offset: number) => `2026-12-${String(8 + index + offset).padStart(2, '0')}`;
  const date = (offset: number, hour: string) => `${day(offset)} ${hour}:00`;
  const identity = approvalScenarios[index % approvalScenarios.length]!;
  const owner = status === 'reviewing' ? identity.owner : MOCK_CURRENT_USER.name;
  const reviewer = status === 'reviewing' ? identity.reviewer : '李四';
  const task = build(firstId + index - 1, {
    name: product + subject, status, owner, reviewer, creator: '王五', brand: '', series: '', model: '',
    description: `请核对${product}的适用法规、车型版本及配置参数，完成${subject}。`,
    createdAt: date(0, '09:00'), deadline: `2027-01-${String(10 + index).padStart(2, '0')}`,
  });
  const log = (action: TaskHistoryEvent['action'], actor: string, time: string, detail: Partial<TaskHistoryEvent> = {}) => {
    task.updater = actor;
    task.updatedAt = time;
    task.history ??= [];
    task.history.push({ id: `${task.id}-${task.history.length}-${action}`, action, actor, time, taskCodes: [], taskName: task.name, ...detail });
  };
  log('create', task.creator, task.createdAt);
  if (status === 'pending') return task;
  // Platform closure before execution has no configured vehicle or downstream work.
  if (status === 'withdrawn') {
    task.withdrawal = { source: 'opendata', scope: 'task', actor: task.creator, time: date(1, '09:30'), reason: 'platformRecall', round: 1 };
    log('withdraw', task.creator, task.withdrawal.time, { withdrawal: task.withdrawal, comment: '车型变更范围调整，撤回原任务。' });
    return task;
  }
  if (status === 'voided') {
    log('void', task.creator, date(1, '11:00'), { comment: '试制计划取消，终止本次认证核查。' });
    return task;
  }

  const vehicle = index % 2 ? { brand: '品牌1', series: 'S1', model: 'M1' } : { brand: '品牌2', series: 'S3', model: 'M4' };
  const scope = fixtureRegulationScope(task.id);
  const config = { code: 'vehicle', target: task.deadline, template: 'TPL-1-3' };
  const child: SubTask = { ...config, status: status === 'submitting' ? 'pending' : status === 'active' ? 'active' : 'completed', executor: owner, reviewer: '李四' };
  Object.assign(task, vehicle);
  task.subTasks = [child];
  const snapshot = { vehicle, regulations: { region: scope.regulationRegion, country: scope.regulationCountry, laws: scope.regulations }, taskConfigs: [config] };
  if (status === 'submitting') {
    task.executionDraft = { ...vehicle, regulationRegion: scope.regulationRegion, regulationCountry: scope.regulationCountry,
      regulations: scope.regulations, tasks: [{ ...config, enabled: true, executor: child.executor, reviewer: child.reviewer }] };
    log('draft', owner, date(1, '10:00'), snapshot);
    return task;
  }
  Object.assign(task, scope);
  task.handledBy = [owner];
  log('execute', owner, date(1, '10:00'), snapshot);
  const sectionId = `${task.id}-vehicle-section`;
  const section = { taskCodes: [child.code], sourceId: sectionId };
  const execution = { taskCodes: [child.code], sourceId: `${task.id}-vehicle` };
  sectionSeeds.push({ id: sectionId, project: task.id, type: 'vehicle', status: child.status, law: '',
    start: day(1), end: child.target, actual: child.status === 'completed' ? day(3) : '',
    executor: child.executor, reviewer: child.reviewer, entries: [], executionSubmitted: true });
  log('create', owner, date(1, '10:00'), section);
  log('execute', child.executor, date(1, '14:00'), section);
  log('draft', child.executor, date(2, '09:00'), execution);
  if (status === 'active') return task;

  // A main review follows two independent approvals, for the execution and its section.
  log('review', child.executor, date(2, '15:00'), { ...execution, nextActor: child.reviewer });
  log('approve', child.reviewer, date(3, '09:00'), { ...execution, comment: '车型参数与配置表一致。' });
  log('review', child.executor, date(3, '09:30'), { ...section, nextActor: child.reviewer });
  log('approve', child.reviewer, date(3, '10:00'), { ...section, comment: '车型配置分项核对通过。' });
  log('review', owner, date(3, '10:30'), { nextActor: reviewer });
  task.sectionApprovalReady = status === 'reviewing';
  if (status === 'rejected') {
    log('reject', reviewer, date(4, '09:30'), { nextActor: owner, comment: '请复核改款车型的适用法规范围后重新提交。' });
  } else if (status === 'completed') {
    log('approve', reviewer, date(4, '10:00'), { comment: '适用法规及整车配置核对通过。' });
    log('complete', reviewer, date(4, '10:00'));
    task.actualEnd = day(4);
    task.handledBy.push(reviewer);
  }
  return task;
}
export const TASK_STATUS_EXAMPLES = taskBatches.flatMap(batch => productLines.map((product, index) => buildStatusExample(batch, product, index)));
seeds.push(...TASK_STATUS_EXAMPLES);

export const projects = ref<Project[]>(seeds);
/** Shared related-task choices: task number descending; preserve source record order. */
export const relatedTaskOptions = computed(() => [...projects.value]
  .sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }))
  .map(task => ({ value: task.id, label: `${task.id} · ${task.name}`, task })));

