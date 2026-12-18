<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import { IconLeft } from '@arco-design/web-vue/es/icon';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import { projects, projectStatus, MOCK_CURRENT_USER, decideProject } from '../data/projects';
import TaskDetailSection from '../components/TaskDetailSection.vue';
import TaskExecutionDrawer from '../components/TaskExecutionDrawer.vue';
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const record = computed(() => projects.value.find(item => item.id === route.params.id));
const status = computed(() => record.value ? projectStatus(record.value) : 'pending');
/* 已撤回任务只读（2026-12-16 用户裁决）：直接访问 /projects/:id/execute 也不打开执行抽屉。 */
const drawerOpen = ref(route.path.endsWith('/execute') && status.value === 'pending');
/* 已驳回返工（2026-12-17 用户裁决：已驳回需去处理）：详情页顶部提供【编辑】，打开编辑抽屉回显并重新提交。 */
const editOpen = ref(false);

/* 主任务审批模式（2026-12-17 用户裁决）：?action=review 且任务审批中、当前用户为审批人时，
   顶部操作区块渲染【取消】【驳回】【通过】三键；权限由入口 + 状态 + 审批人共同收敛。 */
const reviewing = computed(() => !!record.value && route.query.action === 'review'
  && status.value === 'reviewing' && record.value.reviewer === MOCK_CURRENT_USER.name);
const approval = ref<'completed' | 'rejected'>();
const opinion = ref('');
const opinionError = ref(false);
const busy = ref(false);
const approvalTitle = computed(() => t(approval.value === 'completed' ? 'projectApproval.opinionTitle' : 'projectApproval.rejectTitle'));
const approvalLabel = computed(() => t(approval.value === 'completed' ? 'projectApproval.opinion' : 'projectApproval.rejectReason'));
function openApproval(result: 'completed' | 'rejected') {
  if (!reviewing.value || busy.value) return;
  approval.value = result; opinion.value = ''; opinionError.value = false;
  nextTick(() => document.getElementById('project-approval-opinion')?.focus());
}
function closeApproval() { approval.value = undefined; opinion.value = ''; opinionError.value = false; }
async function confirmApproval() {
  if (!approval.value || !reviewing.value || busy.value || !record.value) return;
  if (!opinion.value.trim() || Array.from(opinion.value).length > 200) {
    opinionError.value = true;
    nextTick(() => document.getElementById('project-approval-opinion')?.focus());
    return;
  }
  busy.value = true;
  try {
    const ok = decideProject(record.value.id, approval.value, opinion.value.trim());
    if (!ok) { Message.warning(t('projectApproval.changed')); return; }
    const result = approval.value;
    closeApproval();
    Message.success(t(result === 'completed' ? 'projectApproval.approved' : 'projectApproval.rejected'));
    // 审批完成回到只读详情（清掉 action=review），审批意见可在处理时间线查看。
    await router.replace({ path: `/projects/${record.value.id}` });
  } finally { busy.value = false; }
}
</script>
<template>
<main v-if="record" class="task-detail">
  <header class="detail-toolbar"><nav class="detail-crumb" :aria-label="t('taskExecution.title')"><router-link to="/projects"><IconLeft />{{ t('projects.title') }}</router-link><span>/</span><strong aria-current="page">{{ t('taskExecution.title') }}</strong></nav>
    <a-space v-if="reviewing"><a-button class="app-btn-neutral" :disabled="busy" @click="router.push('/projects')">{{ t('projectApproval.cancel') }}</a-button><a-button class="app-btn-neutral" :disabled="busy" @click="openApproval('rejected')">{{ t('projectApproval.reject') }}</a-button><a-button type="primary" :loading="busy" @click="openApproval('completed')">{{ t('projectApproval.pass') }}</a-button></a-space>
    <a-space v-else-if="status === 'pending'"><a-button @click="router.push('/projects')">{{ t('taskExecution.cancel') }}</a-button><a-button type="primary" @click="drawerOpen=true">{{ t('projects.execute') }}</a-button></a-space>
    <a-space v-else-if="status === 'rejected'"><a-button @click="router.push('/projects')">{{ t('taskExecution.cancel') }}</a-button><a-button type="primary" @click="editOpen=true">{{ t('projects.edit') }}</a-button></a-space>
  </header>
  <TaskDetailSection v-for="block in (['task', 'vehicles', 'regulations', 'sections', 'subtasks', 'timeline'] as const)" :key="block" :record="record" :block="block" />
  <TaskExecutionDrawer v-if="drawerOpen" v-model:visible="drawerOpen" :task-id="record.id" />
  <TaskExecutionDrawer v-if="editOpen" v-model:visible="editOpen" :task-id="record.id" edit />
  <a-modal :visible="!!approval" :width="560" :title="approvalTitle" :mask-closable="false" :esc-to-close="!busy" :closable="!busy" @cancel="closeApproval">
    <a-form :model="{ opinion }" layout="vertical">
      <a-form-item required :validate-status="opinionError ? 'error' : undefined" :help="opinionError ? t('projectApproval.required') : undefined">
        <template #label><AppFieldLabel as="label" for="project-approval-opinion" :text="approvalLabel" /></template>
        <a-textarea v-model="opinion" :textarea-attrs="{ id: 'project-approval-opinion', 'aria-label': approvalLabel, 'aria-required': true, 'aria-invalid': opinionError }" :max-length="200" show-word-limit :disabled="busy" :auto-size="{ minRows: 4, maxRows: 8 }" @input="opinionError = false" />
      </a-form-item>
    </a-form>
    <template #footer><a-space>
      <a-button class="app-btn-neutral" :disabled="busy" @click="closeApproval">{{ t('projectApproval.cancel') }}</a-button>
      <a-button type="primary" :loading="busy" @click="confirmApproval">{{ t('designSystem.confirm') }}</a-button>
    </a-space></template>
  </a-modal>
</main>
<a-empty v-else :description="t('projects.missing')" />
</template>
<style scoped>

.task-detail{display:flex;flex-direction:column;gap:var(--mt-ds-space-3);min-width:0}.detail-toolbar{display:flex;align-items:center;justify-content:space-between;gap:var(--mt-ds-space-4);background:var(--app-surface);padding:var(--mt-ds-space-4);flex-wrap:wrap}.detail-crumb{display:flex;align-items:center;gap:var(--mt-ds-space-2);font-size:var(--mt-ds-font-body)}.detail-crumb a{display:flex;align-items:center;gap:var(--mt-ds-space-2);color:var(--color-text-3);text-decoration:none}.detail-crumb a:hover,.detail-crumb a:focus-visible{color:rgb(var(--primary-6))}.detail-crumb>span{color:var(--color-text-3)}.detail-crumb strong{font-weight:600;color:var(--color-text-1)}
</style>
