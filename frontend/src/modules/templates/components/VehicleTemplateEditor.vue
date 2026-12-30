<script setup lang="ts">
import { regulationChoices } from '../../projects/data/regulationCatalog';
import { computed, ref, toRaw, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconPlus, IconDelete, IconArrowUp, IconArrowDown, IconDown, IconDragDotVertical } from '@arco-design/web-vue/es/icon';
import { Message } from '@arco-design/web-vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import { CONFIG_ITEM_MAX_LENGTH, TEMPLATE_REGION_CODES, TEMPLATE_VEHICLE_TYPE_CODES, regulationRegionOf, regulationCountryOf, TEMPLATE_REFERENCE_KEYS, REF_TO_FIELD_KEY, FIELD_TO_REF_KEY, REF_KEY_TO_TYPE, type TemplateRecord, type Entry } from '../data/templates';
import { tagRecords } from '../../tags/data/tags';
import { regionCountries } from '../data/countries';
const props = defineProps<{ record: TemplateRecord; history: TemplateRecord[] }>();
const { t, locale } = useI18n();
const attempted = ref(false);
const form = ref<{ validate: () => Promise<unknown> }>();
type BasicKey = keyof Pick<TemplateRecord,'name'|'regulationType'|'regulation'|'region'|'country'|'vehicleType'|'version'|'baseVersion'|'refVehicle'|'refTechnical'|'refTesting'|'refReport'|'description'|'versionNote'>;
type ConfigExtraKey = 'tag'|'partsCertificate'|'vehicle'|'technical'|'testing'|'report'|'note';
/* 配置项字段（vehicle/technical/testing/report）现在引用上游模版的配置项，支持清空，不再强制必填；
   必填的是基本信息中的模版级引用字段，由 a-form rules 与下方 validate 双重校验。
   2026-12-17 用户裁决：五类模版的配置信息均含「标签」字段（必填，标签库单选）。 */
function entryValid(e: Entry) {
  return !!(e.name.trim() && e.format && !!e.tag && (e.format !== 'table' || (e.columns?.length && e.columns.every(c => c.trim()))) && (
    (props.record.type === 'vehicle' && !!e.number?.trim()) ||
    (props.record.type === 'technical' && !!e.number?.trim() && !!e.partsCertificate) ||
    (!['vehicle','technical'].includes(props.record.type) && !!e.number?.trim())
  ));
}
/** 车型配置无「法规编号」字段（2026-12-22 用户裁决：列表 + 新增/编辑/详情全部去掉）：
    其适用区域/适用国家不受法规约束，区域取六区域全集、国家取所选区域的国家，两者恒可选。
    其余四类（技术资料/测试记录/报告/证书）维持 2026-12-16 裁决：法规手选在区域之前，选定后带出并锁定区域/国家。 */
const regulationScoped = computed(() => props.record.type !== 'vehicle');
/** 2026-12-16 用户裁决：法规编号在「适用区域」之前，五类模版统一手选；
    2026-12-22 起车型配置不再展示法规编号。 */
const basicKeys = computed<BasicKey[]>(() => [
  'name',
  ...(props.record.type === 'technical' ? ['regulationType'] as BasicKey[] : []),
  ...(regulationScoped.value ? ['regulation'] as BasicKey[] : []),
  'region','country','vehicleType','version','baseVersion',
  ...((TEMPLATE_REFERENCE_KEYS[props.record.type] || []) as BasicKey[]),
  'description','versionNote',
]);
const extraKeys = computed<ConfigExtraKey[]>(() => {
  switch (props.record.type) {
    case 'vehicle': return ['tag'];
    case 'technical': return ['tag','partsCertificate','vehicle'];
    case 'testing': return ['tag','technical','note'];
    case 'report': return ['tag','technical','testing','note'];
    case 'certificate': return ['tag','technical','report','note'];
    default: return ['tag','note'];
  }
});
/** 引用下拉选项：对应类型的已完成模版；testing/report/certificate 需先选法规，且只显示同法规模版。 */
function references(type: string) {
  const list = props.history.filter(r => r.type === type && r.status === 'completed');
  if (!['testing', 'report', 'certificate'].includes(props.record.type)) return list;
  const law = props.record.regulation;
  if (!law) return list;
  // 2026-12-16 用户裁决：法规选定后，引用字段只列出该法规下的模版。
  return list.filter(r => r.regulation === law || (r.type === 'technical' && props.history.find(up => up.id === r.refTechnical)?.regulation === law));
}
function clearReferenceSnapshot(key: string) {
  if (props.record.referenceSnapshots) delete props.record.referenceSnapshots[key as 'refVehicle' | 'refTechnical' | 'refTesting' | 'refReport'];
}
function refOptions(key: string) { return references(REF_KEY_TO_TYPE[key] || ''); }
function refLabel(item: TemplateRecord) { return `${item.name}  ${item.version}`; }
/** 法规编号来源（2026-12-16 用户裁决，覆盖 12-15 派生契约）：法规约束类型（技术资料/测试记录/报告/证书）手选法规；
 * 选定法规后适用区域/适用国家随之带出（区域锁定为该法规区域，国家为该法规国家），
 * 未选法规时两者禁用置灰；testing/report/certificate 的引用字段也须先选法规。
 * 车型配置无法规编号字段（2026-12-22 用户裁决），不受此约束。 */
