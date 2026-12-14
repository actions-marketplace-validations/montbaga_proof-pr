import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestTests, suggestPages, isRunnableTest } from '../scripts/lib/suggest.mjs';
import { changeSet } from '../scripts/lib/git.mjs';
import { gatherInfo, formatInfo } from '../scripts/lib/info.mjs';
import { makeRepo } from './helpers.mjs';

test('which files count as runnable tests', () => {
  assert.ok(isRunnableTest('tests/math.test.mjs'));
  assert.ok(isRunnableTest('src/a.spec.ts'));
  assert.ok(isRunnableTest('tests/test_api.py'));
  assert.ok(isRunnableTest('pkg/store_test.go'));
  assert.ok(!isRunnableTest('tests/helpers.mjs'));
  assert.ok(!isRunnableTest('tests/fixtures/data.json'));
});

test('suggests the changed test, plus older tests that use the changed file, with the right command', () => {
  const r = makeRepo();
  try {
    r.g('checkout', '-q', 'main');
    r.write('package.json', JSON.stringify({ scripts: { test: 'node --test "tests/*.test.mjs"' } }));
    r.write(
      'tests/sum.test.mjs',
      "import test from 'node:test';\nimport { addNumbers } from '../math.mjs';\ntest('x', () => addNumbers(1, 1));\n",
    );
    r.commit('older test');
    r.g('checkout', '-q', 'fix');
    r.g('merge', '-q', '--no-edit', 'main');
    const s = suggestTests(r.dir, changeSet(r.dir, 'main'));
    assert.equal(s.runner, 'node --test');
    assert.deepEqual(
      s.tests.map((t) => [t.file, t.why]),
      [
        ['tests/math.test.mjs', 'changed in this PR; named like math.mjs; uses math.mjs'],
        ['tests/sum.test.mjs', 'uses math.mjs'],
      ],
    );
    assert.equal(s.command, 'node --test tests/math.test.mjs tests/sum.test.mjs');
    assert.equal(s.whole, 'npm test');
    assert.match(formatInfo(gatherInfo(r.dir, { base: 'main' })), /prove --test "node --test tests\/math\.test\.mjs tests\/sum\.test\.mjs"/);
  } finally {
    r.cleanup();
  }
});

test('a style change suggests screenshots of the page that uses it', () => {
  const r = makeRepo();
  try {
    r.g('checkout', '-q', 'main');
    r.write('site/index.html', '<link rel="stylesheet" href="css/look.css">\n');
    r.write('site/css/look.css', 'h1 { color: black }\n');
    r.commit('site');
    r.g('checkout', '-q', 'fix');
    r.g('merge', '-q', '--no-edit', 'main');
    r.write('site/css/look.css', 'h1 { color: red }\n');
    r.commit('red');
    const p = suggestPages(r.dir, changeSet(r.dir, 'main'));
    assert.deepEqual(p.pages, ['site/index.html']);
    assert.equal(p.serve, null);
  } finally {
    r.cleanup();
  }
});
