<script setup lang="ts">
import { completeTaskQuery } from '../../../app/practiceTasks';
import { useListReturn } from '../../../shared/useListReturn';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import AppPagination from '../../../design/components/AppPagination.vue';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import TaskExecutionDrawer from '../components/TaskExecutionDrawer.vue';
import TaskCreateDrawer from '../components/TaskCreateDrawer.vue';
import ColumnSettingsPopover, { type ColumnSettingsItem } from '../../../shared/components/ColumnSettingsPopover.vue';
import { statusRole, type StatusRole } from '../../../shared/status';
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message, type TableColumnData } from '@arco-design/web-vue';
import { IconSearch, IconRefresh, IconFilter, IconSettings } from '@arco-design/web-vue/es/icon';
import {
  projects, MOCK_CURRENT_USER, STATUS_CODES, PRIORITY_CODES, TASK_CODES, projectStatus, withdrawProject,
  type Project, type ProjectStatus,
} from '../data/projects';
import { useProjectLabels } from '../labels';
const { t, locale } = useI18n(); const label = useProjectLabels(); const route = useRoute(); const router = useRouter();

/* ---------------------------------------------- 路由分区
   /projects            → 列表
   /projects/new       → 列表 + 新建任务抽屉
   /projects/:id/edit  → 列表 + 编辑任务抽屉
   详情由 /projects/:id 独立路由（TaskExecutionPage）承载；复制为本页内局部态（无路由），抽屉保留供后续恢复。 */
const creating = computed(() => route.path === '/projects/new');
const editingId = computed(() => (route.path.endsWith('/edit') ? String(route.params.id) : ''));
const copySource = ref<Project | null>(null);
const drawerOpen = ref(false);
const drawerSource = computed(() => copySource.value ?? projects.value.find((p) => p.id === editingId.value) ?? null);

function openCopy(record: Project) { copySource.value = record; }

/* 抽屉开关：新建 / 编辑路由或复制态置 true；关闭后按来源回退路由 / 清除复制源。
   编辑路由指向不存在的任务时不打开抽屉（避免以「新建」形态误开）。 */
watch(
  () => [route.fullPath, copySource.value, drawerSource.value] as const,
  () => {
    if (editingId.value && drawerSource.value && (['withdrawn', 'voided', 'completed', 'reviewing'].includes(recordStatus(drawerSource.value)) || (recordStatus(drawerSource.value) === 'active' && !drawerSource.value.executionRework))) { drawerOpen.value = false; void router.replace(`/projects/${editingId.value}`); return; }
    drawerOpen.value = creating.value || !!copySource.value || (!!editingId.value && !!drawerSource.value); },
  { immediate: true },
);
watch(drawerOpen, (open) => {
  if (open) return;
  if (copySource.value) { copySource.value = null; return; }
  if (creating.value) { router.push('/projects'); return; }
  if (editingId.value) { router.push(`/projects/${editingId.value}`); return; }
});
const executingId = ref('');
const executionOpen = ref(false);
/* 待提交 = 执行草稿已保存：编辑打开与执行一致的「编辑任务」抽屉（回显 executionDraft），
   不再编辑主任务基础信息；【执行】仅待处理（已撤回按 2026-12-16 用户裁决只读，仅详情）。 */
const executionEditing = ref(false);
function executeTask(record: Project, edit = false) {
  executingId.value = record.id;
  executionEditing.value = edit;
  executionOpen.value = true;
}

/* 状态驱动的操作：详情恒显；待处理显示执行；待提交与已驳回显示编辑（已驳回返工后重新提交）。
   审批中按**身份共存**判定（2026-12-17 用户裁决）：负责人（提交人）可撤回、审批人可审批，
   两者不互斥——当前用户同时具备两种身份时【撤回】【审批】同显。
   已撤回的下级仅详情（2026-12-21 终版）；HMG 执行撤回后仅负责人可【编辑】重提；OpenData 整单撤回只读，重提后全部关联分项与子任务进入审批中重新走审批；
   新建及复制入口暂时注释，相关处理及抽屉保留以便恢复。
   分项类型任务按派生状态（recordStatus）派发操作。 */
