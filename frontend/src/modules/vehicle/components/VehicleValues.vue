<script setup lang="ts">
import { computed, nextTick, ref, shallowReactive, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import { IconClose, IconRight, IconUserGroup, IconQuestionCircle, IconInfoCircle } from '@arco-design/web-vue/es/icon';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import ParameterAddMenu from './ParameterAddMenu.vue';
import ParameterStatus from './ParameterStatus.vue';
import ParameterComparison from './ParameterComparison.vue';
import RichValue from './RichValue.vue';
import ParameterTableValue from './ParameterTableValue.vue';
import { richHasContent } from '../../task-execution/utils/richText';
import { partCatalogSeed, partLabel } from '../../task-execution/data/parts';
import { tagRecords, tagOwnerName, DEFAULT_TAG_COLOR, normalizeTagColor } from '../../tags/data/tags';
import { tagChipColors } from '../../tags/data/tagColor';
import { assignmentIsMine, collaborationReady } from '../data/collaboration';
import type { Entry, Vehicle, FillingAssignment } from '../data/vehicle';
const props = withDefaults(defineProps<{ readonly: boolean; manager: boolean; disabledReasons?: Record<string,string>; readonlyReason?: string; explainDisabled?: boolean; parameterGroupsEditable?: boolean; actor: string; actorId?: string; fillingMode?: boolean; displayStatus?: string; submittedTags?: ReadonlySet<string>; showParts?: boolean; alwaysShowParts?: boolean; tableLabel?: string; lockedEntryIds?: readonly string[]; partLockedEntryIds?: readonly string[]; positiveEntryId?: string; positiveMessage?: string; instructions?: string; referenceDisabledHint?: string; referenceEntryIds?: readonly string[] }>(), { showParts: false, actorId: '' });
const canManageParameters = computed(()=>props.manager || !!props.parameterGroupsEditable);
const task = defineModel<Vehicle>({ required: true });
const emit = defineEmits<{ change: []; save: [done: (success: boolean) => void, review: boolean] }>();
const { t, locale } = useI18n();
const root = ref<HTMLElement>();
const selectedTag = ref('__all__');
const errors = ref<string[]>([]);
const deleting = ref<number>();
const submitting = ref(false);
const groups = computed(() => task.value.assignments || []);
const mineGroups = computed(() => groups.value.filter(isMine));
const ownEntries = computed(() => task.value.entries.filter(entry => isMine(groupFor(entry))));
const orderedGroups = computed(() => [...groups.value].sort((a,b) => Number(isMine(b))-Number(isMine(a))));
const owner = ref('');
const onlyMine = ref(!props.readonly && ownEntries.value.length > 0);
const fieldCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const entry of task.value.entries) counts.set(entry.tag,(counts.get(entry.tag) || 0)+1);
  return counts;
});
function isSubmitted(group:FillingAssignment) {
  return props.submittedTags?.has(group.tag) ?? (group.status==='submitted');
}
const owners = computed(()=>Array.from(new Set(groups.value.map(group=>group.owner).filter(Boolean))));
const submitted = computed(()=>groups.value.filter(isSubmitted).length);
const visibleEntries = computed(() => task.value.entries.filter(entry => (selectedTag.value === '__all__' || entry.tag === selectedTag.value) && (onlyMine.value ? isMine(groupFor(entry)) : !owner.value || groupFor(entry)?.owner === owner.value)));
const progressEntries = computed(() => visibleEntries.value);
const missingOwners = computed(() => groups.value.filter(group => !group.owner?.trim()).map(label).join('、'));
const notice = computed(() => {
  if (!props.fillingMode) return '';
  if (!hasMineFields.value) return t(props.manager ? 'configurationMatrix.managerView' : 'configurationMatrix.noPermission');
  if (mineSubmitted.value && !ready.value) return t('configurationMatrix.waitingOthers');
  return '';
});
function groupState(group: FillingAssignment) {
  if (isSubmitted(group)) return 'submitted';
  if (group.status === 'returned' || props.displayStatus === 'rejected') return 'returned';
  if(props.instructions){
    const entries=task.value.entries.filter(entry=>entry.tag===group.tag);
    if(entries.length && entries.every(entry=>(task.value.rowIds || []).every((_,row)=>!invalid(entry,row) && !partInvalid(entry)))) return 'complete';
  }
  return group.status === 'filling' || task.value.entries.some(entry => entry.tag === group.tag && entry.format !== 'ordered' && entry.values.some((_,row) => hasValue(entry,row))) ? 'filling' : 'pending';
}
const ready = computed(() => collaborationReady(task.value));
const hasMineFields = computed(() => ownEntries.value.length > 0);
const mineSubmitted = computed(() => !!mineGroups.value.length && mineGroups.value.every(group => group.status === 'submitted'));
// A historical snapshot or a referenced field can contain more values than the local row IDs.
const parameterIds = computed(() => {
  const ids = task.value.rowIds || [];
  if (!props.readonly) return ids;
  const count = task.value.entries.reduce((max,entry) => Math.max(max,entry.values.length),ids.length);
  return Array.from({length:count},(_,index) => ids[index] || `detail-value-${index}`);
});
const activeId = ref(parameterIds.value[0] || '');
const activeIndex = computed(() => Math.max(0, parameterIds.value.indexOf(activeId.value)));
const richRefs = shallowReactive(new Map<string, { imageBusy?: boolean }>());
const imageBusy = computed(() => [...richRefs.values()].some(instance => instance.imageBusy));
const overlayDirty = computed(() => imageBusy.value);
watch(parameterIds, ids => { if (!ids.includes(activeId.value)) activeId.value = ids[0] || ''; });
function isMine(group?: FillingAssignment) { return !!group && assignmentIsMine(group,props.actor,props.actorId); }
function groupFor(entry: Entry) { return groups.value.find(group => group.tag === entry.tag); }
function entryId(entry: Entry) { return entry.id || entry.name; }
function key(entry: Entry, row: number) { return `${entryId(entry)}-${parameterIds.value[row]}`; }
function label(group?: FillingAssignment) { return group?.label || t('vehicleCollab.unclassified'); }
function tagColor(tag: string) { const color = normalizeTagColor(tagRecords.value.find(item => item.id === tag)?.color) ?? DEFAULT_TAG_COLOR; const { fg, bg } = tagChipColors(color); return {'--matrix-tag-fg': fg,'--matrix-tag-bg': bg}; }
function entryNumber(entry: Entry) { return entry.number || task.value.templateSnapshot?.entries.find(field => field.id === entry.id)?.number || '—'; }
function entryNote(entry: Entry) { return entry.note || task.value.templateSnapshot?.entries.find(field => field.id === entry.id)?.note || ''; }
function isReferenceEntry(entry:Entry) {
  if(entry.referenceTaskId || props.referenceEntryIds?.includes(entry.id || ''))return true;
  const schema=task.value.templateSnapshot?.entries.find(field=>field.id===entry.id);
  return !!schema && (['vehicle','technical','testing','report'] as const).some(kind=>!!schema[kind]);
}
function referenceDisabled(entry:Entry){return !!props.referenceDisabledHint && isReferenceEntry(entry);}
function disabledReason(entry:Entry):string {
  if(referenceDisabled(entry)) return props.referenceDisabledHint || '';
  if(!(props.explainDisabled || props.fillingMode) || entryEditable(entry)) return '';
  if(props.readonlyReason) return props.readonlyReason;
  if(props.disabledReasons?.[entry.id || '']) return props.disabledReasons[entry.id || '']!;
  if(props.readonly) return t('editingHints.readonly');
  if(submitting.value) return t('editingHints.saving');
  if(entry.format==='ordered') return t('editingHints.ordered');
  if(isReferenceEntry(entry)) return t('editingHints.reference');
  if(props.lockedEntryIds?.includes(entry.id || '')) return t('editingHints.locked');
  if(!isMine(groupFor(entry))) return t('editingHints.owner',{owner:tagOwnerName(groupFor(entry)?.owner || '') || t('vehicleCollab.unassigned')});
  if(groupFor(entry)?.status==='submitted') return t('editingHints.submitted');
  return t('editingHints.readonly');
}

