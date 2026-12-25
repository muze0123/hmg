<script setup lang="ts">
import { computed } from 'vue';
import SubtaskInformation from '../../sections/components/SubtaskInformation.vue';
import { formatPercentage } from '../../../shared/percentage';
import { subtaskConfigurationProgress } from '../data/configurationProgress';
import { syncConfiguredVehicles } from '../../vehicle/data/execution';
import { syncExecutionSections } from '../../task-execution/data/workspace';
import { syncTechnicalSections } from '../../technical/data/technical';
import { sumConfigurationProgress } from '../../../shared/configurationProgress';
import { useI18n } from 'vue-i18n';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import { statusRole } from '../../../shared/status';
import { projectStatus, type Project, type TaskHistoryEvent } from '../data/projects';
import { childDisplayStatus, isReturnedForRevision } from '../data/suspension';
import { useProjectLabels } from '../labels';
import { vehicleRecords } from '../../vehicle/data/vehicle';
import { templateRecords } from '../../templates/data/templates';
function assignedTemplate(id: string) {
  const snapshot = vehicleRecords.value.find(task => task.projectId === props.record.id)?.templateSnapshot;
  const template = snapshot?.id === id ? snapshot : templateRecords.value.find(template => template.id === id);
  return template ? `${template.name} · ${template.version}` : id || '—';
}
const props = withDefaults(defineProps<{ record: Project; block: 'task' | 'vehicles' | 'regulations' | 'sections' | 'subtasks' | 'timeline'; inferCreation?: boolean; showSourceReference?: boolean; decisionLabels?: { approve: string; reject: string }; sectionCode?: string }>(), { inferCreation: true, showSourceReference: true });
// Load the same linked execution fixtures used by the filling pages on direct detail visits.
if (props.block === 'sections') { syncConfiguredVehicles(); syncTechnicalSections();
  for (const module of ['testing', 'reports', 'certificates'] as const) syncExecutionSections(module); }
const record = computed(() => props.record);
const { t } = useI18n();
const label = useProjectLabels();
const status = computed(() => projectStatus(record.value));
// Vehicle facts remain visible after execution even if a legacy record lacks child rows.
const executed = computed(() => !['pending', 'submitting'].includes(status.value));
const taskProgress = computed(() => Object.fromEntries(record.value.subTasks.map(task => [task.code, subtaskConfigurationProgress(record.value, task)])));
const overallProgress = computed(() => sumConfigurationProgress(Object.values(taskProgress.value)));
/** 分项详情视图（2026-12-16 用户裁决）：分项信息只显示当前分项任务类型那一行的完成进度，不叠加其他类型。 */
const visibleSubTasks = computed(() => props.sectionCode
  ? record.value.subTasks.filter(task => task.code === (props.sectionCode === 'test' ? 'testing' : props.sectionCode))
  : record.value.subTasks);
const scopedOverallProgress = computed(() => props.sectionCode
  ? sumConfigurationProgress(visibleSubTasks.value.map(task => taskProgress.value[task.code]!))
  : overallProgress.value);
function progressText(value: { completed: number; total: number; percent: number }) {
  return `${value.completed}/${value.total} · ${formatPercentage(value.percent)}`;
}
/** 分项状态展示口径（2026-12-16 用户裁决）：主任务撤回时未终结分项统一显示已撤回；
 *  全部关联下级适用，与列表页使用同一规则。 */
