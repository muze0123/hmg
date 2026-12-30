import { computed, isReactive, toRaw } from 'vue';
import type { Vehicle } from '../modules/vehicle/data/vehicle';
import type { TemplateRecord } from '../modules/templates/data/templates';

export const REFERENCE_FIELDS = ['refVehicle', 'refTechnical', 'refTesting', 'refReport'] as const;
export type ReferenceField = typeof REFERENCE_FIELDS[number];
export type DependencyRecord = Vehicle & { project?: string; regulation?: string };
interface Provider { rows: () => DependencyRecord[]; reset: (record: DependencyRecord) => void }
const providers = new Map<string, Provider>();
const projectIndexes = new WeakMap<Provider, ReturnType<typeof indexProjects>>();
function indexProjects(provider: Provider) {
  return computed(() => {
    const groups = new Map<string, DependencyRecord[]>();
    for (const row of provider.rows()) {
      const id = row.project || row.projectId || '';
      const rows = groups.get(id) || [];
      rows.push(row);
      groups.set(id,rows);
    }
    return groups;
  });
}
function scopedSources(record: DependencyRecord, field: ReferenceField) {
  const provider = providers.get(types[field]);
  if (!provider) return [];
  if (!isReactive(provider.rows())) return provider.rows();
  if (!projectIndexes.has(provider)) projectIndexes.set(provider,indexProjects(provider));
  return projectIndexes.get(provider)!.value.get(record.project || record.projectId || '') || [];
}
export function registerDependencyProvider(type: string, provider: Provider) {
  providers.set(type, provider);
  // Old task snapshots contain reference IDs but may omit their version. Only the
  // unique version of an actually related execution record can fill that gap.
  for (const registered of providers.values()) for (const record of registered.rows()) {
    const template = record.templateSnapshot;
    if (!template) continue;
    for (const field of REFERENCE_FIELDS) {
      if (!template[field] || template.referenceSnapshots?.[field]) continue;
      const candidates = (providers.get(types[field])?.rows() || []).filter(source =>
        (source.project || source.projectId) === (record.project || record.projectId)
        && (field === 'refVehicle' || source.regulation === record.regulation)
        && (source.templateSnapshot?.id || source.template) === template[field] && source.templateSnapshot,
      );
      const versions = new Set(candidates.map(source => source.templateSnapshot?.version || source.version));
      if (versions.size !== 1) continue;
      template.referenceSnapshots ??= {};
      template.referenceSnapshots[field] = clone(candidates[0]!.templateSnapshot!);
    }
  }
}
const types: Record<ReferenceField, string> = { refVehicle: 'vehicle', refTechnical: 'technical', refTesting: 'testing', refReport: 'report' };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
/** 审批意见按轮次累积，历史证据只增不删；新轮次只清当前结论字段。 */
export interface ReviewRecord { round?: number; actor?: string; opinion: string; result: string; time: string }
export function appendReview(record: { reviews?: ReviewRecord[]; approvalRound?: number }, review: ReviewRecord) {
  record.reviews = [...(record.reviews || []), { round: review.round ?? record.approvalRound ?? 1, ...review }];
}
export function currentRejectionReason(record: { reviews?: ReviewRecord[]; approvalRound?: number }): string | undefined {
  return [...(record.reviews ?? [])].reverse().find(review =>
    review.result === 'rejected' && (review.round ?? 1) === (record.approvalRound ?? 1),
  )?.opinion;
}

/** 当前轮次内是否已有「已通过」结论；旧轮次的通过不计入，供分项只按当前轮次聚合状态。 */
export function hasApprovedReview(record: { reviews?: ReviewRecord[]; approvalRound?: number }): boolean {
  const current = record.approvalRound ?? 1;
  return (record.reviews || []).some(review => review.round === current && review.result === 'completed');
}

