import { nextTick, ref, watch } from 'vue';
import { initializeExecutionFixtures } from './executionBootstrap';
import { projects, MOCK_CURRENT_USER, type Project } from '../modules/projects/data/projects';
import { items, type Item } from '../modules/sections/data/items';
import { sectionRegulations } from '../modules/sections/data/regulations';
import { vehicleRecords } from '../modules/vehicle/data/vehicle';
import { technicalTasks } from '../modules/technical/data/technical';
import { executionRecords } from '../modules/task-execution/data/workspace';
import { certificates } from '../modules/certificates/data/certificates';
import { templateRecords } from '../modules/templates/data/templates';
import { tagRecords } from '../modules/tags/data/tags';
import { libraryRecords } from '../modules/certificate-library/data/records';
import { archiveProjects, deliverables } from '../modules/archive/data/archive';
import { useTaskCenterStore } from '../modules/task-center/stores/taskCenter';
import { useMessagesStore } from '../modules/messages/store';
import { useUserProfileStore } from './stores/userProfile';
import { readWorkspace, writeWorkspace, packWorkspace, unpackWorkspace, type WorkspaceSnapshot } from '../shared/workspace/database';

export const localWorkspaceEnabled = import.meta.env.VITE_HMG_API_ENABLED !== 'true';
export const workspaceStatus = ref({ pending: false, savedAt: '', revision: 0, error: '' });
type Binding = { read: () => unknown; restore: (value: unknown) => void };
const bindings: Record<string, Binding> = {};
let paused = true;
let dirty = false;
let running: Promise<void> | undefined;
let initial: Record<string, unknown>;
function capture() { return Object.fromEntries(Object.entries(bindings).map(([key, binding]) => [key, binding.read()])); }
function restore(data: Record<string, unknown>) {
  for (const [key, binding] of Object.entries(bindings)) {
    if (!(key in data)) throw new Error(`Missing workspace collection: ${key}`);
    binding.restore(data[key]);
  }
  // Derived field, never a second source of regulation truth.
  for (const item of items) Object.defineProperty(item, 'law', { enumerable: true, configurable: true, get() { return sectionRegulations(this as Item).join('、'); } });
}
export function workspaceIssues(data = capture()): string[] {
  const tasks = data.projects as Project[];
  const sections = data.sections as Item[];
  const known = new Set(tasks.map(task => task.id));
  const problems: string[] = [];
  for (const [key, values] of Object.entries(data)) {
    if (!Array.isArray(values)) continue;
    const ids = new Set<string>();
    for (const row of values as Record<string, unknown>[]) {
      if (typeof row.id === 'string') { if (ids.has(row.id)) problems.push(`${key}: duplicate ${row.id}`); ids.add(row.id); }
    }
  }
  for (const row of sections) if (!known.has(row.project)) problems.push(`section ${row.id}: ${row.project}`);
  for (const key of ['vehicles', 'technical', 'testing', 'reports', 'executionCertificates']) {
    for (const row of data[key] as { id: string; project?: string; projectId?: string; sectionItemId?: string }[]) {
      const parent = row.project || row.projectId;
      if (!parent || !known.has(parent)) problems.push(`${key} ${row.id}: ${parent || 'missing parent'}`);
      if (row.sectionItemId && !sections.some(section => section.id === row.sectionItemId && section.project === parent)) problems.push(`${key} ${row.id}: missing section ${row.sectionItemId}`);
    }
  }
  for (const row of data.deliverables as { id: string; projectId: string }[]) if (!known.has(row.projectId)) problems.push(`archive ${row.id}: ${row.projectId}`);
  return problems;
}
function bindArray(key: string, read: () => unknown[], set?: (value: unknown[]) => void) {
  bindings[key] = { read, restore(value) { if (!Array.isArray(value)) throw new Error(`Invalid collection: ${key}`); if (set) set(value); else read().splice(0, read().length, ...value); } };
}
export async function flushWorkspace() {
  if (!localWorkspaceEnabled || paused) return;
  dirty = true; workspaceStatus.value.pending = true;
  if (running) return running;
  running = (async () => {
    try {
      while (dirty) {
        dirty = false;
        const data = await packWorkspace(capture()) as Record<string, unknown>;
        const problems = workspaceIssues(data);
        if (problems.length) throw new Error(`Invalid task relations: ${problems.join('; ')}`);
        const snapshot: WorkspaceSnapshot = { schema: 1, revision: workspaceStatus.value.revision + 1, savedAt: new Date().toISOString(), data };
        await writeWorkspace(snapshot, workspaceStatus.value.revision);
        workspaceStatus.value = { pending: true, savedAt: snapshot.savedAt, revision: snapshot.revision, error: '' };
      }
    } catch (error) {
      workspaceStatus.value.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally { workspaceStatus.value.pending = false; running = undefined; }
  })();
  return running;
}
export async function initializeLocalWorkspace() {
  initializeExecutionFixtures();
  if (!localWorkspaceEnabled) return;
  bindArray('projects', () => projects.value, value => { projects.value = value as Project[]; });
  bindArray('sections', () => items);
  bindArray('vehicles', () => vehicleRecords.value, value => { vehicleRecords.value = value as typeof vehicleRecords.value; });
  bindArray('technical', () => technicalTasks);
  for (const module of ['testing', 'reports', 'certificates'] as const) bindArray(module === 'certificates' ? 'executionCertificates' : module, () => executionRecords[module]);
  bindArray('certificates', () => certificates.value, value => { certificates.value = value as typeof certificates.value; });
  bindArray('templates', () => templateRecords.value, value => { templateRecords.value = value as typeof templateRecords.value; });
  bindArray('tags', () => tagRecords.value, value => { tagRecords.value = value as typeof tagRecords.value; });
  bindArray('certificateLibrary', () => libraryRecords.value, value => { libraryRecords.value = value as typeof libraryRecords.value; });
  bindArray('archiveProjects', () => archiveProjects);
  bindArray('deliverables', () => deliverables);
  const center = useTaskCenterStore(); const messages = useMessagesStore();
  bindArray('imports', () => center.importTasks, value => { center.importTasks = value as typeof center.importTasks; });
  bindArray('downloads', () => center.downloadTasks, value => { center.downloadTasks = value as typeof center.downloadTasks; });
  bindArray('messages', () => messages.records, value => { messages.records = value as typeof messages.records; });
  bindings.actor = { read: () => MOCK_CURRENT_USER, restore(value) { Object.assign(MOCK_CURRENT_USER, value); } };
  // Historical archive fixtures now have an explicit searchable main task, retaining original IDs.
  for (const archive of archiveProjects) if (!projects.value.some(task => task.id === archive.id)) {
    const dates = deliverables.filter(row => row.projectId === archive.id).map(row => row.date).sort();
    projects.value.push({ id: archive.id, name: archive.name, type: 'standalone', status: 'completed', brand: '', series: '', model: '', priority: 'medium', owner: MOCK_CURRENT_USER.name, creator: MOCK_CURRENT_USER.name, createdAt: dates[0] || '', updatedAt: dates.at(-1) || '', deadline: '', actualEnd: dates.at(-1) || '', updater: MOCK_CURRENT_USER.name, subTasks: [], history: [] });
  }
  initial = await packWorkspace(capture()) as Record<string, unknown>;
  const saved = await readWorkspace();
  if (saved) {
    if (saved.schema !== 1 || workspaceIssues(saved.data).length) throw new Error('Workspace data requires repair; existing data was retained');
    restore(unpackWorkspace(saved.data) as Record<string, unknown>);
    workspaceStatus.value = { pending: false, savedAt: saved.savedAt, revision: saved.revision, error: '' };
  }
  useUserProfileStore().setUserCenterProfile({ account: MOCK_CURRENT_USER.accountId, displayName: MOCK_CURRENT_USER.name, tenantName: 'HMG', department: null, roles: [], avatarUrl: null });
  paused = false;
  watch(capture, () => { if (!paused) void flushWorkspace().catch(() => undefined); }, { deep: true, flush: 'post' });
  // Main approval creates one local archive manifest per completion event, never on a draft/withdrawal.
  watch(() => projects.value.map(task => `${task.id}:${task.status}:${task.updatedAt}`), syncLocalArchives, { flush: 'post' });
  syncLocalArchives();
  await flushWorkspace();
  window.addEventListener('beforeunload', event => { if (workspaceStatus.value.pending || workspaceStatus.value.error) { event.preventDefault(); } });
}
function syncLocalArchives() {
  for (const task of projects.value.filter(task => task.status === 'completed')) {
    const completion = [...(task.history || [])].reverse().find(event => event.action === 'complete');
    if (!completion) continue;
    const id = `archive-${task.id}-${completion.id}`;
    if (!deliverables.some(row => row.id === id)) deliverables.unshift({ id, projectId: task.id, name: `${task.id}_审批与填写归档.json`, date: completion.time.slice(0, 10), owner: completion.actor, content: JSON.stringify({ task, sections: items.filter(row => row.project === task.id), vehicles: vehicleRecords.value.filter(row => row.projectId === task.id), technical: technicalTasks.filter(row => row.project === task.id), execution: Object.fromEntries(Object.entries(executionRecords).map(([key, rows]) => [key, rows.filter(row => row.project === task.id)])) }, null, 2) });
    if (!archiveProjects.some(row => row.id === task.id)) archiveProjects.unshift({ id: task.id, name: task.name, count: 0 });
  }
  for (const archive of archiveProjects) archive.count = deliverables.filter(row => row.projectId === archive.id).length;
}
export async function switchWorkspaceActor(name: string) {
  MOCK_CURRENT_USER.name = name;
  MOCK_CURRENT_USER.accountId = name === '王建国' ? 'demo-wang' : name === '张三' ? 'section-executor' : name === '李四' ? 'section-reviewer' : `local-${name}`;
  useUserProfileStore().setUserCenterProfile({ account: MOCK_CURRENT_USER.accountId, displayName: name, tenantName: 'HMG', department: null, roles: [], avatarUrl: null });
  await nextTick(); await flushWorkspace();
}
export async function resetWorkspace() {
  await running; paused = true;
  restore(unpackWorkspace(initial) as Record<string, unknown>);
  await nextTick(); paused = false; await flushWorkspace();
}
export async function exportWorkspace(): Promise<Blob> {
  await flushWorkspace();
  const { default: JSZip } = await import('jszip'); const zip = new JSZip(); let index = 0;
  async function encode(value: unknown): Promise<unknown> {
    if (value instanceof Blob) { const key = `files/${++index}`; zip.file(key, value); return { __workspaceFile: key, type: value.type, name: value instanceof File ? value.name : null }; }
    if (Array.isArray(value)) return Promise.all(value.map(encode));
    if (value && typeof value === 'object') { const result: Record<string, unknown> = {}; for (const [key, child] of Object.entries(value)) result[key] = await encode(child); return result; }
    return value;
  }
  zip.file('workspace.json', JSON.stringify({ schema: 1, data: await encode(await packWorkspace(capture())) }));
  return zip.generateAsync({ type: 'blob' });
}
export async function importWorkspace(file: File) {
  const { default: JSZip } = await import('jszip'); const zip = await JSZip.loadAsync(file);
  const manifest = zip.file('workspace.json'); if (!manifest) throw new Error('Invalid workspace file');
  const snapshot = JSON.parse(await manifest.async('string'));
  if (snapshot.schema !== 1 || !snapshot.data || workspaceIssues(snapshot.data).length) throw new Error('Invalid workspace relations');
  async function decode(value: unknown): Promise<unknown> {
    if (Array.isArray(value)) return Promise.all(value.map(decode));
    if (value && typeof value === 'object') {
      const row = value as Record<string, unknown>;
      if (typeof row.__workspaceFile === 'string') { const entry = zip.file(row.__workspaceFile); if (!entry) throw new Error('Missing attachment'); const bytes = await entry.async('uint8array'); return row.name ? new File([bytes as BlobPart], String(row.name), { type: String(row.type) }) : new Blob([bytes as BlobPart], { type: String(row.type) }); }
      const result: Record<string, unknown> = {}; for (const [key, child] of Object.entries(row)) result[key] = await decode(child); return result;
    }
    return value;
  }
  const data = unpackWorkspace(await decode(snapshot.data)) as Record<string, unknown>;
  for (const key of Object.keys(bindings)) if (!(key in data)) throw new Error(`Missing collection ${key}`);
  await running; paused = true; const backup = await packWorkspace(capture());
  try { restore(data); await nextTick(); paused = false; await flushWorkspace(); }
  catch (error) { paused = true; restore(unpackWorkspace(backup) as Record<string, unknown>); await nextTick(); paused = false; throw error; }
}
export function workspaceCounts() { return { projects: projects.value.length, sections: items.length, subtasks: vehicleRecords.value.length + technicalTasks.length + Object.values(executionRecords).flat().length }; }
