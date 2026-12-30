import { applyCertificateReferences, certificateReferenceValues } from './certificateReferences';
import { appendReview, hasApprovedReview, executionTransaction, snapshotReferences, pendingDependencies, requireDependencies, requireWritablePrevious, startExecutionRound, invalidateDependents, registerDependencyProvider, type DependencyRecord } from '../../../shared/executionDependencies';
import { childLocked, requireTaskAvailable } from '../../projects/data/suspension';
import { reactive } from 'vue';
import { projects, MOCK_CURRENT_USER, people, syncProjectApproval, type Project, type TaskHistoryEvent } from '../../projects/data/projects';
import { templateRecords, type TemplateRecord } from '../../templates/data/templates';
import { items } from '../../sections/data/items';
import { ensureCollaboration, reopenCollaboration } from '../../vehicle/data/collaboration';
import type { Vehicle } from '../../vehicle/data/vehicle';
import { technicalVehicleReady, technicalTasks, applyReviewIdentity } from '../../technical/data/technical';
import { certificates } from '../../certificates/data/certificates';
export type ExecutionModule = 'testing' | 'reports' | 'certificates';
/** 分项种子的演示标记（fixtures.ts SectionSeed 交叉类型），同步时判断子项在审或指定演示状态。 */
type SectionSeedLike = { childReviewPending?: boolean; demoTaskStatus?: 'pending' | 'submitting' | 'active' | 'rejected' | 'withdrawn' };
export interface ExecutionRecord extends Vehicle {
  project: string; regulation: string; owner: string; ready: boolean;
  sectionItemId?: string; sectionEntryId?: string; legacyId?: string;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export const moduleCode = (module: ExecutionModule) => module === 'reports' ? 'report' : module === 'certificates' ? 'certificate' : 'testing';
const storageKey = 'hmg-execution-workspaces-v3';
const clock = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date());
/** 分项种子里的账号标识转展示人名：时间线历史事件与审批人比对统一使用人名体系。 */
function actorName(id: string) { return id === MOCK_CURRENT_USER.accountId ? MOCK_CURRENT_USER.name : id === 'section-executor' ? people[0]! : id === 'section-reviewer' ? people[1]! : id; }
const moduleNames: Record<ExecutionModule,string> = { testing: '测试记录', reports: '报告', certificates: '证书' };
const fixtureOpinion = (module: ExecutionModule, approved: boolean) => `${moduleNames[module]}${approved ? '内容核对通过' : '内容需补充，请修改后重新提交'}`;
/** 分项条目已带分项编号前缀时不再重复拼接，避免生成 ITEM-04-ITEM-04-entry-1-report 这类重复编号。 */
const recordIdOf = (sectionId: string, entryId: string, module: ExecutionModule) =>
  `${entryId.startsWith(`${sectionId}-`) ? entryId : `${sectionId}-${entryId}`}-${moduleCode(module)}`;