/** 选法规后可用的区域选项：只有该法规对应的区域；
    车型配置无法规约束（2026-12-22 裁决），区域选项为六区域全集。 */
const regulationRegions = computed<string[]>(() => {
  if (!regulationScoped.value) return [...TEMPLATE_REGION_CODES];
  const law = props.record.regulation;
  if (!law) return [];
  const region = regulationRegionOf(law);
  return region ? [region] : [...TEMPLATE_REGION_CODES];
});
/** 选法规 + 区域后可用的国家选项；车型配置按所选区域取国家，不依赖法规。 */
const regulationCountries = computed<string[]>(() => {
  if (!regulationScoped.value) return [];
  const law = props.record.regulation;
  if (!law) return [];
  const country = regulationCountryOf(law, props.record.region);
  return country ? [country] : [];
});
/** 法规变化时带出区域/国家并清空引用字段（引用字段须匹配新法规）。 */
function onRegulationChange(value: unknown) {
  const law = String(value || '');
  const region = regulationRegionOf(law);
  const country = regulationCountryOf(law, region);
  props.record.region = region;
  // 同步赋值：国家直接写法规映射值（区域 change 的清空逻辑见 onRegionChange，两者不冲突）。
  (props.record as unknown as Record<string, unknown>).country = country;
  for (const key of (TEMPLATE_REFERENCE_KEYS[props.record.type] || [])) {
    clearReferenceSnapshot(key);
    (props.record as unknown as Record<string, unknown>)[key] = '';
  }
}
/** 区域变化（用户手改）：国家在法规映射范围内重新带出，否则清空。
    车型配置无法规约束（2026-12-22 裁决）：区域变化时清空已选国家，由国家下拉按新区域重新选择。 */
