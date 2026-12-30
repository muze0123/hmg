<script setup lang="ts">
import { externalReviewConfig, validExternalReview } from '../data/externalReview';
import TaskPauseNotice from '../../projects/components/TaskPauseNotice.vue';
import { childLocked } from '../../projects/data/suspension';
import { computed, nextTick, reactive, ref } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import { vehicleRecords } from '../../vehicle/data/vehicle';
import { templateRecords } from '../../templates/data/templates';
import { tagRecords, TAG_OWNER_OPTIONS, normalizeTagColor, DEFAULT_TAG_COLOR } from '../../tags/data/tags';
import { tagChipColors } from '../../tags/data/tagColor';
import { projects } from '../../projects/data/projects';
import { inheritedSectionRows } from '../../projects/data/regulationIntegration';
import { regulationCatalog } from '../../projects/data/regulationCatalog';
import { matchingRegulationTemplates } from '../../templates/data/regulationMatching';
import { saveSectionExecution, sectionPeople, taskCode } from '../data/execution';
import type { Item, SectionEntry } from '../data/items';
const props = defineProps<{ item: Item }>();
const visible = defineModel<boolean>('visible');
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const parent = computed(() => projects.value.find(task => task.id === props.item.project));
const vehicle = computed(() => vehicleRecords.value.find(record => record.projectId === props.item.project));
const vehicleTemplate = computed(() => vehicle.value?.templateSnapshot ?? templateRecords.value.find(record => record.id === parent.value?.subTasks.find(task => task.code === 'vehicle')?.template));
const seeded = parent.value && props.item.type !== 'vehicle' ? inheritedSectionRows(parent.value, props.item) : [];
const rows = ref<SectionEntry[]>(seeded);
const review = reactive(externalReviewConfig(props.item));
const initialReview = JSON.stringify(review);
const reviewError = ref(false);
const reviewChoiceError = ref(false);
const tagValidation = ref(false);
const initial = ref(JSON.stringify(rows.value));
const dirty = computed(() => JSON.stringify(review) !== initialReview || JSON.stringify(rows.value) !== initial.value || JSON.stringify(tagOwnerMap.value) !== initialTagOwners);
const people = computed(() => sectionPeople(props.item));
// Saved bindings retain their label even when a version is no longer selectable.
const templates = computed(() => templateRecords.value.filter(row => row.type === taskCode(props.item.type)));
const rowTemplates = (row: SectionEntry) => matchingRegulationTemplates(templateRecords.value, taskCode(props.item.type), row.law);
const inheritedLaws = computed(() => parent.value?.regulations ?? []);
const missingScope = computed(() => props.item.type !== 'vehicle' && !inheritedLaws.value.length);
/** 法规展示文案（2026-12-16 用户裁决）：与任务执行抽屉一致，法规编号 + 法规名称。 */
const lawLabel = (law: string) => {
  const record = regulationCatalog.find(row => row.id === law);
  return record ? `${record.id} ${record.name}` : law;
};
const templateLabel = computed(() => t(`sectionExecution.templates.${props.item.type}`));
/** 标签信息（2026-12-16 用户裁决）：所选填写模版对应的标签列表（跨行去重）+ 负责人必填单选。
 *  标签取各模版 entries[].tag；负责人选择存独立响应式 Map（computed 行重建不会丢值）。
 *  2026-12-16 二次裁决：标签按标签管理参数展示——名称 chip 带标签颜色（tagChipColors 派生文字/淡底）。 */