function rowActions(record: Project): { key: string; label: string; onClick: () => void }[] {
  const status = recordStatus(record);
  const user = MOCK_CURRENT_USER.name;
  const actions: { key: string; label: string; onClick: () => void }[] = [
    { key: 'view', label: t('projects.view'), onClick: () => router.push(`/projects/${record.id}`) },
  ];
  if (status === 'pending') actions.push({ key: 'execute', label: t('projects.execute'), onClick: () => executeTask(record) });
  // 待提交：编辑执行内容（草稿回显），与执行抽屉同构；主任务信息编辑已按 2026-12-16 用户裁决移除。
  if (status === 'submitting') actions.push({ key: 'edit', label: t('projects.edit'), onClick: () => executeTask(record, true) });
  // 已驳回：审批驳回后需返工（2026-12-17 用户裁决：已驳回也属于待处理），编辑复用执行抽屉回显并重新提交。
  if (status === 'rejected') actions.push({ key: 'edit', label: t('projects.edit'), onClick: () => executeTask(record, true) });
  // 主任务已撤回是负责人可编辑重提的唯一例外；其下级仍为只读闩锁。
  if (record.executionRework && status === 'active' && [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.owner)) actions.push({ key: 'edit', label: t('projects.edit'), onClick: () => executeTask(record, true) });
  if (status === 'reviewing') {
    if ([MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.owner)) actions.push({ key: 'withdraw', label: t('taskWithdrawal.executionAction'), onClick: () => requestWithdrawal(record) });
    if ([MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.reviewer || '')) actions.push({ key: 'review', label: t('projectApproval.review'), onClick: () => router.push({ path: `/projects/${record.id}`, query: { action: 'review' } }) });
  }
  // 暂停列表复制入口，保留代码供后续恢复。
  // actions.push({ key: 'copy', label: t('projects.copy'), onClick: () => openCopy(record) });
  return actions;
}

const withdrawalVisible = ref(false);
const withdrawalId = ref('');
const withdrawalRecord = computed(() => projects.value.find(task => task.id === withdrawalId.value));
function requestWithdrawal(record: Project) {
  if (recordStatus(record) !== 'reviewing' || ![MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.owner)) return;
  withdrawalId.value = record.id;
  withdrawalVisible.value = true;
}
function confirmWithdrawal() {
  if (!withdrawalVisible.value) return;
  if (!withdrawProject(withdrawalId.value)) {
    Message.warning(t('taskWithdrawal.changed'));
    withdrawalVisible.value = false;
    return;
  }
  withdrawalVisible.value = false;
  Message.success(t('taskWithdrawal.executionSuccess'));
}
watch(withdrawalVisible, async visible => {
  if (visible) return;
  await nextTick();
  const focusTarget = document.querySelector<HTMLElement>(`.task-id-link[href="/projects/${withdrawalId.value}"]`)
    ?? document.querySelector<HTMLElement>('.filters button[type="submit"]');
  focusTarget?.focus();
});

const priorityRole = (p: string): StatusRole => (p === 'urgent' ? 'danger' : p === 'high' ? 'warning' : p === 'medium' ? 'info' : 'neutral');
// Business task types come from submitted configuration, independently of parent status aggregation.
function taskTypes(record: Project): string[] {
  return TASK_CODES.filter(code => record.subTasks.some(task => task.code === code));
}
function taskTypeText(record: Project): string {
  return taskTypes(record).map(code => label(code)).join(locale.value === 'zh-CN' ? '、' : ' / ') || '- -';
}

/* 分项类型任务：父任务状态由子项审批状态派生（需求4 四条规则）；独立任务直接用自身 status。
   所有展示/排序/筛选/操作均读 recordStatus，保证派生状态在列表、详情、操作列一致生效。 */
function recordStatus(record: Project): ProjectStatus {
  return projectStatus(record);
}

/* ---------------------------------------------- 筛选条件（DESIGN.md · List settings popover）
   16 个可选查询字段，顺序即筛选行顺序；首项（任务编号）锁定不可取消/拖拽；
   车型车辆、优先级、日期及审计字段默认隐藏，由用户按需展开；勾选 / 拖拽 / 恢复默认即时生效。 */
