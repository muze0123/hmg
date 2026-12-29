/** OpenData operational-node snapshot. Branches and assignments must be resolved by the workflow service. */
export type ApprovalNodeKind = 'execute' | 'review' | 'cc';
export type ApprovalNodeStatus = 'pending' | 'active' | 'approved' | 'executed' | 'rejected' | 'withdrawn' | 'notReached' | 'delivered';
export interface ApprovalPerson { id: string; name: string; avatar?: string }
export interface ApprovalParticipant extends ApprovalPerson {
  status: 'pending' | 'approved' | 'executed' | 'rejected' | 'transferred' | 'skipped';
  actedAt?: string;
  readAt?: string;
}
export interface ApprovalAssignment {
  mode: 'members' | 'roles' | 'projectRoles' | 'field' | 'auto';
  ids: string[];
  field?: string;
}
export interface ApprovalAttachment { name: string; size?: number; url?: string; type?: string }
export interface ApprovalAction {
  id: string;
  roundId: string;
  nodeId: string;
  actorId: string;
  type: 'approve' | 'reject' | 'execute' | 'transfer' | 'read' | 'withdraw';
  time: string;
  opinion?: string;
  target?: ApprovalPerson;
  attachments?: ApprovalAttachment[];
}
export interface ApprovalNode {
  id: string;
  kind: ApprovalNodeKind;
  name: string;
  approval: 'all' | 'any';
  assignment: ApprovalAssignment;
  participants: ApprovalParticipant[];
  status: ApprovalNodeStatus;
  actions: ApprovalAction[];
}
export interface ApprovalRound {
  /** Definition identity belongs to this round; later configuration revisions must never rewrite it. */
  definitionId?: string;
  definitionRevision?: number;
  id: string;
  number: number;
  status: 'active' | 'approved' | 'rejected' | 'withdrawn';
  initiator: ApprovalPerson;
  submittedAt: string;
  endedAt?: string;
  nodes: ApprovalNode[];
}
export interface ApprovalFlow {
  definitionId?: string;
  definitionRevision?: number;
  rounds: ApprovalRound[];
}
export interface ApprovalLegacyEvent { action: string; actor: string | null; time: string; opinion?: string | null }
export interface ApprovalLegacySource {
  events: readonly ApprovalLegacyEvent[];
  reviewer?: string | null;
  submitter?: string | null;
  status?: string;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export function currentApprovalRound(flow: ApprovalFlow | null | undefined): ApprovalRound | undefined {
  return flow?.rounds.at(-1);
}
/** Future nodes stay visible while active or approved; a terminated round ends at its stopping point. */
export function visibleApprovalNodes(round: ApprovalRound): ApprovalNode[] {
  if (round.status === 'active' || round.status === 'approved') return round.nodes;
  return round.nodes.filter(node => node.status !== 'notReached' && node.status !== 'pending');
}
function activateNext(round: ApprovalRound): void {
  const next = round.nodes.find(node => node.status === 'pending' || node.status === 'notReached');
  if (next) {
    next.status = next.kind === 'cc' ? 'delivered' : 'active';
    // Copy notifications do not hold up the operational sequence; their reads remain independently tracked.
    if (next.kind === 'cc') activateNext(round);
  } else if (!round.nodes.some(node => node.kind !== 'cc' && node.status === 'active')) {
    round.status = 'approved';
  }
}
/** Creates a new immutable round using the resolved OpenData definition snapshot. */
export function startApprovalRound(flow: ApprovalFlow | null, input: {
  id: string; initiator: ApprovalPerson; time: string; nodes: ApprovalNode[];
  definitionId?: string; definitionRevision?: number;
}): ApprovalFlow {
  if (currentApprovalRound(flow)?.status === 'active') throw new Error('An approval round is already active');
  if (flow?.rounds.some(round => round.id === input.id)) throw new Error('Duplicate approval round');
  if (!input.nodes.length) throw new Error('No operational approval nodes');
  if (new Set(input.nodes.map(node => node.id)).size !== input.nodes.length) throw new Error('Duplicate node');
  if (input.nodes.some(node => !node.participants.length || new Set(node.participants.map(person => person.id)).size !== node.participants.length)) throw new Error('Invalid resolved participants');
  const next: ApprovalFlow = clone(flow ?? { rounds: [] });
  if (input.definitionId !== undefined) next.definitionId = input.definitionId;
  if (input.definitionRevision !== undefined) next.definitionRevision = input.definitionRevision;
  const round: ApprovalRound = {
    id: input.id, number: next.rounds.length + 1, status: 'active', initiator: clone(input.initiator), submittedAt: input.time,
    ...(input.definitionId !== undefined ? { definitionId: input.definitionId } : {}),
    ...(input.definitionRevision !== undefined ? { definitionRevision: input.definitionRevision } : {}),
    nodes: input.nodes.map(node => ({ ...clone(node), status: 'pending', actions: [], participants: node.participants.map(person => ({ id: person.id, name: person.name, ...(person.avatar ? { avatar: person.avatar } : {}), status: 'pending' })) })),
  };
  next.rounds.push(round);
  activateNext(round);
  return next;
}
/** Pure local state transition. Connected implementations must repeat permission and concurrency checks server-side. */
export function applyApprovalAction(flow: ApprovalFlow, action: ApprovalAction): ApprovalFlow {
  if (flow.rounds.some(round => round.nodes.some(node => node.actions.some(existing => existing.id === action.id)))) return clone(flow);
  const next = clone(flow);
  const round = next.rounds.find(item => item.id === action.roundId);
  if (!round) throw new Error('Approval round not found');
  const node = round.nodes.find(item => item.id === action.nodeId);
  if (!node) throw new Error('Approval node not found');
  const person = node.participants.find(item => item.id === action.actorId);
  if (action.type === 'read') {
    if (node.kind !== 'cc' || !person || (node.status !== 'delivered' && node.status !== 'active')) throw new Error('Copy notification is not readable');
    if (!person.readAt) { person.readAt = action.time; node.actions.push(clone(action)); }
    return next;
  }
  if (round !== next.rounds.at(-1) || round.status !== 'active') throw new Error('Approval round is closed');
  if (action.type === 'withdraw') {
    if (round.initiator.id !== action.actorId) throw new Error('Only the initiator can withdraw');
    round.status = 'withdrawn'; round.endedAt = action.time;
    for (const item of round.nodes) if (item.status === 'active') item.status = item.kind === 'cc' ? 'delivered' : 'withdrawn';
    node.actions.push(clone(action));
    return next;
  }
  if (node.kind === 'cc' || node.status !== 'active' || !person || person.status !== 'pending') throw new Error('Actor cannot operate this node');
  if (action.type === 'transfer') {
    if (!action.target || action.target.id === action.actorId || node.participants.some(item => item.id === action.target!.id)) throw new Error('Invalid transfer target');
    person.status = 'transferred'; person.actedAt = action.time;
    node.participants.push({ ...clone(action.target), status: 'pending' });
  } else if (action.type === 'reject') {
    if (node.kind !== 'review') throw new Error('Only review nodes can reject');
    person.status = 'rejected'; person.actedAt = action.time;
    node.status = 'rejected'; round.status = 'rejected'; round.endedAt = action.time;
  } else {
    if ((action.type === 'approve' && node.kind !== 'review') || (action.type === 'execute' && node.kind !== 'execute')) throw new Error('Action does not match node kind');
    person.status = node.kind === 'execute' ? 'executed' : 'approved'; person.actedAt = action.time;
    const done = node.approval === 'any' || node.participants.every(item => item.status === 'approved' || item.status === 'executed' || item.status === 'transferred');
    if (done) {
      node.status = node.kind === 'execute' ? 'executed' : 'approved';
      for (const item of node.participants) if (item.status === 'pending') item.status = 'skipped';
      activateNext(round);
      if ((round as ApprovalRound).status === 'approved') round.endedAt = action.time;
    }
  }
  node.actions.push(clone(action));
  return next;
}
/** Legacy data has no definition snapshot: show only evidenced submission and its single configured reviewer. */
export function legacyApprovalFlow(source: ApprovalLegacySource): ApprovalFlow | null {
  const sorted = source.events.map((event, index) => ({ event, index })).sort((a, b) => {
    const at = Date.parse(a.event.time), bt = Date.parse(b.event.time);
    return Number.isFinite(at) && Number.isFinite(bt) ? at - bt || a.index - b.index : a.index - b.index;
  });
  const flow: ApprovalFlow = { rounds: [] };
  let round: ApprovalRound | undefined;
  for (const { event, index } of sorted) {
    const action = event.action.toLowerCase();
    if (action === 'submit' || action === 'submitted') {
      // An unmatched earlier submission is incomplete source data, not an invented completed round.
      if (round?.status === 'active') continue;
      const actor = event.actor || source.submitter || '';
      const reviewer = source.reviewer || '';
      round = {
        id: `legacy-round-${index}`, number: flow.rounds.length + 1, status: 'active',
        initiator: { id: actor, name: actor }, submittedAt: event.time,
        nodes: [{ id: `legacy-review-${index}`, kind: 'review', name: '', approval: 'all', assignment: { mode: 'members', ids: reviewer ? [reviewer] : [] },
          participants: reviewer ? [{ id: reviewer, name: reviewer, status: 'pending' }] : [], status: 'active', actions: [] }],
      };
      flow.rounds.push(round);
      continue;
    }
    if (!round || round.status !== 'active') continue;
    const type = action === 'approve' || action === 'approved' ? 'approve' : action === 'reject' || action === 'rejected' ? 'reject' : action === 'withdraw' || action === 'withdrawn' ? 'withdraw' : undefined;
    if (!type) continue;
    const node = round.nodes[0]!;
    const actor = event.actor || '';
    node.actions.push({ id: `legacy-action-${index}`, roundId: round.id, nodeId: node.id, actorId: actor, type, time: event.time, ...(event.opinion ? { opinion: event.opinion } : {}) });
    if (type !== 'withdraw' && actor) {
      let person = node.participants.find(item => item.id === actor);
      if (!person) { person = { id: actor, name: actor, status: 'pending' }; node.participants.push(person); }
      person.status = type === 'approve' ? 'approved' : 'rejected'; person.actedAt = event.time;
      // Older records carry one final decision rather than a full participant snapshot.
      node.participants = node.participants.filter(item => item.id === actor);
    }
    round.status = type === 'approve' ? 'approved' : type === 'reject' ? 'rejected' : 'withdrawn';
    node.status = round.status;
    round.endedAt = event.time;
  }
  return flow.rounds.length ? flow : null;
}

/** Business-level timeline fixtures remain distinct from individual node approvals. */
export function approvalBusinessEvents(flow:ApprovalFlow) {
 return flow.rounds.flatMap(round=>{
  const events:{action:'submit'|'approve'|'reject'|'withdraw';actor:string;time:string;opinion?:string}[]=[{action:'submit',actor:round.initiator.name,time:round.submittedAt}];
  if(round.status!=='active') {
   const action=round.nodes.flatMap(node=>node.actions).filter(action=>action.type==='approve'||action.type==='reject'||action.type==='withdraw').at(-1);
   const member=round.nodes.flatMap(node=>node.participants).find(person=>person.id===action?.actorId);
   events.push({action:round.status==='approved'?'approve':round.status==='rejected'?'reject':'withdraw',actor:round.status==='withdrawn'?round.initiator.name:member?.name??round.initiator.name,time:round.endedAt??action?.time??round.submittedAt,opinion:action?.opinion});
  }
  return events;
 });
}
