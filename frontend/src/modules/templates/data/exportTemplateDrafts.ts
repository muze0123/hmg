import { computed, ref, toRaw, watch } from 'vue';
import { currentApiUser, request, requestFile, type Kind } from '../../../shared/api/hmg';
import type { ExportTemplateDocument, ExportTemplateEvent, ExportTemplateStatus } from './exportTemplateDocs';
import { MOCK_CURRENT_USER } from '../../projects/data/projects';
import { templateRecords } from './templates';
import { fixtureRegulationTemplateId } from './regulationMatching';
import { readLocalExportTemplateChanges, saveLocalExportTemplateChange } from './localExportTemplateStorage';

export interface ExportTemplateDraft extends Omit<ExportTemplateDocument, 'versionId' | 'regulation'> {
  regulation: string;
  versionKey: string;
  file?: File;
  markers?: string[];
  preset?: boolean;
}

export const exportTemplatesConnected = import.meta.env.VITE_HMG_API_ENABLED === 'true';
const localAccount = MOCK_CURRENT_USER.name;
const localReviewers = ['李伟', '王芳', '赵磊'];
export const exportTemplateActor = computed(() => exportTemplatesConnected ? currentApiUser.value : MOCK_CURRENT_USER.name);
export type ExportTemplateAction = 'withdraw' | 'approve' | 'reject' | 'delete';

export function exportTemplateRegulation(kind: Kind, regulation?: string | null) {
  return kind === 'VEHICLE' ? '' : regulation ?? '';
}

export function fromExportTemplateDocument(record: ExportTemplateDocument): ExportTemplateDraft {
  const { versionId, ...rest } = record;
  return { ...rest, submitter: [...record.history].reverse().find(event => event.action === 'submit')?.actor ?? record.createdBy, versionKey: versionId, regulation: exportTemplateRegulation(record.kind, record.regulation) };
}

const presetSources = [
  ['VEHICLE', 'TPL-1-1', '车型基础配置参数表', 'DRAFT', localAccount, null],
  ['TECHNICAL', 'TPL-2-3', '车辆技术参数表', 'COMPLETED', localAccount, '李伟'],
  ['TESTING', 'TPL-3-3', '测试记录导出模版', 'REVIEWING', localAccount, '王芳'],
  ['REPORT', 'TPL-4-4', '检测报告导出模版', 'REVIEWING', '王芳', localAccount],
  // 2026-12-17 终版裁决：提交人=审批人=当前用户 → 详情/撤回/审批三键同显。
  ['TECHNICAL', 'TPL-2-3', '整车技术参数归档导出模版', 'REVIEWING', localAccount, localAccount],
  ['CERTIFICATE', 'TPL-5-5', '零部件证书归档模版', 'REJECTED', localAccount, '李伟'],
  ['VEHICLE', 'TPL-1-1', '乘用车配置汇总表', 'WITHDRAWN', localAccount, '赵磊'],
  ['CERTIFICATE', fixtureRegulationTemplateId('certificate', 'GB-2024-001'), '证书任务认证范围导出模版', 'COMPLETED', localAccount, '李伟'],
  ['VEHICLE', 'TPL-1-3', '乘用车量产配置参数导出模版', 'COMPLETED', localAccount, '李伟'],
  ['VEHICLE', 'TPL-1-7', '乘用车变更配置参数导出模版', 'COMPLETED', localAccount, '王芳'],
  ['VEHICLE', 'TPL-1-3', '车型配置归档汇总导出模版', 'COMPLETED', localAccount, '赵磊'],
] as const satisfies readonly (readonly [Kind, string, string, ExportTemplateStatus, string, string | null])[];

const presets = presetSources.flatMap<ExportTemplateDraft>(([kind, id, name, status, createdBy, reviewer], index) => {
  const version = templateRecords.value.find(record => record.id === id);
  if (!version) return [];
  const field = version.entries.find(entry => kind === 'TECHNICAL' && entry.id.endsWith('-mass'))
    ?? version.entries.find(entry => entry.format === 'text' || entry.format === 'number');
  if (!field) return [];
  const createdAt = new Date(Date.UTC(2026, 10, 21 + index, 2)).toISOString();
  const updatedAt = new Date(Date.UTC(2026, 10, 22 + index, 6)).toISOString();
  const statusEvent = { DRAFT: 'draft', REVIEWING: 'submit', COMPLETED: 'approve', REJECTED: 'reject', WITHDRAWN: 'withdraw' } as const;
  const opinion = status === 'REJECTED' ? '请核对证书字段后重新提交。' : null;
  const updatedBy = status === 'COMPLETED' || status === 'REJECTED' ? reviewer : createdBy;
  const history: ExportTemplateEvent[] = [{ action: 'draft', actor: createdBy, time: createdAt }];
  if (status !== 'DRAFT') {
    history.push({ action: 'submit', actor: createdBy, time: status === 'REVIEWING' ? updatedAt : createdAt });
    if (status !== 'REVIEWING') history.push({ action: statusEvent[status], actor: updatedBy, time: updatedAt, opinion });
  }
  return [{
    id: `preset-${index + 1}`,
    kind,
    name,
    status,
    reviewer,
    submitter: createdBy,
    opinion,
    createdBy,
    updatedBy,
    createdAt,
    updatedAt,
    history,
    regulation: exportTemplateRegulation(kind, version.regulation),
    versionKey: JSON.stringify([version.id, version.version]),
    versionName: version.name,
    revision: version.version,
    fileName: `${name}.docx`,
    markers: [`{{${field.id}}}`],
    preset: true,
  }];
});

export const exportTemplateDrafts = ref<ExportTemplateDraft[]>(exportTemplatesConnected ? [] : presets);