function displayStatus(task: { status: string }) {
  return childDisplayStatus(record.value.id, task.status);
}
const sourceModules: Record<string, string> = { technical: 'technical', testing: 'testing', certificate: 'certificates', report: 'reports' };
function eventSourceRoute(event: { taskCodes: string[]; sourceId?: string }) {
  const module = sourceModules[event.taskCodes[0] || ''];
  return module && event.sourceId ? `/tasks/${module}/${encodeURIComponent(event.sourceId)}/view` : '';
}
function eventDescription(event: TaskHistoryEvent) {
  const name = event.taskName || record.value?.name || '';
  let subject = event.taskCodes.length ? t('timelineContent.subject', { name, types: event.taskCodes.map(code => label(code)).join(' / ') }) : name;
  if (event.sourceId) subject = t('timelineContent.source', { subject, id: event.sourceId });
  const withdrawalKey = event.action === 'withdraw' && !event.taskCodes.length ? (event.withdrawal?.scope === 'execution' ? 'executionWithdraw' : event.withdrawal?.source === 'opendata' ? 'platformWithdraw' : event.action) : event.action;
  let content = t(`timelineContent.${withdrawalKey}`, { actor: event.actor, subject });
  if (event.nextActor) {
    const actor = event.nextActor;
    if (event.action === 'create' || event.action === 'review' || event.action === 'resubmit') content += ' ' + t('timelineContent.waitReview', { actor });
    if (event.action === 'approve') content += ' ' + t('timelineContent.waitExecute', { actor });
    if (event.action === 'reject') content += ' ' + t('timelineContent.waitRevise', { actor });
  }
  return content;
}
const timeline = computed<TaskHistoryEvent[]>(() => {
  if (!record.value) return [];
  const events = record.value.history || [];
  const creation: TaskHistoryEvent = { id: 'creation', action: 'create', actor: record.value.creator, time: record.value.createdAt, taskCodes: [], taskName: record.value.name };
  return [...(!props.inferCreation || events.some(event => event.action === 'create') ? [] : [creation]), ...events].sort((a,b) => a.time.localeCompare(b.time));
});
</script>
<template>
  <section v-if="block === 'task'" class="detail-panel"><h2>{{ t('taskExecution.info') }}</h2><dl class="summary"><div v-for="key in (['id','name','priority','status','owner'] as const)" :key="key"><dt><AppFieldLabel class="app-field-label" :text="t(`projects.${key}`)" /></dt><dd>{{ key==='status' ? record.executionRework && status === 'active' ? t('taskWithdrawal.reworkStatus') : label(status) : key==='priority' ? label(record.priority) : record[key] || '- -' }}</dd></div><div><dt><AppFieldLabel class="app-field-label" :text="t('projects.approver')" /></dt><dd>{{ record.reviewer || '- -' }}</dd></div><div v-for="key in (['creator','createdAt','deadline','updater','updatedAt'] as const)" :key="key"><dt><AppFieldLabel class="app-field-label" :text="t(`projects.${key}`)" /></dt><dd>{{ record[key] || '- -' }}</dd></div><div class="description"><dt><AppFieldLabel class="app-field-label" :text="t('projects.taskCreate.description')" /></dt><dd>{{ record.description || '- -' }}</dd></div></dl></section>
  <section v-if="block === 'vehicles'" class="detail-panel"><h2>{{ t('taskExecution.vehicles') }}</h2><dl class="summary"><div v-for="key in (['brand','series','model'] as const)" :key="key"><dt><AppFieldLabel class="app-field-label" :text="t(`projects.${key}`)" /></dt><dd>{{ executed ? record[key] || '- -' : '- -' }}</dd></div></dl></section>
  <SubtaskInformation v-if="block === 'subtasks'" :project="record" />
  <section v-if="block === 'regulations'" class="detail-panel"><h2>{{ t('mainRegulations.title') }}</h2><dl class="summary">
    <div><dt><AppFieldLabel :text="t('mainRegulations.region')" /></dt><dd>{{ record.regulationRegion ? t(`templates.regions.${record.regulationRegion}`) : '- -' }}</dd></div>
    <div><dt><AppFieldLabel :text="t('mainRegulations.country')" /></dt><dd>{{ record.regulationCountry ? t(`templates.countries.${record.regulationCountry}`) : '- -' }}</dd></div>
    <div class="description"><dt><AppFieldLabel :text="t('mainRegulations.law')" /></dt><dd>{{ record.regulations?.join('、') || '- -' }}</dd></div>
  </dl></section>
  <section v-if="block === 'sections'" class="detail-panel"><h2>{{ t('executionDetail.subtaskInfo') }}</h2>
    <div v-if="!executed || !record.subTasks.length" class="empty-types"><AppFieldLabel class="app-field-label" :text="t('taskExecution.types')" /> <span>- -</span></div>
    <!-- 分项详情视图（2026-12-18 用户裁决）：区块内不再重复「分项信息」文本，列表独占整行；
         数据列表首列头保持「分项类型」，不渲染「配置项完成进度」总览行与进度条，仅展示当前分项任务类型的信息。
         主任务详情等其它调用方（不传 sectionCode）保持原「任务类型」标签与总览进度。 -->
    <div v-else-if="sectionCode" class="task-breakdown list-only">
      <div class="task-type-content">
        <div class="subtask-table-scroll"><table class="subtask-table"><thead><tr><th scope="col">{{ t('sections.sectionType') }}</th><th scope="col">{{ t('taskExecution.date') }}</th><th scope="col">{{ t('projects.executor') }}</th><th scope="col">{{ t('sectionExecution.reviewer') }}</th><th scope="col">{{ t('executionTable.template') }}</th><th scope="col">{{ t('executionProgress.configuration') }}</th><th scope="col">{{ t('executionProgress.status') }}</th></tr></thead><tbody>
          <tr v-for="task in visibleSubTasks" :key="task.code"><td>{{ label(task.code) }}</td><td>{{ task.target || '- -' }}</td><td>{{ task.executor || '- -' }}</td><td>{{ task.reviewer || '- -' }}</td><td>{{ task.code === 'vehicle' ? assignedTemplate(task.template) : '- -' }}</td><td><div class="field-progress"><a-progress :percent="taskProgress[task.code]!.percent / 100" :stroke-width="12" :show-text="false" :aria-label="`${label(task.code)} ${progressText(taskProgress[task.code]!)}`" /><span>{{ progressText(taskProgress[task.code]!) }}</span></div></td><td><AppStatusTag :role="statusRole(displayStatus(task), 'projects')" :label="isReturnedForRevision(record.id, task.status, task.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${displayStatus(task)}`)" /></td></tr>
        </tbody></table></div>
      </div>
    </div>
    <div v-else class="task-breakdown">
      <AppFieldLabel class="app-field-label task-type-label" :text="t('taskExecution.types')" />
      <div class="task-type-content">
        <div class="completion-overview"><span>{{ t('executionProgress.configuration') }} {{ progressText(scopedOverallProgress) }}</span><a-progress :percent="scopedOverallProgress.percent / 100" :stroke-width="12" :show-text="false" :aria-label="`${t('executionProgress.configuration')} ${progressText(scopedOverallProgress)}`" /></div>
        <div class="subtask-table-scroll"><table class="subtask-table"><thead><tr><th scope="col">{{ t('taskExecution.types') }}</th><th scope="col">{{ t('taskExecution.date') }}</th><th scope="col">{{ t('projects.executor') }}</th><th scope="col">{{ t('sectionExecution.reviewer') }}</th><th scope="col">{{ t('executionTable.template') }}</th><th scope="col">{{ t('executionProgress.configuration') }}</th><th scope="col">{{ t('executionProgress.status') }}</th></tr></thead><tbody>
          <tr v-for="task in visibleSubTasks" :key="task.code"><td>{{ label(task.code) }}</td><td>{{ task.target || '- -' }}</td><td>{{ task.executor || '- -' }}</td><td>{{ task.reviewer || '- -' }}</td><td>{{ task.code === 'vehicle' ? assignedTemplate(task.template) : '- -' }}</td><td><div class="field-progress"><a-progress :percent="taskProgress[task.code]!.percent / 100" :stroke-width="12" :show-text="false" :aria-label="`${label(task.code)} ${progressText(taskProgress[task.code]!)}`" /><span>{{ progressText(taskProgress[task.code]!) }}</span></div></td><td><AppStatusTag :role="statusRole(displayStatus(task), 'projects')" :label="isReturnedForRevision(record.id, task.status, task.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${displayStatus(task)}`)" /></td></tr>
        </tbody></table></div>
      </div>
    </div>
  </section>
  <section v-if="block === 'timeline'" class="detail-panel"><h2>{{ t('executionDetail.timeline') }}</h2><a-empty v-if="!timeline.length" /><a-timeline v-else class="processing-timeline"><a-timeline-item v-for="event in timeline" :key="event.id"><div class="timeline-heading"><strong>{{ event.action === 'withdraw' && !event.taskCodes.length ? t(event.withdrawal?.scope === 'execution' ? 'taskWithdrawal.executionAction' : event.withdrawal?.source === 'opendata' ? 'taskWithdrawal.platformAction' : 'executionDetail.events.withdraw') : t(`executionDetail.events.${event.action}`) }}</strong><a-space v-if="event.taskCodes.length" wrap><a-tag v-for="code in event.taskCodes" :key="code">{{ label(code) }}</a-tag></a-space><time>{{ event.time }}</time></div><p class="event-description">{{ eventDescription(event) }}</p><p v-if="event.vehicle">{{ t('timelineContent.vehicle', { brand: event.vehicle.brand || '- -', series: event.vehicle.series || '- -', model: event.vehicle.model || '- -' }) }}</p><p v-if="event.regulations">{{ t('mainRegulations.title') }}：{{ event.regulations.region ? t(`templates.regions.${event.regulations.region}`) : '- -' }} / {{ event.regulations.country ? t(`templates.countries.${event.regulations.country}`) : '- -' }} · {{ event.regulations.laws.filter(Boolean).join('、') || '- -' }}</p><p v-for="config in event.taskConfigs" :key="config.code">{{ t(config.code === 'vehicle' ? 'timelineContent.config' : 'timelineContent.sectionConfig', { type: label(config.code), date: config.target || '- -', template: config.template ? assignedTemplate(config.template) : '- -' }) }}</p><p v-if="showSourceReference && event.sourceId"><router-link class="event-source" v-if="eventSourceRoute(event)" :to="eventSourceRoute(event)">{{ event.sourceId }}</router-link><span v-else>{{ event.sourceId }}</span></p><p v-if="event.comment" class="event-comment"><template v-if="decisionLabels && (event.action === 'approve' || event.action === 'reject')"><AppFieldLabel context="detail" colon :text="decisionLabels[event.action]" /> {{ event.comment }}</template><template v-else-if="event.action === 'void'">{{ t('timelineContent.voidReason', { comment: event.comment }) }}</template><template v-else>{{ t('timelineContent.opinion', { comment: event.comment }) }}</template></p></a-timeline-item></a-timeline></section>
