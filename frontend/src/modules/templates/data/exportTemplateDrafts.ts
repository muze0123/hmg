import { createApprovalFlowExamples, updateExampleApprover, approvalExampleEvents, approvalExampleNames } from '../../../shared/approvalFlowExamples';
import { computed, ref, toRaw, watch } from 'vue';
import { currentApiUser, request, requestFile, type Kind } from '../../../shared/api/hmg';
import { exportTemplateStatuses, type ExportTemplateDocument, type ExportTemplateEvent, type ExportTemplateStatus } from './exportTemplateDocs';
import { MOCK_CURRENT_USER } from '../../projects/data/projects';
import { completedFilingExamples, templateRecords, type TemplateRecord } from './templates';
import { fixtureRegulationTemplateId } from './regulationMatching';
import { readLocalExportTemplateChanges, saveLocalExportTemplateChange } from './localExportTemplateStorage';

export interface ExportTemplateDraft extends Omit<ExportTemplateDocument, 'versionId' | 'regulation'> {
  regulation: string;
  versionKey: string;
  file?: File;
  markers?: string[];
  preset?: boolean;
}

export const exportTemplatesConnected = (import.meta.env.VITE_HMG_API_ENABLED === 'true' || import.meta.env.VITE_HMG_WORKFLOW_ENABLED === 'true');
const localAccount = MOCK_CURRENT_USER.name;
const localReviewers = [localAccount, '李伟', '王芳', '赵磊'];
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
  ['VEHICLE', 'TPL-1-1', '车型基础配置参数表', 'DRAFT', localAccount],
  ['TECHNICAL', 'TPL-2-3', '车辆技术参数表', 'COMPLETED', localAccount],
  ['TESTING', 'TPL-3-3', '测试记录导出模版', 'REVIEWING', localAccount],
  ['REPORT', 'TPL-4-3', '检测报告导出模版', 'REVIEWING', '王芳'],
  ['TECHNICAL', 'TPL-2-3', '整车技术参数归档导出模版', 'REVIEWING', localAccount],
  ['CERTIFICATE', 'TPL-5-5', '零部件证书归档模版', 'REJECTED', localAccount],
  ['VEHICLE', 'TPL-1-1', '乘用车配置汇总表', 'WITHDRAWN', localAccount],
  ['CERTIFICATE', fixtureRegulationTemplateId('certificate', 'GB-2024-001'), '证书任务认证范围导出模版', 'COMPLETED', localAccount],
  ['VEHICLE', 'TPL-1-3', '乘用车量产配置参数导出模版', 'COMPLETED', localAccount],
  ['VEHICLE', 'TPL-1-7', '乘用车变更配置参数导出模版', 'COMPLETED', localAccount],
  ['VEHICLE', 'TPL-1-3', '车型配置归档汇总导出模版', 'COMPLETED', localAccount],
  ['TECHNICAL', fixtureRegulationTemplateId('technical', 'GB-2024-001'), '技术资料外部审核导出模版', 'COMPLETED', localAccount],
] as const satisfies readonly (readonly [Kind, string, string, ExportTemplateStatus, string])[];

