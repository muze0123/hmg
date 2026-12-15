<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId } from 'vue';
import { IconClose } from '@arco-design/web-vue/es/icon';
import { useI18n } from 'vue-i18n';

const visible = defineModel<boolean>('visible', { required: true });
const { t } = useI18n();
const titleId = useId();
const steps = ['copy', 'paste', 'upload', 'export'] as const;
const index = ref(0);
const heading = ref<HTMLHeadingElement>();
onMounted(async () => {
  await nextTick();
  heading.value?.focus();
});

function keepFocus(event: KeyboardEvent) {
  const dialog = heading.value?.closest('.arco-modal');
  const controls = dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]');
  const first = controls?.[0];
  const last = controls?.[controls.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === heading.value)) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}
const step = computed(() => steps[index.value]!);
const asset = computed(() => `${import.meta.env.BASE_URL}guides/export-template/${step.value}.png`);

function next() {
  if (index.value === steps.length - 1) visible.value = false;
  else index.value += 1;
}
</script>

<template>
  <a-modal
    v-model:visible="visible"
    modal-class="export-template-guide"
    width="min(900px, calc(100vw - 32px))"
    :mask-closable="false"
    :closable="false"
    :align-center="true"
    role="dialog"
    aria-modal="true"
    :aria-labelledby="titleId"
    @keydown.tab="keepFocus"
  >
    <template #title>
      <span :id="titleId">{{ t('templateExport.guide.title') }}</span>
      <a-button class="guide-close" type="text" :aria-label="t('designSystem.close')" @click="visible = false">
        <template #icon><IconClose /></template>
      </a-button>
    </template>

    <div class="guide-body">
      <ol class="guide-progress" :aria-label="t('templateExport.guide.progress', { current: index + 1, total: steps.length })">
        <li v-for="(item, position) in steps" :key="item" :aria-current="index === position ? 'step' : undefined">
          <span class="guide-step-dot" :aria-label="t(`templateExport.guide.${item}.title`)">{{ position + 1 }}</span>
        </li>
      </ol>
      <div class="guide-instruction" aria-live="polite">
        <h3 ref="heading" tabindex="-1">{{ t(`templateExport.guide.${step}.title`) }}</h3>
        <p>{{ t(`templateExport.guide.${step}.detail`) }}</p>
      </div>
      <img class="guide-demo" :src="asset" :alt="t(`templateExport.guide.${step}.title`)" width="900" height="562" />
    </div>

    <template #footer>
      <div class="guide-actions">
        <a-button v-if="index > 0" class="app-btn-neutral" @click="index -= 1">{{ t('templateExport.guide.previous') }}</a-button>
        <a-button type="primary" @click="next">{{ t(index === steps.length - 1 ? 'templateExport.guide.done' : 'templateExport.guide.next') }}</a-button>
      </div>
    </template>
  </a-modal>
</template>

<style scoped>
:global(.export-template-guide.arco-modal) {
  max-width: calc(100vw - 32px);
  max-height: calc(100dvh - 32px);
  display: inline-flex;
  flex-direction: column;
}
:global(.export-template-guide .arco-modal-header),
:global(.export-template-guide .arco-modal-footer) { flex: none; }
:global(.export-template-guide .arco-modal-header .arco-modal-title) {
  width: 100%;
  justify-content: flex-start;
  text-align: start;
  padding-inline: 0 calc(var(--mt-ds-control-height) + var(--mt-ds-space-3));
}
:global(.export-template-guide .arco-modal-body) {
  min-height: 0;
  overflow: auto;
}
.guide-close {
  position: absolute;
  inset-block-start: var(--mt-ds-space-2);
  inset-inline-end: var(--mt-ds-space-3);
  padding: 0;
  width: var(--mt-ds-control-height);
  color: var(--mt-ds-text-secondary);
}
.guide-body {
  display: grid;
  justify-items: center;
  gap: var(--mt-ds-space-4);
}
.guide-progress {
  display: flex;
  width: min(100%, 540px);
  margin: 0;
  padding: 0;
  list-style: none;
}
.guide-progress li {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--mt-ds-space-3);
  min-width: 0;
}
.guide-progress li + li { margin-inline-start: var(--mt-ds-space-3); }
.guide-progress li:last-child { flex: 0 0 auto; }
.guide-progress li:not(:last-child)::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--app-divider);
}
.guide-step-dot {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--mt-ds-control-height);
  height: var(--mt-ds-control-height);
  border: 1px solid var(--mt-ds-border);
  border-radius: 50%;
  color: var(--mt-ds-text-secondary);
}
.guide-progress li[aria-current='step'] .guide-step-dot {
  background: var(--mt-ds-primary);
  border-color: var(--mt-ds-primary);
  color: var(--app-on-accent);
}
.guide-instruction { max-width: 65ch; text-align: center; }
.guide-instruction h3, .guide-instruction p { margin: 0; }
.guide-instruction h3 {
  font-size: var(--mt-ds-font-title);
  line-height: var(--mt-ds-line-title);
  font-weight: var(--mt-ds-weight-title);
}
.guide-instruction p { margin-block-start: var(--mt-ds-space-1); color: var(--mt-ds-text-secondary); }
.guide-demo {
  display: block;
  width: min(100%, 750px);
  height: auto;
  border: 1px solid var(--app-divider);
  border-radius: var(--mt-ds-control-radius);
}
.guide-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: var(--mt-ds-space-3);
}
.guide-actions > button { min-width: 108px; }
</style>
