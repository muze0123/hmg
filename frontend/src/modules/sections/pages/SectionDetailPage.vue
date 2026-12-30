<script setup lang="ts">
import { sectionChildren, returnImpact } from '../../task-execution/data/sectionExecution';
import RejectionNotice from '../../../shared/components/RejectionNotice.vue';
import TaskPauseNotice from '../../projects/components/TaskPauseNotice.vue';
import { computed, nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import { sectionActions } from '../data/actions';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import SubtaskInformation from '../components/SubtaskInformation.vue';
import SectionExecutionDrawer from '../components/SectionExecutionDrawer.vue';
import TaskDetailSection from '../../projects/components/TaskDetailSection.vue';
import { projects, MOCK_CURRENT_USER } from '../../projects/data/projects';
import { childDisplayStatus, childLocked } from '../../projects/data/suspension';
import { items } from '../data/items';
import { syncConfiguredVehicles } from '../../vehicle/data/execution';
import { syncExecutionSections } from '../../task-execution/data/workspace';
import { syncTechnicalSections } from '../../technical/data/technical';
import { approveSection, rejectSection, taskCode, withdrawSection } from '../data/execution';
const selectedLaws=ref<string[]>([]); const expandReturn=ref(false);
const legalRows=computed(()=>item.value && item.value.type!=='vehicle'?sectionChildren(item.value.id):[]);
const returnIds=computed(()=>expandReturn.value && item.value?returnImpact(item.value.id,selectedLaws.value):selectedLaws.value);
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const item = computed(() => items.find(row => row.id === String(route.params.id)));
const parent = computed(() => projects.value.find(row => row.id === item.value?.project));
const rejectionReason = computed(() => {
  const section = item.value;
  if (!section) return undefined;
  return [...(parent.value?.history ?? [])].reverse().find(event =>
    event.action === 'reject' && event.taskCodes.includes(taskCode(section.type))
    && (!event.sourceId || event.sourceId === section.id))?.comment;
});
// Load the same linked execution fixtures used by the filling pages on direct detail visits.
syncConfiguredVehicles();
syncTechnicalSections();
for (const module of ['testing', 'reports', 'certificates'] as const) syncExecutionSections(module);
/** 审批操作（2026-12-17 用户裁决 + 三轮修复；2026-12-18 与主任务对齐：不限进入方式）：
 *  分项为审批中且**当前用户为该分项审批人**时渲染审批操作栏——经列表【审批】(?action=review)
 *  与经任务编号 / 【详情】直接进入同一详情页均显示，操作完全一致；对齐主任务 `TaskExecutionPage`，
 *  执行人构造审批链接不再能自批自过。 */
const availableActions = computed(() => item.value ? sectionActions(item.value) : []);
const reviewing = computed(() => availableActions.value.includes('review'));
const pending = computed(() => availableActions.value.some(action => action === 'execute' || action === 'edit'));
const withdrawalVisible = ref(false);
function confirmWithdrawal() {
  if (!item.value || !availableActions.value.includes('withdraw') || busy.value) return;
  busy.value = true;
  try {
    if (!withdrawSection(item.value.id)) { Message.warning(t('taskWithdrawal.changed')); return; }
    withdrawalVisible.value = false;
    Message.success(t('taskWithdrawal.submissionSuccess'));
  } catch (error) { Message.error(error instanceof Error?error.message:t('vehicle.actionFailed')); } finally { busy.value = false; }
}
const executionOpen = ref(route.query.action === 'execute' && pending.value);
function openExecution() {
  if (!pending.value || !item.value) return;
  executionOpen.value = true;
}
const approval = ref<'completed' | 'rejected'>();
const opinion = ref('');
const opinionError = ref(false);
const busy = ref(false);
const approvalTitle = computed(() => t(approval.value === 'completed' ? 'sections.pass' : 'sections.reject'));
const approvalLabel = computed(() => t(approval.value === 'completed' ? 'sections.note' : 'sections.rejectReason'));
function openApproval(result: 'completed' | 'rejected') {
  if (!reviewing.value || busy.value) return;
  approval.value = result; opinion.value = ''; selectedLaws.value=[]; expandReturn.value=false; opinionError.value = false;
  nextTick(() => document.getElementById('section-approval-opinion')?.focus());
}
function closeApproval() { approval.value = undefined; opinion.value = ''; opinionError.value = false; }
async function confirmApproval() {
  if (!approval.value || !reviewing.value || busy.value || !item.value) return;
  if ((approval.value === 'rejected' && !opinion.value.trim()) || Array.from(opinion.value).length > 200) { opinionError.value = true; nextTick(() => document.getElementById('section-approval-opinion')?.focus()); return; }
  if (approval.value==='rejected' && item.value.type!=='vehicle' && !selectedLaws.value.length) { Message.warning(t('mergedExecution.selectRequired')); return; }
  busy.value = true;
  try {
    const ok = approval.value === 'completed' ? approveSection(item.value.id, opinion.value.trim()) : rejectSection(item.value.id, opinion.value.trim(), returnIds.value);
    if (!ok) { Message.warning(t('taskWithdrawal.changed')); return; }
    // closeApproval 会清空 approval，提示文案需先捕获本次结果，否则通过也会提示驳回文案。
    const result = approval.value;
    closeApproval();
    Message.success(t(result === 'completed' ? 'sections.approved' : 'sections.rejectedMsg'));
    // 审批完成回到详情态（清掉 action=review，只读查看审批结果）。
    await router.replace({ path: `/sections/${item.value.id}` });
  } catch (error) { Message.error(error instanceof Error?error.message:t('vehicle.actionFailed')); } finally { busy.value = false; }
}
</script>

<template>
  <main class="section-detail">
    <AppDetailHeader
      ancestor-to="/sections"
      :ancestor-label="t('sections.title')"
      :current-label="t('sections.detail')"
      :nav-aria-label="t('sections.detailBreadcrumb')"
    >
      <template v-if="availableActions.length || (item && childDisplayStatus(item.project, item.status) === 'withdrawn')" #actions>
        <a-space>
          <a-button class="app-btn-neutral" :disabled="busy" @click="router.push('/sections')">{{ t('sections.cancel') }}</a-button>
          <a-button v-if="availableActions.includes('withdraw')" class="app-btn-neutral" :disabled="busy" @click="withdrawalVisible = true">{{ t('taskWithdrawal.submissionAction') }}</a-button>
          <a-button v-if="reviewing" class="app-btn-neutral" :disabled="busy" @click="openApproval('rejected')">{{ t('sections.reject') }}</a-button>
          <a-button v-if="reviewing" type="primary" :loading="busy" @click="openApproval('completed')">{{ t('sections.pass') }}</a-button>
          <a-button v-if="pending" type="primary" :disabled="busy" @click="openExecution">{{ t(availableActions.includes('edit') ? 'projects.edit' : 'projects.execute') }}</a-button>
        </a-space>
      </template>
    </AppDetailHeader>
    <ConfirmDialog v-model:visible="withdrawalVisible" :ok-text="t('taskWithdrawal.submissionAction')" :title="t('taskWithdrawal.submissionConfirm', { name: item?.name || '' })" :description="t('taskWithdrawal.childDescription')" :ok-loading="busy" @confirm="confirmWithdrawal" />
    <template v-if="item && parent"><TaskPauseNotice :project="item.project" :status="item.status" />
      <RejectionNotice :status="childDisplayStatus(item.project, item.status) === 'rejected' ? item.status : undefined" :reason="rejectionReason" />
      <TaskDetailSection :record="parent" block="task" />
      <TaskDetailSection :record="parent" block="vehicles" />
      <TaskDetailSection :record="parent" block="sections" :section-code="item.type" :section-item="item" />
      <SubtaskInformation :project="parent" :section="item" />
      <TaskDetailSection :record="parent" block="timeline" />
    </template>
    <section v-else class="detail-block"><a-empty :description="t('sections.missing')" /></section>
    <!-- 各分项的执行与编辑均打开分项配置抽屉；车型配置在此分配标签负责人。 -->
    <SectionExecutionDrawer v-if="executionOpen && item" v-model:visible="executionOpen" :item="item" />
    <!-- 审批意见弹窗：通过时审批意见选填，驳回理由必填，均限 200 字。 -->
    <a-modal :visible="!!approval" :width="560" :title="approvalTitle" :mask-closable="false" :esc-to-close="!busy" :closable="!busy" @cancel="closeApproval">
      <a-form :model="{ opinion }" layout="vertical">
        <a-form-item :required="approval === 'rejected'" :validate-status="opinionError ? 'error' : undefined" :help="opinionError ? t('sections.required') : undefined">
          <template #label><AppFieldLabel as="label" for="section-approval-opinion" :text="approvalLabel" /></template>
          <a-textarea v-model="opinion" :textarea-attrs="{ id: 'section-approval-opinion', 'aria-label': approvalLabel, 'aria-required': approval === 'rejected', 'aria-invalid': opinionError }" :max-length="200" show-word-limit :disabled="busy" :auto-size="{ minRows: 4, maxRows: 8 }" @input="opinionError = false" />
        </a-form-item>
        <a-form-item v-if="approval==='rejected' && item?.type!=='vehicle'" :label="t('mergedExecution.selectLaws')" required><a-select v-model="selectedLaws" multiple :placeholder="t('taskExecution.select')"><a-option v-for="row in legalRows" :key="row.id" :value="row.id">{{ row.regulation }}</a-option></a-select></a-form-item>
        <template v-if="approval==='rejected' && item && item.type!=='vehicle' && selectedLaws.length"><a-checkbox v-model="expandReturn">{{ t('mergedExecution.expandLaws') }}</a-checkbox><a-alert type="warning">{{ t('mergedExecution.impact',{laws:returnImpact(item.id,selectedLaws).map(id=>legalRows.find(row=>row.id===id)?.regulation).join('、')}) }}</a-alert></template>
      </a-form>
      <template #footer><a-space>
        <a-button class="app-btn-neutral" :disabled="busy" @click="closeApproval">{{ t('sections.cancel') }}</a-button>
        <a-button type="primary" :loading="busy" @click="confirmApproval">{{ t('designSystem.confirm') }}</a-button>
      </a-space></template>
    </a-modal>
  </main>
</template>

<style scoped>
.section-detail { display: flex; flex-direction: column; gap: var(--mt-ds-space-3); min-width: 0; color: var(--mt-ds-text); }
.section-detail :deep(.detail-ancestor:hover) { background: transparent; }
.detail-block { padding: var(--mt-ds-space-4); border-radius: var(--mt-ds-control-radius); background: var(--app-surface); min-width: 0; }
h2 { margin: 0 0 var(--mt-ds-space-3); padding-bottom: var(--mt-ds-space-3); border-bottom: 1px solid var(--app-divider); font-size: var(--mt-ds-font-title); line-height: var(--mt-ds-line-title); font-weight: var(--mt-ds-weight-title); }
</style>
