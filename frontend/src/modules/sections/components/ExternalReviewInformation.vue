<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import { externalReviewConfig } from '../data/externalReview';
import type { Item } from '../data/items';
const props = defineProps<{ item: Item }>();
const { t } = useI18n();
const config = computed(() => externalReviewConfig(props.item));
</script>
<template>
  <section v-if="item.type === 'technical'" class="external-review-information">
    <h2>{{ t('sectionExecution.externalReview') }}</h2>
    <a-descriptions :column="1">
      <a-descriptions-item><template #label><AppFieldLabel class="app-detail-label" :text="t('sectionExecution.externalReview')" context="detail" /></template>{{ config.externalReview === undefined ? '—' : t(config.externalReview ? 'sections.yes' : 'sections.no') }}</a-descriptions-item>
      <a-descriptions-item v-if="config.externalReview"><template #label><AppFieldLabel class="app-detail-label" :text="t('sectionExecution.externalReviewEmail')" context="detail" /></template>{{ config.externalReviewEmail || '—' }}</a-descriptions-item>
    </a-descriptions>
  </section>
</template>
<style scoped>
.external-review-information { padding: var(--mt-ds-space-4); background: var(--app-surface); min-width: 0; overflow-wrap: anywhere; }
h2 { margin: 0 0 var(--mt-ds-space-3); font-size: var(--mt-ds-font-title); font-weight: var(--mt-ds-weight-title); line-height: var(--mt-ds-line-title); }
</style>