function entryEditable(entry: Entry) { return !props.readonly && !submitting.value && isMine(groupFor(entry)) && groupFor(entry)?.status !== 'submitted' && entry.format !== 'ordered' && !isReferenceEntry(entry) && !props.lockedEntryIds?.includes(entry.id || ''); }
function partEditable(entry: Entry) { return !props.readonly && !submitting.value && isMine(groupFor(entry)) && groupFor(entry)?.status !== 'submitted' && entry.partsCertificate === 'yes' && !props.partLockedEntryIds?.includes(entry.id || ''); }
/** 仅当任务配置项中确有「零部件证书=是」的字段时才展示零部件列；报告模版不含该属性，恒不展示。 */
const showPartColumn = computed(() => props.showParts && (props.alwaysShowParts || task.value.entries.some(entry => entry.partsCertificate === 'yes')));
function changed() { emit('change'); }
function setValue(entry: Entry, row: number, value: string) {
  if (!entryEditable(entry) || entry.values[row] === value) return;
  if (entry.format === 'rich' && !richHasContent(entry.values[row] || '') && !richHasContent(value)) return;
  entry.values[row] = value;
  const group = groupFor(entry); if (group) group.status = 'filling';
  if (!invalid(entry,row)) errors.value = errors.value.filter(error => error !== key(entry,row));
  changed();
}
function setPart(entry: Entry, value?: string) {
  if (!partEditable(entry)) return;
  entry.partId = value || ''; const group = groupFor(entry); if (group) group.status = 'filling';
  errors.value = errors.value.filter(error => error !== `part-${entryId(entry)}`); changed();
}
function hasValue(entry: Entry, row: number) { const value = entry.values[row] || ''; return entry.format === 'ordered' || (entry.format === 'rich' ? richHasContent(value) : !!value.replace(/[\s\t\n]/g,'')); }
function invalid(entry: Entry, row: number, legal = false) {
  const value = entry.values[row]?.trim() || '';
  if (entry.format === 'ordered' || (!legal && isReferenceEntry(entry) && !props.referenceDisabledHint)) return false;
  if (entry.format === 'rich') return !richHasContent(value);
  if (entry.format === 'table') {
    const rows = legal ? entry.values[row] || '' : value;
    return !value || rows.split('\n').some(line => {
      const cells = line.split('\t');
      return (legal && cells.length !== entry.columns?.length) || (entry.columns || []).some((_,index) => !cells[index]?.trim());
    });
  }
  return !value || entry.format === 'number' && (!Number.isFinite(Number(value)) || !!props.positiveEntryId && entry.id === props.positiveEntryId && Number(value) <= 0);
}
function partInvalid(entry: Entry) { return props.showParts && entry.partsCertificate === 'yes' && !partCatalogSeed.some(part => part.id === entry.partId); }
const legendStates = ['empty','partial','complete','invalid'] as const;
type Progress = typeof legendStates[number];
function parameterState(row: number): Progress {
  if (progressEntries.value.some(entry => errors.value.includes(key(entry,row)) || errors.value.includes(`part-${entryId(entry)}`))) return 'invalid';
  if (progressEntries.value.length && progressEntries.value.every(entry => !invalid(entry,row) && !partInvalid(entry))) return 'complete';
  return progressEntries.value.some(entry => entry.format !== 'ordered' && hasValue(entry,row)) ? 'partial' : 'empty';
}
function progressCount(row: number) { return progressEntries.value.filter(entry => !invalid(entry,row) && !partInvalid(entry)).length; }
function selectParameter(id: string, focus = false) { if (imageBusy.value) return; activeId.value = id; if(focus)nextTick(()=>root.value?.querySelector<HTMLElement>('.parameter-tab[aria-selected="true"]')?.focus()); }
function navigateParameter(index: number, offset: number) { const ids = parameterIds.value; if(ids.length) selectParameter(ids[(index+offset+ids.length)%ids.length]!,true); }
function numberValue(entry: Entry) { const value = entry.values[activeIndex.value]; return value?.trim() && Number.isFinite(Number(value)) ? Number(value) : undefined; }
function invalidMessage(entry: Entry) {
  if (props.positiveEntryId && entry.id === props.positiveEntryId) return props.positiveMessage || t('configurationMatrix.positive',{field:entry.name});
  if (entry.format === 'number') return t('vehicleFill.numberRequired');
  return t(entry.format==='rich' ? 'configurationMatrix.enterField' : 'configurationMatrix.fillField',{field:entry.name});
}
function validate(tag?: string) {
  const entries = tag ? task.value.entries.filter(entry => entry.tag === tag) : ownEntries.value;
  if (!task.value.rowIds?.length || !entries.length) { Message.error(t('vehicleFill.empty')); return false; }
  return locateErrors(entries,false);
}
// Legal submit eligibility comes from legalSubmitReady. Only highlight the saved values here.
function showIncomplete() {
  if (props.readonly) locateErrors(task.value.entries,true);
}
function locateErrors(entries:Entry[], legal:boolean) {
  const ids = parameterIds.value;
  errors.value = entries.flatMap(entry => {
    const rows = legal ? ids.slice(0,Math.max(1,entry.values.length)) : ids;
    return rows.flatMap((_,row) => invalid(entry,row,legal) ? [key(entry,row)] : []);
  });
  errors.value.push(...entries.filter(partInvalid).map(entry => `part-${entryId(entry)}`));
  if (!errors.value.length) return true;
  const row = Math.max(0,ids.findIndex((_,row) => entries.some(entry => errors.value.includes(key(entry,row)))));
  activeId.value = ids[row] || '';
  const first = entries.find(entry => errors.value.includes(key(entry,row)) || errors.value.includes(`part-${entryId(entry)}`));
  if (first && !visibleEntries.value.includes(first)) {
    selectedTag.value = '__all__';
    if (!isMine(groupFor(first))) onlyMine.value = false;
    owner.value = '';
  }
  nextTick(() => {
    const cell = root.value?.querySelector<HTMLElement>('[data-invalid="true"]');
    const target = cell?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled),[contenteditable="true"],.arco-select-view:not(.arco-select-view-disabled)') ?? cell?.querySelector<HTMLElement>('[role="alert"]');
    (target || cell)?.scrollIntoView({block:'center',inline:'nearest'});
    target?.focus({preventScroll:true});
  });
  return false;
}
async function submitMine() {
  if (props.readonly || submitting.value || imageBusy.value || !hasMineFields.value || mineSubmitted.value || !validate()) return false;
  const previous = groups.value.map(group => ({...group}));
  for (const group of mineGroups.value) { group.status = 'submitted'; group.submittedAt = new Date().toISOString(); group.reason = ''; }
  submitting.value = true; changed();
  try {
    const saved = await new Promise<boolean>(done => emit('save',done,collaborationReady(task.value)));
    if (!saved) task.value.assignments = previous;
    return saved;
  } finally { submitting.value = false; }
}
function resetSubmissions() { for (const group of groups.value) { if(group.status === 'submitted') group.status = 'pending'; group.submittedAt = undefined; } }
function addValueColumn(source?: number) {
  if (!canManageParameters.value || props.readonly || imageBusy.value || submitting.value) return;
  const id = crypto.randomUUID();
  const index = task.value.rowIds!.length;
  for (const entry of task.value.entries) {
    if (isReferenceEntry(entry)) continue;
    entry.values[index] = source === undefined || entry.format === 'ordered' ? '' : entry.values[source] || '';
  }
  task.value.rowIds!.push(id);
  Message.success(source === undefined ? t('configurationMatrix.added',{n:index+1}) : t('configurationMatrix.copied',{source:source+1,n:index+1}));
  activeId.value = id; resetSubmissions(); errors.value = []; changed();
}
watch(activeId, () => {
  root.value?.querySelector<HTMLElement>('.parameter-nav-item:has([aria-selected="true"])')?.scrollIntoView({block:'nearest',inline:'nearest'});
}, {flush:'post'});
function removeValueColumn(index = deleting.value) {
  if(index === undefined || !canManageParameters.value || props.readonly || imageBusy.value || submitting.value || task.value.rowIds!.length <= 1) return;
  const removedId = task.value.rowIds![index];
  task.value.rowIds!.splice(index,1); for(const entry of task.value.entries) if(!isReferenceEntry(entry)) entry.values.splice(index,1);
  if(activeId.value === removedId) activeId.value = task.value.rowIds![Math.min(index,task.value.rowIds!.length-1)]!;
  deleting.value = undefined; resetSubmissions(); errors.value = []; changed();
}
function requestDelete(index: number) {
  if (!canManageParameters.value || props.readonly || imageBusy.value || task.value.rowIds!.length<=1) return;
  if (task.value.entries.some(entry => entry.format !== 'ordered' && hasValue(entry,index))) deleting.value = index;
  else removeValueColumn(index);
}
function richRef(entry: Entry, instance: unknown) { if(instance) richRefs.set(entryId(entry),instance as {imageBusy?:boolean}); else richRefs.delete(entryId(entry)); }
defineExpose({ validate, showIncomplete, submitMine, ready, overlayDirty, hasMineFields, mineSubmitted, imageBusy });
</script>
<template>
  <div ref="root" class="vehicle-values configuration-matrix" :class="{'is-detail':readonly}">
    <div class="matrix-toolbar">
      <a-select v-model="selectedTag" :disabled="imageBusy" :aria-label="t('configurationMatrix.assignments')">
        <template #label>{{ selectedTag==='__all__' ? t('configurationMatrix.tags') : label(groups.find(group=>group.tag===selectedTag)) }}</template>
        <a-option value="__all__">{{ t('configurationMatrix.tags') }}</a-option>
        <a-option v-for="g in orderedGroups" :key="g.tag" :value="g.tag">{{ label(g) }} · {{ t('vehicleCollab.fields',{count:fieldCounts.get(g.tag) || 0}) }}</a-option>
      </a-select>
      <a-select :model-value="onlyMine ? '__mine__' : owner" :disabled="onlyMine || imageBusy" :aria-label="t('configurationMatrix.owners')" @change="v=>owner=String(v)">
        <a-option v-if="onlyMine" value="__mine__">{{ actor }}（{{ t('configurationMatrix.me') }}）</a-option>
        <a-option value="">{{ t('configurationMatrix.owners') }}</a-option>
        <a-option v-for="name in owners" :key="name" :value="name">{{ tagOwnerName(name) }}</a-option>
      </a-select>
      <label><a-switch v-model="onlyMine" :disabled="imageBusy || !hasMineFields" /> {{ t('configurationMatrix.onlyMine') }}</label>
      <a-popover trigger="click" position="bottom">
        <button type="button" class="team-progress"><IconUserGroup /><span>{{ t('configurationMatrix.team') }}</span><a-progress color="var(--app-color-primary)" :percent="submitted/(groups.length||1)" :show-text="false" />{{ t('vehicleCollab.submitted') }} {{ submitted }}/{{ groups.length }}<IconRight /></button>
        <template #content>
          <div class="assignment-list">
            <div v-for="g in orderedGroups" :key="g.tag" class="assignment-row">
              <span>{{ label(g) }}</span>
              <span>{{ tagOwnerName(g.owner) || t('vehicleCollab.unassigned') }}</span>
              <span>{{ t('vehicleCollab.fields',{count:fieldCounts.get(g.tag) || 0}) }}</span>
              <span>{{ groupState(g)==='complete' ? t('configurationMatrix.states.complete') : t('vehicleCollab.'+groupState(g)) }}</span>
              <p v-if="g.reason">{{ t('vehicleCollab.reason') }} · {{ g.reason }}</p>
            </div>
          </div>
        </template>
      </a-popover>
      <div class="matrix-tools">
        <a-popover :trigger="['hover','focus']" position="bottom" :content-class="'matrix-help'">
          <a-button type="text" class="instructions-button"><IconQuestionCircle /><span>{{ t('configurationMatrix.instructions') }}</span></a-button>
          <template #content><div class="matrix-help-content"><p>{{ instructions || t('configurationMatrix.help') }}</p><div v-for="state in legendStates" :key="state" class="legend-item"><ParameterStatus :state="state" /></div></div></template>
        </a-popover>
      </div>
    </div>
    <a-alert v-if="fillingMode && missingOwners" type="warning">{{ t('configurationMatrix.missingOwners',{tags:missingOwners}) }}</a-alert>
    <a-alert v-if="notice" type="info">{{ notice }}</a-alert>
    <div class="parameter-strip">
      <div class="parameter-nav-scroll" tabindex="0" :aria-label="t('configurationMatrix.parameters')">
        <div class="parameter-nav" role="tablist" :aria-label="t('configurationMatrix.parameters')">
          <div v-for="(id,index) in parameterIds" :key="id" class="parameter-nav-item">
            <a-tooltip :content="`${t('configurationMatrix.states.'+parameterState(index))} · ${t('configurationMatrix.progress',{done:progressCount(index),total:progressEntries.length})}`">
              <button type="button" role="tab" class="parameter-tab" :class="{'is-current':id===activeId}" :aria-selected="id===activeId" :tabindex="id===activeId?0:-1" @keydown.right.prevent="navigateParameter(index,1)" @keydown.left.prevent="navigateParameter(index,-1)" @keydown.home.prevent="selectParameter(parameterIds[0]!,true)" @keydown.end.prevent="selectParameter(parameterIds[parameterIds.length-1]!,true)" :aria-controls="`parameter-panel-${id}`" :disabled="imageBusy" @click="selectParameter(id)">
                <span>{{ t('vehicleFill.valueColumn',{n:index+1}) }}</span>
                <ParameterStatus :state="parameterState(index)" :collapsed="id!==activeId" />
              </button>
            </a-tooltip>
            <template v-if="canManageParameters && !readonly">
              <a-tooltip v-if="task.rowIds!.length>1" :content="t('configurationMatrix.removeParameter')"><a-button type="text" class="parameter-action" :disabled="imageBusy || submitting" :aria-label="t('vehicleFill.removeColumn',{n:index+1})" @click="requestDelete(index)"><IconClose /></a-button></a-tooltip>
            </template>
          </div>
        </div>
      </div>
      <ParameterAddMenu v-if="canManageParameters && !readonly" :ids="parameterIds" :active="activeId" :disabled="imageBusy || submitting" @add="addValueColumn" />
    </div>
    <div id="configuration-fields" role="tabpanel" class="configuration-fields">
    <div v-if="visibleEntries.length" class="table-scroll" tabindex="0" :aria-label="tableLabel || t('vehicle.items')">
      <table class="parameter-table" :class="{'has-parts':showPartColumn}">
        <colgroup><col class="no-column"><col class="item-column"><col v-if="showPartColumn" class="part-column"><col></colgroup>
        <thead><tr>
          <th scope="col" class="col-no">{{ t('vehicleFill.no') }}</th>
          <th scope="col" class="col-item">{{ t('vehicleFill.item') }}</th>
          <th v-if="showPartColumn" scope="col" class="col-part">{{ t('executionWorkspace.part') }}</th>
          <th scope="col" class="col-value">{{ t('configurationMatrix.value') }}</th>
        </tr></thead>
        <tbody :id="`parameter-panel-${activeId}`">
          <tr v-for="entry in visibleEntries" :key="entryId(entry)">
            <td class="col-no">{{ entryNumber(entry) }}</td>
            <td class="col-item"><div class="item-heading"><span>{{ entry.name }}</span><span class="matrix-tag" :style="tagColor(entry.tag)">{{ label(groupFor(entry)) }}</span><a-tooltip v-if="entryNote(entry)" :content="entryNote(entry)"><a-button type="text" class="item-help" :aria-label="`${entry.name} ${t('configurationMatrix.instructions')}`"><IconInfoCircle /></a-button></a-tooltip></div></td>
            <td v-if="showPartColumn" class="col-part" :data-invalid="errors.includes(`part-${entryId(entry)}`)">
              <template v-if="entry.partsCertificate === 'yes'">
                <span v-if="readonly">{{ partLabel(entry.partId) }}</span>
                <a-select v-else :model-value="entry.partId" :disabled="!partEditable(entry)" allow-search allow-clear :aria-label="`${t('executionWorkspace.part')} ${entry.name}`" :placeholder="t('executionWorkspace.selectPart')" @update:model-value="value=>setPart(entry,value?String(value):'')"><a-option v-for="part in partCatalogSeed" :key="part.id" :value="part.id">{{ partLabel(part.id) }}</a-option><a-option v-if="entry.partId && !partCatalogSeed.some(part=>part.id===entry.partId)" :value="entry.partId" disabled>{{ entry.partId }}</a-option></a-select>
                <p v-if="errors.includes(`part-${entryId(entry)}`)" role="alert" tabindex="-1" class="field-error">{{ t('executionWorkspace.partRequired') }}</p>
              </template>
              <span v-else class="part-not-required">—</span>
            </td>
            <td class="col-value" :data-invalid="errors.includes(key(entry,activeIndex))">
              <ParameterComparison :values="entry.values" :active="activeIndex" :format="entry.format" :label="entry.name" :detail="readonly && entry.format!=='table'">
              <a-tooltip :content="disabledReason(entry)" :disabled="!disabledReason(entry) || (referenceDisabled(entry) && entry.format==='table')"><div class="value-control" :class="{'has-disabled-reason':!!disabledReason(entry) && !referenceDisabled(entry),'is-readonly':!entryEditable(entry),'is-invalid':entry.format!=='table' && errors.includes(key(entry,activeIndex)),'is-reference-disabled':referenceDisabled(entry),'is-reference-table':referenceDisabled(entry) && entry.format==='table'}" :tabindex="disabledReason(entry) && !(referenceDisabled(entry) && entry.format==='table') ? 0 : undefined" :aria-label="disabledReason(entry) || undefined">
                <span v-if="readonly && entry.format!=='rich' && entry.format!=='table'">{{ entry.format==='ordered' ? activeIndex+1 : entry.values[activeIndex] || '—' }}</span>
                <a-input v-else-if="entry.format==='ordered'" :model-value="String(activeIndex+1)" disabled :input-attrs="{'aria-label':`${entry.name} ${activeIndex+1}`}" />
                <RichValue matrix :collapsible="readonly" :readonly-as-editor="!readonly" v-else-if="entry.format==='rich'" :key="`${entryId(entry)}-${activeId}-${locale}`" :ref="instance=>richRef(entry,instance)" :model-value="entry.values[activeIndex] || ''" :readonly="!entryEditable(entry)" :input-id="`rich-${entryId(entry)}-${activeId}`" :label="`${entry.name} ${activeIndex+1}`" @update:model-value="value=>setValue(entry,activeIndex,value)" />
                <ParameterTableValue :values="entry.values" :active="activeIndex" :detail="readonly" :invalid="errors.includes(key(entry,activeIndex))" v-else-if="entry.format==='table'" :reference-disabled-hint="referenceDisabled(entry) ? referenceDisabledHint : undefined" :model-value="entry.values[activeIndex] || ''" :columns="entry.columns || []" :readonly="!entryEditable(entry)" :label="entry.name" :input-prefix="`${entryId(entry)}-${activeId}`" @update:model-value="value=>setValue(entry,activeIndex,value)" />
                <a-input-number v-else-if="entry.format==='number'" :model-value="numberValue(entry)" :disabled="!entryEditable(entry)" :placeholder="t('configurationMatrix.enter')" :input-attrs="{'aria-label':`${entry.name} ${activeIndex+1}`,'aria-invalid':errors.includes(key(entry,activeIndex))}" @update:model-value="value=>setValue(entry,activeIndex,value===undefined?'':String(value))" />
                <a-input v-else :model-value="entry.values[activeIndex] || ''" :disabled="!entryEditable(entry)" :placeholder="t('configurationMatrix.enter')" :input-attrs="{'aria-label':`${entry.name} ${activeIndex+1}`,inputmode:entry.format==='number'?'decimal':'text','aria-invalid':errors.includes(key(entry,activeIndex))}" @update:model-value="value=>setValue(entry,activeIndex,value)" />
              </div></a-tooltip>
              </ParameterComparison>
              <p v-if="entry.format!=='table' && errors.includes(key(entry,activeIndex))" role="alert" tabindex="-1" class="field-error">{{ invalidMessage(entry) }}</p>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <a-empty v-else :description="t('configurationMatrix.noFields')" />
    </div>
  </div>
  <ConfirmDialog :visible="deleting!==undefined" :title="t('vehicleCollab.deleteTitle')" :description="t('vehicleCollab.deleteDescription')" @update:visible="deleting=undefined" @confirm="removeValueColumn()" />
