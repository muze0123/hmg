import { registerDependencyProvider } from '../../../shared/executionDependencies';
import { ref } from 'vue';
import { type TaskStatus } from '../../../shared/taskLifecycle';
import type { Project, TaskPriority } from '../../projects/data/projects';
import type { TemplateRecord } from '../../templates/data/templates';
const PRIORITY_CODES = ['urgent', 'high', 'medium', 'low'] as const;
function normalizePriority(value: unknown): TaskPriority {
  return PRIORITY_CODES.includes(value as TaskPriority) ? value as TaskPriority : 'medium';
}
/** Local task storage until the vehicle execution API contract is available. */
export interface Entry { partId?: string; referenceTaskId?: string; number?: string; partsCertificate?: string; id?: string; note?: string; columns?: string[]; name: string; format: string; tag: string; values: string[] }
export interface FillingAssignment { tag: string; label: string; owner: string; status: 'pending' | 'filling' | 'submitted' | 'returned'; reason: string; submittedAt?: string }
export interface Vehicle { practice?: boolean; submissionHistory?: {round:number; entries:Entry[]; references:Vehicle['approvedReferenceSources']; time:string}[]; sectionExecutionSubmitted?: boolean; sectionDraft?: boolean; sectionExecutedAt?: string; approvedReferenceSources?: Partial<Record<'refVehicle' | 'refTechnical' | 'refTesting' | 'refReport', Vehicle[]>>; approvalRound?: number; dependencyResets?: string[]; assignments?: FillingAssignment[]; rowIds?: string[]; projectId?: string; brand?: string; series?: string; model?: string; templateSnapshot?: TemplateRecord; sourceProject?: Project; createdAt?: string; executedAt?: string; reviewedAt?: string; reviews?: { round?: number; actor?: string; opinion: string; result: string; time: string }[]; id: string; name: string; status: TaskStatus; priority: TaskPriority; start: string; end: string; actual: string; region: string; country: string; type: string; template: string; reviewer: string; executor: string; version: string; note: string; attachment: string; entries: Entry[]; returnedFromReview?: boolean }
// Scope-aware fixture generation. Older local snapshots remain stored but cannot overwrite new main scopes.
const STORAGE_KEY = 'hmg-vehicle-v5';
export const vehicleRecords = ref<Vehicle[]>([]);
try {
  // The old independent fixtures are intentionally reset for the linked business dataset.
  // v5：2026-12-21 演示身份修正（PROJ-0024/0025/0026 审批中三态），丢弃 v4 旧身份缓存。
  localStorage.removeItem('hmg-vehicle-v1');
  localStorage.removeItem('hmg-vehicle-v2');
  localStorage.removeItem('hmg-vehicle-v3');
  localStorage.removeItem('hmg-vehicle-v4');
  const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  if (Array.isArray(stored)) vehicleRecords.value = stored.filter((record): record is Vehicle =>
    !!record?.projectId && !!record?.templateSnapshot && !!record?.sourceProject && Array.isArray(record?.entries)
  ).map(record => ({ ...record, priority: normalizePriority(record.priority) }));
} catch { /* Start from linked fixtures when local storage is unavailable. */ }

export function saveVehicle(record: Vehicle) {
  const exists = vehicleRecords.value.some(item => item.id === record.id);
  const next = exists ? vehicleRecords.value.map(item => item.id === record.id ? record : item) : [record, ...vehicleRecords.value];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next.filter(row => !row.practice)));
  vehicleRecords.value = next;
}

registerDependencyProvider('vehicle', { rows: () => vehicleRecords.value, reset: saveVehicle });
