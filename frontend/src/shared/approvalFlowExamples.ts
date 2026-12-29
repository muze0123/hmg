import {
  applyApprovalAction,
  currentApprovalRound,
  startApprovalRound,
  type ApprovalAction,
  type ApprovalFlow,
  type ApprovalNode,
  type ApprovalPerson,
  type ApprovalRound,
} from './approvalFlow.ts';

/** Explicit acceptance fixtures. Import deliberately; never merge these snapshots into business records automatically. */
export interface ApprovalFlowExample {
  key: string;
  name: string;
  status: ApprovalRound['status'];
  flow: ApprovalFlow;
}
const examplePeople = {
  initiator: { id: 'example-zhangsan', name: '张三' },
  executor: { id: 'example-lisi', name: '李四' },
  reviewer: { id: 'example-wangwu', name: '王五' },
  specialist: { id: 'example-zhaoliu', name: '赵六' },
  delegate: { id: 'example-qianqi', name: '钱七' },
  finalReviewer: { id: 'example-sunba', name: '孙八' },
} satisfies Record<string, ApprovalPerson>;

function node(id: string, kind: ApprovalNode['kind'], name: string, members: ApprovalPerson[], approval: 'all' | 'any' = 'all'): ApprovalNode {
  return {
    id, kind, name, approval,
    assignment: { mode: 'members', ids: members.map(person => person.id) },
    participants: members.map(person => ({ ...person, status: 'pending' })),
    status: 'pending', actions: [],
  };
}
const configuredNodes = (people: typeof examplePeople): ApprovalNode[] => [
  node('prepare', 'execute', '资料编制', [people.executor]),
  node('verify', 'execute', '法规与数据复核', [people.executor, people.specialist], 'all'),
  node('review', 'review', '技术会签', [people.reviewer, people.specialist], 'all'),
  node('final', 'review', '发布审核', [people.delegate, people.finalReviewer], 'any'),
  node('copy', 'cc', '归档通知', [people.initiator, people.executor]),
];
const date = (day: number, minute: number) => `2026-12-${String(day).padStart(2, '0')}T09:${String(minute).padStart(2, '0')}:00+08:00`;

function scenario(key: string, day: number, people: typeof examplePeople) {
  let sequence = 0;
  let flow = startApprovalRound(null, {
    id: `${key}-round-1`, initiator: people.initiator, time: date(day, sequence++), nodes: configuredNodes(people),
    definitionId: `opendata-example-${key}`, definitionRevision: 1,
  });
  const action = (nodeId: string, actor: ApprovalPerson, type: ApprovalAction['type'], opinion?: string, target?: ApprovalPerson) => {
    const current = currentApprovalRound(flow)!;
    flow = applyApprovalAction(flow, {
      id: `${key}-action-${sequence}`, roundId: current.id, nodeId, actorId: actor.id,
      type, time: date(day, sequence++), ...(opinion ? { opinion } : {}), ...(target ? { target } : {}),
    });
  };
  const prepare = () => {
    action('prepare', people.executor, 'execute', '编制完成，提交复核。');
    action('verify', people.executor, 'execute', '已核对配置项和适用范围。');
    action('verify', people.specialist, 'execute', '法规与数据复核完成。');
  };
  const resubmit = () => {
    flow = startApprovalRound(flow, {
      id: `${key}-round-2`, initiator: people.initiator, time: date(day, sequence++), nodes: configuredNodes(people),
      definitionId: `opendata-example-${key}`, definitionRevision: 2,
    });
  };
  return { action, prepare, resubmit, get flow() { return flow; } };
}

export function createApprovalFlowExamples(approver: ApprovalPerson): ApprovalFlowExample[] {
  const people = { ...examplePeople, initiator: approver, specialist: approver };
  const active = scenario('multi-stage-active', 1, people);
  active.prepare();
  active.action('review', people.reviewer, 'approve', '技术内容已核对，同意。');

  const completed = scenario('completed-transfer-read', 2, people);
  completed.prepare();
  completed.action('review', people.reviewer, 'approve', '技术内容完整，同意。');
  completed.action('review', people.specialist, 'transfer', '转交法规负责人复核。', people.delegate);
  completed.action('review', people.delegate, 'approve', '法规符合性复核完成，同意。');
  completed.action('final', people.finalReviewer, 'approve', '同意发布并归档。');
  completed.action('copy', people.executor, 'read');

  const rejected = scenario('rejected', 3, people);
  rejected.prepare();
  rejected.action('review', people.reviewer, 'approve', '配置完整，同意。');
  rejected.action('review', people.specialist, 'reject', '适用国家信息需要补充，请修改后重新提交。');

  const withdrawn = scenario('withdrawn', 4, people);
  withdrawn.prepare();
  withdrawn.action('review', people.initiator, 'withdraw', '补充版本说明后重新提交。');

  const withdrawnResubmitted = scenario('withdrawn-resubmitted', 5, people);
  withdrawnResubmitted.prepare();
  withdrawnResubmitted.action('review', people.reviewer, 'approve', '配置项已核对，同意。');
  withdrawnResubmitted.action('review', people.initiator, 'withdraw', '撤回补充版本说明。');
  withdrawnResubmitted.resubmit();
  withdrawnResubmitted.prepare();
  withdrawnResubmitted.action('review', people.reviewer, 'approve', '已复核补充内容，同意。');

  const rejectedResubmitted = scenario('rejected-resubmitted', 6, people);
  rejectedResubmitted.prepare();
  rejectedResubmitted.action('review', people.specialist, 'reject', '请补充配置项的表头定义。');
  rejectedResubmitted.resubmit();
  rejectedResubmitted.prepare();

  return [
    { key: 'multi-stage-active', name: '多级执行与会签审批中', status: 'active', flow: active.flow },
    { key: 'completed-transfer-read', name: '已完成：转交审核与抄送已读', status: 'approved', flow: completed.flow },
    { key: 'rejected', name: '会签驳回', status: 'rejected', flow: rejected.flow },
    { key: 'withdrawn', name: '审批撤回', status: 'withdrawn', flow: withdrawn.flow },
    { key: 'withdrawn-resubmitted', name: '撤回后重新提交（含历史）', status: 'active', flow: withdrawnResubmitted.flow },
    { key: 'rejected-resubmitted', name: '驳回后重新提交（含历史）', status: 'active', flow: rejectedResubmitted.flow },
  ];
}

export { approvalBusinessEvents as approvalExampleEvents } from './approvalFlow';
export const approvalExampleNames=['多级会签','转交抄送','会签驳回','审批撤回','撤回重提','驳回重提'];


// Migrate only authored local example identities, keeping node state and user-entered actions intact.
export function updateExampleApprover(flow: ApprovalFlow | undefined, approver: ApprovalPerson): boolean {
  if (!flow?.definitionId?.startsWith('opendata-example-')) return false;
  const oldIds = new Set(['example-zhangsan', 'example-zhaoliu']);
  const person = (value: ApprovalPerson) => {
    if (oldIds.has(value.id)) Object.assign(value, approver);
  };
  for (const round of flow.rounds) {
    person(round.initiator);
    for (const node of round.nodes) {
      node.assignment.ids = node.assignment.ids.map(id => oldIds.has(id) ? approver.id : id);
      node.participants.forEach(person);
      for (const action of node.actions) {
        if (oldIds.has(action.actorId)) action.actorId = approver.id;
        if (action.target) person(action.target);
      }
    }
  }
  return true;
}
