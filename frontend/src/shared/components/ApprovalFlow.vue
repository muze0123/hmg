<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { IconUser, IconUserGroup, IconCheck, IconClose, IconMore, IconSwap, IconClockCircle, IconDown, IconUp } from '@arco-design/web-vue/es/icon';
import { currentApiUser } from '../api/hmg';
import { approvalBridgeEnabled, loadApprovalBinding, operateApprovalBinding, bindingApprovalFlow, type ApprovalForm, type ApprovalBinding } from '../approvalBridge';
import { legacyApprovalFlow, visibleApprovalNodes, applyApprovalAction, type ApprovalFlow, type ApprovalRound } from '../approvalFlow';
const props = defineProps<{ flow?: ApprovalFlow | null; events: { action:string; actor:string|null; time:string; opinion?:string|null }[]; reviewer?:string|null; submitter?:string|null; status?:string; currentUser?:string; formCode?:ApprovalForm; objectId?:string; actionsTarget?:string }>();
const emit = defineEmits<{change:[binding:ApprovalBinding];localChange:[flow:ApprovalFlow]}>();
const { t, locale } = useI18n();
function displayTime(value:string) {const date=new Date(value);return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat(locale.value,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(date);}
const binding = ref<ApprovalBinding>();
const loading = ref(false);const failed = ref(false);const operating = ref(false);
const operationRequestId = ref('');
const operation = ref('');const opinion = ref('');const target = ref('');const invalid = ref(false);
const mounted = ref(false);onMounted(()=>mounted.value=true);
const teleportTarget=computed(()=>mounted.value && props.actionsTarget && document.getElementById(props.actionsTarget) ? '#'+props.actionsTarget : undefined);
let loadGeneration = 0;
onBeforeUnmount(()=>{loadGeneration++;});
async function load() {
 const generation=++loadGeneration;
 if(!approvalBridgeEnabled || !props.formCode || !props.objectId) {binding.value=undefined;return;}
 loading.value=true;failed.value=false;
 try {const result=await loadApprovalBinding(props.formCode,props.objectId);if(generation===loadGeneration){binding.value=result;emit('change',result);}}
 catch {if(generation===loadGeneration)failed.value=true;}
 finally {if(generation===loadGeneration)loading.value=false;}
}
watch(()=>[props.formCode,props.objectId,currentApiUser.value],load,{immediate:true});
const flow = computed(() => binding.value?.current ? bindingApprovalFlow(binding.value) : props.flow ?? legacyApprovalFlow(props));
const localExample = computed(()=>!approvalBridgeEnabled && props.flow?.definitionId?.startsWith('opendata-example-') ? props.flow : null);
const localActor = computed(()=>{const round=localExample.value?.rounds.at(-1);return round?.nodes.flatMap(node=>node.participants).find(person=>person.name===props.currentUser)?.id ?? (round?.initiator.name===props.currentUser ? round?.initiator.id : props.currentUser);});
const instance = computed(()=>binding.value?.current?.instance ?? (localExample.value ? {
 id:localExample.value.rounds.at(-1)!.id,revision:0,initiator:localExample.value.rounds.at(-1)!.initiator.id,
 status:localExample.value.rounds.at(-1)!.status==='active'?'running':localExample.value.rounds.at(-1)!.status,
 tasks:localExample.value.rounds.at(-1)!.nodes.filter(node=>node.kind!=='cc').map(node=>({id:node.id,node:{kind:node.kind},status:node.status==='active'?'pending':node.status,assignees:node.participants.filter(person=>person.status==='pending').map(person=>person.id),votes:[] as string[]})),
 copies:localExample.value.rounds.at(-1)!.nodes.filter(node=>node.kind==='cc'&&node.status==='delivered').map(node=>({nodeId:node.id,recipients:node.participants.map(person=>person.id),reads:node.participants.filter(person=>person.readAt).map(person=>({actor:person.id,at:person.readAt!}))}))
}:undefined));
const actor = computed(()=>currentApiUser.value || localActor.value || props.currentUser || '');
const activeTask = computed(()=>instance.value?.status==='running' ? instance.value.tasks.find(task=>task.status==='pending' && task.assignees.includes(actor.value) && !task.votes?.includes(actor.value)) : undefined);
const unread = computed(()=>instance.value?.copies?.find(copy=>copy.recipients.includes(actor.value)&&!copy.reads?.some(read=>read.actor===actor.value)));
function chooseOperation(value:string) {operationRequestId.value=crypto.randomUUID();operation.value=value;opinion.value='';target.value='';invalid.value=false;}
async function operate() {
 if(!instance.value||operating.value)return;
 if(!localExample.value && (!props.formCode||!props.objectId))return;
 if ((['reject','transfer'].includes(operation.value) && !opinion.value.trim()) || opinion.value.length > 200 || (operation.value === 'transfer' && !target.value.trim())){invalid.value=true;return;}
 operating.value=true;failed.value=false;
 try {
 if(localExample.value) {
  const round=localExample.value.rounds.at(-1)!;
  const nodeId=operation.value==='read'?unread.value?.nodeId:activeTask.value?.id??round.nodes.find(node=>node.status==='active')?.id??round.nodes[0]?.id;
  if(!nodeId)throw new Error('No active node');
  const next=applyApprovalAction(localExample.value,{id:operationRequestId.value,roundId:round.id,nodeId,actorId:actor.value,type:operation.value==='submit'?'execute':operation.value as 'approve'|'reject'|'transfer'|'read'|'withdraw',time:new Date().toISOString(),opinion:opinion.value.trim(),target:operation.value==='transfer'?{id:target.value.trim(),name:target.value.trim()}:undefined});
  emit('localChange',next);operation.value='';return;
 }
 const result=await operateApprovalBinding(props.formCode!,props.objectId!,{revision:instance.value.revision,requestId:operationRequestId.value,action:operation.value,taskId:activeTask.value?.id,nodeId:operation.value==='read'?unread.value?.nodeId:undefined,comment:opinion.value.trim(),target:target.value.trim()||undefined});binding.value=result;emit('change',result);operation.value=''; }
 catch {failed.value=true;}
 finally {operating.value=false;}
}
const tab = ref('current');
const expanded = ref<Record<string,boolean>>({});
const readNode = ref<null | { participants: {id:string;name:string;readAt?:string}[] }>(null);
const readTab = ref('read');
watch(()=>flow.value?.rounds.length,count=>{if(!count || count<2)tab.value='current';});
const rounds = computed(() => !flow.value ? [] : tab.value === 'current' ? flow.value.rounds.slice(-1) : flow.value.rounds.slice(0,-1));
function displayNodes(round:ApprovalRound) {
  return visibleApprovalNodes(round).flatMap(node => {
    if (node.kind === 'cc' || node.participants.length < 2) return [node];
    const processed = node.participants.filter(p => !['pending','skipped'].includes(p.status)).sort((a,b)=>Date.parse(a.actedAt??'')-Date.parse(b.actedAt??''));
    const pending = node.participants.filter(p => p.status === 'pending');
    return [...processed.map(member => ({ ...node, id:node.id+'-'+member.id, status: member.status === 'transferred' ? 'transferred' : member.status, participants:[member], actions:node.actions.filter(a=>a.actorId===member.id) })), ...(pending.length ? [{ ...node, participants:pending, actions:[] }] : [])];
  });
}
const person = (name:string) => name==='__automatic__' ? t('approvalFlow.system') : (currentApiUser.value ? name === actor.value : name === props.currentUser) ? t('approvalFlow.me') : name;
function isExpanded(id:string, active:boolean) { return expanded.value[id] ?? active; }
</script>
<template>
<section v-if="flow?.rounds.length || loading || failed" class="approval-flow" :aria-label="t('approvalFlow.title')">
  <header><h2>{{ t('approvalFlow.title') }}</h2></header>
  <a-skeleton v-if="loading" :animation="true"><a-skeleton-line :rows="3" /></a-skeleton>
  <div v-if="failed" role="alert" class="flow-error">{{ t('approvalFlow.loadFailed') }}<a-button type="text" :disabled="operating" @click="load">{{ t('approvalFlow.retry') }}</a-button></div>
  <Teleport v-if="instance" :to="teleportTarget || 'body'" :disabled="!teleportTarget"><div class="flow-toolbar">
    <a-button v-if="instance.status==='running' && instance.initiator===actor" :disabled="operating" @click="chooseOperation('withdraw')">{{ t('approvalFlow.withdraw') }}</a-button>
    <a-button v-if="activeTask" :disabled="operating" @click="chooseOperation('transfer')">{{ t('approvalFlow.transfer') }}</a-button>
    <a-button v-if="activeTask?.node.kind==='review'" :disabled="operating" @click="chooseOperation('reject')">{{ t('approvalFlow.reject') }}</a-button>
    <a-button v-if="activeTask" type="primary" :disabled="operating" @click="chooseOperation(activeTask.node.kind==='review'?'approve':'submit')">{{ t(activeTask.node.kind==='review'?'approvalFlow.approve':'approvalFlow.executeAction') }}</a-button>
    <a-button v-if="unread" type="text" :disabled="operating" @click="chooseOperation('read')">{{ t('approvalFlow.markRead') }}</a-button>
  </div></Teleport>
  <a-radio-group v-if="(flow?.rounds.length ?? 0) > 1" v-model="tab" type="button" :aria-label="t('approvalFlow.rounds')"><a-radio value="current">{{ t('approvalFlow.current') }}</a-radio><a-radio value="history">{{ t('approvalFlow.history') }}</a-radio></a-radio-group>
  <a-empty v-if="!rounds.length" :description="t('approvalFlow.noHistory')" />
  <div v-for="round in rounds" :key="round.id" class="flow-round">
    <h3 v-if="tab === 'history'">{{ t('approvalFlow.round', {number:round.number}) }}</h3>
    <ol class="flow-nodes">
      <li class="flow-node is-done">
        <div class="flow-avatar"><a-avatar :size="40"><img v-if="round.initiator.avatar" :src="round.initiator.avatar" alt="" /><IconUser v-else /></a-avatar><span class="flow-badge approved"><IconCheck /></span></div>
        <div class="flow-main"><strong>{{ person(round.initiator.name) }}</strong><p>{{ t('approvalFlow.start') }}</p></div>
        <time><IconClockCircle />{{ displayTime(round.submittedAt) }}</time>
      </li>
      <li v-for="node in displayNodes(round)" :key="node.id" class="flow-node" :class="{'is-done': !['pending','active','notReached'].includes(node.status)}">
        <div class="flow-avatar"><a-avatar :size="40"><img v-if="node.participants.length===1 && node.participants[0]?.avatar" :src="node.participants[0].avatar" alt="" /><IconUserGroup v-else-if="node.participants.length>1" /><IconUser v-else /></a-avatar><span v-if="!['pending','notReached'].includes(node.status)" class="flow-badge" :class="node.status"><IconClose v-if="node.status==='rejected'" /><IconMore v-else-if="node.status==='active'" /><IconSwap v-else-if="node.status==='transferred'" /><IconCheck v-else /></span></div>
        <div class="flow-main">
          <div class="flow-title"><strong>{{ node.participants.length===0 ? t('approvalFlow.unassigned') : node.participants.length===1 ? person(node.participants[0]!.name) : node.kind==='cc' ? t('approvalFlow.ccCount',{count:node.participants.length}) : t(node.approval==='all'?'approvalFlow.allCount':'approvalFlow.anyCount',{count:node.participants.length}) }}</strong><span v-if="!['pending','notReached'].includes(node.status)">（{{ t(`approvalFlow.${node.status}`) }}）</span>
          <a-button v-if="node.kind==='cc' && ['delivered','active'].includes(node.status)" type="text" @click="readNode=node;readTab='read'">{{ node.participants.every(p=>p.readAt) ? t('approvalFlow.allRead') : t('approvalFlow.readCount',{count:node.participants.filter(p=>p.readAt).length}) }}</a-button></div>
          <p>{{ t(`approvalFlow.${node.kind}`) }}<span v-if="node.name"> · {{ node.name }}</span></p>
          <div v-if="node.participants.length>1 && isExpanded(node.id,node.status==='active')" class="flow-people">
            <div v-for="member in node.participants" :key="member.id"><span class="mini-avatar"><a-avatar :size="28"><img v-if="member.avatar" :src="member.avatar" alt="" /><IconUser v-else /></a-avatar><span v-if="member.readAt" class="flow-badge approved mini-read"><IconCheck /></span></span><span>{{ person(member.name) }}</span><small v-if="member.readAt">{{ t('approvalFlow.read') }}</small><small v-else-if="!['pending','skipped'].includes(member.status)">{{ t(`approvalFlow.${member.status}`) }}</small></div>
          </div>
          <div v-for="action in node.actions" :key="action.id" class="flow-action"><span v-if="action.type==='transfer'"><IconSwap />{{ person(node.participants.find(p=>p.id===action.actorId)?.name || action.actorId) }} · {{ t('approvalFlow.transferred') }}</span><p v-if="action.opinion">{{ action.opinion }}</p><ul v-if="action.attachments?.length" class="flow-files"><li v-for="file in action.attachments" :key="file.name"><a v-if="file.url && /^(https?:|blob:|\/)/.test(file.url)" :href="file.url" target="_blank" rel="noopener noreferrer">{{ file.name }}</a><span v-else>{{ file.name }}</span><small v-if="file.size"> {{ (file.size / 1024).toFixed(2) }} KB</small></li></ul></div>
        </div>
        <div class="flow-end"><time v-if="node.participants.length===1 && node.participants[0]?.actedAt"><IconClockCircle />{{ displayTime(node.participants[0].actedAt) }}</time><a-button v-if="node.participants.length>1" type="text" :aria-label="t(isExpanded(node.id,node.status==='active')?'approvalFlow.collapse':'approvalFlow.expand')" :aria-expanded="isExpanded(node.id,node.status==='active')" @click="expanded[node.id]=!isExpanded(node.id,node.status==='active')"><IconUp v-if="isExpanded(node.id,node.status==='active')" /><IconDown v-else /></a-button></div>
      </li>
      <li v-if="round.status==='withdrawn'" class="flow-node"><div class="flow-avatar"><a-avatar :size="40"><IconUser /></a-avatar></div><div class="flow-main"><strong>{{ person(round.initiator.name) }}（{{ t('approvalFlow.withdrawn') }}）</strong></div><time>{{ round.endedAt ? displayTime(round.endedAt) : '' }}</time></li>
    </ol>
  </div>
  <a-modal :visible="!!operation" :width="560" :title="t(operation==='approve'?'approvalFlow.approve':operation==='reject'?'approvalFlow.reject':operation==='transfer'?'approvalFlow.transfer':'approvalFlow.confirmAction')" :ok-loading="operating" :mask-closable="!operating" :closable="!operating" @ok="operate" @cancel="!operating && (operation='')">
    <a-form :model="{opinion,target}" layout="vertical">
      <a-form-item v-if="operation==='transfer'" :label="t('approvalFlow.target')" :required="true" :error="invalid && !target.trim() ? t('approvalFlow.targetRequired') : ''"><a-input v-model="target" :placeholder="t('approvalFlow.targetRequired')" :disabled="operating" /></a-form-item>
      <a-form-item v-if="['approve','reject','transfer'].includes(operation)" :label="t('approvalFlow.opinion')" :required="operation !== 'approve'" :error="invalid && operation !== 'approve' && !opinion.trim() ? t('approvalFlow.opinionRequired') : ''"><a-textarea v-model="opinion" :max-length="200" show-word-limit :auto-size="{minRows:4,maxRows:8}" :placeholder="operation === 'approve' ? undefined : t('approvalFlow.opinionRequired')" :disabled="operating" /></a-form-item>
      <p v-else>{{ t('approvalFlow.confirmPrompt') }}</p>
    </a-form>
    <template #footer><a-space><a-button class="app-btn-neutral" :disabled="operating" @click="operation=''">{{ t('sections.cancel') }}</a-button><a-button type="primary" :loading="operating" @click="operate">{{ t('designSystem.confirm') }}</a-button></a-space></template>
  </a-modal>
  <a-modal :visible="!!readNode" :title="t('approvalFlow.readDetails')" :footer="false" @cancel="readNode=null">
    <a-tabs v-model:active-key="readTab"><a-tab-pane v-for="state in ['read','unread']" :key="state" :title="t(`approvalFlow.${state}`)+' '+(readNode?.participants.filter(p=>Boolean(p.readAt)===(state==='read')).length || 0)"><ul class="read-people"><li v-for="member in readNode?.participants.filter(p=>Boolean(p.readAt)===(state==='read'))" :key="member.id"><a-avatar :size="32"><IconUser /></a-avatar><span>{{ person(member.name) }}</span><time>{{ member.readAt ? displayTime(member.readAt) : '' }}</time></li></ul><a-empty v-if="!readNode?.participants.some(p=>Boolean(p.readAt)===(state==='read'))" /></a-tab-pane></a-tabs>
  </a-modal>
</section>
</template>
<style scoped>
.approval-flow { background:var(--app-surface);padding:var(--mt-ds-space-4);border-radius:var(--mt-ds-control-radius);min-width:0; }
header { border-bottom:1px solid var(--app-divider);margin-bottom:var(--mt-ds-space-3);padding-bottom:var(--mt-ds-space-3); }
h2 { margin:0;font-size:var(--mt-ds-font-title);font-weight:var(--mt-ds-weight-title);line-height:var(--mt-ds-line-title); }
h3 { font-size:var(--mt-ds-font-body);margin:var(--mt-ds-space-4) 0; }
.flow-round + .flow-round { border-top:1px solid var(--app-divider);padding-top:var(--mt-ds-space-4); }
.flow-nodes { list-style:none;margin:var(--mt-ds-space-5) 0 0;padding:0; }
.flow-node { position:relative;display:grid;grid-template-columns:40px minmax(0,1fr) auto;gap:var(--mt-ds-space-4);padding-bottom:var(--mt-ds-space-6);min-height:88px; }
.flow-node:not(:last-child)::after { content:'';position:absolute;left:19px;top:48px;bottom:8px;border-left:1px dashed var(--app-divider); }
.flow-node.is-done::after { border-left-style:solid; }
.flow-node:last-child { padding-bottom:0;min-height:56px; }
.flow-avatar { position:relative;height:40px; }
.flow-badge { position:absolute;right:-3px;bottom:-3px;display:grid;place-items:center;width:18px;height:18px;border:2px solid var(--app-surface);border-radius:50%;background:var(--color-fill-3);color:var(--color-text-2); }
.flow-badge.approved,.flow-badge.executed { background:var(--app-color-success);color:var(--app-surface); }
.flow-badge.transferred { background:var(--app-color-primary);color:var(--app-surface); }
.flow-toolbar { display:flex;flex-wrap:wrap;gap:var(--mt-ds-space-2);margin-bottom:0; }
.flow-error { color:var(--app-color-danger); }
.flow-badge.active { background:var(--app-color-warning);color:var(--color-text-1); }
.flow-badge.rejected { background:var(--app-color-danger);color:var(--app-surface); }
.flow-main { min-width:0;overflow-wrap:anywhere; }
.flow-title { display:flex;align-items:center;flex-wrap:wrap; }
p { color:var(--color-text-3);margin:var(--mt-ds-space-2) 0 0;line-height:var(--mt-ds-line-body); }
time { align-self:start;display:flex;align-items:center;gap:var(--mt-ds-space-2);color:var(--color-text-3);font-variant-numeric:tabular-nums; }
.flow-end { display:flex;align-items:flex-start;gap:var(--mt-ds-space-2); }
.flow-people { display:flex;gap:var(--mt-ds-space-4);flex-wrap:wrap;margin-top:var(--mt-ds-space-3); }
.flow-people>div { display:grid;justify-items:center;gap:var(--mt-ds-space-1); }
.mini-avatar { position:relative;display:inline-flex; }
.mini-read { width:14px;height:14px; }
.flow-action:empty { display:none; }
.flow-action p { padding:var(--mt-ds-space-2);background:var(--color-fill-1);color:var(--color-text-2); }
.read-people { list-style:none;margin:0;padding:0; }
.read-people li { display:flex;align-items:center;gap:var(--mt-ds-space-3);padding:var(--mt-ds-space-3) 0;border-bottom:1px solid var(--app-divider); }
.read-people time { margin-left:auto; }
@media(max-width:768px) { .flow-node { grid-template-columns:40px minmax(0,1fr); }.flow-node>time,.flow-end { grid-column:2;flex-wrap:wrap; }.read-people li { flex-wrap:wrap; }.read-people time { width:100%;margin-left:0; } }
</style>
