import { appendReview, executionTransaction, snapshotReferences, dependencySources, pendingDependencies, requireDependencies, requireWritablePrevious, startExecutionRound, invalidateDependents, registerDependencyProvider, type DependencyRecord } from '../../../shared/executionDependencies';
import { childLocked, requireTaskAvailable } from '../../projects/data/suspension';
import { reactive } from 'vue';
import { projects, MOCK_CURRENT_USER, syncProjectApproval, type Project, type TaskHistoryEvent } from '../../projects/data/projects';
import { TASK_STATUSES } from '../../../shared/taskLifecycle';
import { templateRecords, type TemplateRecord } from '../../templates/data/templates';
import { items } from '../../sections/data/items';
import { ensureCollaboration, reopenCollaboration } from '../../vehicle/data/collaboration';
import { vehicleRecords } from '../../vehicle/data/vehicle';
import type { Vehicle } from '../../vehicle/data/vehicle';
export const STATUS_CODES = TASK_STATUSES;
export interface TechnicalTask extends Vehicle {
  regulation: string; project: string; owner: string; ready: boolean; value: string; opinion: string;
  executedAt: string; reviewedAt: string; createdAt: string; sectionItemId?: string; sectionEntryId?: string;
  referenceEntryId?: string;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
/** 审批中演示身份（2026-12-17 终版裁决）：把执行记录的 owner/executor/reviewer/协作分工归一到三种身份组合，
 *  供列表按「提交人专属撤回 / 审批人专属审批 / 同一人三键」呈现。owner 用展示人名，与 canParticipate 人名称号一致。 */
export type ReviewIdentity = 'submitter' | 'reviewer' | 'both';
export function applyReviewIdentity(task: Vehicle & { owner?: string }, identity?: 'submitter' | 'reviewer' | 'both' | 'rotate', entrySlot = 0) {
  if (!identity) return;
  // slot='rotate'：同一分项的两条子项分别落「仅提交人」与「仅审批人」，配合另一分项的「同一人」覆盖三态。
  const resolved: 'submitter' | 'reviewer' | 'both' = identity === 'rotate'
    ? (entrySlot % 2 === 0 ? 'submitter' : 'reviewer')
    : identity;
  const current = MOCK_CURRENT_USER.name; // 王建国
  // 仅提交人：owner=当前用户、审批人=他人；仅审批人：owner=他人、审批人=当前用户；同一人：两者均为当前用户。
  const owner = resolved === 'reviewer' ? '张三' : current;
  const reviewer = resolved === 'submitter' ? '李四' : current;
  task.owner = owner; task.executor = owner;
  task.reviewer = reviewer;
  for (const group of task.assignments || []) group.owner = owner;
}
const storageKey = 'hmg-technical-execution-v1';
const clock = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date());
function buildTask(id: string, parent: Project, template: TemplateRecord, status: TechnicalTask['status'], regulation: string, owner: string, reviewer: string): TechnicalTask {
  const snapshot = snapshotReferences(template, templateRecords.value);
  const task: TechnicalTask = {
    id, project: parent.id, projectId: parent.id, name: parent.name, regulation, priority: parent.priority,
    status, createdAt: '2026-11-06 09:00:00', start: '2026-11-06', end: parent.deadline, actual: '',
    owner, executor: owner, reviewer, ready: true, value: '', opinion: '', executedAt: '', reviewedAt: '',
    brand: parent.brand, series: parent.series, model: parent.model,
    template: template.id, version: template.version, templateSnapshot: snapshot, sourceProject: clone(parent),
    region: template.region, country: template.country, type: template.vehicleType, note: '', attachment: '',
    entries: snapshot.entries.map(entry => ({ ...clone(entry), tag: entry.tag || '', values: [''] })),
  };
  task.referenceEntryId = task.entries.find(entry => /mass/.test(entry.id || '') || /整备质量/.test(entry.name))?.id;
  ensureCollaboration(task);
  return task;
}
const templates = templateRecords.value.filter(template => template.type === 'technical' && template.status === 'completed');
// Authored local fixtures retain existing TECH IDs and reference values used by tests/certificate modules.
// Execution fixtures are generated only from committed parent section/template links.
export const technicalTasks = reactive<TechnicalTask[]>([]);
try {
  const stored: unknown = JSON.parse(localStorage.getItem(storageKey) || 'null');
  if(Array.isArray(stored)) for(const record of stored) {
    const linkedSection = items.find(section => section.id === record?.sectionItemId);
    const linkedEntry = linkedSection?.entries?.find(entry => entry.id === record?.sectionEntryId && entry.law === record?.regulation && entry.template === record?.template);
    if(!linkedEntry || !record?.id || record.templateSnapshot?.type !== 'technical' || !Array.isArray(record.entries) || !record.sourceProject) continue;
    if (linkedSection?.project !== record.project) continue;
    ensureCollaboration(record);
    const index=technicalTasks.findIndex(task=>task.id===record.id);
    if(index<0)technicalTasks.push(record);else technicalTasks[index]=record;
    const parent=projects.value.find(task=>task.id===record.project);
    if(parent) {
      const known=new Set(parent.history?.map(event=>event.id));
      parent.history=[...(parent.history || []),...(record.sourceProject.history || []).filter((event:TaskHistoryEvent)=>!known.has(event.id))].sort((a,b)=>a.time.localeCompare(b.time));
    }
  }
} catch { /* Local fixtures remain available when persistence cannot be read. */ }
export function technicalVehicleReady(task: Pick<TechnicalTask, 'project' | 'ready'> & Partial<TechnicalTask>) {
  if (pendingDependencies(task as TechnicalTask).length) return false;
  if(task.templateSnapshot?.refVehicle) return dependencySources(task as TechnicalTask,'refVehicle').length===1;
  const records=vehicleRecords.value.filter(record=>record.projectId===task.project);
  // Legacy readiness must inspect the actual execution chain, not the first row or a parent summary.
  if(records.length) return records.length===1 && records[0]!.status==='completed' && !pendingDependencies(records[0]!).length;
  const configured=projects.value.find(parent=>parent.id===task.project)?.subTasks.some(child=>child.code==='vehicle');
  return !configured && task.ready;
}

