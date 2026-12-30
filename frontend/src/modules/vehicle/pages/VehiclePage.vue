<script setup lang="ts">
import { completeTaskQuery } from '../../../app/practiceTasks';
import { flushWorkspace } from '../../../app/localWorkspace';
import { executionActions } from '../../../shared/detailActions';
import { appendReview, currentRejectionReason } from '../../../shared/executionDependencies';
import RejectionNotice from '../../../shared/components/RejectionNotice.vue';
import TaskPauseNotice from '../../projects/components/TaskPauseNotice.vue';
import { childLocked, childDisplayStatus, isReturnedForRevision } from '../../projects/data/suspension';
import { collaborationReady, assignmentIsMine } from '../data/collaboration';
import VehicleTimeline from '../components/VehicleTimeline.vue';
import VehicleValues from '../components/VehicleValues.vue';
import TaskInformationSection from '../../task-execution/components/TaskInformationSection.vue';
import { vehicleRecords, type Vehicle } from '../data/vehicle';
import { commitVehicleTask, syncConfiguredVehicles } from '../data/execution';
import { TASK_STATUSES, type TaskStatus } from '../../../shared/taskLifecycle';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import { IconSearch, IconRefresh, IconFilter, IconSettings, IconDownload } from '@arco-design/web-vue/es/icon';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import AppPagination from '../../../design/components/AppPagination.vue';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import TaskExportDialog from '../../task-execution/components/TaskExportDialog.vue';
import { localWordExportSource } from '../../task-execution/utils/localWordExport';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import { statusRole } from '../../../shared/status';
import ColumnSettingsPopover, { type ColumnSettingsItem } from '../../../shared/components/ColumnSettingsPopover.vue';
import { useProjectLabels } from '../../projects/labels';
import { MOCK_CURRENT_USER, projects, PRIORITY_CODES, type TaskPriority } from '../../projects/data/projects';
import { useTaskCenterStore } from '../../task-center/stores/taskCenter';
import ExcelJS from 'exceljs';
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message, type TableColumnData } from '@arco-design/web-vue';
const { t } = useI18n();
const projectLabel = useProjectLabels();
const priorityRoles = { urgent: 'danger', high: 'warning', medium: 'info', low: 'neutral' } as const;
const route = useRoute();
const router = useRouter();
syncConfiguredVehicles();
const records = computed(() => vehicleRecords.value.filter(record => record.sectionExecutionSubmitted !== false));
const FIELD_KEYS = ['id', 'name', 'priority', 'status', 'createdAt', 'end', 'actual', 'executor', 'executedAt', 'reviewer', 'reviewedAt'] as const;
type FieldKey = typeof FIELD_KEYS[number];
const DATE_KEYS: readonly FieldKey[] = ['createdAt', 'end', 'actual', 'executedAt', 'reviewedAt'];
const SELECT_KEYS: readonly FieldKey[] = ['priority', 'status', 'executor', 'reviewer'];
const filterDraft = reactive<Partial<Record<FieldKey, string>>>({});
const applied = ref<Partial<Record<FieldKey, string>>>({});
const defaultFilters = FIELD_KEYS.map(key => ({ key, visible: ['id', 'name', 'status'].includes(key), disabled: key === 'id' }));
const defaultColumns = FIELD_KEYS.map(key => ({ key, visible: !['executor', 'executedAt', 'reviewer', 'reviewedAt'].includes(key), disabled: key === 'id' }));
const filterSettings = ref(defaultFilters.map(item => ({ ...item })));
const columnSettings = ref(defaultColumns.map(item => ({ ...item })));
const filterSettingsOpen = ref(false);
const columnSettingsOpen = ref(false);
const visibleFilters = computed(() => filterSettings.value.filter(item => item.visible).map(item => item.key));
const visibleColumnsKeys = computed(() => columnSettings.value.filter(item => item.visible).map(item => item.key));
const settingsItems = (items: typeof defaultFilters): ColumnSettingsItem[] => items.map(item => ({ ...item, label: t(`vehicle.${item.key}`) }));
function changeFilters(items: ColumnSettingsItem[]) {
  filterSettings.value = items.map(item => ({ key: item.key as FieldKey, visible: item.visible, disabled: item.key === 'id' }));
  for (const key of FIELD_KEYS) if (!visibleFilters.value.includes(key)) { delete filterDraft[key]; delete applied.value[key]; }
}
function changeColumns(items: ColumnSettingsItem[]) {
  columnSettings.value = items.map(item => ({ key: item.key as FieldKey, visible: item.visible, disabled: item.key === 'id' }));
}
function filterOptions(key: FieldKey): string[] {
  if (key === 'status') return [...TASK_STATUSES];
  if (key === 'priority') return [...PRIORITY_CODES];
  return [...new Set(records.value.map(row => String((key === 'id' ? row.projectId : row[key]) ?? '')).filter(Boolean))];
}
function optionLabel(key: FieldKey, value: string) { return key === 'status' ? t(`taskStatus.${value}`) : key === 'priority' ? projectLabel(value) : value; }
function cellText(row: Vehicle, key: FieldKey) { if (key === 'status') return isReturnedForRevision(row.projectId || '', row.status, row.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${childDisplayStatus(row.projectId || '', row.status)}`); const value = String((key === 'id' ? row.projectId : row[key]) ?? ''); return value ? optionLabel(key, value) : '—'; }
function applyFilters() { applied.value = { ...filterDraft }; page.value = 1; completeTaskQuery('child', applied.value, rows.value.length, activeRelationship.value, 'vehicle'); }
function resetFilters() { for (const key of FIELD_KEYS) delete filterDraft[key]; applied.value = {}; page.value = 1; }
const hasApplied = computed(() => Object.values(applied.value).some(Boolean));
/** 审批中行的操作按身份共存（2026-12-17 用户全局裁决）：当前用户=审批人时【详情】【撤回】【审批】三键同显。 */
function canParticipate(row: Vehicle): boolean { return [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(row.executor) || !!row.assignments?.some(group => assignmentIsMine(group,MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId)); }
function rowActions(row: Vehicle) {
  if (childDisplayStatus(row.projectId || '', row.status) === 'rejected') return ['edit'];
  return executionActions(childDisplayStatus(row.projectId || '',row.status), { locked: childLocked(row.projectId || '', row.status), participant: canParticipate(row), reviewer: row.reviewer === MOCK_CURRENT_USER.name || row.reviewer === MOCK_CURRENT_USER.accountId, returnedFromReview: row.returnedFromReview });
}
const withdrawTarget = ref<Vehicle>();
function performAction(row: Vehicle, action: string) { if (childLocked(row.projectId || '', row.status) && !(action === 'edit' && childDisplayStatus(row.projectId || '', row.status) === 'rejected')) return; if (action === 'withdraw') withdrawTarget.value = row; else if (action) go(row, action); }
function withdraw() {
  const row = withdrawTarget.value;
  if (!row || !rowActions(row).includes('withdraw')) return;
  try {
    commitVehicleTask({ ...JSON.parse(JSON.stringify(row)), status: 'active', returnedFromReview: true }, 'withdraw');
    if (draft.value?.id === row.id) { draft.value = JSON.parse(JSON.stringify(current.value)); dirty.value = false; }
    withdrawTarget.value = undefined; Message.success(t('taskWithdrawal.submissionSuccess'));
  } catch { Message.error(t('vehicle.actionFailed')); }
}
const taskCenter = useTaskCenterStore();
const exportOpen = ref(false);
const exporting = ref(false);
function requestExport() { if (!rows.value.length) { Message.info(t('vehicle.exportEmpty')); return; } exportOpen.value = true; }
// XLSX generation and download registration are local until a server export contract exists.
async function confirmExport() {
  if (exporting.value) return;
  exporting.value = true;
  try {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(t('vehicle.title'));
    const keys = [...visibleColumnsKeys.value];
    sheet.columns = keys.map(key => ({ header: t(`vehicle.${key}`), key, width: 24 }));
    for (const row of rows.value) sheet.addRow(keys.map(key => cellText(row, key)));
    const blob = new Blob([await workbook.xlsx.writeBuffer() as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const now = new Date();
    taskCenter.addDownloadTask({ id: `vehicle-${now.getTime()}`, module: 'vehicle', fileStamp: String(now.getTime()), operator: MOCK_CURRENT_USER.name, time: now.toLocaleString('sv-SE'), status: 'success', fileUrl: URL.createObjectURL(blob), fileName: `${t('vehicle.title')}_${now.toISOString().slice(0, 10)}.xlsx` });
    exportOpen.value = false; taskCenter.open('download'); Message.success(t('sections.exportCreated'));
  } catch { Message.error(t('sections.exportFailed')); } finally { exporting.value = false; }
}
const current = computed(() => records.value.find(r => r.id === route.params.id));
const draft = ref<Vehicle>();
const dirty = ref(false);
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value && !valuesRef.value?.overlayDirty) return;
  event.preventDefault();
  event.returnValue = '';
}
window.addEventListener('beforeunload', beforeUnload);
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload));
const valuesRef = ref<InstanceType<typeof VehicleValues>>();
const saving = ref(false);
const opinion = ref('');
const approvalResult = ref<'completed' | 'rejected'>();
const approvalError = ref(false);
const approvalLabel = computed(() => t(approvalResult.value === 'completed' ? 'vehicleApproval.opinion' : 'vehicleApproval.reason'));
function closeApproval() {
  if (saving.value) return;
  approvalResult.value = undefined; opinion.value = ''; approvalError.value = false;
}

const isCoordinator = computed(() => [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(draft.value?.executor || ''));
const canFill = computed(() => draft.value?.sectionExecutionSubmitted !== false && !childLocked(draft.value?.projectId || '', draft.value?.status || '') &&  !!draft.value?.templateSnapshot && (isCoordinator.value || draft.value.assignments?.some(group => assignmentIsMine(group,MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId)))
  && ['pending', 'submitting', 'active', 'rejected'].includes(draft.value.status)
  && ['execute', 'edit'].includes(String(route.params.mode)));
const readonly = computed(() => !canFill.value);
/** 审批操作（2026-12-18 与主任务对齐：不限进入方式）：车型配置记录审批中且当前用户为该记录审批人即渲染，
 *  经【详情】(view) 与经列表【审批】(mode=review) 进入操作一致；防直达链接越权（reviewer 校验）。 */
const canReview = computed(() => !childLocked(draft.value?.projectId || '', draft.value?.status || '') &&  draft.value?.status === 'reviewing' && ((current.value || draft.value)?.reviewer === MOCK_CURRENT_USER.name || (current.value || draft.value)?.reviewer === MOCK_CURRENT_USER.accountId));
const basicFields = ['id', 'name', 'priority', 'status', 'mainStatus', 'brand', 'series', 'model', 'end', 'executor', 'reviewer', 'template', 'version', 'region', 'country', 'type'] as const;
function basicText(key: typeof basicFields[number]) {
  if (!draft.value) return '—';
  if (key === 'id') return draft.value.projectId || '—';
  if (key === 'mainStatus') return t(`taskStatus.${projects.value.find(parent=>parent.id===draft.value?.projectId)?.status || draft.value.sourceProject?.status || draft.value.status}`);
  if (key === 'template') return draft.value.templateSnapshot?.name || draft.value.template || '—';
  if (key === 'priority') return projectLabel(draft.value.priority);
  if (key === 'status') return isReturnedForRevision(draft.value.projectId || '', draft.value.status, draft.value.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${childDisplayStatus(draft.value.projectId || '', draft.value.status)}`);
  if (key === 'brand' || key === 'series' || key === 'model') return draft.value[key] || '—';
  if (['region', 'country', 'type'].includes(key)) {
    const value = draft.value[key as 'region' | 'country' | 'type'];
    const namespace = key === 'region' ? 'regions' : key === 'country' ? 'countries' : 'vehicleTypes';
    // Template enum keys share the dictionary used by template configuration.
    if (namespace === 'regions') return t(`templates.regions.${value}`);
    if (namespace === 'countries') return t(`templates.countries.${value}`);
    return t(`templates.vehicleTypes.${value}`);
  }
  return String(draft.value[key] || '—');
}
type SortDirection = '' | 'ascend' | 'descend';
const sortField = ref<FieldKey | ''>('');
const sortDirection = ref<SortDirection>('');
function compareRows(a: Vehicle, b: Vehicle, key: FieldKey, direction: SortDirection): number {
  const x = String((key === 'id' ? a.projectId : a[key]) ?? '');
  const y = String((key === 'id' ? b.projectId : b[key]) ?? '');
  // Missing dates remain last in either direction; enums follow their business order.
  if (!x && y) return 1;
  if (x && !y) return -1;
  const result = key === 'status' ? TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status)
    : key === 'priority' ? PRIORITY_CODES.indexOf(b.priority) - PRIORITY_CODES.indexOf(a.priority)
    : x.localeCompare(y, undefined, { numeric: true });
  return direction === 'descend' ? -result : result;
}
function handleSort(dataIndex: unknown, direction: unknown) {
  if (typeof dataIndex !== 'string' || !FIELD_KEYS.includes(dataIndex as FieldKey)) return;
  sortDirection.value = direction === 'ascend' || direction === 'descend' ? direction : '';
  sortField.value = sortDirection.value ? dataIndex as FieldKey : '';
  page.value = 1;
}
/* 关系 tab 栏（2026-12-16 用户裁决）：与任务管理 / 分项管理 / 任务执行其他 4 模块同语义。
   行集过滤由 tab 接管；提交人/审批人视角只控制审批中行的操作。 */