function onRegionChange(value: unknown) {
  const region = String(value || '');
  if (!regulationScoped.value) {
    (props.record as unknown as Record<string, unknown>).country = '';
    return;
  }
  const law = props.record.regulation;
  const country = regulationCountryOf(law, region);
  (props.record as unknown as Record<string, unknown>).country = country;
}
/** 引用字段禁用规则（2026-12-16 用户裁决）：testing/report/certificate 须先选法规。 */
function refDisabled(key: string): boolean {
  if (!['testing', 'report', 'certificate'].includes(props.record.type)) return false;
  return !props.record.regulation;
}
function refPlaceholder(key: string): string {
  return refDisabled(key) ? t('templateEditor.needRegulation') : placeholder(key, true);
}
/** 配置项字段下拉选项：来自被引用的上游模版的配置项。 */
function configFieldOptions(fieldKey: string): Entry[] {
  const refKey = FIELD_TO_REF_KEY[fieldKey];
  if (!refKey) return [];
  const refId = props.record[refKey as keyof TemplateRecord] as string | undefined;
  if (!refId) return [];
  const upstream = props.history.find(r => r.id === refId);
  return upstream ? upstream.entries : [];
}
function fieldDisabled(fieldKey: string, entry?: Entry): boolean {
  if (props.record.type === 'report' && entry && !(entry.technical && entry.testing)) {
    if (fieldKey === 'technical' && entry.testing) return true;
    if (fieldKey === 'testing' && entry.technical) return true;
  }
  const refKey = FIELD_TO_REF_KEY[fieldKey];
  return !!refKey && !props.record[refKey as keyof TemplateRecord];
}
function needRefText(fieldKey: string, entry?: Entry): string {
  if (props.record.type === 'report' && entry && ((fieldKey === 'technical' && entry.testing) || (fieldKey === 'testing' && entry.technical))) return t('templateEditor.chooseOneReference');
  return t('templateEditor.needRef', { field: t(`templateEditor.${FIELD_TO_REF_KEY[fieldKey] || ''}`) });
}
function certificateMappingValid(entry: Entry) {
  if (props.record.type !== 'certificate' || (!entry.technical && !entry.report)) return true;
  if ((entry.technical && entry.report) || entry.format === 'ordered') return false;
  const source = configFieldOptions(entry.technical ? 'technical' : 'report').find(field => field.id === (entry.technical || entry.report));
  return source?.format === entry.format
    && (entry.format !== 'table' || JSON.stringify(source.columns) === JSON.stringify(entry.columns));
}
function setReferenceField(entry: Entry, key: 'vehicle' | 'technical' | 'testing' | 'report', value: unknown) {
  if (props.record.type === 'report' && value && ((key === 'technical' && entry.testing) || (key === 'testing' && entry.technical))) return;
  entry[key] = typeof value === 'string' ? value : '';
  if (props.record.type !== 'certificate' || !entry[key]) return;
  if (key === 'technical') entry.report = '';
  if (key === 'report') entry.technical = '';
}
function referenceError(entry: Entry, key: string): string {
  if (props.record.type !== 'report' || !['technical','testing'].includes(key)) return '';
  const selected = entry[key as 'technical' | 'testing'];
  if (!selected) return '';
  const source = configFieldOptions(key).find(field => field.id === selected);
  if (entry.technical && entry.testing) return t('templateEditor.chooseOneReference');
  return source?.format === entry.format ? '' : t('templateEditor.referenceFormatMismatch');
}
function configError(entry: Entry, key: string): string {
  if (!attempted.value) return '';
  if (key === 'name' && !entry.name.trim()) return t('templateEditor.configItemHint');
  if (key === 'number' && !entry.number?.trim()) return t('templateEditor.numberHint');
  if (key === 'tag' && !entry.tag) return t('templateEditor.selectHint', {field:t('templateEditor.tag')});
  if (key === 'format' && !entry.format) return t('templateEditor.selectHint', {field:t('templateEditor.configFormat')});
  if (key === 'partsCertificate' && !entry.partsCertificate) return t('templateEditor.selectHint', {field:t('templateEditor.partsCertificate')});
  if (key === 'format' && entry.format === 'table' && (!entry.columns?.length || entry.columns.some(column => !column.trim()))) return t('templateEditor.columnError');
  if (props.record.type === 'certificate' && ['technical','report'].includes(key) && entry[key as 'technical'|'report'] && !certificateMappingValid(entry)) return t('dependencyGuard.certificateMapping');
  return referenceError(entry,key);
}
async function validate() {
  attempted.value = true;
  const errors = await form.value?.validate();
  const refs = TEMPLATE_REFERENCE_KEYS[props.record.type] || [];
  const missingRef = refs.some(ref => !props.record[ref as keyof TemplateRecord]);
  const valid = !errors && !missingRef && props.record.entries.length > 0 && props.record.entries.every(entry => entryValid(entry) && certificateMappingValid(entry) && !referenceError(entry,'technical') && !referenceError(entry,'testing'));
  if (!valid && !errors) await nextTick(() => {
    const error = document.querySelector<HTMLElement>('[data-config-error]');
    error?.scrollIntoView({block:'center',behavior:'auto'});
    error?.closest('td')?.querySelector<HTMLElement>('input,button,[tabindex="0"]')?.focus();
  });
  return valid;
}
defineExpose({ validate });
/** 国家选项：法规约束类型（四类）选定法规后限定为该法规的国家；未定法规由禁用态兜底。
    车型配置无法规约束（2026-12-22 裁决）：按所选适用区域的国家列表。 */