const tagOwners = computed(() => [...TAG_OWNER_OPTIONS].map(option => ({ value: option.accountId, label: option.name })));
const tagOwnerMap = ref<Record<string, string>>({ ...(props.item.tagOwners ?? (props.item.type === 'vehicle' ? Object.fromEntries((vehicle.value?.assignments || []).map(group => [group.tag, group.owner])) : {})) });
for (const [tag, owner] of Object.entries(tagOwnerMap.value)) tagOwnerMap.value[tag] = TAG_OWNER_OPTIONS.find(option => option.name === owner || option.accountId === owner)?.accountId ?? owner;
const initialTagOwners = JSON.stringify(tagOwnerMap.value);
const tagRows = computed(() => {
  const seen = new Set<string>();
  const list: { tag: string; label: string; color: string }[] = [];
  const selectedTemplates = props.item.type === 'vehicle' ? [vehicleTemplate.value] : rows.value.map(row => templateRecords.value.find(record => record.id === row.template));
  for (const template of selectedTemplates) {
    for (const tag of template?.entries ?? []) {
      if (!tag.tag || seen.has(tag.tag)) continue;
      seen.add(tag.tag);
      const record = tagRecords.value.find(row => row.id === tag.tag);
      list.push({ tag: tag.tag, label: record?.name || tag.tag, color: normalizeTagColor(record?.color) ?? DEFAULT_TAG_COLOR });
    }
  }
  return list;
});
function tagChipStyle(color: string) {
  const { fg, bg } = tagChipColors(color);
  return { color: fg, background: bg };
}
const tagDirty = computed(() => tagRows.value.some(row => !tagOwnerMap.value[row.tag]));
function setTagOwner(tag: string, value: unknown) {
  tagOwnerMap.value = { ...tagOwnerMap.value, [tag]: typeof value === 'string' ? value : '' };
}
const busy = ref(false);
const leaveVisible = ref(false);
const formRef = ref();
const form = computed(() => ({ rows: rows.value }));
const bodyRef = ref<HTMLElement>();
function requestClose() { if (busy.value) return; if (dirty.value) leaveVisible.value = true; else visible.value = false; }
let resolveRouteLeave: ((allow: boolean) => void) | undefined;
function finishLeave(allow: boolean) {
  const resolve = resolveRouteLeave; resolveRouteLeave = undefined; leaveVisible.value = false;
  if (allow) visible.value = false;
  resolve?.(allow);
}
onBeforeRouteLeave(() => {
  if (!visible.value || !dirty.value) return true;
  if (busy.value) return false;
  leaveVisible.value = true; return new Promise<boolean>(resolve => { resolveRouteLeave = resolve; });
});
function rules(field: 'law' | 'template' | 'externalReview') {
  return [{ required: true, validator: (value: unknown, callback: (message?: string) => void) => {
    if (value === '' || value === undefined || value === null) return callback(t('taskExecution.selectRequired', { field: field === 'template' ? templateLabel.value : field === 'law' ? t('sections.law') : t('sectionExecution.externalReview') }));
    if (field === 'law' && !inheritedLaws.value.includes(String(value))) return callback(t('mainRegulations.invalid'));
    if (field === 'template') {
      const row = rows.value.find(row => row.template === value);
      if (!row || !rowTemplates(row).some(template => template.id === value)) return callback(t('sectionExecution.invalidTemplate'));
    }
    callback();
  } }];
}
async function save(submit: boolean) {
  if (busy.value) return;
  // 主任务无法规范围时保存草稿与提交均拦截（2026-12-17 二轮修复：原仅提交拦截，草稿会落到数据层
  // 返回 false 并误报「分项状态已变化」，与行内红字提示不一致）。
  if (missingScope.value) { Message.error(t('mainRegulations.missingScope')); return; }
  // 法规无可用模版属于数据前置条件缺失（2026-12-17 用户确认口径）：保存草稿与提交均拦截，
  // 行内红字 + 「配置填写模版」直达链接引导先完成模版配置与审批；提交时额外触发表单校验定位错误。
  if (props.item.type !== 'vehicle' && rows.value.some(row => !rowTemplates(row).length)) {
    if (submit) await formRef.value?.validate();
    Message.error(t('mainRegulations.missingTemplates')); return;
  }
  if (submit) {
    const errors = props.item.type === 'vehicle' ? undefined : await formRef.value?.validate();
    if (errors) { formRef.value?.scrollToField(Object.keys(errors)[0]); return; }
    tagValidation.value = true;
    if (tagDirty.value) { await nextTick(); bodyRef.value?.querySelector<HTMLElement>('.tag-owner-cell .arco-select-view-error')?.focus(); return; }
    if (props.item.type === 'technical' && review.externalReview === undefined) { reviewChoiceError.value = true; await nextTick(); bodyRef.value?.querySelector<HTMLInputElement>('.external-review-panel input[type=radio]')?.focus(); return; }
  }
  if (props.item.type === 'technical' && !validExternalReview(review)) { reviewError.value = true; await nextTick(); bodyRef.value?.querySelector<HTMLInputElement>('.external-review-email input')?.focus(); return; }
  busy.value = true;
  try {
    if (!saveSectionExecution(props.item, rows.value, submit, tagOwnerMap.value, review)) { Message.error(t('sectionExecution.changed')); return; }
    initial.value = JSON.stringify(rows.value);
    Message.success(t(submit ? 'sectionExecution.submitted' : 'sectionExecution.saved'));
    visible.value = false; emit('saved');
  } catch { Message.error(t('sectionExecution.failed')); }
  finally { busy.value = false; }
}
</script>

