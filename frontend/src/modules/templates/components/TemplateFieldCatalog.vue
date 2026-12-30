<script setup lang="ts">
import { regulationChoices } from '../../projects/data/regulationCatalog';
import FileAttachmentRow from '../../../shared/components/FileAttachmentRow.vue';
import { approvalBusinessEvents as approvalExampleEvents } from '../../../shared/approvalFlow';
import { startApprovalRound, type ApprovalFlow as ApprovalFlowState } from '../../../shared/approvalFlow';
import { approvalBridgeEnabled, submitApprovalBinding, approvalBindingStatus, bindingApprovalFlow, type ApprovalBinding } from '../../../shared/approvalBridge';
import ApprovalFlow from '../../../shared/components/ApprovalFlow.vue';
import TemplateProcessingTimeline from './TemplateProcessingTimeline.vue';
import { computed, defineAsyncComponent, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import { IconDelete, IconDownload, IconEye, IconFile, IconRefresh, IconSearch } from '@arco-design/web-vue/es/icon';
import AppDetailHeader from '../../../design/components/AppDetailHeader.vue';
import AppFieldLabel from '../../../design/components/AppFieldLabel.vue';
import AppListToolbar from '../../../design/components/AppListToolbar.vue';
import { statusRole } from '../../../shared/status';
import AppStatusTag from '../../../design/components/AppStatusTag.vue';
import AppPagination from '../../../design/components/AppPagination.vue';
import { ApiError, formats, kinds, request, type Format, type Kind, type TemplateVersion } from '../../../shared/api/hmg';
import { usePendingChanges } from '../../../shared/api/usePendingChanges';
import RejectionNotice from '../../../shared/components/RejectionNotice.vue';
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue';
import {
  canEditExportTemplate, canReviewExportTemplate, canWithdrawExportTemplate, copyExportTemplate, canDeleteExportTemplate, changeExportTemplate, duplicateExportTemplateName,
  exportTemplateActor, exportTemplateDrafts, exportTemplateFile, exportTemplateRegulation, exportTemplatesConnected,
  fromExportTemplateDocument, listExportTemplateReviewers, loadExportTemplates, upsertExportTemplate,
  type ExportTemplateDraft,
} from '../data/exportTemplateDrafts';
import { readWordMarkers, WordTemplateError, type ExportTemplateDocument } from '../data/exportTemplateDocs';
import { useTaskCenterStore } from '../../task-center/stores/taskCenter';
import { templateRecords } from '../data/templates';

const DocumentPreviewDialog = defineAsyncComponent(() => import('../../archive/components/DocumentPreviewDialog.vue'));

const props = defineProps<{ creating?: boolean }>();

interface CatalogField {
  id: string;
  label: string;
  format: Format;
  columns?: { label: string; format?: 'TEXT' | 'NUMBER' }[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
}

interface CatalogVersion {
  key: string;
  templateId: string;
  name: string;
  revision: string;
  kind: Kind;
  regulation: string;
  fields: CatalogField[];
}

interface CatalogQuery {
  kind?: Kind;
  regulationKey?: string;
  versionKey?: string;
  keyword?: string;
}

const { t } = useI18n();
const taskCenter = useTaskCenterStore();
const route = useRoute();
const router = useRouter();
const draftId = props.creating && typeof route.params.draftId === 'string' ? route.params.draftId : undefined;
const editingDraft = ref(exportTemplateDrafts.value.find(draft => draft.id === draftId));
watch(exportTemplateDrafts, rows => { if (draftId) editingDraft.value = rows.find(row => row.id === draftId); }, { deep: true });
const mode = route.name === 'review-export-template' ? 'review' : route.name === 'view-export-template' ? 'view' : 'edit';
const editable = computed(() => mode === 'edit' && (!draftId || Boolean(editingDraft.value && canEditExportTemplate(editingDraft.value))));
const reviewable = computed(() => !(approvalBridgeEnabled || editingDraft.value?.approvalFlow) && mode !== 'edit' && Boolean(editingDraft.value && canReviewExportTemplate(editingDraft.value)));
const name = ref(editingDraft.value?.name ?? '');
const validated = ref(false);
const requiresFile = ref(false);
const reviewer = ref<string | undefined>(draftId || exportTemplatesConnected ? editingDraft.value?.reviewer ?? undefined : exportTemplateActor.value);
const reviewerOptions = ref<string[]>([]);
const loadingReviewers = ref(false);
const reviewerFailed = ref(false);
const reviewerInvalid = computed(() => requiresFile.value
  && (!reviewer.value || !reviewerOptions.value.includes(reviewer.value)));
const opinion = ref('');
const removedFile = ref(false);
const serverDuplicate = ref(false);
const duplicateName = computed(() => serverDuplicate.value || Boolean(name.value.trim()) && duplicateExportTemplateName(name.value, draftId));
watch(name, () => { serverDuplicate.value = false; });
const saved = ref(false);
const saving = ref(false);
const checkingWord = ref(false);
const selectedFile = ref<File>();
const selectedMarkers = ref<string[]>(editingDraft.value?.markers ?? []);
const fileInput = ref<HTMLInputElement>();
const fileError = ref('');
const previewVisible = ref(false);
const previewFile = shallowRef<File>();
const fileBusy = ref(false);
const history = computed(() => {
  const record = editingDraft.value;
  if (!record) return [];
  if (record.history?.length) return [...record.history];
  return record.createdAt ? [{ action: 'draft', actor: record.createdBy, time: record.createdAt, opinion: null }] : [];
});
const fileName = computed(() => removedFile.value ? '' : selectedFile.value?.name ?? editingDraft.value?.fileName ?? '');
let fileGeneration = 0;
const editor = ref<HTMLFormElement>();
const connected = (import.meta.env.VITE_HMG_API_ENABLED === 'true' || import.meta.env.VITE_HMG_WORKFLOW_ENABLED === 'true');
const remoteVersions = ref<TemplateVersion[]>([]);
const localRecords = shallowRef(templateRecords.value.slice());
const loading = ref(connected || props.creating);
const failed = ref(false);
const missingDraft = computed(() => Boolean(draftId && !editingDraft.value && !loading.value && !failed.value));
const kind = ref<Kind | undefined>(editingDraft.value?.kind ?? (kinds.includes(route.query.kind as Kind) ? route.query.kind as Kind : undefined));
const regulationKey = ref<string | undefined>(
  editingDraft.value?.kind === 'VEHICLE' ? undefined : editingDraft.value?.regulation || undefined,
);
const showRegulation = computed(() => kind.value !== 'VEHICLE');
const versionKey = ref<string | undefined>(editingDraft.value?.versionKey);
let initial = [name.value, kind.value, regulationKey.value, versionKey.value, reviewer.value];
const dirty = computed(() => props.creating && !saved.value
  && (removedFile.value || !!opinion.value.trim() || !!selectedFile.value || [name.value, kind.value, regulationKey.value, versionKey.value, reviewer.value].some((value, index) => value !== initial[index])));
const leave = usePendingChanges(dirty, saving);
const keyword = ref('');
const appliedQuery = ref<CatalogQuery>({});
const currentPage = ref(1);
const pageSize = ref(20) /* 2026-12-16 用户裁决：默认 20 条/页 */;
const popupProps = {
  autoFitPopupWidth: false,
  autoFitPopupMinWidth: true,
  contentClass: 'template-field-options',
};

async function loadVersions() {
  loading.value = true;
  failed.value = false;
  try {
    if (connected) remoteVersions.value = await request<TemplateVersion[]>('/template-versions');
    if (props.creating) await loadExportTemplates();
    if (draftId) {
      const remote = exportTemplateDrafts.value.find(draft => draft.id === draftId);
      if (remote) {
        editingDraft.value = remote;
        name.value = remote.name;
        kind.value = remote.kind;
        regulationKey.value = exportTemplateRegulation(remote.kind, remote.regulation) || undefined;
        versionKey.value = remote.versionKey;
        reviewer.value = remote.reviewer ?? undefined;
        initial = [name.value, kind.value, regulationKey.value, versionKey.value, reviewer.value];
        if (remote.fileName) {
          try {
            const file = await exportTemplateFile(remote);
            if (file) selectedMarkers.value = await readWordMarkers(file);
          } catch { fileError.value = t('templateExport.wordReadFailed'); }
        }
      }
    }
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
  if (!failed.value && props.creating && editable.value) void loadReviewers();
}

async function refreshFields() {
  if (loading.value) return;
  if (connected) await loadVersions();
  else localRecords.value = templateRecords.value.slice();
  if (!failed.value) Message.success(t('templateExport.refreshed'));
}

onMounted(() => { if (connected || props.creating) void loadVersions(); });

const versions = computed<CatalogVersion[]>(() => {
  if (connected) {
    return remoteVersions.value.filter(row => !props.creating || row.published).map(({ id, schema }) => ({
      key: id,
      templateId: schema.templateId,
      name: schema.name,
      revision: schema.revision,
      kind: schema.kind,
      regulation: exportTemplateRegulation(schema.kind, schema.regulationId),
      fields: schema.fields,
    }));
  }

  const records = props.creating ? templateRecords.value : localRecords.value;
  return records.flatMap(record => [record, ...(record.history ?? [])]).map(record => ({
    key: JSON.stringify([record.id, record.version]),
    templateId: record.id,
    name: record.name,
    revision: record.version,
    kind: record.type.toUpperCase() as Kind,
    regulation: exportTemplateRegulation(record.type.toUpperCase() as Kind, record.regulation),
    fields: record.entries.flatMap(entry => {
      const format = formats.find(value => value.toLowerCase() === entry.format);
      return format ? [{
        id: entry.id,
        label: entry.name,
        format,
        columns: entry.columns?.map(label => ({ label })),
      }] : [];
    }),
  }));
});

const kindVersions = computed(() => versions.value.filter(version =>
  version.kind === kind.value || (!props.creating && !kind.value),
));

const matchingVersions = computed(() => kindVersions.value.filter(version =>
  !showRegulation.value || version.regulation === regulationKey.value || (!props.creating && regulationKey.value === undefined),
));
const selectedVersion = computed(() => matchingVersions.value.find(version => version.key === versionKey.value));

const revisionOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const versionOptions = computed(() => {
  const ordered = connected
    ? [...matchingVersions.value].sort((a, b) => revisionOrder.compare(b.revision, a.revision))
    : matchingVersions.value;
  const families = new Set<string>();
  const latest = [];
  const history = [];
  for (const version of ordered) {
    const option = {
      value: version.key,
      label: `${version.name} · ${version.revision}`,
      name: version.name,
      revision: version.revision,
    };
    const family = JSON.stringify([version.kind, version.regulation, version.templateId]);
    if (families.has(family)) history.push(option);
    else {
      families.add(family);
      latest.push(option);
    }
  }
  return history.length ? [
    { isGroup: true as const, label: t('templateExport.latestVersions'), options: latest },
    { isGroup: true as const, label: t('templateExport.historicalVersions'), options: history },
  ] : latest;
});

watch(kind, () => {
  regulationKey.value = undefined;
  versionKey.value = undefined;
}, { flush: 'sync' });
watch(regulationKey, () => { versionKey.value = undefined; }, { flush: 'sync' });

const incompatibleMarker = computed(() => {
  if (!selectedVersion.value) return '';
  const available = new Set(selectedVersion.value.fields.map(fieldMarker));
  return selectedMarkers.value.find(marker => !available.has(marker)) ?? '';
});

async function selectWord(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const generation = ++fileGeneration;
  checkingWord.value = true;
  fileError.value = '';
  try {
    const markers = await readWordMarkers(file);
    if (generation !== fileGeneration) return;
    selectedFile.value = file;
    removedFile.value = false;
    selectedMarkers.value = markers;
  } catch (error) {
    if (generation !== fileGeneration) return;
    fileError.value = error instanceof WordTemplateError
      ? t(`templateExport.${error.code}`, { marker: error.marker })
      : t('templateExport.wordInvalid');
  } finally {
    if (generation === fileGeneration) checkingWord.value = false;
  }
}

function removeWord() {
  fileGeneration++;
  selectedFile.value = undefined;
  removedFile.value = Boolean(editingDraft.value?.fileName);
  selectedMarkers.value = [];
  fileError.value = '';
}

async function openWord(action: 'preview' | 'download') {
  if (action === 'preview' && selectedFile.value) { previewFile.value = selectedFile.value; previewVisible.value = true; return; }
  if (!editingDraft.value || fileBusy.value) return;
  fileBusy.value = true;
  try {
    const file = await exportTemplateFile(editingDraft.value);
    if (!file) return;
    if (action === 'preview') {
      previewFile.value = file;
      previewVisible.value = true;
      return;
    }
    const now = new Date();
    taskCenter.addDownloadTask({
      id: `export-template-${crypto.randomUUID()}`, module: 'templates',
      fileStamp: now.toISOString().replace(/\D/g, '').slice(0, 14),
      operator: exportTemplateActor.value, time: eventTime(now),
      status: 'success', progress: 100, fileName: file.name, fileUrl: URL.createObjectURL(file),
    });
    Message.success(t('sections.exportCreated'));
    taskCenter.open('download');
  } catch { Message.error(t('templateExport.wordReadFailed')); }
  finally { fileBusy.value = false; }
}

function eventTime(date: Date) {
  return date.toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' });
}

async function validateForm(submit: boolean) {
  if (!editable.value || loading.value || failed.value || saved.value || saving.value || checkingWord.value) return false;
  validated.value = true;
  requiresFile.value = submit;
  if (name.value.trim() && !duplicateName.value && selectedVersion.value
    && !incompatibleMarker.value && (!fileName.value || !fileError.value)
    && (!submit || (fileName.value && !reviewerInvalid.value && !loadingReviewers.value && !reviewerFailed.value))) return true;
  await nextTick();
  const invalidInput = editor.value?.querySelector<HTMLElement>('[data-invalid="true"] input');
  if (invalidInput) invalidInput.focus();
  else document.getElementById('export-template-word-upload')?.focus();
  return false;
}

async function loadReviewers() {
  loadingReviewers.value = true;
  reviewerFailed.value = false;
  try { reviewerOptions.value = await listExportTemplateReviewers(); }
  catch { reviewerFailed.value = true; }
  finally { loadingReviewers.value = false; }
}

async function saveDraft(submit = false) {
  if (!await validateForm(submit) || saving.value) return;
  const version = selectedVersion.value!;
  const previous = editingDraft.value;
  const selectedReviewer = reviewer.value || null;
  saving.value = true;
  try {
    let record: ExportTemplateDraft;
    if (connected) {
      const form = new FormData();
      if (previous) form.set('id', previous.id);
      form.set('name', name.value.trim());
      form.set('versionId', version.key);
      if (selectedFile.value) form.set('document', selectedFile.value);
      if (removedFile.value) form.set('removeDocument', 'true');
      if (selectedReviewer) form.set('reviewer', selectedReviewer);
      form.set('submit', String(submit));
      const remote = await request<ExportTemplateDocument>('/export-templates', form, 'POST');
      record = fromExportTemplateDocument(remote);
    } else {
      const now = new Date().toISOString();
      record = {
        id: previous?.id ?? crypto.randomUUID(),
        name: name.value.trim(),
        kind: version.kind,
        regulation: version.regulation,
        versionKey: version.key,
        versionName: version.name,
        revision: version.revision,
        fileName: fileName.value || null,
        file: removedFile.value ? undefined : selectedFile.value ?? previous?.file,
        markers: selectedMarkers.value,
        preset: !removedFile.value && !selectedFile.value && previous?.preset,
        status: submit ? 'REVIEWING' : 'DRAFT',
        reviewer: selectedReviewer,
        opinion: null,
        submitter: submit ? exportTemplateActor.value : previous?.submitter,
        createdBy: previous?.createdBy ?? exportTemplateActor.value,
        createdAt: previous?.createdAt ?? now,
        updatedBy: exportTemplateActor.value,
        updatedAt: now,
        history: [...(previous?.history ?? []), { action: submit ? 'submit' : 'draft', actor: exportTemplateActor.value, time: now }],
      };
    }
    if(!connected && submit && approvalBridgeEnabled) {
      const binding=await submitApprovalBinding('document-export-template',record.id,{formData:{name:record.name,kind:record.kind,regulation:record.regulation,versionName:record.versionName,revision:record.revision,fileName:record.fileName}},crypto.randomUUID());
      record.approvalFlow=bindingApprovalFlow(binding)??undefined;
      const state=approvalBindingStatus(binding);if(state)record.status=state.toUpperCase() as typeof record.status;
    } else if(!connected && submit && previous?.approvalFlow?.definitionId?.startsWith('opendata-example-')) {
      const last=previous.approvalFlow.rounds.at(-1)!;
      record.approvalFlow=startApprovalRound(previous.approvalFlow,{id:crypto.randomUUID(),initiator:{id:exportTemplateActor.value,name:exportTemplateActor.value},time:new Date().toISOString(),nodes:last.nodes,definitionId:last.definitionId,definitionRevision:last.definitionRevision});
      record.history=approvalExampleEvents(record.approvalFlow);
    }
    await upsertExportTemplate(record);
    saved.value = true;
  } catch (error) {
    if (error instanceof ApiError && error.body.message === 'EXPORT_TEMPLATE_DUPLICATE_NAME') serverDuplicate.value = true;
    Message.error(t(duplicateName.value ? 'templateExport.duplicateName' : 'templateExport.saveFailed'));
    return;
  } finally {
    saving.value = false;
  }
  Message.success(t(submit ? 'templateExport.submissionSaved' : 'templateExport.draftSaved'));
  await router.push({ name: 'export-templates', query: { kind: kind.value } });
}

const detailConfirmation = ref<'withdraw' | 'delete'>();
async function confirmDetailAction() {
  const action = detailConfirmation.value;
  if (!action || !editingDraft.value || saving.value) return;
  if (action === 'withdraw' ? !canWithdrawExportTemplate(editingDraft.value) : !canDeleteExportTemplate(editingDraft.value)) return;
  saving.value = true;
  try {
    await changeExportTemplate(editingDraft.value, action);
    detailConfirmation.value = undefined; saved.value = true;
    Message.success(t(`templateExport.actionResult.${action}`));
    if (action === 'delete') await router.push({ name: 'export-templates', query: { kind: kind.value } });
    else editingDraft.value = exportTemplateDrafts.value.find(row => row.id === draftId);
  } catch { Message.error(t('templateExport.actionFailed')); } finally { saving.value = false; }
}
const decision = ref<'approve' | 'reject'>();
const approvalError = ref(false);
function openDecision(action: 'approve' | 'reject') { opinion.value = ''; decision.value = action; approvalError.value = false; nextTick(() => document.getElementById('export-approval-opinion')?.focus()); }
async function copyDetail() {
  if (!editingDraft.value) return;
  try { const copy = await copyExportTemplate(editingDraft.value); await router.push({name:'edit-export-template',params:{draftId:copy.id}}); }
  catch { Message.error(t('templateExport.actionFailed')); }
}
async function localFlowChanged(flow:ApprovalFlowState) {
 if(!editingDraft.value)return;const state=flow.rounds.at(-1)!.status;
 const row={...editingDraft.value,approvalFlow:flow,status:(state==='active'?'REVIEWING':state==='approved'?'COMPLETED':state.toUpperCase()) as typeof editingDraft.value.status,history:approvalExampleEvents(flow)};
 await upsertExportTemplate(row);editingDraft.value=row;
}
async function workflowChanged(binding:ApprovalBinding) {
 if(!editingDraft.value || !binding.current)return;
 const flow=bindingApprovalFlow(binding);const status=approvalBindingStatus(binding);
 if(JSON.stringify(editingDraft.value.approvalFlow??null)===JSON.stringify(flow) && (!status || editingDraft.value.status===status.toUpperCase()))return;
 if(connected){try{editingDraft.value=fromExportTemplateDocument(await request<ExportTemplateDocument>(`/export-templates/${encodeURIComponent(editingDraft.value.id)}`));}catch{Message.error(t('approvalFlow.loadFailed'));return;}}
 editingDraft.value.approvalFlow=flow??undefined;
 if(status)editingDraft.value.status=status.toUpperCase() as typeof editingDraft.value.status;
}
async function review(action: 'approve' | 'reject') {
  if ((action === 'reject' && !opinion.value.trim()) || Array.from(opinion.value).length > 200) { approvalError.value = true; nextTick(() => document.getElementById('export-approval-opinion')?.focus()); return; }
  if (!reviewable.value || !editingDraft.value || saving.value) return;
  saving.value = true;
  try {
    await changeExportTemplate(editingDraft.value, action, opinion.value.trim());
    saved.value = true;
  } catch {
    Message.error(t('templateExport.actionFailed'));
    return;
  } finally { saving.value = false; }
  Message.success(t(`templateExport.actionResult.${action}`));
  decision.value = undefined; opinion.value = '';
  editingDraft.value = exportTemplateDrafts.value.find(row => row.id === draftId);
  await router.replace({name:'view-export-template',params:{draftId}});
}

function applyQuery() {
  appliedQuery.value = {
    kind: kind.value,
    regulationKey: showRegulation.value ? regulationKey.value : undefined,
    versionKey: versionKey.value,
    keyword: keyword.value.trim().toLocaleLowerCase(),
  };
  currentPage.value = 1;
}

function resetQuery() {
  kind.value = undefined;
  regulationKey.value = undefined;
  versionKey.value = undefined;
  keyword.value = '';
  applyQuery();
}

const emptyText = computed(() => {
  if (!props.creating) return t('templateExport.noMatchingFields');
  if (selectedVersion.value) return t('templateExport.emptyFields');
  if (kind.value && !kindVersions.value.length) return t('templateExport.emptyVersions');
  return t(showRegulation.value ? 'templateExport.chooseScope' : 'templateExport.chooseVehicleScope');
});

function example(field: CatalogField) {
  switch (field.format) {
    case 'NUMBER':
      return String(Math.min(Math.max(1, field.minimum ?? -Infinity), field.maximum ?? Infinity));
    case 'ORDERED':
      return '1';
    case 'TABLE':
      return field.columns?.length && field.columns.every(column => column.format)
        ? field.columns.map(column => t('templateExport.examples.tableCell', {
            name: column.label,
            value: column.format === 'NUMBER' ? '1' : t('templateExport.examples.TEXT'),
          })).join(' / ')
        : t('templateExport.examples.TABLE');
    case 'TEXT':
      return t('templateExport.examples.TEXT').slice(0, field.maxLength);
    case 'RICH':
      return t('templateExport.examples.RICH');
  }
}

function fieldMarker(field: CatalogField) {
  const prefix = field.format === 'RICH' ? 'rich:' : field.format === 'TABLE' ? 'table:' : '';
  return `{{${prefix}${field.id}}}`;
}

const fields = computed(() => {
  const query = appliedQuery.value;
  const includedVersions = props.creating
    ? selectedVersion.value ? [selectedVersion.value] : []
    : versions.value.filter(version =>
        (!query.kind || query.kind === version.kind)
        && (query.regulationKey === undefined || query.regulationKey === version.regulation)
        && (!query.versionKey || query.versionKey === version.key),
      );

  return includedVersions.flatMap(version => version.fields.flatMap(field => {
    const marker = fieldMarker(field);
    if (!props.creating && query.keyword
      && !field.label.toLocaleLowerCase().includes(query.keyword)
      && !marker.toLocaleLowerCase().includes(query.keyword)) return [];
    return [{
      key: JSON.stringify([version.key, field.id]),
      label: field.label,
      format: field.format,
      example: example(field),
      marker,
      versionLabel: `${version.name} · ${version.revision}`,
    }];
  }));
});

const visibleFields = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value;
  return props.creating ? fields.value : fields.value.slice(start, start + pageSize.value);
});

watch(() => fields.value.length, total => {
  currentPage.value = Math.min(currentPage.value, Math.max(1, Math.ceil(total / pageSize.value)));
});

async function copyMarker(marker: string) {
  try {
    await navigator.clipboard.writeText(marker);
    Message.success(t('templateExport.copied'));
  } catch {
    Message.error(t('templateExport.copyFailed'));
  }
}
</script>

<template>
  <div class="catalog">
    <a-modal :visible="!!decision" :width="560" :title="t(decision === 'approve' ? 'sections.pass' : 'sections.reject')" :mask-closable="false" :esc-to-close="!saving" :closable="!saving" @cancel="!saving && (decision = undefined)">
      <a-form :model="{ opinion }" layout="vertical"><a-form-item :required="decision === 'reject'" :validate-status="approvalError ? 'error' : undefined" :help="approvalError ? t('sections.required') : undefined">
        <template #label><AppFieldLabel as="label" for="export-approval-opinion" :text="t(decision === 'approve' ? 'sections.note' : 'sections.rejectReason')" /></template>
        <a-textarea v-model="opinion" :textarea-attrs="{id:'export-approval-opinion','aria-required': decision === 'reject', 'aria-invalid': approvalError}" :max-length="200" show-word-limit :disabled="saving" :auto-size="{minRows:4,maxRows:8}" @input="approvalError = false" />
      </a-form-item></a-form>
      <template #footer><a-space><a-button class="app-btn-neutral" :disabled="saving" @click="decision = undefined">{{ t('sections.cancel') }}</a-button><a-button type="primary" :loading="saving" @click="decision && review(decision)">{{ t('designSystem.confirm') }}</a-button></a-space></template>
    </a-modal>
    <AppDetailHeader
      v-if="creating"
      ancestor-to="/templates/export"
      :ancestor-label="t('templateExport.title')"
      :current-label="t(mode === 'review' ? 'templates.approve' : mode === 'view' ? 'templates.view' : draftId ? 'templateExport.edit' : 'templateExport.new')"
    >
      <template v-if="!missingDraft && (editable || reviewable || (mode !== 'edit' && editingDraft && (canEditExportTemplate(editingDraft) || canWithdrawExportTemplate(editingDraft) || canDeleteExportTemplate(editingDraft))))" #actions>
        <a-button class="app-btn-neutral" :disabled="saving" @click="router.push({ name: 'export-templates' })">{{ t('designSystem.cancel') }}</a-button>
        <template v-if="editable">
          <a-button class="app-btn-neutral" :loading="saving && !requiresFile" :disabled="saving || loading || failed || checkingWord" @click="saveDraft()">{{ t('templateExport.saveDraft') }}</a-button>
          <a-button type="primary" :loading="saving && requiresFile" :disabled="saving || loading || failed || checkingWord || loadingReviewers" @click="saveDraft(true)">{{ t('templateExport.submit') }}</a-button>
        </template>
        <a-button v-if="mode !== 'edit' && editingDraft && !(approvalBridgeEnabled || editingDraft.approvalFlow) && canWithdrawExportTemplate(editingDraft)" class="app-btn-neutral" :disabled="saving" @click="detailConfirmation='withdraw'">{{ t('taskWithdrawal.action') }}</a-button>

        <a-button v-if="mode !== 'edit' && editingDraft" class="app-btn-neutral" :disabled="saving" @click="copyDetail">{{ t('templates.copy') }}</a-button>
        <a-button v-if="mode !== 'edit' && editingDraft && canDeleteExportTemplate(editingDraft)" class="app-btn-neutral" status="danger" :disabled="saving" @click="detailConfirmation='delete'">{{ t('templates.delete') }}</a-button>
        <a-button v-if="mode !== 'edit' && editingDraft && canEditExportTemplate(editingDraft)" type="primary" :disabled="saving" @click="router.push({ name:'edit-export-template', params:{draftId:editingDraft.id} })">{{ t('templates.edit') }}</a-button>
        <span v-if="mode !== 'edit'" id="export-workflow-actions" />
        <template v-if="reviewable">
          <a-button status="danger" :disabled="saving || loading || failed" @click="openDecision('reject')">{{ t('vehicle.reject') }}</a-button>
          <a-button type="primary" :loading="saving" :disabled="loading || failed" @click="openDecision('approve')">{{ t('vehicle.pass') }}</a-button>
        </template>
      </template>
    </AppDetailHeader>
    <ConfirmDialog :visible="!!detailConfirmation" :title="t(detailConfirmation === 'withdraw' ? 'taskWithdrawal.confirm' : 'templates.deleteTitle', { name: editingDraft?.name || '' })" :ok-loading="saving" :dismissible="!saving" @update:visible="!$event && (detailConfirmation=undefined)" @confirm="confirmDetailAction" />
    <section v-if="missingDraft" class="catalog-panel">
      <a-empty :description="t('templateExport.draftMissing')" />
    </section>
    <template v-else>
      <RejectionNotice v-if="creating && editingDraft" :status="editingDraft.status" :reason="editingDraft.opinion" />
      <form
        ref="editor"
        class="catalog-panel"
        @submit.prevent="creating ? undefined : applyQuery()"
      >
        <AppListToolbar v-if="creating" class="detail-block-header" :title="t('templateExport.configuration')" />
        <div :class="creating ? ['detail-fields', { 'view-fields': !editable, 'detail-summary': mode === 'view' }] : 'app-filter-strip'">
          <div v-if="creating" class="app-filter-unit" :data-invalid="validated && (!name.trim() || duplicateName)">
            <div class="detail-label">
              <span v-if="editable" class="required-mark" aria-hidden="true">*</span>
              <AppFieldLabel as="label" for="export-template-draft-name" :text="t('templateExport.name')" context="detail" colon />
            </div>
            <a-input
              v-if="editable"
              v-model="name"
              :input-attrs="{ id: 'export-template-draft-name', 'aria-required': 'true' }"
              :placeholder="t('templateExport.enterName')"
              :error="validated && (!name.trim() || duplicateName)"
              :max-length="120"
              allow-clear
            />
            <span v-else class="app-detail-value">{{ name || '—' }}</span>
            <span v-if="validated && (!name.trim() || duplicateName)" class="field-error">{{ t(duplicateName ? 'templateExport.duplicateName' : 'templateExport.enterName') }}</span>
          </div>
          <div v-if="!creating" class="app-filter-unit">
            <AppFieldLabel as="label" for="catalog-field-keyword" :text="t('templateExport.fieldSearch')" context="filter" />
            <a-input
              v-model="keyword"
              class="app-filter-control"
              :input-attrs="{ id: 'catalog-field-keyword' }"
              :placeholder="t('templateExport.searchPlaceholder')"
              allow-clear
            />
          </div>
          <div class="app-filter-unit" :data-invalid="creating && validated && !kind">
            <div v-if="creating" class="detail-label">
              <span v-if="editable" class="required-mark" aria-hidden="true">*</span>
              <AppFieldLabel :text="t('templateExport.kind')" context="detail" colon />
            </div>
            <AppFieldLabel v-else :text="t('templateExport.kind')" context="filter" />
            <a-select
              v-if="!creating || editable"
              v-model="kind"
              :error="creating && validated && !kind"
              :class="{ 'app-filter-control': !creating }"
              :aria-label="t('templateExport.kind')"
              :placeholder="t(creating ? 'templateExport.selectKind' : 'templates.all')"
              :disabled="loading || failed"
              allow-clear
            >
              <a-option v-for="value in kinds" :key="value" :value="value">{{ t(`connected.kinds.${value}`) }}</a-option>
            </a-select>
            <span v-else class="app-detail-value">{{ kind ? t(`connected.kinds.${kind}`) : '—' }}</span>
            <span v-if="creating && validated && !kind" class="field-error">{{ t('templateExport.selectKind') }}</span>
          </div>
          <div v-if="showRegulation" class="app-filter-unit" :data-invalid="creating && validated && regulationKey === undefined">
            <div v-if="creating" class="detail-label">
              <span v-if="editable" class="required-mark" aria-hidden="true">*</span>
              <AppFieldLabel :text="t('templateExport.regulation')" context="detail" colon />
            </div>
            <AppFieldLabel v-else :text="t('templateExport.regulation')" context="filter" />
            <a-select
              v-if="!creating || editable"
              v-model="regulationKey"
              :error="creating && validated && regulationKey === undefined"
              :class="{ 'app-filter-control': !creating }"
              :aria-label="t('templateExport.regulation')"
              :placeholder="t(creating ? 'templateExport.selectRegulation' : 'templates.all')"
              :disabled="!regulationChoices.length || loading || failed"
              :trigger-props="popupProps"
              allow-search
              allow-clear
              :options="regulationChoices"
            />
            <span v-else class="app-detail-value">{{ regulationKey || '—' }}</span>
            <span v-if="creating && validated && regulationKey === undefined" class="field-error">{{ t('templateExport.selectRegulation') }}</span>
          </div>
          <div class="app-filter-unit" :data-invalid="creating && validated && !selectedVersion">
            <div v-if="creating" class="detail-label">
              <span v-if="editable" class="required-mark" aria-hidden="true">*</span>
              <AppFieldLabel :text="t('templates.filling')" context="detail" colon />
            </div>
            <AppFieldLabel v-else :text="t('templates.filling')" context="filter" />
            <a-select
              v-if="!creating || editable"
              v-model="versionKey"
              :error="creating && validated && !selectedVersion"
              :class="{ 'app-filter-control': !creating }"
              :aria-label="t('templates.filling')"
              :placeholder="t(creating ? 'templateExport.selectVersion' : 'templates.all')"
              :disabled="!matchingVersions.length || loading || failed"
              :trigger-props="popupProps"
              allow-search
              allow-clear
              :options="versionOptions"
            >
              <template #option="{ data }">
                <span class="input-template-option">
                  <span class="input-template-option__name">{{ data.name }}</span>
                  <span class="input-template-option__revision">{{ data.revision }}</span>
                </span>
              </template>
            </a-select>
            <span v-else class="app-detail-value">{{ selectedVersion ? `${selectedVersion.name} · ${selectedVersion.revision}` : '—' }}</span>
            <span v-if="creating && validated && !selectedVersion" class="field-error">{{ t('templateExport.selectVersion') }}</span>
          </div>
          <div v-if="creating && editingDraft && mode !== 'edit'" class="app-filter-unit view-status">
            <AppFieldLabel :text="t('templateExport.status')" context="detail" colon />
            <AppStatusTag :role="statusRole(editingDraft.status.toLowerCase(), 'templates')" :label="t(`templateExport.states.${editingDraft.status}`)" />
          </div>
          <div v-if="creating && (editable || editingDraft?.reviewer)" class="app-filter-unit"
            :data-invalid="editable && reviewerInvalid">
            <div class="detail-label">
              <span v-if="editable" class="required-mark" aria-hidden="true">*</span>
              <AppFieldLabel :text="t('templateExport.reviewer')" context="detail" colon />
            </div>
            <template v-if="editable">
              <a-select v-model="reviewer" :loading="loadingReviewers" :disabled="loading || saving" :options="reviewerOptions"
                :error="reviewerInvalid" aria-required="true"
                :aria-label="t('templateExport.reviewer')" :placeholder="t('templateExport.chooseReviewer')" allow-search allow-clear />
              <span v-if="reviewerInvalid && !reviewerFailed" class="field-error" role="alert">{{ t('templateExport.reviewerRequired') }}</span>
              <a-button v-if="reviewerFailed" type="text" @click="loadReviewers">{{ t('templateExport.reviewerLoadFailed') }}</a-button>
            </template>
            <span v-else class="app-detail-value">{{ editingDraft?.reviewer }}</span>
          </div>
          <template v-if="!creating">
            <div class="app-filter-actions">
              <a-button type="primary" html-type="submit" :disabled="loading || failed">
                <template #icon><IconSearch /></template>
                {{ t('designSystem.search') }}
              </a-button>
              <a-button html-type="button" class="app-btn-neutral" @click="resetQuery">
                <template #icon><IconRefresh /></template>
                {{ t('designSystem.reset') }}
              </a-button>
            </div>
          </template>
        </div>
      </form>

      <section class="catalog-panel field-results" :class="{ 'detail-field-results': creating }" :aria-label="t('templateExport.fieldList')">
        <AppListToolbar
          v-if="creating"
          class="detail-block-header"
          :title="t('templateExport.fieldList')"
          :summary="fields.length && !failed ? t('templateExport.guidance') : undefined"
        />
        <div v-else class="catalog-actions">
          <a-button class="app-btn-neutral" :loading="loading" @click="refreshFields">
            <template #icon><IconRefresh /></template>
            {{ t('connected.refresh') }}
          </a-button>
        </div>
        <a-alert v-if="failed" type="error">
          {{ t('templateExport.loadFailed') }}
          <template #action><a-button type="text" @click="loadVersions">{{ t('connected.retry') }}</a-button></template>
        </a-alert>
        <template v-else>
          <a-empty v-if="creating && !selectedVersion && !loading" :description="emptyText" />
          <div v-else class="catalog-table">
            <a-table
              :data="visibleFields"
              row-key="key"
              :pagination="false"
              :bordered="false"
              :loading="loading"
              :scroll="{ x: creating ? 720 : 940 }"
            >
              <template #columns>
                <a-table-column :title="t('templateExport.field')" data-index="label" :width="160" />
                <a-table-column :title="t('templateExport.format')" :width="100">
                  <template #cell="{ record }">{{ t(`connected.formats.${record.format}`) }}</template>
                </a-table-column>
                <a-table-column :title="t('templateExport.example')" data-index="example" :width="146" />
                <a-table-column :title="t('templateExport.marker')" :width="200">
                  <template #cell="{ record }"><code class="field-marker">{{ record.marker }}</code></template>
                </a-table-column>
                <a-table-column v-if="!creating" :title="t('templates.filling')" data-index="versionLabel" :width="220" />
                <a-table-column :title="t('templateExport.actions')" :width="114">
                  <template #cell="{ record }">
                    <a-button type="text" class="copy-marker" @click="copyMarker(record.marker)">{{ t('templateExport.copy') }}</a-button>
                  </template>
                </a-table-column>
              </template>
              <template #empty><a-empty :description="emptyText" /></template>
            </a-table>
          </div>
          <AppPagination
            v-if="!creating"
            v-model:current="currentPage"
            v-model:page-size="pageSize"
            :total="fields.length"
          />
        </template>
      </section>
      <section v-if="creating" class="catalog-panel">
        <AppListToolbar class="detail-block-header" :title="t('templateExport.wordDocument')" :summary="t('templateExport.wordHelp')" />
        <div class="upload-actions">
          <input v-if="editable" ref="fileInput" type="file" accept=".docx" hidden @change="selectWord" />
          <a-button
            v-if="editable"
            id="export-template-word-upload"
            class="app-btn-neutral"
            :loading="checkingWord"
            :disabled="!selectedVersion || saving"
            @click="fileInput?.click()"
          >
            {{ t(fileName ? 'templateExport.replaceWord' : 'templateExport.uploadWord') }}
          </a-button>
          <FileAttachmentRow v-if="fileName" :name="fileName" :editable="editable" :disabled="checkingWord || saving || fileBusy" external @preview="openWord('preview')" @download="openWord('download')" @remove="removeWord" />
          <span v-else-if="editable && !selectedVersion">{{ t('templateExport.wordAfterVersion') }}</span>
          <span v-else-if="!editable">—</span>
          <span v-if="selectedMarkers.length && !incompatibleMarker && !fileError">
            {{ t('templateExport.wordReady', { count: selectedMarkers.length }) }}
          </span>
        </div>
        <p v-if="fileError || incompatibleMarker || requiresFile && !fileName" class="field-error" role="alert">
          {{ fileError || (incompatibleMarker ? t('templateExport.wordUnknownMarker', { marker: incompatibleMarker }) : t('templateExport.wordRequired')) }}
        </p>
      </section>
      <section v-if="creating && mode !== 'edit' && editingDraft?.opinion" class="catalog-panel">
        <AppListToolbar class="detail-block-header" :title="t('templateExport.reviewOpinion')" />
        <p class="review-opinion-text app-detail-value">{{ editingDraft?.opinion }}</p>
      </section>
      <ApprovalFlow v-if="creating && mode !== 'edit' && editingDraft" @local-change="localFlowChanged" @change="workflowChanged" actions-target="export-workflow-actions" form-code="document-export-template" :object-id="editingDraft.id" :flow="editingDraft.approvalFlow" :events="history" :reviewer="editingDraft.reviewer" :submitter="editingDraft.submitter" :status="editingDraft.status" :current-user="exportTemplateActor" />
      <section v-if="creating && mode !== 'edit' && editingDraft" class="catalog-panel" :aria-label="t('certificateLibrary.timeline')">
        <AppListToolbar class="detail-block-header" :title="t('certificateLibrary.timeline')" />
        <TemplateProcessingTimeline :events="history" :name="name" :reviewer="editingDraft.reviewer" />
      </section>
    </template>
    <DocumentPreviewDialog v-if="previewFile" v-model:visible="previewVisible" :file="previewFile" />
    <ConfirmDialog
      v-if="creating"
      :visible="leave.visible.value"
      :title="t('connected.unsaved')"
      unsaved
      @update:visible="leave.finish(false)"
      @confirm="leave.finish(true)"
    />
  </div>
</template>

<style scoped>
.catalog {
  display: flex;
  flex-direction: column;
  gap: var(--mt-ds-space-3);
  min-width: 0;
}

.catalog-panel {
  min-width: 0;
  padding: var(--mt-ds-space-4);
  background: var(--mt-ds-surface);
  border-radius: var(--mt-ds-control-radius);
}

.input-template-option {
  display: flex;
  width: 100%;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--mt-ds-space-4);
}
.input-template-option__name { min-width: 0; overflow-wrap: anywhere; }
.input-template-option__revision { flex: none; color: var(--mt-ds-text-secondary); }