const countries = computed<string[]>(() => {
  if (regulationScoped.value) {
    const scoped = regulationCountries.value;
    if (scoped.length) return scoped;
  }
  return regionCountries[props.record.region] || [];
});
/** 国家展示文案：语义 code 走 templates.countries 翻译；ISO 两码（表单旧口径）走 Intl.DisplayNames。 */
function countryLabel(code: string): string {
  if (/^[A-Z]{2}$/.test(code)) return names.value.of(code) || code;
  return t(`templates.countries.${code}`);
}
const names = computed(() => new Intl.DisplayNames([locale.value], { type: 'region' }));
const historical = computed(() => props.history.filter(r => r.type === props.record.type && r.status === 'completed' && r.id !== props.record.id));
/** 基础版本选中态文案（2026-11-23 用户裁决）：组件内同时显示模版名称与版本号。 */
function baseVersionLabel(item: TemplateRecord) { return `${item.name}  ${item.version}`; }
function inherit(id: string) { const base = historical.value.find(r => r.id === id); if (base) props.record.entries = structuredClone(toRaw(base.entries)); }
/* 新增配置项支持批量（2026-11-23 用户裁决）：一次插入 1 / 10 / 20 / 50 行，
   新行结构与原单条新增一致，避免逐条点击。 */
const ADD_BATCH_SIZES = [1, 10, 20, 50] as const;
function add(count = 1) {
  const batch = Array.from({ length: count }, () => ({ id: crypto.randomUUID(), name: '', format: 'text', note: '' }));
  props.record.entries.splice(props.record.entries.length, 0, ...batch);
}
function onAddSelect(value: unknown) {
  const count = Number(value);
  if (ADD_BATCH_SIZES.some(size => size === count)) add(count);
}
function move(index: number, target: number) { if (target < 0 || target >= props.record.entries.length) return; const [entry] = props.record.entries.splice(index, 1); if (entry) props.record.entries.splice(target, 0, entry); }
const source = ref(-1); const destination = ref(-1); const after = ref(false);
function resetDrag() { source.value = destination.value = -1; }
function start(event: DragEvent, index: number) { const row = (event.target as HTMLElement).closest('tr')!; const rect = row.getBoundingClientRect(); source.value = index; event.dataTransfer?.setData('text/plain', String(index)); event.dataTransfer?.setDragImage(row, event.clientX - rect.left, event.clientY - rect.top); }
function over(event: DragEvent, index: number) { event.preventDefault(); const rect = (event.currentTarget as HTMLElement).getBoundingClientRect(); after.value = event.clientY > rect.top + rect.height / 2; const insertion = index + Number(after.value); const target = insertion > source.value ? insertion - 1 : insertion; destination.value = source.value >= 0 && target !== source.value ? index : -1; }
function drop() { if (destination.value >= 0) { const insertion = destination.value + Number(after.value); move(source.value, insertion > source.value ? insertion - 1 : insertion); } resetDrag(); }
const columnDrag = ref<{ entry: Entry; source: number; destination: number; after: boolean }>();
function startColumn(event: DragEvent, entry: Entry, index: number) {
  resetDrag();
  const row = (event.currentTarget as HTMLElement).closest('.column-row')!;
  const rect = row.getBoundingClientRect();
  columnDrag.value = { entry, source: index, destination: -1, after: false };
  event.dataTransfer?.setData('text/plain', String(index));
  event.dataTransfer?.setDragImage(row, event.clientX - rect.left, event.clientY - rect.top);
}
function overColumn(event: DragEvent, entry: Entry, index: number) {
  const drag = columnDrag.value;
  if (!drag || drag.entry !== entry) return;
  event.preventDefault();
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  drag.after = event.clientY > rect.top + rect.height / 2;
  const insertion = index + Number(drag.after);
  drag.destination = (insertion > drag.source ? insertion - 1 : insertion) === drag.source ? -1 : index;
}
function dropColumn() {
  const drag = columnDrag.value;
  if (drag && drag.destination >= 0) {
    const insertion = drag.destination + Number(drag.after);
    const target = insertion > drag.source ? insertion - 1 : insertion;
    shiftColumn(drag.entry, drag.source, target - drag.source);
  }
  columnDrag.value = undefined;
}
const columnEntry = ref<Entry>(); const batch = ref('');
function configure(entry: Entry) { columnEntry.value = entry; batch.value = (entry.columns || []).join('\n'); }
function applyColumns() { const values = batch.value.split('\n').map(v => v.trim()).filter(Boolean); if (!values.length || new Set(values).size !== values.length) { Message.error(t('templateEditor.columnError')); return; } if (columnEntry.value) columnEntry.value.columns = values; columnEntry.value = undefined; }
function shiftColumn(entry: Entry, index: number, offset: number) { const list = entry.columns || []; const target = index + offset; if (target < 0 || target >= list.length) return; const [value] = list.splice(index,1); list.splice(target,0,value!); }
const BASIC_EDITOR_KEYS = ['versionNote','baseVersion','version','regulationType','refVehicle','refTechnical','refTesting','refReport'];
function basicLabel(key: string) { return BASIC_EDITOR_KEYS.includes(key) ? t(`templateEditor.${key}`) : t(`templates.${key}`); }
function placeholder(key: string, select = false) { return t(select ? 'templateEditor.selectHint' : 'templateEditor.inputHint', { field: basicLabel(key) }); }
</script>
<template>
  <div class="vehicle-template-editor">
    <div class="editor-block"><h2>{{ t('templateEditor.basic') }}</h2>
    <a-form ref="form" :model="record" layout="vertical" class="basic-fields">
      <template v-for="key in basicKeys" :key="key">
      <a-form-item :field="key" :rules="['description','versionNote','baseVersion'].includes(key) ? [] : [{ required: true, message: t('templateEditor.required') }]" :required="!['description','versionNote','baseVersion'].includes(key)" :data-template-name="key === 'name' ? '' : undefined">
        <template #label><AppFieldLabel :text="basicLabel(key)" :colon="true" /></template>
        <a-select v-if="key === 'regulationType'" v-model="record.regulationType" :placeholder="placeholder(key,true)" allow-clear :aria-label="t('templateEditor.regulationType')"><a-option v-for="code in ['basic','single']" :key="code" :value="code">{{ t(code === 'basic' ? 'templateEditor.basicRegulation' : 'templateEditor.single') }}</a-option></a-select>
        <a-select v-else-if="key === 'regulation'" v-model="record.regulation" :placeholder="placeholder(key,true)" allow-clear allow-search :aria-label="t('templates.regulation')" @change="onRegulationChange" :options="regulationChoices" />
        <a-textarea v-else-if="key === 'description' || key === 'versionNote'" v-model="record[key]" :placeholder="placeholder(key)" :max-length="200" show-word-limit allow-clear :aria-label="t(key === 'description' ? 'templates.description' : 'templateEditor.versionNote')" />
        <a-select v-else-if="key === 'region'" v-model="record.region" :disabled="regulationScoped && !record.regulation" :placeholder="!regulationScoped || record.regulation ? placeholder('region', true) : t('templateEditor.needRegulation')" allow-clear :aria-label="t('templates.region')" @change="onRegionChange"><a-option v-for="region in regulationRegions" :key="region" :value="region">{{ t(`templates.regions.${region}`) }}</a-option></a-select>
        <a-select v-else-if="key === 'country'" v-model="record.country" :disabled="regulationScoped && !record.regulation" :placeholder="!regulationScoped || record.regulation ? placeholder('country', true) : t('templateEditor.needRegulation')" allow-search allow-clear :aria-label="t('templates.country')"><a-option v-for="country in countries" :key="country" :value="country">{{ countryLabel(country) }}</a-option></a-select>
        <a-select v-else-if="key === 'vehicleType'" v-model="record.vehicleType" :placeholder="placeholder('vehicleType', true)" allow-clear :aria-label="t('templates.vehicleType')"><a-option v-for="code in TEMPLATE_VEHICLE_TYPE_CODES" :key="code" :value="code">{{ t(`templates.vehicleTypes.${code}`) }}</a-option></a-select>
        <a-select v-else-if="key === 'baseVersion'" v-model="record.baseVersion" class="base-version-select" :placeholder="placeholder('baseVersion', true)" allow-clear :aria-label="t('templateEditor.baseVersion')" @change="value => inherit(String(value))"><a-option v-for="item in historical" :key="item.id" :value="item.id" :label="baseVersionLabel(item)"><span class="base-version-option"><span class="base-version-name">{{ item.name }}</span><span class="base-version-value">{{ item.version }}</span></span></a-option></a-select>
        <a-select v-else-if="key in REF_KEY_TO_TYPE" v-model="record[key]" @change="clearReferenceSnapshot(key)" class="base-version-select" :data-ref="key" :disabled="refDisabled(key)" :placeholder="refPlaceholder(key)" allow-search allow-clear :aria-label="basicLabel(key)"><a-option v-for="item in refOptions(key)" :key="item.id" :value="item.id" :label="refLabel(item)"><span class="base-version-option"><span class="base-version-name">{{ item.name }}</span><span class="base-version-value">{{ item.version }}</span></span></a-option></a-select>
        <a-input v-else v-model="record[key]" :placeholder="placeholder(key)" :max-length="20" show-word-limit allow-clear :aria-label="basicLabel(key)" />
      </a-form-item></template>
    </a-form></div><div class="editor-block">
    <div class="configuration-heading"><h2>{{ t('templates.entries') }}</h2><a-dropdown trigger="click" position="bl" popup-container="body" content-class="entry-add-dropdown" @select="onAddSelect"><a-button class="add-outline"><template #icon><IconPlus /></template>{{ t('templates.add') }}<IconDown class="add-caret" /></a-button><template #content><a-doption v-for="count in ADD_BATCH_SIZES" :key="count" :value="count">{{ count === 1 ? t('templateEditor.addOne') : t('templateEditor.addBatch', { count }) }}</a-doption></template></a-dropdown></div>
