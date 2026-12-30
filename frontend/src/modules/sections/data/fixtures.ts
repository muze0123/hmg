import { PENDING_EXECUTION_EXAMPLES, pendingExampleTypes, pendingCertificateTemplateId } from '../../task-execution/data/pendingExamples';
import { SUBMISSION_EXAMPLES } from '../../task-execution/data/submissionExamples';
import type { Item, SectionEntry } from './items';
import { fixtureRegulationScope } from '../../projects/data/regulationCatalog';
import { fixtureRegulationTemplateId } from '../../templates/data/regulationMatching';

// Shared, deterministic fixture inputs: both owning task data and section data read these.
// This file must not import either module's runtime state.
/** 审批中演示行身份：submitter=仅当前用户为执行人（详情/撤回）；reviewer=仅当前用户为审批人（详情/审批）；
 *  both=执行人=审批人=当前用户（三键）；rotate=同一分项的多条子项分别落 submitter/reviewer，便于单分项覆盖三态。 */
type ReviewIdentity = 'submitter' | 'reviewer' | 'both' | 'rotate';
/** Deterministic workflow examples with approved upstream records in the same main task. */
export const downstreamScenarios = [
  { project: 'PROJ-0045', name: 'M1 测试记录待提交任务', type: 'test', status: 'submitting' },
  { project: 'PROJ-0047', name: 'M1 测试记录进行中任务', type: 'test', status: 'active' },
  { project: 'PROJ-0049', name: 'M1 报告待提交任务', type: 'report', status: 'submitting' },
  { project: 'PROJ-0051', name: 'M1 报告进行中任务', type: 'report', status: 'active' },
  { project: 'PROJ-0053', name: 'M1 证书待提交任务', type: 'certificate', status: 'submitting' },
  { project: 'PROJ-0055', name: 'M1 证书进行中任务', type: 'certificate', status: 'active' },
  { project: 'PROJ-0058', name: 'M1 技术资料审批任务', type: 'technical', status: 'reviewing' },
  { project: 'PROJ-0060', name: 'M1 测试记录审批任务', type: 'test', status: 'reviewing' },
  { project: 'PROJ-0062', name: 'M1 报告审批任务', type: 'report', status: 'reviewing' },
  { project: 'PROJ-0064', name: 'M1 证书审批任务', type: 'certificate', status: 'reviewing' },
  { project: 'PROJ-0065', name: 'M1 技术资料双身份审批任务', type: 'technical', status: 'reviewing' },
  { project: 'PROJ-0067', name: 'M1 报告双身份审批任务', type: 'report', status: 'reviewing' },
  { project: 'PROJ-0069', name: 'M1 证书双身份审批任务', type: 'certificate', status: 'reviewing' },
  { project: 'PROJ-0071', name: 'M1 测试记录双身份审批任务', type: 'test', status: 'reviewing' },
  { project: 'PROJ-0073', name: 'M1 技术资料作废任务', type: 'technical', status: 'voided' },
  { project: 'PROJ-0075', name: 'M1 测试记录作废任务', type: 'test', status: 'voided' },
  { project: 'PROJ-0077', name: 'M1 报告作废任务', type: 'report', status: 'voided' },
  { project: 'PROJ-0079', name: 'M1 证书作废任务', type: 'certificate', status: 'voided' },
  { project: 'PROJ-0082', name: 'M1 多法规协同认证任务', type: 'certificate', status: 'pending' },
  { project: 'PROJ-0083', name: '三法规报告合并填写任务', type: 'report', status: 'active' },
  ...SUBMISSION_EXAMPLES.map(row=>({project:row.project,name:row.name,type:row.type,status:'submitting' as const})),
] as const;
export function scenarioTypes(type: 'technical' | 'test' | 'report' | 'certificate'): Item['type'][] {
  const types: Item['type'][] = ['vehicle', 'technical', 'test', 'report', 'certificate'];
  return types.slice(0, types.indexOf(type) + 1);
}
type SectionSeed = Pick<Item, 'id' | 'project' | 'type' | 'status' | 'law' | 'start' | 'end' | 'actual' | 'executor' | 'reviewer' | 'entries' | 'executionSubmitted' | 'returnedFromReview' | 'demoTaskStatus' | 'externalReviewConfigured' | 'externalReview' | 'externalReviewEmail'> & { /** 演示：子项（执行记录）审批中，分项进行中。 */ childReviewPending?: boolean };
const definitions: { project: string; type: Item['type']; status: Item['status']; law: string; returnedFromReview?: boolean; /** 演示：子项（执行记录）审批中，分项状态进行中（三级状态机聚合正确性的演练数据）。 */ childReviewPending?: boolean; /** 演示：审批中分项/执行记录的身份组合，覆盖 详情撤回 / 详情审批 / 三键。 */ reviewIdentity?: ReviewIdentity; /** 演示：生成指定初始状态的技术资料 / 测试记录执行记录（待处理 / 待提交草稿 / 进行中 / 已驳回 / 已撤回），用于覆盖列表状态与【执行】【编辑】入口。 */ demoTaskStatus?: 'pending' | 'submitting' | 'active' | 'rejected' | 'withdrawn' }[] = [
  // 2026-12-17 用户裁决（三级状态机 + 审批演练数据）：
  // 分项状态只由子项（执行记录）是否全部审批通过决定——未全通过恒为「进行中」，全通过才升「审批中」。
  // 各审批中示例使用独立主任务，引用的前置分项与执行记录均已审批通过。
  // 当前分项保持进行中，子项全部通过后才推进分项审批，身份覆盖仅提交人、仅审批人及双身份。
  { project: 'PROJ-0058', type: 'technical', status: 'active', childReviewPending: true, reviewIdentity: 'rotate', law: 'GB-2024-002' },
  { project: 'PROJ-0060', type: 'test', status: 'active', childReviewPending: true, reviewIdentity: 'rotate', law: 'GB-2024-002' },
  { project: 'PROJ-0009', type: 'technical', status: 'active', law: 'GB-2024-002' },
  { project: 'PROJ-0062', type: 'report', status: 'active', childReviewPending: true, reviewIdentity: 'rotate', law: 'GB-2024-002' },
  { project: 'PROJ-0010', type: 'technical', status: 'pending', law: '' },
  { project: 'PROJ-0010', type: 'test', status: 'pending', law: '' },
  { project: 'PROJ-0010', type: 'certificate', status: 'pending', law: '' },
  { project: 'PROJ-0010', type: 'report', status: 'pending', law: '' },
  { project: 'PROJ-0015', type: 'certificate', status: 'reviewing', law: 'EU-2024-002' },
  { project: 'PROJ-0016', type: 'technical', status: 'completed', law: 'EU-2024-003' },
  // 待处理分项示例：仅展示执行配置入口，尚未提交、不下发子项，详情页子任务区为空态。
  { project: 'PROJ-0016', type: 'certificate', status: 'pending', law: '' },
  // 2026-12-16 用户裁决：分项任务撤回后状态更新为进行中（返工）——分项层不再有持久 withdrawn。
  // 原 withdrawn 演示行改为撤回返工态（active + returnedFromReview），行操作显示「编辑」。
  { project: 'PROJ-0014', type: 'report', status: 'active', returnedFromReview: true, law: 'EU-2024-002' },
  { project: 'PROJ-0014', type: 'technical', status: 'rejected', law: 'EU-2024-003' },
  { project: 'PROJ-0003', type: 'test', status: 'voided', law: 'GB-2024-003' },
  { project: 'PROJ-0069', type: 'certificate', status: 'active', childReviewPending: true, reviewIdentity: 'both', law: 'GB-2024-003' },
  { project: 'PROJ-0067', type: 'report', status: 'active', childReviewPending: true, reviewIdentity: 'both', law: 'GB-2024-003' },
  { project: 'PROJ-0003', type: 'vehicle', status: 'active', law: '' },
  { project: 'PROJ-0065', type: 'technical', status: 'active', childReviewPending: true, reviewIdentity: 'both', law: 'GB-2024-003' },
  // Completed parent: every selected subtask has an explicit linked completion record.
  { project: 'PROJ-0005', type: 'vehicle', status: 'completed', law: '' },
  { project: 'PROJ-0005', type: 'technical', status: 'completed', law: 'GB-2024-001' },
  { project: 'PROJ-0005', type: 'test', status: 'completed', law: 'GB-2024-001' },
  { project: 'PROJ-0005', type: 'certificate', status: 'completed', law: 'GB-2024-001' },
  { project: 'PROJ-0005', type: 'report', status: 'completed', law: 'GB-2024-001' },
  // 2026-12-17 审批中示例补充（当前用户=审批人）：证书/测试记录各新增在审分项，
  // 覆盖任务执行二级模块的「审批中」数据与待处理 tab 的待审批项。
  { project: 'PROJ-0064', type: 'certificate', status: 'active', childReviewPending: true, reviewIdentity: 'rotate', law: 'EU-2024-002' },
  { project: 'PROJ-0071', type: 'test', status: 'active', childReviewPending: true, reviewIdentity: 'both', law: 'GB-2024-001' },
  // 2026-12-17 审批闭环补全：分项级「审批中」且审批人=当前用户的演示行。子项全部审批通过
  // （seedSection 按 reviewing 置 entries.approval='completed'），符合「全通过才审批中」的三级状态机
  // 口径；为分项管理列表【审批】入口、待处理 tab 需审批项与分项审批详情页三键提供稳定可达链路。
  // 分项管理审批中三种身份示例中的「仅审批人」：执行人=张三（section-executor），审批人=当前用户（demo-wang），
  // 行操作为【详情】【审批】；与 ITEM-03（仅执行人→撤回）、PROJ-0004 证书分项（同一人→三键）共同覆盖三种组合。
  { project: 'PROJ-0009', type: 'report', status: 'reviewing', reviewIdentity: 'reviewer', law: 'GB-2024-001' },
  // 2026-12-17 技术资料收尾裁决（补齐状态演示种子）：执行记录默认由分项条目派生，仅能覆盖审批中/进行中/已驳回/已完成；
  // 此处为分项补充 demoTaskStatus，生成「待处理」「待提交（草稿）」「已撤回」三类技术资料执行记录，覆盖列表状态标签与
  // 【执行】【编辑】入口。分项状态按演示场景保持待处理 / 已撤回，执行记录不反写分项（见 syncTechnicalApproval 草稿保护）。
  // 2026-12-18 数据修正：子项执行记录只有在分项执行提交后才下发，因此承载「待处理 / 待提交子项」
  // 演示的分项本身必须为「进行中」（已提交）；待处理分项只保留未下发的配置入口，不生成子项记录。
  { project: 'PROJ-0012', type: 'technical', status: 'active', law: '', demoTaskStatus: 'pending' },
  { project: 'PROJ-0013', type: 'technical', status: 'active', law: '', demoTaskStatus: 'submitting' },
  { project: 'PROJ-0010', type: 'technical', status: 'withdrawn', law: '', demoTaskStatus: 'withdrawn' },
  // 2026-12-17 测试记录状态补全（用户裁决·补全各状态示例）：在无测试记录分项的项目补演示种子，
  // 生成「待处理 / 待提交草稿 / 进行中 / 已驳回 / 已撤回」测试记录，与既有审批中 / 已完成 / 已作废共同覆盖全部八态。
  { project: 'PROJ-0012', type: 'test', status: 'active', law: '', demoTaskStatus: 'pending' },
  { project: 'PROJ-0045', type: 'test', status: 'active', law: '', demoTaskStatus: 'submitting' },
  { project: 'PROJ-0047', type: 'test', status: 'active', law: '', demoTaskStatus: 'active' },
  { project: 'PROJ-0010', type: 'test', status: 'rejected', law: '', demoTaskStatus: 'rejected' },
  { project: 'PROJ-0002', type: 'test', status: 'withdrawn', law: '', demoTaskStatus: 'withdrawn' },
  // Saved section-configuration drafts: not submitted and no execution children are generated.
  { project: 'PROJ-0012', type: 'report', status: 'submitting', law: '' },
  { project: 'PROJ-0012', type: 'certificate', status: 'submitting', law: '' },
  { project: 'PROJ-0013', type: 'report', status: 'submitting', law: '' },
  // One linked workflow: approved vehicle configuration, issued downstream tasks awaiting execution.
  { project: 'PROJ-0041', type: 'vehicle', status: 'completed', law: '' },
  { project: 'PROJ-0041', type: 'technical', status: 'active', law: '', demoTaskStatus: 'pending' },
  { project: 'PROJ-0041', type: 'test', status: 'active', law: '', demoTaskStatus: 'pending' },
  { project: 'PROJ-0041', type: 'report', status: 'active', law: '', demoTaskStatus: 'pending' },
  { project: 'PROJ-0041', type: 'certificate', status: 'active', law: '', demoTaskStatus: 'pending' },
  // The saved GB-2024-001 technical draft requires an approved vehicle source.
  { project: 'PROJ-0013', type: 'vehicle', status: 'completed', law: '' },
  // 2026-12-21 补充（用户裁决：已驳回归入「待处理的」）：报告 / 证书驳回演示种子
  // （执行人=当前用户 demo-wang），覆盖五类执行模块的【详情】【编辑】返工待办链路。
  { project: 'PROJ-0009', type: 'report', status: 'rejected', law: 'GB-2024-002', demoTaskStatus: 'rejected' },
  { project: 'PROJ-0010', type: 'certificate', status: 'rejected', law: 'EU-2023-011', demoTaskStatus: 'rejected' },
  // In-progress technical execution with an approved upstream vehicle configuration.
  { project: 'PROJ-0043', type: 'vehicle', status: 'completed', law: '' },
  { project: 'PROJ-0043', type: 'technical', status: 'active', law: '', demoTaskStatus: 'active' },
];
// Append only, retaining every previously authored section ID.
for (const scenario of downstreamScenarios) {
  for (const type of scenarioTypes(scenario.type)) {
    if (definitions.some(row => row.project === scenario.project && row.type === type)) continue;
    definitions.push({
      project: scenario.project,
      type,
      status: scenario.project==='PROJ-0082' && type!=='vehicle' ? 'active' : type === scenario.type ? scenario.status === 'voided' ? 'voided' : 'active' : 'completed',
      law: '',
      reviewIdentity: (['PROJ-0082','PROJ-0083'].includes(scenario.project) || SUBMISSION_EXAMPLES.some(row=>row.project===scenario.project))?'both':undefined,
      demoTaskStatus: scenario.project==='PROJ-0082' && type!=='vehicle'?'pending':type === scenario.type && scenario.status !== 'reviewing' && scenario.status !== 'voided' ? scenario.status : undefined,
      childReviewPending: type === scenario.type && scenario.status === 'reviewing',
    });
  }
}
function seedSection(definition: (typeof definitions)[number], id: string): SectionSeed {
  const code = definition.type === 'test' ? 'testing' : definition.type;
  const demo = !!definition.demoTaskStatus;
  const approved = ['reviewing', 'completed', 'rejected', 'withdrawn'].includes(definition.status);
  const configuredOnly = definition.project === 'PROJ-0003' && ['technical', 'report'].includes(definition.type);
  const regulations = fixtureRegulationScope(definition.project).regulations;
  // 演示种子每条分项只保留一条法规，避免同一演示状态重复生成多条执行记录。
  const entries: SectionEntry[] = definition.type === 'vehicle' ? [] : (demo && !['PROJ-0082','PROJ-0083'].includes(definition.project) ? regulations.slice(0, 1) : regulations).map((law, row) => ({
    id: `${id}-entry-${row + 1}`, law,
    template: definition.status === 'submitting' ? (row === 0 ? fixtureRegulationTemplateId(code, law) : '')
      : definition.status === 'pending' && !demo ? '' : fixtureRegulationTemplateId(code, law),
    externalReview: definition.type === 'technical' ? row === 0 : undefined,
    // childReviewPending 分项的子项均在「审批中」（approval 仍为 pending，等审批人裁决），
    // 不得按首行预填为 completed，否则会与执行记录的审批中状态冲突；演示种子同理保持未审批。
    approval: !demo && !configuredOnly && !['pending', 'submitting'].includes(definition.status) && !definition.childReviewPending && (approved || row === 0) ? 'completed' : 'pending',
  }));
  // 审批演示身份（2026-12-17 终版裁决）：reviewIdentity 显式指定三种组合，覆盖
  // 详情撤回（仅执行人=当前用户）/ 详情审批（仅审批人=当前用户）/ 三键（同一人）；
  // 未指定时沿用历史默认（子项在审/分项审批中审批人为当前用户）。
  const identity = reviewPeople(definition.reviewIdentity);
  return { ...definition, id, entries, law: entries.map(entry => entry.law).join('、'),
    ...(definition.project === 'PROJ-0005' && definition.type === 'technical' && {
      externalReviewConfigured: true,
      externalReview: true,
      externalReviewEmail: 'review@example.com',
    }),
    start: '2026-11-06', end: '2026-11-30', actual: definition.status === 'completed' ? '2026-11-10' : '',
    executor: identity?.executor ?? (id === 'ITEM-14' ? 'section-executor' : demo ? 'demo-wang' : childReviewPendingOwner(definition, id)),
    reviewer: identity?.reviewer ?? (id === 'ITEM-14' ? 'demo-wang' : demo ? 'section-reviewer' : demoReviewer(definition)),
    executionSubmitted: !['pending', 'submitting'].includes(definition.status) || demo,
  };
}
/** reviewIdentity → 账号 ID（分项层）/ 派生人名（执行记录层经 personName 转换）：
 *  submitter=仅当前用户为执行人；reviewer=仅当前用户为审批人；both=同一人。 */
