<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconPlusCircle, IconMinusCircle } from '@arco-design/web-vue/es/icon';
import ParameterComparison from './ParameterComparison.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
const props = defineProps<{ values:string[]; active:number; detail:boolean; invalid:boolean; modelValue: string; columns: string[]; readonly: boolean; label: string; inputPrefix: string; referenceDisabledHint?: string }>();
const emit = defineEmits<{ 'update:modelValue': [string] }>();
const { t } = useI18n();
const names = computed(() => props.columns.length ? props.columns : [props.label]);
const matrices = computed(()=>props.values.map(value=>value.split('\n').map(row=>row.split('\t'))));
const multiRow = computed(() => matrices.value.some(matrix => matrix.length > 1));
function comparisonLabel(column: string, row: number) {
  const field = `${props.label} · ${column}`;
  return multiRow.value ? t('configurationMatrix.rowLabel', { field, row: row + 1 }) : field;
}
const lines = computed(() => (props.modelValue || Array(names.value.length).fill('').join('\t')).split('\n').map(line => names.value.map((_, index) => line.split('\t')[index] || '')));
function cellError(column:string) {
  const name = column.replace(/[（(].*$/,'').trim();
  const dimension = ({'长':'length','宽':'width','高':'height'} as Record<string,string>)[name];
  return t('configurationMatrix.enterField',{field:dimension ? t('configurationMatrix.dimensions.'+dimension) : name || column});
}
function write(rows: string[][]) { if (!props.readonly) emit('update:modelValue', rows.map(row => row.join('\t')).join('\n')); }
function change(row: number, column: number, value: string) { const rows = lines.value.map(line => [...line]); rows[row]![column] = value; write(rows); }
function add(after: number) { const rows = lines.value.map(line => [...line]); rows.splice(after + 1, 0, names.value.map(() => '')); write(rows); }
function remove(index: number) { if (lines.value.length <= 1) return; write(lines.value.filter((_, row) => row !== index)); }
</script>
<template>
  <div class="table-value-scroll">
    <div class="table-value" :class="{detail}" :style="{'--table-columns': names.length}" role="group" :aria-label="`${label} ${active + 1}`">
      <div class="table-value-heading">
        <AppFieldLabel v-for="(column,index) in names" :key="index" :as="detail ? 'span' : 'label'" :for="`${inputPrefix}-0-${index}`" :text="column" />
      </div>
      <div v-for="(line,row) in lines" :key="row" class="table-value-row">
        <div v-for="(column,index) in names" :key="index" class="table-value-field">
          <ParameterComparison :label="comparisonLabel(column,row)" :values="matrices.map(matrix=>matrix[row]?.[index] || '')" :active="active" format="text" :detail="detail">
          <span v-if="detail">{{ line[index] || '—' }}</span>
          <a-tooltip v-else :content="referenceDisabledHint" :disabled="!referenceDisabledHint"><div :class="{'reference-input':!!referenceDisabledHint}" :tabindex="referenceDisabledHint ? 0 : undefined" :aria-label="referenceDisabledHint">
          <a-input :error="invalid && !line[index]?.trim()" :model-value="line[index]" :disabled="readonly" :placeholder="t('configurationMatrix.enter')" :input-attrs="{id:`${inputPrefix}-${row}-${index}`,'aria-invalid':invalid && !line[index]?.trim(),'aria-describedby':invalid && !line[index]?.trim() ? `${inputPrefix}-error-${row}-${index}` : undefined,'aria-label':`${label} ${active + 1} ${row + 1} ${column}`}" @update:model-value="value => change(row,index,value)" />
          </div></a-tooltip>
          </ParameterComparison>
          <p v-if="invalid && !line[index]?.trim()" :id="`${inputPrefix}-error-${row}-${index}`" role="alert" tabindex="-1">{{ cellError(column) }}</p>
        </div>
        <div v-if="!readonly" class="table-value-actions">
          <a-tooltip :content="t('configurationMatrix.addTableRow')"><a-button type="text" :aria-label="t('configurationMatrix.addTableRowAt',{row:row+1,field:label})" @click="add(row)"><IconPlusCircle /></a-button></a-tooltip>
          <a-tooltip v-if="lines.length > 1" :content="t('configurationMatrix.removeTableRow')"><a-button type="text" :aria-label="t('configurationMatrix.removeTableRowAt',{row:row+1,field:label})" @click="remove(row)"><IconMinusCircle /></a-button></a-tooltip>
        </div>
        <p v-if="invalid && (matrices[active]?.[row]?.length || 0)>names.length" role="alert" tabindex="-1">{{ t('configurationMatrix.columnMismatch') }}</p>
      </div>
    </div>
  </div>
</template>
<style scoped>
.table-value-scroll { min-width: 0; max-width: 100%; overflow-x: auto; }
.table-value { min-width: calc(var(--table-columns) * 200px + 64px); }
.table-value-heading,
.table-value-row { display: grid; grid-template-columns: repeat(var(--table-columns), minmax(0,1fr)) 64px; align-items: end; gap: var(--mt-ds-space-4); }
.table-value-heading { margin-bottom: var(--mt-ds-space-2); }
.table-value-heading :deep(.mt-field-label) { min-width:0; overflow-wrap:anywhere; line-height:22px; color:var(--color-text-3); }
.table-value-row p {margin:0;color:var(--app-color-danger);font-size:var(--mt-ds-font-caption);line-height:20px}
.table-value-row > p {grid-column:1/-1}
.table-value-row { align-items:start; margin-bottom: var(--mt-ds-space-3); }
.table-value.detail { min-width:calc(var(--table-columns) * 180px); }
.detail .table-value-heading, .detail .table-value-row {
  grid-template-columns:repeat(var(--table-columns), minmax(0,1fr));
  align-items:start;
}
.detail .table-value-heading { margin-bottom:2px; }
.detail .table-value-heading :deep(.mt-field-label) { font-size:var(--mt-ds-font-caption); line-height:20px; }
.table-value-row:last-child { margin-bottom: 0; }
.table-value-field :deep(.arco-input-wrapper.arco-input-disabled),
.table-value-field :deep(.arco-input-wrapper.arco-input-disabled:hover) { background-color:var(--app-surface); border-color:var(--app-control-border); color:var(--color-text-1); }
.table-value-field :deep(.arco-input[disabled]) { color:var(--color-text-1); -webkit-text-fill-color:var(--color-text-1); opacity:1; }
.table-value-field :deep(.arco-input[disabled]::placeholder) { color:var(--color-text-3); -webkit-text-fill-color:var(--color-text-3); }
.table-value-field { min-width: 0; display: grid; gap: 4px; }
.table-value-actions { display: flex; align-items: center; min-height: var(--mt-ds-control-height); }
.table-value-actions .arco-btn { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; color: var(--color-text-3); }
.table-value-actions :deep(.arco-icon) { font-size:18px; }
.table-value-actions .arco-btn:hover { color: var(--app-color-primary); }
.reference-input { cursor:not-allowed; }
.reference-input :deep(*) { pointer-events:none; cursor:inherit; }
.reference-input :deep(.arco-input-wrapper.arco-input-disabled),
.reference-input :deep(.arco-input-wrapper.arco-input-disabled:hover) { background-color:var(--color-fill-2); color:var(--color-text-3); }
.reference-input :deep(.arco-input[disabled]) { color:var(--color-text-3); -webkit-text-fill-color:var(--color-text-3); }
.reference-input:focus-visible { outline:2px solid var(--app-accent); outline-offset:2px; }
</style>
