<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { childLocked } from '../data/suspension';
defineProps<{ project: string; status: string }>();
const { t } = useI18n();
</script>
<template>
  <a-alert v-if="childLocked(project, status)" type="warning" role="status">
    {{ t('taskWithdrawal.notice') }} <router-link :to="`/projects/${project}`">{{ t('taskWithdrawal.parent') }}</router-link>
  </a-alert>
</template>