function writeTask(task: TechnicalTask) {
  const next=technicalTasks.some(row=>row.id===task.id)?technicalTasks.map(row=>row.id===task.id?task:row):[...technicalTasks,task];
  localStorage.setItem(storageKey,JSON.stringify(next));
  const index=technicalTasks.findIndex(row=>row.id===task.id);
  if(index<0)technicalTasks.push(task);else technicalTasks[index]=task;
}
export function syncTechnicalSections() {
  const issued = new Set(technicalTasks.map(task => task.sectionItemId + ':' + task.sectionEntryId));
  for(const section of items.filter(section=>section.type==='technical' && (section.executionSubmitted || section.demoTaskStatus))) for(const entry of section.entries || []) {
    if(issued.has(section.id + ':' + entry.id))continue;
    const template=templateRecords.value.find(template=>template.id===entry.template && template.type==='technical' && template.status==='completed');
    const parent=projects.value.find(parent=>parent.id===section.project);
    if(!template?.entries.length || !parent)continue;
    const child=parent.subTasks.find(child=>child.code==='technical');
    const task=buildTask(`${section.id}-${entry.id}-technical`,parent,template,entry.approval==='completed'?'completed':entry.approval==='rejected'?'rejected':'pending',entry.law,child?.executor || MOCK_CURRENT_USER.name,child?.reviewer || '李四');
    task.sectionItemId=section.id;task.sectionEntryId=entry.id;
    for (const group of task.assignments || []) group.owner = section.tagOwners?.[group.tag] || group.owner;task.end=section.end;
    task.createdAt=section.executedAt || parent.updatedAt;task.start=task.createdAt.slice(0,10);
    task.sourceProject!.history=[...(task.sourceProject!.history || []),{id:crypto.randomUUID(),action:'create',actor:parent.updater,time:task.createdAt,taskCodes:['technical'],sourceId:task.id,taskName:task.name}];
    // 分项已驳回（2026-12-17 收尾修复）：分项层的驳回结论同步到技术资料执行记录——
    // 不得再以条目默认完成的种子生成「已完成」行；统一落已驳回并重开协作分工，供编辑返工。
    const sectionRejected = section.status === 'rejected';
    if(entry.approval==='completed' || entry.approval==='rejected' || sectionRejected) {
      const result = sectionRejected || entry.approval==='rejected' ? 'rejected' : 'completed';
      task.status=result;
      // These authored section fixtures already contain a recorded entry decision.
      task.executedAt=task.createdAt; task.reviewedAt=section.reviewedAt || '2026-11-10 09:00:00';
      task.actual=result==='completed'?task.reviewedAt.slice(0,10):'';
      task.opinion=result==='completed'?'技术资料核对通过':'请补充技术参数依据';
      for(const field of task.entries) field.values=[field.format==='number'?'1800':field.format==='table'?(field.columns || []).map(()=> '已核对').join('\t'):parent.model || '已核对'];
      task.value=task.entries.find(field=>field.id===task.referenceEntryId)?.values[0] || '';
      for(const group of task.assignments || []) group.status='submitted';
      appendReview(task,{actor:task.reviewer,opinion:task.opinion,result,time:task.reviewedAt});
      if(result==='rejected')reopenCollaboration(task,task.opinion,true);
      task.sourceProject!.history!.push({id:crypto.randomUUID(),action:result==='completed'?'approve':'reject',actor:task.reviewer,time:task.reviewedAt,taskCodes:['technical'],sourceId:task.id,taskName:task.name,comment:task.opinion});
    }
    // 子项在审演示（2026-12-17 用户二次裁决·三级状态机）：childReviewPending 种子生成审批中
    // 技术资料记录——分项状态保持进行中，审批通过后 syncSection 聚合推进分项。
    if((section as { childReviewPending?: boolean }).childReviewPending && task.status!=='rejected') {
      task.status='reviewing';task.executedAt=section.executedAt || task.createdAt;task.reviewedAt='';
      task.actual='';
      for(const field of task.entries){if(!field.values[0])field.values=[field.format==='number'?'1800':field.format==='table'?(field.columns || []).map(()=> '已核对').join('\t'):parent.model || '已核对'];}
      task.value=task.entries.find(field=>field.id===task.referenceEntryId)?.values[0] || '';
      for(const group of task.assignments || [])group.status='submitted';
      const entrySlot = Number(entry.id.split('-').pop()) - 1 || 0;
      applyReviewIdentity(task, (section as { reviewIdentity?: 'submitter'|'reviewer'|'both'|'rotate' }).reviewIdentity, entrySlot);
      task.sourceProject!.history!.push({
        id: `${task.id}-review`, action: 'review', actor: task.owner,
        time: task.executedAt, taskCodes: ['technical'], sourceId: task.id,
        taskName: task.name, nextActor: task.reviewer,
      });
    }
    // 状态种子覆盖待处理、待提交草稿、进行中填写及已撤回。
    // 草稿态仅预填一个标量字段体现「填写中」，其余留空；均无执行与审批时间。
    const demoStatus = section.demoTaskStatus;
    if(demoStatus) {
      task.status=demoStatus;task.executedAt='';task.reviewedAt='';task.actual='';task.opinion='';
      if(demoStatus==='submitting' || demoStatus==='active') {
        const draft=task.entries.find(field=>!['table','rich','ordered'].includes(field.format));
        if(draft)draft.values=[draft.format==='number'?'1620':(task.model || '草稿')];
        task.value=task.entries.find(field=>field.id===task.referenceEntryId)?.values[0] || '';
      }
    }
    if (demoStatus === 'active') {
      for (const group of task.assignments || []) group.status = 'filling';
      task.sourceProject!.history!.push({
        id: `${task.id}-filling`, action: 'draft', actor: task.owner,
        time: section.executedAt || task.createdAt, taskCodes: ['technical'],
        sourceId: task.id, taskName: task.name,
      });
    }
    if (section.status === 'voided') {
      task.status = 'voided';
      task.actual = '';
      task.reviewedAt = '';
      const field = task.entries.find(entry => entry.format === 'number' || entry.format === 'text');
      if (field && !field.values.some(Boolean)) field.values = [field.format === 'number' ? '1800' : '已填写的配置参数'];
      task.sourceProject!.history!.push({
        id: `${task.id}-void`, action: 'void', actor: '李四',
        time: '2026-11-30 10:00:00', taskCodes: ['technical'],
        sourceId: task.id, taskName: task.name, comment: '认证计划调整，终止本子任务。',
      });
    }
    try{writeTask(task);}catch{technicalTasks.push(task);}
    syncTechnicalApproval(task);
  }
}
export function saveTechnicalTask(next: TechnicalTask, action: TaskHistoryEvent['action'], comment='') {
  // 2026-12-17 裁决：来源驳回 / 撤回进入返工时，同事务级联重开下游已通过记录（测试记录 / 报告 / 证书），
  // 避免下游停留在 completed 而无法按新轮次复核重提。事务保证写入与级联同时成功或整体回滚。
  if (action !== 'reject' && action !== 'withdraw') return saveTechnicalTaskInternal(next, action, comment);
  return executionTransaction(() => {
    const result = saveTechnicalTaskInternal(next, action, comment);
    invalidateDependents(next);
    return result;
  });
}
function saveTechnicalTaskInternal(next: TechnicalTask, action: TaskHistoryEvent['action'], comment='') {
  requireWritablePrevious(technicalTasks.find(row => row.id === next.id), next);
  requireDependencies(next);
  if(action==='reject' || action==='withdraw')reopenCollaboration(next,action==='reject'?comment:'',action==='reject');
  requireTaskAvailable(next.project, next.status);
  const parent=projects.value.find(parent=>parent.id===next.project);
  const updated=parent?clone(parent):undefined;
  if(updated) {
    const previous=[...(updated.history || [])].reverse().find(event=>event.sourceId===next.id && event.action!=='draft');
    const event:TaskHistoryEvent={id:crypto.randomUUID(),round:next.approvalRound || 1,action:action==='review' && previous?.action==='reject'?'resubmit':action,actor:MOCK_CURRENT_USER.name,time:clock(),taskCodes:['technical'],sourceId:next.id,taskName:next.name,comment:comment.trim() || undefined};
    const existing=new Set(updated.history?.map(event=>event.id));
    updated.history=[...(updated.history || []),...(next.sourceProject?.history || []).filter(event=>event.sourceId===next.id && !existing.has(event.id)),event];
    updated.updater=MOCK_CURRENT_USER.name;updated.updatedAt=event.time;next.sourceProject=updated;
  }
  next.executor=next.owner;
  next.value=next.entries.find(entry=>entry.id===next.referenceEntryId)?.values[0] || '';
  writeTask(next); // Persist first; storage errors preserve the draft and all upstream records.
  if(parent && updated)Object.assign(parent,updated);
  syncTechnicalApproval(next);
}
function syncTechnicalApproval(task: TechnicalTask) {
  const section=items.find(section=>section.id===task.sectionItemId);
  const entry=section?.entries?.find(entry=>entry.id===task.sectionEntryId);
  if(!section || !entry || !section.executionSubmitted)return;
  entry.approval=task.status==='completed'?'completed':task.status==='rejected'?'rejected':'pending';
  // 草稿保护（2026-12-17 收尾裁决）：待处理 / 待提交（草稿）/ 已撤回尚未进入执行或审批环节，不回写分项状态，
  // 避免待处理分项因存在未提交草稿被改写为进行中。
  if(['pending','submitting','withdrawn'].includes(task.status))return;
  // 分项自身已有明确业务结果时保留，避免审批通过的子项回写覆盖分项层结论。
  if(['completed','rejected','voided','withdrawn'].includes(section.status))return;
  // 2026-12-17 用户裁决（三级状态机）：子项未全部通过 → 分项进行中；全部通过 → 分项审批中。
  const all=section.entries!.every(entry=>entry.approval==='completed');
  section.status=all?'reviewing':'active';
  section.returnedFromReview=!all && task.status==='active' && task.returnedFromReview === true;
  const parent=projects.value.find(parent=>parent.id===task.project);
  const child=parent?.subTasks.find(child=>child.code==='technical');
  if(child){child.status=section.status;child.returnedFromReview=section.returnedFromReview;}
  if(parent)syncProjectApproval(parent);
}
for(const task of technicalTasks)syncTechnicalApproval(task);
/** 分项返工重新提交（2026-12-17 三轮裁决·全部子项重新审批）：该分项下技术资料子项回到「进行中·返工」，
 *  保留已填字段与协作分工归属，清空本轮审批意见 / 审批时间 / 实际结束，保留历史审批记录与时间线，分工重新打回待提交。 */
