<script setup lang="ts">
import { completeTaskQuery } from '../../../app/practiceTasks';
import { fillTemplates } from '../../../app/practiceCatalog';
import FileAttachmentRow from '../../../shared/components/FileAttachmentRow.vue';
import { approvalBusinessEvents as approvalExampleEvents } from '../../../shared/approvalFlow';
import type { ApprovalFlow } from '../../../shared/approvalFlow';
import { startApprovalRound } from '../../../shared/approvalFlow';
import { approvalBridgeEnabled, submitApprovalBinding, bindingApprovalFlow, approvalBindingStatus, type ApprovalBinding } from '../../../shared/approvalBridge';
import { templateDependencies, templateDeletable } from '../data/governance';
import { snapshotReferences } from '../../../shared/executionDependencies';
import { useSamePageNavigation } from '../../../shared/composables/samePageNavigation';
import { computed, reactive, ref, watch, toRaw, nextTick } from 'vue';
import { useRouter, useRoute, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { useI18n } from 'vue-i18n';
import ExcelJS from 'exceljs';
import { type TableColumnData, type FileItem, Message } from '@arco-design/web-vue';
import {
  IconFolder, IconPlus, IconSearch, IconRefresh, IconDownload, IconUpload, IconFilter, IconSettings, IconMore,
} from '@arco-design/web-vue/es/icon';
import TemplateDetail from '../components/TemplateDetail.vue';
import VehicleTemplateEditor from '../components/VehicleTemplateEditor.vue';
import TemplateUsageDetail from '../components/TemplateUsageDetail.vue';
import { USAGE_KEYS, usageRecords, type UsageKey, type TemplateUsageRecord } from '../data/usage';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import AppPagination from '../../../design/components/AppPagination.vue';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import { statusRole } from '../../../shared/status';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import ColumnSettingsPopover, { type ColumnSettingsItem } from '../../../shared/components/ColumnSettingsPopover.vue';
import { useTaskCenterStore } from '../../task-center/stores/taskCenter';
import { useUserProfileStore } from '../../../app/stores/userProfile';
import { makeTemplateExport } from '../data/export';
import { makeTemplateImportTemplate, parseTemplateImportFile, type TemplateImportResult, type TemplateImportRow, type TemplateImportEntryRow, type TemplateImportSheetLabels } from '../data/import';
import { tagRecords } from '../../tags/data/tags';
import {
  TEMPLATE_STATUS_CODES, CONFIG_ITEM_MAX_LENGTH, TEMPLATE_REGION_CODES, TEMPLATE_COUNTRY_CODES, TEMPLATE_REGION_COUNTRY_MAP, TEMPLATE_VEHICLE_TYPE_CODES,
  TEMPLATE_REGULATIONS, TEMPLATE_REFERENCE_KEYS, REF_KEY_TO_TYPE,
  FIELD_TO_REF_KEY, regulationRegionOf, regulationCountryOf,
  templateRecords as records, commitTemplateRecords, type TemplateRecord,
  type Entry,
} from '../data/templates';

import { MOCK_CURRENT_USER as TEMPLATE_CURRENT_USER } from '../data/templates';

const { t, te, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const dependencyTarget = ref<TemplateRecord>();
const dependencyRows = computed(() => dependencyTarget.value ? templateDependencies(dependencyTarget.value) : []);
/** 无关联引用时区分「已审批版本 / 存在历史版本」两类阻断原因，避免空列表无提示。 */
const dependencyReason = computed(() => !dependencyTarget.value ? '' : dependencyTarget.value.history?.length ? t('dependencyGuard.deleteBlockedHistory') : t('dependencyGuard.deleteBlockedNoRefs'));
const usage = computed(() => route.meta.templateUsage === true);
/** 使用记录详情：抽屉形态（2026-12-17 用户裁决），替代原 query 驱动的页内子页面。 */
const usageDetailId = ref('');
const usageDrawerOpen = ref(false);
const usageDetail = computed(() => usageRecords.value.find(row => row.id === usageDetailId.value));
function openUsageDetail(id: string) { usageDetailId.value = id; usageDrawerOpen.value = true; }
const taskCenter = useTaskCenterStore();
const userProfile = useUserProfileStore();
const currentUser = computed(() => userProfile.profile.displayName || userProfile.profile.account || TEMPLATE_CURRENT_USER);
// 状态外观由 AppStatusTag 统一承载；业务枚举 → 语义角色见 src/shared/status.ts。
const types = ['vehicle', 'technical', 'testing', 'report', 'certificate'];

/* 共享列表状态：两个视图的筛选结果 computed 与 watch 都在下方，
   这些 ref 必须先完成初始化，否则 setup 期间 watch 求值会落入暂时性死区。 */
const active = ref(types.includes(String(route.query.type ?? '')) ? String(route.query.type) : 'vehicle');
/** 子页面面包屑首级跟随当前类型 tab（2026-11-23 用户裁决），不再固定为「模版管理」。 */
const tabLabel = computed(() => t(`templates.${active.value}`));
const current = ref(1);
const pageSize = ref(20) /* 2026-12-16 用户裁决：默认 20 条/页 */;
const selected = ref<TemplateRecord>();
const editing = ref(false);
const copying = ref(false);
const baseline = ref('');
const discard = ref(false);

/** 2026-11-16 用户裁决：5 个类型 tab 统一一套列 / 筛选 / 状态机 / 行操作 / 工具栏。 */
type ViewMode = 'submitter' | 'approver';
/** 审批中行按身份判定（2026-12-17 终版裁决，退役视角切换）：提交人专属撤回、审批人专属审批、同一人三键同显。
 *  本地演示按当前登录身份判断。 */
const viewMode = ref<ViewMode>('submitter'); // 保留以免模板其它段落引用；行操作不再依赖它
const isSubmitter = (row: TemplateRecord) => row.submitter === currentUser.value;
const isReviewer = (row: TemplateRecord) => row.reviewer === currentUser.value;

/* 时间口径：导出任务时间戳精确到秒，导入任务与文件名按客户端日历日期。 */
function pad2(value: number): string { return String(value).padStart(2, '0'); }
function dateStamp(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
}
function clockText(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}
function dayText(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/* ---------------------------------------------- 使用记录字段全集
   筛选条件、表格列、列设置、导出共用同一套 key 与文案；显示文本走 usageCellText，
   排序与导出都以显示文本为准，枚举不会被按 code 排序。 */
function usageLabel(key: UsageKey): string {
  if (key === 'version') return t('templates.versionShort');
  if (key === 'taskId') return t('executionList.id');
  if (key === 'templateId') return t('templateUsage.templateId');
  if (key === 'type') return t('templateUsage.type');
  return t(`templates.${key}`);
}
function usageCellText(row: TemplateUsageRecord, key: string): string {
  if (key === 'type') return t(`templates.${row.type}`);
  return row[key as UsageKey] || '—';
}

/* ---------------------------------------------- 使用记录筛选 / 列 / 排序 */
const defaultUsageFilterSettings: { key: UsageKey; visible: boolean; disabled: boolean }[] =
  USAGE_KEYS.map(key => ({ key, visible: key !== 'user' && key !== 'used', disabled: key === 'name' }));
const usageFilterSettings = ref(defaultUsageFilterSettings.map(setting => ({ ...setting })));
const usageFilterSettingsOpen = ref(false);
const visibleUsageFilterKeys = computed<UsageKey[]>(() => usageFilterSettings.value.filter(setting => setting.visible).map(setting => setting.key));
const usageFilterSettingsItems = computed<ColumnSettingsItem[]>(() => usageFilterSettings.value.map(setting => ({ ...setting, label: usageLabel(setting.key) })));
const defaultUsageFilterItems = computed<ColumnSettingsItem[]>(() => defaultUsageFilterSettings.map(setting => ({ ...setting, label: usageLabel(setting.key) })));

const usageDraft = reactive<Partial<Record<UsageKey, string>>>({});
const usageApplied = ref<Partial<Record<UsageKey, string>>>({});
function applyUsageFilters() {
  usageApplied.value = { ...usageDraft }; current.value = 1;
  const {templateId,name,version,taskId,user,type,used} = usageApplied.value;
  if(used && !templateId && !name && !version && !taskId && !user)
    completeTaskQuery('section',{type:type || 'vehicle',status:'active',createdAt:used,executedAt:used},usageResultRows.value.length);
}
function resetUsageFilters() {
  for (const key of USAGE_KEYS) usageDraft[key] = '';
  usageApplied.value = {};
  current.value = 1;
}
function onUsageFilterSettingsChanged(next: ColumnSettingsItem[]) {
  usageFilterSettings.value = next.map(item => ({ key: item.key as UsageKey, visible: item.visible, disabled: item.key === 'name' }));
  const visible = new Set(visibleUsageFilterKeys.value);
  for (const key of USAGE_KEYS) {
    if (visible.has(key)) continue;
    delete usageDraft[key];
    delete usageApplied.value[key];
  }
  current.value = 1;
}

const USAGE_WIDTHS: Record<UsageKey, number> = { templateId: 145, name: 200, type: 160, version: 128, taskId: 150, user: 120, used: 180 };
const USAGE_ACTION_WIDTH = 160;
const defaultUsageColumnSettings: { key: UsageKey; visible: boolean; disabled: boolean }[] =
  USAGE_KEYS.map(key => ({ key, visible: true, disabled: key === 'name' }));
const usageColumnSettings = ref(defaultUsageColumnSettings.map(setting => ({ ...setting })));
const usageColumnSettingsOpen = ref(false);
const visibleUsageColumnKeys = computed<UsageKey[]>(() => usageColumnSettings.value.filter(setting => setting.visible).map(setting => setting.key));
const usageColumnSettingsItems = computed<ColumnSettingsItem[]>(() => usageColumnSettings.value.map(setting => ({ ...setting, label: usageLabel(setting.key) })));
const defaultUsageColumnItems = computed<ColumnSettingsItem[]>(() => defaultUsageColumnSettings.map(setting => ({ ...setting, label: usageLabel(setting.key) })));
function onUsageColumnSettingsChanged(next: ColumnSettingsItem[]) {
  usageColumnSettings.value = next.map(item => ({ key: item.key as UsageKey, visible: item.visible, disabled: item.key === 'name' }));
  if (usageSortField.value && !visibleUsageColumnKeys.value.includes(usageSortField.value)) {
    usageSortField.value = '';
    usageSortDirection.value = '';
  }
}

type SortDirection = '' | 'ascend' | 'descend';
const usageSortField = ref<UsageKey | ''>('');
const usageSortDirection = ref<SortDirection>('');
function compareUsageRows(a: TemplateUsageRecord, b: TemplateUsageRecord, key: UsageKey, direction: 'ascend' | 'descend'): number {
  const x = usageCellText(a, key);
  const y = usageCellText(b, key);
  const result = x.localeCompare(y, String(locale.value), { numeric: true, sensitivity: 'base' });
  return direction === 'descend' ? -result : result;
}
function handleUsageSort(dataIndex: unknown, direction: unknown) {
  if (!usage.value || typeof dataIndex !== 'string' || !USAGE_KEYS.includes(dataIndex as UsageKey)) return;
  const active = direction === 'ascend' || direction === 'descend';
  usageSortField.value = active ? dataIndex as UsageKey : '';
  usageSortDirection.value = active ? direction as SortDirection : '';
  current.value = 1;
}
const usageColumns = computed<TableColumnData[]>(() => [
  ...visibleUsageColumnKeys.value.map((key): TableColumnData => ({
    title: usageLabel(key),
    dataIndex: key,
    slotName: 'usageField',
    width: USAGE_WIDTHS[key],
    /* 模版编号等长业务编号会超出列宽：单行省略，避免溢出到相邻列造成重叠（与配置态列一致）；
       tooltip: true 令截断内容 hover 时以气泡全显（Arco AutoTooltip，仅溢出时出现）。 */
    ellipsis: true,
    tooltip: true,
    sortable: {
      sortDirections: ['ascend', 'descend'] as ('ascend' | 'descend')[],
      sortOrder: usageSortField.value === key ? usageSortDirection.value : '',
      sorter: true,
    },
  })),
  { title: t('templates.actions'), dataIndex: 'actions', slotName: 'actions', width: USAGE_ACTION_WIDTH, fixed: 'right' as const },
]);
const usageHorizontalWidth = computed(() => visibleUsageColumnKeys.value.reduce((sum, key) => sum + USAGE_WIDTHS[key], USAGE_ACTION_WIDTH));

const usageResultRows = computed<TemplateUsageRecord[]>(() => {
  const rows = usageRecords.value.filter(row => USAGE_KEYS.every((key) => {
    const value = usageApplied.value[key]?.trim();
    if (!value) return true;
    if (key === 'type') return row.type === value;
    if (key === 'used') return String(row.used ?? '').slice(0, 10) === value;
    return String(row[key] ?? '').toLowerCase().includes(value.toLowerCase());
  }));
  if (!usageSortField.value || !usageSortDirection.value) return rows;
  const key = usageSortField.value;
  const direction = usageSortDirection.value;
  return [...rows].sort((a, b) => compareUsageRows(a, b, key, direction));
});
const usagePagedRows = computed(() => usageResultRows.value.slice((current.value - 1) * pageSize.value, current.value * pageSize.value));
watch(usageResultRows, () => { if (usage.value) current.value = 1; });

/* ---------------------------------------------- 使用记录导出（DESIGN.md · Batch export baseline） */
const usageExportOpen = ref(false);
const usageExporting = ref(false);
function requestUsageExport() {
  if (usageExporting.value) return;
  if (!usageResultRows.value.length) { Message.info(t('templates.exportEmpty')); return; }
  usageExportOpen.value = true;
}
async function confirmUsageExport() {
  if (usageExporting.value || !usageResultRows.value.length) return;
  usageExporting.value = true;
  try {
    const headers = visibleUsageColumnKeys.value.map(key => ({ key, label: usageLabel(key) }));
    const blob = await makeTemplateExport({
      rows: usageResultRows.value,
      headers,
      sheetName: t('templates.usage'),
      display: usageCellText,
    });
    const now = new Date();
    taskCenter.addDownloadTask({
      id: `dl-${now.getTime()}`,
      module: 'templates',
      fileStamp: dateStamp(now),
      operator: t('templates.exportOperator'),
      time: clockText(now),
      status: 'processing',
      progress: 92,
      fileUrl: URL.createObjectURL(blob),
      fileName: `${t('templates.usage')}_${dayText(now)}.xlsx`,
    });
    usageExportOpen.value = false;
    Message.success(t('templates.exportCreated'));
    taskCenter.open('download');
  } catch {
    Message.error(t('templates.exportFailed'));
  } finally {
    usageExporting.value = false;
  }
}

/* ---------------------------------------------- 模版配置（2026-11-16 user decision）
   筛选 / 状态 / 行操作为 5 个 tab 统一契约；列表列按 tab 决定：
   车型配置不显示「模版类型 / 法规编号」，技术资料两者都显示，测试记录 / 报告 / 证书只显示法规编号。
   基础列含 适用区域 / 适用国家 / 适用车辆类型、人员字段（创建人 / 更新人默认隐藏），
   版本号为「最新版本号」、状态为「模版状态」。 */
type ConfigColumnKey = string;
type ConfigFilterKey = string;
const BASE_COLUMN_KEYS: readonly string[] = [
  'name', 'description', 'region', 'country', 'vehicleType',
  'status', 'version', 'createdBy', 'created', 'updatedBy', 'updated',
];
const AFTER_DESCRIPTION = BASE_COLUMN_KEYS.slice(2);
const COLUMN_KEYS_BY_TYPE: Record<string, readonly string[]> = {
  vehicle: BASE_COLUMN_KEYS,
  technical: ['name', 'description', 'type', 'regulation', ...AFTER_DESCRIPTION],
  testing: ['name', 'description', 'regulation', ...AFTER_DESCRIPTION],
  report: ['name', 'description', 'regulation', ...AFTER_DESCRIPTION],
  certificate: ['name', 'description', 'regulation', ...AFTER_DESCRIPTION],
};
const activeColumnKeys = computed<readonly string[]>(() => COLUMN_KEYS_BY_TYPE[active.value] ?? BASE_COLUMN_KEYS);
const CONFIG_FILTER_KEYS: readonly string[] = [
  'search', 'status', 'region', 'country', 'vehicleType',
  'version', 'createdBy', 'created', 'updatedBy', 'updated',
];
const CONFIG_SELECT_KEYS: readonly string[] = ['status', 'region', 'country', 'vehicleType', 'version'];
const CONFIG_DATE_KEYS: readonly string[] = ['created', 'updated'];
const CONFIG_WIDTHS: Record<ConfigColumnKey, number> = {
  name: 200, description: 240, type: 140, regulation: 160, region: 130, country: 130, vehicleType: 150,
  status: 120, version: 140, createdBy: 120, created: 180, updatedBy: 120, updated: 180,
};
const CONFIG_ACTION_WIDTH = 200;

/** 字段名与 i18n key 一一对应；使用记录视图的「版本号」由 usageLabel 单独隔离。 */
function configLabel(key: string): string { return t(`templates.${key}`); }
/** 枚举 code → 当前语言文案；未登记的 code 原样呈现，不把 i18n key 泄漏到单元格。 */
function optionText(group: 'regions' | 'countries' | 'vehicleTypes', code: string): string {
  if (!code) return '—';
  const key = `templates.${group}.${code}`;
  return te(key) ? t(key) : code;
}
function configCellText(row: TemplateRecord, key: string): string {
  if (key === 'type') return t(`templates.${row.type}`);
  if (key === 'status') return t(`templates.${row.status}`);
  if (key === 'region') return optionText('regions', row.region);
  if (key === 'country') return optionText('countries', row.country);
  if (key === 'vehicleType') return optionText('vehicleTypes', row.vehicleType);
  return String(row[key as keyof TemplateRecord] ?? '') || '—';
}
function configOptions(key: ConfigFilterKey): readonly string[] {
  if (key === 'status') return TEMPLATE_STATUS_CODES;
  if (key === 'region') return TEMPLATE_REGION_CODES;
  // 适用国家随适用区域联动：选了区域只给该区域国家，未选区域给全部。
  if (key === 'country') {
    const region = configDraft.region;
    return region ? (TEMPLATE_REGION_COUNTRY_MAP[region] ?? TEMPLATE_COUNTRY_CODES) : TEMPLATE_COUNTRY_CODES;
  }
  if (key === 'vehicleType') return TEMPLATE_VEHICLE_TYPE_CODES;
  if (key === 'version') return [...new Set(records.value.map(row => row.version))];
  return [];
}
function configOptionLabel(key: ConfigFilterKey, value: string): string {
  if (key === 'region') return optionText('regions', value);
  if (key === 'country') return optionText('countries', value);
  if (key === 'vehicleType') return optionText('vehicleTypes', value);
  if (key === 'version') return value;
  return t(`templates.${value}`);
}

/* 筛选 / 列设置：前 5 个筛选默认可见、后 5 个默认隐藏，列默认隐藏创建人 / 更新人，首项均锁定。
   隐藏筛选字段时同步清掉草稿与已应用条件；隐藏当前排序列时清空排序状态。 */
type ConfigSetting = { key: string; visible: boolean; disabled: boolean };
const defaultConfigFilterSettings: ConfigSetting[] = CONFIG_FILTER_KEYS.map((key, index) => ({ key, visible: index < 5, disabled: index === 0 }));
function buildColumnDefaults(keys: readonly string[]): ConfigSetting[] {
  return keys.map((key, index) => ({ key, visible: key !== 'createdBy' && key !== 'updatedBy', disabled: index === 0 }));
}
// 各 tab 列集合不同，设置按 tab 独立保存；隐藏创建人 / 更新人、首列锁定对所有 tab 一致。
const columnSettingsByType = ref<Record<string, ConfigSetting[]>>(
  Object.fromEntries(Object.entries(COLUMN_KEYS_BY_TYPE).map(([type, keys]) => [type, buildColumnDefaults(keys)])),
);
const configFilterSettings = ref(defaultConfigFilterSettings.map(item => ({ ...item })));
const configColumnSettings = computed<ConfigSetting[]>(() => columnSettingsByType.value[active.value] ?? buildColumnDefaults(BASE_COLUMN_KEYS));
const configFilterSettingsOpen = ref(false);
const configColumnSettingsOpen = ref(false);
const visibleConfigFilterKeys = computed<string[]>(() => configFilterSettings.value.filter(item => item.visible).map(item => item.key));
const visibleConfigColumnKeys = computed<string[]>(() => configColumnSettings.value.filter(item => item.visible).map(item => item.key));
const configFilterSettingsItems = computed<ColumnSettingsItem[]>(() => configFilterSettings.value.map(item => ({ ...item, label: configLabel(item.key) })));
const configColumnSettingsItems = computed<ColumnSettingsItem[]>(() => configColumnSettings.value.map(item => ({ ...item, label: configLabel(item.key) })));
const defaultConfigFilterItems = computed<ColumnSettingsItem[]>(() => defaultConfigFilterSettings.map(item => ({ ...item, label: configLabel(item.key) })));
const defaultConfigColumnItems = computed<ColumnSettingsItem[]>(() => buildColumnDefaults(activeColumnKeys.value).map(item => ({ ...item, label: configLabel(item.key) })));

const configDraft = reactive<Partial<Record<string, string>>>({});
const configApplied = ref<Partial<Record<string, string>>>({});
const configHasApplied = computed(() => CONFIG_FILTER_KEYS.some(key => Boolean(configApplied.value[key])));

/* 适用区域 ↔ 适用国家联动（2026-11-23 用户裁决）：
   先选国家后选区域时，已选国家不属于新区域则清除、属于则保留；
   清空区域时国家选项恢复为全部，已选国家不清。 */
watch(() => configDraft.region, (region) => {
  if (!region) return;
  const allowed = TEMPLATE_REGION_COUNTRY_MAP[region];
  if (!allowed) return;
  if (configDraft.country && !allowed.includes(configDraft.country)) configDraft.country = '';
});

function applyConfigFilters() { configApplied.value = { ...configDraft }; current.value = 1; fillTemplates(active.value,configApplied.value,configResultRows.value.length); }
function resetConfigFilters() {
  for (const key of CONFIG_FILTER_KEYS) configDraft[key] = '';
  configApplied.value = {};
  current.value = 1;
}
function onConfigFilterSettingsChanged(next: ColumnSettingsItem[]) {
  const locked = CONFIG_FILTER_KEYS[0];
  configFilterSettings.value = next.map(item => ({ key: item.key, visible: item.visible, disabled: item.key === locked }));
  const visible = new Set(visibleConfigFilterKeys.value);
  for (const key of CONFIG_FILTER_KEYS) {
    if (visible.has(key)) continue;
    delete configDraft[key];
    delete configApplied.value[key];
  }
  current.value = 1;
}
function onConfigColumnSettingsChanged(next: ColumnSettingsItem[]) {
  const locked = activeColumnKeys.value[0];
  columnSettingsByType.value[active.value] = next.map(item => ({ key: item.key, visible: item.visible, disabled: item.key === locked }));
  if (configSortField.value && !visibleConfigColumnKeys.value.includes(configSortField.value)) {
    configSortField.value = '';
    configSortDirection.value = '';
  }
}

/* 排序：比较值取显示文本；数据层在过滤后、分页前重排，Arco 与数据层共用同一比较函数，
   sortOrder 受控，列设置重算与翻页都不丢方向。 */
const configSortField = ref<ConfigColumnKey | ''>('');
const configSortDirection = ref<SortDirection>('');
function compareConfigRows(a: TemplateRecord, b: TemplateRecord, key: ConfigColumnKey, direction: 'ascend' | 'descend'): number {
  const x = configCellText(a, key);
  const y = configCellText(b, key);
  const result = x.localeCompare(y, String(locale.value), { numeric: true, sensitivity: 'base' });
  return direction === 'descend' ? -result : result;
}
function handleConfigSort(dataIndex: unknown, direction: unknown) {
  if (usage.value || typeof dataIndex !== 'string' || !activeColumnKeys.value.includes(dataIndex)) return;
  const active = direction === 'ascend' || direction === 'descend';
  configSortField.value = active ? dataIndex : '';
  configSortDirection.value = active ? direction as SortDirection : '';
  current.value = 1;
}
function handleSort(dataIndex: unknown, direction: unknown) {
  handleUsageSort(dataIndex, direction);
  handleConfigSort(dataIndex, direction);
}
const configColumns = computed<TableColumnData[]>(() => [
  ...visibleConfigColumnKeys.value.map((key): TableColumnData => ({
    title: configLabel(key),
    dataIndex: key,
    slotName: 'configField',
    width: CONFIG_WIDTHS[key],
    fixed: key === visibleConfigColumnKeys.value[0] ? 'left' as const : undefined,
    ellipsis: true,
    sortable: {
      sortDirections: ['ascend', 'descend'] as ('ascend' | 'descend')[],
      sortOrder: configSortField.value === key ? configSortDirection.value : '',
      sorter: (a, b, extra) => compareConfigRows(a as unknown as TemplateRecord, b as unknown as TemplateRecord, key, extra.direction),
    },
  })),
  { title: t('templates.actions'), dataIndex: 'actions', slotName: 'actions', width: CONFIG_ACTION_WIDTH, fixed: 'right' as const },
]);
const configHorizontalWidth = computed(() => visibleConfigColumnKeys.value.reduce((sum, key) => sum + CONFIG_WIDTHS[key], CONFIG_ACTION_WIDTH));

const configResultRows = computed<TemplateRecord[]>(() => {
  const rows = records.value.filter(row => row.type === active.value && CONFIG_FILTER_KEYS.every((key) => {
    const value = configApplied.value[key];
    if (!value) return true;
    if (key === 'search') return `${row.name} ${row.description}`.toLowerCase().includes(value.toLowerCase());
    const cell = String(row[key as keyof TemplateRecord] ?? '');
    if (CONFIG_DATE_KEYS.includes(key)) return cell.slice(0, 10) === value;
    if (CONFIG_SELECT_KEYS.includes(key)) return cell === value;
    return cell.toLowerCase().includes(value.toLowerCase());
  }));
  if (!configSortField.value || !configSortDirection.value) return rows;
  const key = configSortField.value;
  const direction = configSortDirection.value;
  return [...rows].sort((a, b) => compareConfigRows(a, b, key, direction));
});
const configPagedRows = computed(() => configResultRows.value.slice((current.value - 1) * pageSize.value, current.value * pageSize.value));
watch(configResultRows, () => { if (!usage.value) current.value = 1; });

/* ---------------------------------------------- 配置态导出（DESIGN.md · Batch export baseline） */
const configExportOpen = ref(false);
const configExporting = ref(false);
function requestConfigExport() {
  if (configExporting.value) return;
  if (!configResultRows.value.length) { Message.info(t('templates.configExportEmpty')); return; }
  configExportOpen.value = true;
}
async function confirmConfigExport() {
  if (configExporting.value || !configResultRows.value.length) return;
  configExporting.value = true;
  try {
    const headers = visibleConfigColumnKeys.value.map(key => ({ key, label: configLabel(key) }));
    const blob = await makeTemplateExport({
      rows: configResultRows.value,
      headers,
      sheetName: t('templates.config'),
      display: (row, key) => configCellText(row, key),
    });
    const now = new Date();
    taskCenter.addDownloadTask({
      id: `dl-${now.getTime()}`,
      module: 'templates',
      fileStamp: dateStamp(now),
      operator: t('templates.exportOperator'),
      time: clockText(now),
      status: 'processing',
      progress: 92,
      fileUrl: URL.createObjectURL(blob),
      fileName: `${t('templates.config')}_${dayText(now)}.xlsx`,
    });
    configExportOpen.value = false;
    Message.success(t('templates.exportCreated'));
    taskCenter.open('download');
  } catch {
    Message.error(t('templates.exportFailed'));
  } finally {
    configExporting.value = false;
  }
}

/* ---------------------------------------------- 配置态导入（DESIGN.md · Batch import baseline）
   双工作表导入模版（2026-12-25 字段对齐裁决）：字段与「新增模版」表单逐列对齐。
   「模版信息」= 当前页签类型 basicKeys 的全部字段（顺序、标签、必填星号与基本信息表单一致）；
   「配置信息」= 编辑器固定列 + 当前类型 extraKeys 列（顺序、标签与配置信息表格一致）+ 表头字段辅助列。
   打开弹窗即预生成，下载动作从用户点击同步发起；提交后按当前类型 tab 写入主数据并登记任务。
   行级校验：有效模版入库（待提交），失败行计入错误数据工作簿可在任务抽屉下载。 */
const importOpen = ref(false);
const importing = ref(false);
const importFiles = ref<FileItem[]>([]);
const importTemplateBlob = ref<Blob | null>(null);

/** 与 VehicleTemplateEditor.basicKeys 同序、同字段（含按类型裁剪）。 */
function importBasicKeys(type: string): string[] {
  return [
    'name',
    ...(type === 'technical' ? ['regulationType'] : []),
    ...(type !== 'vehicle' ? ['regulation'] : []),
    'region', 'country', 'vehicleType', 'version', 'baseVersion',
    ...(TEMPLATE_REFERENCE_KEYS[type] || []),
    'description', 'versionNote',
  ];
}
/** 与 VehicleTemplateEditor.extraKeys 同序、同字段。 */
function importExtraKeys(type: string): string[] {
  switch (type) {
    case 'vehicle': return ['tag'];
    case 'technical': return ['tag', 'partsCertificate', 'vehicle'];
    case 'testing': return ['tag', 'technical', 'note'];
    case 'report': return ['tag', 'technical', 'testing', 'note'];
    case 'certificate': return ['tag', 'technical', 'report', 'note'];
    default: return ['tag', 'note'];
  }
}
/** 与 VehicleTemplateEditor.basicLabel 完全一致的字段标签口径。 */
const BASIC_EDITOR_KEYS = ['versionNote', 'baseVersion', 'version', 'regulationType', 'refVehicle', 'refTechnical', 'refTesting', 'refReport'];
function importBasicLabel(key: string) { return BASIC_EDITOR_KEYS.includes(key) ? t(`templateEditor.${key}`) : t(`templates.${key}`); }
/** 基本信息表单中非必填的字段（与 a-form-item :required 一致）。 */
const OPTIONAL_BASIC_KEYS = ['description', 'versionNote', 'baseVersion'];
/** 「表头字段」辅助列：编辑器在格式=表格时通过弹窗设置，导入文件用此列表达。 */
const IMPORT_COLUMNS_KEY = 'columns';

/** 导入模版的表头标签、列 key 与工作表名称：随当前类型 tab 与新增模版表单一致。 */
const importSheetLabels = computed<TemplateImportSheetLabels>(() => {
  const type = active.value;
  const basicKeys = importBasicKeys(type);
  const extraKeys = importExtraKeys(type);
  const entryKeys = ['template', 'number', 'name', 'format', ...extraKeys, IMPORT_COLUMNS_KEY];
  const regulation = TEMPLATE_REGULATIONS[0]!;
  const region = regulationRegionOf(regulation);
  const sample: Record<string, string> = {
    name: '示例模版（可删除此行）',
    regulationType: t('templateEditor.basicRegulation'), regulation,
    region: t(`templates.regions.${region}`), country: t(`templates.countries.${regulationCountryOf(regulation, region)}`), vehicleType: t('templates.vehicleTypes.m1n1'),
    version: 'V1.0.0', baseVersion: '', refVehicle: '', refTechnical: '', refTesting: '', refReport: '',
    description: '示例描述', versionNote: '',
  };
  const entrySample: Record<string, string> = {
    template: '示例模版（可删除此行）', number: '01', name: '整备质量（kg）', format: t('templates.number'),
    tag: '项目经理', partsCertificate: t('templateEditor.no'), vehicle: '', technical: '', testing: '', report: '', note: '',
    [IMPORT_COLUMNS_KEY]: '尺寸项目|数值（mm）',
  };
  return {
    sheetBasic: t('templateImport.sheetBasic'),
    sheetEntries: t('templateImport.sheetEntries'),
    basicKeys,
    basic: basicKeys.map(key => `${importBasicLabel(key)}${OPTIONAL_BASIC_KEYS.includes(key) ? '' : ' *'}`),
    entryKeys,
    entries: [
      `${t('templates.name')} *`,
      `${t('templateEditor.number')} *`,
      `${t('templateEditor.configItem')} *`,
      `${t('templateEditor.configFormat')} *`,
      ...extraKeys.map(key => `${t(`templateEditor.${key}`)}${['tag', 'partsCertificate'].includes(key) ? ' *' : ''}`),
      t('templateImport.entryColumnsField'),
    ],
    basicSample: basicKeys.map(key => sample[key] ?? ''),
    entrySample: entryKeys.map(key => entrySample[key] ?? ''),
  };
});

/** 下拉字段：接受 code 或与编辑器一致的显示文案，返回 code。 */
function codeFromLabel(codes: readonly string[], label: string, labelOf: (code: string) => string): string {
  const text = label.trim();
  if (!text) return '';
  if (codes.includes(text)) return text;
  for (const code of codes) if (labelOf(code) === text) return code;
  return '';
}
function importFormatCode(label: string): string {
  const text = label.trim();
  const lower = text.toLowerCase();
  if (['text', 'number', 'ordered', 'table', 'rich'].includes(lower)) return lower;
  for (const code of ['text', 'number', 'ordered', 'table', 'rich']) {
    // 格式文案来源：templates.text/number/table/rich；有序编号为 templateEditor.ordered
    const labelKey = code === 'ordered' ? 'templateEditor.ordered' : `templates.${code}`;
    if (te(labelKey) && t(labelKey) === text) return code;
  }
  return '';
}
function importTagId(label: string): string {
  const text = label.trim();
  if (!text) return '';
  return tagRecords.value.find(record => record.id === text || record.name === text)?.id || '';
}
function importYesNo(label: string): string {
  const text = label.trim().toLowerCase();
  if (text === 'yes' || text === t('templateEditor.yes')) return 'yes';
  if (text === 'no' || text === t('templateEditor.no')) return 'no';
  return '';
}

type ImportRecordResult = { record: TemplateRecord } | { error: string };
/**
 * 校验并将一行「模版信息」转为 TemplateRecord，字段口径与新增/编辑表单一致。
 * 失败时返回原因码（对应 templateImport.errorReasons）。
 */
function buildImportedRecord(row: TemplateImportRow, type: string, now: Date, index: number): ImportRecordResult {
  const c = row.cells;
  const name = (c.name || '').trim();
  if (!name) return { error: 'required' };
  if (name.length > 20 || (c.description || '').length > 200 || (c.versionNote || '').length > 200 || (c.version || '').length > 20) return { error: 'length' };
  const version = (c.version || '').trim() || 'V1.0.0';
  // 版本号不可与同类型已完成版本或历史版本重复（与编辑器 save 校验一致）
  if (records.value.some(item => item.type === type && (item.version === version || item.history?.some(history => history.version === version)))) return { error: 'version' };

  const scoped = type !== 'vehicle';
  let regulation = '';
  if (scoped) {
    regulation = (c.regulation || '').trim();
    if (!(TEMPLATE_REGULATIONS as readonly string[]).includes(regulation)) return { error: 'regulation' };
  }
  let regulationType = '';
  if (type === 'technical') {
    const text = (c.regulationType || '').trim();
    if (text === 'basic' || text === t('templateEditor.basicRegulation')) regulationType = 'basic';
    else if (text === 'single' || text === t('templateEditor.single')) regulationType = 'single';
    else return { error: 'regulationType' };
  }
  const region = codeFromLabel(TEMPLATE_REGION_CODES, c.region || '', code => t(`templates.regions.${code}`));
  if (!region) return { error: 'region' };
  if (scoped && regulationRegionOf(regulation) !== region) return { error: 'region' };
  const country = codeFromLabel(TEMPLATE_COUNTRY_CODES, c.country || '', code => t(`templates.countries.${code}`));
  if (!country || !(TEMPLATE_REGION_COUNTRY_MAP[region] || []).includes(country)) return { error: 'country' };
  if (scoped && regulationCountryOf(regulation, region) !== country) return { error: 'country' };
  const vehicleType = codeFromLabel(TEMPLATE_VEHICLE_TYPE_CODES, c.vehicleType || '', code => t(`templates.vehicleTypes.${code}`));
  if (!vehicleType) return { error: 'vehicleType' };

  const record: TemplateRecord = {
    id: `TPL-IMP-${now.getTime()}-${index}`,
    type, name, description: (c.description || '').trim() || '—', regulation: regulation || '—',
    region, country, vehicleType, version, status: 'submitting',
    createdBy: currentUser.value, created: dayText(now), updatedBy: currentUser.value, updated: dayText(now), submitter: currentUser.value,
    entries: [],
  };
  if (regulationType) record.regulationType = regulationType;
  if ((c.versionNote || '').trim()) record.versionNote = c.versionNote.trim();

  // 基础版本：同类型已完成历史模版，按 id / 名称+版本号 / 名称匹配
  const baseText = (c.baseVersion || '').trim();
  if (baseText) {
    const base = records.value.find(item => item.type === type && item.status === 'completed'
      && (item.id === baseText || item.name === baseText || `${item.name}  ${item.version}` === baseText));
    if (!base) return { error: 'baseVersion' };
    record.baseVersion = base.id;
  }
  // 模版级引用：对应类型的已完成未停用模版；法规约束类型须同法规（与编辑器 references 一致）
  for (const refKey of TEMPLATE_REFERENCE_KEYS[type] || []) {
    const text = (c[refKey] || '').trim();
    if (!text) return { error: 'templateRef' };
    const refType = REF_KEY_TO_TYPE[refKey];
    const candidate = records.value.find(item => item.type === refType && item.status === 'completed' && !item.disabled
      && (item.id === text || item.name === text || `${item.name}  ${item.version}` === text));
    if (!candidate) return { error: 'templateRef' };
    if (['testing', 'report', 'certificate'].includes(type) && regulation
      && candidate.regulation !== regulation
      && !(refType === 'technical' && records.value.find(up => up.id === candidate.refTechnical)?.regulation === regulation)) return { error: 'templateRef' };
    (record as unknown as Record<string, unknown>)[refKey] = candidate.id;
  }
  return { record };
}

type ImportEntryResult = { entry: Entry; refs: { key: string; text: string }[] } | { error: string };
/** 校验并将一行「配置信息」转为 Entry；引用列先收集，第二遍统一解析。 */
function buildImportedEntry(row: TemplateImportEntryRow, type: string): ImportEntryResult {
  const c = row.cells;
  const number = (c.number || '').trim();
  const name = (c.name || '').trim();
  if (!number || !name) return { error: 'required' };
  if (number.length > 50 || name.length > CONFIG_ITEM_MAX_LENGTH) return { error: 'length' };
  const format = importFormatCode(c.format || '');
  if (!format) return { error: 'format' };
  const tag = importTagId(c.tag || '');
  if (!tag) return { error: 'tag' };
  let columns: string[] | undefined;
  if (format === 'table') {
    columns = (c[IMPORT_COLUMNS_KEY] || '').split(/[|｜]/).map(value => value.trim());
    if (!columns.length || columns.some(column => !column) || new Set(columns).size !== columns.length) return { error: 'columns' };
  }
  const entry: Entry = {
    id: `imp-${row.row}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name, number, format, note: (c.note || '').trim(), tag,
    ...(columns ? { columns } : {}),
  };
  if (type === 'technical') {
    const partsCertificate = importYesNo(c.partsCertificate || '');
    if (!partsCertificate) return { error: 'partsCertificate' };
    entry.partsCertificate = partsCertificate;
  }
  const refs: { key: string; text: string }[] = [];
  for (const key of importExtraKeys(type)) {
    if (!['vehicle', 'technical', 'testing', 'report'].includes(key)) continue;
    const text = (c[key] || '').trim();
    if (text) refs.push({ key, text });
  }
  // 报告类型技术资料字段与测试记录字段互斥；证书类型至多一个引用字段且非有序编号（与编辑器校验一致）
  if (type === 'report' && refs.some(ref => ref.key === 'technical') && refs.some(ref => ref.key === 'testing')) return { error: 'reference' };
  if (type === 'certificate' && (refs.length > 1 || (refs.length && format === 'ordered'))) return { error: 'reference' };
  return { entry, refs };
}

/** 错误数据工作簿：错误说明列置首列（表头加粗、数据行红字），随后回显两工作表全部原始列。 */
async function makeImportErrorWorkbook(errorHeaders: string[], errorRows: (string | number)[][]): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Errors');
  sheet.addRow(errorHeaders);
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).height = 26;
  sheet.columns = errorHeaders.map((_, index) => ({ width: index === 0 ? 40 : 18 }));
  for (const row of errorRows) {
    const added = sheet.addRow(row);
    added.getCell(1).font = { color: { argb: 'FFFF0000' } };
  }
  return new Blob([await workbook.xlsx.writeBuffer() as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function importErrorReason(code: string): string {
  const key = `templateImport.errorReasons.${code}`;
  return te(key) ? t(key) : code;
}

/** 引用单元格格式：「上游模版名称 / 配置项名称」（同时兼容「模版名称::配置项名称」）。 */
function parseReferenceText(text: string): { templateName: string; entryName: string } | null {
  const match = text.trim().match(/^(.*?)\s*(?:\/\/|::|\/|／)\s*(.+)$/);
  if (!match) return null;
  return { templateName: match[1]!.trim(), entryName: match[2]!.trim() };
}

function openImport() {
  importOpen.value = true;
  importFiles.value = [];
  importTemplateBlob.value = null;
  void makeTemplateImportTemplate(importSheetLabels.value).then(blob => { importTemplateBlob.value = blob; });
}
function onImportFilesChange(fileList: FileItem[]) { importFiles.value = fileList.slice(-1); }
function downloadImportTemplate() {
  if (!importTemplateBlob.value) { Message.error(t('templates.importFailed')); return; }
  const url = URL.createObjectURL(importTemplateBlob.value);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${t('templates.importTemplate')}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function confirmImport() {
  if (importing.value) return;
  const file = importFiles.value[0]?.file;
  if (!file) { Message.warning(t('templates.importEmpty')); return; }
  if (!file.name.toLowerCase().endsWith('.xlsx')) { Message.error(t('templates.importInvalid')); return; }
  if (file.size > 20 * 1024 * 1024) { Message.error(t('templateImport.size')); return; }
  importing.value = true;
  try {
    let parsed: TemplateImportResult;
    try {
      parsed = await parseTemplateImportFile(file, importSheetLabels.value);
    } catch (error) {
      if (String((error as Error)?.message || '').startsWith('missing-')) { Message.error(t('templateImport.badHeader')); return; }
      throw error;
    }
    if (!parsed.rows.length && !parsed.orphanEntries.length) { Message.error(t('templates.importNoRows')); return; }

    const labels = importSheetLabels.value;
    const type = active.value;
    const now = new Date();
    const errorHeaders = [
      t('taskCenter.errorColumn'), t('templateImport.errorSheet'), t('templateImport.errorRow'), t('templates.name'),
      ...labels.basic.map(label => `${labels.sheetBasic}·${label}`),
      ...labels.entries.map(label => `${labels.sheetEntries}·${label}`),
    ];
    const errorRows: (string | number)[][] = [];
    let failCount = 0;
    const fail = (reason: string, sheet: string, rowNumber: number, templateName: string, basicCells?: Record<string, string>, entryCells?: Record<string, string>) => {
      failCount += 1;
      errorRows.push([
        importErrorReason(reason), sheet, rowNumber, templateName,
        ...labels.basicKeys.map(key => basicCells?.[key] ?? ''),
        ...labels.entryKeys.map(key => entryCells?.[key] ?? ''),
      ]);
    };

    // 第一遍：模版基本字段与配置项基础校验（不解析跨模版引用）
    const created: TemplateRecord[] = [];
    const rowByRecord = new Map<string, TemplateImportRow>();
    const pending: { record: TemplateRecord; entry: Entry; key: string; text: string; entryRow: TemplateImportEntryRow }[] = [];
    parsed.rows.forEach((row, index) => {
      const built = buildImportedRecord(row, type, now, index);
      if ('error' in built) { fail(built.error, labels.sheetBasic, row.row, row.name, row.cells); return; }
      const record = built.record;
      // 基础版本且本行无配置项时，继承其配置项（与编辑器 inherit 一致）
      if (record.baseVersion && !row.entries.length) {
        const base = records.value.find(item => item.id === record.baseVersion);
        if (base) record.entries = structuredClone(toRaw(base.entries));
      }
      rowByRecord.set(record.id, row);
      created.push(record);
      for (const entryRow of row.entries) {
        const result = buildImportedEntry(entryRow, type);
        if ('error' in result) { fail(result.error, labels.sheetEntries, entryRow.row, entryRow.template, undefined, entryRow.cells); continue; }
        record.entries.push(result.entry);
        for (const ref of result.refs) pending.push({ record, entry: result.entry, key: ref.key, text: ref.text, entryRow });
      }
    });
    for (const entry of parsed.orphanEntries) fail('orphan', labels.sheetEntries, entry.row, entry.template, undefined, entry.cells);

    // 第二遍：解析跨模版引用（2026-12-25 用户裁决：同文件优先，其次系统已有）
    const findSource = (templateName: string, entryName: string, refType: string) => {
      const inFile = created.filter(candidate => candidate.type === refType && candidate.name === templateName);
      for (const candidate of inFile) {
        const entry = candidate.entries.find(item => item.name === entryName);
        if (entry) return { template: candidate, entry };
      }
      const existing = records.value.filter(candidate => candidate.type === refType && candidate.status === 'completed' && !candidate.disabled && candidate.name === templateName);
      for (const candidate of existing) {
        const entry = candidate.entries.find(item => item.name === entryName);
        if (entry) return { template: candidate, entry };
      }
      return null;
    };
    for (const item of pending) {
      const parsedRef = parseReferenceText(item.text);
      // 引用列 key 即上游模版类型 code（vehicle / technical / testing / report）
      const source = parsedRef ? findSource(parsedRef.templateName, parsedRef.entryName, item.key) : null;
      const mismatch = source && type === 'certificate'
        && (source.entry.format !== item.entry.format
          || (item.entry.format === 'table' && JSON.stringify(source.entry.columns) !== JSON.stringify(item.entry.columns)));
      if (!source || mismatch) {
        item.record.entries = item.record.entries.filter(entry => entry.id !== item.entry.id);
        fail('reference', labels.sheetEntries, item.entryRow.row, item.entryRow.template, undefined, item.entryRow.cells);
        continue;
      }
      (item.entry as unknown as Record<string, unknown>)[item.key] = source.entry.id;
      const templateRefField = FIELD_TO_REF_KEY[item.key];
      if (templateRefField && !item.record[templateRefField as 'refVehicle' | 'refTechnical' | 'refTesting' | 'refReport']) {
        (item.record as unknown as Record<string, unknown>)[templateRefField] = source.template.id;
      }
    }

    // 模版级检验：无有效配置项的模版不落库（避免空壳记录）
    const okRows = created.filter(record => {
      if (!record.entries.length) {
        const row = rowByRecord.get(record.id);
        fail('noEntry', labels.sheetBasic, row?.row ?? 0, record.name, row?.cells);
        return false;
      }
      return true;
    });
    if (okRows.length) records.value.unshift(...okRows);

    const errorBlob = failCount ? await makeImportErrorWorkbook(errorHeaders, errorRows) : undefined;
    taskCenter.addImportTask({
      id: `imp-${now.getTime()}`,
      module: 'templates',
      fileStamp: `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`,
      operator: currentUser.value,
      time: clockText(now),
      status: 'processing',
      progress: 60,
      total: okRows.length + failCount,
      ok: okRows.length,
      fail: failCount,
      errorUrl: errorBlob ? URL.createObjectURL(errorBlob) : undefined,
      errorName: errorBlob ? `${t('templates.config')}_导入错误数据_${dayText(now)}_${dateStamp(now).slice(8)}.xlsx` : undefined,
    });
    importOpen.value = false;
    current.value = 1;
    Message.success(t('templates.importSuccess'));
    taskCenter.open('import');
  } catch {
    Message.error(t('templates.importFailed'));
  } finally {
    importing.value = false;
  }
}

/* ---------------------------------------------- 状态机与行操作（2026-11-16 user decision）
   5 个类型 tab 统一：5 态对应固定操作集；审批中的提交人 / 审批人视角采用默认提交人视角
   （提交人：详情 / 撤回 / 复制；审批人：详情 / 审批 / 复制）。
   超过两个动作时按 DESIGN.md · Row action overflow，前两个直显，其余收进 hover 触发的「…」下拉，
   删除项为 danger 语义色。 */
type RowAction = 'view' | 'edit' | 'copy' | 'delete' | 'withdraw' | 'approve';
function configRowActions(row: TemplateRecord): RowAction[] {
  switch (row.status) {
    case 'submitting': return ['view', 'edit', 'copy', 'delete'];
    // 审批中按身份判定（提交人专属撤回、审批人专属审批、同一人三键）：前 2 个动作直显，其余进「…」溢出。
    case 'reviewing': {
      const acts: RowAction[] = ['view'];
      if (isSubmitter(row)) acts.push('withdraw');
      if (isReviewer(row)) acts.push('approve');
      acts.push('copy', 'delete');
      return acts;
    }
    case 'completed': return ['view', 'copy', 'delete'];
    case 'rejected': return ['view', 'edit', 'copy', 'delete'];
    case 'withdrawn': return ['view', 'edit', 'copy', 'delete'];
    default: return ['view'];
  }
}
/** 审批中行把全部业务操作（详情/撤回/审批）直显、复制/删除进「更多」，与证书管理同款；其余状态沿用前 2 项直显。 */
function directActions(row: TemplateRecord): RowAction[] {
  const available = configRowActions(row);
  return available.length > 3 ? available.slice(0, 2) : available;
}
function overflowActions(row: TemplateRecord): RowAction[] {
  const available = configRowActions(row);
  return available.length > 3 ? available.slice(2) : [];
}

function localFlowChanged(flow:ApprovalFlow) {
 if(!selected.value)return;const stored=records.value.find(row=>row.id===selected.value!.id);if(!stored)return;
 const row=structuredClone(toRaw(stored));row.approvalFlow=flow;const status=flow.rounds.at(-1)!.status;row.status=status==='active'?'reviewing':status==='approved'?'completed':status;row.events=approvalExampleEvents(flow);
 commitTemplateRecords(records.value.map(item=>item.id===row.id?row:item));
}
function workflowChanged(binding:ApprovalBinding) {
 if(!binding.current || !selected.value)return;
 const stored=records.value.find(row=>row.id===selected.value!.id);if(!stored)return;
 const flow=bindingApprovalFlow(binding);const status=approvalBindingStatus(binding);
 if(JSON.stringify(stored.approvalFlow??null)===JSON.stringify(flow) && (!status||stored.status===status))return;
 const row=structuredClone(toRaw(stored));row.approvalFlow=flow??undefined;if(status)row.status=status;if(flow)row.events=[...(row.events??[]).filter(event=>['create','created','draft'].includes(event.action)),...approvalExampleEvents(flow)];
 commitTemplateRecords(records.value.map(item=>item.id===row.id?row:item));
}
const detailRecord = computed(() => selected.value && (records.value.find(row => row.id === selected.value!.id) || selected.value));
const detailActions = computed(() => detailRecord.value ? configRowActions(detailRecord.value).filter(action => action !== 'view' && !((approvalBridgeEnabled || detailRecord.value?.approvalFlow) && ['withdraw','approve'].includes(action))) : []);
const detailExtras = computed(() => detailActions.value.filter(action => !['edit','withdraw','approve'].includes(action)));
function openDetailDecision(result: 'pass' | 'reject') {
  if (!detailRecord.value || !isReviewer(detailRecord.value) || detailRecord.value.status !== 'reviewing') return;
  approveTarget.value = detailRecord.value; approveResult.value = result; approveOpinion.value = ''; approvalError.value = false;
  nextTick(() => document.getElementById('template-approval-opinion')?.focus());
}
watch(records, rows => {
  if (!editing.value && selected.value) {
    const stored = rows.find(row => row.id === selected.value!.id);
    if (stored) { selected.value = structuredClone(toRaw(stored)); baseline.value = JSON.stringify(selected.value); }
  }
}, { deep: true });
function actionLabel(action: RowAction): string { return t(`templates.${action}`); }

const deleteTarget = ref<TemplateRecord>();
const withdrawTarget = ref<TemplateRecord>();
const approveTarget = ref<TemplateRecord>();
const approveResult = ref('');
const approveOpinion = ref('');
const approvalError = ref(false);
function closeApprove() { approveTarget.value = undefined; }

function copyRow(row: TemplateRecord) {
  const now = new Date();
  const copy: TemplateRecord = {
    ...structuredClone(toRaw(row)),
    id: `TPL-${now.getTime()}`,
    name: row.name,
    history: [],
    events: [],
    approvalFlow: undefined,
    status: 'submitting',
    disabled: false,
    createdBy: currentUser.value,
    created: dayText(now),
    updatedBy: currentUser.value,
    updated: dayText(now),
    submitter: currentUser.value,
  };
  selected.value = copy;
  editing.value = true;
  copying.value = true;
  baseline.value = JSON.stringify(copy);
}
function runAction(action: RowAction, row: TemplateRecord) {
  if (action === 'view') { open(row, false); return; }
  if (action === 'edit') { open(row, true); return; }
  if (action === 'copy') { copyRow(row); return; }
  if (action === 'delete') { if (!templateDeletable(row)) dependencyTarget.value = row; else deleteTarget.value = row; return; }
  if (action === 'withdraw') { if(approvalBridgeEnabled || row.approvalFlow){open(row,false);return;}withdrawTarget.value = row; return; }
  if (action === 'approve') { open(row, false); return; }
}
function onRowMoreSelect(value: unknown, row: TemplateRecord) {
  if (typeof value === 'string') runAction(value as RowAction, row);
}
function closeDelete(open: boolean) { if (!open) deleteTarget.value = undefined; }
function closeWithdraw(open: boolean) { if (!open) withdrawTarget.value = undefined; }
function confirmDelete() {
  const target = deleteTarget.value;
  if (!target) return;
  if (!templateDeletable(target)) { dependencyTarget.value = target; deleteTarget.value = undefined; return; }
  const deleted = JSON.parse(localStorage.getItem('hmg-template-deleted-v1') || '[]') as string[];
  try {
    localStorage.setItem('hmg-template-deleted-v1', JSON.stringify([...new Set([...deleted, target.id])]));
    commitTemplateRecords(records.value.filter(row => row.id !== target.id));
  } catch {
    try { localStorage.setItem('hmg-template-deleted-v1', JSON.stringify(deleted)); } catch { /* Keep the confirmation open for recovery. */ }
    Message.error(t('techExecution.failed')); return;
  }
  deleteTarget.value = undefined;
  if (selected.value?.id === target.id) selected.value = undefined;
  Message.success(t('templates.deleted'));
}
function confirmWithdraw() {
  const target = withdrawTarget.value;
  const stored = target && records.value.find(item => item.id === target.id);
  if (!stored || stored.status !== 'reviewing' || !isSubmitter(stored)) { Message.error(t('techExecution.changed')); return; }
  const row = structuredClone(toRaw(stored));
  if (row) {
    (row.events ||= []).push({ action: 'withdraw', actor: currentUser.value, time: clockText(new Date()) });
    row.status = 'withdrawn';
    row.updatedBy = currentUser.value;
    row.updated = dayText(new Date());
  }
  try { commitTemplateRecords(records.value.map(item => item.id === row.id ? row : item)); } catch { Message.error(t('techExecution.failed')); return; }
  withdrawTarget.value = undefined;
  Message.success(t('templates.withdrawnMsg'));
}
function confirmApprove() {
  if (!approveResult.value || (approveResult.value === 'reject' && !approveOpinion.value.trim()) || Array.from(approveOpinion.value).length > 200) { approvalError.value = true; nextTick(() => document.getElementById('template-approval-opinion')?.focus()); return; }
  const target = approveTarget.value;
  const stored = target && records.value.find(item => item.id === target.id);
  if (!stored || stored.status !== 'reviewing' || !isReviewer(stored)) { Message.error(t('techExecution.changed')); return; }
  const row = structuredClone(toRaw(stored));
  if (row) {
    (row.events ||= []).push({ action: approveResult.value === 'pass' ? 'approved' : 'rejected', actor: currentUser.value, time: clockText(new Date()), opinion: approveOpinion.value });
    row.status = approveResult.value === 'pass' ? 'completed' : 'rejected';
    row.updatedBy = currentUser.value;
    row.updated = dayText(new Date());
  }
  try { commitTemplateRecords(records.value.map(item => item.id === row.id ? row : item)); } catch { Message.error(t('techExecution.failed')); return; }
  approveTarget.value = undefined;
  Message.success(t('templates.approveDone'));
}

/* ---------------------------------------------- 新增 / 编辑 / 详情与视图切换 */
// 同一列表页内切换类型 tab 保留已应用筛选（DESIGN.md · Jump-in filter params），仅重置页码；
// 切换到使用记录是另一个业务视图，重置两侧查询。
watch(active, () => {
  current.value = 1;
  // 列集合按 tab 不同：跨 tab 后若排序列已不存在则清掉排序，避免不可见列继续生效。
  if (configSortField.value && !activeColumnKeys.value.includes(configSortField.value)) {
    configSortField.value = '';
    configSortDirection.value = '';
  }
});
watch(usage, () => {
  selected.value = undefined;
  resetConfigFilters();
  resetUsageFilters();
  current.value = 1;
});
function open(row?: TemplateRecord, edit = true) {
  copying.value = false;
  const now = new Date();
  selected.value = row ? structuredClone(toRaw(row)) : {
    id: `TPL-${now.getTime()}`,
    type: active.value,
    name: '', description: '', regulation: '',
    region: '', country: '', vehicleType: '',
    version: '', status: 'submitting',
    createdBy: currentUser.value, created: dayText(now),
    updatedBy: currentUser.value, updated: dayText(now),
    submitter: currentUser.value,
    entries: [],
  };
  editing.value = edit;
  baseline.value = JSON.stringify(selected.value);
}
const dirty = computed(() => editing.value && selected.value && JSON.stringify(selected.value) !== baseline.value);
let resolveLeave: ((allow: boolean) => void) | undefined;
function requestLeave(): Promise<boolean> {
  if (!dirty.value) return Promise.resolve(true);
  return new Promise(resolve => { resolveLeave = resolve; discard.value = true; });
}
function finishLeave(allow: boolean) {
  const resolve = resolveLeave;
  resolveLeave = undefined;
  discard.value = false;
  resolve?.(allow);
}
async function close() {
  // 审批页优先退出，避免浏览器后退时停留在审批子页面。
  if (approveTarget.value) { approveTarget.value = undefined; return; }
  if (await requestLeave()) selected.value = undefined;
}
useSamePageNavigation(close);
const vehicleEditor = ref<{ validate: () => Promise<boolean> }>();
async function save(submit = false) {
  if (submit && vehicleEditor.value && !await vehicleEditor.value.validate()) return;
  const row = selected.value;
  if (submit && row && (!row.region || !row.country || !row.vehicleType.trim() || row.entries.length === 0 || row.entries.some(e => !e.name.trim() || !e.format || !e.tag || (e.format === 'table' && !e.columns?.length)))) { Message.error(t('templates.required')); return; }
  if (!row || (submit && (!row.name.trim() || !row.version.trim() || row.entries.some(entry => !entry.name.trim())))) {
    Message.error(t('templates.required'));
    document.querySelector<HTMLInputElement>('[data-template-name] input')?.focus();
    return;
  }
  const previous = records.value.find(item => item.id === row.id);
  if (previous?.status === 'completed' && previous.version === row.version || previous?.history?.some(version => version.version === row.version)) { Message.error(t('dependencyGuard.immutableVersion')); return; }
  try {
    // Re-selecting a source deliberately creates a new binding; unchanged references retain the pinned version.
    for (const field of ['refVehicle', 'refTechnical', 'refTesting', 'refReport'] as const) if (row.referenceSnapshots?.[field]?.id !== row[field]) delete row.referenceSnapshots?.[field];
    const pinned = snapshotReferences(row, records.value);
    row.referenceSnapshots = pinned.referenceSnapshots;
  } catch { Message.error(t('dependencyGuard.invalidReferences')); return; }
  if (previous && previous.version !== row.version) { const snapshot = structuredClone(toRaw(previous)); delete snapshot.history; row.history = [...(previous.history || []), snapshot]; }
  let binding:ApprovalBinding|undefined;
  if(submit && approvalBridgeEnabled) {
    try { binding=await submitApprovalBinding('task-fill-template',row.id,{formData:{name:row.name,type:row.type,version:row.version,region:row.region,country:row.country,vehicleType:row.vehicleType,description:row.description,regulation:row.regulation,status:'reviewing',submitter:currentUser.value,createdBy:row.createdBy,updatedBy:currentUser.value}},crypto.randomUUID()); }
    catch {Message.error(t('approvalFlow.loadFailed'));return;}
  }
  const now = clockText(new Date());
  (row.events ||= []).push({ action: previous ? (submit ? 'submitted' : 'draft') : 'created', actor: currentUser.value, time: now });
  if (!previous && submit) row.events.push({ action: 'submitted', actor: currentUser.value, time: now });
  row.updated = dayText(new Date());
  row.updatedBy = currentUser.value;
  row.status = submit ? binding ? approvalBindingStatus(binding)??'reviewing' : 'reviewing' : 'submitting';
  if (submit && !approvalBridgeEnabled && import.meta.env.VITE_HMG_API_ENABLED !== 'true' && !row.approvalFlow) {
    row.submitter = row.reviewer = currentUser.value;
  }
  if(binding)row.approvalFlow=bindingApprovalFlow(binding)??undefined;
  else if(submit && row.approvalFlow?.definitionId?.startsWith('opendata-example-')) {
   const last=row.approvalFlow.rounds.at(-1)!;row.approvalFlow=startApprovalRound(row.approvalFlow,{id:crypto.randomUUID(),initiator:{id:currentUser.value,name:currentUser.value},time:now,nodes:last.nodes,definitionId:last.definitionId,definitionRevision:last.definitionRevision});
   row.events=approvalExampleEvents(row.approvalFlow);
  }
  const index = records.value.findIndex(item => item.id === row.id);
  try {
    const next = records.value.slice();
    if (index < 0) next.unshift(structuredClone(toRaw(row)));
    else next[index] = structuredClone(toRaw(row));
    commitTemplateRecords(next);
  } catch { Message.error(t('techExecution.failed')); return; }
  if (!previous) {
    resetConfigFilters();
    configSortField.value = '';
    configSortDirection.value = '';
  }
  selected.value = undefined;
  Message.success(t(submit ? 'templateEditor.submitted' : 'templates.saved'));
}
onBeforeRouteLeave(requestLeave);
onBeforeRouteUpdate(async () => {
  const allow = await requestLeave();
  if (allow) selected.value = undefined;
  return allow;
});
</script>

<template>
  <section class="templates-page">
    <template v-if="!selected">
      <AppDetailHeader v-if="usage" ancestor-to="/templates/configuration" :ancestor-label="t('templates.filling')" :current-label="t('templates.usage')" />
      <!-- 筛选条件区：类型 tab 归入同一面板；字段名称在上、200px 控件在下，查询组紧跟最后字段 -->
      <form class="filter-panel app-filter-strip" @submit.prevent="usage ? applyUsageFilters() : applyConfigFilters()">
        <a-tabs v-if="!usage" v-model:active-key="active" class="template-tabs">
          <template #extra>
            <a-button html-type="button" type="text" @click="$router.push({ name: 'template-usage' })">
              {{ t('templates.usage') }}
            </a-button>
          </template>
          <a-tab-pane v-for="type in types" :key="type" :title="t(`templates.${type}`)" />
        </a-tabs>
        <template v-if="usage">
          <div v-for="key in visibleUsageFilterKeys" :key="key" class="app-filter-unit">
            <AppFieldLabel as="label" :for="`usage-filter-${key}`" :text="usageLabel(key)" context="filter" />
            <a-select
              v-if="key === 'type'"
              :id="`usage-filter-${key}`"
              v-model="usageDraft[key]"
              class="app-filter-control"
              :placeholder="t('templates.all')"
              :aria-label="usageLabel(key)"
              allow-clear
            >
              <a-option v-for="code in types" :key="code" :value="code">{{ t(`templates.${code}`) }}</a-option>
            </a-select>
            <a-date-picker
              v-else-if="key === 'used'"
              :id="`usage-filter-${key}`"
              v-model="usageDraft[key]"
              class="app-filter-control"
              value-format="YYYY-MM-DD"
              :placeholder="t('templates.selectDate')"
              :aria-label="usageLabel(key)"
              allow-clear
            />
            <a-input
              v-else
              :input-attrs="{ id: `usage-filter-${key}`, 'aria-label': usageLabel(key) }"
              v-model="usageDraft[key]"
              class="app-filter-control"
              :placeholder="t('templates.enter')"
              :aria-label="usageLabel(key)"
              allow-clear
            />
          </div>
        </template>
        <template v-else>
          <div v-for="key in visibleConfigFilterKeys" :key="key" class="app-filter-unit">
            <AppFieldLabel as="label" :for="`config-filter-${key}`" :text="configLabel(key)" context="filter" />
            <a-select
              v-if="CONFIG_SELECT_KEYS.includes(key)"
              :id="`config-filter-${key}`"
              v-model="configDraft[key]"
              class="app-filter-control"
              :placeholder="t('templates.all')"
              :aria-label="configLabel(key)"
              :allow-search="key === 'region' || key === 'country'"
              allow-clear
            >
              <a-option v-for="code in configOptions(key)" :key="code" :value="code">{{ configOptionLabel(key, code) }}</a-option>
            </a-select>
            <a-date-picker
              v-else-if="CONFIG_DATE_KEYS.includes(key)"
              :id="`config-filter-${key}`"
              v-model="configDraft[key]"
              class="app-filter-control"
              value-format="YYYY-MM-DD"
              :placeholder="t('templates.selectDate')"
              :aria-label="configLabel(key)"
              allow-clear
            />
            <a-input
              v-else
              :input-attrs="{ id: `config-filter-${key}`, 'aria-label': configLabel(key) }"
              v-model="configDraft[key]"
              class="app-filter-control"
              :placeholder="key === 'search' ? t('templates.searchPlaceholder') : t('templates.enter')"
              :aria-label="configLabel(key)"
              allow-clear
            />
          </div>
        </template>
        <div class="filter-actions app-filter-actions">
          <a-button type="primary" html-type="submit"><template #icon><IconSearch /></template>{{ t('designSystem.search') }}</a-button>
          <a-button class="app-btn-neutral" @click="usage ? resetUsageFilters() : resetConfigFilters()"><template #icon><IconRefresh /></template>{{ t('designSystem.reset') }}</a-button>
          <ColumnSettingsPopover
            v-if="usage"
            v-model:visible="usageFilterSettingsOpen"
            :items="usageFilterSettingsItems"
            :default-items="defaultUsageFilterItems"
            :title="t('templates.filters.settings')"
            :list-aria-label="t('templates.filters.settings')"
            :show-label="t('templates.filters.show')"
            :restore-label="t('templates.filters.restore')"
            @change="onUsageFilterSettingsChanged"
          >
            <a-tooltip :content="t('templates.filters.settings')">
              <a-button class="app-btn-neutral templates-icon-button" :aria-label="t('templates.filters.settings')" :title="t('templates.filters.settings')"><IconFilter /></a-button>
            </a-tooltip>
          </ColumnSettingsPopover>
          <ColumnSettingsPopover
            v-else
            v-model:visible="configFilterSettingsOpen"
            :items="configFilterSettingsItems"
            :default-items="defaultConfigFilterItems"
            :title="t('templates.filters.settings')"
            :list-aria-label="t('templates.filters.settings')"
            :show-label="t('templates.filters.show')"
            :restore-label="t('templates.filters.restore')"
            @change="onConfigFilterSettingsChanged"
          >
            <a-tooltip :content="t('templates.filters.settings')">
              <a-button class="app-btn-neutral templates-icon-button" :aria-label="t('templates.filters.settings')" :title="t('templates.filters.settings')"><IconFilter /></a-button>
            </a-tooltip>
          </ColumnSettingsPopover>
        </div>
      </form>

      <!-- 数据列表区：左上操作按钮、右上 32×32 列设置；不渲染标题与总条数 -->
      <section class="list-panel" role="region" :aria-label="t(usage ? 'templates.listTitle' : 'templates.configListTitle')">
        <div class="list-toolbar">
          <div class="list-toolbar__left">
            <a-button v-if="usage" class="app-btn-neutral" @click="requestUsageExport">
              <template #icon><IconDownload /></template>{{ t('templates.export') }}
            </a-button>
            <template v-else>
              <a-button type="primary" @click="open()"><template #icon><IconPlus /></template>{{ t('templates.new') }}</a-button>
              <a-button class="app-btn-neutral" @click="openImport"><template #icon><IconUpload /></template>{{ t('templates.import') }}</a-button>
              <a-button class="app-btn-neutral" @click="requestConfigExport"><template #icon><IconDownload /></template>{{ t('templates.export') }}</a-button>
            </template>
          </div>
          <div class="list-toolbar__right">
            <template v-if="!usage">

            </template>
            <ColumnSettingsPopover
              v-if="usage"
              v-model:visible="usageColumnSettingsOpen"
              :items="usageColumnSettingsItems"
              :default-items="defaultUsageColumnItems"
              :title="t('templates.columns.settings')"
              :list-aria-label="t('templates.columns.settings')"
              :show-label="t('templates.filters.show')"
              :restore-label="t('templates.filters.restore')"
              @change="onUsageColumnSettingsChanged"
            >
              <a-tooltip :content="t('templates.columns.settings')">
                <a-button class="app-btn-neutral templates-icon-button" :aria-label="t('templates.columns.settings')" :title="t('templates.columns.settings')"><IconSettings /></a-button>
              </a-tooltip>
            </ColumnSettingsPopover>
            <ColumnSettingsPopover
              v-else
              v-model:visible="configColumnSettingsOpen"
              :items="configColumnSettingsItems"
              :default-items="defaultConfigColumnItems"
              :title="t('templates.columns.settings')"
              :list-aria-label="t('templates.columns.settings')"
              :show-label="t('templates.filters.show')"
              :restore-label="t('templates.filters.restore')"
              @change="onConfigColumnSettingsChanged"
            >
              <a-tooltip :content="t('templates.columns.settings')">
                <a-button class="app-btn-neutral templates-icon-button" :aria-label="t('templates.columns.settings')" :title="t('templates.columns.settings')"><IconSettings /></a-button>
              </a-tooltip>
            </ColumnSettingsPopover>
          </div>
        </div>

        <div class="table-region">
          <a-table
            row-key="id"
            :columns="usage ? usageColumns : configColumns"
            :data="usage ? usagePagedRows : configPagedRows"
            :bordered="false"
            :pagination="false"
            :stripe="false"
            :scroll="{ x: usage ? usageHorizontalWidth : configHorizontalWidth }"
            @sorter-change="handleSort"
          >
            <template #empty><a-empty :description="(usage ? Object.values(usageApplied).some(Boolean) : configHasApplied) ? t('designSystem.listNoMatch') : t('designSystem.listEmpty')" /></template>
            <template #usageField="{ record, column }">{{ usageCellText(record as TemplateUsageRecord, String(column.dataIndex)) }}</template>
            <template #configField="{ record, column }">
              <AppStatusTag
                v-if="column.dataIndex === 'status'"
                :role="statusRole(String(record.status), 'templates')"
                :label="configCellText(record as TemplateRecord, 'status')"
              />
              <span v-else>{{ configCellText(record as TemplateRecord, String(column.dataIndex)) }}</span>
            </template>
            <template #actions="{ record }">
              <div class="row-actions">
                <template v-if="usage">
                  <button type="button" class="usage-link" @click="openUsageDetail(record.id)">{{ t('templates.view') }}</button>
                </template>
                <template v-else>
                  <a-button
                    v-for="action in directActions(record as TemplateRecord)"
                    :key="action"
                    type="text"
                    :status="action === 'delete' ? 'danger' : 'normal'"
                    @click="runAction(action, record as TemplateRecord)"
                  >{{ actionLabel(action) }}</a-button>
                  <a-dropdown
                    v-if="overflowActions(record as TemplateRecord).length"
                    trigger="hover"
                    position="br"
                    popup-container="body"
                    content-class="row-more-dropdown"
                    @select="(value: unknown) => onRowMoreSelect(value, record as TemplateRecord)"
                  >
                    <button type="button" class="row-more" :aria-label="t('templates.more')" :title="t('templates.more')"><IconMore /></button>
                    <template #content>
                      <a-doption
                        v-for="action in overflowActions(record as TemplateRecord)"
                        :key="action"
                        :value="action"
                        :class="{ 'row-more-danger': action === 'delete' }"
                      >{{ actionLabel(action) }}</a-doption>
                    </template>
                  </a-dropdown>
                </template>
              </div>
            </template>
          </a-table>
        </div>
        <AppPagination v-model:current="current" v-model:page-size="pageSize" :total="usage ? usageResultRows.length : configResultRows.length" />
      </section>
    </template>
    <template v-else>
      <AppDetailHeader
        :ancestor-back="close"
        :ancestor-label="tabLabel"
        :current-label="editing ? (copying ? t('templateEditor.copyTitle') : records.some(r => r.id === selected!.id) ? t('templates.editTemplate') : t('templates.new')) : t('templates.view')"
      >
        <template v-if="editing || detailActions.length" #actions>
          <a-button class="template-outline" @click="close">{{ t('templates.cancel') }}</a-button>
          <template v-if="editing">
            <a-button class="template-outline" @click="save(false)">{{ t('templates.save') }}</a-button>
            <a-button type="primary" @click="save(true)">{{ t('templateEditor.submit') }}</a-button>
          </template>
          <template v-else-if="detailRecord"><span id="template-workflow-actions" />
            <a-button v-if="detailActions.includes('withdraw')" class="template-outline" @click="runAction('withdraw',detailRecord)">{{ t('templates.withdraw') }}</a-button>
            <a-button v-for="action in detailExtras" :key="action" class="template-outline" :status="action === 'delete' ? 'danger' : 'normal'" @click="runAction(action,detailRecord)">{{ actionLabel(action) }}</a-button>
            <a-button v-if="detailActions.includes('edit')" type="primary" @click="runAction('edit',detailRecord)">{{ t('templates.edit') }}</a-button>
            <a-button v-if="detailActions.includes('approve')" class="template-outline" @click="openDetailDecision('reject')">{{ t('vehicle.reject') }}</a-button>
            <a-button v-if="detailActions.includes('approve')" type="primary" @click="openDetailDecision('pass')">{{ t('vehicle.pass') }}</a-button>
          </template>
        </template>
      </AppDetailHeader>
      <section class="editor-panel" :class="{ 'vehicle-editor-panel': editing || !usage }">
        <template v-if="editing">
          <VehicleTemplateEditor ref="vehicleEditor" :record="selected" :history="records" />

        </template>
        <template v-else>
          <TemplateDetail @local-flow-change="localFlowChanged" @workflow-change="workflowChanged" :record="selected" :records="records" />
        </template>
      </section>
    </template>

    <a-modal
      :visible="!!dependencyTarget"
      :title="t('dependencyGuard.deleteBlocked')"
      modal-class="template-delete-blocked-modal"
      :footer="false"
      @cancel="dependencyTarget = undefined"
    >
      <p>{{ t('dependencyGuard.deleteRule') }}</p>
      <div
        v-if="dependencyRows.length"
        class="delete-dependency-list"
        role="region"
        :aria-label="t('dependencyGuard.deleteBlocked')"
        tabindex="0"
      >
        <a-list>
          <a-list-item v-for="item in dependencyRows" :key="item.id">
            <a-button type="text" @click="item.template ? (open(item.template, false), dependencyTarget = undefined) : item.path && router.push(item.path)">
              {{ item.id }} · {{ item.name }}
            </a-button>
          </a-list-item>
        </a-list>
      </div>
      <p v-else>{{ dependencyReason }}</p>
    </a-modal>
    <a-modal :visible="!!approveTarget" :width="560" :title="t(approveResult === 'pass' ? 'sections.pass' : 'sections.reject')" :mask-closable="false" @cancel="closeApprove">
      <a-form :model="{ approveOpinion }" layout="vertical"><a-form-item :required="approveResult === 'reject'" :validate-status="approvalError ? 'error' : undefined" :help="approvalError ? t('sections.required') : undefined">
        <template #label><AppFieldLabel as="label" for="template-approval-opinion" :text="t(approveResult === 'pass' ? 'sections.note' : 'sections.rejectReason')" /></template>
        <a-textarea v-model="approveOpinion" :textarea-attrs="{id:'template-approval-opinion','aria-required': approveResult === 'reject', 'aria-invalid': approvalError}" :max-length="200" show-word-limit :auto-size="{minRows:4,maxRows:8}" @input="approvalError = false" />
      </a-form-item></a-form>
      <template #footer><a-space><a-button class="app-btn-neutral" @click="closeApprove">{{ t('sections.cancel') }}</a-button><a-button type="primary" @click="confirmApprove">{{ t('designSystem.confirm') }}</a-button></a-space></template>
    </a-modal>
  <ConfirmDialog unsaved :visible="discard" :title="t('templates.leave')" @update:visible="!$event && finishLeave(false)" @confirm="finishLeave(true)" />
    <ConfirmDialog
      class="templates-export-dialog"
      :visible="usageExportOpen"
      icon="info"
      :title="t('templates.exportNotice.title')"
      :description="[t('templates.exportNotice.line1'), t('templates.exportNotice.line2')]"
      :cancel-text="t('templates.exportNotice.cancel')"
      :ok-text="t('templates.exportNotice.confirm')"
      :ok-loading="usageExporting"
      :cancel-disabled="usageExporting"
      :dismissible="!usageExporting"
      @update:visible="usageExportOpen = $event"
      @confirm="confirmUsageExport"
    />
    <ConfirmDialog
      class="templates-export-dialog"
      :visible="configExportOpen"
      icon="info"
      :title="t('templates.configExportNotice.title')"
      :description="[t('templates.configExportNotice.line1'), t('templates.configExportNotice.line2')]"
      :cancel-text="t('templates.configExportNotice.cancel')"
      :ok-text="t('templates.configExportNotice.confirm')"
      :ok-loading="configExporting"
      :cancel-disabled="configExporting"
      :dismissible="!configExporting"
      @update:visible="configExportOpen = $event"
      @confirm="confirmConfigExport"
    />
    <ConfirmDialog
      :visible="Boolean(deleteTarget)"
      icon="warning"
      :title="t('templates.deleteTitle')"
      :description="t('templates.deleteWarning')"
      :cancel-text="t('templates.cancel')"
      :ok-text="t('templates.confirm')"
      @update:visible="closeDelete"
      @confirm="confirmDelete"
    />
    <ConfirmDialog
      :visible="Boolean(withdrawTarget)"
      icon="warning"
      :title="t('templates.withdrawTitle')"
      :description="t('templates.withdrawWarning')"
      :cancel-text="t('templates.cancel')"
      :ok-text="t('templates.confirm')"
      @update:visible="closeWithdraw"
      @confirm="confirmWithdraw"
    />

    <!-- 导入：4 列模版 round-trip，提交后登记到「导入导出–导入数据」 -->
    <!-- 使用记录详情：只读业务抽屉（掩层点击 / Esc 直接关闭，无底栏） -->
    <a-drawer
      :visible="usageDrawerOpen"
      class="usage-drawer"
      :title="t('templateUsage.detail')"
      :width="'min(500px, 100vw)'"
      :footer="false"
      unmount-on-close
      @cancel="usageDrawerOpen = false"
    >
      <TemplateUsageDetail :record="usageDetail" />
    </a-drawer>

    <a-drawer :visible="importOpen" :title="t('templateImport.title')" :width="560" :mask-closable="!importing" :esc-to-close="!importing" :closable="!importing" class="template-import-drawer" @cancel="!importing && (importOpen = false)">
      <div class="template-import-block">
        <a-upload draggable :disabled="importing" :auto-upload="false" :limit="1" :file-list="importFiles" :show-file-list="false" accept=".xlsx" @change="onImportFilesChange">
          <template #upload-button><div class="template-import-target"><IconFolder class="import-folder" /><p v-if="importFiles.length" class="selected-filename">{{ importFiles[0]?.name }}</p><p>{{ t('templateImport.hint') }}</p><a-button type="primary" :disabled="importing">{{ t(importFiles.length ? 'templateImport.reupload' : 'templateImport.upload') }}</a-button></div></template>
        </a-upload>
        <FileAttachmentRow v-for="file in importFiles" :key="file.uid" :name="file.name || file.file?.name || ''" :file="file.file" editable :disabled="importing" @remove="importFiles = []" />
        <div class="template-import-notes"><h3>{{ t('templateImport.notes') }}</h3><ol><li v-for="key in ['format','size','required','fields','duplicates','errors']" :key="key">{{ t(`templateImport.${key}`) }}</li></ol></div>
        <a-button type="text" :disabled="!importTemplateBlob || importing" @click="downloadImportTemplate"><template #icon><IconDownload /></template>{{ t('templates.importTemplate') }}</a-button>
      </div>
      <template #footer><a-button class="app-btn-neutral" :disabled="importing" @click="importOpen = false">{{ t('templates.cancel') }}</a-button><a-button type="primary" :loading="importing" @click="confirmImport">{{ t('templates.import') }}</a-button></template>
    </a-drawer>

  </section>
</template>

<style scoped>
:global(.template-delete-blocked-modal) {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - var(--mt-ds-space-5) * 2);
}
:global(.template-delete-blocked-modal .arco-modal-body) {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
}
.delete-dependency-list {
  min-height: 0;
  max-height: min(320px, 50dvh);
  overflow-y: auto;
  overscroll-behavior-y: contain;
}
.delete-dependency-list :deep(.arco-btn) {
  max-width: 100%;
  height: auto;
  white-space: normal;
  text-align: start;
  overflow-wrap: anywhere;
}

.templates-page :deep(.arco-table-th.arco-table-col-fixed-left) { background:var(--app-table-header); z-index:3; }
.templates-page :deep(.arco-table-td.arco-table-col-fixed-left) { background:var(--app-surface); z-index:2; }
.templates-page :deep(.arco-table-tr:hover .arco-table-td.arco-table-col-fixed-left) { background:var(--color-fill-1); }

:global(.template-import-drawer .arco-drawer) { max-width:100vw; }
:global(.template-import-drawer .arco-drawer-header) { height:56px; flex:none; padding:0 16px; background:var(--app-surface); }
:global(.template-import-drawer .arco-drawer-title) { font-size:var(--mt-ds-font-title); line-height:var(--mt-ds-line-title); font-weight:var(--mt-ds-weight-title); }
:global(.template-import-drawer .arco-drawer-body) { background:var(--app-fill-1); padding:16px; overflow-y:auto; min-height:0; }
:global(.template-import-drawer .arco-drawer-footer) { background:var(--app-surface); padding:16px; display:flex; justify-content:flex-end; gap:8px; flex:none; }
:global(.template-import-drawer .arco-drawer-footer .app-btn-neutral) { background:transparent; border:1px solid var(--app-control-border); }
:global(.template-import-drawer .slide-right-drawer-leave-active) { transition-timing-function:linear; }
.template-import-block { background:var(--app-surface); padding:16px; display:flex; flex-direction:column; gap:16px; border-radius:var(--mt-ds-control-radius); min-width:0; }
.template-import-block :deep(.arco-upload) { width:100%; }
.template-import-target { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; padding:32px 16px; border:1px dashed var(--app-control-border); background:var(--app-surface); cursor:pointer; }
.template-import-target p { margin:0; overflow-wrap:anywhere; }
.import-folder { font-size:32px; color:var(--app-color-primary); }
.selected-filename { max-width:100%; overflow-wrap:anywhere; }
.template-import-target :deep(.arco-btn) { width:auto; }
.template-import-block > :deep(.arco-btn) { align-self:flex-start; padding-left:0; }
.template-import-notes { padding:16px; background:var(--app-primary-light-bg); }
.template-import-notes h3 { margin:0 0 8px; font-size:var(--mt-ds-font-body); }
.template-import-notes ol { margin:0; padding-left:20px; line-height:var(--mt-ds-line-body); }

.template-outline { background: transparent; border: 1px solid var(--app-control-border); }
.editor-panel.vehicle-editor-panel { background: transparent; padding: 0; min-width:0; }

.templates-page { display: flex; flex-direction: column; gap: var(--mt-ds-space-3); min-width: 0; padding: 0; color: var(--mt-ds-text); }
/* 类型 tab 是筛选面板内的首行，不再单独占一块白面板 */
.template-tabs { flex: 0 0 100%; width: 100%; min-width: 0; }
.template-tabs :deep(.arco-tabs-content) { display: none; }
.template-tabs :deep(.arco-tabs-nav) { margin-bottom: 0; }
/* 筛选区布局统一走 global.css 的 app-filter-strip / app-filter-unit / app-filter-actions */
.filter-panel { padding: var(--mt-ds-space-4); background: var(--mt-ds-surface); border-radius: var(--mt-ds-control-radius); }
.editor-actions { display: flex; flex-wrap: wrap; gap: var(--mt-ds-space-2); }
.list-panel, .editor-panel { min-width: 0; padding: var(--mt-ds-space-4); background: var(--mt-ds-surface); border-radius: var(--mt-ds-control-radius); }
.table-region { min-width: 0; overflow-x: auto; }
.row-actions { display: flex; align-items: center; gap: var(--mt-ds-space-3); }
.usage-link { padding: 0; border: 0; background: transparent; cursor: pointer; color: var(--app-color-primary); font: inherit; font-weight: var(--mt-ds-weight-body); }
.usage-link, .usage-link:hover, .usage-link:focus-visible { text-decoration: none; }
.usage-link:focus-visible { outline: 2px solid var(--app-accent); outline-offset: 2px; }
.row-actions :deep(.arco-btn) { padding: 0; font-weight: var(--mt-ds-weight-body); }
/* 行操作溢出：24px IconMore 迷你按钮，hover 触发，弹层挂 body 走 global.css 的 .row-more-dropdown */
.row-more {
  display: inline-grid; width: 24px; height: 24px; padding: 0; place-items: center;
  border: 0; border-radius: 2px; background: transparent;
  color: var(--app-color-primary); cursor: pointer; font-size: 16px;
}
.row-more:hover { background: var(--color-fill-2); }
.row-more:focus-visible { outline: 2px solid var(--app-color-primary); outline-offset: 2px; }
:deep(.arco-table-th), :deep(.arco-table-td), :deep(.arco-tag) { font-weight: var(--mt-ds-weight-body); }
:deep(.arco-table-td) { border-bottom: 1px solid var(--app-divider); }
.editor-actions { justify-content: flex-end; margin-bottom: var(--mt-ds-space-4); }
.entry-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--mt-ds-space-3); margin: var(--mt-ds-space-6) 0 var(--mt-ds-space-4); }
h2 { margin: 0; font-size: var(--mt-ds-font-title); line-height: var(--mt-ds-line-title); font-weight: var(--mt-ds-weight-title); }
.entry-heading { margin: var(--mt-ds-space-6) 0 var(--mt-ds-space-4); }
.entry-fields { padding: var(--mt-ds-space-4) 0; border-top: 1px solid var(--app-divider); }
/* 窄屏流式布局由 global.css 的 .app-filter-strip 媒体查询统一处理 */

/* 列表工具栏：左上操作按钮、右上列设置（DESIGN.md · 分项管理列表 / Icon-only toolbar controls） */
.list-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: var(--mt-ds-space-4); }
.list-toolbar__left, .list-toolbar__right { display: flex; align-items: center; gap: 8px; min-width: 0; }
/* flex: 0 0 32px 防止右上视角切换下拉把图标按钮挤窄（实测曾被压到 20.59px）。 */
.templates-icon-button { display: inline-grid; flex: 0 0 32px; width: 32px; height: 32px; padding: 0; place-items: center; }
/* 导入弹窗：拖拽上传目标 + 模版下载命令 */
.import-body { display: flex; flex-direction: column; gap: var(--mt-ds-space-3); }
.import-body :deep(.arco-upload) { width: 100%; }
.import-drop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--mt-ds-space-2); min-height: 140px; padding: var(--mt-ds-space-4); border: 1px dashed var(--color-border-3); border-radius: var(--mt-ds-control-radius); text-align: center; cursor: pointer; }
.import-drop p { margin: 0; }
.import-file { color: var(--app-color-primary); }
.import-template-link { align-self: flex-start; padding: 0; }
/* 审批页内子页面：与其它子页面共用白底卡片表面 */
.approve-panel { min-width: 0; padding: var(--mt-ds-space-4); background: var(--mt-ds-surface); border-radius: var(--mt-ds-control-radius); }
.approve-field { display: flex; flex-direction: column; gap: var(--mt-ds-space-2); margin-bottom: var(--mt-ds-space-4); }

/* 表格：白底、无外框、无斑马纹、行间单线；表头与数据均 400 字重，两视图共用 */
.list-panel :deep(.arco-table), .list-panel :deep(.arco-table-container) { border: 0; }
.list-panel :deep(.arco-table-th) {
  height: 50px; padding: 0; border-bottom: 1px solid var(--app-divider);
  color: var(--color-text-1); background: var(--app-table-header);
  font-size: 14px; font-weight: 400; line-height: 22px; white-space: nowrap; text-align: left;
}
.list-panel :deep(.arco-table-td) {
  height: 50px; padding: 0; border-bottom: 1px solid var(--app-divider);
  background: var(--app-surface); font-size: 14px; font-weight: 400; line-height: 22px;
  white-space: nowrap; text-align: left;
}
/* 单元格内边距只由内层 .arco-table-cell 提供 12px：Arco 默认的 7px/16px 会与 td 的 padding 叠加，
   把 52px 行高撑到 63px。表头与数据行共用 12px 左内边距，文字左缘对齐。 */
.list-panel :deep(.arco-table-th .arco-table-cell),
.list-panel :deep(.arco-table-td .arco-table-cell) { padding: 0 12px; align-items: center; }
.list-panel :deep(.arco-table-tr:hover .arco-table-td) { background: var(--color-fill-1); }
.list-panel :deep(.arco-table .arco-space) { flex-wrap: nowrap; gap: var(--mt-ds-space-3) !important; }
</style>
