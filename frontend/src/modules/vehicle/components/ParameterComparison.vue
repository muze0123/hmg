<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconInfoCircleFill } from '@arco-design/web-vue/es/icon';
import ParameterComparisonPopup from './ParameterComparisonPopup.vue';
import { richHasContent, safeRichHtml } from '../../task-execution/utils/richText';

const props = defineProps<{ values:string[]; active:number; format:string; label:string; detail:boolean }>();
const { t } = useI18n();
const badge = ref<HTMLButtonElement>();
const badgeWidth = ref(0);
watch([badge, () => props.detail], ([element, detail], _, cleanup) => {
  if (!element || detail) { badgeWidth.value = 0; return; }
  const measure = () => { badgeWidth.value = element.offsetWidth; };
  const observer = new ResizeObserver(measure);
  observer.observe(element);
  measure();
  cleanup(() => observer.disconnect());
}, { flush: 'post' });
const values = computed(() => props.values.map(raw => {
  if (!raw?.trim()) return '';
  if (props.format === 'number' && Number.isFinite(Number(raw))) return String(Number(raw));
  if (props.format === 'rich') return richHasContent(raw) ? safeRichHtml(raw) : '';
  return raw;
}));
const relation = computed(() => {
  if (props.format === 'ordered' || props.format === 'table') return;
  const list = values.value;
  const current = list[props.active];
  if (!current || !list.some((value,i) => i !== props.active && value)) return;
  const matches = list.flatMap((value,i) => value === current && i !== props.active ? [i+1] : []);
  if (!matches.length) return { text:t('configurationMatrix.different'), same:false };
  const summary = matches.length > 2;
  const text = summary
    ? t('configurationMatrix.sameCount', { count:matches.length })
    : t('configurationMatrix.same', { ids:matches.join('、') });
  return { text, same:true, summary };

});
</script>
<template>
  <div class="comparison" :class="{detail, rich:format==='rich', numeric:format==='number', tinted:!!relation, same:relation?.same}" :style="{'--badge-width': badgeWidth+'px'}">
    <div class="comparison-input"><slot /></div>
    <a-trigger v-if="relation" position="bottom" :popup-offset="8" :trigger="['hover', 'focus']">
      <button ref="badge" type="button" class="relation" :aria-label="relation.text">
        <IconInfoCircleFill /><span>{{ relation.text }}</span>
      </button>
      <template #content>
        <ParameterComparisonPopup :label="label" :values="values" :active="active" :rich="format==='rich'" :summary="relation.summary" />
      </template>
    </a-trigger>
  </div>
</template>
<style scoped>
.comparison {
  display:grid;
  grid-template-columns:minmax(0,1fr);
  min-width:0;
  --badge-inset:8px;
}
.comparison-input,.relation {grid-area:1 / 1; min-width:0}
.numeric:not(.detail) {--badge-inset:32px}
.comparison.tinted {
  --comparison-fill:rgb(var(--orange-1));
  --comparison-text:rgb(var(--orange-6));
  --reserved:calc(var(--badge-width) + var(--badge-inset) + 8px);
}
.comparison.same {
  --comparison-fill:rgb(var(--blue-1));
  --comparison-text:rgb(var(--blue-6));
}
.relation {
  z-index:1;
  place-self:center end;
  display:inline-flex;
  align-items:center;
  gap:3px;
  margin-right:var(--badge-inset);
  max-width:55%;
  padding:0 5px;
  border:0;
  border-radius:3px;
  background:var(--comparison-fill);
  color:var(--comparison-text);
  font-size:12px;
  line-height:18px;
  cursor:help;
}
.relation span {white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.relation :deep(svg) {width:14px; height:14px; flex:none}
.tinted:not(.rich) .comparison-input :deep(.arco-input-wrapper) {padding-right:var(--reserved)}
.comparison.detail {
  display:flex;
  align-items:flex-start;
  gap:12px;
  line-height:var(--mt-ds-line-body);
}
.detail .comparison-input {overflow-wrap:anywhere}
.comparison.detail .relation {
  flex:none;
  max-width:65%;
  margin:2px 0 0;
  align-self:flex-start;
}
.detail .relation span {white-space:normal; overflow-wrap:anywhere; text-align:left}
.rich .relation {align-self:start; margin-top:8px}
.rich .comparison-input :deep(.rich-toolbar-host) {padding-right:var(--reserved,0)}
.comparison.tinted .comparison-input :deep(.arco-input-wrapper:not(.arco-input-error)),
.comparison.tinted.rich .comparison-input :deep(:is(.rich-toolbar-host, .rich-editor-host, .w-e-toolbar, .w-e-text-container)) {
  background-color:var(--comparison-fill)!important;
}
</style>