const FILTER_KEYS = ['id', 'name', 'type', 'brand', 'series', 'model', 'priority', 'status', 'owner', 'approver', 'creator', 'createdAt', 'deadline', 'actualEnd', 'updater', 'updatedAt'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
const DEFAULT_VISIBLE_FILTERS: readonly FilterKey[] = ['id', 'name', 'type', 'status', 'owner'];
const defaultFilterSettings: { key: FilterKey; visible: boolean; disabled: boolean }[] = FILTER_KEYS.map((key) => ({ key, visible: DEFAULT_VISIBLE_FILTERS.includes(key), disabled: key === FILTER_KEYS[0] }));
const filterSettings = ref(defaultFilterSettings.map((setting) => ({ ...setting })));
const filterSettingsOpen = ref(false);
const visibleFilterKeys = computed<FilterKey[]>(() => filterSettings.value.filter((setting) => setting.visible).map((setting) => setting.key));
const filterSettingsItems = computed<ColumnSettingsItem[]>(() => filterSettings.value.map((setting) => ({ ...setting, label: t(`projects.${setting.key}`) })));
const defaultFilterItems = computed<ColumnSettingsItem[]>(() => defaultFilterSettings.map((setting) => ({ ...setting, label: t(`projects.${setting.key}`) })));

const SELECT_FIELDS = new Set<FilterKey>(['type', 'brand', 'series', 'model', 'priority', 'status', 'owner', 'approver', 'creator', 'updater']);
const DATE_FIELDS = new Set<FilterKey>(['createdAt', 'deadline', 'actualEnd', 'updatedAt']);
const PERSON_OPTIONS = computed(() => Array.from(new Set(projects.value.flatMap((p) => [p.creator, p.updater, p.owner]))).sort());
/* 审批人（OpenData 流程配置快照）候选：按现有主任务审批人去重。 */
const APPROVER_OPTIONS = computed(() => Array.from(new Set(projects.value.map((p) => p.reviewer).filter(Boolean))).sort() as string[]);
/* 品牌 / 车系 / 车型：从列表数据去重取值，下拉选择并支持输入关键词搜索过滤选项 */
const VEHICLE_FIELDS = new Set<FilterKey>(['brand', 'series', 'model']);
function vehicleOptions(key: FilterKey): string[] {
  return Array.from(new Set(projects.value.map((p) => String((p as unknown as Record<string, unknown>)[key] ?? '')).filter(Boolean))).sort();
}
function filterOptions(key: FilterKey): readonly string[] {
  if (key === 'type') return ['vehicle', 'technical', 'testing', 'report', 'certificate'];
  if (key === 'priority') return PRIORITY_CODES;
  if (key === 'status') return STATUS_CODES;
  if (key === 'owner' || key === 'creator' || key === 'updater') return PERSON_OPTIONS.value;
  if (key === 'approver') return APPROVER_OPTIONS.value;
  if (VEHICLE_FIELDS.has(key)) return vehicleOptions(key);
  return [];
}
function filterOptionLabel(key: FilterKey, value: string): string {
  if (key === 'type') return label(value);
  if (key === 'priority' || key === 'status') return label(value);
  return value;
}

const draft = reactive<Record<string, string>>({});
const applied = ref<Record<string, string>>({});
const page = ref(1);
function applyFilters() { applied.value = { ...draft }; page.value = 1; completeTaskQuery('main', applied.value, filtered.value.length, activeRelationship.value); }
function resetFilters() { Object.keys(draft).forEach((key) => delete draft[key]); applied.value = {}; page.value = 1; }

function onFilterSettingsChanged(next: ColumnSettingsItem[]) {
  filterSettings.value = next.map((item) => ({ key: item.key as FilterKey, visible: item.visible, disabled: item.key === FILTER_KEYS[0] }));
  const visible = new Set(visibleFilterKeys.value);
  for (const key of FILTER_KEYS) {
    if (visible.has(key)) continue;
    delete draft[key];
    delete applied.value[key];
  }
  page.value = 1;
}

/* ---------------------------------------------- 列设置（DESIGN.md · Column settings popover）
   16 个数据列；任务编号锁定可见且不可移动、恒为首列并冻结；操作列固定末列冻结右、不进列设置。
   默认隐藏：审批人 / 创建人 / 更新人 / 更新时间。 */
const COLUMN_KEYS = ['id', 'name', 'type', 'brand', 'series', 'model', 'priority', 'status', 'owner', 'approver', 'creator', 'createdAt', 'deadline', 'actualEnd', 'updater', 'updatedAt'] as const;
type ColumnKey = (typeof COLUMN_KEYS)[number];
const COLUMN_WIDTHS: Record<ColumnKey | 'actions', number> = { id: 150, name: 300, type: 240, brand: 120, series: 120, model: 120, priority: 120, status: 170, owner: 120, approver: 120, creator: 120, createdAt: 170, deadline: 140, actualEnd: 160, updater: 120, updatedAt: 170, actions: 168 };
const DEFAULT_VISIBLE_COLUMNS: readonly ColumnKey[] = ['id', 'name', 'type', 'brand', 'series', 'model', 'priority', 'status', 'owner', 'createdAt', 'deadline', 'actualEnd'];
const defaultColumnSettings: { key: ColumnKey; visible: boolean; disabled: boolean }[] = COLUMN_KEYS.map((key) => ({ key, visible: DEFAULT_VISIBLE_COLUMNS.includes(key), disabled: key === 'id' }));
const columnSettings = ref(defaultColumnSettings.map((setting) => ({ ...setting })));
const columnSettingsOpen = ref(false);
const columnSettingsItems = computed<ColumnSettingsItem[]>(() => columnSettings.value.map((setting) => ({ ...setting, label: t(`projects.${setting.key}`) })));
const defaultColumnItems = computed<ColumnSettingsItem[]>(() => defaultColumnSettings.map((setting) => ({ ...setting, label: t(`projects.${setting.key}`) })));

/* ---------------------------------------------- 表头排序（DESIGN.md · Table .sorter）
   排序在「过滤后、分页前」的数据层完成；比较值取列显示文本（枚举列取标签），随语言切换。 */
const sortState = ref<{ key: ColumnKey; direction: 'ascend' | 'descend' } | null>(null);
const collator = computed(() => new Intl.Collator(locale.value === 'en-US' ? 'en' : 'zh-Hans-CN', { numeric: true, sensitivity: 'base' }));
function sortValue(record: Project, key: ColumnKey): string {
  if (key === 'type') return taskTypeText(record);
  if (key === 'priority') return label(record.priority);
  if (key === 'status') return record.executionRework && recordStatus(record) === 'active' ? t('taskWithdrawal.reworkStatus') : label(recordStatus(record));
  if (key === 'approver') return String(record.reviewer ?? '');
  return String((record as unknown as Record<string, unknown>)[key] ?? '');
}
/* 空值（空串 / 占位「- -」，如未填写的实际结束日期、未配置任务类型）恒排末尾，不随升降序翻转
   （2026-12-17 复核修复：原实现空值随升降序排到首/尾两端；与分项管理 compareRows 口径一致）。 */
function compareSort(left: Project, right: Project, key: ColumnKey, direction: 'ascend' | 'descend'): number {
  const x = sortValue(left, key);
  const y = sortValue(right, key);
  const xEmpty = !x || x === '- -';
  const yEmpty = !y || y === '- -';
  if (xEmpty && yEmpty) return 0;
  if (xEmpty) return 1;
  if (yEmpty) return -1;
  const result = collator.value.compare(x, y);
  return direction === 'descend' ? -result : result;
}
function handleSorterChange(dataIndex: unknown, direction: unknown) {
  const isDataColumn = (COLUMN_KEYS as readonly unknown[]).includes(dataIndex);
  sortState.value = isDataColumn && (direction === 'ascend' || direction === 'descend')
    ? { key: dataIndex as ColumnKey, direction }
    : null;
  page.value = 1;
}
function onColumnSettingsChanged(next: ColumnSettingsItem[]) {
  columnSettings.value = next.map((item) => ({ key: item.key as ColumnKey, visible: item.visible, disabled: item.key === 'id' }));
  if (sortState.value && !columnSettings.value.some((setting) => setting.key === sortState.value!.key && setting.visible)) sortState.value = null;
}

const tableColumns = computed<TableColumnData[]>(() => {
  const dataColumns = columnSettings.value.filter((setting) => setting.visible).map((setting, index): TableColumnData => ({
    title: t(`projects.${setting.key}`),
    dataIndex: setting.key,
    slotName: ['id', 'name', 'type', 'priority', 'status', 'approver'].includes(setting.key) ? setting.key : undefined,
    width: COLUMN_WIDTHS[setting.key],
    // 受控排序箭头：列设置重算 columns 时保持当前排序指示（数据层已按 sortState 排序，表格内不再二次排序）。
    sortable: { sortDirections: ['ascend', 'descend'], sortOrder: sortState.value?.key === setting.key ? sortState.value.direction : '', sorter: () => 0 },
    ...(index === 0 ? { fixed: 'left' as const } : {}),
  }));
  return [...dataColumns, { title: t('projects.actions'), dataIndex: 'actions', slotName: 'actions', width: COLUMN_WIDTHS.actions, fixed: 'right' as const }];
});
// Compare calendar dates in the user's timezone; completed/withdrawn/voided tasks no longer accrue delay.
function overdueDays(record: Project): number {
  if (!record.deadline || ['completed', 'withdrawn', 'voided'].includes(recordStatus(record))) return 0;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const due = Date.parse(`${record.deadline.slice(0, 10)}T00:00:00Z`);
  return Math.max(0, Math.floor((Date.parse(`${today}T00:00:00Z`) - due) / 86400000)) || 0;
}
const horizontalWidth = computed(() => tableColumns.value.reduce((total, column) => total + Number(column.width ?? 150), 0));

const relationshipTabs = ['all', 'pending', 'handled', 'created', 'participated', 'cc'] as const;
type RelationshipTab = typeof relationshipTabs[number];
const activeRelationship = ref<RelationshipTab>('all');
function matchesRelationship(record: Project, tab: RelationshipTab): boolean {
  const user = MOCK_CURRENT_USER.name;
  if (tab === 'pending') {
    const status = recordStatus(record);
    // 待我处理（2026-12-21 终版）：四类——
    // ① 待处理：当前用户为负责人，去【执行】；
    // ② 待提交：当前用户为负责人，草稿尚未提交，去【编辑】继续提交；
    // ③ 已驳回：当前用户为负责人，驳回后返工，去【编辑】重新提交；
    // ④ 审批中：当前用户为审批人，去【审批】。
    // 审批中仅负责人（可撤回）、进行中及终态（已完成/已撤回/已作废）不纳入待办。
    if (status === 'pending' || status === 'submitting' || status === 'rejected' || (status === 'active' && record.executionRework)) return [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.owner);
    if (status === 'reviewing') return [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.reviewer || '');
    return false;
  }
  if (tab === 'handled') return !!record.handledBy?.includes(user);
  if (tab === 'created') return record.creator === user;
  // 我参与的：当前用户是负责人 / 执行人 / 审核人或子项执行人 / 审核人（不叠加视角判定，参与即计数）
  if (tab === 'participated') return [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.owner)
    || record.subTasks.some(task => task.executor === user || task.reviewer === user);
  if (tab === 'cc') return !!record.ccUsers?.includes(user);
  return true;
}
const relationshipCounts = computed(() => Object.fromEntries(relationshipTabs.map(tab => [tab, projects.value.filter(record => matchesRelationship(record, tab)).length])));
watch(activeRelationship, () => { page.value = 1; });
const noMatch = computed(() => relationshipCounts.value[activeRelationship.value] > 0 && FILTER_KEYS.some(key => applied.value[key]));
function showAllTasks() {
  resetFilters();
  activeRelationship.value = 'all';
}
const filtered = computed(() => projects.value.filter((p) => matchesRelationship(p, activeRelationship.value) && FILTER_KEYS.every((k) => {
  const v = applied.value[k];
  if (!v) return true;
  if (k === 'type') return taskTypes(p).includes(v);
  if (DATE_FIELDS.has(k)) return String((p as unknown as Record<string, unknown>)[k] ?? '').startsWith(v);
  if (SELECT_FIELDS.has(k)) {
    const cell = k === 'status' ? String(recordStatus(p)) : k === 'approver' ? String(p.reviewer ?? '') : String((p as unknown as Record<string, unknown>)[k] ?? '');
    return cell === v;
  }
  return String((p as unknown as Record<string, unknown>)[k] ?? '').toLowerCase().includes(v.toLowerCase());
})));
const sortedRows = computed<Project[]>(() => {
  const rows = [...filtered.value];
  if (!sortState.value) return rows;
  const { key, direction } = sortState.value;
  return rows.sort((left, right) => compareSort(left, right, key, direction));
});
const pageSize = ref(20) /* 2026-12-16 用户裁决：默认 20 条/页 */;
/* 数据变更（撤回 / 审批 / 驳回等写入）或筛选导致总数缩小时，把页码收敛到有效范围，避免停留在空页。 */
watch(() => sortedRows.value.length, (total) => {
  const maxPage = Math.max(1, Math.ceil(total / pageSize.value));
  if (page.value > maxPage) page.value = maxPage;
});
const pagedRows = computed(() => sortedRows.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value));
useListReturn(page, pageSize, () => sortedRows.value.length, { activeRelationship, draft, applied, sortState, filterSettings, columnSettings });
</script>
<template>
<section class="projects-page">
<!-- 任务列表：筛选 + 数据列表（含工具栏与列设置）；新建 / 编辑任务抽屉与详情（/projects/:id，TaskExecutionPage）分路由承载 -->
  <form class="filters app-filter-strip" @submit.prevent="applyFilters">
    <a-tabs v-model:active-key="activeRelationship" class="relationship-tabs"><a-tab-pane v-for="tab in relationshipTabs" :key="tab" :title="`${t(`projectRelations.${tab}`)} (${relationshipCounts[tab]})`" /></a-tabs>
    <div v-for="key in visibleFilterKeys" :key="key" class="app-filter-unit">
      <AppFieldLabel as="label" :for="`projects-filter-${key}`" :text="t(`projects.${key}`)" context="filter" />
      <a-select
        v-if="SELECT_FIELDS.has(key)"
        :id="`projects-filter-${key}`"
        v-model="draft[key]"
        class="app-filter-control"
        :placeholder="t('projects.all')"
        :aria-label="t(`projects.${key}`)"
        :allow-search="VEHICLE_FIELDS.has(key)"
        allow-clear
      >
        <a-option v-for="value in filterOptions(key)" :key="value" :value="value">{{ filterOptionLabel(key, value) }}</a-option>
      </a-select>
      <a-date-picker
        v-else-if="DATE_FIELDS.has(key)"
        :id="`projects-filter-${key}`"
        v-model="draft[key]"
        class="app-filter-control"
        value-format="YYYY-MM-DD"
        :placeholder="t('projects.filters.selectDate')"
        :aria-label="t(`projects.${key}`)"
        allow-clear
      />
      <a-input
        v-else
        :input-attrs="{ id: `projects-filter-${key}`, 'aria-label': t(`projects.${key}`) }"
        v-model="draft[key]"
        class="app-filter-control"
        :placeholder="t('projects.filters.enter')"
        allow-clear
      />
    </div>
    <div class="search-actions app-filter-actions">
      <a-button type="primary" html-type="submit"><template #icon><IconSearch /></template>{{ t('designSystem.search') }}</a-button>
      <a-button class="app-btn-neutral" @click="resetFilters"><template #icon><IconRefresh /></template>{{ t('designSystem.reset') }}</a-button>
      <ColumnSettingsPopover
        v-model:visible="filterSettingsOpen"
        :items="filterSettingsItems"
        :default-items="defaultFilterItems"
        :title="t('projects.filters.settings')"
        :list-aria-label="t('projects.filters.settings')"
        :show-label="t('projects.filters.show')"
        :restore-label="t('projects.filters.restore')"
        @change="onFilterSettingsChanged"
      >
        <a-tooltip :content="t('projects.filters.settings')">
          <a-button class="app-btn-neutral projects-icon-button" :aria-label="t('projects.filters.settings')"><IconFilter /></a-button>
        </a-tooltip>
      </ColumnSettingsPopover>
    </div>
  </form>
  <section class="list-panel" role="region" :aria-label="t('projects.title')">
    <!-- 新建任务入口暂停：工作台快捷入口已移除，列表不显示新建按钮；/projects/new 路由与新建任务抽屉保留供后续恢复。 -->
    <div class="list-toolbar">
      <h2 class="list-title">{{ t('projectList.title') }}</h2>
      <ColumnSettingsPopover
        v-model:visible="columnSettingsOpen"
        :items="columnSettingsItems"
        :default-items="defaultColumnItems"
        :title="t('projects.columns.settings')"
        :list-aria-label="t('projects.columns.settings')"
        :show-label="t('projects.filters.show')"
        :restore-label="t('projects.filters.restore')"
        @change="onColumnSettingsChanged"
      >
        <a-tooltip :content="t('projects.columns.settings')">
          <a-button class="app-btn-neutral projects-icon-button" :aria-label="t('projects.columns.settings')"><IconSettings /></a-button>
        </a-tooltip>
      </ColumnSettingsPopover>
    </div>
    <div class="table-region">
      <a-table row-key="id" :columns="tableColumns" :data="pagedRows" :scroll="{x:horizontalWidth}" :pagination="false" :bordered="false" :stripe="false" @sorter-change="handleSorterChange">
        <template #id="{record}"><router-link class="task-id-link" :to="`/projects/${record.id}`">{{ record.id }}</router-link></template>
        <template #name="{record}"><div class="task-name-cell"><a-tooltip :content="record.name" position="top" :auto-fix-position="true"><span class="task-name-text" tabindex="0">{{ record.name }}</span></a-tooltip><a-tag v-if="overdueDays(record)" color="red" class="overdue-tag">{{ t('projectList.overdue', { days: overdueDays(record) }) }}</a-tag></div></template>
        <template #type="{record}"><span class="task-type-cell">{{ taskTypeText(record) }}</span></template>
        <template #priority="{record}"><AppStatusTag :role="priorityRole(record.priority)" :label="label(record.priority)"/></template>
        <template #status="{record}"><AppStatusTag :role="statusRole(recordStatus(record), 'projects')" :label="record.executionRework && recordStatus(record) === 'active' ? t('taskWithdrawal.reworkStatus') : label(recordStatus(record))"/></template>
        <template #approver="{record}">{{ record.reviewer || '- -' }}</template>
        <template #actions="{record}"><a-space><a v-for="a in rowActions(record)" :key="a.key" class="row-action" role="button" tabindex="0" @click="a.onClick" @keyup.enter="a.onClick">{{ a.label }}</a></a-space></template>
        <template #empty>
          <a-empty class="task-empty" role="status">
            <div class="task-empty-title">{{ noMatch ? t('designSystem.listNoMatch') : t('designSystem.listEmpty') }}</div>
            <div class="task-empty-hint">{{ noMatch ? t('projectList.refine') : projects.length ? t('projectList.noTasksInTab') : t('projectList.noTasks') }}</div>
            <a-button v-if="noMatch" class="app-btn-neutral" @click="resetFilters">{{ t('projectList.reset') }}</a-button>
            <a-button v-else-if="projects.length" class="app-btn-neutral" @click="showAllTasks">{{ t('projectList.showAll') }}</a-button>
          </a-empty>
        </template>
      </a-table>
    </div>
    <AppPagination v-if="sortedRows.length" v-model:current="page" v-model:page-size="pageSize" :total="sortedRows.length" />
  </section>

