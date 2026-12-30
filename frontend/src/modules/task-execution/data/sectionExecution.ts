import { computed, reactive, watch } from 'vue';
import { vehicleRecords } from '../../vehicle/data/vehicle';
import { items } from '../../sections/data/items';
import { technicalTasks, syncTechnicalSections } from '../../technical/data/technical';
import { executionRecords, syncExecutionSections } from './workspace';
import { MOCK_CURRENT_USER, people, projects, syncProjectApproval } from '../../projects/data/projects';
import { childLocked, mainTaskClosed, requireTaskAvailable } from '../../projects/data/suspension';
import { appendReview, executionTransaction, invalidateDependents, registerExecutionState, registerDependencyProvider, dependencySources, dependencyProblems, type DependencyProblem, pendingDependencies, REFERENCE_FIELDS, type DependencyRecord } from '../../../shared/executionDependencies';
import { richHasContent } from '../utils/richText';
import { partCatalogSeed } from './parts';
import type { Entry, Vehicle } from '../../vehicle/data/vehicle';
export type Module = 'technical' | 'testing' | 'reports' | 'certificates';
type Child = DependencyRecord & { project: string; regulation: string; owner: string; sectionItemId?: string; sectionEntryId?: string; hasSavedParameters?: boolean };
export interface Source { child: string; law: string; template: string; version: string; field: string; }
export interface MergedField { key: string; entry: Entry; sources: Source[]; revision: number; }
interface SectionData { fields: MergedField[]; rowIds?: string[]; savedAt?: string; }
interface Evidence { entries: Entry[]; references: Vehicle['approvedReferenceSources']; }
const storageKey = 'hmg-section-execution-v1';
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const data = reactive<Record<string, SectionData>>({});
const snapshots = reactive<Record<string, Evidence>>({});
const initialized = new Set<string>();
const changedSections = new Set<string>();
const baseline = new Map<string,string>();
const signature=(row:Child)=>JSON.stringify([row.status,row.hasSavedParameters,row.approvalRound,row.reviews,row.executedAt,row.reviewedAt,row.actual,row.returnedFromReview,row.submissionHistory?.length,row.sourceProject?.history?.length]);
const workspaceMarker='hmg-workspace-revision';
let observedWorkspaceRevision=localStorage.getItem(workspaceMarker);
export function noteWorkspaceRevision(revision:number){observedWorkspaceRevision=String(revision);localStorage.setItem(workspaceMarker,observedWorkspaceRevision);}
let persistedRaw = localStorage.getItem(storageKey);
function requireFreshStore() { if (localStorage.getItem(storageKey) !== persistedRaw || localStorage.getItem(workspaceMarker)!==observedWorkspaceRevision) throw new Error('其他页面已更新任务，请刷新后继续办理。'); }
let stored: { data?: Record<string, SectionData>; snapshots?: Record<string, Evidence>; children?: Record<string, Partial<Child>>; sections?: Record<string, object> } = {};
// IndexedDB's shared workspace restores the authoritative state after fixture initialization.
// The localStorage journal is only for synchronous rollback and cross-window conflict detection.