</template>
<style scoped>
.detail-panel{padding:var(--mt-ds-space-4);background:var(--app-surface);min-width:0}h2{display:flex;align-items:center;gap:var(--mt-ds-space-2);margin:0 0 var(--mt-ds-space-3);padding-bottom:var(--mt-ds-space-3);border-bottom:1px solid var(--app-divider);font-size:var(--mt-ds-font-title);font-weight:var(--mt-ds-weight-title)}.summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--mt-ds-space-4);margin:0}.summary>div{display:flex;align-items:baseline;line-height:var(--mt-ds-line-body);font-size:var(--mt-ds-font-body);gap:var(--mt-ds-space-2);min-width:0}.summary dt{flex-shrink:0}.summary dd{margin:0;overflow-wrap:anywhere}.description{grid-column:1/-1}.empty-types,.progress-summary{display:flex;align-items:center;flex-wrap:wrap;gap:var(--mt-ds-space-2);margin-top:var(--mt-ds-space-4)}.subtask-row{display:flex;align-items:center;flex-wrap:wrap;gap:var(--mt-ds-space-4);padding:var(--mt-ds-space-4) 0;border-bottom:1px solid var(--app-divider)}.subtask-row .summary{flex:1;grid-template-columns:repeat(2,minmax(0,1fr))}.timeline-heading{display:flex;align-items:center;flex-wrap:wrap;gap:var(--mt-ds-space-4)}time,.detail-panel p{color:var(--color-text-3)}.detail-panel .event-description{color:var(--color-text-1);line-height:var(--mt-ds-line-body);overflow-wrap:anywhere}.event-source{color:var(--app-color-primary);text-decoration:none}.event-source:hover{text-decoration:underline}.event-comment{white-space:pre-wrap;overflow-wrap:anywhere}@media(max-width:900px){.summary{grid-template-columns:repeat(2,minmax(0,1fr))}.subtask-row .summary{flex-basis:100%}}@media(max-width:600px){.summary,.subtask-row .summary{grid-template-columns:1fr}}