.catalog-actions { margin-bottom: var(--mt-ds-space-4); }

.detail-fields {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--mt-ds-space-4);
}

.detail-block-header {
  margin-block-end: var(--mt-ds-space-3);
  padding-block-end: var(--mt-ds-space-3);
  border-bottom: 1px solid var(--app-divider);
}

.review-opinion-input { width: min(100%, 400px); }
.review-opinion-text { margin: 0; }

.upload-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--mt-ds-space-3);
  color: var(--mt-ds-text-secondary);
}

.upload-file {
  display: flex;
  align-items: center;
  gap: var(--mt-ds-space-3);
  width: min(100%, 400px);
  min-height: var(--mt-ds-control-height);
  border: 1px solid var(--app-divider);
  border-radius: var(--mt-ds-control-radius);
  padding: var(--mt-ds-space-2) var(--mt-ds-space-3);
  color: var(--mt-ds-text-primary);
  overflow-wrap: anywhere;
}

.remove-word { flex: none; margin-left: auto; color: var(--mt-ds-text-secondary); }
.remove-word:hover { color: var(--app-color-danger); }
.word-name { min-width: 0; overflow-wrap: anywhere; }
.word-actions { display: flex; margin-inline-start: auto; flex: none; }
.word-actions :deep(.arco-btn) { color: var(--mt-ds-text-secondary); }
.word-actions :deep(.arco-btn:hover) { color: var(--app-color-primary); }

