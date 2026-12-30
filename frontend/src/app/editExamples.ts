import { projects, TASK_CODES } from '../modules/projects/data/projects';
import { fixtureRegulationScope } from '../modules/projects/data/regulationCatalog';
import { items } from '../modules/sections/data/items';
import { templateRecords } from '../modules/templates/data/templates';
import { fixtureRegulationTemplateId } from '../modules/templates/data/regulationMatching';
import { PENDING_EXECUTION_EXAMPLES } from '../modules/task-execution/data/pendingExamples';
import { captureSectionWorkspace, isReferenceField, locks, refreshProjections } from '../modules/task-execution/data/sectionExecution';
import { vehicleRecords } from '../modules/vehicle/data/vehicle';

// Only authored examples. An explicit empty owner map or a saved draft belongs to the user.
export function repairEditExamples() {
  const addedEntries = new Set<string>();
  const pending = new Set(PENDING_EXECUTION_EXAMPLES.map(example => example.project));
  for (const task of projects.value) {
    if (pending.has(task.id) && !task.regulations?.length && !task.executionDraft && task.history?.some(event => event.id === task.id + '-dispatch')) {
      const scope = fixtureRegulationScope(task.id);
      const regulations = scope.regulations.slice(0, 1);
      Object.assign(task, scope, { regulations, regulationReferences: scope.regulationReferences.filter(row => regulations.includes(row.code)) });
    }
    if (task.id !== 'PROJ-0096' || task.status !== 'submitting' || task.executionDraft || task.brand || task.subTasks.length ||
        task.history?.length !== 1 || task.history[0]?.id !== task.id + '-create') continue;
    const vehicle = { brand: '品牌1', series: 'S1', model: 'M1' };
    const { regulationRegion, regulationCountry, regulations } = fixtureRegulationScope(task.id);
    const tasks = TASK_CODES.map(code => ({ code, target: task.deadline, executor: task.owner, reviewer: '李四', template: code === 'vehicle' ? 'TPL-1-3' : '' }));
    task.description ??= '核查用户数据导出的范围、授权记录及导出文件内容，汇总测试结果和认证资料。';
    Object.assign(task, vehicle);
    task.subTasks = tasks.map(row => ({ ...row, status: 'pending' }));
    task.executionDraft = { ...vehicle, regulationRegion, regulationCountry, regulations, tasks: tasks.map(row => ({ ...row, enabled: true })) };
  }
  const templates = new Map(templateRecords.value.map(row => [row.id, row]));
  for (const item of items) {
    if (item.type === 'vehicle' || item.tagOwners !== undefined || !item.entries?.length ||
        !['active','submitting','rejected'].includes(item.status) || (!/^ITEM-\d+$/.test(item.id) && !pending.has(item.project))) continue;
    const code = item.type === 'test' ? 'testing' : item.type;
    const parent = projects.value.find(task => task.id === item.project);
    // Append missing laws after the original children have received their stable numbers.
    if (item.demoTaskStatus && ['ITEM-27','ITEM-30','ITEM-33','ITEM-45'].includes(item.id) && item.entries.length === 1 &&
        item.entries[0]?.template === fixtureRegulationTemplateId(code, item.entries[0].law) &&
        item.entries[0].law === parent?.regulations?.[0] && parent?.regulations?.[1]) {
      const law = parent.regulations[1];
      addedEntries.add(item.id + '-entry-2');
      item.entries.push({ id: item.id + '-entry-2', law, template: fixtureRegulationTemplateId(code, law), externalReview: undefined, approval: 'pending' });
    }
    const owners: Record<string,string> = {};
    for (const entry of item.entries) {
      if (!entry.template && item.status === 'submitting' && item.project === 'PROJ-0012') entry.template = fixtureRegulationTemplateId(code, entry.law);
      for (const field of templates.get(entry.template)?.entries ?? []) {
        if (field.tag) owners[field.tag] = item.executor === 'section-executor' ? '张三' : item.executor;
      }
    }
    if (Object.keys(owners).length) item.tagOwners = owners;
    if (item.type === 'technical' && !item.externalReviewConfigured && item.externalReview === undefined) {
      item.externalReview = item.entries.some(entry => entry.externalReview);
      item.externalReviewConfigured = true;
      if (item.externalReview && !item.externalReviewEmail) item.externalReviewEmail = 'review@example.com';
    }
  }
  return addedEntries;
}

const examples: Record<string,string> = {
  '销售说明': '<p>提供标准版与选装版，具体配置以车辆配置表为准。</p>',
  '项目说明': '<p>核对量产车型的整备质量及外廓尺寸。</p>',
  '整备质量（kg）': '1850', '外廓尺寸': '长\t4850\n宽\t1900\n高\t1680',
  '技术说明': '<p>车辆尺寸按长、宽、高顺序记录，单位为毫米。</p>', '产品版本': 'V1.0.0',
  '测量值': '1850', '试验条件': '环境温度\t23 ℃\n相对湿度\t50 %', '有序编号': '1',
  '结果明细': '整备质量\t1850 kg\n外廓尺寸\t4850 × 1900 × 1680 mm',
};
function fillExample(entry: {name: string; values: string[]}) {
  const value = examples[entry.name] ?? (/^法规00[123]符合性结论$/.test(entry.name) ? '符合要求' : '');
  if (value && entry.values.length <= 1 && !entry.values[0]) entry.values = [value];
}
export function repairEditParameters() {
  for (const vehicle of vehicleRecords.value) {
    const projectId = vehicle.projectId;
    if (!projectId || !/^PROJ-(0003|0018|0021|962[4-9]|963[0-5])$/.test(projectId) || vehicle.sectionDraft ||
        !['active','submitting'].includes(vehicle.status) || vehicle.sourceProject?.history?.some(event =>
          event.sourceId === vehicle.id && event.action === 'draft' && !event.id.startsWith(projectId))) continue;
    if (vehicle.projectId === 'PROJ-0021' && vehicle.status === 'submitting' && vehicle.sectionExecutionSubmitted === false) {
      vehicle.sectionExecutionSubmitted = true;
      for (const group of vehicle.assignments ?? []) group.owner ||= vehicle.executor;
    }
    for (const entry of vehicle.entries) fillExample(entry);
  }
  const { data } = captureSectionWorkspace();
  for (const module of ['technical','testing','reports'] as const) {
    for (const item of items) {
      if (!/^PROJ-(0013|0043|0045|0047|0049|0051|0083)$/.test(item.project) || !item.demoTaskStatus || item.status !== 'active') continue;
      const saved = data[module + ':' + item.id];
      if (!saved || saved.savedAt || saved.fields.some(field => field.revision)) continue;
      for (const field of saved.fields) {
        if (!isReferenceField(module, field) && !locks(module, field).length) fillExample(field.entry);
      }
    }
    refreshProjections(module);
  }
}
