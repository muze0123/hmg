import { validExternalReview, type ExternalReviewConfig } from './externalReview';
import { isCurrentSectionPerson } from './actions';
import { sectionChildren, returnLaws } from '../../task-execution/data/sectionExecution';
import { executionTransaction } from '../../../shared/executionDependencies';
import { childLocked, requireTaskAvailable } from '../../projects/data/suspension';
import { validRegulationScope } from '../../projects/data/regulationCatalog';
import { matchingRegulationTemplates } from '../../templates/data/regulationMatching';
import { vehicleRecords, saveVehicle } from '../../vehicle/data/vehicle';
import { TAG_OWNER_OPTIONS } from '../../tags/data/tags';
import { templateRecords } from '../../templates/data/templates';
import { items, type Item, type SectionEntry } from './items';
import { MOCK_CURRENT_USER, people, projects, syncProjectApproval } from '../../projects/data/projects';
import { syncTechnicalSections } from '../../technical/data/technical';
import { resetSectionVehicle, syncConfiguredVehicles } from '../../vehicle/data/execution';

export const taskCode = (type: Item['type']) => type === 'test' ? 'testing' : type;
/** 账号 ID → 展示人名（时间线 nextActor 用人名体系，与 actor 一致）。 */
const sectionAccounts = [MOCK_CURRENT_USER, { accountId: 'section-executor', name: people[0]! }, { accountId: 'section-reviewer', name: people[1]! }];
function nameOf(accountId: string): string {
  return sectionAccounts.find(account => account.accountId === accountId)?.name ?? accountId;
}
export function sectionPeople(item: Item) {
  const task = projects.value.find(task => task.id === item.project)?.subTasks.find(task => task.code === taskCode(item.type));
  const accounts = [MOCK_CURRENT_USER, { accountId: 'section-executor', name: people[0]! }, { accountId: 'section-reviewer', name: people[1]! }];
  const name = (id: string) => accounts.find(account => account.accountId === id)?.name ?? id;
  return { executor: task?.executor || name(item.executor), reviewer: task?.reviewer || name(item.reviewer) };
}
function saveSectionExecutionInternal(item: Item, entries: SectionEntry[], submit = true, tagOwners?: Record<string, string>, externalReview?: ExternalReviewConfig) {
  if (childLocked(item.project, item.status)) return false;
  if (item.type === 'technical' && externalReview && (!validExternalReview(externalReview) || submit && externalReview.externalReview === undefined)) return false;
  // 待处理 / 待提交草稿 / 已驳回 / 进行中（含返工）均可保存与重新提交（2026-12-16 裁决：进行中统一开放
  // 编辑，returnedFromReview 仅数据语义；2026-12-17 二轮修复：原实现仅放行「进行中且返工」，普通进行中
  // 行从【编辑】进入后保存/提交均被拒并误报「分项状态已变化」）。
  // 2026-12-21 口径：已撤回仅由主任务撤回产生，下级只读，禁止保存与提交。
  if (!['pending', 'submitting', 'rejected', 'active'].includes(item.status)) return false;
  if (item.type!=='vehicle' && item.executionSubmitted && (entries.length!==item.entries?.length || entries.some(entry=>!item.entries?.some(existing=>existing.id===entry.id && existing.law===entry.law && existing.template===entry.template)))) return false;
  const source = projects.value.find(project => project.id === item.project);
  if (item.type !== 'vehicle') {
    if (!source || !validRegulationScope(source.regulationRegion ?? '', source.regulationCountry ?? '', source.regulations ?? [])) return false;
    if (entries.length !== source.regulations!.length || entries.some((entry, index) => entry.law !== source.regulations![index])) return false;
    if (submit && entries.some(entry => item.entries?.find(existing => existing.law === entry.law)?.template !== entry.template && !matchingRegulationTemplates(templateRecords.value, taskCode(item.type), entry.law).some(template => template.id === entry.template))) return false;
  }
  // Vehicle template selection belongs to main execution; section execution only assigns tag owners.
  const vehicle = item.type === 'vehicle' ? vehicleRecords.value.find(record => record.projectId === item.project) : undefined;
  if (item.type === 'vehicle' && (!vehicle || !vehicle.templateSnapshot)) return false;
  if (vehicle && submit && (!vehicle.assignments?.length || vehicle.assignments.some(group => !TAG_OWNER_OPTIONS.some(owner => owner.accountId === tagOwners?.[group.tag] || owner.name === tagOwners?.[group.tag])))) return false;
  const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
  if (item.type === 'technical' && externalReview) { item.externalReviewConfigured = true; item.externalReview = externalReview.externalReview; item.externalReviewEmail = externalReview.externalReview === true ? externalReview.externalReviewEmail?.trim() || '' : ''; }
  if (tagOwners) item.tagOwners = { ...tagOwners };
  // 车型配置保留原有整项返工；其余四类已下发任务保留固定字段与逐法规审批结论。
  // 分项整体驳回的返工范围已由 rejectSection 显式指定，不在配置重新保存时全量重置。
  const rework = submit && (item.status === 'rejected' || (item.status === 'active' && item.returnedFromReview === true));
  if (rework && item.type === 'vehicle') {
    syncConfiguredVehicles(); resetSectionVehicle(item.project);
  }
  item.entries = entries.map(row => ({ ...row, approval: rework && item.type === 'vehicle' ? 'pending' : row.approval }));
  // 已提交标记只增不减：进行中 / 已驳回 / 撤回返工行保存草稿不得回退为未提交，
  // 否则子项进度与子项审批回写（要求 executionSubmitted）会被清零。
  item.executionSubmitted = item.executionSubmitted || submit;
  if (submit) {
    if (rework) {
      item.status = 'active';
    } else {
      // 非返工提交（首次执行 / 普通进行中编辑）：按子项审批结论推导——全部子项已通过回「审批中」，否则「进行中」。
      item.status = vehicle ? vehicle.status === 'completed' ? 'reviewing' : 'active' : item.entries.length > 0 && item.entries.every(row => row.approval === 'completed') ? 'reviewing' : 'active';
    }
    item.returnedFromReview = false;
    item.executedAt = time; item.reviewedAt = '';
  }
  // Only the first configuration draft enters pending submission; existing submitted/rework states remain intact.
  if (!submit && item.status === 'pending') item.status = 'submitting';
  if (submit && !item.handledBy.includes(MOCK_CURRENT_USER.accountId)) item.handledBy.push(MOCK_CURRENT_USER.accountId);
  const parent = projects.value.find(task => task.id === item.project);
  const child = parent?.subTasks.find(task => task.code === taskCode(item.type));
  if (child) { child.status = item.status; child.returnedFromReview = item.returnedFromReview; }
  if (parent) {
    parent.history ??= [];
    parent.history.push({ id: crypto.randomUUID(), action: submit ? 'execute' : 'draft', actor: MOCK_CURRENT_USER.name, time, taskCodes: [taskCode(item.type)], taskName: parent.name });
    parent.updater = MOCK_CURRENT_USER.name;
    parent.updatedAt = time;
    // 提交后分项状态可能由「进行中」回到「审批中」（子项全通过），主任务聚合需同步复核。
    syncProjectApproval(parent);
  }
  if (vehicle) {
    const next = JSON.parse(JSON.stringify(vehicleRecords.value.find(record => record.id === vehicle.id) ?? vehicle)) as typeof vehicle;
    for (const group of next.assignments || []) {
      const owner = tagOwners?.[group.tag] ?? group.owner;
      if (owner !== group.owner) { group.owner = owner; group.status = 'pending'; group.reason = ''; delete group.submittedAt; }
    }
    next.sectionExecutionSubmitted = !!item.executionSubmitted;
    next.sectionExecutedAt = item.executedAt;
    next.sectionDraft = !item.executionSubmitted && item.status === 'submitting';
    // Dispatching assigns owners; filling has not started yet.
    if (submit && vehicle.sectionExecutionSubmitted === false) next.status = 'pending';
    if (parent) next.sourceProject = JSON.parse(JSON.stringify(parent));
    saveVehicle(next);
  }
  return true;
}
// Called by the template-filling approval integration, never by configuration submission.
export function updateSectionEntryApproval(itemId: string, entryId: string, approval: SectionEntry['approval']) {
  const item = items.find(row => row.id === itemId);
  const entry = item?.entries?.find(row => row.id === entryId);
  if (!item || childLocked(item.project, item.status) || !entry || !item.executionSubmitted || item.status !== 'active') return;
  entry.approval = approval;
  if (item.entries?.length && item.entries.every(row => row.approval === 'completed')) {
    item.status = 'reviewing';
    item.returnedFromReview = false;
    const parent = projects.value.find(task => task.id === item.project);
    const child = parent?.subTasks.find(task => task.code === taskCode(item.type));
    if (child) { child.status = 'reviewing'; child.returnedFromReview = false; }
    if (parent) syncProjectApproval(parent);
  }
}
// Section-level approvals are separate from each regulation template's approval.
// 2026-12-17 用户裁决：分项审批闭环——详情页审批模式渲染【取消】【驳回】【通过】，意见必填。
export function approveSection(itemId: string, opinion = '') {
  const item = items.find(row => row.id === itemId);
  if (!item || childLocked(item.project, item.status) || item.status !== 'reviewing' || !isCurrentSectionPerson(item.reviewer)) return false;
  const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
  item.status = 'completed';
  item.reviewedAt = time;
  item.actual = time.slice(0, 10);
  const parent = projects.value.find(task => task.id === item.project);
  if (parent) {
    parent.history ??= [];
    parent.history.push({ id: crypto.randomUUID(), action: 'approve', actor: MOCK_CURRENT_USER.name, time, ...(item.type==='vehicle'?{sourceId:item.id}:{}), taskCodes: [taskCode(item.type)], taskName: parent.name, comment: opinion || undefined });
    parent.updater = MOCK_CURRENT_USER.name;
    parent.updatedAt = time;
  }
  if (!parent) return true;
  const child = parent.subTasks.find(task => task.code === taskCode(item.type));
  if (child) child.status = 'completed';
  // 2026-12-17 用户裁决（三级状态机）：主任务下所有分项任务全部审批通过 → 主任务进入「审批中」。
  syncProjectApproval(parent);
  return true;
}
function rejectSectionInternal(itemId: string, reason = '', childIds: string[] = []) {
  const item = items.find(row => row.id === itemId);
  if (!item || childLocked(item.project, item.status) || item.status !== 'reviewing' || !isCurrentSectionPerson(item.reviewer)) return false;
  if (item.type !== 'vehicle' && (!childIds.length || childIds.some(id=>!sectionChildren(itemId).some(child=>child.id===id)))) return false;
  const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
  item.status = 'rejected';
  item.reviewedAt = time;
  item.actual = '';
  const parent = projects.value.find(task => task.id === item.project);
  const child = parent?.subTasks.find(task => task.code === taskCode(item.type));
  if (child) { child.status = 'rejected'; child.returnedFromReview = false; }
  if (parent) {
    parent.history ??= [];
    parent.history.push({ id: crypto.randomUUID(), action: 'reject', actor: MOCK_CURRENT_USER.name, time, ...(item.type==='vehicle'?{sourceId:item.id}:{}), taskCodes: [taskCode(item.type)], taskName: parent.name, comment: reason || undefined, nextActor: nameOf(item.executor) });
    parent.updater = MOCK_CURRENT_USER.name;
    parent.updatedAt = time;
    // 分项被驳回后主任务退出待审批聚合态（返工中）。
    syncProjectApproval(parent);
  }
  if (item.type !== 'vehicle') returnLaws(itemId,childIds,reason);
  return true;
}