const typeOf = (module: Module) => module === 'testing' ? 'test' : module === 'reports' ? 'report' : module === 'certificates' ? 'certificate' : module;
const now = () => new Date().toLocaleString('sv-SE');
const nameOf = (id: string) => id==='demo-wang'?'王建国':id.startsWith('local-')?id.slice(6):id === MOCK_CURRENT_USER.accountId ? MOCK_CURRENT_USER.name : id === 'section-executor' ? people[0]! : id === 'section-reviewer' ? people[1]! : id;
export const children = (module: Module): Child[] => module === 'technical' ? technicalTasks : executionRecords[module];
const indexes = new Map<Module, ReturnType<typeof makeIndex>>();
function makeIndex(module: Module) {
  return computed(() => {
    const byId = new Map<string,Child>();
    const bySection = new Map<string,Child[]>();
    for (const child of children(module)) {
      byId.set(child.id,child);
      if (!child.sectionItemId) continue;
      const rows = bySection.get(child.sectionItemId) || [];
      rows.push(child);
      bySection.set(child.sectionItemId,rows);
    }
    return { byId, bySection };
  });
}
function indexFor(module: Module) {
  if (!indexes.has(module)) indexes.set(module,makeIndex(module));
  return indexes.get(module)!.value;
}
const sectionIndex = computed(() => new Map(items.map(row=>[row.id,row])));
const projectIndex = computed(() => new Map(projects.value.map(row=>[row.id,row])));
function validSavedFormat(entry: Entry) { return entry.values.every(value=>!value.trim() || (entry.format==='number'?Number.isFinite(Number(value)):entry.format==='table'?value.split('\n').every(row=>row.split('\t').length===entry.columns?.length):true)); }
// Approval evidence contains the source fields and pinned reference chain, never the source's
// own project payload or accumulated submission history (which would grow recursively).
function referenceEvidence(row: DependencyRecord): DependencyRecord {
  const snapshot=row.templateSnapshot;
  const templateSnapshot=snapshot ? {...snapshot,history:[],referenceSnapshots:Object.fromEntries(REFERENCE_FIELDS.filter(ref=>snapshot.referenceSnapshots?.[ref]).map(ref=>{const refTemplate=snapshot.referenceSnapshots![ref]!;return [ref,{...refTemplate,entries:[],history:[],referenceSnapshots:{},refVehicle:'',refTechnical:'',refTesting:'',refReport:''}];}))} : undefined;
  return {id:row.id,name:row.name,status:row.status,project:row.project,projectId:row.projectId,regulation:row.regulation,template:row.template,version:row.version,entries:clone(row.entries),rowIds:clone(row.rowIds || []),templateSnapshot,approvedReferenceSources:compactReferences(row.approvedReferenceSources),priority:row.priority,start:row.start,end:row.end,actual:row.actual,region:row.region,country:row.country,type:row.type,reviewer:row.reviewer,executor:row.executor,note:'',attachment:''};
}
function compactReferences(references: Vehicle['approvedReferenceSources']) { return Object.fromEntries(Object.entries(references || {}).map(([key,rows])=>[key,rows.map(referenceEvidence)])) as Vehicle['approvedReferenceSources']; }
export function fieldComplete(entry: Entry) {
  return entry.values.length > 0 && entry.values.every(value => entry.format === 'ordered' || (entry.format === 'rich' ? richHasContent(value) : entry.format === 'table' ? !!value.trim() && value.split('\n').every(line => line.split('\t').length === entry.columns?.length && line.split('\t').every(cell => cell.trim())) : !!value.trim() && (entry.format !== 'number' || Number.isFinite(Number(value))))) && (entry.partsCertificate !== 'yes' || partCatalogSeed.some(part=>part.id===entry.partId));
}
export function mergedFieldKey(child: Child, entry: Entry) {
  const schema = child.templateSnapshot?.entries.find(field => field.id === entry.id);
  // No name-based fallback: unregistered fields remain distinct.
  return JSON.stringify([schema?.fieldIdentifier || entry.id || `${child.id}:${child.entries.indexOf(entry)}`, schema?.meaning || '', entry.format, schema?.unit || '', schema?.applicability || '', entry.columns || [], entry.partsCertificate || '', ...(['vehicle','technical','testing','report'] as const).map(kind => schema?.[kind] ? [schema[kind], child.templateSnapshot?.[`ref${kind[0]!.toUpperCase()}${kind.slice(1)}` as 'refVehicle'] || '', child.templateSnapshot?.referenceSnapshots?.[`ref${kind[0]!.toUpperCase()}${kind.slice(1)}` as 'refVehicle']?.version || ''] : [])]);
}
export function ensureSections(module: Module, addedEntries?: ReadonlySet<string>) {
  syncTechnicalSections(); for (const kind of ['testing','reports','certificates'] as const) syncExecutionSections(kind);
  for (const section of items.filter(item => item.type === typeOf(module) && item.executionSubmitted)) {
    const key = `${module}:${section.id}`;
    const rows = (indexFor(module).bySection.get(section.id) || []);
    for(const row of rows){row.owner=row.executor=nameOf(section.executor);row.reviewer=nameOf(section.reviewer);for(const group of row.assignments || [])group.owner=nameOf(section.tagOwners?.[group.tag] || section.executor);}
    if (initialized.has(key)) continue;
    if (!rows.length) continue;
    const fields: MergedField[] = [];
    for (const row of [...rows].sort((a,b) => Number(b.status === 'completed') - Number(a.status === 'completed'))) {
      row.owner = row.executor = nameOf(section.executor); row.reviewer = nameOf(section.reviewer);
      for (const group of row.assignments || []) group.owner = nameOf(section.tagOwners?.[group.tag] || section.executor);
      for (const entry of row.entries) {
        const identity = mergedFieldKey(row, entry);
        let field = fields.find(field => field.key === identity);
        if (!field) { field = { key: identity, entry: { ...clone(entry), values:clone(entry.values), id: `merged-${fields.length + 1}` }, sources: [], revision: 0 }; fields.push(field); }
        field.sources.push({ child: row.id, law: row.regulation, template: row.templateSnapshot?.name || row.template, version: row.version, field: entry.id || '' });
      }
    }
    const saved = stored.data?.[key];
    // Only attach newly restored fixture laws. Keep all stored values, revisions and existing sources.
    if (saved && addedEntries?.size) {
      const added = new Set(rows.filter(row => row.sectionEntryId && addedEntries.has(row.sectionEntryId)).map(row => row.id));
      for (const field of fields) {
        const sources = field.sources.filter(source => added.has(source.child));
        if (!sources.length) continue;
        const existing = saved.fields.find(candidate => candidate.key === field.key);
        if (existing) existing.sources.push(...sources.filter(source => !existing.sources.some(old => old.child === source.child)));
        else saved.fields.push({ ...field, entry: { ...field.entry, id: `merged-${saved.fields.length + 1}` }, sources });
      }
    }
    // Execution bindings are pinned at issuance; a changed configuration never changes an existing field set.
    data[key] = saved || { fields };
    data[key]!.rowIds ??= Array.from({length:Math.max(1,...data[key]!.fields.map(field=>field.entry.values.length))},(_,index)=>index===0?'shared-value':`shared-value-${index+1}`);
    for (const row of rows) {
      const restored = stored.children?.[row.id]; if (restored) Object.assign(row, restored);
      if (stored.snapshots?.[row.id]) { snapshots[row.id] = stored.snapshots[row.id]!; row.approvedReferenceSources=clone(snapshots[row.id]!.references); }
      else if (['reviewing','completed','rejected'].includes(row.status)) snapshots[row.id] = { entries: row.entries.map(entry=>({...clone(entry),values:clone(entry.values)})), references: compactReferences(row.approvedReferenceSources) };
      if(row.hasSavedParameters===undefined)row.hasSavedParameters=row.status!=='pending' || !!row.executedAt || data[key]!.fields.some(field=>field.sources.some(source=>source.child===row.id) && !isReferenceField(module,field) && hasParameter(field.entry));
      if (row.sourceProject?.history) { const parent=projects.value.find(project=>project.id===row.project);if(parent){const known=new Set(parent.history?.map(event=>event.id));parent.history=[...(parent.history || []),...row.sourceProject.history.filter(event=>!known.has(event.id))];} }
      if (!row.submissionHistory?.length && snapshots[row.id]) row.submissionHistory=[{round:row.approvalRound || 1, entries:clone(snapshots[row.id]!.entries),references:clone(snapshots[row.id]!.references),time:row.executedAt || row.createdAt || ''}];
    }
    if (stored.sections?.[section.id]) Object.assign(section, stored.sections[section.id]);
    const parent=projectIndex.value.get(section.project);const sub=parent?.subTasks.find(sub=>sub.code===(module==='reports'?'report':module==='certificates'?'certificate':module));if(sub)sub.status=section.status;
    for(const row of rows)baseline.set(row.id,signature(row));
    initialized.add(key);
  }
}
export function fieldsFor(module: Module, section: string) { if (!initialized.has(`${module}:${section}`)) ensureSections(module); return data[`${module}:${section}`]?.fields || []; }
export function locks(module: Module, field: MergedField) { return field.sources.filter(source => ['reviewing','completed'].includes(indexFor(module).byId.get(source.child)?.status || '')); }
export function isReferenceField(module:Module,field:MergedField) {
  return field.sources.some(source=>{const schema=indexFor(module).byId.get(source.child)?.templateSnapshot?.entries.find(entry=>entry.id===source.field);return !!schema && (['vehicle','technical','testing','report'] as const).some(kind=>!!schema[kind]);});
}
export function mappedValue(module: Module, field: MergedField, live = false): Entry {
  const entry = clone(field.entry);
  const source = field.sources[0]; const row = indexFor(module).byId.get(source?.child || '');
  const schema = row?.templateSnapshot?.entries.find(entry => entry.id === source?.field);
  const kind = (['vehicle','technical','testing','report'] as const).find(kind => schema?.[kind]);
  const locked=field.sources.find(source=>['reviewing','completed'].includes(indexFor(module).byId.get(source.child)?.status || ''));
  if (!live && locked && snapshots[locked.child]) {
    const pinned=snapshots[locked.child]!.entries.find(entry=>entry.id===locked.field);
    if(pinned){const result={...clone(pinned),id:field.entry.id};if(kind && !result.referenceTaskId){const ref=`ref${kind[0]!.toUpperCase()}${kind.slice(1)}` as 'refVehicle';result.referenceTaskId=snapshots[locked.child]!.references?.[ref]?.[0]?.id || '__reference_snapshot__';}return result;}
  }
  if (!kind || !row || !schema) return entry;
  const ref = `ref${kind[0]!.toUpperCase()}${kind.slice(1)}` as 'refVehicle';
  const upstream = dependencySources({...row,status:'active',approvedReferenceSources:undefined}, ref);
  const sourceEntry = upstream.length === 1 ? upstream[0]!.entries.find(entry => entry.id === schema[kind]) : undefined;
  entry.values = sourceEntry && sourceEntry.values.length>0 && schema.unit===(upstream[0]?.templateSnapshot?.entries.find(field=>field.id===sourceEntry.id)?.unit) && (sourceEntry.values.every(value=>!value.trim()) || validSavedFormat(sourceEntry)) && sourceEntry.format === entry.format && JSON.stringify(sourceEntry.columns || []) === JSON.stringify(entry.columns || []) ? clone(sourceEntry.values) : [''];
  entry.referenceTaskId = upstream[0]?.id || '__waiting_reference__';
  return entry;
}
export function legalEntries(module: Module, row: Child): Entry[] {
  if (['reviewing','completed'].includes(row.status) && snapshots[row.id]) return snapshots[row.id]!.entries.map(pinned=>{
    const result=clone(pinned);const schema=row.templateSnapshot?.entries.find(field=>field.id===result.id);const kind=(['vehicle','technical','testing','report'] as const).find(kind=>schema?.[kind]);
    if(kind && !result.referenceTaskId){const ref=`ref${kind[0]!.toUpperCase()}${kind.slice(1)}` as 'refVehicle';result.referenceTaskId=snapshots[row.id]!.references?.[ref]?.[0]?.id || '__reference_snapshot__';}return result;
  });
  return fieldsFor(module, row.sectionItemId || '').flatMap(field => {
    const source = field.sources.find(source => source.child === row.id); if (!source) return [];
    return [{ ...mappedValue(module, field), id: source.field }];
  });
}
function refreshAllProjections() { for (const module of ['technical','testing','reports','certificates'] as const) refreshProjections(module); }
export function refreshProjections(module: Module) {
  recalculateLegalStates(module);
  for (const row of children(module)) if (row.sectionItemId) { row.entries = legalEntries(module, row); if(!['reviewing','completed'].includes(row.status)) row.rowIds=clone(data[`${module}:${row.sectionItemId}`]?.rowIds || ['shared-value']); }
}
export function sectionStatus(module: Module, id: string): Child['status'] {
  const section = sectionIndex.value.get(id)!;
  const rows = (indexFor(module).bySection.get(id) || []);
  if (section.status === 'voided' || section.status === 'withdrawn') return section.status;
  if (rows.length && rows.every(row => row.status === 'completed')) return 'completed';
  if(data[`${module}:${id}`]?.savedAt)return 'active';
  if (rows.some(row => ['submitting','active','reviewing','rejected','completed','withdrawn'].includes(row.status))) return 'active';
  return 'pending';
}
export function sectionRows(module: Module) {
  ensureSections(module);
  return items.filter(section => section.type === typeOf(module) && section.executionSubmitted).flatMap(section => {
    const rows = (indexFor(module).bySection.get(section.id) || []); if (!rows.length) return [];
    const all = rows.flatMap(row => legalEntries(module, row)); const done = all.filter(fieldComplete).length;
    return [{ ...rows[0]!, id: section.id, name: projectIndex.value.get(section.project)?.name || section.name, regulation: rows.map(row => row.regulation).join('、'), status: sectionStatus(module, section.id), progress: `${done}/${all.length} (${all.length ? Number((done / all.length * 100).toFixed(2)) : 0}%)`, reviewSummary: `${rows.filter(row => row.status === 'reviewing').length}/${rows.filter(row => row.status === 'rejected').length}` }];
  });
}
function persist() {
  const childStates: Record<string, Partial<Child>> = { ...stored.children };
  for (const module of ['technical','testing','reports','certificates'] as const) for (const row of children(module)) if (baseline.get(row.id)!==signature(row)) {
    const { status, hasSavedParameters, approvalRound, reviews, executedAt, reviewedAt, actual, returnedFromReview, submissionHistory } = row;
    const sourceProject = row.sourceProject ? {...row.sourceProject,history:row.sourceProject.history?.filter(event=>event.sourceId===row.id || event.sourceId===row.sectionItemId)} : undefined;
    childStates[row.id] = { status, hasSavedParameters, approvalRound, reviews, executedAt, reviewedAt, actual, returnedFromReview, sourceProject, submissionHistory };
  }
  const durableData=Object.fromEntries([...changedSections].map(key=>[key,data[key]]));
  const durableSnapshots=Object.fromEntries(Object.keys(childStates).filter(id=>snapshots[id]).map(id=>[id,snapshots[id]]));
  const sections=Object.fromEntries(items.filter(item=>[...changedSections].some(key=>key.endsWith(`:${item.id}`))).map(item=>[item.id,{status:item.status,reviewedAt:item.reviewedAt,actual:item.actual,entries:item.entries}]));
  const payload=JSON.stringify({ data:durableData,snapshots:durableSnapshots,children:childStates,sections });
  localStorage.setItem(storageKey,payload); persistedRaw=payload;
}