const relationshipTabs = ['all', 'pending', 'handled', 'created', 'participated', 'cc'] as const;
type RelationshipTab = typeof relationshipTabs[number];
const activeRelationship = ref<RelationshipTab>('all');
function matchesRelationship(row: Vehicle, tab: RelationshipTab): boolean {
  const user = MOCK_CURRENT_USER.name;
  // 待处理 tab（2026-12-21 终版，「待我办理」口径，与任务管理 / 分项管理同源）：
  // ① 待处理且我可参与执行 → 去【执行】；② 待提交且我可参与 → 去【编辑】续填并提交；
  // ③ 已驳回且我可参与 → 去【编辑】返工；④ 审批中且当前用户=审批人 → 去【审批】。
  // 主任务闩锁行、进行中（已提交 / 撤回返工）、历史已撤回及终态均不纳入待办。
  if (tab === 'pending') {
    const status = childDisplayStatus(row.projectId || '', row.status);
    if (status === 'rejected') return true;
    if (['completed','withdrawn','voided'].includes(status)) return false;
    if (childLocked(row.projectId || '', row.status)) return false;
    if (row.status === 'pending' || row.status === 'submitting' || row.status === 'rejected') return canParticipate(row);
    if (row.status === 'reviewing') return row.reviewer === user;
    return false;
  }
  // 已处理的（2026-12-21 终版·已办结口径，已驳回归入「待处理的」）：仅已完成 / 已撤回 / 已作废计入；
  // 已驳回需返工重新提交，尚未办结，不计入。
  if (tab === 'handled') return ['completed', 'withdrawn', 'voided'].includes(childDisplayStatus(row.projectId || '', row.status));
  if (tab === 'created') return row.executor === user;
  // 我参与的：可参与（执行人 / 协作分工）或审核人
  if (tab === 'participated') return canParticipate(row) || row.reviewer === user;
  if (tab === 'cc') return false;
  return true;
}
const relationshipCounts = computed(() => Object.fromEntries(relationshipTabs.map(tab => [tab, records.value.filter(row => matchesRelationship(row, tab)).length])));
watch(activeRelationship, () => { page.value = 1; });
const rows = computed(() => {
  const filtered = records.value.filter(row => matchesRelationship(row, activeRelationship.value) && FIELD_KEYS.every(key => {
    const value = applied.value[key];
    if (!value) return true;
    const cell = String(key === 'status' ? childDisplayStatus(row.projectId || '', row.status) : (key === 'id' ? row.projectId : row[key]) ?? '');
    return DATE_KEYS.includes(key) ? cell.slice(0, 10) === value : SELECT_KEYS.includes(key) ? cell === value : cell.toLowerCase().includes(value.toLowerCase());
  }));
  const key = sortField.value;
  return key && sortDirection.value ? filtered.sort((a, b) => compareRows(a, b, key, sortDirection.value)) : filtered;
});
watch(() => route.fullPath, () => { draft.value = current.value ? JSON.parse(JSON.stringify(current.value)) : undefined; dirty.value = false; opinion.value = ''; approvalResult.value = undefined; approvalError.value = false; }, { immediate: true });
onBeforeRouteLeave(() => (!dirty.value && !valuesRef.value?.overlayDirty) || requestLeave());
onBeforeRouteUpdate(() => (!dirty.value && !valuesRef.value?.overlayDirty) || requestLeave());
const columns = computed<TableColumnData[]>(() => [
  ...visibleColumnsKeys.value.map((key): TableColumnData => ({
    title: t(`vehicle.${key}`), dataIndex: key, slotName: 'field',
    fixed: key === 'id' ? 'left' : undefined,
    ellipsis: key !== 'id', width: key === 'name' ? 220 : 190,
    // Sort the complete filtered collection before pagination, rather than only this page.
    sortable: { sortDirections: ['ascend', 'descend'], sorter: true, sortOrder: sortField.value === key ? sortDirection.value : '' },
  })),
  { title: t('vehicle.action'), dataIndex: 'action', slotName: 'action', width: 170, fixed: 'right' },
]);
const tableWidth = computed(() => visibleColumnsKeys.value.reduce((sum, key) => sum + (key === 'name' ? 220 : 190), 170));
function go(record: Vehicle, mode: string) {
  router.push(`/tasks/vehicle/${record.id}/${mode}`);
}
async function submitCurrent() { if (!canFill.value || saving.value) return; await valuesRef.value?.submitMine(); }
async function persist(nextStatus?: TaskStatus, submission = false) {
  if (saving.value || !draft.value || (!canFill.value && !canReview.value)) return false;
  if (current.value?.status !== draft.value.status) { Message.error(t('vehicle.actionFailed')); return false; }
  if (nextStatus === 'reviewing') {
    if (!collaborationReady(draft.value)) { Message.error(t('vehicleCollab.notReady')); return false; }
  }
  if (saving.value) return false;
  saving.value = true;
  try {
    const next: Vehicle = JSON.parse(JSON.stringify(draft.value));
    for (const entry of next.entries) if (entry.format === 'ordered') entry.values = next.rowIds!.map((_, index) => String(index + 1));
    next.status = nextStatus ?? (next.status === 'active' || next.assignments?.some(group=>group.status==='submitted') ? 'active' : 'submitting');
    const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
    if (nextStatus === 'reviewing') { next.returnedFromReview = false; next.executedAt = now; next.reviewedAt = ''; }
    if (nextStatus === 'completed' || nextStatus === 'rejected') {
      next.reviewedAt = now;
      appendReview(next,{ actor: MOCK_CURRENT_USER.name, opinion: opinion.value.trim(), result: nextStatus, time: now });
    }
    if (nextStatus === 'completed') next.actual = now.slice(0, 10);
    commitVehicleTask(next, nextStatus === 'reviewing' ? 'review' : nextStatus === 'completed' ? 'approve' : nextStatus === 'rejected' ? 'reject' : submission ? 'execute' : 'draft', submission ? t('configurationMatrix.submissionComment') : opinion.value.trim());
    draft.value = JSON.parse(JSON.stringify(next)); dirty.value = false; opinion.value = '';
    if (!nextStatus && !submission) await flushWorkspace();
    Message.success(t(submission ? nextStatus === 'reviewing' ? 'configurationMatrix.sentForReview' : 'configurationMatrix.submitted' : 'vehicle.saved'));
    return true;
  } catch { Message.error(t('vehicle.actionFailed')); return false; } finally { saving.value = false; }
}
function focusApproval() { nextTick(() => document.getElementById('vehicle-approval-input')?.focus()); }
function review(result: 'completed' | 'rejected') {
  if (!canReview.value || saving.value) return;
  approvalResult.value = result; opinion.value = ''; approvalError.value = false;
  nextTick(() => document.getElementById('vehicle-approval-input')?.focus());
}
async function confirmApproval() {
  if (!canReview.value || !approvalResult.value || saving.value) return;
  if ((approvalResult.value === 'rejected' && !opinion.value.trim()) || Array.from(opinion.value).length > 200) {
    approvalError.value = true;
    nextTick(() => document.getElementById('vehicle-approval-input')?.focus());
    return;
  }
  if (await persist(approvalResult.value)) closeApproval();
}