<template>
  <a-drawer :visible="visible" :title="t('sectionExecution.title')" width="min(1200px, 100vw)" :mask-closable="true" :esc-to-close="!leaveVisible && !busy" :closable="!busy" unmount-on-close @cancel="requestClose">
    <div ref="bodyRef" class="section-execution"><TaskPauseNotice :project="item.project" :status="item.status" />
      <section class="execution-panel">
        <h2>{{ t('sectionExecution.content') }}</h2>
        <a-descriptions :column="{ xs: 1, sm: 2, md: 2, lg: 4 }" layout="horizontal">
          <a-descriptions-item><template #label><AppFieldLabel class="app-detail-label" :text="t('sections.type')" context="detail" /></template>{{ t(`sections.${item.type}`) }}</a-descriptions-item>
          <a-descriptions-item><template #label><AppFieldLabel class="app-detail-label" :text="t('sections.end')" context="detail" /></template>{{ item.end || '—' }}</a-descriptions-item>
          <a-descriptions-item><template #label><AppFieldLabel class="app-detail-label" :text="t('sections.executor')" context="detail" /></template>{{ people.executor || '—' }}</a-descriptions-item>
          <a-descriptions-item><template #label><AppFieldLabel class="app-detail-label" :text="t('sectionExecution.reviewer')" context="detail" /></template>{{ people.reviewer || '—' }}</a-descriptions-item>
        </a-descriptions>
      </section>
      <section class="execution-panel">
        <h2>{{ t('sectionExecution.info') }}</h2>
        <a-descriptions v-if="item.type === 'vehicle'" :column="1"><a-descriptions-item><template #label><AppFieldLabel class="app-detail-label" :text="templateLabel" context="detail" /></template>{{ vehicleTemplate ? `${vehicleTemplate.name} · ${vehicleTemplate.version}` : '—' }}</a-descriptions-item></a-descriptions>
        <p v-if="missingScope" class="missing-template" role="alert">{{ t('mainRegulations.missingScope') }}</p>
        <a-form v-if="item.type !== 'vehicle'" ref="formRef" :model="form" :disabled="busy || childLocked(item.project, item.status)" class="entry-form">
          <div class="entry-scroll"><table class="entry-table"><thead><tr>
            <th scope="col">{{ t('sections.law') }}</th><th scope="col"><span class="required-mark" aria-hidden="true">*</span> {{ templateLabel }}</th>
          </tr></thead><tbody>
            <tr v-for="(row, index) in rows" :key="row.id">
              <td><a-tooltip :content="lawLabel(row.law)" :disabled="!lawLabel(row.law)" mini><a-input class="law-derived" :model-value="lawLabel(row.law)" disabled :aria-label="`${t('sections.law')} ${index + 1}`" /></a-tooltip></td>
              <td><a-form-item :field="`rows.${index}.template`" hide-label :rules="rules('template')"><a-select class="section-template-select" :disabled="item.executionSubmitted" v-model="row.template" allow-search allow-clear :placeholder="t('sectionExecution.select')" :aria-label="`${templateLabel} ${index + 1}`"><template #label><span class="section-template-option"><span class="section-template-name" :title="`${templates.find(option => option.id === row.template)?.name || ''} ${templates.find(option => option.id === row.template)?.version || ''}`">{{ templates.find(option => option.id === row.template)?.name }}</span><span class="section-template-version">{{ templates.find(option => option.id === row.template)?.version }}</span></span></template><a-option v-for="template in rowTemplates(row)" :key="template.id" :value="template.id" :label="`${template.name} · ${template.version}`"><span class="section-template-option"><span class="section-template-name" :title="`${template.name} ${template.version}`">{{ template.name }}</span><span class="section-template-version">{{ template.version }}</span></span></a-option></a-select></a-form-item>
                <p v-if="!rowTemplates(row).length" class="missing-template" role="alert">{{ t('mainRegulations.missingTemplate', { law: row.law, type: t(`sections.${item.type}`) }) }} <router-link :to="{ path: '/templates/configuration', query: { type: taskCode(item.type), regulation: row.law } }">{{ t('mainRegulations.configureTemplate') }}</router-link></p>
              </td>
            </tr>
          </tbody></table></div>
        </a-form>

      </section>
      <!-- 标签信息（2026-12-16 用户裁决）：执行信息下方，所选模版对应标签列表（去重），负责人必填单选。 -->
      <section class="execution-panel tag-info-panel" :aria-label="t('sectionExecution.tags.info')">
        <h2>{{ t('sectionExecution.tags.info') }}</h2>
        <p v-if="!tagRows.length" class="tag-empty">{{ t('sectionExecution.tags.empty') }}</p>
        <table v-else class="tag-table">
          <thead><tr>
            <th scope="col">{{ t('sectionExecution.tags.tag') }}</th><th scope="col"><span class="required-mark" aria-hidden="true">*</span> {{ t('sectionExecution.tags.owner') }}</th>
          </tr></thead>
          <tbody><tr v-for="row in tagRows" :key="row.tag">
            <td><span class="tag-chip" :style="tagChipStyle(row.color)" :title="row.label">{{ row.label }}</span></td>
            <td class="tag-owner-cell"><a-select :error="tagValidation && !tagOwnerMap[row.tag]" :model-value="tagOwnerMap[row.tag]" allow-search :placeholder="t('sectionExecution.tags.selectOwner')" :aria-label="`${t('sectionExecution.tags.owner')}：${row.label}`" :options="tagOwners" @change="setTagOwner(row.tag, $event)" /><p v-if="tagValidation && !tagOwnerMap[row.tag]" class="missing-template" role="alert">{{ t('sectionExecution.tags.ownerRequired') }}</p></td>
          </tr></tbody>
        </table>
      </section>
      <section v-if="item.type === 'technical'" class="execution-panel external-review-panel">
        <h2>{{ t('sectionExecution.externalReview') }}</h2>
        <a-form :model="review" layout="vertical" :disabled="busy || childLocked(item.project, item.status)">
          <a-form-item required :validate-status="reviewChoiceError ? 'error' : undefined" :help="reviewChoiceError ? t('sectionExecution.required') : undefined"><template #label><AppFieldLabel :text="t('sectionExecution.externalReview')" /></template><a-radio-group v-model="review.externalReview" :aria-label="t('sectionExecution.externalReview')" @change="reviewError = false; reviewChoiceError = false"><a-radio :value="false">{{ t('sections.no') }}</a-radio><a-radio :value="true">{{ t('sections.yes') }}</a-radio></a-radio-group></a-form-item>
          <a-form-item v-if="review.externalReview" class="external-review-email" required :validate-status="reviewError ? 'error' : undefined" :help="reviewError ? t('sectionExecution.externalReviewEmailInvalid') : undefined"><template #label><AppFieldLabel :text="t('sectionExecution.externalReviewEmail')" /></template><a-input class="external-review-email-input" :placeholder="t('sectionExecution.externalReviewEmailPlaceholder')" v-model="review.externalReviewEmail" :max-length="200" show-word-limit :aria-label="t('sectionExecution.externalReviewEmail')" @input="reviewError = false" /></a-form-item>
        </a-form>
      </section>
    </div>
    <template #footer><div class="execution-footer"><a-button class="app-btn-neutral" :disabled="busy" @click="requestClose">{{ t('sections.cancel') }}</a-button><a-button class="app-btn-neutral" :disabled="childLocked(item.project, item.status)" :loading="busy" @click="save(false)">{{ t('taskExecution.draft') }}</a-button><a-button type="primary" :disabled="childLocked(item.project, item.status)" :loading="busy" @click="save(true)">{{ t('taskExecution.submit') }}</a-button></div></template>
  </a-drawer>
  <ConfirmDialog :visible="leaveVisible" unsaved :title="t('projects.taskCreate.unsaved')" @update:visible="finishLeave(false)" @confirm="finishLeave(true)" />
