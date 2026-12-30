<script setup lang="ts">
import { useListReturn } from '../../../shared/useListReturn';
import { regulationChoices } from '../../projects/data/regulationCatalog';
import { computed, reactive, ref, watch } from 'vue';
import { IconFilter, IconMore, IconPlus, IconRefresh, IconSearch, IconSettings } from '@arco-design/web-vue/es/icon';
import { Message } from '@arco-design/web-vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import AppPagination from '../../../design/components/AppPagination.vue';
import { statusRole } from '../../../shared/status';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import ColumnSettingsPopover, { type ColumnSettingsItem } from '../../../shared/components/ColumnSettingsPopover.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import ApiSession from '../../../shared/components/ApiSession.vue';
import TemplateFieldCatalog from '../components/TemplateFieldCatalog.vue';
import { currentApiUser, kinds, type Kind } from '../../../shared/api/hmg';
import {
  canDeleteExportTemplate, canEditExportTemplate, canReviewExportTemplate, canWithdrawExportTemplate,
  fillExportQuery, copyExportTemplate, changeExportTemplate, exportTemplateDrafts, loadExportTemplates, type ExportTemplateDraft,
} from '../data/exportTemplateDrafts';
import { exportTemplateStatuses, type ExportTemplateStatus } from '../data/exportTemplateDocs';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const showingFields = ref(false);
watch(() => route.name, name => {
  showingFields.value = name === 'template-field-catalog';
}, { immediate: true });
function closeFields() {
  showingFields.value = false;
  if (route.name === 'template-field-catalog') {
    void router.replace({ name: 'export-templates', query: route.query });
  }
}
const activeKind = computed<Kind>(() => kinds.includes(route.query.kind as Kind) ? route.query.kind as Kind : 'VEHICLE');
function selectTab(key: string | number) {
  void router.push({ name: 'export-templates', query: { kind: String(key) } });
}
const connected = (import.meta.env.VITE_HMG_API_ENABLED === 'true' || import.meta.env.VITE_HMG_WORKFLOW_ENABLED === 'true');
const failed = ref(false);
const loading = ref(false);
async function load() {
  failed.value = false;
  loading.value = true;
  try { await loadExportTemplates(); }
  catch { failed.value = true; }
  finally { loading.value = false; }
}
watch(currentApiUser, () => { if (!connected || currentApiUser.value) void load(); }, { immediate: true });
const defaultFilters = {
  name: '', kind: undefined as Kind | undefined, regulation: undefined as string | undefined,
  filing: undefined as string | undefined, status: undefined as ExportTemplateStatus | undefined,
  createdBy: undefined as string | undefined, createdAt: [] as string[],
  updatedBy: undefined as string | undefined, updatedAt: [] as string[],
};
type FilterKey = keyof typeof defaultFilters;
const filters = reactive({ ...defaultFilters });
const applied = ref({ ...defaultFilters });
const current = ref(1);
const pageSize = ref(20) /* 2026-12-16 用户裁决：默认 20 条/页 */;
const filterOpen = ref(false);
const columnOpen = ref(false);
const filterKeys = (Object.keys(defaultFilters) as FilterKey[]).filter((key): boolean => key !== 'kind');
const defaultFilterChoices = filterKeys.map((key, index) => ({ key, visible: index < 4 }));
const filterChoices = ref(defaultFilterChoices);

