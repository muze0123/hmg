import { createApprovalFlowExamples, approvalExampleEvents, approvalExampleNames } from '../../../shared/approvalFlowExamples';
import type { ApprovalFlow } from '../../../shared/approvalFlow';
import { ref } from 'vue';
import { syncTechnicalSections, technicalTasks } from '../../technical/data/technical';
import { MOCK_CURRENT_USER, people } from '../../projects/data/projects';
import type { CertificateEntry } from '../../certificates/data/certificates';

export const LIBRARY_STATUSES = ['submitting', 'reviewing', 'completed', 'rejected', 'withdrawn'] as const;
export type LibraryStatus = typeof LIBRARY_STATUSES[number];
export const LIBRARY_EVENT_ACTIONS = ['create', 'draft', 'submit', 'approve', 'reject', 'withdraw', 'import'] as const;
export interface LibraryEvent {
  id: string;
  action: typeof LIBRARY_EVENT_ACTIONS[number];
  actor: string;
  time: string;
  comment?: string;
}
export interface LibraryEntry extends CertificateEntry {
  /** Multiple PDF attachments; legacy file remains readable for existing records. */
  files?: File[];
  name?: string;
  regulationName?: string;
}

export interface LibraryRecord {
  approvalFlow?: ApprovalFlow;
  id: string;
  name: string;
  project: string;
  status: LibraryStatus;
  /** 提交人 / 审批人（人名口径）：审批中行的可撤回、可审批操作按当前用户身份判定（2026-12-17 裁决）。 */
  submitter: string;
  reviewer: string;
  entries: LibraryEntry[];
  history: { reviewer: string; approved: boolean; opinion: string; time: string }[];
  events?: LibraryEvent[];
}

export function appendLibraryEvent(record: LibraryRecord, action: LibraryEvent['action'], actor: string, comment?: string) {
  record.events ??= [];
  record.events.push({
    id: crypto.randomUUID(),
    action,
    actor,
    time: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }),
    comment,
  });
}

// Preserve existing approval history when rendering records created before event tracking.
// 同一审批动作双源（events + history）时按「动作+经办人+时间」去重：confirmApproval 会同时写
// events（含审批意见）与 history（审批历史数据源），合并时间线时以 events 为准，避免重复事件。
export function libraryTimeline(record: LibraryRecord): LibraryEvent[] {
  const events = [...(record.events ?? [])];
  const eventKeys = new Set(events.map(event => `${event.action}::${event.actor}::${event.time}`));
  const approvals = record.history
    .filter(history => !eventKeys.has(`${history.approved ? 'approve' : 'reject'}::${history.reviewer}::${history.time}`))
    .map((event, index): LibraryEvent => ({
      id: `approval-${index}`,
      action: event.approved ? 'approve' : 'reject',
      actor: event.reviewer,
      time: event.time,
      comment: event.opinion,
    }));
  return [...events, ...approvals].sort((a, b) => a.time.localeCompare(b.time));
}

// Independent library fixtures; no API or persistence contract has been established.
// Seed events follow each certificate's status and its related technical task's people and dates.
// CL-0003（已完成）附带示例 PDF 附件，供详情页「预览文件 / 下载」链路联调；接入后端后由真实附件替换。
function sampleCertificatePdf(): File | null {
  if (typeof File === 'undefined') return null;
  const pdf = '%PDF-1.4\n'
    + '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n'
    + '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>endobj\n'
    + '4 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n'
    + '5 0 obj<</Length 96>>stream\nBT /F1 24 Tf 72 770 Td (CERT-2026-003 sample certificate) Tj ET\nBT /F1 14 Tf 72 730 Td (HMG certificate library preview demo) Tj ET\nendstream\nendobj\n'
    + 'xref\n0 6\ntrailer<</Size 6/Root 1 0 R>>\nstartxref\n9\n%%EOF';
  return new File([pdf], 'CERT-2026-003.pdf', { type: 'application/pdf' });
}
// 证书库种子依赖技术资料执行记录（项目/法规/关联链接）；深链或刷新直接进入本页时技术资料种子
// 尚未由工作台同步，这里显式同步一次（幂等），避免列表与关联法规为空。
try { syncTechnicalSections(); } catch { /* 种子失败时仍按当前数据渲染空态 */ }
const personName = (value: string) => value === MOCK_CURRENT_USER.accountId ? MOCK_CURRENT_USER.name : value === 'section-executor' ? people[0]! : value === 'section-reviewer' ? people[1]! : value;
export const libraryRecords = ref<LibraryRecord[]>(technicalTasks.slice(0, 16).map((task, index) => {
  const status = LIBRARY_STATUSES[index % LIBRARY_STATUSES.length]!;
  const submitter = personName(task.owner) || MOCK_CURRENT_USER.name;
  const reviewer = MOCK_CURRENT_USER.name;
  const events: LibraryEvent[] = [
    { id: 'created', action: 'create', actor: submitter, time: task.createdAt },
    { id: 'draft', action: 'draft', actor: submitter, time: '2026-11-02 09:00:00' },
  ];
  if (status !== 'submitting') {
    events.push({ id: 'submitted', action: 'submit', actor: submitter, time: '2026-11-02 10:00:00' });
  }
  if (status === 'withdrawn') {
    events.push({ id: 'withdrawn', action: 'withdraw', actor: submitter, time: '2026-11-03 09:00:00' });
  }
  const history = status === 'completed' || status === 'rejected'
    ? [{ reviewer, approved: status === 'completed', opinion: '', time: '2026-11-03 10:00:00' }]
    : [];
  return {
    id: `CL-${String(index + 1).padStart(4, '0')}`,
    name: `CERT-2026-${String(index + 1).padStart(3, '0')}`,
    project: task.project,
    status,
    submitter,
    reviewer,
    entries: [{ regulation: task.regulation, regulationName: ['车辆排放标准', '整车安全要求', '车辆电磁兼容要求', '车辆制动性能要求'][index % 4], number: `CERT-2026-${String(index + 1).padStart(3, '0')}`, issuer: '中汽研', agency: 'TÜV', issued: '2026-01-10', expires: '2029-01-09', file: index === 2 ? sampleCertificatePdf() : null }],
    events,
    history,
  };
}));

// Explicit local acceptance records, separate from ordinary certificate task records.
if(import.meta.env.VITE_HMG_WORKFLOW_ENABLED !== 'true') {
 const source=libraryRecords.value[0];
 if(source)createApprovalFlowExamples({ id: MOCK_CURRENT_USER.accountId, name: MOCK_CURRENT_USER.name }).forEach((example,index)=>{
  const row=JSON.parse(JSON.stringify(source)) as LibraryRecord;
  row.id=`CERT-FLOW-${example.key}`;row.name=`证书${approvalExampleNames[index]}`;
  row.entries=row.entries.map((entry,n)=>({...entry,name:row.name,number:`FLOW-${index+1}-${n+1}`,files:[],file:null}));
  row.approvalFlow=structuredClone(example.flow);row.status=example.status==='active'?'reviewing':example.status==='approved'?'completed':example.status;
  row.submitter=MOCK_CURRENT_USER.name;row.reviewer=MOCK_CURRENT_USER.name;row.history=[];row.events=approvalExampleEvents(example.flow).map((event,n)=>({id:`${row.id}-event-${n}`,action:event.action,actor:event.actor,time:event.time,comment:event.opinion}));
  libraryRecords.value.push(row);
 });
}