</template>

<style scoped>
.section-execution { display: flex; flex-direction: column; gap: var(--mt-ds-space-4); min-width: 0; }
.execution-panel { padding: var(--mt-ds-space-4); background: var(--app-surface); border-radius: var(--mt-ds-control-radius); min-width: 0; }
h2 { margin: 0 0 var(--mt-ds-space-3); font-size: var(--mt-ds-font-title); font-weight: var(--mt-ds-weight-title); line-height: var(--mt-ds-line-title); }
.entry-scroll { overflow-x: auto; }
/* 2026-12-16 用户三次裁决：抽屉宽度改回 1200px；表格 width:100%（三列在宽抽屉下自然伸展）；
   标签信息表与执行信息表同宽。 */
.entry-table { width: 100%; table-layout: fixed; border-collapse: collapse; }
.entry-table th,.entry-table td { padding: var(--mt-ds-space-3); text-align: left; font-weight: var(--mt-ds-weight-body); border-bottom: 1px solid var(--app-divider); vertical-align: top; }
.entry-table th { background: var(--app-table-header); }
.entry-table th:first-child { width: 30%; }
.entry-table th:last-child { width: 180px; }
.entry-table :deep(.arco-form-item) { margin: 0; min-width: 0; width: 100%; }
.entry-table :deep(.arco-select) { width: 100%; }
.law-cell { display: flex; align-items: flex-start; gap: var(--mt-ds-space-2); }
.entry-table .law-derived { flex: 1; min-width: 0; }
/* 有值时法规文本用正文色（黑色）：Arco 禁用态用 -webkit-text-fill-color 覆盖 color，
   必须同时覆写该属性才能生效；placeholder 仍保持禁用态灰字。 */