const columnWidths = {
  name: 200, wordDocument: 230, kind: 110, regulation: 115, filing: 230, status: 135,
  createdBy: 110, createdAt: 170, updatedBy: 110, updatedAt: 170,
};
type Column = keyof typeof columnWidths;
const columnKeys = (Object.keys(columnWidths) as Column[]).filter((key): boolean => key !== 'kind');
const columnChoices = ref(columnKeys.map((key, index) => ({ key, visible: index < 5, disabled: index < 2 })));
const label = (key: FilterKey | Column) => key === 'filing' ? t('templates.filling') : t(`templateExport.${key}`);
const filterItems = computed(() => filterChoices.value.map(item => ({ ...item, label: label(item.key) })));
const defaultFilterItems = computed(() => defaultFilterChoices.map(item => ({ ...item, label: label(item.key) })));
const applicableColumn = (item: { key: Column }) => activeKind.value !== 'VEHICLE' || item.key !== 'regulation';
const columnItems = computed(() => columnChoices.value.filter(applicableColumn).map(item => ({ ...item, label: label(item.key) })));
const defaultColumnItems = computed(() => columnKeys.map((key, index) => ({ key, label: label(key), visible: index < 5, disabled: index < 2 })).filter(applicableColumn));
const visibleFilters = computed(() => filterChoices.value.filter(item => item.visible && (item.key !== 'regulation' || activeKind.value !== 'VEHICLE')).map(item => item.key));
const visibleColumns = computed(() => columnItems.value.filter(item => item.visible).map(item => item.key));
const scrollWidth = computed(() => visibleColumns.value.reduce((sum, key) => sum + columnWidths[key], 200));

