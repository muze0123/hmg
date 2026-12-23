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
export function initializeExecutionFixtures() {
// All providers must be present even when the first page opened is technical materials.
syncConfiguredVehicles();
syncTechnicalSections();
for (const module of ['testing', 'reports', 'certificates'] as const) syncExecutionSections(module);

for (const task of [...technicalTasks, ...Object.values(executionRecords).flat()]) {
  if (!['completed', 'rejected'].includes(task.status) || !task.reviewedAt?.startsWith('2026-11-')) continue;
  task.approvedReferenceSources ??= {};
  for (const field of REFERENCE_FIELDS) {
    const template = task.templateSnapshot?.referenceSnapshots?.[field];
    if (!template || task.approvedReferenceSources[field]?.length) continue;
    task.approvedReferenceSources[field] = [approvedFixtureSource(task, template, field)];
  }
}

}
