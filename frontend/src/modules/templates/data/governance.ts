import { templateRecords, type TemplateRecord } from './templates';
import { projects } from '../../projects/data/projects';
import { items } from '../../sections/data/items';
import { technicalTasks } from '../../technical/data/technical';
import { executionRecords } from '../../task-execution/data/workspace';
import { vehicleRecords } from '../../vehicle/data/vehicle';
import { usageRecords } from './usage';
import { REFERENCE_FIELDS } from '../../../shared/executionDependencies';
export interface TemplateDependency { id: string; name: string; path?: string; template?: TemplateRecord }
export function templateDependencies(target: TemplateRecord): TemplateDependency[] {
  const result: TemplateDependency[] = [];
  for (const row of templateRecords.value) for (const version of [row, ...(row.history || [])]) {
    if (REFERENCE_FIELDS.some(field => version[field] === target.id)) result.push({ id: `${row.id}@${version.version}`, name: row.name, template: row });
  }
  for (const project of projects.value) if (project.subTasks.some(task => task.template === target.id)) result.push({ id: project.id, name: project.name, path: `/projects/${project.id}` });
  for (const section of items) if (section.entries?.some(entry => entry.template === target.id)) result.push({ id: section.id, name: section.name, path: '/sections' });
  const sets = [
    { rows: vehicleRecords.value, path: '/tasks/vehicle' }, { rows: technicalTasks, path: '/tasks/technical' },
    { rows: executionRecords.testing, path: '/tasks/testing' }, { rows: executionRecords.reports, path: '/tasks/reports' }, { rows: executionRecords.certificates, path: '/tasks/certificates' },
  ];
  for (const set of sets) for (const record of set.rows) {
    if (record.template === target.id || REFERENCE_FIELDS.some(field => record.templateSnapshot?.[field] === target.id)) result.push({ id: record.id, name: record.name, path: `${set.path}/${record.id}` });
  }
  for (const usage of usageRecords.value) if (usage.templateId === target.id) result.push({ id: usage.id, name: usage.taskName, path: '/templates/usage' });
  return [...new Map(result.map(row => [row.id, row])).values()];
}
export function templateDeletable(row: TemplateRecord) {
  // 仅「未被引用、未被任务使用的草稿」允许物理删除；已审批版本走停用，不提供物理删除。
  return row.status === 'submitting' && !row.history?.length && templateDependencies(row).length === 0;
}