watch(activeKind, () => { reset(); sortRows('', ''); });
watch(() => filters.regulation, () => { filters.filing = undefined; }, { flush: 'sync' });
const records = computed(() => [...exportTemplateDrafts.value].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')));
const scoped = computed(() => records.value.filter(record => record.kind === activeKind.value));
const filingOptions = computed(() => Array.from(new Map(scoped.value
  .filter(record => !filters.regulation || record.regulation === filters.regulation)
  .map(record => [record.versionKey, {
    value: record.versionKey, label: `${record.versionName} · ${record.revision}`, name: record.versionName, revision: record.revision,
  }])).values()));
function values(key: 'createdBy' | 'updatedBy') {
  return [...new Set(records.value.flatMap(record => record[key] ? [record[key]] : []))].sort();
}

function dateWithin(date: string | null, range?: string[]) {
  if (!range || range.length !== 2) return true;
  if (!date) return false;
  const instant = new Date(date);
  const start = new Date(`${range[0]}T00:00:00`);
  const end = new Date(`${range[1]}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return instant >= start && instant < end;
}

const sortKey = ref<Column>();
const sortDirection = ref<'ascend' | 'descend'>();
function sortRows(key: string, direction: string) {
  const column = visibleColumns.value.find(candidate => candidate === key);
  const order = direction === 'ascend' || direction === 'descend' ? direction : undefined;
  sortKey.value = order ? column : undefined;
  sortDirection.value = column ? order : undefined;
  current.value = 1;
}
const filtered = computed(() => {
  const query = applied.value;
  const rows = scoped.value.filter(record =>
    (!query.name || record.name.toLocaleLowerCase().includes(query.name))
    && (!query.kind || record.kind === query.kind)
    && (!query.regulation || record.regulation === query.regulation)
    && (!query.filing || record.versionKey === query.filing)
    && (!query.status || record.status === query.status)
    && (!query.createdBy || record.createdBy === query.createdBy)
    && (!query.updatedBy || record.updatedBy === query.updatedBy)
    && dateWithin(record.createdAt, query.createdAt)
    && dateWithin(record.updatedAt, query.updatedAt),
  );
  if (!sortKey.value || !sortDirection.value) return rows;
  const key = sortKey.value;
  const direction = sortDirection.value === 'ascend' ? 1 : -1;
  return rows.sort((a,b) => {
    if (key === 'createdAt' || key === 'updatedAt') return direction * ((Date.parse(a[key] || '') || 0) - (Date.parse(b[key] || '') || 0));
    const left = key === 'status' ? t(`templateExport.states.${a.status}`) : cellText(a,key);
    const right = key === 'status' ? t(`templateExport.states.${b.status}`) : cellText(b,key);
    return direction * left.localeCompare(right,locale.value,{numeric:true});
  });
});
const visible = computed(() => filtered.value.slice((current.value - 1) * pageSize.value, current.value * pageSize.value));
watch(() => filtered.value.length, count => {
  current.value = Math.min(current.value, Math.max(1, Math.ceil(count / pageSize.value)));
});

function query() {
  const used = new Set(visibleFilters.value);
  applied.value = { ...defaultFilters, ...Object.fromEntries(visibleFilters.value.map(key => [key, filters[key]])),
    name: used.has('name') ? filters.name.trim().toLocaleLowerCase() : '' };
  void fillExportQuery(activeKind.value,applied.value,filtered.value.length).catch(() => Message.error(t('templateExport.actionFailed')));
  current.value = 1;
}
function reset() {
  Object.assign(filters, defaultFilters);
  query();
}
function updateFilters(items: ColumnSettingsItem[]) {
  filterChoices.value = items.map(({ key, visible }) => ({ key: key as FilterKey, visible }));
  const used = new Set(visibleFilters.value);
  if (!used.has('name')) { filters.name = ''; applied.value.name = ''; }
  if (!used.has('regulation')) { filters.regulation = undefined; applied.value.regulation = undefined; }
  for (const key of ['filing', 'status', 'createdBy', 'updatedBy'] as const) {
    if (!used.has(key)) { filters[key] = undefined; applied.value[key] = undefined; }
  }
  for (const key of ['createdAt', 'updatedAt'] as const) {
    if (!used.has(key)) { filters[key] = []; applied.value[key] = []; }
  }
  current.value = 1;
}
function updateColumns(items: ColumnSettingsItem[]) {
  const next = items.map(({ key, visible, disabled }) => ({ key: key as Column, visible, disabled: Boolean(disabled) }));
  if (activeKind.value === 'VEHICLE') {
    const index = columnChoices.value.findIndex(item => item.key === 'regulation');
    if (index >= 0) next.splice(index, 0, columnChoices.value[index]!);
  }
  columnChoices.value = next;
  if (sortKey.value && !visibleColumns.value.includes(sortKey.value)) sortRows('', '');
}

const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short', hour12: false }));
function cellText(record: ExportTemplateDraft, key: Column) {
  if (key === 'wordDocument') return record.fileName || '—';
  if (key === 'filing') return `${record.versionName} · ${record.revision}`;
  if (key === 'kind') return t(`connected.kinds.${record.kind}`);
  if (key === 'createdAt' || key === 'updatedAt') return record[key] ? dateFormat.value.format(new Date(record[key])) : '—';
  return record[key] || '—';
}

type ListAction = 'copy' | 'view' | 'edit' | 'approve' | 'withdraw' | 'delete';
function actions(record: ExportTemplateDraft): ListAction[] {
  const result: ListAction[] = ['view'];
  if (canEditExportTemplate(record)) result.push('edit');
  // 2026-12-17 终版裁决：撤回=提交人专属、审批=审批人专属，两者同一人可共存（不再互斥）。
  if (canWithdrawExportTemplate(record)) result.push('withdraw');
  if (canReviewExportTemplate(record)) result.push('approve');
  result.push('copy');
  if (canDeleteExportTemplate(record)) result.push('delete');
  return result;
}
/** 最多三项直接显示，超过三项时从第三项起收进「更多」。 */
function directActions(record: ExportTemplateDraft): ListAction[] {
  const available = actions(record);
  return available.length > 3 ? available.slice(0, 2) : available;
}
function overflowActions(record: ExportTemplateDraft): ListAction[] {
  const available = actions(record);
  return available.length > 3 ? available.slice(2) : [];
}

const confirmation = ref<{ action: 'withdraw' | 'delete'; record: ExportTemplateDraft }>();
const working = ref(false);
async function runAction(action: ListAction, record: ExportTemplateDraft) {
  if (action === 'copy') {
    try { const copy = await copyExportTemplate(record); await router.push({name:'edit-export-template',params:{draftId:copy.id}}); }
    catch { Message.error(t('templateExport.actionFailed')); }
    return;
  }
  if (action === 'delete' || action === 'withdraw') {
    confirmation.value = { action, record };
    return;
  }
  const name = { view: 'view-export-template', edit: 'edit-export-template', approve: 'view-export-template' }[action];
  void router.push({ name, params: { draftId: record.id } });
}
async function confirmAction() {
  const target = confirmation.value;
  if (!target || working.value) return;
  working.value = true;
  try {
    await changeExportTemplate(target.record, target.action);
    confirmation.value = undefined;
    Message.success(t(`templateExport.actionResult.${target.action}`));
  } catch { Message.error(t('templateExport.actionFailed')); }
  finally { working.value = false; }
}
useListReturn(current, pageSize, () => filtered.value.length, { filters, applied, sortKey, sortDirection, filterChoices, columnChoices }, loading);
</script>

<template>
  <a-tabs
    class="export-tabs"
    :active-key="activeKind"
    :header-padding="false"
    lazy-load
    @change="selectTab"
  >
    <template #extra>
      <a-button type="text" class="catalog-trigger" @click="showingFields = true">{{ t('templateExport.catalog') }}</a-button>
    </template>
    <a-tab-pane v-for="kind in kinds" :key="kind" :title="t(`connected.kinds.${kind}`)" />
  </a-tabs>
  <component :is="connected ? ApiSession : 'div'">
    <a-drawer
      class="usage-drawer field-catalog-drawer"
      :visible="showingFields"
      :title="t('templateExport.catalog')"
      width="min(1200px, 100vw)"
      placement="right"
      :footer="false"
      unmount-on-close
      @cancel="closeFields"
    >
      <TemplateFieldCatalog :key="activeKind" />
    </a-drawer>
        <div class="export-templates">
          <form class="export-panel export-filter app-filter-strip" @submit.prevent="query">
            <div v-for="key in visibleFilters" :key="key" class="app-filter-unit">
              <AppFieldLabel :text="label(key)" context="filter" />
              <a-input v-if="key === 'name'" v-model="filters.name" class="app-filter-control"
                :input-attrs="{ 'aria-label': label(key) }" :placeholder="t('templateExport.enterName')" allow-clear />

              <a-select v-else-if="key === 'status'" v-model="filters.status" class="app-filter-control" :aria-label="label(key)" :placeholder="t('templates.all')" allow-clear>
                <a-option v-for="item in exportTemplateStatuses" :key="item" :value="item">{{ t(`templateExport.states.${item}`) }}</a-option>
              </a-select>
              <a-select v-else-if="key === 'filing'" v-model="filters.filing" :options="filingOptions"
                class="app-filter-control" :aria-label="label(key)" :placeholder="t('templates.all')" allow-search allow-clear>
                <template #option="{ data }">
                  <span class="filing-option">
                    <span :title="data.name">{{ data.name }}</span>
                    <span>{{ data.revision }}</span>
                  </span>
                </template>
              </a-select>
              <a-range-picker v-else-if="key === 'createdAt' || key === 'updatedAt'" v-model="filters[key]"
                class="app-filter-control" :aria-label="label(key)" allow-clear />
              <a-select v-else v-model="filters[key]" :options="key === 'regulation' ? regulationChoices : values(key as 'createdBy' | 'updatedBy')"
                class="app-filter-control" :aria-label="label(key)" :placeholder="t('templates.all')" allow-search allow-clear />
            </div>
            <div class="app-filter-actions">
              <a-button type="primary" html-type="submit"><template #icon><IconSearch /></template>{{ t('designSystem.search') }}</a-button>
              <a-button html-type="button" class="app-btn-neutral" @click="reset"><template #icon><IconRefresh /></template>{{ t('designSystem.reset') }}</a-button>
              <ColumnSettingsPopover v-model:visible="filterOpen" :items="filterItems" :default-items="defaultFilterItems"
                :title="t('templates.filters.settings')" :list-aria-label="t('templates.filters.settings')"
                :show-label="t('templates.filters.show')" :restore-label="t('templates.filters.restore')" @change="updateFilters">
                <a-tooltip :content="t('templates.filters.settings')"><a-button class="app-btn-neutral settings-trigger" :aria-label="t('templates.filters.settings')"><IconFilter /></a-button></a-tooltip>
              </ColumnSettingsPopover>
            </div>
          </form>

          <section class="export-panel" :aria-label="t('templateExport.list')">
            <div class="export-list-actions">
              <a-button type="primary" @click="router.push({ name: 'new-export-template', query: { kind: activeKind } })">
                <template #icon><IconPlus /></template>
                {{ t('templateExport.new') }}
              </a-button>
              <div class="export-column-settings">
              <ColumnSettingsPopover v-model:visible="columnOpen" :items="columnItems" :default-items="defaultColumnItems"
                :title="t('templates.columns.settings')" :list-aria-label="t('templates.columns.settings')"
                :show-label="t('templates.filters.show')" :restore-label="t('templates.filters.restore')" @change="updateColumns">
                <a-tooltip :content="t('templates.columns.settings')"><a-button class="app-btn-neutral settings-trigger" :aria-label="t('templates.columns.settings')"><IconSettings /></a-button></a-tooltip>
              </ColumnSettingsPopover>
              </div>
            </div>
            <a-alert v-if="failed" type="error">
              {{ t('connected.loadFailed') }}
              <template #action><a-button type="text" @click="load">{{ t('connected.retry') }}</a-button></template>
            </a-alert>
            <div class="export-table">
              <a-table :data="visible" row-key="id" :loading="loading" :pagination="false" :bordered="false" :scroll="{ x: scrollWidth }" @sorter-change="sortRows">
                <template #columns>
                  <a-table-column v-for="key in visibleColumns" :key="key" :data-index="key" :title="label(key)" :width="columnWidths[key]" :fixed="key === visibleColumns[0] ? 'left' : undefined" :sortable="{ sortDirections: ['ascend','descend'], sortOrder: sortKey === key ? sortDirection : '', sorter: true }">
                    <template #cell="{ record }">
                      <router-link v-if="key === 'name'" class="draft-link export-cell-text" :title="record.name" :to="{ name: 'view-export-template', params: { draftId: record.id } }">{{ record.name }}</router-link>
                      <AppStatusTag v-else-if="key === 'status'" :role="statusRole(record.status.toLowerCase(), 'templates')" :label="t(`templateExport.states.${record.status}`)" />
                      <span v-else class="export-cell-text" :title="cellText(record, key)">{{ cellText(record, key) }}</span>
                    </template>
                  </a-table-column>
                  <a-table-column :title="t('templateExport.actions')" :width="200" fixed="right">
                    <template #cell="{ record }">
                      <div class="row-actions">
                        <a-button v-for="action in directActions(record)" :key="action" type="text"
                          :status="action === 'delete' ? 'danger' : 'normal'" @click="runAction(action, record)">{{ t(`templates.${action}`) }}</a-button>
                        <a-dropdown v-if="overflowActions(record).length" trigger="hover" position="br" popup-container="body" content-class="row-more-dropdown"
                          @select="action => runAction(action as ListAction, record)">
                          <button type="button" class="row-more" :aria-label="t('templates.more')" :title="t('templates.more')"><IconMore /></button>
                          <template #content>
                            <a-doption v-for="action in overflowActions(record)" :key="action" :value="action"  :class="{ 'row-more-danger': action === 'delete' }">{{ t(`templates.${action}`) }}</a-doption>
                          </template>
                        </a-dropdown>
                      </div>
                    </template>
                  </a-table-column>
                </template>
                <template #empty><a-empty :description="Object.values(applied).some(value => Array.isArray(value) ? value.length : value) ? t('designSystem.listNoMatch') : t('designSystem.listEmpty')" /></template>
              </a-table>
            </div>
            <AppPagination v-model:current="current" v-model:page-size="pageSize" :total="filtered.length" />
          </section>
        </div>
  </component>
  <ConfirmDialog v-if="confirmation" :visible="true" :icon="confirmation.action === 'delete' ? 'warning' : 'question'"
    :title="t(`templateExport.confirmAction.${confirmation.action}`)"
    :description="confirmation.action === 'delete' ? t('templates.deleteWarning') : confirmation.record.name"
    :cancel-text="confirmation.action === 'delete' ? t('templates.cancel') : undefined"
    :ok-text="confirmation.action === 'delete' ? t('templates.confirm') : undefined"
    :ok-loading="working" :cancel-disabled="working" :dismissible="!working"
    @update:visible="confirmation = undefined" @confirm="confirmAction" />
</template>

<style scoped>
:global(.field-catalog-drawer .arco-drawer-header) { flex: none; }
:global(.field-catalog-drawer .arco-drawer-body) { background: var(--app-fill-1); }
:global(.field-catalog-drawer .catalog) { flex: none; gap: var(--mt-ds-space-4); }
:global(.field-catalog-drawer .catalog-panel) { background: var(--app-surface); border-radius: 2px; }
.export-table :deep(.arco-table-th:is(.arco-table-col-fixed-left, .arco-table-col-fixed-right)) { background:var(--app-table-header); z-index:3; }
.export-table :deep(.arco-table-td:is(.arco-table-col-fixed-left, .arco-table-col-fixed-right)) { background:var(--app-surface); z-index:2; }
.export-table :deep(.arco-table-tr:hover .arco-table-td:is(.arco-table-col-fixed-left, .arco-table-col-fixed-right)) { background:var(--color-fill-1); }

.export-tabs { min-width: 0; }
.catalog-trigger { padding-inline: var(--mt-ds-space-2); white-space: nowrap; }
.export-tabs > :deep(.arco-tabs-nav) {
  margin-bottom: 0;
  padding: var(--mt-ds-space-4) var(--mt-ds-space-4) 0;
  background: var(--mt-ds-surface);
  border-start-start-radius: var(--mt-ds-control-radius);
  border-start-end-radius: var(--mt-ds-control-radius);
}
.export-tabs > :deep(.arco-tabs-content) { padding-top: 0; }
.export-filter {
  border-start-start-radius: 0;
  border-start-end-radius: 0;
}
.export-templates { display: flex; flex-direction: column; gap: var(--mt-ds-space-3); min-width: 0; }
.export-panel { min-width: 0; padding: var(--mt-ds-space-4); background: var(--mt-ds-surface); border-radius: var(--mt-ds-control-radius); }
.export-filter :deep(.arco-select-view-input-hidden) { max-inline-size: 0; }
.export-list-actions { display: flex; align-items: center; gap: var(--mt-ds-space-2); margin-bottom: var(--mt-ds-space-4); }
.export-column-settings { margin-inline-start: auto; flex: none; }
.export-table { min-width: 0; overflow-x: auto; }
.export-table :deep(.arco-table-th), .export-table :deep(.arco-table-td) { font-weight: var(--mt-ds-weight-body); overflow-wrap: anywhere; }
.filing-option { display: flex; align-items: baseline; justify-content: space-between; gap: var(--mt-ds-space-3); }
.filing-option > :first-child { overflow: hidden; text-overflow: ellipsis; }
.filing-option > :last-child { flex: none; color: var(--mt-ds-text-secondary); }
:global(.arco-select-option:has(.filing-option) .arco-select-option-content) { flex: 1; min-width: 0; }
.settings-trigger { display: inline-grid; width: var(--mt-ds-control-height); padding: 0; place-items: center; }
.export-table :deep(.arco-table-th) { background: var(--app-table-header); }
.export-table :deep(.arco-table-td) {
  height: 50px;
  padding: 0 var(--mt-ds-space-3);
  border-bottom: 1px solid var(--app-divider);
}
.export-table :deep(.arco-table-td .arco-table-cell) { padding-block: 0; }
.export-cell-text { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-actions { display: flex; align-items: center; gap: var(--mt-ds-space-3); white-space: nowrap; }
.row-actions :deep(.arco-btn-text) { padding: 0; border-inline-width: 0; font-size: var(--mt-ds-font-body); font-weight: var(--mt-ds-weight-body); }
.row-more {
  display: inline-grid; width: 24px; height: 24px; padding: 0; place-items: center;
  border: 0; border-radius: 2px; background: transparent;
  color: var(--app-color-primary); cursor: pointer; font-size: 16px;
}
.row-more:hover { background: var(--color-fill-2); }
.row-more:focus-visible { outline: 2px solid var(--app-color-primary); outline-offset: 2px; }
.draft-link { color: var(--mt-ds-text); text-decoration: none; }
.draft-link:hover, .draft-link:focus-visible { color: var(--app-color-primary); }
</style>
