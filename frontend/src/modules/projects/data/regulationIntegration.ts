import { items, type Item } from '../../sections/data/items';
import { MOCK_CURRENT_USER, type Project } from './projects';
import { technicalTasks } from '../../technical/data/technical';
import { executionRecords } from '../../task-execution/data/workspace';
import { matchingRegulationTemplates } from '../../templates/data/regulationMatching';
import { templateRecords } from '../../templates/data/templates';

/** Keep filled/approved history intact when changing a withdrawn main task's scope. */
export function protectedMainRegulations(projectId: string): Set<string> {
  const laws = new Set<string>();
  for (const section of items.filter(row => row.project === projectId)) {
    for (const entry of section.entries ?? []) if (entry.approval !== 'pending') laws.add(entry.law);
  }
  const records = [...technicalTasks, ...Object.values(executionRecords).flat()];
  for (const record of records.filter(row => row.project === projectId)) {
    if (record.entries.some(field => field.format !== 'ordered' && field.values.some(value => value.trim()))
      || record.reviews?.length || ['reviewing', 'completed', 'rejected'].includes(record.status)) laws.add(record.regulation);
  }
  return laws;
}
export function inheritedSectionRows(project: Project, section: Item) {
  return (project.regulations ?? []).map(law => {
    const saved = section.entries?.find(entry => entry.law === law);
    return saved ? { ...saved } : { id: `${section.id}-law-${encodeURIComponent(law)}`, law, template: '', externalReview: section.type === 'technical' ? false : undefined, approval: 'pending' as const };
  });
}
/** Called only after main execution submission; draft scope never rewrites committed child scope. */
export function synchronizeMainSections(project: Project) {
  // The caller has already rejected removing any law with entered values/history.
  for (let index = technicalTasks.length - 1; index >= 0; index--) {
    const task = technicalTasks[index]!;
    if (task.project === project.id && !(project.regulations ?? []).includes(task.regulation)) technicalTasks.splice(index, 1);
  }
  for (const module of ['testing', 'reports', 'certificates'] as const) {
    const kept = executionRecords[module].filter(task => task.project !== project.id || (project.regulations ?? []).includes(task.regulation));
    executionRecords[module].splice(0, executionRecords[module].length, ...kept);
  }

  for (const child of project.subTasks) {
    const type = (child.code === 'testing' ? 'test' : child.code) as Item['type'];
    let section = items.find(row => row.project === project.id && row.type === type);
    if (!section) {
      section = { id: `${project.id}-${type}-section`, project: project.id, type, name: project.name,
        get law() { return (this.entries ?? []).map(entry => entry.law).filter(Boolean).join('、'); },
        creator: MOCK_CURRENT_USER.accountId, handledBy: [], ccUsers: [], entries: [], executionSubmitted: false,
        priority: project.priority, status: child.status === 'submitting' ? 'pending' : child.status,
        createdAt: project.createdAt, executor: child.executor, reviewer: child.reviewer,
        executedAt: '', reviewedAt: '', start: project.updatedAt.slice(0, 10), end: child.target, actual: '' };
      items.push(section);
    }
    section.name = project.name; section.end = child.target; section.executor = child.executor; section.reviewer = child.reviewer;
    if (type === 'vehicle') {
      section.status = child.status;
      if (child.status === 'pending') { section.executionSubmitted = false; section.tagOwners = {}; section.executedAt = ''; section.reviewedAt = ''; section.actual = ''; }
      continue;
    }
    const before = (section.entries ?? []).map(entry => entry.law).join('\n');
    const rows = inheritedSectionRows(project, section);
    // A preserved immutable filled record keeps its chosen snapshot; new rows start unconfigured.
    for (const row of rows) if (row.template && row.approval === 'pending'
      && !matchingRegulationTemplates(templateRecords.value, child.code, row.law).some(template => template.id === row.template)) row.template = '';
    section.entries = rows;
    if (before !== rows.map(entry => entry.law).join('\n')) {
      // 法规范围变更使该分项回到待处理：同步清空执行 / 审批时间与结果，避免遗留旧轮次时间。
      section.status = 'pending'; section.executionSubmitted = false; child.status = 'pending';
      section.executedAt = ''; section.reviewedAt = ''; section.actual = '';
    }
  }
}
