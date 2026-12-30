import assert from 'node:assert/strict';
import test from 'node:test';
import { TASK_STATUSES, aggregateTaskStatus, migrateTaskStatus, EDITABLE_TASK_STATUSES } from '../src/shared/taskLifecycle.ts';
test('task, section and execution statuses share the approved order', () => {
  assert.deepEqual(TASK_STATUSES, ['pending', 'submitting', 'active', 'reviewing', 'completed', 'rejected', 'withdrawn', 'voided']);
});
test('legacy saved records migrate without reviving retired status codes', () => {
  assert.equal(migrateTaskStatus('review'), 'reviewing');
  assert.equal(migrateTaskStatus('inProgress'), 'active');
  assert.equal(migrateTaskStatus('notStarted'), 'pending');
  assert.equal(migrateTaskStatus('paused'), 'submitting');
  for (const status of TASK_STATUSES) assert.equal(migrateTaskStatus(status), status);
});
test('aggregation advances only when every child is approved (2026-12-17 三级状态机)', () => {
  // 全等终态原样传播；reviewing 不再全等聚合（下级在审 != 下级通过，上级保持进行中）。
  for (const status of ['pending', 'completed', 'withdrawn', 'voided']) assert.equal(aggregateTaskStatus([status, status]), status);
  assert.equal(aggregateTaskStatus(['reviewing', 'reviewing']), 'active');
  assert.equal(aggregateTaskStatus(['submitting', 'submitting']), 'active');
  assert.equal(aggregateTaskStatus(['rejected', 'completed']), 'active');
  assert.equal(aggregateTaskStatus(['pending', 'submitting']), 'active');
  assert.equal(aggregateTaskStatus(['pending', 'active']), 'active');
  assert.equal(aggregateTaskStatus([]), 'pending');
});
test('finished, review and withdrawn tasks cannot be edited', () => {
  for (const status of ['reviewing', 'completed', 'voided', 'withdrawn']) assert.equal(EDITABLE_TASK_STATUSES.includes(status), false);
  for (const status of ['submitting', 'rejected']) assert.equal(EDITABLE_TASK_STATUSES.includes(status), true);
});

// A withdrawn parent gates all associated children.
import { isWithdrawnLocked, effectiveChildStatus } from '../src/shared/taskSuspension.ts';
test('withdrawn parents make all descendants read-only', () => {
  for (const status of ['pending', 'submitting', 'active', 'reviewing', 'rejected', 'withdrawn', 'completed', 'voided']) {
    assert.equal(isWithdrawnLocked(status, true), true);
    assert.equal(effectiveChildStatus(status, true), 'withdrawn');
  }
  for (const status of ['pending', 'submitting', 'active', 'reviewing', 'completed', 'rejected', 'withdrawn', 'voided']) {
    assert.equal(effectiveChildStatus(status, false), status);
  }
  assert.equal(effectiveChildStatus('paused', false), 'submitting');
  assert.equal(isWithdrawnLocked('active', false), false);
});


import { vehicleSectionState } from '../src/shared/vehicleSectionState.ts';
const sectionBase = {id:'S-vehicle',status:'active',reviewedAt:'',actual:''};
const childApproved = {action:'approve',time:'2026-11-25 10:00:00',sourceId:'V-1',taskCodes:['vehicle']};
test('vehicle execution approval waits for independent section approval',()=>{
  for(const status of ['pending','submitting','active','reviewing','rejected','withdrawn'])assert.equal(vehicleSectionState({id:'V-1',status},sectionBase,[]).status,'active');
  assert.deepEqual(vehicleSectionState({id:'V-1',status:'completed'},sectionBase,[childApproved]),{status:'reviewing',reviewedAt:'',actual:''});
});
test('repairs a copied vehicle completion without losing an actual section decision',()=>{
  const wrong={...sectionBase,status:'completed',reviewedAt:childApproved.time,actual:'2026-11-25'};
  assert.equal(vehicleSectionState({id:'V-1',status:'completed'},wrong,[childApproved]).status,'reviewing');
  const own={...childApproved,sourceId:'S-vehicle',time:'2026-11-25 11:00:00'};
  assert.equal(vehicleSectionState({id:'V-1',status:'completed'},wrong,[childApproved,own]).status,'completed');
  assert.equal(vehicleSectionState({id:'V-1',status:'completed'},wrong,[childApproved,{...own,sourceId:undefined}]).status,'completed');
  assert.equal(vehicleSectionState({id:'V-1',status:'completed'},wrong,[{...own,time:'2026-11-24 11:00:00'},childApproved]).status,'reviewing');
  const rejected={...wrong,status:'rejected',actual:''};
  assert.equal(vehicleSectionState({id:'V-1',status:'completed'},rejected,[childApproved,{...own,action:'reject'}]).status,'rejected');
  assert.equal(vehicleSectionState({id:'V-1',status:'completed'},wrong,[]).status,'reviewing');
});

test('PROJ-9306 legacy approvals without sourceId cannot complete the owning section',()=>{
  const time='2026-12-29 09:00:00';
  const child={id:'PROJ-9306-vehicle',status:'completed',reviewedAt:time};
  const section={id:'PROJ-9306-vehicle-section',status:'completed',reviewedAt:time,actual:'2026-12-29'};
  const copied={id:'legacy-approval-event',action:'approve',time,taskCodes:['vehicle']};
  assert.deepEqual(vehicleSectionState(child,section,[copied]),{status:'reviewing',reviewedAt:'',actual:''});
  assert.equal(vehicleSectionState({...child,reviewedAt:undefined,reviews:[{result:'completed',time}]},section,[copied]).status,'reviewing');
  assert.equal(vehicleSectionState(child,section,[copied,{...copied,id:'independent-section',sourceId:section.id}]).status,'completed');
  assert.equal(vehicleSectionState(child,section,[copied,{...copied,id:'independent-legacy-section',time:'2026-12-29 10:00:00'}]).status,'completed');
  const authored={...copied,id:'PROJ-9306-vehicle-approve'};
  assert.equal(vehicleSectionState(child,section,[authored]).status,'completed');
});
