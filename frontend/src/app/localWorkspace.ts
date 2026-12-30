import { auditRecords } from '../modules/audit/data/audit';
import { seedPracticeCatalog } from './practiceCatalog';
import { seedPracticeTasks } from './practiceTasks';
import { repairEditExamples, repairEditParameters } from './editExamples';
import { repairVehicleSectionStates } from '../modules/vehicle/data/execution';
import { PENDING_EXECUTION_EXAMPLES, pendingCertificateTemplateId } from '../modules/task-execution/data/pendingExamples';
import { SUBMISSION_EXAMPLES } from '../modules/task-execution/data/submissionExamples';
import { REPORT_MERGE_EXAMPLE_PROJECT, REPORT_MERGE_EXAMPLE_LAWS } from '../modules/task-execution/data/reportMergeExample';
import { noteWorkspaceRevision, captureProjectExecution, captureSectionWorkspace, restoreSectionWorkspace, ensureSections, refreshProjections } from '../modules/task-execution/data/sectionExecution';
import { updateExampleApprover, approvalExampleEvents } from '../shared/approvalFlowExamples';
import { nextTick, ref, watch } from 'vue';
import { initializeExecutionFixtures } from './executionBootstrap';
import { projects, MOCK_CURRENT_USER, PENDING_TASK_EXAMPLES, TASK_STATUS_EXAMPLES, type Project } from '../modules/projects/data/projects';
import { items, type Item } from '../modules/sections/data/items';
import { sectionRegulations } from '../modules/sections/data/regulations';
import { vehicleRecords } from '../modules/vehicle/data/vehicle';
import { technicalTasks } from '../modules/technical/data/technical';
import { executionRecords } from '../modules/task-execution/data/workspace';
import { certificates } from '../modules/certificates/data/certificates';
import { completedFilingExamples, templateRecords, repairFixtureTemplateNames } from '../modules/templates/data/templates';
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
let approvalExamplesInstalled = false;
let practiceInstalled = false;
function capture() { return Object.fromEntries(Object.entries(bindings).map(([key, binding]) => [key, binding.read()])); }
// Repair only authored placeholder dimensions, preserving actual entered parameters.
function repairDimensionExamples(value: unknown): void {
  if (!value || typeof value!=='object') return;
  const row=value as Record<string,unknown>;
  if(row.name==='外廓尺寸' && row.format==='table' && Array.isArray(row.values)) row.values=row.values.map(value=>typeof value==='string' && value.includes('已核对')?'长\t4850\n宽\t1900\n高\t1680':value);
  for(const nested of Object.values(row)) if(nested && typeof nested==='object') repairDimensionExamples(nested);
}
function restore(data: Record<string, unknown>) {
  repairDimensionExamples(data);
  for (const [key, binding] of Object.entries(bindings)) {
    if (key==='mergedExecution' && !(key in data)) { binding.restore(undefined); continue; }
    if (key === 'auditPractice' && !(key in data)) continue;
    if (key === 'practiceInstalled' && !(key in data)) { practiceInstalled = false; continue; }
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
  const parents = new Map(sections.map(section => [section.id, section.project]));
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
      if (row.sectionItemId && parents.get(row.sectionItemId) !== parent) problems.push(`${key} ${row.id}: missing section ${row.sectionItemId}`);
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
        noteWorkspaceRevision(snapshot.revision);
        workspaceStatus.value = { pending: true, savedAt: snapshot.savedAt, revision: snapshot.revision, error: '' };
      }
    } catch (error) {
      workspaceStatus.value.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally { workspaceStatus.value.pending = false; running = undefined; }
  })();
  return running;
}
function filingTombstones(): string[] {
  try {
    const deleted = JSON.parse(localStorage.getItem('hmg-template-deleted-v1') || '[]');
    return Array.isArray(deleted) ? deleted : [];
  } catch { return []; }
}
export async function initializeLocalWorkspace() {
  initializeExecutionFixtures(localWorkspaceEnabled ? repairEditExamples : undefined);
  repairDimensionExamples(capture());
  if (!localWorkspaceEnabled) return;
  bindArray('projects', () => projects.value, value => { projects.value = value as Project[]; });
  bindArray('sections', () => items);
  bindArray('vehicles', () => vehicleRecords.value, value => { vehicleRecords.value = value as typeof vehicleRecords.value; });
  bindArray('technical', () => technicalTasks);
  for (const module of ['testing', 'reports', 'certificates'] as const) bindArray(module === 'certificates' ? 'executionCertificates' : module, () => executionRecords[module]);
  bindArray('certificates', () => certificates.value, value => { certificates.value = value as typeof certificates.value; });
  bindArray('templates', () => templateRecords.value, value => { templateRecords.value = value as typeof templateRecords.value; repairFixtureTemplateNames(templateRecords.value); });
  bindArray('tags', () => tagRecords.value, value => { tagRecords.value = value as typeof tagRecords.value; });
  bindArray('certificateLibrary', () => libraryRecords.value, value => { libraryRecords.value = value as typeof libraryRecords.value; });
  bindArray('archiveProjects', () => archiveProjects);
  bindArray('deliverables', () => deliverables);
  // Regulation execution stores only relationships and immutable submission evidence.
  for (const [key,module] of [['technical','technical'],['testing','testing'],['reports','reports'],['executionCertificates','certificates']] as const) {
    const binding=bindings[key]!;
    bindings[key]={...binding,read:()=> (module==='technical'?technicalTasks:executionRecords[module]).map(({entries,...row})=>({...row,entries:[]}))};
  }
  bindings.mergedExecution={read:captureSectionWorkspace,restore:value => restoreSectionWorkspace(value, repairEditExamples())};
  const center = useTaskCenterStore(); const messages = useMessagesStore();
  bindArray('imports', () => center.importTasks, value => { center.importTasks = value as typeof center.importTasks; });
  bindArray('downloads', () => center.downloadTasks, value => { center.downloadTasks = value as typeof center.downloadTasks; });
  bindArray('messages', () => messages.records, value => { messages.records = value as typeof messages.records; });
  bindings.approvalExamplesInstalled = {
    read: () => approvalExamplesInstalled,
    restore: value => { approvalExamplesInstalled = value === true; },
  };
  approvalExamplesInstalled = completedFilingExamples.length > 0;
  bindArray('auditPractice', () => auditRecords);
  bindings.practiceInstalled = { read: () => practiceInstalled, restore: value => { practiceInstalled = value === true; } };
  bindings.actor = { read: () => MOCK_CURRENT_USER, restore(value) { Object.assign(MOCK_CURRENT_USER, value); } };
  // Historical archive fixtures now have an explicit searchable main task, retaining original IDs.
  for (const archive of archiveProjects) if (!projects.value.some(task => task.id === archive.id)) {
    const dates = deliverables.filter(row => row.projectId === archive.id).map(row => row.date).sort();
    projects.value.push({ id: archive.id, name: archive.name, type: 'standalone', status: 'completed', brand: '', series: '', model: '', priority: 'medium', owner: MOCK_CURRENT_USER.name, creator: MOCK_CURRENT_USER.name, createdAt: dates[0] || '', updatedAt: dates.at(-1) || '', deadline: '', actualEnd: dates.at(-1) || '', updater: MOCK_CURRENT_USER.name, subTasks: [], history: [] });
  }
  repairEditParameters();
  initial = await packWorkspace(capture()) as Record<string, unknown>;
  const saved = await readWorkspace();
  if (saved) {
    if (saved.schema !== 1 || workspaceIssues(saved.data).length) throw new Error('Workspace data requires repair; existing data was retained');
    const restored=unpackWorkspace(saved.data) as Record<string, unknown>;
    // Fill the missing email on the legacy PROJ-0005 demo without replacing saved review choices.
    const reviewExample = (initial.sections as Item[]).find(row => row.project === 'PROJ-0005' && row.type === 'technical');
    const savedExample = (restored.sections as Item[]).find(row =>
      row.id === reviewExample?.id && row.project === reviewExample.project && row.type === reviewExample.type);
    if (savedExample?.status === 'completed' && savedExample.executionSubmitted &&
      !savedExample.externalReviewConfigured && savedExample.externalReview === undefined &&
      !savedExample.externalReviewEmail && savedExample.entries?.some(entry => entry.externalReview === true)) {
      savedExample.externalReviewConfigured = true;
      savedExample.externalReview = true;
      savedExample.externalReviewEmail = reviewExample?.externalReviewEmail;
    }
    // Restore the missing independent section decision only in untouched final-review examples.
    // A user action adds a new event ID and prevents this fixture-only migration.
    for (const canonical of (initial.projects as Project[]).filter(task=>task.history?.some(event=>event.id===`${task.id}-vehicle-section-approve`))) {
      const task=(restored.projects as Project[]).find(task=>task.id===canonical.id);
      const eventIds=new Set(canonical.history?.map(event=>event.id));
      if(!task || task.history?.some(event=>event.id===`${task.id}-vehicle-section-approve`) || task.history?.some(event=>!eventIds.has(event.id)))continue;
      Object.assign(task, JSON.parse(JSON.stringify(canonical)));
      const section=(initial.sections as Item[]).find(row=>row.project===task.id && row.type==='vehicle');
      if(section){const rows=restored.sections as Item[];const index=rows.findIndex(row=>row.project===task.id && row.type==='vehicle');if(index<0)rows.push(section);else rows[index]=section;}
      for(const vehicle of restored.vehicles as typeof vehicleRecords.value)if(vehicle.projectId===task.id)vehicle.sourceProject=JSON.parse(JSON.stringify(canonical));
    }
    // Repair only the previously authored fixture bindings that used template IDs as field IDs.
    // This is a one-time example migration, not an upgrade of users' issued template versions.
    if (!restored.mergedExecution) {
      const authoredTemplates=initial.templates as typeof templateRecords.value;
      const repair=(template: typeof templateRecords.value[number] | undefined)=>{
        if(!template?.id.startsWith('TASK-LAW-'))return;
        const authored=authoredTemplates.find(row=>row.id===template.id && row.version===template.version);if(!authored)return;
        for(const [index,field] of template.entries.entries()){
          const canonical=authored.entries[index];if(!canonical || field.name!==canonical.name || field.format!==canonical.format)continue;
          field.fieldIdentifier ??= canonical.fieldIdentifier;
          if([field.technical,field.testing].some(value=>value && /^TPL-\d+-\d+$/.test(value))){delete field.technical;delete field.testing;if(canonical.technical)field.technical=canonical.technical;if(canonical.testing)field.testing=canonical.testing;field.partsCertificate=canonical.partsCertificate;}
        }
      };
      for(const template of restored.templates as typeof templateRecords.value)repair(template);
      for(const key of ['technical','testing','reports','executionCertificates'])for(const row of restored[key] as typeof technicalTasks){repair(row.templateSnapshot);for(const field of row.entries){const schema=row.templateSnapshot?.entries.find(schema=>schema.id===field.id);if(schema)field.partsCertificate=schema.partsCertificate;}}
    }
    const exampleProjects=new Set(['PROJ-0082',REPORT_MERGE_EXAMPLE_PROJECT,...SUBMISSION_EXAMPLES.map(row=>row.project),...PENDING_TASK_EXAMPLES.map(row=>row.id),...TASK_STATUS_EXAMPLES.map(row=>row.id),...PENDING_EXECUTION_EXAMPLES.map(row=>row.project)]);
    const addedChildren=new Set<string>();
    const exampleKeys=['projects','sections','vehicles','technical','testing','reports','executionCertificates'] as const;
    for(const key of exampleKeys){const rows=restored[key] as {id:string;project?:string;projectId?:string}[];const authored=initial[key] as typeof rows;for(const row of authored.filter(row=>exampleProjects.has(row.id)||exampleProjects.has(row.project || row.projectId || '')))if(!rows.some(existing=>existing.id===row.id)){rows.push(row);if(['technical','testing','reports','executionCertificates'].includes(key))addedChildren.add(row.id);}}
    const exampleLaws=new Set(REPORT_MERGE_EXAMPLE_LAWS.map(row=>row.code));
    for(const template of initial.templates as typeof templateRecords.value)if((exampleLaws.has(template.regulation) || template.id===pendingCertificateTemplateId(template.regulation)) && !(restored.templates as typeof templateRecords.value).some(row=>row.id===template.id))(restored.templates as typeof templateRecords.value).push(template);
    if (restored.mergedExecution) {
      const merged=restored.mergedExecution as {data:Record<string,unknown>;snapshots:Record<string,unknown>};const authored=initial.mergedExecution as typeof merged;
      merged.snapshots ??={};for(const id of addedChildren)if(authored.snapshots[id])merged.snapshots[id]=authored.snapshots[id];
      for(const [key,value] of Object.entries(authored.data))if(!merged.data[key] && (restored.sections as Item[]).some(section=>exampleProjects.has(section.project) && key.endsWith(`:${section.id}`)))merged.data[key]=value;
    }
    if (!restored.mergedExecution) {
      const authored=initial.mergedExecution as {data:Record<string,unknown>;snapshots:Record<string,unknown>};
      // Keep old legal values available to the migration; inject only the new example's authored fields.
      const exampleData=Object.fromEntries(Object.entries(authored.data).filter(([key])=>(restored.sections as Item[]).some(section=>exampleProjects.has(section.project) && key.endsWith(`:${section.id}`))));
      restored.mergedExecution={data:exampleData,snapshots:Object.fromEntries([...addedChildren].filter(id=>authored.snapshots[id]).map(id=>[id,authored.snapshots[id]]))};
    }
    if (!restored.approvalExamplesInstalled && completedFilingExamples.length) {
      const filings = restored.templates as typeof templateRecords.value;
      const filingIds = new Set(filings.map(row => row.id));
      const exampleIds = new Set(completedFilingExamples.map(row => row.id));
      const deletedIds = new Set(filingTombstones());
      for (const row of initial.templates as typeof templateRecords.value) {
        if (exampleIds.has(row.id) && !filingIds.has(row.id) && !deletedIds.has(row.id)) filings.push(row);
      }
      for (const row of filings) {
        if (/^(TPL-[1-5]-[1-8]$|TASK-LAW-|TPL-FLOW-)/.test(row.id)) {
          if (row.submitter === '张三') row.submitter = MOCK_CURRENT_USER.name;
          row.reviewer = MOCK_CURRENT_USER.name;
          if (updateExampleApprover(row.approvalFlow, { id: MOCK_CURRENT_USER.accountId, name: MOCK_CURRENT_USER.name })) {
            row.events = approvalExampleEvents(row.approvalFlow!);
          }
        }
      }
      for (const row of restored.certificateLibrary as typeof libraryRecords.value) {
        if (/^(CL-00(?:0[1-9]|1[0-6])$|CERT-FLOW-)/.test(row.id)) {
          row.reviewer = MOCK_CURRENT_USER.name;
          if (row.id.startsWith('CERT-FLOW-')) row.submitter = MOCK_CURRENT_USER.name;
          if (updateExampleApprover(row.approvalFlow, { id: MOCK_CURRENT_USER.accountId, name: MOCK_CURRENT_USER.name })) {
            row.events = approvalExampleEvents(row.approvalFlow!).map((event, index) => ({
              id: `${row.id}-event-${index}`, action: event.action, actor: event.actor, time: event.time, comment: event.opinion,
            }));
          }
        }
      }
    }
    restored.approvalExamplesInstalled = Boolean(restored.approvalExamplesInstalled || approvalExamplesInstalled);
    restore(restored);
    repairEditParameters();
    for(const module of ['technical','testing','reports','certificates'] as const){ensureSections(module);refreshProjections(module);}
    workspaceStatus.value = { pending: false, savedAt: saved.savedAt, revision: saved.revision, error: '' };
  }
  repairVehicleSectionStates();
  installPractice();
  useUserProfileStore().setUserCenterProfile({ account: MOCK_CURRENT_USER.accountId, displayName: MOCK_CURRENT_USER.name, tenantName: 'HMG', department: null, roles: [], avatarUrl: null });
  paused = false;
  // A change to one list should not subscribe again to every other task and historical snapshot.
  let scheduled = false;
  function scheduleSave() {
    if (paused || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!paused) void flushWorkspace().catch(() => undefined);
    });
  }
  for (const binding of Object.values(bindings)) watch(binding.read, scheduleSave, { deep: true, flush: 'post' });
  // Main approval creates one local archive manifest per completion event, never on a draft/withdrawal.
  watch(() => projects.value.map(task => `${task.id}:${task.status}:${task.updatedAt}`), syncLocalArchives, { flush: 'post' });
  syncLocalArchives();
  await flushWorkspace();
  window.addEventListener('beforeunload', event => { if (workspaceStatus.value.pending || workspaceStatus.value.error) { event.preventDefault(); } });
}
function syncLocalArchives() {
  const ids = new Set(deliverables.map(row => row.id));
  for (const task of projects.value.filter(task => task.status === 'completed')) {
    const completion = [...(task.history || [])].reverse().find(event => event.action === 'complete');
    if (!completion) continue;
    const id = `archive-${task.id}-${completion.id}`;
    if (!ids.has(id)) deliverables.unshift({ id, projectId: task.id, name: `${task.id}_审批与填写归档.json`, date: completion.time.slice(0, 10), owner: completion.actor, content: JSON.stringify({ task, mergedExecution:captureProjectExecution(task.id), sections: items.filter(row => row.project === task.id), vehicles: vehicleRecords.value.filter(row => row.projectId === task.id), technical: technicalTasks.filter(row => row.project === task.id), execution: Object.fromEntries(Object.entries(executionRecords).map(([key, rows]) => [key, rows.filter(row => row.project === task.id)])) }, null, 2) });
    if (!archiveProjects.some(row => row.id === task.id)) archiveProjects.unshift({ id: task.id, name: task.name, count: 0 });
  }
  const counts = new Map<string,number>();
  for (const row of deliverables) counts.set(row.projectId,(counts.get(row.projectId) || 0) + 1);
  for (const archive of archiveProjects) archive.count = counts.get(archive.id) || 0;
}
export async function switchWorkspaceActor(name: string) {
  MOCK_CURRENT_USER.name = name;
  MOCK_CURRENT_USER.accountId = name === '王建国' ? 'demo-wang' : name === '张三' ? 'section-executor' : name === '李四' ? 'section-reviewer' : `local-${name}`;
  useUserProfileStore().setUserCenterProfile({ account: MOCK_CURRENT_USER.accountId, displayName: name, tenantName: 'HMG', department: null, roles: [], avatarUrl: null });
  await nextTick(); await flushWorkspace();
}
function installPractice() {
  if (practiceInstalled || import.meta.env.VITE_HMG_WORKFLOW_ENABLED === 'true') return;
  seedPracticeTasks();
  seedPracticeCatalog();
  practiceInstalled = true;
}
export async function resetWorkspace() {
  await running; paused = true;
  restore(unpackWorkspace(initial) as Record<string, unknown>);
  installPractice();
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
  for (const key of Object.keys(bindings)) if (key!=='mergedExecution' && key!=='practiceInstalled' && key!=='auditPractice' && !(key in data)) throw new Error(`Missing collection ${key}`);
  await running; paused = true; const backup = await packWorkspace(capture());
  try { restore(data); installPractice(); await nextTick(); paused = false; await flushWorkspace(); }
  catch (error) { paused = true; restore(unpackWorkspace(backup) as Record<string, unknown>); await nextTick(); paused = false; throw error; }
}
export function workspaceCounts() { return { projects: projects.value.length, sections: items.length, subtasks: vehicleRecords.value.length + technicalTasks.length + Object.values(executionRecords).flat().length }; }
