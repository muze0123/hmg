<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ label:string; values:string[]; active:number; rich:boolean; summary?:boolean }>();
const { t } = useI18n();
const list = ref<HTMLElement>();

// Rich values have already been sanitized by ParameterComparison.
const previews = computed(() => props.values.map(value => {
  if (!props.rich) return { text:value, image:'' };
  const template = document.createElement('template');
  template.innerHTML = value;
  const image = template.content.querySelector('img[src]')?.getAttribute('src') || '';
  return { text:template.content.textContent?.trim() || '', image };
}));

const rows = computed(() => {
  const result: { index:number; numbers:number[]; text:string; image:string }[] = [];
  const groups = new Map<string,number[]>();
  previews.value.forEach((preview,index) => {
    const value = props.values[index];
    if (props.summary && index !== props.active && value) {
      const existing = groups.get(value);
      if (existing) { existing.push(index+1); return; }
      const numbers = [index+1];
      groups.set(value,numbers);
      result.push({ ...preview, index, numbers });
    } else {
      result.push({ ...preview, index, numbers:[index+1] });
    }
  });
  return result;
});

function fragments(text:string, index:number) {
  const base = index === props.active
    ? previews.value.find(row => row.text && row.text !== text)?.text
    : previews.value[props.active]?.text;
  if (!base || base === text) return [text];
  let start = 0, end = 0;
  while (start < text.length && text[start] === base[start]) start++;
  while (end < Math.min(text.length,base.length)-start && text.at(-1-end) === base.at(-1-end)) end++;
  return [text.slice(0,start), text.slice(start,text.length-end), text.slice(text.length-end)];
}

onMounted(() => {
  const panel = list.value;
  const current = panel?.querySelector<HTMLElement>('[aria-current="true"]');
  if (panel && current && current.offsetTop + current.offsetHeight > panel.clientHeight) {
    panel.scrollTop = current.offsetTop - Math.max(0, (panel.clientHeight-current.offsetHeight)/2);
  }
});
</script>

<template>
  <div class="comparison-popup" :class="{ 'is-rich': rich }" role="tooltip">
    <div class="popup-heading">
      <strong>{{ label }}</strong>
      <span v-if="rich">{{ t('configurationMatrix.fragments') }}</span>
    </div>
    <div ref="list" class="comparison-list">
      <div v-for="row in rows" :key="row.index" class="comparison-row" :class="{grouped:row.numbers.length>1}" :aria-current="row.index===active">
        <img v-if="row.image" :src="row.image" alt="" referrerpolicy="no-referrer" />
        <div class="parameter-name">
          {{ t('vehicleFill.valueColumn',{n:row.numbers.join('、')}) }}
          <span v-if="row.index===active" class="current-group">{{ t('configurationMatrix.currentGroup') }}</span>
        </div>
        <div class="parameter-value">
          <template v-if="rich && row.text"><span v-for="(piece,j) in fragments(row.text,row.index)" :key="j" :class="{difference:j===1}">{{ piece }}</span></template>
          <template v-else>{{ row.text || '—' }}</template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.comparison-popup {
  --comparison-accent:color-mix(in srgb,var(--app-status-info-fg) 65%,var(--app-tag-color-teal-fg));
  --comparison-line:color-mix(in srgb,var(--app-status-neutral-fg) 8%,var(--app-surface-popup));
  box-sizing:border-box;
  width:296px;
  max-width:calc(100vw - 24px);
  color:var(--app-status-neutral-fg);
  background:var(--app-surface-popup);
  border:1px solid var(--comparison-line);
  border-radius:6px;
  box-shadow:0 4px 16px color-mix(in srgb,var(--color-text-1) 12%,transparent);
  font-size:var(--mt-ds-font-body);
  line-height:var(--mt-ds-line-body);
  text-align:left;
}
.popup-heading {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:12px;
  padding:11px 15px 12px;
  border-bottom:1px solid var(--comparison-line);
}
.popup-heading strong {font-weight:var(--mt-ds-weight-title);overflow-wrap:anywhere}
.popup-heading span {font-size:var(--mt-ds-font-caption);color:var(--color-text-3);white-space:nowrap}
.comparison-list {
  position:relative;
  display:flex;
  flex-direction:column;
  gap:2px;
  padding:7px 7px 9px;
  max-height:min(320px,55vh);
  overflow:auto;
  overscroll-behavior:contain;
}
.comparison-row {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  padding:9px 12px 9px 10px;
  border-radius:4px;
  color:color-mix(in srgb,var(--app-status-neutral-fg) 75%,var(--app-surface-popup));
}
.parameter-name {display:flex;align-items:center;gap:14px;white-space:nowrap}
.grouped .parameter-name {white-space:normal;max-width:72%;overflow-wrap:anywhere;line-height:21px}
.grouped .parameter-value {flex:1;min-width:25%}
.is-rich .grouped {grid-template-rows:auto auto}
.is-rich .grouped .parameter-name {max-width:none}
.parameter-value {min-width:0;text-align:right;color:var(--app-status-neutral-fg);font-weight:500;overflow-wrap:anywhere;white-space:pre-wrap}
.comparison-row[aria-current="true"] {
  color:var(--comparison-accent);
  background:color-mix(in srgb,var(--app-status-info-bg) 63%,var(--app-surface-popup));
}
.comparison-row[aria-current="true"] .parameter-value {color:inherit}
.current-group {
  padding:2px 9px;
  border-radius:4px;
  background:color-mix(in srgb,var(--app-status-info-bg) 95%,var(--app-tag-color-teal));
  font-size:var(--mt-ds-font-caption);
  line-height:18px;
  font-weight:500;
}
.is-rich {width:400px}
.is-rich .comparison-list {padding-bottom:13px}
.is-rich .comparison-row {
  display:grid;
  grid-template-columns:auto minmax(0,1fr);
  grid-template-rows:22px auto;
  gap:2px 12px;
  padding:8px 12px 12px;
}
.is-rich .comparison-row:not(:has(img)) {grid-template-columns:minmax(0,1fr)}
.is-rich img {grid-row:1 / 3;width:78px;height:44px;object-fit:cover;align-self:start;margin-top:2px}
.is-rich .parameter-name {font-size:var(--mt-ds-font-caption);font-weight:500}
.is-rich .comparison-row .parameter-value {color:var(--app-status-neutral-fg);text-align:left;font-weight:var(--mt-ds-weight-body)}
.is-rich .difference {font-weight:var(--mt-ds-weight-title)}
.is-rich [aria-current="true"] .difference {color:rgb(var(--orange-6))}
</style>