<div class="fields-scroll"><table class="field-table" :class="{ 'extended-table': record.type !== 'vehicle' }"><thead><tr><th></th><th>{{ t('templateEditor.number') }}</th><th>{{ t('templateEditor.configItem') }}</th><th>{{ t('templateEditor.configFormat') }}</th><th v-for="key in extraKeys" :key="key">{{ t(`templateEditor.${key}`) }}</th><th>{{ t('templates.actions') }}</th></tr></thead><tbody>
      <tr v-for="(entry,index) in record.entries" :key="entry.id" :class="{ dragging: source === index, destination: destination === index, before: destination === index && !after, after: destination === index && after }" @dragover="over($event,index)" @dragleave="destination = -1" @drop.prevent="drop">
        <td><button class="drag-handle" draggable="true" :aria-label="t('templateEditor.reorder')" @dragstart="start($event,index)" @dragend="resetDrag" @keydown.alt.up.prevent="move(index,index-1)" @keydown.alt.down.prevent="move(index,index+1)"><IconDragDotVertical /></button></td>
        <td><a-input v-model="entry.number" :error="!!configError(entry,'number')" :max-length="50" allow-clear :placeholder="t('templateEditor.numberHint')" :aria-label="t('templateEditor.number')" /><p v-if="configError(entry,'number')" class="config-error" data-config-error role="alert">{{ configError(entry,'number') }}</p></td><td><a-input v-model="entry.name" :placeholder="t('templateEditor.configItemHint')" :max-length="CONFIG_ITEM_MAX_LENGTH" allow-clear :aria-label="t('templateEditor.configItem')" /><p v-if="configError(entry,'name')" class="config-error" data-config-error role="alert">{{ configError(entry,'name') }}</p></td>
        <td><a-select class="format-select" v-model="entry.format" :placeholder="t('templateEditor.selectHint', { field: t('templateEditor.configFormat') })" :aria-label="t('templateEditor.configFormat')"><a-option v-for="format in ['number','ordered','table','rich','text']" :key="format" :value="format">{{ format === 'ordered' ? t('templateEditor.ordered') : t(`templates.${format}`) }}</a-option></a-select><div v-if="entry.format === 'table'" class="inline-columns">
          <div v-for="(_,columnIndex) in entry.columns || []" :key="columnIndex" class="column-row" :class="{ dragging: columnDrag?.entry === entry && columnDrag.source === columnIndex, destination: columnDrag?.entry === entry && columnDrag.destination === columnIndex, before: columnDrag?.entry === entry && columnDrag.destination === columnIndex && !columnDrag.after, after: columnDrag?.entry === entry && columnDrag.destination === columnIndex && columnDrag.after }" @dragover.stop="overColumn($event,entry,columnIndex)" @dragleave.stop="columnDrag && (columnDrag.destination = -1)" @drop.stop.prevent="dropColumn">
            <button type="button" class="drag-handle" draggable="true" :aria-label="t('templateEditor.reorder')" @dragstart.stop="startColumn($event,entry,columnIndex)" @dragend.stop="columnDrag = undefined" @keydown.alt.up.prevent="shiftColumn(entry,columnIndex,-1)" @keydown.alt.down.prevent="shiftColumn(entry,columnIndex,1)"><IconDragDotVertical /></button>
            <a-input v-model="entry.columns![columnIndex]" :placeholder="t('templateEditor.columnHint')" :aria-label="t('templateEditor.columnName')" />
            <a-button type="text" :aria-label="t('templates.remove')" @click="entry.columns!.splice(columnIndex,1)"><IconDelete /></a-button>
            <a-button type="text" :disabled="columnIndex === 0" :aria-label="t('templateEditor.up')" @click="shiftColumn(entry,columnIndex,-1)"><IconArrowUp /></a-button>
            <a-button type="text" :disabled="columnIndex === entry.columns!.length-1" :aria-label="t('templateEditor.down')" @click="shiftColumn(entry,columnIndex,1)"><IconArrowDown /></a-button>
          </div>
          <a-button type="text" @click="configure(entry)">{{ t('templateEditor.batch') }}</a-button>
          <a-button type="text" @click="(entry.columns ||= []).push('')"><IconPlus />{{ t('templateEditor.addColumn') }}</a-button>
        </div><p v-if="configError(entry,'format')" class="config-error" data-config-error role="alert">{{ configError(entry,'format') }}</p></td>
        <td v-for="key in extraKeys" :key="key">
          <a-input v-if="key === 'note'" v-model="entry.note" :max-length="100" allow-clear :placeholder="t('templateEditor.inputHint',{field:t('templateEditor.note')})" :aria-label="t('templateEditor.note')" />
          <a-select v-else-if="key === 'tag'" v-model="entry.tag" allow-clear allow-search :placeholder="t('templateEditor.selectHint',{field:t('templateEditor.tag')})" :aria-label="t('templateEditor.tag')"><a-option v-for="tag in tagRecords" :key="tag.id" :value="tag.id">{{ tag.name }}</a-option></a-select>
          <a-select v-else-if="key === 'partsCertificate'" v-model="entry.partsCertificate" allow-clear :placeholder="t('templateEditor.selectHint',{field:t('templateEditor.partsCertificate')})" :aria-label="t('templateEditor.partsCertificate')"><a-option v-for="code in ['yes','no']" :key="code" :value="code">{{ t(`templateEditor.${code}`) }}</a-option></a-select>
          <a-tooltip v-else :content="needRefText(key, entry)" :disabled="!fieldDisabled(key, entry)" position="top">
            <span class="ref-field-guard" :data-field="key">
              <a-select :model-value="entry[key]" @update:model-value="value => setReferenceField(entry, key, value)" :disabled="fieldDisabled(key, entry)" allow-clear allow-search :placeholder="fieldDisabled(key, entry) ? needRefText(key, entry) : t('templateEditor.selectHint',{field:t(`templateEditor.${key}`)})" :aria-label="t(`templateEditor.${key}`)"><a-option v-for="item in configFieldOptions(key)" :key="item.id" :value="item.id">{{ item.name }}</a-option></a-select>
            </span>
          </a-tooltip>
          <p v-if="configError(entry,key)" class="config-error" data-config-error role="alert">{{ configError(entry,key) }}</p>
        </td><td class="actions-cell"><div class="row-actions"><a-button :aria-label="t('templates.remove')" type="text" status="danger" @click="record.entries.splice(index,1)"><IconDelete /></a-button><a-button :aria-label="t('templates.add')" type="text" @click="add(index+1)"><IconPlus /></a-button><a-button :aria-label="t('templateEditor.up')" type="text" :disabled="index === 0" @click="move(index,index-1)"><IconArrowUp /></a-button><a-button :aria-label="t('templateEditor.down')" type="text" :disabled="index === record.entries.length-1" @click="move(index,index+1)"><IconArrowDown /></a-button></div></td>
      </tr>
    </tbody></table></div><a-empty v-if="!record.entries.length" :description="t('templateEditor.empty')" /><p v-if="attempted && !record.entries.length" class="config-error" data-config-error role="alert">{{ t('templateEditor.empty') }}</p>
    </div><a-modal :visible="!!columnEntry" :title="t('templateEditor.columns')" :mask-closable="false" @cancel="columnEntry = undefined" @ok="applyColumns">
      <p>{{ t('templateEditor.batchHint') }}</p>
      <a-textarea v-model="batch" :auto-size="{ minRows: 7, maxRows: 12 }" :placeholder="t('templateEditor.batchHint')" :aria-label="t('templateEditor.batch')" />
    </a-modal>
  </div>