function reviewPeople(identity?: ReviewIdentity): { executor: string; reviewer: string } | undefined {
  if (identity === 'submitter' || identity === 'rotate') return { executor: 'demo-wang', reviewer: 'section-reviewer' }; // 王建国 / 李四
  if (identity === 'reviewer') return { executor: 'section-executor', reviewer: 'demo-wang' };   // 张三 / 王建国
  if (identity === 'both') return { executor: 'demo-wang', reviewer: 'demo-wang' };             // 王建国 / 王建国
  return undefined;
}
/** childReviewPending 演示分项：执行人维持默认，审批人设为当前用户（demo-wang），保证审批入口可见。 */
const childReviewPendingOwner = (definition: (typeof definitions)[number], id: string): string => id === 'ITEM-14' ? 'section-executor' : 'demo-wang';
/** 演示分项的审批人 = 当前用户（demo-wang → 王建国）：子项在审（执行列表审批入口）或分项级审批中
 *  （分项管理列表审批入口 / 待处理 tab 需审批项 / 分项审批详情页闭环）均需【审批】可见。 */
const demoReviewer = (definition: (typeof definitions)[number]): string =>
  definition.childReviewPending || definition.status === 'reviewing' ? 'demo-wang' : 'section-reviewer';
export const sectionSeeds: SectionSeed[] = definitions.map((definition, index) => seedSection(definition, `ITEM-${String(index + 1).padStart(2, '0')}`))
  .filter(row => !['ITEM-05', 'ITEM-06', 'ITEM-07', 'ITEM-08'].includes(row.id));