.timeline-heading { display: flex; align-items: center; flex-wrap: wrap; gap: var(--mt-ds-space-4); }
.timeline-heading time { color: var(--color-text-3); }
.processing-timeline p { margin: var(--mt-ds-space-2) 0 0; line-height: var(--mt-ds-line-body); overflow-wrap: anywhere; }
.event-comment { color: var(--color-text-2); white-space: pre-wrap; overflow-wrap: anywhere; }
.processing-timeline :deep(.arco-timeline-item:not(.arco-timeline-item-last)) { padding-bottom: var(--mt-ds-space-6); }

.word-icon { display: inline-grid; place-items: center; flex: none; }
.word-icon > * { grid-area: 1 / 1; }
.word-icon svg { font-size: var(--mt-ds-space-6); }
.word-icon b { font-size: var(--mt-ds-space-2); transform: translateY(3px); }

.detail-label {
  line-height: var(--mt-ds-line-body);
}

.required-mark { margin-inline-end: var(--mt-ds-space-1); }

.required-mark,
.field-error {
  color: var(--app-color-danger);
}

.field-error {
  font-size: var(--mt-ds-font-caption);
  line-height: var(--mt-ds-line-caption);
}

.detail-fields .app-filter-unit {
  display: flex;
  flex-direction: column;
  flex: 0 1 400px;
  max-width: 100%;
  min-width: 0;
  gap: var(--mt-ds-space-1);
}