export function snapshotReferences(template: TemplateRecord, records: readonly TemplateRecord[], path: string[] = []): TemplateRecord {
  const key = `${template.id}@${template.version}`;
  if (path.includes(key)) throw new Error('Cyclic template references');
  const result = clone(template);
  result.referenceSnapshots = {};
  for (const field of REFERENCE_FIELDS) {
    const id = template[field];
    if (!id) continue;
    const pinned = template.referenceSnapshots?.[field];
    const source = pinned || records.find(row => row.id === id && row.status === 'completed');
    if (!source || source.id !== id || source.type !== types[field] || source.status !== 'completed') throw new Error('Referenced template is unavailable');
    result.referenceSnapshots[field] = snapshotReferences(source, records, [...path, key]);
  }
  return result;
}
/** A task's issued snapshot is authoritative; editable template metadata is not an execution binding. */
const sourceTemplateId=(source:DependencyRecord)=>!source.template || source.template===source.templateSnapshot?.name ? source.templateSnapshot?.id : source.template;
const sourceVersion=(source:DependencyRecord)=>source.version || source.templateSnapshot?.version;
export function dependencySources(record: DependencyRecord, field: ReferenceField): DependencyRecord[] {
  const historical = record.approvedReferenceSources?.[field];
  if (['reviewing', 'completed', 'rejected'].includes(record.status) && historical?.length) return historical;
  const template = record.templateSnapshot;
  const id = template?.[field];
  if (!id) return [];
  const pinned=template.referenceSnapshots?.[field];
  if(pinned && pinned.id!==id) return [];
  const candidates=scopedSources(record,field).filter(source=>
    (source.project || source.projectId)===(record.project || record.projectId)
    && (field==='refVehicle' || source.regulation===record.regulation)
    && sourceTemplateId(source)===id);
  const version=pinned?.version;
  if(version) return candidates.filter(source=>sourceVersion(source)===version);
  // Restored/newly issued tasks can appear after providers register. Recover an absent
  // pin only from one actual issued source, never from the template catalogue or latest version.
  return candidates.length===1 && !!candidates[0]!.templateSnapshot?.version && sourceVersion(candidates[0]!)===candidates[0]!.templateSnapshot!.version ? candidates : [];
}
export type DependencyProblem = { field:ReferenceField; reason:'missing'|'template'|'version'|'ambiguous'|'unapproved'|'chain'; expected:string; actual:string };
export function dependencyProblems(record:DependencyRecord):DependencyProblem[] {
  return pendingDependencies(record).map(field=>{
    const template=record.templateSnapshot!;const pinned=template.referenceSnapshots?.[field];
    const scoped=scopedSources(record,field).filter(source=>(source.project || source.projectId)===(record.project || record.projectId) && (field==='refVehicle' || source.regulation===record.regulation));
    const matches=dependencySources(record,field);
    const expected=`${pinned?.name || template[field]} / ${pinned?.version || '—'}`;
    const actual=scoped.map(source=>`${source.templateSnapshot?.name || sourceTemplateId(source)} / ${sourceVersion(source)}`).join('、') || '—';
    const reason:DependencyProblem['reason']=!scoped.length?'missing':!scoped.some(source=>sourceTemplateId(source)===template[field])?'template':!matches.length?'version':matches.length>1?'ambiguous':matches[0]!.status!=='completed'?'unapproved':'chain';
    return {field,reason,expected,actual};
  });
}
export function pendingDependencies(record: DependencyRecord, ancestors: ReadonlySet<string> = new Set()): ReferenceField[] {
  const identity = `${record.project || record.projectId}:${record.template}@${record.version}:${record.id}`;
  const references = REFERENCE_FIELDS.filter(field => !!record.templateSnapshot?.[field]);
  // Legacy snapshots must not bypass the execution gate through a completed but invalid source.
  if (ancestors.has(identity)) return references;
  const path = new Set(ancestors).add(identity);
  return references.filter(field => {
    const sources = dependencySources(record, field);
    return sources.length !== 1 || sources[0]!.status !== 'completed'
      || pendingDependencies(sources[0]!, path).length > 0;
  });
}
export function requireDependencies(record: DependencyRecord) {
  if (pendingDependencies(record).length) throw new Error('Referenced tasks are not approved');
}
export function requireWritablePrevious(previous?: DependencyRecord, next?: DependencyRecord) {
  if (previous && ['completed', 'voided', 'withdrawn'].includes(previous.status)) throw new Error('Task is read-only');
  if (previous && next && ((previous.approvalRound || 1) !== (next.approvalRound || 1) || previous.template !== next.template || previous.version !== next.version)) throw new Error('Task binding or approval round changed');
}
export function startExecutionRound(record: DependencyRecord) {
  record.approvalRound = (record.approvalRound || 1) + 1;
  record.status = 'active'; record.returnedFromReview = true;
  record.reviewedAt = ''; record.executedAt = ''; record.actual = '';
  if (record.sourceProject) {
    const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
    record.sourceProject.history = [...(record.sourceProject.history || []), {
      id: crypto.randomUUID(), action: 'execute', round: record.approvalRound,
      actor: record.sourceProject.updater || record.executor, time,
      taskCodes: [record.templateSnapshot?.type || 'vehicle'], sourceId: record.id,
      taskName: record.name, comment: '返工开启新一轮执行与审批，保留原填写内容及历史审批记录',
    }];
  }
  // Reviews and sourceProject.history are immutable historical evidence.
}
/** Each downstream record is reopened at most once for a source round, including transitive dependencies. */
export function invalidateDependents(source: DependencyRecord) {
  const queue = [source];
  const visited = new Set<string>();
  while (queue.length) {
    const upstream = queue.shift()!;
    if (visited.has(upstream.id)) continue;
    visited.add(upstream.id);
    const token = `${upstream.id}@${upstream.approvalRound || 1}`;
    for (const provider of providers.values()) for (const target of provider.rows()) {
      if (target.id === upstream.id || target.status === 'voided') continue;
      const depends = REFERENCE_FIELDS.some(field => dependencySources(target, field).some(row => row.id === upstream.id));
      if (!depends || target.dependencyResets?.includes(token)) continue;
      const next = clone(target);
      next.dependencyResets = [...(next.dependencyResets || []), token];
      startExecutionRound(next);
      provider.reset(next);
      queue.push(next);
    }
  }
}