</template>
<style scoped>
.vehicle-values { min-width:0; display:flex; flex-direction:column; gap:var(--mt-ds-space-4); }
.matrix-toolbar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:var(--mt-ds-space-4); }
.configuration-fields { min-width:0; width:100%; }
.matrix-tag { padding:2px 8px; }
.assignment-state { display:inline-flex; align-items:center; gap:4px; font-size:var(--mt-ds-font-caption); }.assignment-dot { width:5px; height:5px; background:currentColor; border-radius:50%; }
.assignment-state.is-complete,.assignment-state.is-submitted { color:var(--app-color-success); }.assignment-state.is-filling { color:var(--app-color-warning); }.configuration-fields { min-width:0; width:100%; }
.assignment-summary { display:flex; align-items:center; flex-wrap:wrap; gap:var(--mt-ds-space-2); font-weight:var(--mt-ds-weight-body); }
.assignment-separator,.assignment-state { color:var(--color-text-3); }.assignment-state.is-complete { color:var(--app-color-success); }
.matrix-tag { display:inline-flex; align-items:center; padding:2px 8px; border-radius:var(--mt-ds-radius-sm,2px); color:var(--matrix-tag-fg); background:var(--matrix-tag-bg); font-size:var(--mt-ds-font-caption); font-weight:var(--mt-ds-weight-body); white-space:nowrap; }
.return-indicator { color:var(--app-color-danger); }
.matrix-tools { display:flex; align-items:center; flex-wrap:wrap; gap:var(--mt-ds-space-4); margin-left:auto; }
.instructions-button.arco-btn { display:inline-flex; align-items:center; gap:var(--mt-ds-space-2); padding:0; color:var(--color-text-2); }
.matrix-help-content { max-width:340px; }.matrix-help-content p { margin:0 0 var(--mt-ds-space-3); }.legend-item { display:flex; align-items:center; gap:var(--mt-ds-space-2); margin-top:var(--mt-ds-space-2); }
.table-scroll { width:100%; min-width:0; overflow-x:auto; }
.parameter-table { width:100%; min-width:720px; border-collapse:collapse; table-layout:fixed; }.parameter-table.has-parts { min-width:980px; }
.no-column { width:64px; }.item-column { width:180px; }.part-column { width:240px; }
.parameter-table th,.parameter-table td { padding:10px 12px; border-bottom:1px solid var(--app-divider); font-size:var(--mt-ds-font-body); font-weight:var(--mt-ds-weight-body); text-align:left; vertical-align:top; }
.parameter-table th { background:var(--app-table-header); vertical-align:middle; }
.parameter-table .col-no { white-space:nowrap; }.item-heading { display:flex; align-items:center; flex-wrap:wrap; gap:var(--mt-ds-space-2); }
.item-help.arco-btn { display:inline-grid; place-items:center; width:24px; height:24px; padding:0; color:var(--color-text-3); }
.col-part :deep(.arco-select) { width:100%; }
.parameter-strip { display:flex; gap:2px; min-width:0; margin-bottom:-16px }
.parameter-nav-scroll { min-width:0; overflow-x:auto; scrollbar-width:none }
.parameter-nav-scroll::-webkit-scrollbar {display:none}
.assignment-list {max-height:50vh;overflow:auto}
.assignment-row {display:grid;grid-template-columns:repeat(4,minmax(68px,1fr));gap:8px 16px;padding:8px 0;overflow-wrap:anywhere}
.assignment-row p {grid-column:1/-1;margin:0;color:var(--app-color-danger)}
.parameter-nav { display:flex; align-items:center; gap:2px; width:max-content; min-width:100%; }.parameter-nav-item { display:flex; align-items:center; flex-shrink:0; gap:var(--mt-ds-space-1); }
.parameter-tab { display:inline-flex; align-items:center; gap:8px; height:38px; padding:0 8px 0 15px; border:0; background:transparent; color:var(--color-text-1); font:inherit; cursor:pointer; white-space:nowrap; }
.parameter-tab.is-current { color:var(--app-color-primary); }
.parameter-tab:focus-visible { outline:2px solid var(--app-color-primary); outline-offset:-2px; }
.parameter-tab:disabled { cursor:wait; }
.parameter-action.arco-btn { display:inline-grid; place-items:center; width:28px; height:28px; padding:0; color:var(--color-text-3); }.parameter-action.arco-btn:hover { color:var(--app-color-primary); }.parameter-action :deep(.arco-icon) { font-size:18px; }
.value-control { min-width:0; }
.value-control.has-disabled-reason { cursor:not-allowed; }
.value-control.has-disabled-reason :deep(*) { pointer-events:none; }
.value-control.is-reference-disabled:not(.is-reference-table) { cursor:not-allowed; }
.vehicle-values:not(.is-detail) .value-control.is-readonly.is-reference-disabled:not(.is-reference-table) { background:var(--color-fill-2); color:var(--color-text-3); }
.value-control.is-reference-disabled:not(.is-reference-table) :deep(*) { pointer-events:none; cursor:inherit; }
.value-control.is-reference-disabled:focus-visible { outline:2px solid var(--app-accent); outline-offset:2px; }.value-control :deep(.arco-input-number) { width:100%; }.value-control.is-readonly { background:transparent; color:var(--color-text-1); }
.value-control :deep(.arco-input-wrapper.arco-input-disabled),
.value-control :deep(.arco-input-wrapper.arco-input-disabled:hover),
.value-control :deep(.arco-input-number.arco-input-number-disabled) { background-color:var(--app-surface); border-color:var(--app-control-border); color:var(--color-text-1); }
.value-control :deep(.arco-input[disabled]) { color:var(--color-text-1); -webkit-text-fill-color:var(--color-text-1); opacity:1; }
.value-control :deep(.arco-input[disabled]::placeholder) { color:var(--color-text-3); -webkit-text-fill-color:var(--color-text-3); }
.value-control.is-invalid { outline:1px solid var(--app-color-danger); outline-offset:2px; }.field-error { margin:4px 0 0; font-size:var(--mt-ds-font-caption); color:var(--app-color-danger); }
.value-control.is-reference-disabled :deep(.arco-input-wrapper.arco-input-disabled),
.value-control.is-reference-disabled :deep(.arco-input-wrapper.arco-input-disabled:hover),
.value-control.is-reference-disabled :deep(.arco-input-number-disabled),
.value-control.is-reference-disabled :deep(.rich-toolbar-host),
.value-control.is-reference-disabled :deep(.rich-editor-host),
.value-control.is-reference-disabled :deep(.w-e-toolbar),
.value-control.is-reference-disabled :deep(.w-e-text-container) { background-color:var(--color-fill-2); color:var(--color-text-3); }
.value-control.is-reference-disabled :deep(.arco-input[disabled]) { color:var(--color-text-3); -webkit-text-fill-color:var(--color-text-3); }

