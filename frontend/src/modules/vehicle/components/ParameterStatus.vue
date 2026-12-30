<script setup lang="ts">
import { useI18n } from 'vue-i18n';

defineProps<{ state: 'empty' | 'partial' | 'complete' | 'invalid'; collapsed?: boolean }>();
const { t } = useI18n();
</script>

<template>
  <span class="parameter-state" :class="[state, { collapsed }]">
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <template v-if="state === 'empty' || state === 'partial'">
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.6" />
        <path v-if="state === 'partial'" d="M8 3a5 5 0 0 1 0 10Z" fill="currentColor" />
      </template>
      <template v-else>
        <circle cx="8" cy="8" r="8" fill="currentColor" />
        <path :d="state === 'complete' ? 'M4 8l3 3 5-6' : 'M8 3.5v6M8 11v1.5'" fill="none" stroke="white" stroke-width="1.7" />
      </template>
    </svg>
    <span>{{ t('configurationMatrix.states.' + state) }}</span>
  </span>
</template>

<style scoped>
.parameter-state {
  display:inline-flex;
  align-items:center;
  gap:6px;
  padding:2px 5px;
  border-radius:4px;
  font-size:12px;
  line-height:18px;
  background:var(--status-fill);
}
.complete { color:var(--app-color-success); --status-fill:rgb(var(--success-1)); }
.empty { color:var(--color-text-3); --status-fill:var(--color-fill-2); }
.invalid { color:rgb(var(--red-7)); --status-fill:rgb(var(--red-1)); }
.partial { color:rgb(var(--orange-6)); --status-fill:rgb(var(--orange-1)); }
.collapsed { padding:0; background:transparent; }
.collapsed span { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
</style>