export function withdrawSection(itemId: string) {
  const item = items.find(row => row.id === itemId);
  // 2026-12-17 终版裁决：撤回为执行人专属，审批人不可代撤回（审批人仅可审批）。
  if (!item || childLocked(item.project, item.status) || item.status !== 'reviewing'
    || !isCurrentSectionPerson(item.executor)) return false;
  const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
  // 审批中撤回是返工，不是终态：展示为进行中，并保留返工标记开放配置入口。
  item.status = 'active';
  item.returnedFromReview = true;
  const parent = projects.value.find(task => task.id === item.project);
  const child = parent?.subTasks.find(task => task.code === taskCode(item.type));
  if (child) { child.status = 'active'; child.returnedFromReview = true; }
  if (parent) {
    parent.history ??= [];
    parent.history.push({ id: crypto.randomUUID(), action: 'withdraw', actor: MOCK_CURRENT_USER.name, time, taskCodes: [taskCode(item.type)], taskName: parent.name });
    syncProjectApproval(parent);
  }
  return true;
}

export function saveSectionExecution(item: Item, entries: SectionEntry[], submit = true, tagOwners?: Record<string, string>, externalReview?: ExternalReviewConfig) { return executionTransaction(() => saveSectionExecutionInternal(item, entries, submit, tagOwners, externalReview)); }

export function rejectSection(itemId:string,reason='',childIds:string[]=[]){return executionTransaction(()=>rejectSectionInternal(itemId,reason,childIds));}
