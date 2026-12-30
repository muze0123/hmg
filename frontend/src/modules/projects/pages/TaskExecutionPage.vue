<script setup lang="ts">
import { projectRejectionReason } from '../data/history';
import RejectionNotice from '../../../shared/components/RejectionNotice.vue';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import { computed, nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import { projects, projectStatus, MOCK_CURRENT_USER, decideProject, withdrawProject } from '../data/projects';
import TaskDetailSection from '../components/TaskDetailSection.vue';
import TaskExecutionDrawer from '../components/TaskExecutionDrawer.vue';
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const record = computed(() => projects.value.find(item => item.id === route.params.id));
const status = computed(() => record.value ? projectStatus(record.value) : 'pending');
/* 已撤回任务不直接打开执行抽屉；主任务自身已撤回仅负责人可编辑重提（2026-12-21 终版）。 */
const drawerOpen = ref(route.path.endsWith('/execute') && status.value === 'pending');
/* 已驳回 / 已撤回返工：详情页顶部提供【编辑】，打开编辑抽屉回显并重新提交。 */
const editOpen = ref(false);

/* 主任务审批模式（2026-12-17 用户裁决；2026-12-18 补充）：进入任务详情即渲染审批操作——
   任务审批中且当前用户为主任务审批人时显示三键（无论是否经列表【审批】携带 ?action=review 进入，
   从任务编号链接 / 【详情】进入同一详情页同样显示）；非审批人或状态已变化时不渲染。 */
const reviewing = computed(() => !!record.value
  && status.value === 'reviewing' && [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.value.reviewer || ''));
const canWithdraw = computed(() => status.value === 'reviewing' && [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.value?.owner || ''));
const canResubmit = computed(() => status.value === 'active' && !!record.value?.executionRework && [MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId].includes(record.value?.owner || ''));
const withdrawalVisible = ref(false);
function confirmWithdrawal() {
  if (!canWithdraw.value || !record.value || busy.value) return;
  if (withdrawProject(record.value.id)) { withdrawalVisible.value = false; Message.success(t('taskWithdrawal.executionSuccess')); }
  else Message.warning(t('taskWithdrawal.changed'));
}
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
  if ((approval.value === 'rejected' && !opinion.value.trim()) || Array.from(opinion.value).length > 200) {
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
  <AppDetailHeader ancestor-to="/projects" :ancestor-label="t('projects.title')" :current-label="t('taskExecution.title')">
    <template v-if="reviewing || canWithdraw || canResubmit || ['pending','submitting','rejected'].includes(status)" #actions>
    <a-space>
      <a-button class="app-btn-neutral" :disabled="busy" @click="router.push('/projects')">{{ t('projectApproval.cancel') }}</a-button>
      <a-button v-if="canWithdraw" class="app-btn-neutral" :disabled="busy" @click="withdrawalVisible=true">{{ t('taskWithdrawal.executionAction') }}</a-button>
      <a-button v-if="reviewing" class="app-btn-neutral" :disabled="busy" @click="openApproval('rejected')">{{ t('projectApproval.reject') }}</a-button>
      <a-button v-if="reviewing" type="primary" :loading="busy" @click="openApproval('completed')">{{ t('projectApproval.pass') }}</a-button>
      <a-button v-if="status === 'pending'" type="primary" @click="drawerOpen=true">{{ t('projects.execute') }}</a-button>
      <a-button v-if="['submitting','rejected'].includes(status) || canResubmit" type="primary" @click="editOpen=true">{{ t('projects.edit') }}</a-button>
    </a-space>
    </template>
  </AppDetailHeader>
  <a-alert v-if="status === 'withdrawn' || record.executionRework" type="warning">{{ t(status === 'withdrawn' ? 'taskWithdrawal.notice' : 'taskWithdrawal.executionSelfNotice') }}</a-alert>
  <RejectionNotice :status="status" :reason="projectRejectionReason(record)" />
  <ConfirmDialog v-model:visible="withdrawalVisible" :title="t('taskWithdrawal.executionConfirm', { name: record.name })" :description="t('taskWithdrawal.executionDescription')" :ok-text="t('taskWithdrawal.executionAction')" @confirm="confirmWithdrawal" />
  <TaskDetailSection v-for="block in (['task', 'vehicles', 'regulations', 'sections', 'subtasks', 'timeline'] as const)" :key="block" :record="record" :block="block" />
  <TaskExecutionDrawer v-if="drawerOpen" v-model:visible="drawerOpen" :task-id="record.id" />
  <TaskExecutionDrawer v-if="editOpen" v-model:visible="editOpen" :task-id="record.id" edit />
  <a-modal :visible="!!approval" :width="560" :title="approvalTitle" :mask-closable="false" :esc-to-close="!busy" :closable="!busy" @cancel="closeApproval">
    <a-form :model="{ opinion }" layout="vertical">
      <a-form-item :required="approval === 'rejected'" :validate-status="opinionError ? 'error' : undefined" :help="opinionError ? t('projectApproval.required') : undefined">
        <template #label><AppFieldLabel as="label" for="project-approval-opinion" :text="approvalLabel" /></template>
        <a-textarea v-model="opinion" :textarea-attrs="{ id: 'project-approval-opinion', 'aria-label': approvalLabel, 'aria-required': approval === 'rejected', 'aria-invalid': opinionError }" :max-length="200" show-word-limit :disabled="busy" :auto-size="{ minRows: 4, maxRows: 8 }" @input="opinionError = false" />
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

.task-detail{display:flex;flex-direction:column;gap:var(--mt-ds-space-3);min-width:0}
</style>