export function sectionCanFill(module: Module, id: string) {
  const rows = (indexFor(module).bySection.get(id) || []);
  return rows.length > 0 && !rows.some(row => childLocked(row.project, row.status) || mainTaskClosed(row.project)) && !['completed','voided','withdrawn'].includes(sectionStatus(module,id));
}
/** 分项【执行】入口恒在（2026-12-25 用户裁决）：不可填写时给出结构化原因，供列表禁用 title 与详情警示条使用。 */
export function sectionBlockedReason(module: Module, id: string): { kind: 'identity' | 'upstream' | 'closed' | 'fields' | 'paused'; sources?: string[]; problems?: (DependencyProblem & {law:string})[] } | undefined {
  const rows = (indexFor(module).bySection.get(id) || []);
  if (!rows.length) return { kind: 'paused' };
  if (rows.some(row => childLocked(row.project, row.status) || mainTaskClosed(row.project))) return { kind: 'paused' };
  if (['completed','voided','withdrawn'].includes(sectionStatus(module, id))) return { kind: 'closed' };
  const section = sectionIndex.value.get(id);
  const sectionOwner = section?.executor || '';
  const mine = (tag?: string) => [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(nameOf((tag && section?.tagOwners?.[tag]) || sectionOwner));
  if (!fieldsFor(module, id).some(field => field.entry.format !== 'ordered' && !isReferenceField(module, field) && !locks(module, field).length && mine(field.entry.tag))) return { kind: 'identity' };
  if (!sectionCanFill(module, id)) return { kind: 'paused' };
  return undefined;
}
function moduleOf(field: 'refVehicle' | 'refTechnical' | 'refTesting' | 'refReport'): string | undefined {
  return field === 'refVehicle' ? 'vehicle' : field === 'refTechnical' ? 'technical' : field === 'refTesting' ? 'testing' : field === 'refReport' ? 'reports' : undefined;
}
export function sectionHasEditableFields(module: Module, id: string) {
  if(!sectionCanFill(module,id)) return false;
  const section=sectionIndex.value.get(id);
  return !!section && fieldsFor(module,id).some(field=>field.entry.format!=='ordered' && !isReferenceField(module,field) && !locks(module,field).length && [MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(nameOf(section.tagOwners?.[field.entry.tag] || section.executor)));
}
/** Actionable work only; optional withdrawal is not a pending obligation. */
export function legalNeedsAttention(module: Module, id: string) {
  const row=indexFor(module).byId.get(id);
  if(!row || childLocked(row.project,row.status) || mainTaskClosed(row.project) || ['completed','voided'].includes(row.status)) return false;
  const section=sectionIndex.value.get(row.sectionItemId || '');
  if(!section || ['withdrawn','voided'].includes(section.status)) return false;
  if(row.status==='reviewing') return [MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(row.reviewer);
  if(legalSubmitReady(module,id)) return true;
  if(!['pending','active','submitting','rejected','withdrawn'].includes(row.status) || !sectionCanFill(module,section.id)) return false;
  return fieldsFor(module,section.id).some(field=>field.sources.some(source=>source.child===id) && field.entry.format!=='ordered' && !isReferenceField(module,field) && !locks(module,field).length && [MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(nameOf(section.tagOwners?.[field.entry.tag] || section.executor)));
}
export function sectionDraft(module: Module, id: string): Vehicle | undefined {
  const first = children(module).find(row => row.sectionItemId === id); if (!first) return;
  const section = sectionIndex.value.get(id)!;
  const record: Vehicle = { ...clone(first), id, entries: fieldsFor(module,id).map(field => mappedValue(module,field)), rowIds: clone(data[`${module}:${id}`]?.rowIds || ['shared-value']), status: sectionStatus(module,id), approvedReferenceSources: undefined };
  const tags = [...new Set(record.entries.map(entry => entry.tag))];
  record.assignments = tags.map(tag => ({ tag, label: first.assignments?.find(group=>group.tag===tag)?.label || tag, reason: '', owner: nameOf(section.tagOwners?.[tag] || section.executor), status: record.status==='completed'?'submitted':'pending' }));
  return record;
}
export function canChangeParameterGroups(module:Module, id:string) {
  const section = sectionIndex.value.get(id);
  return !!section && !fieldsFor(module,id).some(field=>locks(module,field).length || ![MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(nameOf(section.tagOwners?.[field.entry.tag] || section.executor)));
}
function saveSectionValuesInternal(module: Module, id: string, draft: Vehicle, revisions: Record<string, number>) {
  requireFreshStore();
  if (!sectionCanFill(module,id)) throw new Error('当前分项不可填写，请检查主任务与分项状态。');
  const section = sectionIndex.value.get(id)!;
  if (!children(module).some(row=>row.sectionItemId===id && ([MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(row.owner) || row.assignments?.some(group=>[MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(group.owner))))) throw new Error('当前用户无填写权限。');
  const groupIds=draft.rowIds || [];
  if(!groupIds.length || new Set(groupIds).size!==groupIds.length) throw new Error('参数组标识无效。');
  const structureChanged=JSON.stringify(groupIds)!==JSON.stringify(data[`${module}:${id}`]!.rowIds);
  if(structureChanged && fieldsFor(module,id).some(field=>revisions[field.key]!==field.revision)) throw new Error('字段已被其他页面保存，请刷新后重试。');
  if(structureChanged && !canChangeParameterGroups(module,id)) throw new Error('存在已锁定或非本人负责的字段，不能调整参数组。');
  const updates: { field: MergedField; entry: Entry }[] = [];
  for (const field of fieldsFor(module,id)) {
    const entry = draft.entries.find(entry => entry.id === field.entry.id); if (!entry) continue;
    if (JSON.stringify([entry.values,entry.partId]) === JSON.stringify([mappedValue(module,field).values,mappedValue(module,field).partId])) continue;
    const owner = nameOf(section.tagOwners?.[field.entry.tag] || section.executor);
    if (![MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(owner)) throw new Error('部分字段不属于当前填写负责人。');
    if (locks(module,field).length || (mappedValue(module,field).referenceTaskId && JSON.stringify(entry.values)!==JSON.stringify(mappedValue(module,field).values))) throw new Error('字段已由关联法规共同锁定或属于引用字段，请刷新后重试。');
    if (revisions[field.key] !== field.revision) throw new Error('字段已被其他页面保存，请刷新后重试。');
    if (!isReferenceField(module,field)) {
      if (entry.values.length!==groupIds.length) throw new Error('字段参数与参数组数量不一致。');
      // Drafts can be incomplete. Validate the entered values against the issued field schema.
      if (!validSavedFormat({...field.entry,values:entry.values})) throw new Error('已填写字段的格式不正确。');
    }
    updates.push({ field, entry });
  }
  for (const {field,entry} of updates) { field.entry.values = clone(entry.values); field.entry.partId = entry.partId; field.revision++; }
  const parent=projectIndex.value.get(section.project);if(parent){parent.history ??=[];parent.history.push({id:crypto.randomUUID(),action:'draft',actor:MOCK_CURRENT_USER.name,time:now(),sourceId:id,taskCodes:[module==='reports'?'report':module==='certificates'?'certificate':module]});}
  for(const row of children(module).filter(row=>row.sectionItemId===id))if(parent)row.sourceProject=clone(parent);
  data[`${module}:${id}`]!.rowIds=clone(groupIds);
  data[`${module}:${id}`]!.savedAt=now();
  const affected=new Set(updates.flatMap(update=>update.field.sources.map(source=>source.child)));
  for(const row of children(module).filter(row=>row.sectionItemId===id && ['pending','active','submitting','rejected','withdrawn'].includes(row.status))){
    const hasValues=fieldsFor(module,id).some(field=>field.sources.some(source=>source.child===row.id) && hasParameter(mappedValue(module,field)));
    const rework=['rejected','withdrawn'].includes(row.status);
    // A save confirms newly populated references as well as directly edited fields. Unrelated empty laws stay pending.
    if(affected.has(row.id) || (hasValues && (!row.hasSavedParameters || rework && updates.length===0))){if(row.status==='rejected')row.approvalRound=(row.approvalRound || 1)+1;if(rework){row.reviewedAt='';row.actual='';}row.hasSavedParameters=true;row.status='active';row.executedAt=now();}
  }
  changedSections.add(`${module}:${id}`);
  refreshAllProjections(); persist();
}
function aggregate(module: Module, row: Child) {
  const section = items.find(section => section.id === row.sectionItemId); if (!section) return;
  const entry = section.entries?.find(entry => entry.id === row.sectionEntryId);
  if (entry) entry.approval = row.status === 'completed' ? 'completed' : row.status === 'rejected' ? 'rejected' : 'pending';
  const all = children(module).filter(child => child.sectionItemId === section.id).every(child => child.status === 'completed');
  section.status = all ? 'reviewing' : section.status === 'rejected' ? 'rejected' : 'active';
  if (section.status!=='rejected') { section.actual = ''; section.reviewedAt = ''; }
  const parent = projects.value.find(project => project.id === row.project); const sub = parent?.subTasks.find(sub => sub.code === (module === 'reports' ? 'report' : module === 'certificates' ? 'certificate' : module));
  if (sub) sub.status = section.status; if (parent) syncProjectApproval(parent);
}
function legalActionInternal(module: Module, id: string, action: 'submit'|'withdraw'|'approve'|'reject', opinion = '') {
  requireFreshStore();
  ensureSections(module); refreshAllProjections(); const row = children(module).find(row => row.id === id); if (!row) throw new Error('任务不存在。');
  requireTaskAvailable(row.project,row.status);
  const section = items.find(section=>section.id===row.sectionItemId);
  if (mainTaskClosed(row.project) || !section || ['voided','withdrawn'].includes(section.status) || row.status==='voided') throw new Error('当前任务仅可查看。');
  const participant = [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(row.owner) || row.assignments?.some(group => [MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(group.owner));
  if (action === 'submit') {
    if (!participant) throw new Error('当前用户无提交权限。');
    if (!['pending','active','submitting'].includes(row.status)) throw new Error('当前法规状态不可提交，请先保存最新填写内容。');
    if (!row.hasSavedParameters && !data[`${module}:${row.sectionItemId}`]?.savedAt) throw new Error('请先在分项任务保存本法规的填写内容。');
    const live = {...row,status:'active' as const,approvedReferenceSources:undefined};
    if (pendingDependencies(live).length) throw new Error('上游引用尚未全部审批通过，暂不可提交。');
    const entries = fieldsFor(module,row.sectionItemId!).flatMap(field => { const source = field.sources.find(source => source.child === id); return source ? [{...mappedValue(module,field),id:source.field}] : []; });
    if (!entries.length || !legalParametersComplete(module,row)) throw new Error('当前法规的必填字段尚未全部填写保存，请到分项任务完成填写。');
    const references: Vehicle['approvedReferenceSources'] = {};
    for (const ref of REFERENCE_FIELDS) if (row.templateSnapshot?.[ref]) references[ref] = dependencySources(live,ref).map(referenceEvidence);
    row.submissionHistory = [...(row.submissionHistory || []), {round:row.approvalRound || 1, entries:clone(entries), references:clone(references), time:now()}];
    for(const group of row.assignments || []){group.status='submitted';group.submittedAt=now();group.reason='';}
    snapshots[id] = { entries: clone(entries), references };
    row.approvedReferenceSources = references; row.entries = clone(entries); row.status = 'reviewing'; row.executedAt = now(); row.reviewedAt = ''; row.actual = ''; row.returnedFromReview = false;
  } else {
    if (row.status !== 'reviewing') throw new Error('审批状态已经变化，请刷新。');
    if (action === 'withdraw') { if (!participant) throw new Error('只有填写负责人可以撤回。'); row.status = 'withdrawn'; row.returnedFromReview = true; row.approvalRound = (row.approvalRound || 1) + 1; }
    else {
      if (![MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(row.reviewer)) throw new Error('仅审批人可处理。');
      if (action === 'reject' && !opinion.trim()) throw new Error('请填写驳回理由。');
      if (Array.from(opinion).length > 200) throw new Error('审批意见或驳回理由不能超过200字。');
      row.status = action === 'approve' ? 'completed' : 'rejected'; row.reviewedAt = now(); row.actual = action === 'approve' ? now().slice(0,10) : '';
      appendReview(row,{actor:MOCK_CURRENT_USER.name,result:row.status,opinion,time:now()});
    }
  }
  const parent = projects.value.find(project => project.id === row.project);
  const event = { id: crypto.randomUUID(), action: (action === 'submit' ? 'review' : action) as 'review'|'withdraw'|'approve'|'reject', actor: MOCK_CURRENT_USER.name, time: now(), taskCodes: [module === 'reports' ? 'report' : module === 'certificates' ? 'certificate' : module], sourceId: row.id, comment: opinion || undefined };
  if (parent) { parent.history ??= []; parent.history.push(event); row.sourceProject = clone(parent); }
  if (action==='withdraw' || action==='reject') { for(const group of row.assignments || []){group.status='returned';group.reason=opinion;group.submittedAt=undefined;} invalidateDependents(row); }
  changedSections.add(`${module}:${row.sectionItemId}`);
  aggregate(module,row); refreshAllProjections(); persist();
}
function returnLawsInternal(sectionId: string, childIds: string[], reason: string) {
  const section = items.find(section => section.id === sectionId); if (!section || section.type === 'vehicle') return;
  const module: Module = section.type === 'test' ? 'testing' : section.type === 'report' ? 'reports' : section.type === 'certificate' ? 'certificates' : 'technical';
  requireFreshStore(); ensureSections(module); changedSections.add(`${module}:${sectionId}`);
  for (const row of children(module).filter(row => row.sectionItemId === sectionId && childIds.includes(row.id))) {
    row.approvalRound = (row.approvalRound || 1) + 1; row.status = 'rejected';for(const group of row.assignments || []){group.status='returned';group.reason=reason;group.submittedAt=undefined;} row.actual = ''; row.reviewedAt = now(); row.returnedFromReview = true;
    appendReview(row,{actor:MOCK_CURRENT_USER.name,result:'rejected',opinion:reason,time:now()}); invalidateDependents(row); aggregate(module,row);
  }
  persist();
}
export function returnImpact(sectionId: string, selected: string[]) {
  const section = items.find(section => section.id === sectionId); if (!section || section.type === 'vehicle') return selected;
  const module: Module = section.type === 'test' ? 'testing' : section.type === 'report' ? 'reports' : section.type === 'certificate' ? 'certificates' : 'technical';
  const ids = new Set(selected); let changed = true;
  while (changed) { changed = false; for (const field of fieldsFor(module,sectionId)) if (field.sources.some(source => ids.has(source.child))) for (const source of field.sources) if (!ids.has(source.child)) { ids.add(source.child); changed = true; } }
  return [...ids];
}

registerExecutionState('merged-execution', { read:()=>({data,snapshots,persistedRaw,changedSections:[...changedSections]}), restore:value=>{const backup=value as {data:typeof data;snapshots:typeof snapshots;persistedRaw:string|null;changedSections:string[]};for(const key of Object.keys(data))delete data[key];Object.assign(data,backup.data);for(const key of Object.keys(snapshots))delete snapshots[key];Object.assign(snapshots,backup.snapshots);persistedRaw=backup.persistedRaw;changedSections.clear();for(const key of backup.changedSections)changedSections.add(key);} });
export function saveSectionValues(...args:Parameters<typeof saveSectionValuesInternal>) { return executionTransaction(()=>saveSectionValuesInternal(...args)); }
export function legalAction(...args:Parameters<typeof legalActionInternal>) { return executionTransaction(()=>legalActionInternal(...args)); }
export function returnLaws(...args:Parameters<typeof returnLawsInternal>) { return executionTransaction(()=>returnLawsInternal(...args)); }
export function sectionChildren(id:string) { return (['technical','testing','reports','certificates'] as const).flatMap(module=>{ensureSections(module);return children(module).filter(row=>row.sectionItemId===id);}); }

// All four downstream domains persist through the shared section store. Dependency cascades must not
// serialize the old, duplicated regulation workspaces alongside the central values.
for (const module of ['technical','testing','reports','certificates'] as const) registerDependencyProvider(module==='reports'?'report':module==='certificates'?'certificate':module, {
  rows:()=>children(module),
  reset:record=>{
    const rows=children(module),index=rows.findIndex(row=>row.id===record.id);if(index<0)return;
    const next=record as Child;for(const group of next.assignments || []){group.status='pending';group.reason='';group.submittedAt=undefined;}
    rows[index]=next;aggregate(module,next);changedSections.add(`${module}:${next.sectionItemId}`);persist();
  },
});

/** Shared workspace backups include central values; legal rows are only read projections. */
export function captureSectionWorkspace() { return {data,snapshots}; }
export function restoreSectionWorkspace(value?: unknown, addedEntries?: ReadonlySet<string>) {
  const next=value as {data?:Record<string,SectionData>;snapshots?:Record<string,Evidence>} | undefined;
  initialized.clear();baseline.clear();changedSections.clear();for(const key of Object.keys(data))delete data[key];for(const key of Object.keys(snapshots))delete snapshots[key];
  stored={data:next?.data || {},snapshots:next?.snapshots || {}};
  // IndexedDB holds restored rows. Only journal subsequent changes in localStorage.
  persistedRaw=localStorage.getItem(storageKey);
  for(const module of ['technical','testing','reports','certificates'] as const){ensureSections(module, addedEntries);refreshProjections(module);}
}

export function captureProjectExecution(project:string) {
  const sectionIds=new Set(items.filter(item=>item.project===project).map(item=>item.id));
  const rowIds=new Set((['technical','testing','reports','certificates'] as const).flatMap(module=>children(module).filter(row=>row.project===project).map(row=>row.id)));
  return {data:Object.fromEntries(Object.entries(data).filter(([key])=>sectionIds.has(key.slice(key.indexOf(':')+1)))),snapshots:Object.fromEntries(Object.entries(snapshots).filter(([id])=>rowIds.has(id)))};
}

function hasParameter(entry:Entry){
  return entry.format!=='ordered' && (!!entry.partId || entry.values.some(value=>entry.format==='rich'?richHasContent(value):!!value.trim()));
}
function legalParametersComplete(module:Module,row:Child){
  const entries=legalEntries(module,row);if(!entries.length || !entries.every(fieldComplete))return false;
  const positive=(row as Child & {referenceEntryId?:string}).referenceEntryId;
  return module!=='technical' || !positive || entries.every(entry=>entry.id!==positive || entry.values.every(value=>Number(value)>0));
}
function legalBusinessReady(module:Module,row:Child){
  return !!row.hasSavedParameters && legalParametersComplete(module,row) && !pendingDependencies({...row,status:'active',approvedReferenceSources:undefined}).length;
}
export function recalculateLegalStates(module:Module){
  for(const row of children(module)){
    if(!['pending','active','submitting'].includes(row.status) || !data[`${module}:${row.sectionItemId}`])continue;
    const next=!row.hasSavedParameters?'pending':legalBusinessReady(module,row)?'submitting':'active';
    if(row.status!==next)row.status=next;
  }
}
export function legalSubmitReady(module:Module,id:string) {
  const row=indexFor(module).byId.get(id);if(!row || row.status!=='submitting' || mainTaskClosed(row.project) || childLocked(row.project,row.status))return false;
  const section=items.find(section=>section.id===row.sectionItemId);if(!section || ['withdrawn','voided'].includes(section.status))return false;
  if(![MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(row.owner) && !row.assignments?.some(group=>[MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(group.owner)))return false;
  return legalBusinessReady(module,row);
}
export function legalSubmitBlockedReason(module:Module,id:string){
  const row=indexFor(module).byId.get(id);
  if(!row || ['rejected','withdrawn'].includes(row.status) || (!row.hasSavedParameters && !data[`${module}:${row.sectionItemId}`]?.savedAt))return 'mergedExecution.saveBeforeSubmit';
  if(!legalParametersComplete(module,row))return 'mergedExecution.incompleteBeforeSubmit';
  if(pendingDependencies({...row,status:'active',approvedReferenceSources:undefined}).length)return 'mergedExecution.upstreamBeforeSubmit';
  return 'mergedExecution.submitBlocked';
}
// Source saves/reviews also change readiness of unsubmitted dependent tasks. Never reclassify review evidence.
watch(()=>JSON.stringify({
  fields:Object.entries(data).map(([key,value])=>[key,value.savedAt,value.fields.map(field=>[field.revision,field.entry.values,field.entry.partId])]),
  laws:(['technical','testing','reports','certificates'] as const).flatMap(module=>children(module).map(row=>[row.id,row.status,row.hasSavedParameters,row.approvalRound])),
  vehicles:vehicleRecords.value.map(row=>[row.id,row.status,row.version,row.entries.map(entry=>entry.values)]),
}),()=>{if(initialized.size)refreshAllProjections();},{flush:'post'});