export function ensureSectionSeeds(project: string, children: readonly { code: string; status: string }[]) {
  for (const child of children) {
    if (child.code === 'vehicle') continue;
    const type = (child.code === 'testing' ? 'test' : child.code) as Item['type'];
    if (sectionSeeds.some(row => row.project === project && row.type === type)) continue;
    const status = child.status as Item['status'];
    sectionSeeds.push(seedSection({ project, type, status, law: '' }, `${project}-${type}-section`));
  }
}

// Already-dispatched section configurations; only the target execution remains pending.
for (const example of PENDING_EXECUTION_EXAMPLES) {
  const law = fixtureRegulationScope(example.project).regulations[0]!;
  for (const type of pendingExampleTypes(example.type)) {
    const target = type === example.type;
    const code = type === 'test' ? 'testing' : type;
    sectionSeeds.push({
      id: `${example.project}-${type}-section`, project: example.project, type,
      status: target ? 'active' : 'completed', law,
      start: target ? '2026-11-25' : '2026-11-21', end: '2026-12-31', actual: target ? '' : '2026-11-24',
      executor: 'demo-wang', reviewer: 'section-reviewer', executionSubmitted: true,
      ...(target && type !== 'vehicle' ? { demoTaskStatus: 'pending' as const } : {}),
      entries: type === 'vehicle' ? [] : [{ id: `${example.project}-${type}-entry-1`, law,
        template: target && type === 'certificate' ? pendingCertificateTemplateId(law) : fixtureRegulationTemplateId(code,law), externalReview: type === 'technical' ? false : undefined,
        approval: target ? 'pending' : 'completed' }],
    });
  }
}
