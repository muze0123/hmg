import test from 'node:test';
import assert from 'node:assert/strict';
import { startApprovalRound, applyApprovalAction, currentApprovalRound, visibleApprovalNodes, legacyApprovalFlow } from '../src/shared/approvalFlow.ts';
const person = id => ({ id, name: id });
const node = (id, kind = 'review', ids = ['A'], approval = 'all') => ({ id, kind, name: id, approval, assignment: { mode: 'members', ids }, participants: ids.map(id => ({ ...person(id), status: 'pending' })), status: 'pending', actions: [] });
const start = nodes => startApprovalRound(null, { id: 'R1', initiator: person('S'), time: '2026-12-01T00:00:00Z', nodes, definitionId: 'OD-1', definitionRevision: 2 });
let seq = 0;
const act = (flow, nodeId, actorId, type, extra = {}) => applyApprovalAction(flow, { id: `A${++seq}`, roundId: currentApprovalRound(flow).id, nodeId, actorId, type, time: '2026-12-01T01:00:00Z', ...extra });
test('OpenData all/any modes execute sequentially and preserve snapshots', () => {
 const initial = start([node('EXEC','execute',['E']),node('ALL','review',['A','B']),node('ANY','review',['C','D'],'any')]);
 assert.equal(initial.definitionRevision,2);
 assert.throws(()=>act(initial,'ALL','A','approve'),/cannot operate/);
 let flow = act(initial,'EXEC','E','execute');
 assert.equal(flow.rounds[0].nodes[1].status,'active');
 assert.equal(initial.rounds[0].nodes[0].status,'active');
 flow = act(flow,'ALL','A','approve');
 assert.equal(flow.rounds[0].nodes[1].status,'active');
 flow = act(flow,'ALL','B','approve');
 flow = act(flow,'ANY','C','approve');
 assert.equal(currentApprovalRound(flow).status,'approved');
 assert.equal(flow.rounds[0].nodes[2].participants[1].status,'skipped');
});
test('transfer retains original person and delegates the remaining signoff', () => {
 let flow = start([node('ALL','review',['A','B'])]);
 flow = act(flow,'ALL','A','transfer',{target:person('C'),opinion:'由法规负责人审核'});
 assert.equal(flow.rounds[0].nodes[0].participants[0].status,'transferred');
 assert.throws(()=>act(flow,'ALL','A','approve'),/cannot operate/);
 assert.throws(()=>act(flow,'ALL','B','transfer',{target:person('C')}),/Invalid transfer/);
 flow = act(flow,'ALL','B','approve');
 assert.equal(currentApprovalRound(flow).status,'active');
 flow = act(flow,'ALL','C','approve');
 assert.equal(currentApprovalRound(flow).status,'approved');
});
test('copy delivery does not block execution; read is per recipient and idempotent', () => {
 let flow = start([node('CC','cc',['A','B']),node('REVIEW')]);
 assert.equal(flow.rounds[0].nodes[1].status,'active');
 flow = act(flow,'REVIEW','A','approve');
 flow = act(flow,'CC','B','read');
 assert.ok(flow.rounds[0].nodes[0].participants[1].readAt);
 assert.equal(flow.rounds[0].nodes[0].participants[0].readAt,undefined);
 const count = flow.rounds[0].nodes[0].actions.length;
 flow = act(flow,'CC','B','read');
 assert.equal(flow.rounds[0].nodes[0].actions.length,count);
});
test('rejection ends display at the stopping node; resubmission archives old round', () => {
 let flow = start([node('FIRST'),node('FUTURE')]);
 flow = act(flow,'FIRST','A','reject',{opinion:'请补充数据'});
 assert.deepEqual(visibleApprovalNodes(flow.rounds[0]).map(n=>n.id),['FIRST']);
 assert.throws(()=>act(flow,'FIRST','A','approve'),/closed/);
 const past = JSON.stringify(flow.rounds[0]);
 flow = startApprovalRound(flow,{id:'R2',initiator:person('S'),time:'2026-12-02T00:00:00Z',nodes:[node('NEW')]});
 assert.equal(flow.rounds.length,2);
 assert.equal(flow.rounds[1].number,2);
 assert.equal(JSON.stringify(flow.rounds[0]),past);
});
test('only initiator withdraws and future nodes remain unprocessed', () => {
 let flow = start([node('FIRST'),node('FUTURE')]);
 assert.throws(()=>act(flow,'FIRST','A','withdraw'),/initiator/);
 flow = act(flow,'FIRST','S','withdraw');
 assert.equal(currentApprovalRound(flow).status,'withdrawn');
 assert.deepEqual(visibleApprovalNodes(flow.rounds[0]).map(n=>n.id),['FIRST']);
});
test('duplicate request IDs do not append decisions twice', () => {
 const flow = start([node('FIRST')]);
 const action = {id:'REQ',roundId:'R1',nodeId:'FIRST',actorId:'A',type:'approve',time:'2026-12-01T01:00:00Z'};
 const approved = applyApprovalAction(flow,action);
 assert.deepEqual(applyApprovalAction(approved,action),approved);
});
test('legacy adapter uses actual submits and decisions; never invents multi-step flow', () => {
 assert.equal(legacyApprovalFlow({events:[{action:'draft',actor:'S',time:'2026-12-01'}],status:'completed',reviewer:'A'}),null);
 const flow = legacyApprovalFlow({reviewer:'A',events:[
  {action:'submitted',actor:'S',time:'2026-12-01T00:00:00Z'},
  {action:'withdraw',actor:'S',time:'2026-12-01T01:00:00Z'},
  {action:'submit',actor:'S',time:'2026-12-02T00:00:00Z'},
  {action:'approved',actor:'A',time:'2026-12-02T01:00:00Z',opinion:'通过'},
 ]});
 assert.equal(flow.rounds.length,2);
 assert.equal(flow.rounds[0].status,'withdrawn');
 assert.equal(flow.rounds[1].status,'approved');
 assert.equal(flow.rounds[1].nodes.length,1);
 assert.equal(flow.rounds[1].nodes[0].actions[0].opinion,'通过');
});


