<script setup lang="ts">
import { executionActions } from '../../../shared/detailActions';
import { appendReview, currentRejectionReason, dependencySources, pendingDependencies } from '../../../shared/executionDependencies';
import RejectionNotice from '../../../shared/components/RejectionNotice.vue';
import TaskPauseNotice from '../../projects/components/TaskPauseNotice.vue';
import { childLocked, childDisplayStatus, isReturnedForRevision } from '../../projects/data/suspension';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import ExecutionTaskList from './ExecutionTaskList.vue';
import TaskReferenceSection from './TaskReferenceSection.vue';
import TaskInformationSection from './TaskInformationSection.vue';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import VehicleValues from '../../vehicle/components/VehicleValues.vue';
import VehicleTimeline from '../../vehicle/components/VehicleTimeline.vue';
import { collaborationReady, assignmentIsMine } from '../../vehicle/data/collaboration';
import { MOCK_CURRENT_USER, projects } from '../../projects/data/projects';
import { syncTechnicalSections } from '../../technical/data/technical';
import { applyCertificateReferences, certificateReferenceValues } from '../data/certificateReferences';
import { EDITABLE_TASK_STATUSES } from '../../../shared/taskLifecycle';
import { statusRole } from '../../../shared/status';
import TaskExportDialog from './TaskExportDialog.vue';
import { localWordExportSource } from '../utils/localWordExport';
import { executionRecords, executionReady, findExecutionRecord, moduleCode, saveExecution, syncExecutionSections, withdrawExecution, type ExecutionModule, type ExecutionRecord } from '../data/workspace';
const props=defineProps<{module: ExecutionModule}>();
const exportSource = (task: ExecutionRecord) => localWordExportSource(task, props.module, props.module === 'certificates' ? task.regulation : undefined);
const {t}=useI18n();const route=useRoute();const router=useRouter();
syncExecutionSections(props.module);
if(props.module==='testing' || props.module==='certificates')syncTechnicalSections();
if(props.module==='certificates')syncExecutionSections('reports');
const base=computed(()=>`/tasks/${props.module}`);
const moduleLabel=computed(()=>t(`executionWorkspace.modules.${props.module}`));
const current=computed(()=>findExecutionRecord(props.module, route.params.id));
const draft=ref<ExecutionRecord>();const dirty=ref(false);const busy=ref(false);
const valuesRef=ref<InstanceType<typeof VehicleValues>>();
const mode=computed(()=>String(route.params.mode || 'view'));
const validMode=computed(()=>['execute','edit','view','review'].includes(mode.value));
// 执行入口保留执行页面；上游门禁通过 ready 控制填写、保存及提交权限。
const fillingMode=computed(()=>(mode.value==='execute' || mode.value==='edit') && (!draft.value || EDITABLE_TASK_STATUSES.includes(draft.value.status)));
const isReviewer=(record?:{reviewer?:string})=>!!record && (record.reviewer===MOCK_CURRENT_USER.name || record.reviewer===MOCK_CURRENT_USER.accountId);
// 页面态（面包屑 / 操作区标题）按实际 mode 显示：引用未审批通过时 /execute、/edit 仍显示「执行 / 编辑」，
// 与地址栏一致；该状态下页面只读并保留依赖门禁警示条（2026-12-22 19:05 用户纠正）。
const activeMode=computed(()=>['execute','edit'].includes(mode.value) && !!draft.value && EDITABLE_TASK_STATUSES.includes(draft.value.status) ? mode.value : '');
const pageLabel=computed(()=>activeMode.value==='execute'?t('executionWorkspace.execute'):activeMode.value==='edit'?t('executionWorkspace.edit'):(reviewing.value?t('executionWorkspace.review'):t('executionWorkspace.detail')));
const coordinator=computed(()=>draft.value?.owner===MOCK_CURRENT_USER.name);
const ready=computed(()=>!!draft.value && executionReady(draft.value));
const assigned=computed(()=>!!draft.value && (coordinator.value || draft.value.assignments?.some(group=>assignmentIsMine(group,MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId))));
const fillableStatus=computed(()=>!!draft.value && EDITABLE_TASK_STATUSES.includes(draft.value.status));
const participant=computed(()=>!childLocked(draft.value?.project || '', draft.value?.status || '') && fillingMode.value && fillableStatus.value && assigned.value);
const editable=computed(()=>participant.value && ready.value && !busy.value);
// 审批视角（2026-12-18 与主任务对齐：不限进入方式）：记录审批中 + 当前用户为该记录审批人即渲染审批操作栏，
// 经列表【审批】(mode=review) 与经【详情】(mode=view) 直接进入同一记录详情均显示，操作完全一致；
// 与列表审批操作口径一致，防直达链接越权。
const reviewing=computed(()=>!childLocked(draft.value?.project || '', draft.value?.status || '') && draft.value?.status==='reviewing' && isReviewer(current.value || draft.value));
// 2026-12-22 用户裁决（恢复此前逻辑）：详情页操作不再因上游引用暂未通过而被清空——待处理详情的顶部操作
// 固定为【取消】【执行】，上游未通过由门禁提示统一告知并在执行/提交时拦截。
const detailActions=computed(()=>draft.value && props.module === 'reports' && childDisplayStatus(draft.value.project,draft.value.status) === 'rejected' ? ['edit'] : draft.value ? executionActions(props.module === 'reports' ? childDisplayStatus(draft.value.project,draft.value.status) : draft.value.status, {
  locked: childLocked(draft.value.project, draft.value.status), participant: !!assigned.value,
  reviewer: isReviewer(current.value || draft.value), returnedFromReview: draft.value.returnedFromReview,
}) : []);
const withdrawVisible=ref(false);
async function confirmWithdrawal() {
  if(!draft.value || !detailActions.value.includes('withdraw') || busy.value)return;
  busy.value=true;
  try {
    if(!withdrawExecution(props.module,draft.value.id,'submitter')){Message.warning(t('taskWithdrawal.changed'));return;}
    draft.value=JSON.parse(JSON.stringify(current.value)); dirty.value=false; withdrawVisible.value=false;
    Message.success(t('taskWithdrawal.submissionSuccess'));
  }catch{Message.error(t('vehicle.actionFailed'));}finally{busy.value=false;}
}
// 2026-12-22 19:05 用户纠正：详情顶部【执行】/【编辑】始终跳转对应子页面（/execute、/edit），
// 上游引用未审批通过时由子页面内的依赖门禁收敛为只读与禁用保存/提交，不在详情页拦截跳转。
function openDetailAction(action:'execute'|'edit') {
  if(!draft.value || !detailActions.value.includes(action))return;
  router.push(`${base.value}/${draft.value.id}/${action}`);
}
/** 引用区块只展示已审批通过（completed）的上游填写记录。2026-12-22 用户裁决：任务详情页恢复正常样式，
 *  即只要模版绑定了引用（refTechnical / refTesting / refReport），对应「引用技术资料 / 引用测试记录 / 引用报告」
 *  区块始终渲染（来源未审批通过时区块内展示「暂无已审批通过的关联填写记录」占位，执行/审批操作仍由依赖门禁拦截）。 */