if (exportTemplatesConnected) {
  watch(currentApiUser, () => { exportTemplateDrafts.value = []; }, { flush: 'sync' });
}

export async function loadExportTemplates() {
  if (!exportTemplatesConnected) {
    const changes = new Map((await readLocalExportTemplateChanges()).map(({ id, draft }) => [id, draft]));
    exportTemplateDrafts.value = [
      ...presets.filter(record => !changes.has(record.id)),
      ...Array.from(changes.values()).filter((record): record is ExportTemplateDraft => record !== null),
    ];
    return;
  }
  const user = currentApiUser.value;
  if (!user) return;
  const documents = await request<ExportTemplateDocument[]>('/export-templates');
  if (user === currentApiUser.value) exportTemplateDrafts.value = documents.map(fromExportTemplateDocument);
}

export async function listExportTemplateReviewers() {
  return exportTemplatesConnected ? request<string[]>('/export-templates/reviewers') : localReviewers;
}

export function canEditExportTemplate(record: ExportTemplateDraft) {
  return record.createdBy === exportTemplateActor.value && ['DRAFT', 'REJECTED', 'WITHDRAWN'].includes(record.status);
}

export function canReviewExportTemplate(record: ExportTemplateDraft) {
  return record.status === 'REVIEWING' && record.reviewer === exportTemplateActor.value;
}

export function canWithdrawExportTemplate(record: ExportTemplateDraft) {
  return record.status === 'REVIEWING' && (record.submitter ?? [...record.history].reverse().find(event => event.action === 'submit')?.actor ?? record.createdBy) === exportTemplateActor.value;
}

export function canDeleteExportTemplate(record: ExportTemplateDraft) {
  return record.createdBy === null || record.createdBy === exportTemplateActor.value || canReviewExportTemplate(record);
}

export function duplicateExportTemplateName(name: string, id?: string) {
  const key = name.trim().toLowerCase();
  return exportTemplateDrafts.value.some(record => record.id !== id && record.name.trim().toLowerCase() === key);
}

export async function upsertExportTemplate(record: ExportTemplateDraft) {
  if (!exportTemplatesConnected) {
    await saveLocalExportTemplateChange(record.id, {
      ...toRaw(record),
      markers: record.markers?.slice(),
      history: record.history.map(event => ({ ...event })),
    });
  }
  const index = exportTemplateDrafts.value.findIndex(item => item.id === record.id);
  if (index === -1) exportTemplateDrafts.value.unshift(record);
  else exportTemplateDrafts.value.splice(index, 1, record);
}

export async function changeExportTemplate(record: ExportTemplateDraft, action: ExportTemplateAction, opinion = '') {
  const allowed = action === 'delete' ? canDeleteExportTemplate(record)
    : action === 'withdraw' ? canWithdrawExportTemplate(record) : canReviewExportTemplate(record);
  if (!allowed) throw new Error('Action unavailable');
  const path = `/export-templates/${encodeURIComponent(record.id)}`;
  if (action === 'delete') {
    if (exportTemplatesConnected) await request(path, undefined, 'DELETE');
    else await saveLocalExportTemplateChange(record.id, null);
    exportTemplateDrafts.value = exportTemplateDrafts.value.filter(item => item.id !== record.id);
    return;
  }
  if (exportTemplatesConnected) {
    await upsertExportTemplate(fromExportTemplateDocument(await request<ExportTemplateDocument>(`${path}/actions`, { action, opinion }, 'POST')));
    return;
  }
  const now = new Date().toISOString();
  await upsertExportTemplate({
    ...record,
    status: action === 'withdraw' ? 'WITHDRAWN' : action === 'approve' ? 'COMPLETED' : 'REJECTED',
    opinion,
    updatedBy: exportTemplateActor.value,
    updatedAt: now,
    history: [...record.history, { action, actor: exportTemplateActor.value, time: now, opinion }],
  });
}

export async function exportTemplateFile(record: ExportTemplateDraft): Promise<File | undefined> {
  if (!record.fileName) return;
  if (record.file) return record.file;
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (exportTemplatesConnected) {
    const blob = await requestFile(`/export-templates/${encodeURIComponent(record.id)}/document`);
    return new File([blob], record.fileName, { type: mime });
  }
  if (!record.preset) return;
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${record.markers?.[0] ?? ''}</w:t></w:r></w:p></w:body></w:document>`);
  return new File([await zip.generateAsync({ type: 'blob' })], record.fileName, { type: mime });
}

/** A copy is an independent draft with its own identity and approval history. */
export async function copyExportTemplate(source: ExportTemplateDraft) {
  if (exportTemplatesConnected) {
    const form = new FormData();
    form.set('name', `${Array.from(source.name).slice(0,95).join('')}（副本${Date.now()}）`);
    form.set('versionId', source.versionKey);
    form.set('submit', 'false');
    if (source.reviewer) form.set('reviewer', source.reviewer);
    const file = await exportTemplateFile(source);
    if (file) form.set('document', file);
    const copy = fromExportTemplateDocument(await request<ExportTemplateDocument>('/export-templates', form, 'POST'));
    await upsertExportTemplate(copy);
    return copy;
  }
  const actor = exportTemplateActor.value;
  const now = new Date().toISOString();
  const copied: ExportTemplateDraft = { ...toRaw(source), id: crypto.randomUUID(), name: `${Array.from(source.name).slice(0,95).join('')}（副本${Date.now()}）`, status: 'DRAFT', submitter: actor, createdBy: actor, updatedBy: actor, createdAt: now, updatedAt: now, opinion: null, history: [{action:'draft',actor,time:now}] };
  await upsertExportTemplate(copied);
  return copied;
}
