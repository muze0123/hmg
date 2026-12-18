<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import TaskInformationSection from './TaskInformationSection.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import RichValue from '../../vehicle/components/RichValue.vue';
import type { TemplateRecord } from '../../templates/data/templates';
import type { DependencyRecord } from '../../../shared/executionDependencies';
defineProps<{ title: string; template?: TemplateRecord; sources: DependencyRecord[] }>();
const { t } = useI18n();
function display(format: string, value: string) {
  if (!value.trim()) return '—';
  if (format === 'table') return value.split('\n').map(row => row.split('\t').join(' / ')).join('；');
  return value;
}
</script>
<template>
  <TaskInformationSection :title="title">
    <dl class="reference-meta"><dt><AppFieldLabel context="detail" :text="t('executionWorkspace.referenceTemplate')" /></dt><dd>{{ template ? `${template.name} · ${template.version}` : '—' }}</dd></dl>
    <div v-for="source in sources" :key="source.id" class="reference-source">
      <p>{{ source.id }} · {{ source.name }} · {{ source.version }}</p>
      <div class="reference-scroll"><table><thead><tr><th>{{ t('executionWorkspace.referenceField') }}</th><th>{{ t('executionWorkspace.referenceValue') }}</th></tr></thead><tbody>
        <tr v-for="field in source.entries" :key="field.id || field.name"><td>{{ field.name }}</td><td>
          <div v-for="index in Math.max(1, source.rowIds?.length || field.values.length)" :key="index" class="reference-value">
            <span v-if="(source.rowIds?.length || field.values.length) > 1">{{ t('vehicleFill.valueColumn', { n: index }) }} · </span>
            <RichValue v-if="field.format === 'rich'" :model-value="field.values[index - 1] || ''" readonly :label="field.name" :input-id="`reference-${source.id}-${field.id}-${index}`" />
            <span v-else>{{ display(field.format, field.values[index - 1] || '') }}</span>
          </div>
        </td></tr>
      </tbody></table></div>
    </div>
    <p v-if="!sources.length" class="reference-pending">{{ t('executionWorkspace.sourcePending') }}</p>
  </TaskInformationSection>
</template>
<style scoped>
.reference-meta { display: flex; gap: var(--mt-ds-space-2); margin: 0 0 var(--mt-ds-space-4); }
dd { margin: 0; overflow-wrap: anywhere; }
.reference-scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; min-width: 360px; }
th, td { padding: var(--mt-ds-space-3); border-bottom: 1px solid var(--app-divider); font-weight: var(--mt-ds-weight-body); text-align: left; overflow-wrap: anywhere; }
th { background: var(--app-table-header); }
.reference-value { white-space: pre-wrap; }
.reference-pending { color: var(--color-text-3); }
</style>