/** 分项（子项）执行记录的演示审批时间：分项级审批前按既有夹具统一口径写入。 */
const FIXTURE_REVIEWED_AT = '2026-11-10 09:00:00';
function build(module: ExecutionModule, parent: Project, id: string, regulation: string, template: TemplateRecord): ExecutionRecord {
  const child = parent.subTasks.find(child => child.code === moduleCode(module));
  const snapshot = snapshotReferences(template, templateRecords.value);
  const record: ExecutionRecord = {
    id,project:parent.id,projectId:parent.id,name:parent.name,regulation,priority:parent.priority,status:'pending',
    owner:child?.executor || MOCK_CURRENT_USER.name,executor:child?.executor || MOCK_CURRENT_USER.name,reviewer:child?.reviewer || '李四',
    ready:true,start:'2026-11-01',end:parent.deadline,actual:'',createdAt:'2026-11-01 09:00:00',executedAt:'',reviewedAt:'',
    brand:parent.brand,series:parent.series,model:parent.model,template:template.id,version:template.version,templateSnapshot:snapshot,sourceProject:clone(parent),
    region:template.region,country:template.country,type:template.vehicleType,note:'',attachment:'',
    entries:snapshot.entries.map(entry => ({...clone(entry),tag:entry.tag || '__unclassified',values:['']})),
  };
  ensureCollaboration(record); return record;
}
export const executionRecords = reactive<Record<ExecutionModule,ExecutionRecord[]>>({testing:[],reports:[],certificates:[]});
export function findExecutionRecord(module: ExecutionModule, id: unknown) {
  return executionRecords[module].find(row => row.id === id || (typeof id === 'string' && row.legacyId === id));
}
// Only regulation/template pairs actually configured in an inherited section create execution records.
try {
  const stored=JSON.parse(localStorage.getItem(storageKey) || 'null');
  let migrated=false;
  const reportIds = new Map<string, string>();
  const storedReports: ExecutionRecord[] = Array.isArray(stored?.reports) ? stored.reports : [];
  for (const record of storedReports) {
    if (!record?.id || /^RPT-\d{4,}$/.test(record.id) || reportIds.has(record.id)) continue;
    const id = nextNumberedId('RPT', [...storedReports.filter(row => row?.id), ...Array.from(reportIds.values(), id => ({ id }))]);
    reportIds.set(record.id, id);
  }
  for (const module of ['testing', 'reports', 'certificates'] as const) {
    if (!Array.isArray(stored?.[module])) continue;
    for (const record of stored[module] as ExecutionRecord[]) {
      if (!record) continue;
      const id = module === 'reports' ? reportIds.get(record.id) : undefined;
      if (id) {
        record.legacyId = record.id;
        record.id = id;
        migrated = true;
      }
      for (const event of record.sourceProject?.history || []) {
        const sourceId = event.sourceId && reportIds.get(event.sourceId);
        if (sourceId) event.sourceId = sourceId;
      }
      if (record.dependencyResets) record.dependencyResets = record.dependencyResets.map(token => {
        const [sourceId, round] = token.split('@');
        const source = sourceId && reportIds.get(sourceId);
        return source ? `${source}@${round}` : token;
      });
    }
  }
  for (const project of projects.value) for (const event of project.history || []) {
    const sourceId = event.sourceId && reportIds.get(event.sourceId);
    if (sourceId) event.sourceId = sourceId;
  }
  for(const module of ['testing','reports','certificates'] as const) if(Array.isArray(stored?.[module])) for(const record of stored[module]) {
    if(!record || record.templateSnapshot?.type!==moduleCode(module) || !record.sourceProject || !Array.isArray(record.entries))continue;
    // 证书与测试记录统一使用 CERT-#### / TEST-#### 可读编号；旧版拼接编号记录丢弃后由分项种子重新生成。
    if(module==='certificates' && !/^CERT-\d+$/.test(String(record.id || '')))continue;
    if(module==='testing' && !/^TEST-\d+$/.test(String(record.id || '')))continue;
    const linkedSection = items.find(section => section.id === record.sectionItemId);
    const linkedEntry = linkedSection?.entries?.find(entry => entry.id === record.sectionEntryId && entry.law === record.regulation && entry.template === record.template);
    // 证书 / 测试记录均为分项下发子任务，只恢复与分项条目绑定的执行记录。
    if(!linkedEntry)continue;
    // Rebuild an authored example if its section was reassigned to a coherent main-task chain.
    if (linkedSection && record.project !== linkedSection.project) continue;
    if (Object.hasOwn(record,'business')) { delete record.business; migrated=true; }
    ensureCollaboration(record);const index=executionRecords[module].findIndex(row=>row.id===record.id);
    if(index<0)executionRecords[module].push(record);else executionRecords[module][index]=record;
    const parent=projects.value.find(parent=>parent.id===record.project);
    if(parent){const known=new Set(parent.history?.map(event=>event.id));parent.history=[...(parent.history || []),...(record.sourceProject.history || []).filter((event:TaskHistoryEvent)=>event.sourceId===record.id && !known.has(event.id))];}
    syncDomain(module,record);
  }
  if(migrated)localStorage.setItem(storageKey,JSON.stringify(stored));
} catch { /* Authored fixtures remain usable if local persistence is unavailable. */ }
export function executionReady(record: ExecutionRecord) { return technicalVehicleReady({...record,ready:record.ready}) && pendingDependencies(record).length === 0; }
function syncDomain(module: ExecutionModule,record: ExecutionRecord) {
  // 报告与测试记录直接由 executionRecords 对外提供，不再维护历史镜像数据源；仅证书需要回写证书执行台账。
  if(module!=='certificates')return;
  const row=certificates.value.find(row=>row.id===record.id);
  if(row) Object.assign(row,{status:record.status,executedAt:record.executedAt,reviewedAt:record.reviewedAt,actual:record.actual,owner:record.owner,reviewer:record.reviewer,priority:record.priority});
}
/** 证书执行记录可读编号：按现有 CERT-#### 记录递增，保证种子生成顺序稳定。 */
function nextCertificateId() { return nextNumberedId('CERT', executionRecords.certificates); }
/** 测试记录执行记录可读编号：按现有 TEST-#### 记录递增（2026-12-17 裁决统一为 TEST-0001 风格）。 */
function nextTestingId() { return nextNumberedId('TEST', executionRecords.testing); }
function nextNumberedId(prefix: string, rows: { id: string }[]) {
  let max = 0;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  for (const row of rows) { const match = pattern.exec(row.id); if (match) max = Math.max(max, Number(match[1])); }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}
