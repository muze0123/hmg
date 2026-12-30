import test from 'node:test';
import assert from 'node:assert/strict';
import { appendReview, snapshotReferences, dependencySources, pendingDependencies, registerDependencyProvider, startExecutionRound, invalidateDependents, requireWritablePrevious } from '../src/shared/executionDependencies.ts';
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

test('unfinished upstream chains block filling and submission even if an intermediate record claims completion', async () => {
  const { requireDependencies } = await import('../src/shared/executionDependencies.ts');
  const vehicleTemplate = template('GATE-VEHICLE', 'vehicle');
  const technicalTemplate = snapshotReferences(template('GATE-TECH', 'technical', { refVehicle: vehicleTemplate.id }), [vehicleTemplate]);
  const testTemplate = snapshotReferences(template('GATE-TEST', 'testing', { refTechnical: technicalTemplate.id }), [technicalTemplate, vehicleTemplate]);
  const vehicle = record('GATE-V', vehicleTemplate, { status: 'reviewing' });
  const technical = record('GATE-T', technicalTemplate);
  const target = record('GATE-TEST-TASK', testTemplate, { status: 'pending' });
  const vehicles = [vehicle];
  registerDependencyProvider('vehicle', { rows: () => vehicles, reset: () => {} });
  registerDependencyProvider('technical', { rows: () => [technical], reset: () => {} });
  assert.deepEqual(pendingDependencies(target), ['refTechnical']);
  assert.throws(() => requireDependencies(target), /not approved/);
  vehicle.status = 'completed';
  assert.deepEqual(pendingDependencies(target), []);
  assert.doesNotThrow(() => requireDependencies(target));
  vehicles.push({ ...vehicle, id: 'GATE-V-DUPLICATE' });
  assert.throws(() => requireDependencies(target), /not approved/);
  vehicles.splice(0);
  assert.throws(() => requireDependencies(target), /not approved/);
});

test('approval history is append-only across rework rounds', () => {
 const task = record('ROUND-TASK', template('ROUND','technical'), { reviews: [] });
 appendReview(task,{ actor:'李四', opinion:'第 1 轮通过', result:'completed', time:'old' });
 startExecutionRound(task);
 appendReview(task,{ actor:'王五', opinion:'第 2 轮驳回', result:'rejected', time:'now' });
 assert.equal(task.approvalRound,2);
 assert.equal(task.reviewedAt,'');
 assert.equal(task.actual,'');
 assert.deepEqual(task.reviews.map(row=>row.round),[1,2]);
 assert.deepEqual(task.reviews.map(row=>row.opinion),['第 1 轮通过','第 2 轮驳回']);
});
test('only the current round approval can aggregate a section forward', async () => {
 const { hasApprovedReview } = await import('../src/shared/executionDependencies.ts');
 const task = record('CURRENT-ROUND', template('CR','testing'), { reviews: [], approvalRound: 1 });
 appendReview(task,{ actor:'李四', opinion:'第 1 轮通过', result:'completed', time:'old' });
 assert.equal(hasApprovedReview(task), true);
 startExecutionRound(task);
 appendReview(task,{ actor:'王五', opinion:'第 2 轮待处理', result:'pending', time:'now' });
 assert.equal(hasApprovedReview(task), false);
 appendReview(task,{ actor:'李四', opinion:'第 2 轮通过', result:'completed', time:'now' });
 assert.equal(hasApprovedReview(task), true);
});
test('rework started by a source round only fires once per source round and marks dependents', () => {
 const tech = template('RW-TECH','technical');
 const testing = snapshotReferences(template('RW-TEST','testing',{refTechnical:'RW-TECH'}),[tech]);
 const source = record('RW-SRC',tech), dependent = record('RW-DEP',testing);
 const rows = [source];
 registerDependencyProvider('technical',{rows:()=>rows,reset:()=>{}});
 registerDependencyProvider('testing',{rows:()=>[dependent],reset:(next)=>{dependent.approvalRound=next.approvalRound;dependent.status=next.status;dependent.dependencyResets=next.dependencyResets;}});
 startExecutionRound(source);
 invalidateDependents(source);
 assert.equal(dependent.status,'active');
 assert.equal(dependent.approvalRound,2);
 assert.equal(source.approvalRound,2);
 invalidateDependents(source);
 assert.equal(dependent.approvalRound,2);
});