.view-fields .app-filter-unit {
  flex: 0 1 auto;
  flex-direction: row;
  align-items: baseline;
  gap: var(--mt-ds-space-2);
  overflow-wrap: anywhere;
}
.view-fields .app-filter-unit > :first-child { flex: none; }
.view-fields .app-filter-unit > :last-child { min-width: 0; }
.detail-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
@media (max-width: 900px) {
  .detail-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 600px) {
  .detail-summary { grid-template-columns: minmax(0, 1fr); }
}
.detail-fields :deep(.arco-select),
.detail-fields :deep(.arco-input-wrapper) { width: 100%; }

:global(.template-field-options) {
  max-width: min(720px, calc(100vw - 48px));
}

:global(.template-field-options .arco-select-option:has(.input-template-option) .arco-select-option-content) {
  flex: 1;
  min-width: 0;
}

.catalog :deep(.arco-select-view-input-hidden) { max-inline-size: 0; }

.catalog-table {
  min-width: 0;
  overflow-x: auto;
}

.catalog-table :deep(.arco-table-th),
.catalog-table :deep(.arco-table-td) {
  font-weight: var(--mt-ds-weight-body);
  overflow-wrap: anywhere;
}

.catalog-table :deep(.arco-table-th) {
  background: var(--app-table-header);
}

.catalog-table :deep(.arco-table-td) {
  border-bottom: 1px solid var(--app-divider);
}

.detail-field-results :deep(.arco-table-cell) { padding: 0; }
.detail-field-results :deep(.arco-table-th),
.detail-field-results :deep(.arco-table-td) {
  height: 50px;
  padding: var(--mt-ds-space-2) var(--mt-ds-space-3);
  color: var(--color-text-1);
  font-size: var(--mt-ds-font-body);
  line-height: var(--mt-ds-line-body);
  text-align: left;
}
.detail-field-results :deep(.arco-table-td) { background: var(--app-surface); }
.detail-field-results :deep(.arco-table-tr:hover .arco-table-td) { background: var(--color-fill-1); }

.copy-marker {
  padding-inline: 0;
  font-weight: var(--mt-ds-weight-body);
}

.field-marker {
  overflow-wrap: anywhere;
  user-select: text;
}
</style>
