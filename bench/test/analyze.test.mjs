import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootstrapMedianDiff, describe, quantile, verdictOf } from '../analyze.mjs';

test('describe reports median, p95 and IQR with linear interpolation', () => {
  const s = describe([5, 1, 4, 2, 3, NaN]);
  assert.equal(s.n, 5);
  assert.equal(s.median, 3);
  assert.equal(s.iqr, 2);
  assert.equal(s.p95, 4.8);
  assert.equal(quantile([10, 20], 0.5), 15);
});

test('bootstrap CI brackets a clear shift and is deterministic for a seed', () => {
  const a = [10, 11, 12, 10, 11, 12, 10, 11, 12, 11, 10];
  const b = a.map(x => x + 50);
  const ci = bootstrapMedianDiff(a, b, 1000, 7);
  assert.equal(ci.diff, 50);
  assert.ok(ci.lo > 0 && ci.lo <= 50 && ci.hi >= 50);
  assert.deepEqual(bootstrapMedianDiff(a, b, 1000, 7), ci);
});

test('verdict is "no measurable difference" when CI crosses 0 or effect is below noise', () => {
  assert.equal(verdictOf({ diff: 5, lo: -1, hi: 9 }, 1), 'nmd');
  assert.equal(verdictOf({ diff: 5, lo: 2, hi: 9 }, 6), 'nmd');
  assert.equal(verdictOf({ diff: 5, lo: 2, hi: 9 }, 4), 'diff');
  assert.equal(verdictOf(null, 0), 'n/a');
});
