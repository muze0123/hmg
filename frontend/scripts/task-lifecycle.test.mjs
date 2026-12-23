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
