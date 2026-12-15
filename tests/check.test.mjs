import test from 'node:test';
import assert from 'node:assert/strict';
import { checkNote, extractNames } from '../scripts/lib/check.mjs';
import { gatherInfo } from '../scripts/lib/info.mjs';
import { makeRepo, goodNote } from './helpers.mjs';

const has = (list, re) => list.some((x) => re.test(x));

test('a note built from real output passes', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r);
    const c = checkNote(r.dir, text, { base: 'main' });
    assert.deepEqual(c.errors, []);
    assert.ok(c.checked >= 3);
  } finally {
    r.cleanup();
  }
});

test('made-up names and files are caught', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r, { extra: '\n`createSession` now runs first, see `src/session.ts` and `lib/`.' });
    const c = checkNote(r.dir, text, { base: 'main' });
    assert.ok(has(c.errors, /`createSession`/));
    assert.ok(has(c.errors, /`src\/session\.ts`/));
    assert.ok(has(c.errors, /`lib\/`/));
  } finally {
    r.cleanup();
  }
});

test('names in a drawing are found from the diff, the new code, or the old code', () => {
  const names = extractNames(
    ['```text', 'src/', '├── commands/   # parses input', '└── runCommand()', '```', 'See https://example.com/a/b.md and `MAX_SIZE`.'].join('\n'),
  );
  assert.deepEqual(names.paths.sort(), ['commands/', 'src/']);
  assert.deepEqual(names.ids.sort(), ['MAX_SIZE', 'runCommand']);
});

test('secrets block the note, private paths only warn', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r, { extra: `\nkey: ghp_${'c'.repeat(36)}\nLog file: C:\\Users\\alice\\log.txt` });
    const c = checkNote(r.dir, text, { base: 'main' });
    assert.ok(has(c.errors, /GitHub token/));
    assert.ok(!has(c.errors, /ccccccccc/), 'the secret itself is never repeated');
    assert.ok(has(c.warnings, /folder path from your computer/));
  } finally {
    r.cleanup();
  }
});

test('an edited proof block is caught', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r);
    const c = checkNote(r.dir, text.replace('❌ Failed', '✅ Passed'), { base: 'main' });
    assert.ok(has(c.errors, /was changed/));
  } finally {
    r.cleanup();
  }
});

test('a typed proof block with a made-up id is caught', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r);
    const c = checkNote(r.dir, text.replace(/proof id=[0-9a-f]+/, 'proof id=abc123abc123'), { base: 'main' });
    assert.ok(has(c.errors, /was not made by "prove"/));
  } finally {
    r.cleanup();
  }
});

test('a proof for older code is caught after a new commit', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r);
    r.write('readme.txt', 'more\n');
    r.commit('another change');
    const c = checkNote(r.dir, text, { base: 'main' });
    assert.ok(has(c.errors, /is for older code/));
  } finally {
    r.cleanup();
  }
});

test('the note cannot call hard-to-undo changes easy to undo', () => {
  const r = makeRepo();
  try {
    r.write('.github/workflows/ci.yml', 'on: push\n');
    r.commit('add workflow');
    const { text } = goodNote(r, { risk: 'Easy to undo.' });
    let c = checkNote(r.dir, text, { base: 'main' });
    assert.ok(has(c.errors, /says "Easy to undo"/));

    const honest = text.replace('Easy to undo.', 'This is not easy to undo: the workflow runs on every push.');
    c = checkNote(r.dir, honest, { base: 'main' });
    assert.deepEqual(c.errors, []);

    const noRisk = honest.replace(/<!-- proof-pr:risk -->[\s\S]*<!-- \/proof-pr:risk -->/, '');
    c = checkNote(r.dir, noRisk, { base: 'main' });
    assert.ok(has(c.errors, /risk block is missing/));
  } finally {
    r.cleanup();
  }
});

test('an edited risk block is caught', () => {
  const r = makeRepo();
  try {
    r.write('.github/workflows/ci.yml', 'on: push\n');
    r.commit('add workflow');
    const { text, info } = goodNote(r, { risk: 'Not easy to undo.' });
    assert.ok(info.risk.oneWay.length);
    const c = checkNote(r.dir, text.replace(/- `\.github\/workflows\/ci\.yml`[^\n]*\n/, ''), { base: 'main' });
    assert.ok(has(c.errors, /risk block was changed/));
  } finally {
    r.cleanup();
  }
});

test('ignore marks a real outside name as not checked, and it is reported', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r, { extra: '\n<!-- proof-pr:ignore structuredClone -->\nUses `structuredClone` from Node.' });
    const c = checkNote(r.dir, text, { base: 'main' });
    assert.deepEqual(c.errors, []);
    assert.ok(has(c.notes, /structuredClone/));
  } finally {
    r.cleanup();
  }
});

test('template text left in the note is caught', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r, { extra: '\n- <file>: <why start here>' });
    const c = checkNote(r.dir, text, { base: 'main' });
    assert.ok(has(c.errors, /Template text is still in the note/));
  } finally {
    r.cleanup();
  }
});

test('info still works on the risk block used by check', () => {
  const r = makeRepo();
  try {
    const i = gatherInfo(r.dir, { base: 'main' });
    assert.match(i.riskBlock, /^<!-- proof-pr:risk -->/);
  } finally {
    r.cleanup();
  }
});

test('framework names like Node.js and Vue.js pass, while real missing .js paths still fail', () => {
  const r = makeRepo();
  try {
    const { text } = goodNote(r, { extra: '\nRuns on `Node.js` 22 with `Next.js` and `Vue.js`.' });
    assert.deepEqual(checkNote(r.dir, text, { base: 'main' }).errors, []);
    const bad = goodNote(r, { extra: '\nOpens `src/node.js`.' });
    assert.ok(has(checkNote(r.dir, bad.text, { base: 'main' }).errors, /`src\/node\.js`/));
  } finally {
    r.cleanup();
  }
});
