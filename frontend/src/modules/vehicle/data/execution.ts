import { vehicleSectionState } from '../../../shared/vehicleSectionState';
import { isPendingVehicleExample } from '../../task-execution/data/pendingExamples';
import { appendReview, executionTransaction, snapshotReferences, pendingDependencies, requireDependencies, requireWritablePrevious, startExecutionRound, invalidateDependents, registerDependencyProvider, type DependencyRecord } from '../../../shared/executionDependencies';
import { childLocked, requireTaskAvailable } from '../../projects/data/suspension';
import { projects, MOCK_CURRENT_USER, syncProjectApproval, type Project, type SubTask, type TaskHistoryEvent } from '../../projects/data/projects';
import { templateRecords, type TemplateRecord } from '../../templates/data/templates';
import { items } from '../../sections/data/items';
import { saveVehicle, vehicleRecords, type Vehicle } from './vehicle';

import { ensureCollaboration, reopenCollaboration } from './collaboration';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export function vehicleTemplateValid(template: TemplateRecord | undefined): template is TemplateRecord {
  return !!template && template.type === 'vehicle' && template.status === 'completed' && template.entries.length > 0
    && template.entries.every(entry => entry.name.trim() && !!entry.tag && ['number', 'ordered', 'table', 'rich', 'text'].includes(entry.format)
      && (entry.format !== 'table' || !!entry.columns?.length && entry.columns.every(column => column.trim())));
}

export function createVehicleTask(project: Project, child: SubTask, template: TemplateRecord): Vehicle {
  const snapshot = snapshotReferences(template, templateRecords.value);
  const record: Vehicle = {
    id: `${project.id}-vehicle`, projectId: project.id, name: project.name, priority: project.priority,
    status: child.status, sectionExecutionSubmitted: isPendingVehicleExample(project.id) || !['pending', 'submitting'].includes(child.status), createdAt: project.createdAt, start: project.updatedAt.slice(0, 10), end: child.target,
    actual: '', brand: project.brand, series: project.series, model: project.model,
    region: snapshot.region, country: snapshot.country, type: snapshot.vehicleType,
    template: snapshot.id, version: snapshot.version, templateSnapshot: snapshot,
    executor: child.executor, reviewer: child.reviewer, note: '', attachment: '',
    sourceProject: clone(project),
    entries: snapshot.entries.map((entry, index) => ({
      id: entry.id, name: entry.name, format: entry.format, note: entry.note, tag: entry.tag || '',
      columns: entry.columns ? [...entry.columns] : undefined,
      values: [entry.format === 'ordered' ? String(index + 1) : ''],
    })),
  };
  ensureCollaboration(record);
  if (!record.sectionExecutionSubmitted) for (const group of record.assignments || []) group.owner = '';
  return record;
}

function syncVehicleSection(next: Vehicle, existing?: typeof items[number], parent = projects.value.find(project => project.id === next.projectId)) {
  if (parent && !existing && !items.some(section => section.project === parent.id && section.type === 'vehicle')) {
    items.push({ id: `${parent.id}-vehicle-section`, project: parent.id, type: 'vehicle', name: parent.name,
      law: '', priority: parent.priority, status: 'pending', creator: parent.creator, handledBy: [], ccUsers: [],
      entries: [], executionSubmitted: false, executor: parent.subTasks.find(task => task.code === 'vehicle')?.executor || '',
      reviewer: next.reviewer, createdAt: next.createdAt || parent.createdAt, start: next.start, end: next.end,
      executedAt: '', reviewedAt: '', actual: '' });
  }
  for (const section of existing ? [existing] : items.filter(section => section.project === next.projectId && section.type === 'vehicle')) {
    if (next.sectionExecutionSubmitted === false) {
      section.status = next.sectionDraft ? 'submitting' : 'pending';
      section.executionSubmitted = false;
      section.tagOwners = Object.fromEntries((next.assignments || []).map(group => [group.tag, group.owner]));
      continue;
    }
    if (next.sectionExecutionSubmitted === true) {
      section.executionSubmitted = true;
      section.tagOwners = Object.fromEntries((next.assignments || []).map(group => [group.tag, group.owner]));
    }
    const history = [...new Map([...(next.sourceProject?.history || []), ...(parent?.history || [])].map(event=>[event.id,event])).values()];
    const state = vehicleSectionState(next, section, history);
    Object.assign(section, state);
    section.returnedFromReview = next.status === 'active' && next.returnedFromReview === true;
    section.executedAt = next.sectionExecutedAt || section.executedAt || '';
    const configured = parent?.subTasks.find(task=>task.code==='vehicle');
    if (configured) { configured.status = section.status; configured.returnedFromReview = section.returnedFromReview; }
    if (parent) syncProjectApproval(parent);
  }
}

