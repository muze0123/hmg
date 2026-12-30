<script setup lang="ts">
import { completeTaskQuery } from '../../../app/practiceTasks';
import { useListReturn } from '../../../shared/useListReturn';
import { sectionRows, legalNeedsAttention, legalAction, sectionHasEditableFields, sectionCanFill, sectionBlockedReason } from '../data/sectionExecution';
import TechnicalReviewAction from './TechnicalReviewAction.vue';
import TaskExportDialog, { type TaskExportSource } from './TaskExportDialog.vue';
import { childDisplayStatus, childLocked, isReturnedForRevision } from '../../projects/data/suspension';
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message, type TableColumnData } from '@arco-design/web-vue';
import { IconDownload, IconFilter, IconRefresh, IconSearch, IconSettings } from '@arco-design/web-vue/es/icon';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import AppPagination from '../../../design/components/AppPagination.vue';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import ColumnSettingsPopover, { type ColumnSettingsItem } from '../../../shared/components/ColumnSettingsPopover.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import { TASK_STATUSES, type TaskStatus } from '../../../shared/taskLifecycle';
import { statusRole } from '../../../shared/status';
import { MOCK_CURRENT_USER, PRIORITY_CODES } from '../../projects/data/projects';
import { assignmentIsMine } from '../../vehicle/data/collaboration';
import type { FillingAssignment } from '../../vehicle/data/vehicle';
import { useTaskCenterStore } from '../../task-center/stores/taskCenter';
interface Row {
  id: string; project: string; regulation: string; status: TaskStatus;
  name?: string; priority?: string; createdAt?: string; end?: string; actual?: string;
  assignments?: FillingAssignment[]; owner?: string; executedAt?: string; reviewer?: string; reviewedAt?: string;
  returnedFromReview?: boolean; progress?: string; reviewSummary?: string;
}
const props = defineProps<{ module: 'testing' | 'reports' | 'certificates' | 'technical'; rows: Row[]; exportSource?: (id: string) => TaskExportSource; withdrawTask?: (id: string, perspective: 'submitter' | 'approver') => boolean }>();
const { t, locale } = useI18n();
const router = useRouter();
const route = useRoute();
const dimension = ref(route.query.dimension === 'legal' ? 'legal' : 'section');
async function selectDimension(value:string, focus=false) { dimension.value=value; if(focus){await nextTick();document.getElementById(`${props.module}-dimension-${value}`)?.focus();} }
const sourceRows = computed<Row[]>(() => dimension.value === 'section' ? sectionRows(props.module) : props.rows);
watch(dimension, value => { if(value==='section'){if(['submitting','reviewing','rejected'].includes(draft.status || ''))delete draft.status;if(['submitting','reviewing','rejected'].includes(applied.value.status || ''))delete applied.value.status;} columns.value = defaultColumns().map(item => ({...item,label:label(item.key)})); void router.replace({query:{...route.query, dimension:value}}); });
const taskCenter = useTaskCenterStore();
const filterOrder = ['id', 'name', 'regulation', 'priority', 'status', 'createdAt', 'end', 'actual', 'owner', 'executedAt', 'reviewer', 'reviewedAt'] as const;
type Key = typeof filterOrder[number] | 'progress';
const columnOrder: Key[] = ['regulation', 'id', 'name', 'priority', 'status', 'createdAt', 'end', 'actual', 'owner', 'executedAt', 'reviewer', 'reviewedAt'];
const dates: Key[] = ['createdAt', 'end', 'actual', 'executedAt', 'reviewedAt'];
const selects: Key[] = ['priority', 'status', 'owner', 'reviewer'];
const label = (key: Key) => key === 'progress' ? t('mergedExecution.progress') : t(`executionList.${key}`);
const defaultFilters = () => filterOrder.map(key => ({ key, visible: ['id', 'name', 'regulation', 'status'].includes(key), disabled: key === 'id' }));
const defaultColumns = () => (dimension.value === 'section' ? ['id','name','regulation','priority','status','progress','createdAt','end','actual','owner','executedAt','reviewer','reviewedAt'] as Key[] : columnOrder).map(key => ({ key, visible: !['owner', 'executedAt', 'reviewer', 'reviewedAt'].includes(key), disabled: key === (dimension.value === 'section' ? 'id' : 'regulation') }));
const filters = ref<ColumnSettingsItem[]>(defaultFilters().map(item => ({ ...item, label: label(item.key) })));
const columns = ref<ColumnSettingsItem[]>(defaultColumns().map(item => ({ ...item, label: label(item.key) })));
const filterItems = computed(() => filters.value.map(item => ({ ...item, label: label(item.key as Key) })));
const columnItems = computed(() => columns.value.map(item => ({ ...item, label: label(item.key as Key) })));
const filterDefaults = computed(() => defaultFilters().map(item => ({ ...item, label: label(item.key) })));
const columnDefaults = computed(() => defaultColumns().map(item => ({ ...item, label: label(item.key) })));
const filterOpen = ref(false), columnOpen = ref(false);
/** 审批中行的操作按身份共存（2026-12-17 用户全局裁决）：执行人（含协作分工）可撤回，审批人可审批，二者不互斥。 */
const draft = reactive<Partial<Record<Key, string>>>({});
const applied = ref<Partial<Record<Key, string>>>({});
const page = ref(1), pageSize = ref(20) /* 2026-12-16 用户裁决：默认 20 条/页 */;
const statusOrder:TaskStatus[]=['pending','active','submitting','reviewing','completed','rejected','withdrawn','voided'];
const sortKey = ref<Key>(), direction = ref<'ascend' | 'descend'>();
function search() { applied.value = { ...draft }; page.value = 1; completeTaskQuery('child', applied.value, results.value.length, activeRelationship.value, props.module, dimension.value==='section'); }
function reset() { for (const key of filterOrder) delete draft[key]; applied.value = {}; page.value = 1; }
function changeFilters(items: ColumnSettingsItem[]) {
  filters.value = items;
  for (const item of items) if (!item.visible) { delete draft[item.key as Key]; delete applied.value[item.key as Key]; }
  page.value = 1;
}
function options(key: Key): string[] {
  if (key === 'status') return dimension.value === 'section' ? statusOrder.filter(status => !['submitting','reviewing','rejected'].includes(status)) : [...statusOrder];
  if (key === 'priority') return [...PRIORITY_CODES];
  return [...new Set(scopedRows.value.map(row => (key === 'id' ? row.project : row[key]) || '').filter(Boolean))];
}
function optionLabel(key: Key, value: string) { return key === 'status' ? t(`taskStatus.${value}`) : key === 'priority' ? t(`projects.${value}`) : value; }
function regulations(row: Row) { return [...new Set(row.regulation.split('、').filter(Boolean))]; }
function cell(row: Row, key: Key) { if (key === 'status') return isReturnedForRevision(row.project, row.status, row.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${childDisplayStatus(row.project, row.status)}`); return optionLabel(key, (key === 'id' ? row.project : row[key]) || '') || '—'; }
function compare(a: Row, b: Row, key: Key, order: string) {
  if(key==='status'){const rank=(row:Row)=>statusOrder.indexOf(childDisplayStatus(row.project,row.status) as TaskStatus);return (rank(a)-rank(b))*(order==='descend'?-1:1);}
  if (key==='progress') { const ratio=(row:Row)=>Number.parseFloat(row.progress?.split('(')[1] || '0');return (ratio(a)-ratio(b))*(order==='descend'?-1:1); }
  const x = (key === 'id' ? a.project : a[key]) || '', y = (key === 'id' ? b.project : b[key]) || '';
  if (!x || !y) return x ? -1 : y ? 1 : 0;
  return x.localeCompare(y, undefined, { numeric: true }) * (order === 'descend' ? -1 : 1);
}
function canParticipate(row: Row): boolean { return row.owner === MOCK_CURRENT_USER.name || !!row.assignments?.some(group => assignmentIsMine(group,MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId)); }
/** 当前用户是否为该行审批人：历史数据可能存人名或账号 ID，两种口径都识别。 */
function isReviewer(row: Row): boolean { return row.reviewer === MOCK_CURRENT_USER.name || row.reviewer === MOCK_CURRENT_USER.accountId; }
/* 关系 tab 栏（2026-12-16 用户裁决）：全部 / 待处理的 / 已处理的 / 我发起的 / 我参与的 / 抄送我的，
   与任务管理 / 分项管理同语义。行集过滤由 tab 接管；提交人/审批人视角下拉只控制审批中行的操作。 */
const relationshipTabs = ['all', 'pending', 'handled', 'created', 'participated', 'cc'] as const;
type RelationshipTab = typeof relationshipTabs[number];
const activeRelationship = ref<RelationshipTab>('all');
function matchesRelationship(row: Row, tab: RelationshipTab): boolean {
  if (tab === 'pending') {
    if (childLocked(row.project,row.status) || ['completed','voided'].includes(childDisplayStatus(row.project,row.status))) return false;
    if (dimension.value==='section') return canParticipate(row) && sectionHasEditableFields(props.module,row.id);
    return legalNeedsAttention(props.module,row.id);
  }
  if (tab === 'handled') return (dimension.value==='legal'?['completed','voided']:['completed', 'withdrawn', 'voided']).includes(props.module === 'reports' ? childDisplayStatus(row.project,row.status) : row.status);
  if (tab === 'created') return row.owner === MOCK_CURRENT_USER.name || !!row.assignments?.some(group => assignmentIsMine(group, MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId));
  // 我参与的：可参与（执行人 / 协作分工）或审核人
  if (tab === 'participated') return canParticipate(row) || isReviewer(row);
  if (tab === 'cc') return false;
  return true;
}
const relationshipCounts = computed(() => Object.fromEntries(relationshipTabs.map(tab => [tab, sourceRows.value.filter(row => matchesRelationship(row, tab)).length])));
const scopedRows = computed(() => sourceRows.value.filter(row => matchesRelationship(row, activeRelationship.value)));
const results = computed(() => {
  const rows = scopedRows.value.filter(row => filterOrder.every(key => {
    const value = applied.value[key]; if (!value) return true;
    const text = key === 'status' ? childDisplayStatus(row.project, row.status) : (key === 'id' ? row.project : row[key]) || '';
    return dates.includes(key) ? text.slice(0, 10) === value : selects.includes(key) ? text === value : text.toLowerCase().includes(value.toLowerCase());
  }));
  return sortKey.value && direction.value ? [...rows].sort((a,b) => compare(a,b,sortKey.value!,direction.value!)) : rows;
});
watch(results, () => { page.value = 1; });
watch(activeRelationship, () => { page.value = 1; });
const visibleColumns = computed(() => columns.value.filter(item => item.visible));
const tableColumns = computed<TableColumnData[]>(() => [
  ...visibleColumns.value.map((item): TableColumnData => ({ title: label(item.key as Key), dataIndex: item.key, slotName: 'field', ellipsis: item.key !== 'id', width: item.key === 'name' ? 280 : 180, fixed: item.key === (dimension.value === 'section' ? 'id' : 'regulation') ? 'left' as const : undefined,
    sortable: { sortDirections: ['ascend', 'descend'] as ('ascend' | 'descend')[], sortOrder: sortKey.value === item.key ? direction.value : '', sorter: (a, b, extra) => compare(a as unknown as Row, b as unknown as Row, item.key as Key, extra.direction) } })),
  { title: t('sections.action'), slotName: 'actions', width: props.module === 'technical' && dimension.value === 'legal' ? (locale.value === 'en-US' ? 370 : 240) : 170, fixed: 'right' },
]);
function sort(key: string, order: string) { sortKey.value = ((filterOrder as readonly string[]).includes(key) || key === 'progress') ? key as Key : undefined; direction.value = order === 'ascend' || order === 'descend' ? order : undefined; page.value = 1; }
/** 分项【执行】禁用原因文案（2026-12-25 用户裁决：上游未通过也显示入口，禁用+气泡提示）。 */
function sectionDisabledTitle(module: 'technical' | 'testing' | 'reports' | 'certificates', id: string): string {
  const reason = sectionBlockedReason(module, id);
  if (!reason) return '';
  if(reason.kind==='upstream' && reason.problems?.length) return reason.problems.map(problem=>t(`mergedExecution.dependency.${problem.reason}`,{...problem,source:t(`templateEditor.${problem.field}`)})).join('；');
  if (reason.kind === 'upstream' && reason.sources?.length) return t('mergedExecution.sectionBlockedUpstream', { sources: reason.sources.map(source => source === 'vehicle' ? t('sections.vehicle') : t(`executionList.modules.${source}`)).join('、') });
  if (reason.kind === 'identity') return t('mergedExecution.sectionBlockedIdentity');
  if (reason.kind === 'paused') return t('mergedExecution.sectionBlockedPaused');
  if (reason.kind === 'closed') return t('mergedExecution.sectionBlockedClosed');
  return t('mergedExecution.sectionBlocked', { reason: t('mergedExecution.blocked') });
}
function actions(row: Row) {
  if (childLocked(row.project,row.status) || ['completed','voided'].includes(childDisplayStatus(row.project,row.status))) return [];
  if (dimension.value === 'section') return row.status!=='withdrawn' && canParticipate(row) ? ['execute'] : [];
  if (row.status === 'reviewing') return [...(canParticipate(row) ? ['withdraw'] : []), ...(isReviewer(row) ? ['review'] : [])];
  return canParticipate(row) ? ['submit'] : [];
}
const withdrawing = ref<Row>();
function open(row: Row, action: string) {
  if (action !== 'view' && childLocked(row.project, row.status) && !(props.module === 'reports' && action === 'edit' && childDisplayStatus(row.project,row.status) === 'rejected')) return;
  if (action === 'withdraw') { withdrawing.value = row; return; }
  void router.push({path:`/tasks/${props.module}/${row.id}/${action}`,query:{scope:dimension.value,dimension:dimension.value}});
}
function withdraw() {
  const row = withdrawing.value;
  // 撤回为执行人/提交人专属（2026-12-17 终版裁决）：仅执行人（含协作分工）可撤回审批中任务，审批人不可代撤回。
  if (!row || childLocked(row.project, row.status) || row.status !== 'reviewing' || !canParticipate(row)) { Message.warning(t('taskWithdrawal.changed')); withdrawing.value = undefined; return; }
  try { legalAction(props.module,row.id,'withdraw'); withdrawing.value=undefined; Message.success(t('taskWithdrawal.submissionSuccess')); }
  catch (error) { Message.error(error instanceof Error ? error.message : t('vehicle.actionFailed')); }
}

const exportOpen = ref(false), exporting = ref(false);
function requestExport() { if (!results.value.length) { Message.info(t('executionList.exportEmpty')); return; } exportOpen.value = true; }
async function exportRows() {
  if (exporting.value) return;
  exporting.value = true;
  try {
    // Typed local fixtures; no server export API is contracted yet.
    const { default: ExcelJS } = await import('exceljs');
    const book = new ExcelJS.Workbook();
    const title = t(`executionList.modules.${props.module}`);
    const sheet = book.addWorksheet(title);
    sheet.addRow(visibleColumns.value.map(item => label(item.key as Key)));
    sheet.columns = visibleColumns.value.map(() => ({ width: 24 }));
    for (const row of results.value) sheet.addRow(visibleColumns.value.map(item => cell(row, item.key as Key)));
    const blob = new Blob([await book.xlsx.writeBuffer() as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const now = new Date();
    taskCenter.addDownloadTask({ id: `dl-${crypto.randomUUID()}`, module: props.module, fileStamp: now.toISOString().replace(/\D/g, '').slice(0,14), operator: MOCK_CURRENT_USER.name, time: now.toLocaleString('sv-SE'), status: 'success', progress: 100, fileUrl: URL.createObjectURL(blob), fileName: `${title}_${now.toLocaleDateString('en-CA')}.xlsx` });
    exportOpen.value = false; Message.success(t('executionList.exportSuccess')); taskCenter.open('download');
  } catch { Message.error(t('sections.exportFailed')); } finally { exporting.value = false; }
}
useListReturn(page, pageSize, () => results.value.length, { dimension, activeRelationship, draft, applied, sortKey, direction, filters, columns });
</script>
<template>
  <div class="execution-list">
    <form class="panel app-filter-strip" @submit.prevent="search">
      <a-tabs v-model:active-key="activeRelationship" class="relationship-tabs"><a-tab-pane v-for="tab in relationshipTabs" :key="tab" :title="`${t(`projectRelations.${tab}`)} (${relationshipCounts[tab]})`" /></a-tabs>
      <div v-for="item in filterItems.filter(item => item.visible)" :key="item.key" class="app-filter-unit">
        <AppFieldLabel as="label" :for="`${module}-${item.key}`" context="filter" :text="item.label" />
        <a-select v-if="selects.includes(item.key as Key)" :id="`${module}-${item.key}`" v-model="draft[item.key as Key]" class="app-filter-control" :aria-label="item.label" allow-clear :placeholder="t('sections.all')"><a-option v-for="value in options(item.key as Key)" :key="value" :value="value">{{ optionLabel(item.key as Key, value) }}</a-option></a-select>
        <a-date-picker v-else-if="dates.includes(item.key as Key)" :id="`${module}-${item.key}`" v-model="draft[item.key as Key]" class="app-filter-control" value-format="YYYY-MM-DD" :aria-label="item.label" allow-clear />
        <a-input v-else v-model="draft[item.key as Key]" class="app-filter-control" :input-attrs="{ id: `${module}-${item.key}`, 'aria-label': item.label }" :placeholder="t('sections.enter')" allow-clear />
      </div>
      <div class="app-filter-actions">
        <a-button type="primary" html-type="submit"><template #icon><IconSearch /></template>{{ t('designSystem.search') }}</a-button>
        <a-button class="app-btn-neutral" @click="reset"><template #icon><IconRefresh /></template>{{ t('designSystem.reset') }}</a-button>
        <ColumnSettingsPopover v-model:visible="filterOpen" :items="filterItems" :default-items="filterDefaults" :title="t('sections.filters.settings')" :list-aria-label="t('sections.filters.settings')" :show-label="t('sections.filters.show')" :restore-label="t('sections.filters.restore')" @change="changeFilters"><a-tooltip :content="t('sections.filters.settings')"><a-button class="app-btn-neutral icon-button" :aria-label="t('sections.filters.settings')"><IconFilter /></a-button></a-tooltip></ColumnSettingsPopover>
      </div>
    </form>
    <section class="panel list-panel" :aria-label="t(`executionList.modules.${module}`)">
      <div class="toolbar"><div class="dimension-tabs" role="tablist" :aria-label="t(`executionList.modules.${module}`)"><button v-for="tab in ['section','legal']" :id="`${module}-dimension-${tab}`" :key="tab" class="dimension-tab" type="button" role="tab" :aria-selected="dimension===tab" :tabindex="dimension===tab?0:-1" :aria-controls="`${module}-dimension-panel`" @click="selectDimension(tab)" @keydown.left.prevent="selectDimension(dimension==='section'?'legal':'section',true)" @keydown.right.prevent="selectDimension(dimension==='section'?'legal':'section',true)" @keydown.home.prevent="selectDimension('section',true)" @keydown.end.prevent="selectDimension('legal',true)">{{ t(tab==='section'?'mergedExecution.sectionTab':'mergedExecution.legalTab') }}</button></div>
        <div class="toolbar-settings"><a-button class="app-btn-neutral" @click="requestExport"><template #icon><IconDownload /></template>{{ t('sections.export') }}</a-button>
          <!-- 视角切换已按 2026-12-17「身份共存」裁决移除：审批中行执行人→撤回、审批人→审批同时显示，不再切换视角。 -->
          <ColumnSettingsPopover v-model:visible="columnOpen" :items="columnItems" :default-items="columnDefaults" :title="t('sections.columns.settings')" :list-aria-label="t('sections.columns.settings')" :show-label="t('sections.filters.show')" :restore-label="t('sections.filters.restore')" @change="columns = $event"><a-tooltip :content="t('sections.columns.settings')"><a-button class="app-btn-neutral icon-button" :aria-label="t('sections.columns.settings')"><IconSettings /></a-button></a-tooltip></ColumnSettingsPopover>
        </div>
      </div>
      <div :id="`${module}-dimension-panel`" role="tabpanel" :aria-labelledby="`${module}-dimension-${dimension}`">
      <a-table row-key="id" :columns="tableColumns" :data="results.slice((page-1)*pageSize,page*pageSize)" :pagination="false" :bordered="false" :scroll="{ x: visibleColumns.reduce((sum,item) => sum + (item.key === 'name' ? 280 : 180), 170) }" @sorter-change="sort">
        <template #field="{record,column}"><AppStatusTag v-if="column.dataIndex === 'status' || column.dataIndex === 'priority'" :role="column.dataIndex === 'status' ? statusRole(childDisplayStatus(record.project, record.status), 'tasks') : record.priority === 'urgent' ? 'danger' : record.priority === 'high' ? 'warning' : record.priority === 'medium' ? 'info' : 'neutral'" :label="cell(record, column.dataIndex)" /><span v-else-if="column.dataIndex==='regulation' && regulations(record).length>1" class="regulation-summary"><span>{{ regulations(record)[0] }}</span><a-tooltip><template #content><div v-for="law in regulations(record)" :key="law">{{ law }}</div></template><a-tag class="regulation-count" size="small" tabindex="0" :aria-label="cell(record,'regulation')">+{{ regulations(record).length }}</a-tag></a-tooltip></span><span v-else class="execution-cell-text" :class="{'is-task-number':column.dataIndex==='id'}" :title="cell(record,column.dataIndex)">{{ cell(record,column.dataIndex) }}</span></template>
        <template #actions="{record}"><div class="row-actions"><button type="button" @click="open(record,'view')">{{ t('sections.view') }}</button><button v-for="action in actions(record)" :key="action" type="button" :disabled="dimension==='section' && action==='execute' && !!sectionBlockedReason(module,record.id)" :title="(dimension==='section' && action==='execute' && sectionBlockedReason(module,record.id))?sectionDisabledTitle(module,record.id):undefined" @click="open(record,action)">{{ action === 'submit' ? t('vehicle.submit') : t(`sections.${action}`) }}</button>
          <TechnicalReviewAction v-if="module==='technical' && dimension==='legal' && !childLocked(record.project,record.status) && record.status!=='voided'" :task-id="record.id" inline />
          <TaskExportDialog v-if="dimension === 'legal' && exportSource && record.status === 'completed' && !childLocked(record.project, record.status) && childDisplayStatus(record.project,record.status)==='completed'" :source="exportSource(record.id)" inline /></div></template>
        <template #empty><a-empty :description="Object.values(applied).some(Boolean) ? t('designSystem.listNoMatch') : t('designSystem.listEmpty')" /></template>
      </a-table>
      <AppPagination v-model:current="page" v-model:page-size="pageSize" :total="results.length" />
      </div>
    </section>
    <ConfirmDialog :visible="!!withdrawing" :ok-text="t('taskWithdrawal.submissionAction')" :title="t('taskWithdrawal.submissionConfirm', { name: withdrawing?.name || withdrawing?.id })" :description="t('taskWithdrawal.childDescription')" @update:visible="!$event && (withdrawing = undefined)" @confirm="withdraw" />
    <ConfirmDialog v-model:visible="exportOpen" icon="info" :title="t('sections.exportNotice.title')" :description="[t('executionList.exportScope'), t('sections.exportNotice.line2')]" :ok-text="t('sections.exportNotice.confirm')" :ok-loading="exporting" :cancel-disabled="exporting" :dismissible="!exporting" @confirm="exportRows" />
  </div>
</template>
<style scoped>
.regulation-summary { display:inline-flex; align-items:center; gap:var(--mt-ds-space-2); white-space:nowrap; }
.regulation-count { flex-shrink:0; font-weight:var(--mt-ds-weight-body); cursor:default; }
.regulation-count:focus-visible { outline:2px solid var(--app-accent); outline-offset:2px; }
.execution-cell-text.is-task-number { white-space:normal; overflow:visible; overflow-wrap:anywhere; word-break:normal; text-overflow:clip; line-height:22px; }
.execution-cell-text { display:block; min-width:0; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.execution-list { display: flex; flex-direction: column; gap: var(--mt-ds-space-3); min-width: 0; }
.dimension-tabs { display:inline-flex; flex-shrink:0; align-items:center; height:var(--mt-ds-control-height); box-sizing:border-box; border:1px solid var(--app-control-border); border-radius:var(--mt-ds-control-radius); background:var(--app-surface); }
.dimension-tab { position:relative; display:inline-flex; justify-content:center; align-items:center; min-width:112px; height:var(--mt-ds-control-height); box-sizing:border-box; margin:-1px 0 -1px -1px; padding:0 var(--mt-ds-space-4); border:1px solid transparent; border-radius:var(--mt-ds-control-radius); background:transparent; color:var(--color-text-2); font:inherit; font-weight:400; white-space:nowrap; cursor:pointer; }
.dimension-tab + .dimension-tab { border-left-color:var(--app-control-border); }
.dimension-tab:last-child { margin-right:-1px; }
.dimension-tab:hover { color:rgb(var(--primary-5)); }
.dimension-tab[aria-selected='true'], .dimension-tab[aria-selected='true']:hover { z-index:1; border-color:var(--app-color-primary); background:var(--app-primary-light-bg); color:var(--app-color-primary); font-weight:500; }
.dimension-tab:focus-visible { z-index:2; outline:2px solid var(--app-color-primary); outline-offset:2px; }
.relationship-tabs { flex: 0 0 100%; min-width: 0; width: 100%; }
.relationship-tabs :deep(.arco-tabs-content) { display: none; }
.panel { min-width: 0; padding: var(--mt-ds-space-4); border-radius: 2px; background: var(--app-surface); }
.list-panel { overflow: hidden; }
.toolbar { display:flex; align-items:center; justify-content:space-between; gap:var(--mt-ds-space-2); margin-bottom:var(--mt-ds-space-4); }
.toolbar-settings { display:flex; align-items:center; gap:var(--mt-ds-space-2); flex-wrap:nowrap; }
.icon-button { display:inline-grid; flex:0 0 32px; width:32px; height:32px; padding:0; place-items:center; }
.execution-list .list-panel :deep(.arco-table-th) { height:50px; padding:0 12px; background:var(--app-table-header); font-weight:400; white-space:nowrap; }
.execution-list .list-panel :deep(.arco-table-td) { height:50px; padding:8px 12px; border-bottom:1px solid var(--app-divider); background:var(--app-surface); font-weight:400; white-space:nowrap; }
.row-actions { display:flex; align-items:center; gap:var(--mt-ds-space-3); }
.row-actions button { padding:0; border:0; background:transparent; color:var(--app-color-primary); font:inherit; font-weight:400; cursor:pointer; }
.row-actions button:hover { text-decoration:underline; }
.row-actions button:focus-visible { outline:2px solid var(--app-color-primary); outline-offset:2px; }
.row-actions button:disabled { color: var(--color-text-4); cursor: not-allowed; }
</style>