</template>
<style scoped>
.config-error { margin:4px 0 0; color:var(--app-color-danger); font-size:var(--mt-ds-font-body); line-height:var(--mt-ds-line-body); overflow-wrap:anywhere; }

.vehicle-template-editor { min-width: 0; display:grid; grid-template-columns:minmax(0,1fr); gap:12px; }
.editor-block { padding:16px; background:var(--app-surface); border-radius:var(--mt-ds-control-radius); min-width:0; }
.add-outline { background:transparent; color:var(--app-color-primary); border:1px solid var(--app-color-primary); }
.add-caret { margin-left:6px; font-size:12px; }
:global(.entry-add-dropdown .arco-doption) { min-width:140px; }
.field-table .format-select { width:240px; max-width:100%; }
.inline-columns { margin-top:12px; }
td { vertical-align:top; }
.field-table { table-layout:fixed; }
.field-table:not(.extended-table) th:nth-child(2) { width:30%; }
h2 { font-size: var(--mt-ds-font-body); margin: 0 0 16px; }
.basic-fields.arco-form { display:flex; flex-direction:row; flex-wrap:wrap; gap: 16px; align-items:flex-start; }
.basic-fields :deep(.arco-form-item) { flex: 0 1 400px; max-width:100%; margin-bottom:0; }
/* 基础版本下拉项：模版名称在左、版本号在右（2026-11-23 用户裁决）。
   Arco 的 option-content 默认按内容收缩，须撑满才能令 flex 的 space-between 真正右对齐；
   下拉面板被 Teleport 到 body，故以 :global + :has 精准命中含目标结构的选项，不波及其它下拉。 */