const pageSize = ref(20) /* 2026-12-16 用户裁决：默认 20 条/页 */;
const page = ref(1);
watch(rows, () => { page.value = 1; });
const leaveVisible = ref(false);
let resolveLeave: ((allow: boolean) => void) | undefined;
function requestLeave() {
  return new Promise<boolean>(resolve => { resolveLeave = resolve; leaveVisible.value = true; });
}
function finishLeave(allow: boolean) {
  leaveVisible.value = false;
  resolveLeave?.(allow);
  resolveLeave = undefined;
}
</script>
<template>
  <section class="vehicle-page">
    
    <template v-if="!route.params.id">
      <form class="filters app-filter-strip" @submit.prevent="applyFilters">
        <a-tabs v-model:active-key="activeRelationship" class="relationship-tabs"><a-tab-pane v-for="tab in relationshipTabs" :key="tab" :title="`${t(`projectRelations.${tab}`)} (${relationshipCounts[tab]})`" /></a-tabs>
        <div v-for="key in visibleFilters" :key="key" class="app-filter-unit">
          <AppFieldLabel as="label" :for="`vehicle-filter-${key}`" context="filter" :text="t(`vehicle.${key}`)" />
          <a-select v-if="SELECT_KEYS.includes(key)" :id="`vehicle-filter-${key}`" v-model="filterDraft[key]" class="app-filter-control" :aria-label="t(`vehicle.${key}`)" :placeholder="t('sections.all')" allow-clear><a-option v-for="value in filterOptions(key)" :key="value" :value="value">{{ optionLabel(key, value) }}</a-option></a-select>
          <a-date-picker v-else-if="DATE_KEYS.includes(key)" :id="`vehicle-filter-${key}`" v-model="filterDraft[key]" class="app-filter-control" value-format="YYYY-MM-DD" :placeholder="t('sections.selectDate')" :aria-label="t(`vehicle.${key}`)" allow-clear />
          <a-input v-else v-model="filterDraft[key]" :input-attrs="{ id: `vehicle-filter-${key}`, 'aria-label': t(`vehicle.${key}`) }" class="app-filter-control" :placeholder="t('sections.enter')" allow-clear />
        </div>
        <div class="app-filter-actions"><a-button type="primary" html-type="submit"><template #icon><IconSearch /></template>{{ t('designSystem.search') }}</a-button><a-button class="app-btn-neutral" @click="resetFilters"><template #icon><IconRefresh /></template>{{ t('designSystem.reset') }}</a-button><ColumnSettingsPopover v-model:visible="filterSettingsOpen" :items="settingsItems(filterSettings)" :default-items="settingsItems(defaultFilters)" :title="t('sections.filters.settings')" :list-aria-label="t('sections.filters.settings')" :show-label="t('sections.filters.show')" :restore-label="t('sections.filters.restore')" @change="changeFilters"><a-tooltip :content="t('sections.filters.settings')"><a-button class="app-btn-neutral vehicle-icon-button" :aria-label="t('sections.filters.settings')"><IconFilter /></a-button></a-tooltip></ColumnSettingsPopover></div>
      </form>
      <div class="vehicle-list">
        <div class="vehicle-toolbar"><a-button class="app-btn-neutral" @click="requestExport"><template #icon><IconDownload /></template>{{ t('vehicle.export') }}</a-button><div class="toolbar-settings"><!-- 视角切换已按 2026-12-17「身份共存」裁决移除：审批中行执行人→撤回、审批人→审批同显。 --><ColumnSettingsPopover v-model:visible="columnSettingsOpen" :items="settingsItems(columnSettings)" :default-items="settingsItems(defaultColumns)" :title="t('sections.columns.settings')" :list-aria-label="t('sections.columns.settings')" :show-label="t('sections.filters.show')" :restore-label="t('sections.filters.restore')" @change="changeColumns"><a-tooltip :content="t('sections.columns.settings')"><a-button class="app-btn-neutral vehicle-icon-button" :aria-label="t('sections.columns.settings')"><IconSettings /></a-button></a-tooltip></ColumnSettingsPopover></div></div>
        <a-table :columns="columns" :data="rows.slice((page - 1) * pageSize, page * pageSize)" :scroll="{ x: tableWidth }" :pagination="false" :bordered="false" row-key="id" @sorter-change="handleSort">
          <template #field="{ record, column }"><AppStatusTag v-if="column.dataIndex === 'status'" :role="statusRole(childDisplayStatus(record.projectId || '', record.status), 'vehicle')" :label="cellText(record, 'status')" /><AppStatusTag v-else-if="column.dataIndex === 'priority'" :role="priorityRoles[record.priority as TaskPriority]" :label="projectLabel(record.priority)" /><span v-else class="execution-cell-text" :class="{'is-task-number':column.dataIndex==='id'}" :title="cellText(record, column.dataIndex)">{{ cellText(record, column.dataIndex) }}</span></template>
          <template #action="{ record }"><a-space><a-link @click="go(record, 'detail')">{{ t('vehicle.detail') }}</a-link><a-link v-for="action in rowActions(record)" :key="action" @click="performAction(record, action)">{{ action === 'withdraw' ? t('taskWithdrawal.submissionAction') : t(`vehicle.${action}`) }}</a-link><TaskExportDialog v-if="record.status === 'completed'" :source="localWordExportSource(record, 'vehicle')" inline /></a-space></template>
          <template #empty><a-empty :description="hasApplied ? t('designSystem.listNoMatch') : t('designSystem.listEmpty')" /></template>
        </a-table><AppPagination v-model:current="page" v-model:page-size="pageSize" :total="rows.length" />
      </div>
    </template>
    <template v-else-if="draft">
      <AppDetailHeader
        ancestor-to="/tasks/vehicle"
        :ancestor-label="t('vehicle.title')"
        :current-label="route.params.mode === 'execute' ? t('executionWorkspace.execute') : route.params.mode === 'edit' ? t('executionWorkspace.edit') : route.params.mode === 'review' ? t('executionWorkspace.review') : t('executionWorkspace.detail')"
      >
        <template v-if="!readonly || rowActions(draft).length || draft.status === 'completed' || draft.status === 'withdrawn'" #actions>
          <a-space v-if="!readonly">
            <a-button class="app-btn-neutral" :disabled="saving" @click="router.push('/tasks/vehicle')">{{ t('templates.cancel') }}</a-button>
            <a-button type="outline" class="app-btn-neutral vehicle-draft-button" :loading="saving" :disabled="valuesRef?.imageBusy" @click="persist()">{{ t('mergedExecution.save') }}</a-button>
            <a-button type="primary" :loading="saving" :disabled="!valuesRef?.hasMineFields || valuesRef?.mineSubmitted || valuesRef?.imageBusy" @click="submitCurrent">{{ t('vehicle.submit') }}</a-button>
          </a-space>
          <a-space v-else-if="rowActions(draft).length || draft.status === 'completed' || draft.status === 'withdrawn'">
            <a-button class="app-btn-neutral" :disabled="saving" @click="router.push('/tasks/vehicle')">{{ t('templates.cancel') }}</a-button>
            <a-button v-if="rowActions(draft).includes('withdraw')" class="app-btn-neutral" :disabled="saving" @click="withdrawTarget=current || draft">{{ t('taskWithdrawal.submissionAction') }}</a-button>
            <a-button v-if="canReview" class="app-btn-neutral" :disabled="saving" @click="review('rejected')">{{ t('vehicle.reject') }}</a-button>
            <a-button v-if="canReview" type="primary" :loading="saving" @click="review('completed')">{{ t('vehicle.pass') }}</a-button>
            <a-button v-for="action in rowActions(draft).filter(action=>action==='execute'||action==='edit')" :key="action" type="primary" :disabled="saving" @click="go(draft,action)">{{ t(`sections.${action}`) }}</a-button>
          </a-space>
          <TaskExportDialog v-if="draft.status === 'completed'" :source="localWordExportSource(draft, 'vehicle')" />
        </template>
      </AppDetailHeader><TaskPauseNotice v-if="draft" :project="draft.projectId || ''" :status="draft.status" />
      <RejectionNotice v-if="draft && childDisplayStatus(draft.projectId || '', draft.status) === 'rejected'"
        :status="draft.status" :reason="currentRejectionReason(draft)" />
      <TaskInformationSection>
        <dl class="vehicle-facts">
          <div v-for="key in basicFields" :key="key"><dt><AppFieldLabel context="detail" colon :text="['brand', 'series', 'model'].includes(key) ? t(`projects.${key}`) : key === 'mainStatus' ? t('executionWorkspace.mainStatus') : t(`vehicle.${key}`)" /></dt><dd><AppStatusTag v-if="key === 'status'" :role="statusRole(childDisplayStatus(draft.projectId || '', draft.status), 'vehicle')" :label="basicText(key)" /><template v-else>{{ basicText(key) }}</template></dd></div>
        </dl>
      </TaskInformationSection>
      <div class="detail-block" role="region" :aria-label="t('vehicle.items')">
        <h2 class="section-heading">{{ t('vehicle.items') }}</h2>
        <VehicleValues :key="`${draft.id}-${route.params.mode}`" ref="valuesRef" v-model="draft" :readonly="readonly || saving" :manager="isCoordinator" :filling-mode="['execute','edit'].includes(String(route.params.mode)) && ['pending','submitting','active','rejected'].includes(draft.status)" :display-status="childDisplayStatus(draft.projectId || '', draft.status)" :actor="MOCK_CURRENT_USER.name" :actor-id="MOCK_CURRENT_USER.accountId" @change="dirty = true" @save="(done,review) => persist(review ? 'reviewing' : undefined, true).then(done)" />
        <a-alert v-if="!draft.templateSnapshot" type="warning">{{ t('vehicleFill.missingTemplate') }}</a-alert>
      </div>
      <VehicleTimeline v-if="route.params.mode !== 'execute'" :record="current || draft" />

    </template>
    <a-empty v-else />
  </section>