test('restored and late-created tasks resolve missing pins from unique issued sources in every dependency layer', () => {
  for (const [kind,field,downstream] of [['vehicle','refVehicle','technical'],['technical','refTechnical','testing'],['testing','refTesting','report'],['report','refReport','certificate']]) {
    const rows=[];
    registerDependencyProvider(kind,{rows:()=>rows,reset:()=>{}});
    const upstream=template(`LATE-${kind}`,kind,{version:'V1.2.0'});
    const child=record(`LATE-${downstream}`,template(`LATE-TARGET-${kind}`,downstream,{[field]:upstream.id}),{project:'PROJ-9305',status:'pending'});
    assert.deepEqual(pendingDependencies(child),[field]);
    rows.push(record(`LATE-SOURCE-${kind}`,upstream,{project:'PROJ-9305'}));
    const before=JSON.stringify(child);
    assert.deepEqual(pendingDependencies(child),[]);
    assert.deepEqual(dependencySources(child,field).map(row=>row.id),[`LATE-SOURCE-${kind}`]);
    assert.equal(JSON.stringify(child),before,'read must not rewrite issued snapshots');
    rows[0].status='reviewing';assert.deepEqual(pendingDependencies(child),[field]);
    rows[0].status='completed';rows.push({...rows[0],id:'DUPLICATE'});
    assert.deepEqual(pendingDependencies(child),[field],'ambiguous bindings must remain blocked');
  }
});

test('legacy template display names resolve through the issued snapshot without matching unrelated template names', () => {
  const tpl=template('LEGACY-ID','vehicle',{name:'已审批车型配置模版'});
  const upstream=record('LEGACY-VEHICLE',tpl,{template:tpl.name,project:'PROJ-9305'});
  registerDependencyProvider('vehicle',{rows:()=>[upstream],reset:()=>{}});
  const child=record('LEGACY-TECH',snapshotReferences(template('LEGACY-TECH-TPL','technical',{refVehicle:tpl.id}),[tpl]),{project:'PROJ-9305',status:'pending'});
  assert.deepEqual(pendingDependencies(child),[]);
  delete upstream.version;assert.deepEqual(pendingDependencies(child),[],'issued snapshot supplies a missing legacy version');
  upstream.template='ANOTHER-ID';assert.deepEqual(pendingDependencies(child),['refVehicle']);
});

test('completed but incompatible sources report binding problems instead of unapproved status', async () => {
  const {dependencyProblems}=await import('../src/shared/executionDependencies.ts');
  const tpl=template('ACTUAL-VEHICLE','vehicle',{name:'实际车型模版'});
  const source=record('ACTUAL',tpl,{project:'PROJ-9305'});
  registerDependencyProvider('vehicle',{rows:()=>[source],reset:()=>{}});
  const expected=template('EXPECTED-VEHICLE','vehicle',{name:'预期车型模版'});
  const child=record('BOUND-TECH',snapshotReferences(template('BOUND-TECH-TPL','technical',{refVehicle:expected.id}),[expected]),{project:'PROJ-9305',status:'pending'});
  assert.equal(dependencyProblems(child)[0].reason,'template');
  assert.match(dependencyProblems(child)[0].actual,/实际车型模版/);
  child.templateSnapshot.refVehicle=tpl.id;child.templateSnapshot.referenceSnapshots.refVehicle={...tpl,version:'V2'};
  assert.equal(dependencyProblems(child)[0].reason,'version');
  assert.deepEqual(pendingDependencies(child),['refVehicle']);
  child.templateSnapshot.referenceSnapshots.refVehicle=tpl;
  assert.deepEqual(pendingDependencies(child),[]);
});