export function syncExecutionSections(module: ExecutionModule) {
  const issued = new Set(executionRecords[module].map(task => task.sectionItemId + ':' + task.sectionEntryId));
  const sectionType=module==='testing'?'test':moduleCode(module);
  for(const section of items.filter(section=>section.type===sectionType && section.executionSubmitted))for(const entry of section.entries || []) {
    if(issued.has(section.id + ':' + entry.id))continue;
    const parent=projects.value.find(parent=>parent.id===section.project);
    const template=templateRecords.value.find(template=>template.id===entry.template && template.type===moduleCode(module) && template.status==='completed');
    if(!parent || !template)continue;
    const record=build(module,parent,module==='certificates'?nextCertificateId():module==='testing'?nextTestingId():nextNumberedId('RPT',executionRecords.reports),entry.law,template);
    record.sectionItemId=section.id;record.sectionEntryId=entry.id;
    if (module === 'reports') record.legacyId = recordIdOf(section.id, entry.id, module);
    for (const group of record.assignments || []) group.owner = section.tagOwners?.[group.tag] || group.owner;record.end=section.end;record.createdAt=section.executedAt || section.createdAt;
    const executedAt=section.executedAt || record.createdAt || '';const reviewedAt=section.reviewedAt || FIXTURE_REVIEWED_AT;
    const reviewer=actorName(section.reviewer);const executor=actorName(section.executor) || record.executor;
    record.sourceProject!.history=[...(record.sourceProject!.history || []),{id:`${record.id}-create`,action:'create',actor:actorName(section.creator),time:record.createdAt!,taskCodes:[moduleCode(module)],sourceId:record.id,taskName:record.name}];
    // 子项在审演示（2026-12-17 用户二次裁决·三级状态机）：childReviewPending 标记的种子生成
    // 「审批中」执行记录（字段已填、分组已提交、等审批人裁决）——分项状态保持进行中，
    // 审批通过后由 syncSection 聚合推进（全子项通过 → 分项审批中）。
    // 与「条目已通过/已驳回」互斥：在审记录不得带入审批时间、实际结束日期或审批历史。
    if((section as SectionSeedLike).childReviewPending) {
      record.status='reviewing';record.executedAt=executedAt;record.reviewedAt='';record.actual='';
      // 在审记录的证书零部件字段同样预置有效件号，否则驳回返工时会因缺少件号无法通过保存/提交校验。
      for(const field of record.entries){if(!field.values[0])field.values=[field.format==='number'?'1800':field.format==='table'?(field.name==='外廓尺寸'?'长\t4850\n宽\t1900\n高\t1680':(field.columns || []).map(()=> '已核对').join('\t')):'已按法规要求核对'];if(field.partsCertificate==='yes')field.partId='PN-DCU-A01';}
      for(const group of record.assignments || [])group.status='submitted';
      const entrySlot = Number(entry.id.split('-').pop()) - 1 || 0;
      applyReviewIdentity(record, (section as SectionSeedLike & { reviewIdentity?: 'submitter'|'reviewer'|'both'|'rotate' }).reviewIdentity, entrySlot);
      record.sourceProject!.history=[...(record.sourceProject!.history || []),{id:`${record.id}-submit`,action:'review',actor:record.owner,time:executedAt,taskCodes:[moduleCode(module)],sourceId:record.id,taskName:record.name,nextActor:record.reviewer}];
    } else if(entry.approval==='completed' || entry.approval==='rejected') {
      // These section fixtures already declare a template-level decision; the review time/opinion follow the
      // same authored demo clock as the section fixtures, and stay traceable in the record timeline.
      const approved=entry.approval==='completed';const opinion=fixtureOpinion(module,approved);
      record.status=entry.approval;record.executedAt=section.executedAt;record.reviewedAt=reviewedAt;record.actual=approved?reviewedAt.slice(0,10):'';
      for(const field of record.entries){field.values=[field.format==='number'?'1800':field.format==='table'?(field.name==='外廓尺寸'?'长\t4850\n宽\t1900\n高\t1680':(field.columns || []).map(()=> '已核对').join('\t')):'已按法规要求核对'];if(field.partsCertificate==='yes')field.partId='PN-DCU-A01';}
      for(const group of record.assignments || [])group.status='submitted';
      appendReview(record,{actor:reviewer,opinion,result:entry.approval,time:reviewedAt});
      record.sourceProject!.history=[...(record.sourceProject!.history || []),
        {id:`${record.id}-submit`,action:'review',actor:record.owner,time:executedAt,taskCodes:[moduleCode(module)],sourceId:record.id,taskName:record.name,nextActor:record.reviewer},
        {id:`${record.id}-${approved?'approve':'reject'}`,action:approved?'approve':'reject',actor:reviewer,time:reviewedAt,taskCodes:[moduleCode(module)],sourceId:record.id,taskName:record.name,comment:opinion}];
    }
    // 状态演示种子（2026-12-17 裁决·补全测试记录各状态示例）：待处理 / 待提交草稿 / 进行中 /
    // 已驳回 / 已撤回，覆盖列表状态标签与【执行】【编辑】入口；不改变分项既有数据语义。
    const demoStatus = (section as SectionSeedLike).demoTaskStatus;
    if(demoStatus) {
      record.status=demoStatus;record.reviewedAt='';record.actual='';
      if(demoStatus==='pending' || demoStatus==='submitting')record.executedAt='';
      else record.executedAt=record.executedAt || executedAt;
      if(demoStatus==='submitting' || demoStatus==='active') {
        const draft=record.entries.find(field=>!['table','rich','ordered'].includes(field.format));
        if(draft)draft.values=[draft.format==='number'?'1800':(record.model || '草稿')];
      } else if(demoStatus!=='pending') {
        for(const field of record.entries)field.values=[field.format==='number'?'1800':field.format==='table'?(field.name==='外廓尺寸'?'长\t4850\n宽\t1900\n高\t1680':(field.columns || []).map(()=> '已核对').join('\t')):'已按法规要求核对'];
      }
      if (demoStatus === 'active') {
        for (const group of record.assignments || []) group.status = 'filling';
      }
      if (module === 'certificates' && (demoStatus === 'submitting' || demoStatus === 'active')) {
        applyCertificateReferences(record);
      }
      if (demoStatus === 'submitting' || demoStatus === 'active') {
        record.sourceProject!.history!.push({
          id: `${record.id}-filling`, action: 'draft', actor: record.owner,
          time: executedAt, taskCodes: [moduleCode(module)],
          sourceId: record.id, taskName: record.name,
        });
      }
      if(demoStatus==='withdrawn' || demoStatus==='rejected')for(const group of record.assignments || [])group.status='returned';
      if(demoStatus==='rejected') {
        const opinion=fixtureOpinion(module,false);
        record.reviewedAt=reviewedAt;
        appendReview(record,{actor:reviewer,opinion,result:'rejected',time:reviewedAt});
        record.sourceProject!.history=[...(record.sourceProject!.history || []),
          {id:`${record.id}-submit`,action:'review',actor:executor,time:record.executedAt || executedAt,taskCodes:[moduleCode(module)],sourceId:record.id,taskName:record.name,nextActor:reviewer},
          {id:`${record.id}-reject`,action:'reject',actor:reviewer,time:reviewedAt,taskCodes:[moduleCode(module)],sourceId:record.id,taskName:record.name,comment:opinion}];
      }
    }
    // 三级同步作废（PRD 3.5.4 / 3.5.6）：已作废分项下的执行记录同步置为已作废，保留作废前数据与历史，仅开放只读详情、不提供导出。
    if (section.status === 'voided') {
      record.status = 'voided';
      record.actual = '';
      record.reviewedAt = '';
      const field = record.entries.find(entry => entry.format === 'number' || entry.format === 'text');
      if (field && !field.values.some(Boolean)) field.values = [field.format === 'number' ? '1800' : '已填写的配置参数'];
      record.sourceProject!.history!.push({
        id: `${record.id}-void`, action: 'void', actor: '李四',
        time: '2026-11-30 10:00:00', taskCodes: [moduleCode(module)],
        sourceId: record.id, taskName: record.name, comment: '认证计划调整，终止本子任务。',
      });
    }
    if(section.status==='voided')record.status='voided';
    if (module === 'certificates' && record.status === 'reviewing') applyCertificateReferences(record);
    // 2026-12-22 用户裁决：进行中 / 审批中的报告不可能出现未审批通过的上游引用数据；
    // 演示种子若同项目同法规的技术资料或测试记录尚未审批通过，报告停留在「待提交」草稿，
    // 待上游审批通过后方可进入执行与审批。
    if (module === 'reports' && (record.status === 'active' || record.status === 'reviewing') && pendingDependencies(record).length) {
      record.status = 'submitting'; record.executedAt = ''; record.reviewedAt = ''; record.actual = '';
    }
    executionRecords[module].push(record);
    syncSection(module, record);
  }
}
function syncSection(module: ExecutionModule,record: ExecutionRecord) {
  const section=items.find(section=>section.id===record.sectionItemId);const entry=section?.entries?.find(entry=>entry.id===record.sectionEntryId);
  if(section && entry) {
    // 已作废分项保留作废前的条目审批结论，不接受子项回写，避免状态与历史被改写。
    if(section.status==='voided')return;
    // 草稿保护（与 technical 同口径）：待处理 / 待提交（草稿）/ 已撤回尚未进入执行或审批环节，不回写分项状态。
    if(['pending','submitting','withdrawn'].includes(record.status))return;
    entry.approval=record.status==='completed'?'completed':record.status==='rejected'?'rejected':'pending';
    // 分项自身已有明确业务结果（已完成 / 已驳回 / 已作废 / 已撤回）时不再被单条子项回写覆盖。
    if(['completed','rejected','voided','withdrawn'].includes(section.status))return;
    // 2026-12-17 用户裁决（三级状态机）：子项未全部审批通过 → 分项保持进行中；全部通过 → 分项才进入审批中。
    // 分项只依据当前轮次聚合：旧轮次的「已通过」不能再次触发分项进入审批中。
    const allCompleted=section.entries!.every(currentEntry=>{
      const child=executionRecords[module].find(row=>row.sectionItemId===section.id && row.sectionEntryId===currentEntry.id);
      return currentEntry.approval==='completed' && (!child || hasApprovedReview(child));
    });
    section.status=allCompleted?'reviewing':'active';
    section.returnedFromReview=!allCompleted && record.status==='active' && record.returnedFromReview===true;
    const parent=projects.value.find(parent=>parent.id===record.project);
    const child=parent?.subTasks.find(child=>child.code===moduleCode(module));
    if(child){child.status=section.status;child.returnedFromReview=section.returnedFromReview;}
    if(parent)syncProjectApproval(parent);
  }
}
export function saveExecution(module: ExecutionModule,record: ExecutionRecord,action: TaskHistoryEvent['action'],comment='') {
  // 2026-12-17 裁决：子项驳回 / 撤回进入返工时，同事务级联重开下游已通过记录（报告 / 证书等），
  // 来源本轮重新通过前，下游保持只读并等待执行人复核，不自动恢复旧通过结论。
  if (action !== 'reject' && action !== 'withdraw') return saveExecutionInternal(module, record, action, comment);
  return executionTransaction(() => {
    const result = saveExecutionInternal(module, record, action, comment);
    invalidateDependents(record);
    return result;
  });
}
function saveExecutionInternal(module: ExecutionModule,record: ExecutionRecord,action: TaskHistoryEvent['action'],comment='') {
  requireWritablePrevious(executionRecords[module].find(row => row.id === record.id), record);
  requireDependencies(record);
  if (module === 'certificates' && ['draft', 'execute', 'review'].includes(action)) {
    const references = certificateReferenceValues(record);
    if (action !== 'draft' && references.some(reference => !reference.complete)) {
      throw new Error('A mapped certificate field has no valid source value');
    }
    applyCertificateReferences(record, references);
  }
  if(action==='reject' || action==='withdraw')reopenCollaboration(record,action==='reject'?comment:'',action==='reject');
  requireTaskAvailable(record.project, record.status);
  const parent=projects.value.find(parent=>parent.id===record.project);const source=clone(parent || record.sourceProject!);
  const previous=[...(record.sourceProject?.history || [])].reverse().find(event=>event.sourceId===record.id && event.action!=='draft');
  const event: TaskHistoryEvent={id:crypto.randomUUID(),round:record.approvalRound || 1,action:action==='review' && (previous?.action==='reject' || previous?.action==='withdraw')?'resubmit':action,actor:MOCK_CURRENT_USER.name,time:clock(),taskCodes:[moduleCode(module)],sourceId:record.id,taskName:record.name,comment:comment.trim() || undefined};
  const known=new Set(source.history?.map(event=>event.id));source.history=[...(source.history || []),...(record.sourceProject?.history || []).filter(event=>event.sourceId===record.id && !known.has(event.id)),event];
  source.updater=MOCK_CURRENT_USER.name;source.updatedAt=event.time;
  record.sourceProject=source;
  const rows = executionRecords[module];
  const index = rows.findIndex(row => row.id === record.id);
  const savedRows = [...rows];
  savedRows.splice(index < 0 ? savedRows.length : index, index < 0 ? 0 : 1, record);
  const next = { ...executionRecords, [module]: savedRows };
  localStorage.setItem(storageKey,JSON.stringify(next)); // Storage succeeds before any upstream status mutation.
  // Retain the reactive collection shared with report selectors and other consumers.
  if (index < 0) rows.push(record);
  else rows[index] = record;
  if(parent)Object.assign(parent,source);syncDomain(module,record);syncSection(module,record);
}
export function withdrawExecution(module: ExecutionModule,id: string,perspective?: 'submitter'|'approver') {
  // 审批中按身份共存（2026-12-17 裁决）：执行人与审批人均可撤回，调用方已校验身份；这里只校验状态与上级只读闩锁。
  void perspective;
  const row=executionRecords[module].find(row=>row.id===id);
  if(!row || row.status!=='reviewing' || childLocked(row.project,row.status))return false;
  if (!row || !(row.owner === MOCK_CURRENT_USER.name || row.owner === MOCK_CURRENT_USER.accountId || row.assignments?.some(group => group.owner === MOCK_CURRENT_USER.name || group.owner === MOCK_CURRENT_USER.accountId))) return false;
  // 审批中撤回返回进行中返工，不再停留在 withdrawn 终态。
  saveExecution(module,{...clone(row),status:'active',returnedFromReview:true},'withdraw');return true;
}
/** 分项返工重新提交（2026-12-17 三轮裁决·全部子项重新审批）：该分项下测试记录 / 报告 / 证书子项回到
 *  「进行中·返工」——保留已填字段，清空审批意见 / 审批时间 / 实际结束，分工重新打回待提交。 */
