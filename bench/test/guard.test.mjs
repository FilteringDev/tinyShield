import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, matches } from '../guard.mjs';

const list = compile(['*://example.com/*', '*://*.sub.org/*', '*://*.babla.*/*', '*://exact.*/*']);

test('exact and subdomain rules follow Chrome host matching', () => {
  assert.equal(matches(list, 'example.com'), true);
  assert.equal(matches(list, 'www.example.com'), false);
  assert.equal(matches(list, 'notexample.com'), false);
  assert.equal(matches(list, 'sub.org'), true);
  assert.equal(matches(list, 'a.b.sub.org'), true);
  assert.equal(matches(list, 'notsub.org'), false);
});

test('uppercase and trailing-dot hosts normalise to the plain host', () => {
  assert.equal(matches(list, 'EXAMPLE.COM'), true);
  assert.equal(matches(list, 'example.com.'), true);
  assert.equal(matches(list, 'NOTEXAMPLE.COM.'), false);
});

test('name.* TLD wildcards match any suffix but not prefixed names', () => {
  assert.equal(matches(list, 'babla.de'), true);
  assert.equal(matches(list, 'www.babla.co.uk'), true);
  assert.equal(matches(list, 'notbabla.de'), false);
  assert.equal(matches(list, 'exact.fr'), true);
  assert.equal(matches(list, 'www.exact.fr'), false);
});