const presetInputs: {id:string; kind:Kind; name:string; status:ExportTemplateStatus; createdBy:string; version?:TemplateRecord}[] = [
  ...presetSources.map(([kind, templateId, name, status, createdBy], index) => ({
    id: `preset-${index + 1}`, kind, name, status, createdBy,
    version: templateRecords.value.find(record => record.id === templateId),
  })),
  ...completedFilingExamples.map(version => ({
    id: `EXPORT-${version.id}`, kind: version.type.toUpperCase() as Kind,
    name: version.name.replace(/填写模版$/, '导出模版'),
    status: 'COMPLETED' as const, createdBy: localAccount, version,
  })),
];
if (!exportTemplatesConnected) {
  for (const kind of ['VEHICLE','TECHNICAL','TESTING','REPORT','CERTIFICATE'] as const) {
    const sources=completedFilingExamples.filter(row=>row.type===kind.toLowerCase());
    for(const status of exportTemplateStatuses) for(let i=0;i<50;i++) {
      const version=sources[i%sources.length];
      if (!version) continue;
      const id='EXPORT-P-'+kind+'-'+status+'-'+i;
      const name=version.name.replace(/填写模版$/, '导出模版')+' '+(exportTemplateStatuses.indexOf(status)+1)+'-'+String(i+1).padStart(2,'0');
      presetInputs.push({id,kind,name,status,version,createdBy:localAccount});
    }
  }
}
const presets = presetInputs.flatMap<ExportTemplateDraft>(({ id, kind, name, status, createdBy, version }, index) => {
  const reviewer = localAccount;
  if (!version) return [];
  const field = version.entries.find(entry => kind === 'TECHNICAL' && (entry.fieldIdentifier ?? entry.id).endsWith('-mass'))
    ?? version.entries.find(entry => entry.format === 'text' || entry.format === 'number');
  if (!field) return [];
  const createdAt = new Date(Date.UTC(2026, 10, 21, 2, index)).toISOString();
  const updatedAt = new Date(Date.UTC(2026, 10, 22, 6, index)).toISOString();
  const statusEvent = { DRAFT: 'draft', REVIEWING: 'submit', COMPLETED: 'approve', REJECTED: 'reject', WITHDRAWN: 'withdraw' } as const;
  const opinion = status === 'REJECTED' ? '请核对证书字段后重新提交。' : null;
  const updatedBy = status === 'COMPLETED' || status === 'REJECTED' ? reviewer : createdBy;
  const history: ExportTemplateEvent[] = [{ action: 'draft', actor: createdBy, time: createdAt }];
  if (status !== 'DRAFT') {
    history.push({ action: 'submit', actor: createdBy, time: status === 'REVIEWING' ? updatedAt : createdAt });
    if (status !== 'REVIEWING') history.push({ action: statusEvent[status], actor: updatedBy, time: updatedAt, opinion });
  }
  return [{
    id,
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

if(!exportTemplatesConnected && import.meta.env.VITE_HMG_WORKFLOW_ENABLED !== 'true') {
 const source=presets.find(row=>row.kind==='VEHICLE' && row.status==='COMPLETED')!;
 createApprovalFlowExamples({ id: MOCK_CURRENT_USER.accountId, name: MOCK_CURRENT_USER.name }).forEach((example,index)=>presets.push({...source,id:`EXPORT-FLOW-${example.key}`,name:`文档导出${approvalExampleNames[index]}模版`,approvalFlow:structuredClone(example.flow),status:example.status==='active'?'REVIEWING':example.status==='approved'?'COMPLETED':example.status.toUpperCase() as ExportTemplateDraft['status'],submitter:localAccount,reviewer:localAccount,history:approvalExampleEvents(example.flow),createdAt:example.flow.rounds[0]!.submittedAt,updatedAt:example.flow.rounds.at(-1)!.endedAt??example.flow.rounds.at(-1)!.submittedAt}));
}

export const exportTemplateDrafts = ref<ExportTemplateDraft[]>(exportTemplatesConnected ? [] : presets);

if (exportTemplatesConnected) {
  watch(currentApiUser, () => { exportTemplateDrafts.value = []; }, { flush: 'sync' });
}

export async function loadExportTemplates() {
  if (!exportTemplatesConnected) {
    const changes = new Map((await readLocalExportTemplateChanges()).map(({ id, draft }) => [id, draft]));
    if (!localStorage.getItem('hmg-export-reviewer-migration-v1')) {
      const presetIds = new Set(presets.map(row => row.id));
      for (const [id, draft] of changes) {
        if (!draft || !presetIds.has(id)) continue;
        draft.reviewer = localAccount;
        if (draft.id.startsWith('EXPORT-FLOW-')) draft.submitter = localAccount;
        if (updateExampleApprover(draft.approvalFlow, { id: MOCK_CURRENT_USER.accountId, name: localAccount })) {
          draft.history = approvalExampleEvents(draft.approvalFlow!);
        }
        await saveLocalExportTemplateChange(id, draft);
      }
      localStorage.setItem('hmg-export-reviewer-migration-v1', '1');
    }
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
  const copied: ExportTemplateDraft = { ...toRaw(source), approvalFlow: undefined, id: crypto.randomUUID(), name: `${Array.from(source.name).slice(0,95).join('')}（副本${Date.now()}）`, status: 'DRAFT', submitter: actor, createdBy: actor, updatedBy: actor, createdAt: now, updatedAt: now, opinion: null, history: [{action:'draft',actor,time:now}] };
  await upsertExportTemplate(copied);
  return copied;
}

interface PracticeExportQuery {
  name: string; regulation?: string; filing?: string; status?: ExportTemplateStatus;
  createdBy?: string; updatedBy?: string; createdAt: string[]; updatedAt: string[];
}
export async function fillExportQuery(kind:Kind, q:PracticeExportQuery, count:number) {
  if (exportTemplatesConnected || count>=50 || q.name || !Object.values(q).some(item=>Array.isArray(item)?item.length:item)) return;
  const match=exportTemplateDrafts.value.find(row=>row.kind===kind && (!q.filing || q.filing===row.versionKey) && (!q.regulation || row.regulation===q.regulation));
  const version=templateRecords.value.find(row=>row.type===kind.toLowerCase() && row.status==='completed' && (!q.regulation || row.regulation===q.regulation));
  if (!match && (!version || q.filing)) return;
  const source=presets.find(row=>row.kind===kind && row.status===(q.status||'DRAFT') && !row.approvalFlow);
  if(!source)return;
  const created=q.createdAt?.[0] || q.updatedAt?.[0] || '2026-11-21';
  const updated=q.updatedAt?.[0] && q.updatedAt[0]>created?q.updatedAt[0]:created;
  if(q.updatedAt?.[1] && updated>q.updatedAt[1])return;
  const createdAt=new Date(created+'T09:00:00').toISOString(),updatedAt=new Date(updated+'T16:00:00').toISOString();
  const createdBy=q.createdBy||localAccount,updatedBy=q.updatedBy||createdBy;
  const additions:ExportTemplateDraft[]=[];
  for(let i=count;i<50;i++){
    const id=crypto.randomUUID(),name=source.name+' '+id.slice(0,8);
    const history=source.history.map((event,n)=>({...event,actor:n===source.history.length-1?updatedBy:createdBy,time:n===source.history.length-1?updatedAt:createdAt}));
    additions.push({...source,id,name,createdAt,updatedAt,createdBy,updatedBy,submitter:createdBy,history,fileName:name+'.docx',
      versionKey:match?.versionKey??JSON.stringify([version!.id,version!.version]),revision:match?.revision??version!.version,
      versionName:match?.versionName??version!.name,regulation:match?.regulation??version!.regulation,
      markers:match?.markers?.slice()??['{{'+version?.entries[0]?.id+'}}']});
  }
  exportTemplateDrafts.value.push(...additions);
  await Promise.all(additions.map(row=>saveLocalExportTemplateChange(row.id,row)));
}