const transactionStates = new Map<string, { read: () => unknown; restore: (value: unknown) => void }>();
export function registerExecutionState(name: string, state: { read: () => unknown; restore: (value: unknown) => void }) { transactionStates.set(name, state); }
let transactionDepth = 0;
/** Synchronous browser-store writes commit or restore the whole rework cascade. */
export function executionTransaction<T>(action: () => T): T {
  if (transactionDepth) return action();
  // Keep shared, pinned template graphs shared in the rollback copy, including File attachments.
  const seen = new WeakMap<object,unknown>();
  function backup<T>(value:T):T {
    if (!value || typeof value!=='object' || value instanceof Blob) return value;
    const raw = toRaw(value);
    if (seen.has(raw)) return seen.get(raw) as T;
    const result = (Array.isArray(raw) ? [] : {}) as Record<string,unknown>;
    seen.set(raw,result);
    for (const key of Object.keys(raw)) if (key!=='__proto__') result[key]=backup((raw as Record<string,unknown>)[key]);
    return result as T;
  }
  const backups = [...providers.values()].map(provider => ({ provider, rows: backup(provider.rows()) }));
  const states = [...transactionStates.values()].map(state => ({ state, value: backup(state.read()) }));
  const keys = ['hmg-section-execution-v1', 'hmg-vehicle-v4', 'hmg-technical-execution-v1', 'hmg-execution-workspaces-v3'];
  const storage = keys.map(key => ({ key, value: localStorage.getItem(key) }));
  transactionDepth++;
  try { return action(); }
  catch (error) {
    for (const { provider, rows } of backups) provider.rows().splice(0, provider.rows().length, ...rows);
    for (const { state, value } of states) state.restore(value);
    for (const { key, value } of storage) {
      try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* Keep restored in-memory evidence if browser storage is unavailable. */ }
    }
    throw error;
  } finally { transactionDepth--; }
}
