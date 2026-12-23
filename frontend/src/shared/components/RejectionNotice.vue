<script setup lang="ts">
import { useI18n } from 'vue-i18n';

defineProps<{ status?: string; reason?: string | null }>();
const { t } = useI18n();
</script>

<template>
  <a-alert v-if="status?.toLowerCase() === 'rejected'" class="rejection-notice" type="warning" role="status">
    <span class="app-field-label">{{ t('vehicleApproval.reason') }}</span>{{ reason?.trim() || t('templateExport.noRejectionReason') }}
  </a-alert>
</template>

<style scoped>
.rejection-notice { white-space: normal; overflow-wrap: anywhere; }
</style>