:global(.arco-select-option:has(.base-version-option) .arco-select-option-content) { display:block; width:100%; }
.base-version-option { display:flex; align-items:center; justify-content:space-between; gap:16px; width:100%; min-width:0; }
.base-version-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.base-version-value { flex:0 0 auto; color:var(--color-text-3); font-variant-numeric:tabular-nums; }
/* 配置信息引用字段：禁用时仍需承载 tooltip 提示，包裹层撑满单元格宽度 */
.ref-field-guard { display:block; width:100%; min-width:0; }
.ref-field-guard :deep(.arco-select) { width:100%; }
.configuration-heading { display:flex; justify-content:space-between; align-items:center; margin-top:0; margin-bottom:16px; }
.configuration-heading h2 { margin:0; }
.fields-scroll { overflow-x:auto; }
.field-table { width:100%; border-collapse:collapse; min-width:1200px; }
th { background:var(--app-table-header); font-weight:400; text-align:left; }
th, td { padding:12px; border-bottom:1px solid var(--app-divider); }
th:first-child { width:40px; } th:last-child { width:184px; }
.drag-handle { border:0; background:transparent; color:var(--color-text-3); cursor:grab; width:20px; height:28px; }
.dragging { opacity:.55; cursor:grabbing; }
.destination { background:var(--color-primary-light-1); }
.before { box-shadow:0 -3px var(--app-accent); }
.after { box-shadow:0 3px var(--app-accent); }
.field-table.extended-table { min-width:1600px; }
.extended-table th:not(:first-child):not(:last-child) { width:240px; }
.row-actions { display:flex; align-items:center; gap:var(--mt-ds-space-2); flex-wrap:nowrap; }
.row-actions :deep(.arco-btn), .column-row :deep(.arco-btn) { flex:0 0 32px; width:32px; height:32px; padding:0; display:inline-flex; align-items:center; justify-content:center; }
.column-row { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
.column-row :deep(.arco-input-wrapper) { flex:1 1 0; min-width:0; }
.column-row .drag-handle { flex:0 0 20px; }

</style>