<ConfirmDialog v-model:visible="withdrawalVisible" :title="t('taskWithdrawal.executionConfirm', { name: withdrawalRecord?.name || '' })" :description="t('taskWithdrawal.executionDescription')" :ok-text="t('taskWithdrawal.executionAction')" @confirm="confirmWithdrawal" />
<TaskExecutionDrawer v-if="executionOpen" v-model:visible="executionOpen" :task-id="executingId" :edit="executionEditing" />
<TaskExecutionDrawer v-if="editingId && drawerSource && drawerOpen" v-model:visible="drawerOpen" :task-id="editingId" edit />
<TaskCreateDrawer v-if="!editingId"
  v-model:visible="drawerOpen"
  :copy-source="copySource"
  :edit-source="copySource ? null : drawerSource"
/>
</section>
</template>
<style scoped>
.task-type-cell { white-space: normal; overflow-wrap: anywhere; font-weight: var(--mt-ds-weight-body); line-height: var(--mt-ds-line-body); }
.projects-page { min-width: 0; color: var(--mt-ds-text); }
/* 筛选面板：独立白色业务面板 */
.filters { padding: var(--mt-ds-space-4); margin-bottom: var(--mt-ds-space-3); background: var(--mt-ds-surface); border-radius: var(--mt-ds-control-radius); }
/* 数据列表：独立白色业务面板 + 16px 内容 inset */
.list-panel { min-width: 0; padding: var(--mt-ds-space-4); background: var(--mt-ds-surface); border-radius: var(--mt-ds-control-radius); }
.list-title { margin: 0; font-size: var(--mt-ds-font-title); line-height: var(--mt-ds-line-title); font-weight: var(--mt-ds-weight-title); }
.list-toolbar { display: flex; align-items: center; justify-content: space-between; gap: var(--mt-ds-space-3); margin-bottom: var(--mt-ds-space-4); }
.table-region { min-width: 0; }
.projects-icon-button { display: inline-grid; width: 32px; height: 32px; padding: 0; place-items: center; }
a { color: rgb(var(--primary-6)); text-decoration: none; }
:deep(.arco-table .arco-space) { gap: var(--mt-ds-space-3) !important; flex-wrap: nowrap; }

