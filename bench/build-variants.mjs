import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BENCH_DIR = dirname(fileURLToPath(import.meta.url));
const HEADER_START = '// ==UserScript==';
const HEADER_END = '// ==/UserScript==';
const FIXTURE_MATCHES = ['http://localhost/*'];

// Bench-only instrumentation wrapped around the unchanged product body. It
// records when the manager starts executing the script in each frame and how
// long the body itself takes. Set BENCH_INSTRUMENT=0 to emit the plain body.
const INSTRUMENT_PREFIX = ";(()=>{try{const w=typeof unsafeWindow!=='undefined'?unsafeWindow:window;" +
  "const t=w.__ts=w.__ts||{count:0};t.injectStart=performance.now();" +
  "t.frame=w===w.top?'top':'sub:'+location.pathname;performance.mark('ts:inject-start')}catch(e){}})();\n";
const INSTRUMENT_SUFFIX = "\n;(()=>{try{const w=typeof unsafeWindow!=='undefined'?unsafeWindow:window;" +
  "performance.mark('ts:body-end');const m=performance.measure('ts:body','ts:inject-start','ts:body-end');" +
  "const t=w.__ts;t.bodyEnd=performance.now();t.bodyDuration=m.duration;t.count++}catch(e){}})();\n";

export function instrumentBody(body) {
  return INSTRUMENT_PREFIX + body + INSTRUMENT_SUFFIX;
}

// These hashes identify the published artifacts selected in the approved plan.
const INPUTS = {
  old: {
    file: 'tinyShield-4.0.16.user.js',
    version: '4.0.16',
    commit: '9b9be1eb7ce2721d2eb4ff8a21b8cba3368e4821',
    bytes: 1271661,
    matches: 32210,
    sha256: 'cbe1d6f13fbf95198552891ea7a8dafd851f54f0b53a85cad34e1a9a689584b2',
  },
  new: {
    file: 'tinyShield-4.1.0.user.js',
    version: '4.1.0',
    commit: '3c8fd00d5ef1af6327d3eb2943538cde2a805409',
    bytes: 818432,
    matches: 20196,
    sha256: 'e1c496eb7209472a23fd2c36408662e1e30baa4cd561e6518fcaa26b36e86a85',
  },
};

const sha256 = value => createHash('sha256').update(value).digest('hex');
const bytes = value => Buffer.byteLength(value, 'utf8');

function metadataValue(lines, key) {
  const expression = new RegExp(`^//[ \\t]*@${key}[ \\t]+(\\S+)[ \\t]*$`);
  const values = lines.flatMap(line => {
    const match = line.match(expression);
    return match ? [match[1]] : [];
  });
  if (values.length !== 1) {
    throw new Error(`Expected exactly one @${key}; found ${values.length}`);
  }
  return values[0];
}

/**
 * Read the actual userscript metadata. Match rules are manager metadata,
 * not a runtime string parsed by the userscript.
 */
export function parseUserscript(text) {
  if (text.includes('\r')) {
    throw new Error('Expected LF-only userscript input');
  }
  const lines = text.split('\n');
  if (lines[0] !== HEADER_START) {
    throw new Error('Missing userscript metadata header');
  }
  const end = lines.indexOf(HEADER_END);
  if (end < 0 || lines.indexOf(HEADER_END, end + 1) !== -1) {
    throw new Error('Expected exactly one userscript metadata footer');
  }
  const header = lines.slice(0, end);
  const matchLines = [];
  const matches = [];
  for (const line of header) {
    if (!/^\/\/[ \t]*@match(?:[ \t]|$)/.test(line)) continue;
    const match = line.match(/^\/\/[ \t]*@match[ \t]+(\S+)[ \t]*$/);
    if (!match) throw new Error(`Malformed @match metadata: ${line}`);
    matchLines.push(line);
    matches.push(match[1]);
  }
  return {
    header,
    body: lines.slice(end + 1).join('\n'),
    matchLines,
    matches,
    version: metadataValue(header, 'version'),
    runAt: metadataValue(header, 'run-at'),
    grant: metadataValue(header, 'grant'),
  };
}

