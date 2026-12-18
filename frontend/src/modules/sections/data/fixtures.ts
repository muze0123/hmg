import type { Item, SectionEntry } from './items';
import { fixtureRegulationScope } from '../../projects/data/regulationCatalog';
import { fixtureRegulationTemplateId } from '../../templates/data/regulationMatching';

// Shared, deterministic fixture inputs: both owning task data and section data read these.
// This file must not import either module's runtime state.
/** 审批中演示行身份：submitter=仅当前用户为执行人（详情/撤回）；reviewer=仅当前用户为审批人（详情/审批）；
 *  both=执行人=审批人=当前用户（三键）；rotate=同一分项的多条子项分别落 submitter/reviewer，便于单分项覆盖三态。 */
type ReviewIdentity = 'submitter' | 'reviewer' | 'both' | 'rotate';
type SectionSeed = Pick<Item, 'id' | 'project' | 'type' | 'status' | 'law' | 'start' | 'end' | 'actual' | 'executor' | 'reviewer' | 'entries' | 'executionSubmitted' | 'returnedFromReview' | 'demoTaskStatus'> & { /** 演示：子项（执行记录）审批中，分项进行中。 */ childReviewPending?: boolean };
const definitions: { project: string; type: Item['type']; status: Item['status']; law: string; returnedFromReview?: boolean; /** 演示：子项（执行记录）审批中，分项状态进行中（三级状态机聚合正确性的演练数据）。 */ childReviewPending?: boolean; /** 演示：审批中分项/执行记录的身份组合，覆盖 详情撤回 / 详情审批 / 三键。 */ reviewIdentity?: ReviewIdentity; /** 演示：生成指定初始状态的技术资料 / 测试记录执行记录（待处理 / 待提交草稿 / 进行中 / 已驳回 / 已撤回），用于覆盖列表状态与【执行】【编辑】入口。 */ demoTaskStatus?: 'pending' | 'submitting' | 'active' | 'rejected' | 'withdrawn' }[] = [
  // 2026-12-17 用户裁决（三级状态机 + 审批演练数据）：
  // 分项状态只由子项（执行记录）是否全部审批通过决定——未全通过恒为「进行中」，全通过才升「审批中」。
  // PROJ-0003 的证书与 PROJ-0004 的技术资料/测试记录/报告等 childReviewPending 分项，其子项均在
  // 「审批中」（审批人为当前用户），分项本身保持「进行中」；子项全部通过后由同步链自动推进分项「审批中」。
  { project: 'PROJ-0004', type: 'technical', status: 'active', childReviewPending: true, reviewIdentity: 'rotate', law: 'GB-2024-002' },
  { project: 'PROJ-0004', type: 'test', status: 'active', childReviewPending: true, reviewIdentity: 'rotate', law: 'GB-2024-002' },
  { project: 'PROJ-0009', type: 'technical', status: 'active', law: 'GB-2024-002' },
  { project: 'PROJ-0004', type: 'report', status: 'active', childReviewPending: true, reviewIdentity: 'rotate', law: 'GB-2024-002' },
  { project: 'PROJ-0010', type: 'technical', status: 'pending', law: '' },
  { project: 'PROJ-0010', type: 'test', status: 'pending', law: '' },
  { project: 'PROJ-0010', type: 'certificate', status: 'pending', law: '' },
  { project: 'PROJ-0010', type: 'report', status: 'pending', law: '' },
  { project: 'PROJ-0015', type: 'certificate', status: 'reviewing', law: 'EU-2024-002' },
  { project: 'PROJ-0016', type: 'technical', status: 'completed', law: 'EU-2024-003' },
  // 2026-12-16 用户裁决：分项任务撤回后状态更新为进行中（返工）——分项层不再有持久 withdrawn。
  // 原 withdrawn 演示行改为撤回返工态（active + returnedFromReview），行操作显示「编辑」。
  { project: 'PROJ-0014', type: 'report', status: 'active', returnedFromReview: true, law: 'EU-2024-002' },
  { project: 'PROJ-0014', type: 'technical', status: 'rejected', law: 'EU-2024-003' },
  { project: 'PROJ-0003', type: 'test', status: 'voided', law: 'GB-2024-003' },
  { project: 'PROJ-0003', type: 'certificate', status: 'active', childReviewPending: true, reviewIdentity: 'both', law: 'GB-2024-003' },
  { project: 'PROJ-0003', type: 'report', status: 'active', childReviewPending: true, reviewIdentity: 'both', law: 'GB-2024-003' },
  { project: 'PROJ-0003', type: 'vehicle', status: 'active', law: '' },
  { project: 'PROJ-0003', type: 'technical', status: 'active', childReviewPending: true, reviewIdentity: 'both', law: 'GB-2024-003' },
  // Completed parent: every selected subtask has an explicit linked completion record.
  { project: 'PROJ-0005', type: 'vehicle', status: 'completed', law: '' },
  { project: 'PROJ-0005', type: 'technical', status: 'completed', law: 'GB-2024-001' },
  { project: 'PROJ-0005', type: 'test', status: 'completed', law: 'GB-2024-001' },
  { project: 'PROJ-0005', type: 'certificate', status: 'completed', law: 'GB-2024-001' },
  { project: 'PROJ-0005', type: 'report', status: 'completed', law: 'GB-2024-001' },
  // 2026-12-17 审批中示例补充（当前用户=审批人）：证书/测试记录各新增在审分项，
  // 覆盖任务执行二级模块的「审批中」数据与待处理 tab 的待审批项。
  { project: 'PROJ-0014', type: 'certificate', status: 'active', childReviewPending: true, reviewIdentity: 'rotate', law: 'EU-2024-002' },
  { project: 'PROJ-0009', type: 'test', status: 'active', childReviewPending: true, reviewIdentity: 'both', law: 'GB-2024-001' },
  // 2026-12-17 审批闭环补全：分项级「审批中」且审批人=当前用户的演示行。子项全部审批通过
  // （seedSection 按 reviewing 置 entries.approval='completed'），符合「全通过才审批中」的三级状态机
  // 口径；为分项管理列表【审批】入口、待处理 tab 需审批项与分项审批详情页三键提供稳定可达链路。
  // 分项管理审批中三种身份示例中的「仅审批人」：执行人=张三（section-executor），审批人=当前用户（demo-wang），
  // 行操作为【详情】【审批】；与 ITEM-03（仅执行人→撤回）、PROJ-0004 证书分项（同一人→三键）共同覆盖三种组合。
  { project: 'PROJ-0009', type: 'report', status: 'reviewing', reviewIdentity: 'reviewer', law: 'GB-2024-001' },
  // 2026-12-17 技术资料收尾裁决（补齐状态演示种子）：执行记录默认由分项条目派生，仅能覆盖审批中/进行中/已驳回/已完成；
  // 此处为分项补充 demoTaskStatus，生成「待处理」「待提交（草稿）」「已撤回」三类技术资料执行记录，覆盖列表状态标签与
  // 【执行】【编辑】入口。分项状态按演示场景保持待处理 / 已撤回，执行记录不反写分项（见 syncTechnicalApproval 草稿保护）。
  { project: 'PROJ-0012', type: 'technical', status: 'pending', law: '', demoTaskStatus: 'pending' },
  { project: 'PROJ-0013', type: 'technical', status: 'pending', law: '', demoTaskStatus: 'submitting' },
  { project: 'PROJ-0010', type: 'technical', status: 'withdrawn', law: '', demoTaskStatus: 'withdrawn' },
  // 2026-12-17 测试记录状态补全（用户裁决·补全各状态示例）：在无测试记录分项的项目补演示种子，
  // 生成「待处理 / 待提交草稿 / 进行中 / 已驳回 / 已撤回」测试记录，与既有审批中 / 已完成 / 已作废共同覆盖全部八态。
  { project: 'PROJ-0012', type: 'test', status: 'pending', law: '', demoTaskStatus: 'pending' },
  { project: 'PROJ-0013', type: 'test', status: 'active', law: '', demoTaskStatus: 'submitting' },
  { project: 'PROJ-0014', type: 'test', status: 'active', law: '', demoTaskStatus: 'active' },
  { project: 'PROJ-0010', type: 'test', status: 'rejected', law: '', demoTaskStatus: 'rejected' },
  { project: 'PROJ-0002', type: 'test', status: 'withdrawn', law: '', demoTaskStatus: 'withdrawn' },
];
function seedSection(definition: (typeof definitions)[number], id: string): SectionSeed {
  const code = definition.type === 'test' ? 'testing' : definition.type;
  const demo = !!definition.demoTaskStatus;
  const approved = ['reviewing', 'completed', 'rejected', 'withdrawn'].includes(definition.status);
  const configuredOnly = definition.project === 'PROJ-0003' && ['technical', 'report'].includes(definition.type);
  const regulations = fixtureRegulationScope(definition.project).regulations;
  // 演示种子每条分项只保留一条法规，避免同一演示状态重复生成多条执行记录。
  const entries: SectionEntry[] = definition.type === 'vehicle' ? [] : (demo ? regulations.slice(0, 1) : regulations).map((law, row) => ({
    id: `${id}-entry-${row + 1}`, law,
    template: definition.status === 'pending' && !demo ? '' : fixtureRegulationTemplateId(code, law),
    externalReview: definition.type === 'technical' ? row === 0 : undefined,
    // childReviewPending 分项的子项均在「审批中」（approval 仍为 pending，等审批人裁决），
    // 不得按首行预填为 completed，否则会与执行记录的审批中状态冲突；演示种子同理保持未审批。
    approval: !demo && !configuredOnly && definition.status !== 'pending' && !definition.childReviewPending && (approved || row === 0) ? 'completed' : 'pending',
  }));
  // 审批演示身份（2026-12-17 终版裁决）：reviewIdentity 显式指定三种组合，覆盖
  // 详情撤回（仅执行人=当前用户）/ 详情审批（仅审批人=当前用户）/ 三键（同一人）；
  // 未指定时沿用历史默认（子项在审/分项审批中审批人为当前用户）。
  const identity = reviewPeople(definition.reviewIdentity);
  return { ...definition, id, entries, law: entries.map(entry => entry.law).join('、'),
    start: '2026-11-06', end: '2026-11-30', actual: definition.status === 'completed' ? '2026-11-10' : '',
    executor: identity?.executor ?? (id === 'ITEM-14' ? 'section-executor' : demo ? 'demo-wang' : childReviewPendingOwner(definition, id)),
    reviewer: identity?.reviewer ?? (id === 'ITEM-14' ? 'demo-wang' : demo ? 'section-reviewer' : demoReviewer(definition)),
    executionSubmitted: definition.status !== 'pending' || demo,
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
    const status = child.status === 'submitting' ? 'pending' : child.status as Item['status'];
    sectionSeeds.push(seedSection({ project, type, status, law: '' }, `${project}-${type}-section`));
  }
}