test('definition revision is pinned separately for every round', () => {
 let flow = start([node('FIRST')]);
 assert.equal(flow.rounds[0].definitionId,'OD-1');
 assert.equal(flow.rounds[0].definitionRevision,2);
 flow = act(flow,'FIRST','A','reject');
 flow = startApprovalRound(flow,{id:'R2',initiator:person('S'),time:'2026-12-02T00:00:00Z',nodes:[node('NEW')],definitionId:'OD-1',definitionRevision:3});
 assert.equal(flow.definitionRevision,3);
 assert.equal(flow.rounds[0].definitionRevision,2);
 assert.equal(flow.rounds[1].definitionRevision,3);
 flow = act(flow,'NEW','A','reject');
 flow = startApprovalRound(flow,{id:'R3',initiator:person('S'),time:'2026-12-03T00:00:00Z',nodes:[node('LATEST')]});
 assert.equal(flow.rounds[2].definitionRevision,undefined);
 assert.equal(flow.rounds[0].definitionRevision,2);
});

test('delivered copy notifications can be read after rejection or withdrawal, but future copies cannot', () => {
 for (const terminal of ['reject','withdraw']) {
  let flow = start([node('EARLY','cc',['B']),node('REVIEW'),node('LATER','cc',['B'])]);
  assert.equal(flow.rounds[0].nodes[0].status,'delivered');
  flow = act(flow,'REVIEW',terminal === 'reject' ? 'A' : 'S',terminal);
  assert.equal(flow.rounds[0].nodes[0].status,'delivered');
  flow = act(flow,'EARLY','B','read');
  assert.ok(flow.rounds[0].nodes[0].participants[0].readAt);
  assert.throws(()=>act(flow,'LATER','B','read'),/not readable/);
  assert.deepEqual(visibleApprovalNodes(flow.rounds[0]).map(n=>n.id),['EARLY','REVIEW']);
 }
});

test('copy-only and completed flows retain delivered copy status without implying pending approval', () => {
 const copies = start([node('CC','cc',['A'])]);
 assert.equal(copies.rounds[0].status,'approved');
 assert.equal(copies.rounds[0].nodes[0].status,'delivered');
 let flow = start([node('REVIEW'),node('CC','cc',['B'])]);
 flow = act(flow,'REVIEW','A','approve');
 assert.equal(flow.rounds[0].status,'approved');
 assert.equal(flow.rounds[0].nodes[1].status,'delivered');
 flow = act(flow,'CC','B','read');
 assert.ok(flow.rounds[0].nodes[1].participants[0].readAt);
});