.entry-table .law-derived :deep(.arco-input-wrapper),
.entry-table .law-derived :deep(.arco-input) { color: var(--color-text-1); }
.entry-table .law-derived :deep(.arco-input:not(:placeholder-shown)) { -webkit-text-fill-color: var(--color-text-1); }
.drag-handle { display: grid; place-items: center; flex-shrink: 0; height: var(--mt-ds-control-height); padding: 0; border: 0; background: transparent; color: var(--color-text-3); cursor: grab; }
.drag-handle:focus-visible { outline: 2px solid var(--app-color-primary); }
.entry-actions { display: flex; gap: var(--mt-ds-space-2); }
.entry-actions :deep(.arco-btn) { width: var(--mt-ds-control-height); height: var(--mt-ds-control-height); padding: 0; }
.execution-footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--mt-ds-space-3); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
:global(.arco-drawer:has(.section-execution) .arco-drawer-body) { padding: var(--mt-ds-space-4); background: var(--app-fill-1); overflow-x: hidden; }
:global(.arco-drawer:has(.section-execution).slide-right-drawer-leave-active) { transition-timing-function: linear; }
.entry-table .is-dragging { opacity: .55; cursor: grabbing; }
.entry-table .is-dragging .drag-handle { cursor: grabbing; }
.entry-table .is-drop-before td, .entry-table .is-drop-after td { background: var(--color-primary-light-1); }
.entry-table .is-drop-before td::before, .entry-table .is-drop-after td::before { position: absolute; z-index: 1; left: 0; right: 0; height: 3px; border-radius: 2px; background: var(--app-accent); content: ''; pointer-events: none; }
.entry-table .is-drop-before td, .entry-table .is-drop-after td { position: relative; }
.entry-table .is-drop-before td::before { top: 0; }
.entry-table .is-drop-after td::before { bottom: 0; }
.section-template-option { display:flex; align-items:center; justify-content:space-between; gap:var(--mt-ds-space-3); width:100%; min-width:0; }
.section-template-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.section-template-version { flex-shrink:0; color:var(--color-text-3); }
:global(.arco-select-option:has(.section-template-option) .arco-select-option-content) { display:block; flex:1; min-width:0; width:100%; }
.section-template-select :deep(.arco-select-view-value) { flex:1; min-width:0; width:100%; }
/* 标签信息表（2026-12-16 用户裁决）：与执行信息表同宽（100%，无 max-width），两列风格一致。
   2026-12-16 二次裁决：标签名称按标签管理参数渲染为带颜色 chip（tagChipColors 派生文字/淡底）。 */
.tag-table { width: 100%; table-layout: fixed; border-collapse: collapse; }
.tag-table th, .tag-table td { padding: var(--mt-ds-space-3); text-align: left; font-weight: var(--mt-ds-weight-body); border-bottom: 1px solid var(--app-divider); }
.tag-table th { background: var(--app-table-header); }
.tag-table th:first-child, .tag-table td:first-child { width: 40%; }
.tag-chip { display: inline-flex; align-items: center; max-width: 100%; padding: 4px 8px; border-radius: 2px; font-size: var(--mt-ds-font-body); font-weight: var(--mt-ds-weight-body); line-height: 22px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag-empty { margin: 0; color: var(--color-text-3); }
/* 必填标识（2026-12-16 用户裁决）：表格列名前的红色星号，与任务执行抽屉分项表格同款。 */
.required-mark { color: var(--app-color-danger); }
.missing-template { margin: var(--mt-ds-space-2) 0 0; color: var(--app-color-danger); font-size: var(--mt-ds-font-body); }
.missing-template a { color: var(--app-color-primary); }
.external-review-email-input { width: 400px; max-width: 100%; }
</style>
