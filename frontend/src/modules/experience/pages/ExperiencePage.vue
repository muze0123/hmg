<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import { workspaceStatus, workspaceCounts, workspaceIssues, flushWorkspace, switchWorkspaceActor, resetWorkspace, exportWorkspace, importWorkspace } from '../../../app/localWorkspace';
import { MOCK_CURRENT_USER, projects } from '../../projects/data/projects';
import { items } from '../../sections/data/items';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
const { t } = useI18n();
const busy = ref(false); const confirmReset = ref(false); const input = ref<HTMLInputElement | null>(null);
const counts = computed(workspaceCounts);
const issues = computed(() => workspaceIssues());
const actors = computed(() => [...new Set(['王建国', '张三', '李四', '王五', '李思远', '张明', '李伟', '王芳', '赵磊', ...projects.value.flatMap(row => [row.owner, row.reviewer || '']), ...items.flatMap(row => [row.executor, row.reviewer])])].filter(Boolean));
async function run(action: () => Promise<unknown>) { busy.value = true; try { await action(); Message.success(t('experience.success')); } catch { Message.error(t('experience.failed')); } finally { busy.value = false; } }
async function backup() { await run(async () => { const blob = await exportWorkspace(); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `HMG-workspace-${new Date().toISOString().slice(0, 10)}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }); }
async function restore(event: Event) { const file = (event.target as HTMLInputElement).files?.[0]; if (file) await run(() => importWorkspace(file)); if (input.value) input.value.value = ''; }
</script>
<template>
  <section class="experience-page">
    <a-alert>{{ t('experience.scope') }}</a-alert>
    <div class="experience-block">
      <span>{{ t('experience.actor') }}</span>
      <a-select :model-value="MOCK_CURRENT_USER.name" :disabled="busy" @change="value => run(() => switchWorkspaceActor(String(value)))"><a-option v-for="actor in actors" :key="actor" :value="actor">{{ actor }}</a-option></a-select>
      <span>{{ t('experience.identityHelp') }}</span>
    </div>
    <div class="experience-block"><span>{{ t('experience.counts', counts) }}</span><span>{{ t('experience.revision', { revision: workspaceStatus.revision }) }}</span><span>{{ workspaceStatus.pending ? t('experience.saving') : t('experience.saved') }}</span></div>
    <a-alert v-if="workspaceStatus.error" type="error">{{ t('experience.saveError') }}</a-alert>
    <a-alert :type="issues.length ? 'error' : 'success'">{{ issues.length ? t('experience.broken', { count: issues.length }) : t('experience.valid') }}</a-alert>
    <div class="experience-block">
      <a-button :loading="busy" @click="run(flushWorkspace)">{{ t('experience.retry') }}</a-button>
      <a-button :disabled="busy" @click="backup">{{ t('experience.backup') }}</a-button>
      <a-button :disabled="busy" @click="input?.click()">{{ t('experience.restore') }}</a-button>
      <a-button :disabled="busy" @click="confirmReset = true">{{ t('experience.reset') }}</a-button>
      <input ref="input" hidden type="file" accept=".zip" :aria-label="t('experience.restore')" @change="restore" />
    </div>
    <ConfirmDialog :visible="confirmReset" :title="t('experience.resetTitle')" :description="t('experience.resetDescription')" :ok-loading="busy" :dismissible="!busy" @update:visible="confirmReset = $event" @confirm="run(async () => { await resetWorkspace(); confirmReset = false; })" />
  </section>
</template>
<style scoped>
.experience-page { padding: var(--mt-ds-space-4); background: var(--app-surface); display: flex; flex-direction: column; gap: var(--mt-ds-space-4); }
.experience-block { display: flex; flex-wrap: wrap; align-items: center; gap: var(--mt-ds-space-4); }
.experience-block :deep(.arco-select) { width: var(--mt-ds-filter-width); }
</style>
