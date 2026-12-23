<script setup lang="ts">
import { executionActions } from '../../../shared/detailActions';
import { appendReview, currentRejectionReason, dependencySources, pendingDependencies } from '../../../shared/executionDependencies';
import RejectionNotice from '../../../shared/components/RejectionNotice.vue';
import TaskPauseNotice from '../../projects/components/TaskPauseNotice.vue';
import { childLocked, childDisplayStatus } from '../../projects/data/suspension';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { Message } from '@arco-design/web-vue';
import ExecutionTaskList from '../../task-execution/components/ExecutionTaskList.vue';
import TaskExportDialog from '../../task-execution/components/TaskExportDialog.vue';
import { localWordExportSource } from '../../task-execution/utils/localWordExport';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import VehicleValues from '../../vehicle/components/VehicleValues.vue';
import TaskReferenceSection from '../../task-execution/components/TaskReferenceSection.vue';
import TaskInformationSection from '../../task-execution/components/TaskInformationSection.vue';
import VehicleTimeline from '../../vehicle/components/VehicleTimeline.vue';
import { collaborationReady, assignmentIsMine } from '../../vehicle/data/collaboration';
import { MOCK_CURRENT_USER } from '../../projects/data/projects';
import { EDITABLE_TASK_STATUSES } from '../../../shared/taskLifecycle';
import { statusRole } from '../../../shared/status';
import { technicalTasks, technicalVehicleReady, saveTechnicalTask, syncTechnicalSections, withdrawTechnicalTask, type TechnicalTask } from '../data/technical';
const { t } = useI18n();
const route = useRoute(); const router = useRouter();
syncTechnicalSections();
const current = computed(() => technicalTasks.find(task => task.id === route.params.id));
const draft = ref<TechnicalTask>();
const exportSource = (task: TechnicalTask) => localWordExportSource(task, 'technical');
const dirty = ref(false);
const saving = ref(false);
const valuesRef = ref<InstanceType<typeof VehicleValues>>();
const coordinator = computed(() => draft.value?.owner === MOCK_CURRENT_USER.name);
const mode = computed(() => String(route.params.mode || 'view'));
// 执行门禁同时校验车型配置与模版声明的上游引用；仅引用来源「已完成」时允许填写、提交与审批。
const ready = computed(() => !!draft.value && technicalVehicleReady(draft.value) && pendingDependencies(draft.value).length === 0);
// 上游引用（含引用车型配置）未审批通过时，详情页与其它详情页一致展示警示条，并禁用【执行】等进入填写态的操作。
const blockedReferences = computed(() => draft.value ? pendingDependencies(draft.value) : []);
const dependencyMessage = computed(() => t('dependencyGuard.blocked', {
  sources: blockedReferences.value.map(field => t(`dependencyGuard.${field}`)).join('、'),
  target: t('tech.title'),
}));
const assigned = computed(() => !!draft.value && (coordinator.value || !!draft.value.assignments?.some(group => assignmentIsMine(group, MOCK_CURRENT_USER.name, MOCK_CURRENT_USER.accountId))));
// 执行与编辑保留对应页面，上游门禁通过 ready 禁用填写和写入操作。
const fillingMode = computed(() => ['execute','edit'].includes(mode.value) && !!draft.value && EDITABLE_TASK_STATUSES.includes(draft.value.status));
const participant = computed(() => !childLocked(draft.value?.project || '', draft.value?.status || '') && fillingMode.value && assigned.value);
const editable = computed(() => participant.value && ready.value && !saving.value);
/** 审批操作（2026-12-18 与主任务对齐：不限进入方式）：技术资料记录审批中且当前用户为该记录审批人即渲染，
 *  经【详情】(view) 与经列表【审批】(mode=review) 进入操作一致；防直达链接越权（reviewer 校验）。 */
const canReview = computed(() => !childLocked(draft.value?.project || '', draft.value?.status || '') && draft.value?.status === 'reviewing' && ready.value && ((current.value || draft.value)?.reviewer === MOCK_CURRENT_USER.name || (current.value || draft.value)?.reviewer === MOCK_CURRENT_USER.accountId));
const detailActions = computed(() => draft.value ? executionActions(draft.value.status, {
  locked: childLocked(draft.value.project, draft.value.status),
  participant: assigned.value,
  reviewer: canReview.value, returnedFromReview: draft.value.returnedFromReview,
}) : []);
/** 详情顶部操作（2026-12-22 19:05 用户纠正）：【执行】/【编辑】始终跳到对应子页面（/execute、/edit），
 *  上游引用未审批通过时由子页面内 participant 门禁收敛为只读与禁用保存/提交，不再从详情页拦截跳转。 */