export function verifyPinnedInput(buffer, expected) {
  const actualHash = sha256(buffer);
  if (buffer.byteLength !== expected.bytes || actualHash !== expected.sha256) {
    throw new Error(
      `${expected.file}: expected ${expected.bytes} bytes and SHA-256 ${expected.sha256}; ` +
      `got ${buffer.byteLength} bytes and ${actualHash}`,
    );
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  const script = parseUserscript(text);
  if (script.version !== expected.version || script.matches.length !== expected.matches) {
    throw new Error(
      `${expected.file}: expected version ${expected.version} with ${expected.matches} ` +
      `@match rules; got version ${script.version} with ${script.matches.length}`,
    );
  }
  if (script.runAt !== 'document-start' || script.grant !== 'unsafeWindow') {
    throw new Error(`${expected.file}: unexpected @run-at or @grant metadata`);
  }
  return script;
}

export function prepareVariant(source, { keepProductMatches, fixtureMatches, instrument = false }) {
  const body = instrument ? instrumentBody(source.body) : source.body;
  const fixtureLines = fixtureMatches.map(match => `// @match        ${match}`);
  const seenFixtures = new Set(fixtureMatches);
  if (seenFixtures.size !== fixtureMatches.length) {
    throw new Error('Duplicate fixture @match rules');
  }
  for (const match of fixtureMatches) {
    if (!/^https?:\/\/[A-Za-z0-9.-]+\/\*$/.test(match)) {
      throw new Error(`Invalid fixture @match rule: ${match}`);
    }
    if (source.matches.includes(match)) {
      throw new Error(`Fixture @match rule already exists in product metadata: ${match}`);
    }
  }

  // Drop update URLs so the manager never replaces a pinned bench variant.
  const baseHeader = source.header.filter(line => !/^\/\/[ \t]*@(?:updateURL|downloadURL)(?:[ \t]|$)/.test(line));
  const header = keepProductMatches
    ? baseHeader
    : baseHeader.filter(line => !/^\/\/[ \t]*@match(?:[ \t]|$)/.test(line));
  const productLines = keepProductMatches ? source.matchLines : [];
  const text = [...header, ...fixtureLines, HEADER_END, body].join('\n');
  const actual = parseUserscript(text);
  const expectedLines = [...productLines, ...fixtureLines];
  const expectedMatchBytes = bytes(expectedLines.map(line => `${line}\n`).join(''));
  const actualMatchBytes = bytes(actual.matchLines.map(line => `${line}\n`).join(''));
  if (
    actual.matchLines.length !== expectedLines.length ||
    actualMatchBytes !== expectedMatchBytes ||
    actual.matchLines.some((line, index) => line !== expectedLines[index]) ||
    actual.body !== body
  ) {
    throw new Error('Generated variant does not preserve the expected match metadata and body');
  }
  return {
    text,
    productMatchEntries: productLines.length,
    productMatchBytes: bytes(productLines.map(line => `${line}\n`).join('')),
    fixtureMatchEntries: fixtureLines.length,
    fixtureMatchBytes: bytes(fixtureLines.map(line => `${line}\n`).join('')),
    userscriptBytes: bytes(text),
    userscriptSha256: sha256(text),
    bodyBytes: bytes(source.body),
    bodySha256: sha256(source.body),
    instrumented: instrument,
    emittedBodyBytes: bytes(body),
  };
}

async function loadInput(definition) {
  const path = join(BENCH_DIR, 'inputs', definition.file);
  let buffer;
  try {
    buffer = await readFile(path);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(
        `Missing benchmark input ${path}. Expected SHA-256 ${definition.sha256}.`,
        { cause: error },
      );
    }
    throw error;
  }
  return verifyPinnedInput(buffer, definition);
}

async function assertOffHasNoScript(distDir) {
  const scriptPath = join(distDir, 'off', 'tinyShield.user.js');
  try {
    await access(scriptPath);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`The off variant must not contain a userscript: ${scriptPath}`);
}

async function main() {
  const distDir = join(BENCH_DIR, 'dist');
  const [oldSource, newSource] = await Promise.all([
    loadInput(INPUTS.old),
    loadInput(INPUTS.new),
  ]);
  const instrument = process.env.BENCH_INSTRUMENT !== '0';
  const variants = {
    empty: prepareVariant(newSource, { keepProductMatches: false, fixtureMatches: FIXTURE_MATCHES, instrument }),
    old: prepareVariant(oldSource, { keepProductMatches: true, fixtureMatches: FIXTURE_MATCHES, instrument }),
    new: prepareVariant(newSource, { keepProductMatches: true, fixtureMatches: FIXTURE_MATCHES, instrument }),
  };
  await assertOffHasNoScript(distDir);

  const manifest = {
    fixtureMatches: FIXTURE_MATCHES,
    off: {
      productMatchEntries: 0,
      productMatchBytes: 0,
      fixtureMatchEntries: 0,
      fixtureMatchBytes: 0,
      userscriptBytes: 0,
      hasUserscript: false,
    },
  };
  await mkdir(join(distDir, 'off'), { recursive: true });
  for (const [name, variant] of Object.entries(variants)) {
    const variantDir = join(distDir, name);
    await mkdir(variantDir, { recursive: true });
    await writeFile(join(variantDir, 'tinyShield.user.js'), variant.text);
    const { text, ...stats } = variant;
    manifest[name] = {
      ...stats,
      hasUserscript: true,
      source: name === 'old' ? INPUTS.old : INPUTS.new,
    };
  }
  await writeFile(join(distDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const name of ['off', 'empty', 'old', 'new']) {
    const item = manifest[name];
    console.log(
      `${name}: product @match ${item.productMatchEntries} (${item.productMatchBytes} bytes); ` +
      `fixture @match ${item.fixtureMatchEntries} (${item.fixtureMatchBytes} bytes); ` +
      `userscript ${item.userscriptBytes} bytes`,
    );
  }
  if (variants.old.bodySha256 !== variants.new.bodySha256) {
    console.warn('WARNING: old and new userscript bodies differ; their comparison is not list-only.');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