.summary dt,.summary dd{line-height:var(--mt-ds-line-body);font-size:var(--mt-ds-font-body)}
.summary dt :deep(.mt-field-label){vertical-align:baseline}

.task-breakdown{display:grid;grid-template-columns:max-content minmax(0,1fr);align-items:baseline;gap:var(--mt-ds-space-2);margin-top:var(--mt-ds-space-4)}.task-breakdown.list-only{grid-template-columns:minmax(0,1fr)}
.task-type-content{min-width:0}
.completion-overview{display:flex;align-items:center;gap:var(--mt-ds-space-6);min-height:var(--mt-ds-line-body);margin-bottom:var(--mt-ds-space-3)}
.completion-overview>span{flex-shrink:0;line-height:var(--mt-ds-line-body)}
.completion-overview :deep(.arco-progress){width:440px;max-width:60%;flex-shrink:1}
.subtask-table-scroll{overflow-x:auto}
.subtask-table{width:100%;min-width:1100px;table-layout:fixed;border-collapse:collapse}
.subtask-table th,.subtask-table td{text-align:left;font-weight:var(--mt-ds-weight-body);line-height:var(--mt-ds-line-body);padding:var(--mt-ds-space-3) var(--mt-ds-space-4);border-bottom:1px solid var(--app-divider);overflow-wrap:anywhere}
.field-progress{display:flex;flex-direction:column;gap:var(--mt-ds-space-2);min-width:0}.field-progress span{font-variant-numeric:tabular-nums;white-space:nowrap}
.subtask-table th{background:var(--app-table-header);color:var(--color-text-1)}
@media(max-width:768px){.task-breakdown{grid-template-columns:1fr}.completion-overview{flex-wrap:wrap;gap:var(--mt-ds-space-3)}.completion-overview :deep(.arco-progress){max-width:100%;width:100%}.subtask-table{min-width:1100px}}
:deep(.processing-timeline .arco-timeline-item:not(.arco-timeline-item-last)){padding-bottom:var(--mt-ds-space-6)}
</style>
