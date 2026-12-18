import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshotReferences, dependencySources, pendingDependencies, registerDependencyProvider, startExecutionRound, invalidateDependents, requireWritablePrevious } from '../src/shared/executionDependencies.ts';
const template = (id, type, extra = {}) => ({ id, type, version: 'V1', status: 'completed', entries: [], ...extra });
const record = (id, binding, extra = {}) => ({ id, name: id, template: binding.id, version: binding.version, templateSnapshot: binding, project: 'P1', regulation: 'LAW1', status: 'completed', entries: [], reviews: [{ result: 'completed', opinion: 'Approved', time: 'old' }], reviewedAt: 'old', actual: 'old', ...extra });
test('reference versions are pinned and cycles are rejected', () => {
 const source = template('T1', 'technical');
 const target = template('T2', 'testing', { refTechnical: 'T1' });
 const pinned = snapshotReferences(target, [source, target]);
 source.version = 'V2';
 assert.equal(pinned.referenceSnapshots.refTechnical.version, 'V1');
 assert.equal(snapshotReferences(pinned, [source]).referenceSnapshots.refTechnical.version, 'V1');
 const a = template('A','technical',{refTesting:'B'}), b = template('B','testing',{refTechnical:'A'});
 assert.throws(()=>snapshotReferences(a,[a,b]), /Cyclic/);
});
test('source matching checks project, law, ID and pinned version', () => {
 const source = template('SOURCE','technical');
 const binding = snapshotReferences(template('TARGET','testing',{refTechnical:'SOURCE'}),[source]);
 const target = record('TARGET-TASK',binding);
 const rows = [record('RIGHT',source),record('WRONG-PROJECT',source,{project:'P2'}),record('WRONG-LAW',source,{regulation:'LAW2'}),record('WRONG-VERSION',source,{version:'V2'})];
 registerDependencyProvider('technical',{rows:()=>rows,reset:()=>{}});
 assert.deepEqual(dependencySources(target,'refTechnical').map(row=>row.id),['RIGHT']);
 assert.deepEqual(pendingDependencies(target),[]);
 rows[0].status='reviewing';
 assert.deepEqual(pendingDependencies(target),['refTechnical']);
});
test('rework cascades transitively, preserves evidence and is idempotent within a source round', () => {
 const tech = template('TECH','technical');
 const testing = snapshotReferences(template('TEST','testing',{refTechnical:'TECH'}),[tech]);
 const reporting = snapshotReferences(template('REPORT','report',{refTesting:'TEST'}),[testing,tech]);
 const source = record('TECH-1',tech), child = record('TEST-1',testing), grandchild = record('REPORT-1',reporting);
 const sets = {technical:[source],testing:[child],report:[grandchild]};
 for (const [kind,rows] of Object.entries(sets)) registerDependencyProvider(kind,{rows:()=>rows,reset:next=>{rows[rows.findIndex(row=>row.id===next.id)] = next;}});
 startExecutionRound(source); invalidateDependents(source);
 assert.equal(sets.testing[0].status,'active'); assert.equal(sets.report[0].status,'active');
 assert.equal(sets.testing[0].approvalRound,2); assert.equal(sets.testing[0].reviews[0].opinion,'Approved');
 assert.equal(sets.testing[0].reviewedAt,''); assert.equal(sets.testing[0].actual,'');
 invalidateDependents(source); assert.equal(sets.testing[0].approvalRound,2);
 assert.throws(()=>requireWritablePrevious(child),/read-only/);
});

test('a failed cascade restores all registered task collections and persisted values', async () => {
 const { executionTransaction } = await import('../src/shared/executionDependencies.ts');
 const originalStorage = globalThis.localStorage;
 const data = new Map([['hmg-execution-workspaces-v3','original']]);
 globalThis.localStorage = { getItem:key=>data.get(key) ?? null, setItem:(key,value)=>data.set(key,value), removeItem:key=>data.delete(key) };
 const rows = [record('ATOMIC',template('ATOMIC-TPL','technical'))];
 registerDependencyProvider('technical',{rows:()=>rows,reset:next=>{rows[0]=next;}});
 try {
  assert.throws(()=>executionTransaction(()=>{
    startExecutionRound(rows[0]);
    globalThis.localStorage.setItem('hmg-execution-workspaces-v3','changed');
    throw new Error('Persistence failure');
  }),/Persistence failure/);
  assert.equal(rows[0].status,'completed');
  assert.equal(rows[0].reviews[0].opinion,'Approved');
  assert.equal(data.get('hmg-execution-workspaces-v3'),'original');
 } finally { globalThis.localStorage = originalStorage; }
});

test('an old editor cannot overwrite a reopened round after its source becomes approved again', () => {
 const current = record('TASK',template('T','testing'),{status:'active',approvalRound:3});
 const stale = {...current,approvalRound:2};
 assert.throws(()=>requireWritablePrevious(current,stale),/round changed/);
 assert.doesNotThrow(()=>requireWritablePrevious(current,{...current,status:'reviewing'}));
});
