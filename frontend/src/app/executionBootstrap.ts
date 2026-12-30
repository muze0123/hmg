import { SUBMISSION_EXAMPLES } from '../modules/task-execution/data/submissionExamples';
import { REPORT_MERGE_EXAMPLE_PROJECT } from '../modules/task-execution/data/reportMergeExample';
import { syncConfiguredVehicles } from '../modules/vehicle/data/execution';
import { syncTechnicalSections } from '../modules/technical/data/technical';
import { syncExecutionSections } from '../modules/task-execution/data/workspace';
import { projects } from '../modules/projects/data/projects';
import { items } from '../modules/sections/data/items';
import { certificates } from '../modules/certificates/data/certificates';
import { registerExecutionState } from '../shared/executionDependencies';

registerExecutionState('projects', { read: () => projects.value, restore: value => { projects.value = value as typeof projects.value; } });
registerExecutionState('sections', { read: () => items, restore: value => { items.splice(0, items.length, ...value as typeof items); } });
registerExecutionState('certificates', { read: () => certificates.value, restore: value => { certificates.value = value as typeof certificates.value; } });
// Authored terminal examples retain the approved inputs used by their historical decision.
// These local fixtures are separate from current upstream tasks, which may already be in rework.
import { technicalTasks } from '../modules/technical/data/technical';
import { executionRecords } from '../modules/task-execution/data/workspace';
import { appendReview, dependencySources, REFERENCE_FIELDS, type DependencyRecord } from '../shared/executionDependencies';
import type { TemplateRecord } from '../modules/templates/data/templates';
function approvedFixtureSource(target: DependencyRecord, template: TemplateRecord, field: string): DependencyRecord {
  const existing = dependencySources(target, field as typeof REFERENCE_FIELDS[number])[0];
  const source: DependencyRecord = existing ? JSON.parse(JSON.stringify(existing)) as DependencyRecord : {
    ...JSON.parse(JSON.stringify(target)),
    id: `${target.id}-${field}-approved`, template: template.id, version: template.version,
    templateSnapshot: JSON.parse(JSON.stringify(template)),
    entries: template.entries.map(entry => ({ ...entry, tag: entry.tag || '', values: [''] })),
  };
  source.approvedReferenceSources = {};
  source.status = 'completed';
  source.reviewedAt = target.executedAt || target.createdAt || '2026-11-08 09:00:00';
  source.actual = source.reviewedAt.slice(0, 10);
  appendReview(source,{ actor: source.reviewer, result: 'completed', opinion: '来源数据已核对通过', time: source.reviewedAt });
  for (const entry of source.entries) {
    if (entry.values.some(value => value.trim())) continue;
    entry.values = [entry.format === 'number' ? '1800' : entry.format === 'table'
      ? (entry.columns || []).map(() => '已核对').join('\t') : source.model || '已核对'];
  }
  for (const reference of REFERENCE_FIELDS) {
    const binding = template.referenceSnapshots?.[reference];
    if (binding) source.approvedReferenceSources[reference] = [approvedFixtureSource(source, binding, reference)];
  }
  return source;
}
export function initializeExecutionFixtures(repairExamples?: () => void) {
// All providers must be present even when the first page opened is technical materials.
syncConfiguredVehicles();
syncTechnicalSections();
for (const module of ['testing', 'reports', 'certificates'] as const) syncExecutionSections(module);
repairExamples?.();
syncTechnicalSections();
for (const module of ['testing', 'certificates'] as const) syncExecutionSections(module);
// Distinct approved inputs make each regulation's reference relationship directly visible.
for(const task of technicalTasks.filter(task=>task.project===REPORT_MERGE_EXAMPLE_PROJECT)) {
  const description=task.entries.find(entry=>entry.id===`${task.template}-field-3`);
  if(description)description.values=[`<p>法规${task.regulation.slice(-3)}技术资料：车型M1，技术参数已核对并审批通过。</p>`];
}
for(const task of executionRecords.testing.filter(task=>task.project===REPORT_MERGE_EXAMPLE_PROJECT)) {
  const method=task.entries.find(entry=>entry.id===`${task.template}-field-2`);
  if(method)method.values=[`<p>法规${task.regulation.slice(-3)}技术资料：车型M1，技术参数已核对并审批通过。</p>`];
}


// These examples model a completed save, not a submitted/approved target task.
for(const example of SUBMISSION_EXAMPLES){
  const rows=example.module==='technical'?technicalTasks:executionRecords[example.module];
  for(const task of rows.filter(task=>task.project===example.project)){
    task.status='submitting';task.executedAt=task.createdAt || '';task.reviewedAt='';task.actual='';
    for(const field of task.entries){field.values=[field.format==='ordered'?'1':field.format==='number'?'1800':field.format==='table'?(field.name==='外廓尺寸'?'长\t4850\n宽\t1900\n高\t1680':(field.columns || []).map(()=> '已核对').join('\t')):field.format==='rich'?'<p>内容已填写并保存，待法规子任务提交审批。</p>':'内容已填写并保存'];if(field.partsCertificate==='yes')field.partId='PN-DCU-A01';}
    for(const group of task.assignments || [])group.status='filling';
  }
}

for (const task of [...technicalTasks, ...Object.values(executionRecords).flat()]) {
  if (!['completed', 'rejected'].includes(task.status) || !task.reviewedAt?.startsWith('2026-11-')) continue;
  task.approvedReferenceSources ??= {};
  for (const field of REFERENCE_FIELDS) {
    const template = task.templateSnapshot?.referenceSnapshots?.[field];
    if (!template || task.approvedReferenceSources[field]?.length) continue;
    task.approvedReferenceSources[field] = [approvedFixtureSource(task, template, field)];
  }
}

for (const module of ['technical','testing','reports','certificates'] as const) { ensureSections(module); refreshProjections(module); }

}

import { ensureSections, refreshProjections } from '../modules/task-execution/data/sectionExecution';
