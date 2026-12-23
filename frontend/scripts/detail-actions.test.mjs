import assert from 'node:assert/strict';
import test from 'node:test';
import { executionActions } from '../src/shared/detailActions.ts';

test('review role matrix preserves withdrawal and approval independently', () => {
  assert.deepEqual(executionActions('reviewing', { participant: true, reviewer: false }), ['withdraw']);
  assert.deepEqual(executionActions('reviewing', { participant: false, reviewer: true }), ['review']);
  assert.deepEqual(executionActions('reviewing', { participant: true, reviewer: true }), ['withdraw', 'review']);
  assert.deepEqual(executionActions('reviewing', { participant: false, reviewer: false }), []);
});
test('list and detail share draft, execution, correction and terminal eligibility', () => {
  const person = { participant: true, reviewer: false };
  assert.deepEqual(executionActions('pending', person), ['execute']);
  for (const status of ['submitting', 'rejected']) assert.deepEqual(executionActions(status, person), ['edit']);
  assert.deepEqual(executionActions('active', person), ['edit']);
  assert.deepEqual(executionActions('active', { participant: false, reviewer: true }), ['edit']);
  assert.deepEqual(executionActions('active', { ...person, returnedFromReview: true }), ['edit']);
  for (const status of ['withdrawn', 'completed', 'voided']) assert.deepEqual(executionActions(status, person), []);
  assert.deepEqual(executionActions('pending', { participant: false, reviewer: true }), []);
});
test('parent lock takes priority over every role and lifecycle state', () => {
  for (const status of ['pending','submitting','active','reviewing','rejected','withdrawn','completed','voided']) {
    assert.deepEqual(executionActions(status, { participant: true, reviewer: true, locked: true }), []);
  }
});