const approvedSources=(record: ExecutionRecord, field: 'refVehicle'|'refTechnical'|'refTesting'|'refReport') =>
  dependencySources(record, field).filter(source=>source.status==='completed');
/** 测试记录「引用技术资料」：展示模版级引用对象及同项目同法规已完成技术资料的配置项字段信息（只读）。 */
const referenceTemplate=computed(()=>draft.value?.templateSnapshot?.referenceSnapshots?.refTechnical);
const referenceSources=computed(()=>draft.value ? approvedSources(draft.value,'refTechnical') : []);
const blockedReferences=computed(()=>draft.value ? pendingDependencies(draft.value) : []);
const dependencyMessage=computed(()=>t('dependencyGuard.blocked', { sources: blockedReferences.value.map(field=>t(`dependencyGuard.${field}`)).join('、'), target: moduleLabel.value }));
const relatedReferences = computed(() => {
  const record = draft.value;
  if (!record || props.module === 'testing') return [];
  return ([['refTechnical', 'technical'], ['refTesting', 'testing'], ['refReport', 'report']] as const)
    .filter(([field]) => record.templateSnapshot?.[field])
    .map(([field, kind]) => ({ kind, template: record.templateSnapshot?.referenceSnapshots?.[field], tasks: approvedSources(record, field) }));
});
const certificateMappings = computed(() => props.module === 'certificates' && draft.value ? certificateReferenceValues(draft.value) : []);
const lockedCertificateEntries = computed(() => certificateMappings.value.map(mapping => mapping.id));
const missingCertificateValues = computed(() => certificateMappings.value.filter(mapping => !mapping.complete));
watch(certificateMappings, mappings => {
  if (draft.value && fillingMode.value && fillableStatus.value && !blockedReferences.value.length) {
    applyCertificateReferences(draft.value, mappings);
  }
});
const basics=['id','name','regulation','priority','status',...(props.module==='reports'?['mainStatus'] as const:[]),'brand','series','model','end','owner','reviewer','template','version','region','country','type'] as const;
function fieldLabel(key: typeof basics[number]) {
  if(key==='mainStatus')return t('executionWorkspace.mainStatus');
  if(key==='regulation')return t('tech.regulation');if(key==='owner')return t('executionList.owner');
  if(['brand','series','model'].includes(key))return t(`projects.${key}`);return t(`vehicle.${key}`);
}
function fieldValue(key: typeof basics[number]) {
  const record=draft.value;if(!record)return '—';
  if(key==='mainStatus')return t(`taskStatus.${projects.value.find(parent=>parent.id===record.project)?.status || record.sourceProject?.status || record.status}`);
  if(key==='template')return record.templateSnapshot?.name || '—';if(key==='priority')return t(`projects.${record.priority}`);if(key==='status')return isReturnedForRevision(record.project || '', record.status, record.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${childDisplayStatus(record.project || '', record.status)}`);
  if(key==='region')return t(`templates.regions.${record.region}`);if(key==='country')return t(`templates.countries.${record.country}`);if(key==='type')return t(`templates.vehicleTypes.${record.type}`);
  return record[key] || '—';
}
function changed(){dirty.value=true;}
async function submitCurrent() {
  if (!editable.value || busy.value) return;
  if (missingCertificateValues.value.length) {
    Message.warning(t('dependencyGuard.certificateValues', { fields: missingCertificateValues.value.map(mapping => mapping.name).join('、') }));
    return;
  }
  await valuesRef.value?.submitMine();
}
async function persist(status?: ExecutionRecord['status'], submission = false) {
  if(busy.value || !draft.value || (!editable.value && !reviewing.value))return false;
  if ((status==='completed'||status==='rejected') && !ready.value) return false;
  if(current.value && current.value.status!==draft.value.status){Message.error(t('techExecution.changed'));return false;}
  if(status==='reviewing' && !collaborationReady(draft.value))return false;
  busy.value=true;
  try {
    const next:ExecutionRecord=JSON.parse(JSON.stringify(draft.value));const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'}).format(new Date());
    const decision=status==='completed' || status==='rejected';
    const someSubmitted=!!next.assignments?.some(group=>group.status==='submitted');
    // 保存草稿保持当前业务状态（进行中 / 已驳回 / 待提交），不把已驳回任务降级为待提交而移出「待处理的」；提交时按分工完成情况落进行中或审批中。
    next.status=status ?? (submission ? (next.status==='active' || someSubmitted ? 'active' : 'submitting') : next.status==='pending' ? 'submitting' : next.status);
    for(const entry of next.entries)if(entry.format==='ordered')entry.values=(next.rowIds || []).map((_,index)=>String(index+1));
    if(status==='reviewing'){next.returnedFromReview=false;next.executedAt=time;next.reviewedAt='';}
    if(decision){next.returnedFromReview=false;next.reviewedAt=time;next.actual=status==='completed'?time.slice(0,10):'';appendReview(next,{actor:MOCK_CURRENT_USER.name,result:status,opinion:opinion.value.trim(),time});}
    saveExecution(props.module,next,status==='reviewing'?'review':status==='completed'?'approve':status==='rejected'?'reject':submission?'execute':'draft',submission?t('configurationMatrix.submissionComment'):decision?opinion.value:'');
    const shouldReturn=route.params.mode!=='view' && (decision || (submission && next.status==='reviewing'));
    draft.value=JSON.parse(JSON.stringify(next));dirty.value=false;
    const messageKey = status==='completed' ? 'projectApproval.approved' : status==='rejected' ? 'projectApproval.rejected' : submission ? (status==='reviewing' ? 'configurationMatrix.sentForReview' : 'configurationMatrix.submitted') : 'tech.saved';
    Message.success(t(messageKey));
    if(shouldReturn){busy.value=false;await router.replace(`${base.value}/${next.id}`);}return true;
  }catch{Message.error(t('techExecution.failed'));return false;}finally{busy.value=false;}
}
const approval=ref<'completed'|'rejected'>();const opinion=ref('');const approvalError=ref(false);
const approvalLabel=computed(()=>t(approval.value==='completed'?'vehicleApproval.opinion':'vehicleApproval.reason'));
function openApproval(result:'completed'|'rejected'){if(!reviewing.value || busy.value)return;approval.value=result;opinion.value='';approvalError.value=false;nextTick(()=>document.getElementById('execution-approval')?.focus());}
function closeApproval(){if(busy.value)return;approval.value=undefined;opinion.value='';approvalError.value=false;}
watch(()=>route.fullPath,()=>{
  // 证书子任务由分项下发产生，不存在 /tasks/certificates/new 新建入口；历史直达链接回落列表。
  if(props.module==='certificates' && route.params.id==='new'){void router.replace(base.value);return;}
  draft.value=current.value?JSON.parse(JSON.stringify(current.value)):undefined;dirty.value=false;closeApproval();
},{immediate:true});
// 上游未审批通过时，直达 /edit 统一回落只读详情，URL 与页面态保持一致；
// 执行子页面（/execute）保留可达的地址语义，其内可填写性仍由 participant（依赖门禁）收敛为只读。
watch([()=>route.fullPath,()=>draft.value?.id],()=>{
  if(draft.value && mode.value==='edit' && !fillingMode.value)void router.replace(`${base.value}/${draft.value.id}`);
},{immediate:true});
async function confirmApproval(){if(!approval.value || !reviewing.value || busy.value)return;if((approval.value === 'rejected' && !opinion.value.trim()) || Array.from(opinion.value).length>200){approvalError.value=true;nextTick(()=>document.getElementById('execution-approval')?.focus());return;}if(await persist(approval.value))closeApproval();}
const leave=ref(false);let resolveLeave:((allow:boolean)=>void)|undefined;
function guard(){if(busy.value)return false;if(!dirty.value && !valuesRef.value?.overlayDirty)return true;leave.value=true;return new Promise<boolean>(resolve=>{resolveLeave=resolve;});}
function finishLeave(allow:boolean){leave.value=false;resolveLeave?.(allow);resolveLeave=undefined;}
onBeforeRouteLeave(guard);onBeforeRouteUpdate(guard);
function beforeUnload(event:BeforeUnloadEvent){if(dirty.value || valuesRef.value?.overlayDirty){event.preventDefault();event.returnValue='';}}
window.addEventListener('beforeunload',beforeUnload);onBeforeUnmount(()=>window.removeEventListener('beforeunload',beforeUnload));
</script>
<template>
  <main class="execution-workspace">
    <ExecutionTaskList v-if="!route.params.id" :module="module" :rows="executionRecords[module]" :export-source="id => exportSource(executionRecords[module].find(row => row.id === id)!)" :withdraw-task="(id,perspective)=>withdrawExecution(module,id,perspective)" />
    <template v-else-if="draft && validMode">
      <AppDetailHeader :ancestor-to="base" :ancestor-label="moduleLabel" :current-label="pageLabel">
        <template v-if="fillingMode || activeMode || detailActions.length || draft.status === 'completed' || draft.status === 'withdrawn'" #actions>
          <a-space v-if="fillingMode"><a-button class="app-btn-neutral" :disabled="busy" @click="router.push(base)">{{ t('templates.cancel') }}</a-button><a-button type="outline" class="app-btn-neutral draft-button" :disabled="!ready || !participant || valuesRef?.imageBusy" :loading="busy" @click="persist()">{{ t('vehicle.save') }}</a-button><a-button type="primary" :disabled="!participant || !ready || !valuesRef?.hasMineFields || valuesRef?.mineSubmitted || valuesRef?.imageBusy" :loading="busy" @click="submitCurrent">{{ t('vehicle.submit') }}</a-button></a-space>
          <a-space v-else-if="detailActions.length || activeMode || draft.status === 'completed' || draft.status === 'withdrawn' || blockedReferences.length">
            <a-button class="app-btn-neutral" :disabled="busy" @click="router.push(base)">{{ t('templates.cancel') }}</a-button>
            <a-button v-if="detailActions.includes('withdraw')" class="app-btn-neutral" :disabled="busy" @click="withdrawVisible=true">{{ t('taskWithdrawal.submissionAction') }}</a-button>
            <a-button v-if="reviewing" class="app-btn-neutral" :disabled="busy || !ready" @click="openApproval('rejected')">{{ t('vehicle.reject') }}</a-button>
            <a-button v-if="reviewing" type="primary" :disabled="!ready" :loading="busy" @click="openApproval('completed')">{{ t('vehicle.pass') }}</a-button>
            <a-button v-for="action in detailActions.filter(action=>action==='execute'||action==='edit')" :key="action" type="primary" :disabled="busy" @click="openDetailAction(action as 'execute'|'edit')">{{ t(`sections.${action}`) }}</a-button>
          </a-space>
          <TaskExportDialog v-if="draft.status === 'completed' && !childLocked(draft.project, draft.status)" :source="exportSource(current || draft)" />
        </template>
      </AppDetailHeader><TaskPauseNotice v-if="draft" :project="draft.project" :status="draft.status" />
      <RejectionNotice v-if="draft && childDisplayStatus(draft.project, draft.status) === 'rejected'"
        :status="draft.status" :reason="currentRejectionReason(draft)" />
      <a-alert v-if="blockedReferences.length" type="warning">{{ dependencyMessage }}</a-alert>
      <a-alert v-else-if="fillingMode && fillableStatus && missingCertificateValues.length" type="warning">
        {{ t('dependencyGuard.certificateValues', { fields: missingCertificateValues.map(mapping => mapping.name).join('、') }) }}
      </a-alert>
      <TaskInformationSection><dl class="execution-facts"><div v-for="key in basics" :key="key"><dt><AppFieldLabel context="detail" colon :text="fieldLabel(key)" /></dt><dd><AppStatusTag v-if="key==='status'" :role="statusRole(childDisplayStatus(draft.project || '', draft.status),'tasks')" :label="fieldValue(key)" /><template v-else>{{ fieldValue(key) }}</template></dd></div></dl></TaskInformationSection>
      <TaskReferenceSection v-if="module === 'testing' && referenceTemplate" :title="t('executionWorkspace.sources.technical')" :template="referenceTemplate" :sources="referenceSources" />
      <TaskReferenceSection v-for="reference in relatedReferences" :key="reference.kind" :title="t(`executionWorkspace.sources.${reference.kind}`)" :template="reference.template" :sources="reference.tasks" />
      <section class="detail-block" :aria-label="t('executionWorkspace.configuration')"><h2>{{ t('executionWorkspace.configuration') }}</h2><a-alert v-if="fillingMode && !fillableStatus" type="warning">{{ t('executionWorkspace.statusChanged') }}</a-alert><a-alert v-if="!ready && !blockedReferences.length && participant" type="warning">{{ t('tech.gate') }}</a-alert><VehicleValues :key="`${draft.id}-${mode}`" ref="valuesRef" v-model="draft" :readonly="!editable" :manager="coordinator" :display-status="module==='reports' ? childDisplayStatus(draft.project, draft.status) : undefined" :actor="MOCK_CURRENT_USER.name" :actor-id="MOCK_CURRENT_USER.accountId" :filling-mode="fillingMode && fillableStatus" :locked-entry-ids="lockedCertificateEntries" :show-parts="module==='certificates'" :table-label="t('executionWorkspace.configuration')" @change="changed" @save="(done,review)=>persist(review ? 'reviewing' : undefined, true).then(done)" /></section>
      <VehicleTimeline v-if="route.params.mode !== 'execute'" :record="current || draft" :module-code="moduleCode(module)" :include-unscoped="false" />
    </template>
    <a-empty v-else :description="t('projects.missing')" />
  </main>
  <ConfirmDialog v-model:visible="withdrawVisible" :ok-text="t('taskWithdrawal.submissionAction')" :title="t('taskWithdrawal.submissionConfirm', { name: draft?.name || '' })" :description="t('taskWithdrawal.childDescription')" :ok-loading="busy" @confirm="confirmWithdrawal" />
  <a-modal :visible="!!approval" :width="560" :title="t(approval==='completed'?'vehicle.pass':'vehicle.reject')" :aria-label="approvalLabel" :mask-closable="false" :esc-to-close="!busy" :closable="!busy" @cancel="closeApproval"><a-form :model="{opinion}" layout="vertical"><a-form-item :required="approval === 'rejected'" :validate-status="approvalError?'error':undefined" :help="approvalError?t('vehicleApproval.required',{field:approvalLabel}):undefined"><template #label><AppFieldLabel as="label" for="execution-approval" :text="approvalLabel" /></template><a-textarea v-model="opinion" :textarea-attrs="{id:'execution-approval','aria-label':approvalLabel,'aria-required': approval === 'rejected', 'aria-invalid': approvalError}" :max-length="200" show-word-limit :disabled="busy" :auto-size="{minRows:4,maxRows:8}" @input="approvalError=false" /></a-form-item></a-form><template #footer><a-space><a-button class="app-btn-neutral" :disabled="busy" @click="closeApproval">{{ t('templates.cancel') }}</a-button><a-button type="primary" :loading="busy" @click="confirmApproval">{{ t('designSystem.confirm') }}</a-button></a-space></template></a-modal>
  <ConfirmDialog unsaved :visible="leave" :title="t('vehicle.unsaved')" @update:visible="finishLeave(false)" @confirm="finishLeave(true)" />

</template>
<style scoped>
.execution-workspace {min-width:0;display:flex;flex-direction:column;gap:var(--mt-ds-space-3);color:var(--color-text-1);}
.detail-block {min-width:0;padding:var(--mt-ds-space-4);background:var(--app-surface);}
h2 {margin:0 0 var(--mt-ds-space-4);padding-bottom:var(--mt-ds-space-3);border-bottom:1px solid var(--app-divider);font-size:var(--mt-ds-font-title);font-weight:var(--mt-ds-weight-title);}
.execution-facts {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--mt-ds-space-4);margin:0;}
.execution-facts>div {display:flex;align-items:baseline;gap:var(--mt-ds-space-2);min-width:0;}
.execution-facts dt {flex-shrink:0;color:var(--color-text-3);}.execution-facts dd {margin:0;overflow-wrap:anywhere;}
.draft-button.arco-btn {background:transparent;}
.detail-block>.arco-alert {margin-bottom:var(--mt-ds-space-4);}
.reference-meta {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--mt-ds-space-3);margin:0 0 var(--mt-ds-space-4);}
.reference-meta>div {display:flex;align-items:baseline;gap:var(--mt-ds-space-2);min-width:0;}
.reference-meta dt {flex-shrink:0;color:var(--color-text-3);}
.reference-meta dd {margin:0;overflow-wrap:anywhere;}
.reference-source+.reference-source {margin-top:var(--mt-ds-space-3);}
.reference-source-title {margin:0 0 var(--mt-ds-space-2);color:var(--color-text-2);}
.reference-table {width:100%;border-collapse:separate;border-spacing:0;font-size:var(--mt-ds-font-body);line-height:var(--mt-ds-line-body);}
.reference-table tr {height:50px;}
.reference-table th {height:50px;background:var(--app-table-header);}
.reference-table th,.reference-table td {padding:var(--mt-ds-space-3);border-bottom:1px solid var(--app-divider);color:var(--color-text-1);font-weight:var(--mt-ds-weight-body);text-align:left;overflow-wrap:anywhere;}
.reference-pending {margin:0;color:var(--color-text-3);}
@media(max-width:1000px){.execution-facts {grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:600px){.execution-facts {grid-template-columns:1fr;}}
</style>