// Restore task context alongside the local filling snapshot after a direct load or refresh.
for (const record of vehicleRecords.value) {
  ensureCollaboration(record);
  if (!record.projectId || !record.sourceProject) continue;
  const index = projects.value.findIndex(project => project.id === record.projectId);
  if (index >= 0) projects.value[index] = clone(record.sourceProject);
  else projects.value.push(clone(record.sourceProject));
  syncVehicleSection(record);
}

export function syncConfiguredVehicles() {
  const assigned = new Set(vehicleRecords.value.map(record => record.projectId));
  for (const project of projects.value) {
    if (['pending', 'submitting'].includes(project.status)) continue;
    const child = project.subTasks.find(task => task.code === 'vehicle');
    if (!child || assigned.has(project.id)) continue;
    // 停用模版不阻断既有任务（记录已存在时跳过）；仅新增绑定时排除停用模版。
    const template = templateRecords.value.find(record => record.id === child.template && record.type === 'vehicle' && record.status === 'completed' && !record.disabled);
    if (!vehicleTemplateValid(template)) continue;
    const record = createVehicleTask(project, child, template);
    // Authored fixtures follow the same template schema; dates come from their task events.
    const events = (project.history || []).filter(event => event.taskCodes.includes('vehicle'));
    const created = events.find(event => event.action === 'create' || event.action === 'execute');
    record.createdAt = created?.time || project.createdAt;
    record.start = record.createdAt.slice(0, 10);
    const submitted = ['reviewing', 'completed', 'rejected', 'withdrawn'].includes(child.status);
    const reviewEvent = [...events].reverse().find(event => event.action === 'review');
    const decision = [...events].reverse().find(event => event.action === 'approve' || event.action === 'reject');
    record.executedAt = submitted ? reviewEvent?.time || '' : '';
    record.reviewedAt = ['completed', 'rejected'].includes(child.status) ? decision?.time || '' : '';
    record.actual = child.status === 'completed' ? record.reviewedAt.slice(0, 10) : '';
    if (decision && ['completed', 'rejected'].includes(child.status)) appendReview(record, {
      opinion: decision.comment || (child.status === 'completed' ? '车型配置核对通过' : '请核对外廓尺寸与车辆配置说明'),
      result: child.status, time: decision.time,
    });
    for (const entry of record.entries) {
      if (!submitted && child.status !== 'active' && child.status !== 'submitting') continue;
      if (entry.format === 'text') entry.values = [entry.id?.endsWith('-market') ? template.region === 'northAmerica' ? '北美' : '国内' : project.model];
      if (!submitted && !(child.status === 'active' && entry.tag === 'TAG-PROJECT')) continue;
      if (entry.format === 'number') entry.values = [template.vehicleType === 'n2n3' ? '6800' : '1850'];
      if (entry.format === 'table') entry.values = [(entry.columns || []).length === 2
        ? '长\t4850\n宽\t1900\n高\t1680' : (entry.columns || []).map(() => '已核对').join('\t')];
      if (entry.format === 'rich') entry.values = [`**${project.model}** 车辆配置已按产品参数表核对。`];
    }
    if (record.assignments) for (const group of record.assignments) {
      group.owner = record.sectionExecutionSubmitted ? isPendingVehicleExample(project.id) ? child.executor : group.tag === 'TAG-PROJECT' ? '李四' : child.executor : '';
      if (child.status === 'active' && group.tag === 'TAG-PROJECT') group.status = 'submitted';
    }
    try { saveVehicle(record); } catch { vehicleRecords.value.unshift(record); }
  }
}