function resetExecutionSectionInternal(sectionItemId: string): number {
  let changed = 0;
  for (const module of ['testing', 'reports', 'certificates'] as const) {
    for (const row of executionRecords[module]) {
      if (row.sectionItemId !== sectionItemId) continue;
      startExecutionRound(row);
      reopenCollaboration(row, '', false);
      syncDomain(module, row);
      invalidateDependents(row);
      changed++;
    }
  }
  if (changed) localStorage.setItem(storageKey, JSON.stringify(executionRecords));
  return changed;
}
for(const module of ['testing','reports','certificates'] as const)for(const record of executionRecords[module])syncSection(module,record);

for (const module of ['testing', 'reports', 'certificates'] as const) registerDependencyProvider(moduleCode(module), {
  rows: () => executionRecords[module],
  reset: record => {
    const next = record as ExecutionRecord;
    reopenCollaboration(next, '', false);
    const index = executionRecords[module].findIndex(row => row.id === next.id);
    const rows = [...executionRecords[module]]; rows[index] = next;
    localStorage.setItem(storageKey, JSON.stringify({ ...executionRecords, [module]: rows }));
    executionRecords[module][index] = next;
    const section = items.find(item => item.id === next.sectionItemId);
    const entry = section?.entries?.find(entry => entry.id === next.sectionEntryId);
    if (entry) entry.approval = 'pending';
    if (section && !['voided', 'rejected', 'withdrawn'].includes(section.status)) section.status = 'active';
    syncDomain(module, next); syncSection(module, next);
  },
});

export function resetExecutionSection(sectionItemId: string) { return executionTransaction(() => resetExecutionSectionInternal(sectionItemId)); }