<a-modal
  :visible="!!approvalResult"
  :width="560"
  role="dialog"
  aria-modal="true"
  :aria-label="approvalLabel"
  :title="t(approvalResult === 'completed' ? 'vehicle.pass' : 'vehicle.reject')"
  :mask-closable="false"
  :esc-to-close="!saving"
  :closable="!saving"
  @cancel="closeApproval"
  @open="focusApproval"
>
  <a-form :model="{ opinion }" layout="vertical" @submit-success="confirmApproval">
    <a-form-item field="opinion" :required="approvalResult === 'rejected'" :validate-status="approvalError ? 'error' : undefined" :help="approvalError ? t('vehicleApproval.required', { field: approvalLabel }) : undefined">
      <template #label><AppFieldLabel as="label" for="vehicle-approval-input" context="editable" :text="approvalLabel" /></template>
      <a-textarea v-model="opinion" :textarea-attrs="{ id: 'vehicle-approval-input', 'aria-label': approvalLabel, 'aria-required': approvalResult === 'rejected', 'aria-invalid': approvalError }" :max-length="200" show-word-limit :auto-size="{ minRows: 4, maxRows: 8 }" :disabled="saving" @input="approvalError = false" />
    </a-form-item>
  </a-form>
  <template #footer><a-space><a-button class="app-btn-neutral" :disabled="saving" @click="closeApproval">{{ t('templates.cancel') }}</a-button><a-button type="primary" :loading="saving" @click="confirmApproval">{{ t('designSystem.confirm') }}</a-button></a-space></template>
