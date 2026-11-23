import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { parseUserscript, prepareVariant, verifyPinnedInput } from '../build-variants.mjs';

const fixture = [
  '// ==UserScript==',
  '// @version      1.0.0',
  '// @run-at       document-start',
  '// @grant        unsafeWindow',
  '// @match        *://example.com/*',
  '// @match        *://*.example.com/*',
  '// ==/UserScript==',
  '',
  'globalThis.tinyShield = true;',
  '',
].join('\n');

test('empty removes product rules but preserves the userscript body and fixture', () => {
  const source = parseUserscript(fixture);
  const variant = prepareVariant(source, {
    keepProductMatches: false,
    fixtureMatches: ['http://localhost/*'],
  });
  const parsed = parseUserscript(variant.text);
  assert.deepEqual(parsed.matches, ['http://localhost/*']);
  assert.equal(parsed.body, source.body);
  assert.equal(variant.productMatchEntries, 0);
  assert.equal(variant.productMatchBytes, 0);
  assert.equal(variant.fixtureMatchEntries, 1);
});

test('old and new retain exact metadata bytes and add a separate fixture rule', () => {
  const source = parseUserscript(fixture);
  const variant = prepareVariant(source, {
    keepProductMatches: true,
    fixtureMatches: ['http://localhost/*'],
  });
  const parsed = parseUserscript(variant.text);
  assert.deepEqual(parsed.matchLines.slice(0, 2), source.matchLines);
  assert.equal(variant.productMatchBytes, Buffer.byteLength(`${source.matchLines.join('\n')}\n`));
  assert.equal(variant.productMatchEntries, 2);
  assert.equal(parsed.body, source.body);
});

test('pinned inputs reject a wrong hash, version, or match count', () => {
  const buffer = Buffer.from(fixture);
  const expected = {
    file: 'fixture.user.js',
    bytes: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    version: '1.0.0',
    matches: 2,
  };
  assert.equal(verifyPinnedInput(buffer, expected).matches.length, 2);
  assert.throws(() => verifyPinnedInput(buffer, { ...expected, sha256: '0'.repeat(64) }), /SHA-256/);
  assert.throws(() => verifyPinnedInput(buffer, { ...expected, version: '2.0.0' }), /version/);
  assert.throws(() => verifyPinnedInput(buffer, { ...expected, matches: 1 }), /@match rules/);
});

test('invalid or duplicate match metadata fails rather than silently changing the fixture', () => {
  assert.throws(() => parseUserscript(fixture.replace('@match        *://example.com/*', '@match')), /Malformed/);
  assert.throws(
    () => prepareVariant(parseUserscript(fixture), {
      keepProductMatches: true,
      fixtureMatches: ['http://localhost/*', 'http://localhost/*'],
    }),
    /Duplicate/,
  );
  assert.throws(
    () => prepareVariant(parseUserscript(fixture), {
      keepProductMatches: true,
      fixtureMatches: ['https://example.com/path'],
    }),
    /Invalid fixture/,
  );
});

test('instrumentation wraps the unchanged body and leaves metadata intact', () => {
  const source = parseUserscript(fixture);
  const variant = prepareVariant(source, {
    keepProductMatches: true,
    fixtureMatches: ['http://localhost/*'],
    instrument: true,
  });
  const parsed = parseUserscript(variant.text);
  assert.ok(parsed.body.includes(source.body));
  assert.ok(parsed.body.startsWith(';(()=>{'));
  assert.equal(variant.bodySha256, createHash('sha256').update(source.body).digest('hex'));
  assert.equal(parsed.matches.length, 3);
});

test('variants drop update URLs so the manager cannot auto-update them', () => {
  const withUpdate = fixture.replace('// @version', '// @updateURL    https://x/y.user.js\n// @downloadURL  https://x/y.user.js\n// @version');
  const variant = prepareVariant(parseUserscript(withUpdate), {
    keepProductMatches: true,
    fixtureMatches: ['http://localhost/*'],
  });
  assert.ok(!/@(updateURL|downloadURL)/.test(variant.text));
});
