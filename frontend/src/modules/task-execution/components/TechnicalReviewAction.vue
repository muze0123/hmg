<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { MOCK_CURRENT_USER } from '../../projects/data/projects';
import { childLocked } from '../../projects/data/suspension';
import { externalReviewConfig, validExternalReview } from '../../sections/data/externalReview';
import { items } from '../../sections/data/items';
import { assignmentIsMine } from '../../vehicle/data/collaboration';
import { children, legalEntries } from '../data/sectionExecution';
import { localWordExportSource } from '../utils/localWordExport';
import TaskExportDialog from './TaskExportDialog.vue';

const props = defineProps<{ taskId: string; inline?: boolean }>();
const { t } = useI18n();
const task = computed(() => children('technical').find(row => row.id === props.taskId));
const config = computed(() => {
  const section = items.find(item => item.type === 'technical' && item.id === task.value?.sectionItemId && item.project === task.value?.project);
  return section && externalReviewConfig(section);
});
const disabled = computed(() => {
  const row = task.value;
  if (!config.value?.externalReview) return t('technicalReview.unnecessary');
  if (!row || childLocked(row.project,row.status) || row.status === 'voided') return t('editingHints.parentBlocked');
  if (row.owner !== MOCK_CURRENT_USER.name && !row.assignments?.some(group => assignmentIsMine(group, MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId))) return t('editingHints.noPermission');
  return '';
});
const source = computed(() => {
  const row = task.value;
  if (!row) return;
  // Read the same projection as the legal detail, including pinned approval values.
  return localWordExportSource({ ...row, get entries() { return legalEntries('technical', row); } }, 'technical', row.regulation, 'externalReview');
});
async function send(file: Blob, fileName: string, templateId: string, recipient: string) {
  const row = task.value;
  if (!row || disabled.value || !config.value || !validExternalReview(config.value) || !recipient || recipient !== config.value?.externalReviewEmail?.trim()) throw new Error('Review configuration changed');
  const data = new FormData();
  data.set('attachment', file, fileName);
  data.set('recipient', recipient);
  data.set('project', row.project);
  data.set('taskId', row.id);
  data.set('regulation', row.regulation);
  data.set('templateId', templateId);
  data.set('operator', MOCK_CURRENT_USER.accountId);
  const response = await fetch('/api/external-review', { method: 'POST', body: data, headers: { 'X-HMG-Review': 'technical' } });
  if (!response.ok || (await response.json()).accepted !== true) throw new Error('Mail submission failed');
}
</script>

<template>
  <TaskExportDialog v-if="source && task" :inline="inline" :source="source"
    :review="{ disabled, invalidEmail: !config || !validExternalReview(config), recipient: config?.externalReviewEmail?.trim() || '', send }" />
</template>