function resetSectionTechnicalTasksInternal(sectionItemId: string): number {
  let changed = 0;
  for (const task of technicalTasks) {
    if (task.sectionItemId !== sectionItemId) continue;
    startExecutionRound(task); task.opinion = '';
    reopenCollaboration(task, '', false);
    writeTask(task);
    invalidateDependents(task);
    changed++;
  }
  return changed;
}

export function withdrawTechnicalTask(id:string, perspective:'submitter'|'approver'='submitter') {
  const task=technicalTasks.find(task=>task.id===id);
  if(!task || task.status!=='reviewing' || perspective!=='submitter')return false;
  if (!task || !(task.owner === MOCK_CURRENT_USER.name || task.owner === MOCK_CURRENT_USER.accountId || task.assignments?.some(group => group.owner === MOCK_CURRENT_USER.name || group.owner === MOCK_CURRENT_USER.accountId))) return false;
  saveTechnicalTask({...clone(task),status:'active',returnedFromReview:true},'withdraw');return true;
}

registerDependencyProvider('technical', {
  rows: () => technicalTasks,
  reset: record => {
    const next = record as TechnicalTask;
    next.opinion = ''; reopenCollaboration(next, '', false); writeTask(next);
    const section = items.find(item => item.id === next.sectionItemId);
    const entry = section?.entries?.find(entry => entry.id === next.sectionEntryId);
    if (entry) entry.approval = 'pending';
    if (section && !['voided', 'rejected', 'withdrawn'].includes(section.status)) section.status = 'active';
    syncTechnicalApproval(next);
  },
});

export function resetSectionTechnicalTasks(sectionItemId: string) { return executionTransaction(() => resetSectionTechnicalTasksInternal(sectionItemId)); }