.matrix-toolbar :deep(.arco-select) { width:160px }
.team-progress { margin-left:auto;display:flex;align-items:center;gap:10px;padding:0 14px;height:32px;color:var(--app-color-primary);background:color-mix(in srgb,var(--app-color-primary) 6%,var(--app-surface));border:0;border-radius:4px;cursor:pointer;white-space:nowrap }
.team-progress :deep(.arco-progress) {width:clamp(70px,10vw,160px)}
.matrix-tools {margin-left:0}
@media (min-width: 1000px) {
  .vehicle-values {position:relative}
  .matrix-tools {position:absolute;right:0;top:-56px}
  .instructions-button.arco-btn {color:var(--app-color-primary)}
}
.parameter-nav-item {height:40px;box-sizing:border-box;border:1px solid var(--app-divider);border-radius:4px 4px 0 0;background:var(--app-table-header);gap:0;padding-right:6px}
.parameter-nav-item:has(.is-current) {background:var(--app-surface);border-bottom-color:var(--app-surface)}
.configuration-fields {box-sizing:border-box;padding:16px;border:1px solid var(--app-divider);border-radius:0 0 4px 4px}
.item-heading .matrix-tag {order:2;width:100%;padding:0;color:var(--color-text-3);background:transparent}

.parameter-table th {height:44px; padding:0 12px; font-weight:500}
.is-detail .parameter-table td {height:64px; padding:9px 12px; vertical-align:middle; line-height:var(--mt-ds-line-body); overflow-wrap:anywhere}
.is-detail .parameter-table td.col-no,
.is-detail .parameter-table td.col-item {vertical-align:top}
.parameter-table td.col-no {color:var(--color-text-3)}
.item-heading {row-gap:4px; font-weight:500}
.item-heading .matrix-tag {line-height:var(--mt-ds-line-caption)}
.is-detail .parameter-nav-item {padding-right:7px}
.is-detail .parameter-tab {gap:6px}
.is-detail .parameter-tab:not(.is-current) {gap:8px}
.is-detail .parameter-table td.col-part {overflow-wrap:anywhere}
.is-detail .parameter-table .col-value:has(.rich-preview) {vertical-align:top; padding-block:12px}
.is-detail .configuration-fields {padding:15px}
.is-detail .value-control.is-reference-disabled :deep(:is(.rich-toggle,.rich-picture button)) {pointer-events:auto;cursor:pointer}
@media (min-width:1000px) {
  .team-progress {width:384px;justify-content:space-between;color:var(--app-color-primary)}
  .team-progress > span {color:var(--color-text-1)}
  .team-progress :deep(.arco-progress) {width:160px}
}
</style>
