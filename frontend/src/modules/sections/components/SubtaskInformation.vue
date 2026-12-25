<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import { statusRole } from '../../../shared/status';
import { formatPercentage } from '../../../shared/percentage';
import { configurationProgress, submittedFieldCount } from '../../../shared/configurationProgress';
import type { Project } from '../../projects/data/projects';
import { childDisplayStatus, isReturnedForRevision } from '../../projects/data/suspension';
import { items, type Item } from '../data/items';
import { templateRecords } from '../../templates/data/templates';
import { syncConfiguredVehicles } from '../../vehicle/data/execution';
import { vehicleRecords } from '../../vehicle/data/vehicle';
import { technicalTasks, syncTechnicalSections } from '../../technical/data/technical';
import { executionRecords, moduleCode, syncExecutionSections, type ExecutionModule } from '../../task-execution/data/workspace';

const props = defineProps<{ project: Project; section?: Item }>();
const { t } = useI18n();
syncConfiguredVehicles(); syncTechnicalSections();
for (const module of ['testing', 'reports', 'certificates'] as const) syncExecutionSections(module);
const sections = computed(() => props.section ? [props.section] : props.project.subTasks.flatMap(task =>
  items.filter(section => section.project === props.project.id && task.code === (section.type === 'test' ? 'testing' : section.type))));
/** 子项由分项执行提交后下发（PRD 3.4.2）：待处理 / 待提交分项尚无子项执行记录，
 *  不展示模版信息与状态，统一显示空态；避免把未下发配置误呈现为已下发子任务。 */
const dispatchedSections = computed(() => sections.value.filter(section =>
  section.executionSubmitted && !['pending', 'submitting'].includes(section.status)));
function vehicleRows() {
  const execution = vehicleRecords.value.find(task => task.projectId === props.project.id);
  if (!execution) return [];
  const template = execution.templateSnapshot ?? templateRecords.value.find(template => template.id === execution.template);
  return [{ id: execution.id, type: 'vehicle' as const, law: '', externalReview: undefined as boolean | undefined,
    templateName: template ? `${template.name} · ${template.version}` : execution.template || '—',
    progress: configurationProgress(submittedFieldCount(execution.entries, execution.assignments, execution.status), template?.entries.length ?? 0),
    status: childDisplayStatus(props.project.id, execution.status), returnedFromReview: execution.returnedFromReview }];
}
const rows = computed(() => {
  const result = dispatchedSections.value.flatMap(section => {
  const code = section.type === 'test' ? 'testing' : section.type;
  if (code === 'vehicle') return vehicleRows();
  return (section.entries ?? []).map(entry => {
    const records = code === 'technical' ? technicalTasks : Object.entries(executionRecords)
      .filter(([module]) => moduleCode(module as ExecutionModule) === code).flatMap(([, records]) => records);
    const execution = records.find(task => task.sectionItemId === section.id && task.sectionEntryId === entry.id);
    const template = execution?.templateSnapshot ?? templateRecords.value.find(template => template.id === entry.template);
    const total = template?.entries.length ?? 0;
    const completed = !section.executionSubmitted ? 0 : execution
      ? submittedFieldCount(execution.entries, execution.assignments, execution.status) : entry.approval === 'completed' ? total : 0;
    const status = execution?.status ?? (entry.approval === 'completed' && section.executionSubmitted ? 'completed' : 'pending');
    return { id: `${section.id}-${entry.id}`, type: section.type, law: entry.law, externalReview: entry.externalReview,
      templateName: template ? `${template.name} · ${template.version}` : entry.template || '—',
      progress: configurationProgress(completed, total), status: childDisplayStatus(props.project.id, status), returnedFromReview: execution?.returnedFromReview };
  });
  });
  // Vehicle execution is created directly by the main task and may have no separate Item row.
  if (!props.section && props.project.subTasks.some(task => task.code === 'vehicle') && !dispatchedSections.value.some(section => section.type === 'vehicle')) result.unshift(...vehicleRows());
  return result;
});
const showExternalReview = computed(() => dispatchedSections.value.some(section => section.type === 'technical'));
const templateLabel = computed(() => props.section ? t(`sectionExecution.templates.${props.section.type}`) : t('executionTable.template'));
function progressText(value: { completed: number; total: number; percent: number }) {
  return `${value.completed}/${value.total} · ${formatPercentage(value.percent)}`;
}
</script>

<template>
  <section class="subtask-information" :aria-label="t('sectionExecution.info')">
    <h2>{{ t('sectionExecution.info') }}</h2>
    <div class="subtask-information-scroll">
      <table class="subtask-information-table">
        <thead><tr>
          <th v-if="!section" scope="col">{{ t('sections.sectionType') }}</th>
          <th scope="col">{{ t('sections.law') }}</th><th scope="col">{{ templateLabel }}</th>
          <th v-if="showExternalReview" scope="col">{{ t('sectionExecution.externalReview') }}</th>
          <th scope="col">{{ t('sectionDetail.entryProgress') }}</th><th scope="col">{{ t('sectionDetail.entryStatus') }}</th>
        </tr></thead>
        <tbody><tr v-for="row in rows" :key="row.id">
          <td v-if="!section">{{ t(`sections.${row.type}`) }}</td><td>{{ row.law || '—' }}</td><td>{{ row.templateName }}</td>
          <td v-if="showExternalReview">{{ row.type !== 'technical' || row.externalReview === undefined ? '—' : row.externalReview ? t('sections.yes') : t('sections.no') }}</td>
          <td><div class="subtask-progress"><a-progress :percent="row.progress.percent / 100" :stroke-width="12" :show-text="false" :aria-label="`${t('sectionDetail.entryProgress')} ${progressText(row.progress)}`" /><span>{{ progressText(row.progress) }}</span></div></td>
          <td><AppStatusTag :role="statusRole(childDisplayStatus(project.id, row.status), 'sections')" :label="isReturnedForRevision(project.id, row.status, row.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${childDisplayStatus(project.id, row.status)}`)" /></td>
        </tr></tbody>
      </table>
      <a-empty v-if="!rows.length" :description="t('sectionDetail.noExecution')" />
    </div>
  </section>
</template>

<style scoped>
.subtask-information { padding: var(--mt-ds-space-4); background: var(--app-surface); min-width: 0; }
h2 { margin: 0 0 var(--mt-ds-space-3); padding-bottom: var(--mt-ds-space-3); border-bottom: 1px solid var(--app-divider); font-size: var(--mt-ds-font-title); line-height: var(--mt-ds-line-title); font-weight: var(--mt-ds-weight-title); }
.subtask-information-scroll { min-width: 0; overflow-x: auto; }
.subtask-information-table { width: 100%; min-width: 900px; border-collapse: separate; border-spacing: 0; font-size: var(--mt-ds-font-body); line-height: var(--mt-ds-line-body); }
.subtask-information-table th,.subtask-information-table td { height: 50px; padding: var(--mt-ds-space-3); border-bottom: 1px solid var(--app-divider); color: var(--color-text-1); font-weight: var(--mt-ds-weight-body); text-align: left; overflow-wrap: anywhere; }
.subtask-information-table th { background: var(--app-table-header); }
.subtask-progress { display: flex; flex-direction: column; gap: var(--mt-ds-space-2); min-width: 0; }
.subtask-progress :deep(.arco-progress) { width: 100%; }
.subtask-progress span { font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
