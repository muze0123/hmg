<script setup lang="ts">
import { computed } from 'vue';
import { projects } from '../data/projects';
import { projectRejectionReason } from '../data/history';
import { useI18n } from 'vue-i18n';
import { childDisplayStatus, childLocked, mainTaskClosed } from '../data/suspension';
const props = defineProps<{ project: string; status: string }>();
const executionRework = computed(() => !!projects.value.find(row => row.id === props.project)?.executionRework);
const parentRejected = computed(() => mainTaskClosed(props.project) === 'rejected');
const parentReason = computed(() => projectRejectionReason(projects.value.find(row => row.id === props.project)));
const { t } = useI18n();
</script>
<template>
  <a-alert v-if="childDisplayStatus(project, status) === 'voided' || status === 'withdrawn' || childLocked(project, status)" type="warning" role="status">
    {{ t(childDisplayStatus(project, status) === 'voided' ? 'taskWithdrawal.voidedNotice' : executionRework ? 'taskWithdrawal.executionNotice' : parentRejected ? 'taskWithdrawal.rejectedNotice' : 'taskWithdrawal.notice') }} <router-link :to="`/projects/${project}`" target="_blank" rel="noopener noreferrer">{{ t('taskWithdrawal.parent') }}</router-link>
    <div v-if="parentRejected" class="parent-rejection-reason">
      <span class="app-field-label">{{ t('vehicleApproval.reason') }}</span>{{ parentReason?.trim() || t('templateExport.noRejectionReason') }}
    </div>
  </a-alert>
</template>

<style scoped>
.parent-rejection-reason {
  margin-block-start: var(--mt-ds-space-2);
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
