<script setup lang="ts">
import { flushWorkspace } from '../../../app/localWorkspace';
import { externalReviewConfig } from '../../sections/data/externalReview';
import { items as sectionItems } from '../../sections/data/items';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import { Message } from '@arco-design/web-vue';
import ExecutionTaskList from './ExecutionTaskList.vue';
import TechnicalReviewAction from './TechnicalReviewAction.vue';
import TaskExportDialog from './TaskExportDialog.vue';
import TaskInformationSection from './TaskInformationSection.vue';
import TaskReferenceSection from './TaskReferenceSection.vue';
import TaskPauseNotice from '../../projects/components/TaskPauseNotice.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import { statusRole } from '../../../shared/status';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import RichValue from '../../vehicle/components/RichValue.vue';
import VehicleValues from '../../vehicle/components/VehicleValues.vue';
import VehicleTimeline from '../../vehicle/components/VehicleTimeline.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import { MOCK_CURRENT_USER, projects } from '../../projects/data/projects';
import { childDisplayStatus, childLocked, isReturnedForRevision, mainTaskClosed } from '../../projects/data/suspension';
import { dependencySources, pendingDependencies, REFERENCE_FIELDS } from '../../../shared/executionDependencies';
import { canChangeParameterGroups, children, ensureSections, fieldsFor, isReferenceField, legalSubmitReady, legalSubmitBlockedReason, legalAction, legalEntries, locks, mappedValue, refreshProjections, saveSectionValues, sectionHasEditableFields, sectionCanFill, sectionDraft, sectionRows, sectionBlockedReason, type Module } from '../data/sectionExecution';
import { localWordExportSource } from '../utils/localWordExport';
import type { Vehicle } from '../../vehicle/data/vehicle';
const props = defineProps<{module:Module}>();
const {t}=useI18n(); const route=useRoute(); const router=useRouter();
ensureSections(props.module); refreshProjections(props.module);
const base=computed(()=>`/tasks/${props.module}`);
const isSection=computed(()=>route.query.scope==='section' || (!!id.value && !current.value && sectionRows(props.module).some(row=>row.id===id.value))); 
const id=computed(()=>String(route.params.id || ''));
const current=computed(()=>children(props.module).find(row=>row.id===id.value));
const summary=computed(()=>sectionRows(props.module).find(row=>row.id===id.value));
const record=computed(()=>isSection.value?summary.value:current.value);
const externalReview = computed(() => {
  if (props.module !== 'technical') return undefined;
  const sectionId = isSection.value ? id.value : current.value?.sectionItemId;
  const section = sectionItems.find(item => item.id === sectionId && item.type === 'technical');
  return section ? externalReviewConfig(section) : undefined;
});
const draft=ref<Vehicle>(); const dirty=ref(false); const busy=ref(false); const valuesRef=ref<InstanceType<typeof VehicleValues>>();
let revisions:Record<string,number>={};
const filling=computed(()=>isSection.value && ['execute','edit'].includes(String(route.params.mode)));
const ready=computed(()=>isSection.value && sectionCanFill(props.module,id.value));
const lockedIds=computed(()=>isSection.value?fieldsFor(props.module,id.value).filter(field=>locks(props.module,field).length || isReferenceField(props.module,field)).map(field=>field.entry.id || ''):[]);
const disabledReasons=computed(()=>Object.fromEntries(isSection.value?fieldsFor(props.module,id.value).filter(field=>locks(props.module,field).length).map(field=>[field.entry.id || '',t('editingHints.lawsLocked',{laws:[...new Set(locks(props.module,field).map(source=>source.law))].join('、')})]):[]));
const readonlyReason=computed(()=>!filling.value?'':unavailable.value?t('editingHints.parentBlocked'):!participant.value?t('editingHints.noPermission'):!ready.value?sectionBlockedTitle.value:'');
const referenceIds=computed(()=>isSection.value?fieldsFor(props.module,id.value).filter(field=>isReferenceField(props.module,field)).map(field=>field.entry.id || ''):(current.value?.templateSnapshot?.entries || []).filter(field=>(['vehicle','technical','testing','report'] as const).some(kind=>!!field[kind])).map(field=>field.id));
const participant=computed(()=>!!record.value && (record.value.owner===MOCK_CURRENT_USER.name || record.value.assignments?.some(group=>[MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(group.owner))));
const unavailable=computed(()=>!record.value || childLocked(record.value.project,record.value.status) || !!mainTaskClosed(record.value.project) || record.value.status==='voided');
const review=computed(()=>!isSection.value && !unavailable.value && current.value?.status==='reviewing' && [MOCK_CURRENT_USER.name,MOCK_CURRENT_USER.accountId].includes(current.value.reviewer));
const sourceChanged=computed(()=>!!current.value && current.value.status==='reviewing' && fieldsFor(props.module,current.value.sectionItemId || '').some(field=>{const source=field.sources.find(source=>source.child===id.value);if(!source||!mappedValue(props.module,field,true).referenceTaskId)return false;return JSON.stringify(mappedValue(props.module,field,true).values)!==JSON.stringify(legalEntries(props.module,current.value!).find(entry=>entry.id===source.field)?.values);}));
const submit=computed(()=>!isSection.value && participant.value && !unavailable.value && !!current.value && ['pending','submitting','active','rejected','withdrawn'].includes(current.value.status));
const withdraw=computed(()=>!isSection.value && participant.value && !unavailable.value && current.value?.status==='reviewing');
const canExecute=computed(()=>isSection.value && !filling.value && !unavailable.value && record.value?.status!=='completed' && record.value?.status!=='withdrawn' && participant.value);
/** 分项【执行】入口恒显示（2026-12-25 用户裁决）：不可填写时按钮禁用并给气泡原因；上游审批条件在法规提交时校验。 */
const executeBlocked=computed(()=>isSection.value && (!filling.value || !ready.value) ? sectionBlockedReason(props.module,id.value) : undefined);
const executeDisabled=computed(()=>!!executeBlocked.value);
const sectionBlockedTitle=computed(()=>{
  const reason=executeBlocked.value;
  if(!reason)return '';
  if(reason.kind==='upstream' && reason.problems?.length) return reason.problems.map(problem=>t(`mergedExecution.dependency.${problem.reason}`,{...problem,source:t(`templateEditor.${problem.field}`)})).join('；');
  if(reason.kind==='upstream' && reason.sources?.length)return t('mergedExecution.sectionBlockedUpstream',{sources:reason.sources.map(source=>source==='vehicle'?t('sections.vehicle'):t(`executionList.modules.${source}`)).join('、')});
  if(reason.kind==='identity')return t('mergedExecution.sectionBlockedIdentity');
  if(reason.kind==='paused')return t('mergedExecution.sectionBlockedPaused');
  if(reason.kind==='closed')return t('mergedExecution.sectionBlockedClosed',{status:t(`taskStatus.${record.value?.status}`)});
  return t('mergedExecution.sectionBlockedPaused');
});
const canExport=computed(()=>!isSection.value && current.value?.status==='completed' && !unavailable.value);
const showExternalReview=computed(()=>props.module==='technical' && !isSection.value && !!current.value && !unavailable.value);
const hasActions=computed(()=>showExternalReview.value || filling.value || canExecute.value || submit.value || withdraw.value || review.value || canExport.value);
const title=computed(()=>t(filling.value?'sections.execute':review.value?'sections.review':'sections.view'));
// Preserve the original module detail fields and order; aggregation does not remove metadata.
const informationKeys=['id','name','regulation','priority','status','mainStatus','brand','series','model','end','owner','reviewer','template','version','region','country','type','progress'] as const;
type InformationKey=typeof informationKeys[number];
const informationFields=computed(()=>informationKeys.filter(key=>(key!=='mainStatus'||props.module==='reports') && (key!=='progress'||isSection.value)));
function informationLabel(key:InformationKey){
  if(key==='mainStatus')return t('executionWorkspace.mainStatus');
  if(key==='progress')return t('mergedExecution.progress');
  if(key==='regulation')return t('tech.regulation');
  if(key==='owner')return t('executionList.owner');
  if(['brand','series','model'].includes(key))return t(`projects.${key}`);
  return t(`vehicle.${key}`);
}
function informationValue(key:InformationKey){
  const row=record.value;if(!row)return '—';
  if(key==='id')return row.project;
  if(key==='mainStatus')return t(`taskStatus.${projects.value.find(parent=>parent.id===row.project)?.status || row.sourceProject?.status || row.status}`);
  if(key==='priority')return t(`projects.${row.priority}`);
  if(key==='status')return isReturnedForRevision(row.project,row.status,row.returnedFromReview) ? t('taskWithdrawal.reworkStatus') : t(`taskStatus.${childDisplayStatus(row.project,row.status)}`);
  if(key==='progress')return summary.value?.progress || '—';
  if(key==='template')return isSection.value?children(props.module).filter(child=>child.sectionItemId===id.value).map(child=>child.templateSnapshot?.name || child.template).join('；'):row.templateSnapshot?.name || row.template || '—';
  if(key==='version')return isSection.value?[...new Set(children(props.module).filter(child=>child.sectionItemId===id.value).map(child=>child.version))].join('；'):row.version || '—';
  if(key==='region')return row.region?t(`templates.regions.${row.region}`):'—';
  if(key==='country')return row.country?t(`templates.countries.${row.country}`):'—';
  if(key==='type')return row.type?t(`templates.vehicleTypes.${row.type}`):'—';
  return row[key] || '—';
}
const exportSource=(task: NonNullable<typeof current.value>)=>localWordExportSource(task,props.module,props.module==='certificates'?task.regulation:undefined);
const references=computed(()=>{
  const rows=isSection.value?children(props.module).filter(row=>row.sectionItemId===id.value):current.value?[current.value]:[];
  const groups=new Map<string,{key:string;field:typeof REFERENCE_FIELDS[number];template:Vehicle['templateSnapshot'];tasks:ReturnType<typeof dependencySources>}>();
  for(const row of rows)for(const field of REFERENCE_FIELDS)if(row.templateSnapshot?.[field]){
    const template=row.templateSnapshot.referenceSnapshots?.[field];const key=`${field}:${template?.id}@${template?.version}`;
    const sources=!isSection.value && ['reviewing','completed','rejected'].includes(row.status)?row.approvedReferenceSources?.[field] || dependencySources(row,field):dependencySources({...row,status:'active',approvedReferenceSources:undefined},field);
    const group=groups.get(key) || {key,field,template,tasks:[]};for(const source of sources)if(!group.tasks.some(task=>task.id===source.id))group.tasks.push(source);groups.set(key,group);
  }
  return [...groups.values()];
});
// One row per field/law mapping keeps template and reference provenance unambiguous.
const sourceRows=computed(()=>!isSection.value?[]:fieldsFor(props.module,id.value).filter(field=>isReferenceField(props.module,field)).flatMap(field=>field.sources.flatMap(source=>{
  const child=children(props.module).find(row=>row.id===source.child);
  const schema=child?.templateSnapshot?.entries.find(entry=>entry.id===source.field);
  const kind=(['vehicle','technical','testing','report'] as const).find(kind=>schema?.[kind]);
  const ref=kind?`ref${kind[0]!.toUpperCase()}${kind.slice(1)}` as typeof REFERENCE_FIELDS[number]:undefined;
  if(!ref || !child?.templateSnapshot?.[ref]) return [];
  const entryValue=mappedValue(props.module,field);
  const actualRef=ref || REFERENCE_FIELDS.find(key=>child?.templateSnapshot?.[key] && dependencySources({...child,status:'active',approvedReferenceSources:undefined},key).some(row=>row.id===entryValue.referenceTaskId));
  const upstream=actualRef && child?dependencySources(child,actualRef).find(row=>row.id===entryValue.referenceTaskId) || dependencySources(child,actualRef)[0]:undefined;
  const template=actualRef?child?.templateSnapshot?.referenceSnapshots?.[actualRef] || upstream?.templateSnapshot:undefined;
  const entry=mappedValue(props.module,field);
  return {id:`${field.key}:${source.child}:${source.field}`,name:entry.name,entry,
    law:source.law,template:`${source.template} / ${source.version}`,
    referenceTemplate:actualRef?`${template?.name || upstream?.template || child?.templateSnapshot?.[actualRef] || '—'} / ${template?.version || upstream?.version || '—'}`:'—',
  };
})));
const sourceColumns=computed(()=>[
  {title:t('vehicleFill.item'),dataIndex:'name',width:160,fixed:'left' as const},
  {title:t('mergedExecution.savedValue'),slotName:'value',width:260},
  {title:t('tech.regulation'),dataIndex:'law',width:170},
  {title:t('mergedExecution.fillingTemplate'),dataIndex:'template',width:240},
  {title:t('mergedExecution.referenceTemplate'),dataIndex:'referenceTemplate',width:240},
]);
function load() {
  ensureSections(props.module); refreshProjections(props.module);
  draft.value=isSection.value?sectionDraft(props.module,id.value):current.value?{...JSON.parse(JSON.stringify(current.value)),entries:legalEntries(props.module,current.value)}:undefined;
  revisions=Object.fromEntries(isSection.value?fieldsFor(props.module,id.value).map(field=>[field.key,field.revision]):[]); dirty.value=false;
}
watch(()=>route.fullPath,load,{immediate:true});
// Only persisted upstream values flow to the form. Never replace user edits with another draft.
watch(()=>children(props.module).map(row=>JSON.stringify(row.entries)).join('|'),()=>{
  if (!dirty.value) load();
  else if (isSection.value && draft.value) for (const field of fieldsFor(props.module,id.value)) { const mapped=mappedValue(props.module,field); const target=draft.value.entries.find(entry=>entry.id===mapped.id); if (target && mapped.referenceTaskId) Object.assign(target,mapped); }
});
function error(error:unknown){Message.error(error instanceof Error?error.message:t('vehicle.actionFailed'));}
async function save(){if(!draft.value || busy.value || valuesRef.value?.imageBusy)return;busy.value=true;try{saveSectionValues(props.module,id.value,draft.value,revisions);load();await flushWorkspace();Message.success(t('tech.saved'));}catch(e){error(e);}finally{busy.value=false;}}
const decision=ref<'submit'|'withdraw'|'approve'|'reject'>(); const opinion=ref('');
watch(()=>route.fullPath,()=>{if (!isSection.value && route.params.mode==='submit' && submit.value) request('submit');},{immediate:true});
function request(action:NonNullable<typeof decision.value>){
  if(action==='submit' && !legalSubmitReady(props.module,id.value)){
    const reason=legalSubmitBlockedReason(props.module,id.value);
    Message.warning(t(reason));
    if(reason==='mergedExecution.incompleteBeforeSubmit') nextTick(()=>valuesRef.value?.showIncomplete());
    return;
  }
  decision.value=action;
  opinion.value='';
}
const positiveEntryId = computed(()=> !isSection.value && props.module==='technical'
  ? (current.value as { referenceEntryId?:string } | undefined)?.referenceEntryId : undefined);
// Section assignments are synthesized for editing. Count a tag only after all related tasks have submitted.
const submittedTags = computed(()=>{
  if (!isSection.value) return;
  const rows = new Map(children(props.module).filter(row=>row.sectionItemId===id.value).map(row=>[row.id,row]));
  const tags = new Set<string>();
  const pending = new Set<string>();
  for (const field of fieldsFor(props.module,id.value)) {
    const tag = field.entry.tag;
    tags.add(tag);
    if (!field.sources.length || field.sources.some(source=>!['reviewing','completed'].includes(rows.get(source.child)?.status || ''))) pending.add(tag);
  }
  for (const tag of pending) tags.delete(tag);
  return tags;
});
function confirm(){if(!decision.value || busy.value)return;busy.value=true;try{legalAction(props.module,id.value,decision.value,opinion.value);decision.value=undefined;load();Message.success(t('tech.saved'));}catch(e){error(e);}finally{busy.value=false;}}
const leave=ref(false);let leaveResolve:((allow:boolean)=>void)|undefined;
function guard(){if(!dirty.value && !valuesRef.value?.overlayDirty)return true;leave.value=true;return new Promise<boolean>(resolve=>{leaveResolve=resolve;});}
onBeforeRouteLeave(guard);onBeforeRouteUpdate(guard);
function beforeUnload(event:BeforeUnloadEvent){if(dirty.value || valuesRef.value?.overlayDirty){event.preventDefault();event.returnValue='';}}
window.addEventListener('beforeunload',beforeUnload);onBeforeUnmount(()=>window.removeEventListener('beforeunload',beforeUnload));
function finishLeave(allow:boolean){leave.value=false;leaveResolve?.(allow);leaveResolve=undefined;}
</script>
<template>
  <main class="unified-execution">
    <ExecutionTaskList v-if="!id" :module="module" :rows="children(module)" :export-source="taskId=>exportSource(children(module).find(row=>row.id===taskId)!)" />
    <template v-else-if="draft && record">
      <AppDetailHeader :ancestor-to="`${base}?dimension=${isSection?'section':'legal'}`" :ancestor-label="t(`executionList.modules.${module}`)" :current-label="title">
        <template v-if="hasActions" #actions><a-space>
          <a-button class="app-btn-neutral" :disabled="busy" @click="router.push({path:base,query:{dimension:isSection?'section':'legal'}})">{{ t('templates.cancel') }}</a-button>
          <a-button v-if="filling" type="primary" :title="readonlyReason || undefined" :disabled="!ready || !participant || valuesRef?.imageBusy" :loading="busy" @click="save">{{ t('mergedExecution.save') }}</a-button>
          <a-button v-if="canExecute" type="primary" :disabled="executeDisabled" :title="executeDisabled?sectionBlockedTitle:undefined" @click="router.push({path:`${base}/${id}/execute`,query:{scope:'section'}})">{{ t('sections.execute') }}</a-button>
          <a-button v-if="submit" type="primary" :disabled="busy" @click="request('submit')">{{ t('vehicle.submit') }}</a-button>
          <a-button v-if="withdraw" class="app-btn-neutral" @click="request('withdraw')">{{ t('taskWithdrawal.submissionAction') }}</a-button>
          <a-button v-if="review" class="app-btn-neutral" @click="request('reject')">{{ t('vehicle.reject') }}</a-button>
          <a-button v-if="review" type="primary" @click="request('approve')">{{ t('vehicle.pass') }}</a-button>
          <TechnicalReviewAction v-if="showExternalReview" :task-id="id" />
          <TaskExportDialog v-if="canExport && current" :source="exportSource(current)" />
        </a-space></template>
      </AppDetailHeader>
      <TaskPauseNotice :project="record.project" :status="record.status==='withdrawn' && !childLocked(record.project,record.status)?'active':record.status" />
      <a-alert v-if="isSection && filling && !ready" type="warning">{{ sectionBlockedTitle }}</a-alert>
      <a-alert v-if="canExecute && executeBlocked" type="warning">{{ sectionBlockedTitle }}</a-alert>
      <a-alert v-if="sourceChanged" type="warning">{{ t('mergedExecution.savedSourceChanged') }}</a-alert>
      <TaskInformationSection>
        <dl class="execution-facts">
          <div v-for="key in informationFields" :key="key" :data-information-field="key">
            <dt><AppFieldLabel context="detail" colon :text="informationLabel(key)" /></dt>
            <dd>
              <AppStatusTag v-if="key === 'status'" :role="statusRole(childDisplayStatus(record.project, record.status), 'tasks')" :label="informationValue(key)" />
              <template v-else>{{ informationValue(key) }}</template>
            </dd>
          </div>
          <div v-if="externalReview" data-information-field="externalReview">
            <dt><AppFieldLabel context="detail" colon :text="t('sectionExecution.externalReview')" /></dt>
            <dd>{{ externalReview.externalReview === undefined ? '—' : t(externalReview.externalReview ? 'sections.yes' : 'sections.no') }}</dd>
          </div>
          <div v-if="externalReview?.externalReview" data-information-field="externalReviewEmail">
            <dt><AppFieldLabel context="detail" colon :text="t('sectionExecution.externalReviewEmail')" /></dt>
            <dd>{{ externalReview.externalReviewEmail || '—' }}</dd>
          </div>
        </dl>
      </TaskInformationSection>
      <TaskInformationSection v-if="isSection && sourceRows.length" :title="t('mergedExecution.referenceFields')" class="sources">
        <a-table row-key="id" :pagination="false" :bordered="false" :data="sourceRows" :columns="sourceColumns" :scroll="{x:1070}">
          <template #value="{record:source}"><div class="source-values">
            <template v-for="(value,index) in source.entry.values" :key="index">
              <RichValue v-if="source.entry.format==='rich' && value" :model-value="value" readonly :label="source.name" :input-id="`source-${source.id}-${index}`" />
              <template v-else><span v-if="source.entry.format==='table'" class="source-table-columns">{{ source.entry.columns?.join(' / ') }}</span><pre>{{ value || '—' }}</pre></template>
            </template>
          </div></template>
        </a-table>
      </TaskInformationSection>
      <template v-if="!isSection"><TaskReferenceSection v-for="reference in references" :key="reference.key" :title="t(`templateEditor.${reference.field}`)" :template="reference.template" :sources="reference.tasks" /></template>
      <section class="configuration-panel" :class="{'configuration-detail':!filling}" :aria-label="t('executionWorkspace.configuration')"><h2>{{ t('executionWorkspace.configuration') }}</h2><VehicleValues :key="`${module}-${id}-${isSection}-${filling}`" ref="valuesRef" :submitted-tags="submittedTags" :positive-entry-id="positiveEntryId" :positive-message="t('tech.required')" :instructions="t('mergedExecution.instructions')" :reference-disabled-hint="isSection ? t('mergedExecution.referenceDisabled') : undefined" :reference-entry-ids="referenceIds" v-model="draft" :readonly="!filling || !ready || !participant" :manager="false" :explain-disabled="filling" :disabled-reasons="disabledReasons" :readonly-reason="readonlyReason" :parameter-groups-editable="isSection && filling && participant && canChangeParameterGroups(module,id)" :display-status="record.status" :actor="MOCK_CURRENT_USER.name" :actor-id="MOCK_CURRENT_USER.accountId" :locked-entry-ids="lockedIds" :part-locked-entry-ids="isSection?fieldsFor(module,id).filter(field=>locks(module,field).length).map(field=>field.entry.id || ''):[]" :show-parts="module==='technical'||module==='certificates'" :always-show-parts="module==='technical'" @change="dirty=true" /></section>
      <VehicleTimeline v-if="!filling" :record="draft" :module-code="module==='reports'?'report':module==='certificates'?'certificate':module" />
    </template>
    <a-empty v-else />
    <a-modal :visible="decision==='approve'||decision==='reject'" :width="560" :title="t(decision==='reject'?'vehicle.reject':'vehicle.pass')" :mask-closable="false" :ok-loading="busy" @cancel="decision=undefined" @ok="confirm">
      <a-form :model="{opinion}" layout="vertical"><a-form-item :required="decision === 'reject'"><template #label><AppFieldLabel :text="t(decision==='reject'?'vehicleApproval.reason':'vehicleApproval.opinion')" /></template><a-textarea v-model="opinion" :max-length="200" show-word-limit :aria-label="t(decision==='reject'?'vehicleApproval.reason':'vehicleApproval.opinion')" /></a-form-item></a-form>
    </a-modal>
    <ConfirmDialog :visible="decision==='submit'||decision==='withdraw'" :title="t(decision==='submit'?'vehicle.submit':'taskWithdrawal.submissionAction')" :description="t(decision==='submit'?'mergedExecution.submitConfirm':'taskWithdrawal.childDescription')" :ok-text="t(decision==='submit'?'vehicle.submit':'taskWithdrawal.submissionAction')" :ok-loading="busy" @confirm="confirm" @update:visible="!$event && (decision=undefined)" />
    <ConfirmDialog :visible="leave" :title="t('mergedExecution.leaveTitle')" :description="t('mergedExecution.leaveDescription')" @confirm="finishLeave(true)" @update:visible="!$event&&finishLeave(false)" />
  </main>
</template>
<style scoped>
.unified-execution { display:flex; flex-direction:column; min-width:0; gap:var(--mt-ds-space-3); }
.configuration-panel { min-width:0; }
.configuration-panel > h2 { margin-bottom:var(--mt-ds-space-4); padding-bottom:var(--mt-ds-space-3); border-bottom:1px solid var(--app-divider); }
.panel, .configuration-panel { background:var(--app-surface); padding:var(--mt-ds-space-4); border-radius:var(--mt-ds-control-radius); }
.configuration-panel.configuration-detail {padding:0 20px 20px}
.configuration-detail > h2 {
  margin:0 -20px 16px;
  padding:12px 20px 11px;
  line-height:24px;
}
h2 { margin:0 0 var(--mt-ds-space-3); font-size:var(--mt-ds-font-title); font-weight:var(--mt-ds-weight-title); }
.source-values { min-width:0; overflow-wrap:anywhere; }
.source-values pre { margin:0; white-space:pre-wrap; font:inherit; }
.source-table-columns { color:var(--color-text-3); }
.sources :deep(.arco-table-th) { background:var(--app-table-header); font-weight:400; }
.execution-facts { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:var(--mt-ds-space-4); margin:0; }
.execution-facts > div { display:flex; align-items:baseline; gap:var(--mt-ds-space-2); min-width:0; }
.execution-facts dt { flex-shrink:0; color:var(--color-text-3); }
.execution-facts dd { margin:0; overflow-wrap:anywhere; }
@media(max-width:1000px){.execution-facts { grid-template-columns:repeat(2,minmax(0,1fr)); }}
@media(max-width:600px){.execution-facts { grid-template-columns:1fr; }}
</style>