</a-modal>
<ConfirmDialog :visible="!!withdrawTarget" :ok-text="t('taskWithdrawal.submissionAction')" :title="t('taskWithdrawal.submissionConfirm', { name: withdrawTarget?.name || withdrawTarget?.id || '' })" :description="t('taskWithdrawal.childDescription')" @update:visible="withdrawTarget = undefined" @confirm="withdraw" />
<ConfirmDialog :visible="exportOpen" :title="t('sections.exportNotice.title')" :description="[t('vehicle.exportNotice'), t('sections.exportNotice.line2')]" :ok-loading="exporting" :dismissible="!exporting" @update:visible="value => { if (!exporting) exportOpen = value; }" @confirm="confirmExport" />
<ConfirmDialog unsaved :visible="leaveVisible" :title="t('vehicle.unsaved')" @update:visible="finishLeave(false)" @confirm="finishLeave(true)" />
</template>
<style scoped>
.execution-cell-text.is-task-number { white-space:normal; overflow:visible; overflow-wrap:anywhere; word-break:normal; text-overflow:clip; line-height:22px; }
.execution-cell-text { display:block; min-width:0; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.vehicle-page { display: flex; flex-direction: column; min-width: 0; gap: var(--mt-ds-space-3); color: var(--color-text-1); }
/* 筛选区布局统一走 global.css 的 app-filter-strip / app-filter-unit / app-filter-actions */
.relationship-tabs { flex: 0 0 100%; min-width: 0; width: 100%; }
.relationship-tabs :deep(.arco-tabs-content) { display: none; }
.filters { padding: var(--mt-ds-space-4); background: var(--app-surface); }
.vehicle-toolbar { display: flex; justify-content: space-between; gap: var(--mt-ds-space-2); margin-bottom: var(--mt-ds-space-4); }
.toolbar-settings { display: flex; align-items: center; gap: var(--mt-ds-space-2); flex-wrap: nowrap; }
.vehicle-icon-button { display: inline-grid; flex: 0 0 32px; width: 32px; height: 32px; padding: 0; place-items: center; }
.vehicle-list { min-width: 0; padding: var(--mt-ds-space-4); background: var(--app-surface); }
.vehicle-list :deep(.arco-table-th) { height: 50px; background: var(--app-table-header); }
.vehicle-list :deep(.arco-table-td) { height: 50px; }
.vehicle-draft-button.arco-btn { background-color: transparent; }
.vehicle-facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--mt-ds-space-4); margin: 0; }
.vehicle-facts > div { min-width: 0; display: flex; align-items: baseline; gap: var(--mt-ds-space-2); }
.vehicle-facts dt { flex-shrink: 0; color: var(--color-text-3); }
.vehicle-facts dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 1000px) { .vehicle-facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) { .vehicle-facts { grid-template-columns: 1fr; } }
.detail-block { min-width: 0; padding: var(--mt-ds-space-4); background: var(--app-surface); }
.section-heading { margin: 0 0 var(--mt-ds-space-4); padding-bottom: var(--mt-ds-space-3); border-bottom: 1px solid var(--app-divider); font-size: var(--mt-ds-font-title); font-weight: var(--mt-ds-weight-title); }
.vehicle-page :deep(th), .vehicle-page :deep(td), .vehicle-page :deep(.arco-tag), .vehicle-page :deep(.arco-link), .vehicle-page :deep(.arco-form-item-label) { font-weight: var(--mt-ds-weight-body); }
/* 窄屏流式布局由 global.css 的 .app-filter-strip 媒体查询统一处理 */
</style>