/* 表格（DESIGN.md · Table / Enterprise list presentation）：白底、无外框、无斑马纹、行间单线分隔，
   表头与数据一律 400 字重；表头 44px、数据行 52px、12px 内边距；横向溢出只在表格区内滚动。
   表头背景 = Fill-2（--app-table-header，DESIGN.md · Color token），数据行白底（面板表面）。 */
.list-panel :deep(.arco-table), .list-panel :deep(.arco-table-container) { border: 0; }
.list-panel :deep(.arco-table-th) { height: 50px; padding: 0 12px; border-bottom: 1px solid var(--app-divider); color: var(--color-text-1); background: linear-gradient(var(--app-table-header), var(--app-table-header)), var(--mt-ds-surface); font-size: 14px; font-weight: var(--mt-ds-weight-body); line-height: 22px; white-space: nowrap; text-align: left; }
.list-panel :deep(.arco-table-td) { height: 50px; padding: 8px 12px; border-bottom: 1px solid var(--app-divider); background: var(--mt-ds-surface); font-size: 14px; font-weight: var(--mt-ds-weight-body); line-height: 22px; white-space: nowrap; text-align: left; }
.list-panel :deep(.arco-table-tr:not(.arco-table-tr-empty):hover .arco-table-td) { background: var(--color-fill-1); }
.list-panel :deep(.arco-table-tr-empty .arco-table-td) { padding: 0; text-align: center; white-space: normal; }
.task-empty-hint { margin-top: var(--mt-ds-space-1); color: var(--mt-ds-text-secondary); font-size: var(--mt-ds-font-body); line-height: var(--mt-ds-line-body); }
.task-empty .arco-btn { margin-top: var(--mt-ds-space-3); }
.row-action { color: rgb(var(--primary-6)); cursor: pointer; font-size: 14px; line-height: 22px; }
.row-action:hover { color: rgb(var(--primary-5)); }

.task-id-link { color: var(--color-text-1); font-weight: var(--mt-ds-weight-body); }
.task-id-link:hover, .task-id-link:focus-visible { color: rgb(var(--primary-6)); }
.task-name-cell { display: flex; align-items: center; gap: var(--mt-ds-space-2); min-width: 0; width: 100%; }
.task-name-text { display: block; flex: 0 1 auto; max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.overdue-tag { flex: 0 0 auto; font-weight: var(--mt-ds-weight-body); }
.relationship-tabs { flex: 0 0 100%; min-width: 0; width: 100%; }
.relationship-tabs :deep(.arco-tabs-content) { display: none; }
</style>