function openDetailAction(action: 'execute' | 'edit') {
  if (!draft.value || !detailActions.value.includes(action)) return;
  router.push(`/tasks/technical/${draft.value.id}/${action}`);
}
const withdrawVisible = ref(false);
function confirmWithdrawal() {
  if (!draft.value || !detailActions.value.includes('withdraw') || saving.value) return;
  saving.value = true;
  try {
    if (!withdrawTechnicalTask(draft.value.id)) { Message.warning(t('taskWithdrawal.changed')); return; }
    draft.value = JSON.parse(JSON.stringify(current.value)); dirty.value = false; withdrawVisible.value = false;
    Message.success(t('taskWithdrawal.success'));
  } catch { Message.error(t('vehicle.actionFailed')); } finally { saving.value = false; }
}
const approvalResult = ref<'completed' | 'rejected'>();
const opinion = ref('');
const approvalError = ref(false);
const approvalLabel = computed(() => t(approvalResult.value === 'completed' ? 'vehicleApproval.opinion' : 'vehicleApproval.reason'));
const basics = ['id','name','regulation','priority','status','brand','series','model','end','owner','reviewer','template','version','region','country','type'] as const;
function fieldLabel(key: typeof basics[number]) {
  if (key === 'owner') return t('executionList.owner');
  if (key === 'regulation') return t(`tech.${key}`);
  if (key === 'brand' || key === 'series' || key === 'model') return t(`projects.${key}`);
  return t(`vehicle.${key}`);
}
function fieldValue(key: typeof basics[number]) {
  if (!draft.value) return '—';
  if (key === 'priority') return t(`projects.${draft.value.priority}`);
  if (key === 'status') return t(`taskStatus.${childDisplayStatus(draft.value.project || '', draft.value.status)}`);
  if (key === 'template') return draft.value.templateSnapshot?.name || '—';
  if (key === 'region') return t(`templates.regions.${draft.value.region}`);
  if (key === 'country') return t(`templates.countries.${draft.value.country}`);
  if (key === 'type') return t(`templates.vehicleTypes.${draft.value.type}`);
  return (key === 'id' ? draft.value.project : draft.value[key]) || '—';
}
watch(() => route.fullPath, () => {
  draft.value = current.value ? JSON.parse(JSON.stringify(current.value)) : undefined;
  dirty.value = false; opinion.value = ''; approvalResult.value = undefined; approvalError.value = false;
}, { immediate:true });
// 上游引用未审批通过或状态不可编辑时，直达 /edit 回落只读详情，URL 与页面态保持一致；
// 执行子页面（/execute）保留可达的地址语义，其内可填写性由 participant 门禁收敛为只读。
watch([() => route.fullPath, () => draft.value?.id], () => {
  if (draft.value && mode.value === 'edit' && !fillingMode.value) void router.replace(`/tasks/technical/${draft.value.id}`);
}, { immediate:true });
async function submitCurrent() { if (!editable.value || saving.value) return; await valuesRef.value?.submitMine(); }
async function persist(status?: TechnicalTask['status'], submission = false) {
  if (saving.value || !draft.value || (!editable.value && !canReview.value)) return false;
  if ((status === 'completed' || status === 'rejected') && !ready.value) return false;
  if (current.value?.status !== draft.value.status) { Message.error(t('techExecution.changed')); return false; }
  if (status === 'reviewing') {
    if (!collaborationReady(draft.value)) { Message.error(t('vehicleCollab.notReady')); return false; }
  }
  saving.value = true;
  try {
    const next: TechnicalTask = JSON.parse(JSON.stringify(draft.value));
    next.status = status ?? (next.status === 'active' || next.assignments?.some(group=>group.status==='submitted') ? 'active' : 'submitting');
    const time = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date());
    for(const entry of next.entries) if(entry.format === 'ordered') entry.values = next.rowIds!.map((_,index)=>String(index+1));
    if(status === 'reviewing') { next.returnedFromReview=false; next.executedAt=time; next.reviewedAt=''; }
    if(status === 'completed' || status === 'rejected') {
      next.reviewedAt=time; next.actual=status === 'completed'?time.slice(0,10):''; next.opinion=opinion.value.trim();
      appendReview(next,{actor:MOCK_CURRENT_USER.name,result:status,opinion:next.opinion,time});
    }
    saveTechnicalTask(next,status === 'reviewing'?'review':status === 'completed'?'approve':status === 'rejected'?'reject':submission?'execute':'draft',submission?t('configurationMatrix.submissionComment'):status === 'completed' || status === 'rejected'?opinion.value:'');
    draft.value=JSON.parse(JSON.stringify(next));dirty.value=false;opinion.value='';Message.success(t(submission ? status === 'reviewing' ? 'configurationMatrix.sentForReview' : 'configurationMatrix.submitted' : 'tech.saved'));return true;
  } catch { Message.error(t('techExecution.failed'));return false; } finally { saving.value=false; }
}
function focusApproval() { nextTick(()=>document.getElementById('technical-approval-input')?.focus()); }
function review(result:'completed'|'rejected') { if(!canReview.value || saving.value)return;approvalResult.value=result;opinion.value='';approvalError.value=false;focusApproval(); }
function closeApproval() { if(saving.value)return;approvalResult.value=undefined;opinion.value='';approvalError.value=false; }
async function confirmApproval() {
  if(!canReview.value || !approvalResult.value || saving.value)return;
  if(!opinion.value.trim() || Array.from(opinion.value).length>200) {approvalError.value=true;focusApproval();return;}
  if(await persist(approvalResult.value))closeApproval();
}
const leaveVisible=ref(false);
let resolveLeave:((allow:boolean)=>void)|undefined;
function requestLeave() { return new Promise<boolean>(resolve=>{resolveLeave=resolve;leaveVisible.value=true;}); }
function finishLeave(allow:boolean) {leaveVisible.value=false;resolveLeave?.(allow);resolveLeave=undefined;}
onBeforeRouteLeave(()=>!dirty.value && !valuesRef.value?.overlayDirty || requestLeave());
onBeforeRouteUpdate(()=>!dirty.value && !valuesRef.value?.overlayDirty || requestLeave());
function beforeUnload(event:BeforeUnloadEvent) {if(!dirty.value && !valuesRef.value?.overlayDirty)return;event.preventDefault();event.returnValue='';}
window.addEventListener('beforeunload',beforeUnload);
onBeforeUnmount(()=>window.removeEventListener('beforeunload',beforeUnload));
</script>
<template>
  <main class="technical-page">
    <ExecutionTaskList v-if="!route.params.id" module="technical" :rows="technicalTasks" :export-source="id => exportSource(technicalTasks.find(row => row.id === id)!)" :withdraw-task="withdrawTechnicalTask" />
    <template v-else-if="draft">
      <AppDetailHeader ancestor-to="/tasks/technical" :ancestor-label="t('tech.title')" :current-label="route.params.mode === 'execute' ? t('executionWorkspace.execute') : route.params.mode === 'edit' ? t('executionWorkspace.edit') : route.params.mode === 'review' ? t('executionWorkspace.review') : t('executionWorkspace.detail')">
        <template v-if="participant || detailActions.length || draft.status === 'completed' || draft.status === 'withdrawn'" #actions><a-space v-if="participant"><a-button class="app-btn-neutral" :disabled="saving" @click="router.push('/tasks/technical')">{{ t('templates.cancel') }}</a-button><a-button type="outline" class="app-btn-neutral technical-draft-button" :loading="saving" :disabled="!ready || valuesRef?.imageBusy" @click="persist()">{{ t('vehicle.save') }}</a-button><a-button type="primary" :loading="saving" :disabled="!ready || !valuesRef?.hasMineFields || valuesRef?.mineSubmitted || valuesRef?.imageBusy" @click="submitCurrent">{{ t('vehicle.submit') }}</a-button></a-space><a-space v-else-if="detailActions.length || draft.status === 'completed' || draft.status === 'withdrawn'"><a-button class="app-btn-neutral" :disabled="saving" @click="router.push('/tasks/technical')">{{ t('templates.cancel') }}</a-button><a-button v-if="detailActions.includes('withdraw')" class="app-btn-neutral" :disabled="saving" @click="withdrawVisible=true">{{ t('taskWithdrawal.action') }}</a-button><a-button v-if="canReview" class="app-btn-neutral" :disabled="saving || !ready" @click="review('rejected')">{{ t('vehicle.reject') }}</a-button><a-button v-if="canReview" type="primary" :disabled="!ready" :loading="saving" @click="review('completed')">{{ t('vehicle.pass') }}</a-button><a-button v-for="action in detailActions.filter(action=>action==='execute'||action==='edit')" :key="action" type="primary" :disabled="saving" @click="openDetailAction(action as 'execute' | 'edit')">{{ t(`sections.${action}`) }}</a-button></a-space><TaskExportDialog v-if="draft.status === 'completed'" :source="exportSource(current || draft)" /></template>
      </AppDetailHeader><TaskPauseNotice v-if="draft" :project="draft.project" :status="draft.status" />
      <RejectionNotice v-if="draft && childDisplayStatus(draft.project, draft.status) === 'rejected'"
        :status="draft.status" :reason="currentRejectionReason(draft)" />
      <a-alert v-if="blockedReferences.length" type="warning">{{ dependencyMessage }}</a-alert>
      <TaskInformationSection><dl class="technical-facts"><div v-for="key in basics" :key="key"><dt><AppFieldLabel context="detail" colon :text="fieldLabel(key)" /></dt><dd><AppStatusTag v-if="key === 'status'" :role="statusRole(draft.status,'tasks')" :label="fieldValue(key)" /><template v-else>{{ fieldValue(key) }}</template></dd></div></dl></TaskInformationSection>
      <TaskReferenceSection v-if="draft.templateSnapshot?.refVehicle" :title="t('dependencyGuard.vehicleReference')" :template="draft.templateSnapshot.referenceSnapshots?.refVehicle" :sources="dependencySources(draft, 'refVehicle').filter(source => source.status === 'completed')" />
      <div class="detail-block" role="region" :aria-label="t('executionWorkspace.configuration')"><h2>{{ t('executionWorkspace.configuration') }}</h2><a-alert v-if="!ready && !blockedReferences.length && participant" type="warning" class="gate-warning">{{ t('tech.gate') }}</a-alert><VehicleValues :key="draft.id" ref="valuesRef" :model-value="draft" :readonly="!editable || saving" :manager="coordinator" :actor="MOCK_CURRENT_USER.name" :actor-id="MOCK_CURRENT_USER.accountId" :filling-mode="fillingMode" show-parts :table-label="t('executionWorkspace.configuration')" :positive-entry-id="draft.referenceEntryId" :positive-message="t('tech.required')" @change="dirty=true" @save="(done,review)=>persist(review ? 'reviewing' : undefined, true).then(done)" /></div>
      <VehicleTimeline v-if="route.params.mode !== 'execute'" class="technical-timeline" :record="current || draft" module-code="technical" :include-unscoped="false" />
    </template>
    <a-empty v-else :description="t('tech.empty')" />
  </main>
  <a-modal :visible="!!approvalResult" :width="560" role="dialog" aria-modal="true" :aria-label="approvalLabel" :title="t(approvalResult === 'completed'?'vehicle.pass':'vehicle.reject')" :mask-closable="false" :esc-to-close="!saving" :closable="!saving" @cancel="closeApproval" @open="focusApproval">
    <a-form :model="{opinion}" layout="vertical" @submit-success="confirmApproval"><a-form-item field="opinion" required :validate-status="approvalError?'error':undefined" :help="approvalError?t('vehicleApproval.required',{field:approvalLabel}):undefined"><template #label><AppFieldLabel as="label" for="technical-approval-input" context="editable" :text="approvalLabel" /></template><a-textarea v-model="opinion" :textarea-attrs="{id:'technical-approval-input','aria-label':approvalLabel,'aria-required':true,'aria-invalid':approvalError}" :max-length="200" show-word-limit :auto-size="{minRows:4,maxRows:8}" :disabled="saving" @input="approvalError=false" /></a-form-item></a-form>
    <template #footer><a-space><a-button class="app-btn-neutral" :disabled="saving" @click="closeApproval">{{ t('templates.cancel') }}</a-button><a-button type="primary" :loading="saving" @click="confirmApproval">{{ t('designSystem.confirm') }}</a-button></a-space></template>
  </a-modal>
  <ConfirmDialog v-model:visible="withdrawVisible" :title="t('taskWithdrawal.childConfirm', { name: draft?.name || '' })" :description="t('taskWithdrawal.childDescription')" :ok-loading="saving" @confirm="confirmWithdrawal" />
  <ConfirmDialog unsaved :visible="leaveVisible" :title="t('tech.leave')" @update:visible="finishLeave(false)" @confirm="finishLeave(true)" />
</template>
<style scoped>
.technical-page { min-width:0;display:flex;flex-direction:column;gap:var(--mt-ds-space-3);color:var(--color-text-1); }
.detail-block { min-width:0;padding:var(--mt-ds-space-4);background:var(--app-surface); }
h2 {margin:0 0 var(--mt-ds-space-4);padding-bottom:var(--mt-ds-space-3);border-bottom:1px solid var(--app-divider);font-size:var(--mt-ds-font-title);font-weight:var(--mt-ds-weight-title);}
.technical-facts {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--mt-ds-space-4);margin:0;}
.technical-facts>div {display:flex;align-items:baseline;gap:var(--mt-ds-space-2);min-width:0;}
.technical-facts dt {flex-shrink:0;color:var(--color-text-3);}
.technical-facts dd {margin:0;overflow-wrap:anywhere;}
.technical-draft-button.arco-btn {background-color:transparent;}
.gate-warning {margin-bottom:var(--mt-ds-space-4);}
@media(max-width:1000px){.technical-facts{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:600px){.technical-facts{grid-template-columns:1fr;}}
</style>
