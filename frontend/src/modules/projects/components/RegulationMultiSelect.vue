<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import { MAX_TASK_REGULATIONS as limit, type regulationsForCountry } from '../data/regulationCatalog';

const props = defineProps<{
  options: ReturnType<typeof regulationsForCountry>;
  protectedLaws: Set<string>;
  disabled: boolean;
  country: string;
}>();
const laws = defineModel<string[]>({ required: true });
const { t } = useI18n();
const query = ref('');
const expanded = ref(false);
const confirmClear = ref(false);
const selected = computed(() => new Set(laws.value));
const locked = computed(() => laws.value.filter(code => props.protectedLaws.has(code)));
const canClear = computed(() => laws.value.length > locked.value.length);
const atLimit = computed(() => laws.value.length >= limit);
const choices = computed(() => props.options.map(({ code, label }) => ({
  value: code, label,
  disabled: props.protectedLaws.has(code) || (atLimit.value && !selected.value.has(code)),
})));
const labels = computed(() => new Map(props.options.map(row => [row.code, row.label])));
function matches(text: string, keyword: string) {
  return text.toLowerCase().includes(keyword.trim().toLowerCase());
}
const visibleCodes = computed(() => choices.value
  .filter(row => !props.protectedLaws.has(row.value) && matches(row.label, query.value))
  .map(row => row.value));
const picked = computed(() => visibleCodes.value.filter(code => selected.value.has(code)));
const allChecked = computed(() => picked.value.length > 0 && picked.value.length === visibleCodes.value.length);
const tooMany = computed(() => visibleCodes.value.length - picked.value.length > limit - laws.value.length);
const rules = computed(() => [{
  required: true,
  validator: (value: string[], done: (error?: string) => void) => {
    if (!value?.length) return done(t('taskExecution.selectRequired', { field: t('mainRegulations.law') }));
    if (value.length > limit) return done(t('mainRegulations.limit'));
    if (value.some(code => !labels.value.has(code))) return done(t('mainRegulations.invalid'));
    done();
  },
}]);

function changeSelection(value: unknown) {
  if (props.disabled || !Array.isArray(value)) return;
  const next = new Set<string>(value);
  if (next.size > limit || locked.value.some(code => !next.has(code))) return;
  // Arco emits the proposed value before its clear event. Keep the old selection until confirmed.
  if (next.size === locked.value.length && laws.value.length - next.size > 1) {
    expanded.value = false;
    confirmClear.value = true;
    return;
  }
  laws.value = [...next];
}
function clearSelection() {
  if (!props.disabled) laws.value = locked.value;
  confirmClear.value = false;
}
function toggleMatches() {
  if (allChecked.value) {
    const remove = new Set(picked.value);
    changeSelection(laws.value.filter(code => !remove.has(code)));
  } else if (!tooMany.value) {
    changeSelection([...laws.value, ...visibleCodes.value]);
  }
}
</script>

<template>
  <a-form-item field="regulations" :rules="rules" :validate-trigger="[]" class="regulation-field">
    <template #label><AppFieldLabel colon :text="t('mainRegulations.law')" /></template>
    <a-select class="regulation-select" multiple :limit="limit"
      :model-value="laws" :options="choices" :disabled="disabled" :allow-clear="canClear"
      :allow-search="{ retainInputValue: true }" v-model:input-value="query" v-model:popup-visible="expanded"
      :filter-option="(input, option) => matches(option.label || '', input)"
      :placeholder="t('mainRegulations.search')" :aria-label="t('mainRegulations.law')"
      @popup-visible-change="open => { if (!open) query = '' }" @update:model-value="changeSelection">
      <template #label="{ data }"><span class="law-label">{{ data.label }}</span></template>
      <template #header>
        <div class="law-menu-header">
          <a-checkbox :model-value="allChecked" :indeterminate="!!picked.length && !allChecked"
            :disabled="!visibleCodes.length || tooMany" @change="toggleMatches">
            {{ query.trim() ? t('mainRegulations.allMatches') : t('mainRegulations.all') }}
          </a-checkbox>
        </div>
        <div v-if="tooMany" class="law-menu-hint">{{ atLimit ? t('mainRegulations.limit') : t('mainRegulations.refine') }}</div>
      </template>
      <template #option="{ data }"><span class="law-option">{{ data.label }}</span></template>
    </a-select>
    <template v-if="locked.length || (country && !options.length)" #extra>
      <div v-if="locked.length">{{ t('mainRegulations.protected') }}</div>
      <div v-if="country && !options.length" class="law-alert">{{ t('mainRegulations.noLaws') }}</div>
    </template>
  </a-form-item>
  <ConfirmDialog v-model:visible="confirmClear" :title="t('mainRegulations.clearTitle')"
    :description="locked.length ? t('mainRegulations.keepLocked', { count: locked.length }) : undefined"
    :ok-text="t('mainRegulations.clear')" @confirm="clearSelection" />
</template>

<style scoped>
.regulation-select :deep(.arco-select-view-inner) { display: flex; flex-wrap: wrap; align-items: center; min-width: 0; }
.regulation-select :deep(.arco-select-view-tag) { max-width: calc(100% - var(--mt-ds-space-1)); min-width: 0; height: auto; }
.regulation-select :deep(.arco-tag-close-btn) { flex-shrink: 0; }
.regulation-select :deep(.arco-select-view-input) { flex: 1 1 2em; min-width: 2em; }
.law-label, .law-option { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
.law-option { display: block; padding-block: var(--mt-ds-space-2); line-height: var(--mt-ds-line-caption); }
.law-menu-header { padding: var(--mt-ds-space-2) var(--mt-ds-space-3); }
.law-menu-hint { padding: 0 var(--mt-ds-space-3) var(--mt-ds-space-2); font-size: var(--mt-ds-font-caption); color: var(--mt-ds-text-secondary); }
.law-alert { color: var(--app-color-danger); }
</style>
