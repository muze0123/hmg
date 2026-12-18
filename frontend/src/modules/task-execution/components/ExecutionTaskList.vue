<script setup lang="ts">
import TaskExportDialog, { type TaskExportSource } from './TaskExportDialog.vue';
import { childDisplayStatus, childLocked } from '../../projects/data/suspension';
import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message, type TableColumnData } from '@arco-design/web-vue';
import { IconDownload, IconFilter, IconPlus, IconRefresh, IconSearch, IconSettings } from '@arco-design/web-vue/es/icon';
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
import { recordTaskEvent } from '../../projects/data/history';
import { useTaskCenterStore } from '../../task-center/stores/taskCenter';
interface Row {
  id: string; project: string; regulation: string; status: TaskStatus;
  name?: string; priority?: string; createdAt?: string; end?: string; actual?: string;
  assignments?: FillingAssignment[]; owner?: string; executedAt?: string; reviewer?: string; reviewedAt?: string;
  returnedFromReview?: boolean;
}
const props = defineProps<{ module: 'testing' | 'reports' | 'certificates' | 'technical'; rows: Row[]; exportSource?: (id: string) => TaskExportSource; withdrawTask?: (id: string, perspective: 'submitter' | 'approver') => boolean }>();
const { t } = useI18n();
const router = useRouter();
const taskCenter = useTaskCenterStore();
const filterOrder = ['id', 'name', 'regulation', 'priority', 'status', 'createdAt', 'end', 'actual', 'owner', 'executedAt', 'reviewer', 'reviewedAt'] as const;
type Key = typeof filterOrder[number];
const columnOrder: Key[] = ['regulation', 'id', 'name', 'priority', 'status', 'createdAt', 'end', 'actual', 'owner', 'executedAt', 'reviewer', 'reviewedAt'];
const dates: Key[] = ['createdAt', 'end', 'actual', 'executedAt', 'reviewedAt'];
const selects: Key[] = ['priority', 'status', 'owner', 'reviewer'];
const label = (key: Key) => t(`executionList.${key}`);
const defaultFilters = () => filterOrder.map(key => ({ key, visible: ['id', 'name', 'regulation', 'status'].includes(key), disabled: key === 'id' }));
const defaultColumns = () => columnOrder.map(key => ({ key, visible: !['owner', 'executedAt', 'reviewer', 'reviewedAt'].includes(key), disabled: key === 'regulation' }));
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
const sortKey = ref<Key>(), direction = ref<'ascend' | 'descend'>();
function search() { applied.value = { ...draft }; page.value = 1; }
function reset() { for (const key of filterOrder) delete draft[key]; applied.value = {}; page.value = 1; }
function changeFilters(items: ColumnSettingsItem[]) {
  filters.value = items;
  for (const item of items) if (!item.visible) { delete draft[item.key as Key]; delete applied.value[item.key as Key]; }
  page.value = 1;
}
function options(key: Key): string[] {
  if (key === 'status') return [...TASK_STATUSES];
  if (key === 'priority') return [...PRIORITY_CODES];
  return [...new Set(scopedRows.value.map(row => row[key] || '').filter(Boolean))];
}
function optionLabel(key: Key, value: string) { return key === 'status' ? t(`taskStatus.${value}`) : key === 'priority' ? t(`projects.${value}`) : value; }
function cell(row: Row, key: Key) { if (key === 'status') return t(`taskStatus.${childDisplayStatus(row.project, row.status)}`); return optionLabel(key, row[key] || '') || '—'; }
function compare(a: Row, b: Row, key: Key, order: string) {
  const x = key === 'status' ? childDisplayStatus(a.project, a.status) : a[key] || '', y = key === 'status' ? childDisplayStatus(b.project, b.status) : b[key] || '';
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
  const user = MOCK_CURRENT_USER.name;
  // 待处理 tab（2026-12-17 终版，口径「待我办理」，三分项 / 任务管理同源）：
  // ① 待处理且我可参与执行 → 去【执行】；② 已驳回且我可参与 → 去【编辑】返工；
  // ③ 审批中且当前用户=审批人 → 去【审批】。主任务闩锁行不纳入；
  // 待提交（草稿）、进行中（已提交 / 撤回返工）、历史已撤回及终态均不纳入待办。
  if (tab === 'pending') {
    if (childLocked(row.project, row.status)) return false;
    if (row.status === 'pending' || row.status === 'rejected') return canParticipate(row);
    if (row.status === 'reviewing') return isReviewer(row);
    return false;
  }
  // 已处理的（2026-12-17 收尾裁决·已办结口径）：仅已完成 / 已驳回 / 已撤回 / 已作废计入；
  // 进行中（含撤回返工）与审批中尚未产生处理结论，不计入。
  if (tab === 'handled') return ['completed', 'rejected', 'withdrawn', 'voided'].includes(row.status);
  if (tab === 'created') return row.owner === MOCK_CURRENT_USER.name || !!row.assignments?.some(group => assignmentIsMine(group, MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId));
  // 我参与的：可参与（执行人 / 协作分工）或审核人
  if (tab === 'participated') return canParticipate(row) || isReviewer(row);
  if (tab === 'cc') return false;
  return true;
}
const relationshipCounts = computed(() => Object.fromEntries(relationshipTabs.map(tab => [tab, props.rows.filter(row => matchesRelationship(row, tab)).length])));
const scopedRows = computed(() => props.rows.filter(row => matchesRelationship(row, activeRelationship.value)));
const results = computed(() => {
  const rows = scopedRows.value.filter(row => filterOrder.every(key => {
    const value = applied.value[key]; if (!value) return true;
    const text = key === 'status' ? childDisplayStatus(row.project, row.status) : row[key] || '';
    return dates.includes(key) ? text.slice(0, 10) === value : selects.includes(key) ? text === value : text.toLowerCase().includes(value.toLowerCase());
  }));
  return sortKey.value && direction.value ? [...rows].sort((a,b) => compare(a,b,sortKey.value!,direction.value!)) : rows;
});
watch(results, () => { page.value = 1; });
watch(activeRelationship, () => { page.value = 1; });
const visibleColumns = computed(() => columns.value.filter(item => item.visible));
const tableColumns = computed<TableColumnData[]>(() => [
  ...visibleColumns.value.map((item): TableColumnData => ({ title: label(item.key as Key), dataIndex: item.key, slotName: 'field', ellipsis: item.key !== 'id', width: item.key === 'name' ? 280 : 180, fixed: item.key === 'regulation' ? 'left' as const : undefined,
    sortable: { sortDirections: ['ascend', 'descend'] as ('ascend' | 'descend')[], sortOrder: sortKey.value === item.key ? direction.value : '', sorter: (a, b, extra) => compare(a as unknown as Row, b as unknown as Row, item.key as Key, extra.direction) } })),
  { title: t('sections.action'), slotName: 'actions', width: 170, fixed: 'right' },
]);
function sort(key: string, order: string) { sortKey.value = filterOrder.includes(key as Key) ? key as Key : undefined; direction.value = order === 'ascend' || order === 'descend' ? order : undefined; page.value = 1; }
function actions(row: Row) {
  // 主任务撤回闩锁：下级统一显示已撤回，仅保留详情，不渲染任何操作按钮。
  if (childLocked(row.project, row.status)) return [];
  if (['pending','submitting','active','rejected','withdrawn'].includes(row.status) && !canParticipate(row)) return [];
  if (row.status === 'active' && row.returnedFromReview) return ['edit'];
  if (row.status === 'pending' || row.status === 'active') return ['execute'];
  if (['submitting', 'rejected', 'withdrawn'].includes(row.status)) return ['edit'];
  // 审批中行按身份判定（2026-12-17 终版裁决）：撤回为执行人/提交人专属（含协作分工），审批为审批人专属；
  // 仅执行人→【详情】【撤回】；仅审批人→【详情】【审批】；执行人=审批人=当前用户（同一人）→【详情】【撤回】【审批】三键同显。
  if (row.status === 'reviewing') {
    const actions: string[] = [];
    if (canParticipate(row)) actions.push('withdraw');
    if (isReviewer(row)) actions.push('review');
    return actions;
  }
  return [];
}
const withdrawing = ref<Row>();
function open(row: Row, action: string) {
  if (action !== 'view' && childLocked(row.project, row.status)) return;
  if (action === 'withdraw') { withdrawing.value = row; return; }
  const mode = action;
  void router.push(`/tasks/${props.module}/${row.id}/${mode}`);
}
function withdraw() {
  const row = withdrawing.value;
  // 撤回为执行人/提交人专属（2026-12-17 终版裁决）：仅执行人（含协作分工）可撤回审批中任务，审批人不可代撤回。
  if (!row || childLocked(row.project, row.status) || row.status !== 'reviewing' || !canParticipate(row)) { Message.warning(t('taskWithdrawal.changed')); withdrawing.value = undefined; return; }
  if (props.withdrawTask) {
    try {
      if (!props.withdrawTask(row.id, 'submitter')) { Message.warning(t('taskWithdrawal.changed')); return; }
      withdrawing.value = undefined; Message.success(t('taskWithdrawal.childSuccess'));
    } catch { Message.error(t('vehicle.actionFailed')); }
    return;
  }
  row.status = 'active';
  row.returnedFromReview = true;
  recordTaskEvent(row.project, props.module === 'reports' ? 'report' : props.module === 'certificates' ? 'certificate' : props.module, 'withdraw', row.owner, '', row.id);
  withdrawing.value = undefined;
  Message.success(t('taskWithdrawal.success'));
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
      <div class="toolbar"><div class="toolbar-actions"><a-button v-if="module === 'certificates'" type="primary" @click="router.push('/tasks/certificates/new')"><template #icon><IconPlus /></template>{{ t('cert.new') }}</a-button><a-button class="app-btn-neutral" @click="requestExport"><template #icon><IconDownload /></template>{{ t('sections.export') }}</a-button></div>
        <div class="toolbar-settings">
          <!-- 视角切换已按 2026-12-17「身份共存」裁决移除：审批中行执行人→撤回、审批人→审批同时显示，不再切换视角。 -->
          <ColumnSettingsPopover v-model:visible="columnOpen" :items="columnItems" :default-items="columnDefaults" :title="t('sections.columns.settings')" :list-aria-label="t('sections.columns.settings')" :show-label="t('sections.filters.show')" :restore-label="t('sections.filters.restore')" @change="columns = $event"><a-tooltip :content="t('sections.columns.settings')"><a-button class="app-btn-neutral icon-button" :aria-label="t('sections.columns.settings')"><IconSettings /></a-button></a-tooltip></ColumnSettingsPopover>
        </div>
      </div>
      <a-table row-key="id" :columns="tableColumns" :data="results.slice((page-1)*pageSize,page*pageSize)" :pagination="false" :bordered="false" :scroll="{ x: visibleColumns.reduce((sum,item) => sum + (item.key === 'name' ? 280 : 180), 170) }" @sorter-change="sort">
        <template #field="{record,column}"><AppStatusTag v-if="column.dataIndex === 'status' || column.dataIndex === 'priority'" :role="column.dataIndex === 'status' ? statusRole(childDisplayStatus(record.project, record.status), 'tasks') : record.priority === 'urgent' ? 'danger' : record.priority === 'high' ? 'warning' : record.priority === 'medium' ? 'info' : 'neutral'" :label="cell(record, column.dataIndex)" /><span v-else class="execution-cell-text" :class="{'is-task-number':column.dataIndex==='id'}" :title="cell(record,column.dataIndex)">{{ cell(record,column.dataIndex) }}</span></template>
        <template #actions="{record}"><div class="row-actions"><button type="button" @click="open(record,'view')">{{ t('sections.view') }}</button><button v-for="action in actions(record)" :key="action" type="button" @click="open(record,action)">{{ t(`sections.${action}`) }}</button><TaskExportDialog v-if="exportSource && record.status === 'completed'" :source="exportSource(record.id)" inline /></div></template>
        <template #empty><a-empty :description="t(Object.values(applied).some(Boolean) ? 'executionList.noMatch' : 'executionList.empty')" /></template>
      </a-table>
      <AppPagination v-model:current="page" v-model:page-size="pageSize" :total="results.length" />
    </section>
    <ConfirmDialog :visible="!!withdrawing" :title="t('taskWithdrawal.childConfirm', { name: withdrawing?.name || withdrawing?.id })" :description="t('taskWithdrawal.childDescription')" @update:visible="!$event && (withdrawing = undefined)" @confirm="withdraw" />
    <ConfirmDialog v-model:visible="exportOpen" icon="info" :title="t('sections.exportNotice.title')" :description="[t('executionList.exportScope'), t('sections.exportNotice.line2')]" :ok-text="t('sections.exportNotice.confirm')" :ok-loading="exporting" :cancel-disabled="exporting" :dismissible="!exporting" @confirm="exportRows" />
  </div>
</template>
<style scoped>
.execution-cell-text.is-task-number { white-space:normal; overflow:visible; overflow-wrap:anywhere; word-break:normal; text-overflow:clip; line-height:22px; }
.execution-cell-text { display:block; min-width:0; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.execution-list { display: flex; flex-direction: column; gap: var(--mt-ds-space-3); min-width: 0; }
.relationship-tabs { flex: 0 0 100%; min-width: 0; width: 100%; }
.relationship-tabs :deep(.arco-tabs-content) { display: none; }
.panel { min-width: 0; padding: var(--mt-ds-space-4); border-radius: 2px; background: var(--app-surface); }
.list-panel { overflow: hidden; }
.toolbar { display:flex; align-items:center; justify-content:space-between; gap:var(--mt-ds-space-2); margin-bottom:var(--mt-ds-space-4); }
.toolbar-actions { display:flex; align-items:center; gap:var(--mt-ds-space-2); flex-wrap:wrap; min-width:0; }
.toolbar-settings { display:flex; align-items:center; gap:var(--mt-ds-space-2); flex-wrap:nowrap; }
.icon-button { display:inline-grid; flex:0 0 32px; width:32px; height:32px; padding:0; place-items:center; }
.execution-list .list-panel :deep(.arco-table-th) { height:50px; padding:0 12px; background:var(--app-table-header); font-weight:400; white-space:nowrap; }
.execution-list .list-panel :deep(.arco-table-td) { height:50px; padding:8px 12px; border-bottom:1px solid var(--app-divider); background:var(--app-surface); font-weight:400; white-space:nowrap; }
.row-actions { display:flex; gap:var(--mt-ds-space-3); }
.row-actions button { padding:0; border:0; background:transparent; color:var(--app-color-primary); font:inherit; font-weight:400; cursor:pointer; }
.row-actions button:hover { text-decoration:underline; }
.row-actions button:focus-visible { outline:2px solid var(--app-color-primary); outline-offset:2px; }
.row-actions button:disabled { color: var(--color-text-4); cursor: not-allowed; }
</style>