/** 分项返工重新提交（车型配置分项，2026-12-17 三轮裁决）：车型执行记录回到「进行中·返工」，
 *  保留已填参数，清空审批意见 / 审批时间 / 实际结束。 */
function resetSectionVehicleInternal(projectId: string): boolean {
  const record = vehicleRecords.value.find(row => row.projectId === projectId);
  if (!record) return false;
  const next = clone(record);
  startExecutionRound(next);
  reopenCollaboration(next, '', false);
  saveVehicle(next);
  invalidateDependents(next);
  return true;
}

export function commitVehicleTask(next: Vehicle, action: TaskHistoryEvent['action'], opinion = '') {
  // 2026-12-17 裁决：车型配置驳回 / 撤回进入返工，同事务级联重开全部下游已通过记录
  // （技术资料 → 测试记录 / 报告 / 证书），逐层传播且历史与填写内容保留。
  if (action !== 'reject' && action !== 'withdraw') return commitVehicleTaskInternal(next, action, opinion);
  return executionTransaction(() => {
    const result = commitVehicleTaskInternal(next, action, opinion);
    invalidateDependents(next);
    return result;
  });
}
function commitVehicleTaskInternal(next: Vehicle, action: TaskHistoryEvent['action'], opinion = '') {
  if (next.sectionExecutionSubmitted === false) throw new Error('Vehicle section must be submitted before filling');
  requireWritablePrevious(vehicleRecords.value.find(row => row.id === next.id), next);
  // 落库前再次校验上游引用依赖：来源未「已完成」时禁止填写、提交与审批（2026-12-17 轮次规则）。
  requireDependencies(next);
  if(action==='reject' || action==='withdraw')reopenCollaboration(next,action==='reject'?opinion:'',action==='reject');
  requireTaskAvailable(next.projectId || '', next.status);
  const parent = projects.value.find(project => project.id === next.projectId);
  if (parent) {
    const updated = clone(parent);
    const child = updated.subTasks.find(task => task.code === 'vehicle');
    const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
    updated.updater = MOCK_CURRENT_USER.name;
    updated.updatedAt = now;
    updated.history ??= [];
    updated.history.push({ id: crypto.randomUUID(), round: next.approvalRound || 1, action, actor: MOCK_CURRENT_USER.name, time: now,
      taskCodes: ['vehicle'], taskName: updated.name, sourceId: next.id, comment: opinion || undefined });
    const section = items.find(section=>section.project===next.projectId && section.type==='vehicle');
    if (child) { child.status = vehicleSectionState(next, section, updated.history).status; child.returnedFromReview = next.status==='active' && next.returnedFromReview===true; }
    if (updated.subTasks.length && updated.subTasks.every(task => task.status === 'completed')) {
      updated.sectionApprovalReady = true;
      updated.status = 'reviewing';
    } else {
      // 2026-12-17 三级状态机：分项未全部通过时主任务保持进行中（驳回/撤回后退出待审批）。
      syncProjectApproval(updated);
    }
    next.sourceProject = updated;
  }
  // Persist before changing any related reactive state so storage failures leave all views intact.
  saveVehicle(next);
  if (parent && next.sourceProject) Object.assign(parent, clone(next.sourceProject));
  syncVehicleSection(next);
}



export function resetSectionVehicle(projectId: string) { return executionTransaction(() => resetSectionVehicleInternal(projectId)); }

/** Repair only projections: preserve the child's values/reviews and independent section decisions. */
export function repairVehicleSectionStates() {
  const sections = new Map(items.filter(row=>row.type==='vehicle').map(row=>[row.project,row]));
  const parents = new Map(projects.value.map(row=>[row.id,row]));
  for (const record of vehicleRecords.value) syncVehicleSection(record, sections.get(record.projectId || ''), parents.get(record.projectId || ''));
}
