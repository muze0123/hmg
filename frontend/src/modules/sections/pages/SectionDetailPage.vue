<script setup lang="ts">
import TaskPauseNotice from '../../projects/components/TaskPauseNotice.vue';
import { computed, nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import SubtaskInformation from '../components/SubtaskInformation.vue';
import TaskDetailSection from '../../projects/components/TaskDetailSection.vue';
import { projects, MOCK_CURRENT_USER } from '../../projects/data/projects';
import { childLocked } from '../../projects/data/suspension';
import { items } from '../data/items';
import { syncConfiguredVehicles } from '../../vehicle/data/execution';
import { syncExecutionSections } from '../../task-execution/data/workspace';
import { syncTechnicalSections } from '../../technical/data/technical';
import { approveSection, rejectSection } from '../data/execution';
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const item = computed(() => items.find(row => row.id === String(route.params.id)));
const parent = computed(() => projects.value.find(row => row.id === item.value?.project));
// Load the same linked execution fixtures used by the filling pages on direct detail visits.
syncConfiguredVehicles();
syncTechnicalSections();
for (const module of ['testing', 'reports', 'certificates'] as const) syncExecutionSections(module);
/** 审批模式（2026-12-17 用户裁决 + 三轮修复）：`?action=review`、分项为审批中且**当前用户为该分项审批人**时
 *  渲染审批操作栏；对齐主任务 `TaskExecutionPage`（同样校验 reviewer），执行人构造审批链接不再能自批自过。 */
const reviewing = computed(() =>
  !!item.value && route.query.action === 'review' && item.value.status === 'reviewing'
  && item.value.reviewer === MOCK_CURRENT_USER.accountId
  && !childLocked(item.value.project, item.value.status));
const approval = ref<'completed' | 'rejected'>();
const opinion = ref('');
const opinionError = ref(false);
const busy = ref(false);
const approvalTitle = computed(() => t(approval.value === 'completed' ? 'sections.pass' : 'sections.reject'));
const approvalLabel = computed(() => t(approval.value === 'completed' ? 'sections.note' : 'sections.rejectReason'));
function openApproval(result: 'completed' | 'rejected') {
  if (!reviewing.value || busy.value) return;
  approval.value = result; opinion.value = ''; opinionError.value = false;
  nextTick(() => document.getElementById('section-approval-opinion')?.focus());
}
function closeApproval() { approval.value = undefined; opinion.value = ''; opinionError.value = false; }
async function confirmApproval() {
  if (!approval.value || !reviewing.value || busy.value || !item.value) return;
  if (!opinion.value.trim() || Array.from(opinion.value).length > 200) { opinionError.value = true; nextTick(() => document.getElementById('section-approval-opinion')?.focus()); return; }
  busy.value = true;
  try {
    const ok = approval.value === 'completed' ? approveSection(item.value.id, opinion.value.trim()) : rejectSection(item.value.id, opinion.value.trim());
    if (!ok) { Message.warning(t('taskWithdrawal.changed')); return; }
    // closeApproval 会清空 approval，提示文案需先捕获本次结果，否则通过也会提示驳回文案。
    const result = approval.value;
    closeApproval();
    Message.success(t(result === 'completed' ? 'sections.approved' : 'sections.rejectedMsg'));
    // 审批完成回到详情态（清掉 action=review，只读查看审批结果）。
    await router.replace({ path: `/sections/${item.value.id}` });
  } finally { busy.value = false; }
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
      <!-- 审批操作（2026-12-17 用户二次裁决 + 三次裁决）：三键放顶部操作区块内居右；
           取消 = 关闭详情页返回上一层级（分项管理列表），非留在本页切只读态。 -->
      <template v-if="reviewing" #actions>
        <a-button class="app-btn-neutral" :disabled="busy" @click="router.push('/sections')">{{ t('sections.cancel') }}</a-button>
        <a-button class="app-btn-neutral" :disabled="busy" @click="openApproval('rejected')">{{ t('sections.reject') }}</a-button>
        <a-button type="primary" :loading="busy" @click="openApproval('completed')">{{ t('sections.pass') }}</a-button>
      </template>
    </AppDetailHeader>
    <template v-if="item && parent"><TaskPauseNotice :project="item.project" :status="item.status" />
      <TaskDetailSection :record="parent" block="task" />
      <TaskDetailSection :record="parent" block="sections" :section-code="item.type" />
      <SubtaskInformation :project="parent" :section="item" />
      <TaskDetailSection :record="parent" block="timeline" />
    </template>
    <section v-else class="detail-block"><a-empty :description="t('sections.missing')" /></section>
    <!-- 审批意见弹窗：通过填审批意见，驳回填驳回理由，必填 ≤200 字。 -->
    <a-modal :visible="!!approval" :width="560" :title="approvalTitle" :mask-closable="false" :esc-to-close="!busy" :closable="!busy" @cancel="closeApproval">
      <a-form :model="{ opinion }" layout="vertical">
        <a-form-item required :validate-status="opinionError ? 'error' : undefined" :help="opinionError ? t('sections.required') : undefined">
          <template #label><AppFieldLabel as="label" for="section-approval-opinion" :text="approvalLabel" /></template>
          <a-textarea v-model="opinion" :textarea-attrs="{ id: 'section-approval-opinion', 'aria-label': approvalLabel, 'aria-required': true, 'aria-invalid': opinionError }" :max-length="200" show-word-limit :disabled="busy" :auto-size="{ minRows: 4, maxRows: 8 }" @input="opinionError = false" />
        </a-form-item>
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
