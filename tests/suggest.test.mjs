import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestTests, suggestPages, detectRunner, isRunnableTest, shotPlan, MAX_AUTO_PAGES } from '../scripts/lib/suggest.mjs';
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

/** A site of `count` pages; the ones in `using` load shared.css (or shared.js). Returns the repo, on branch fix. */
function site(count, using, change) {
  const r = makeRepo();
  r.g('checkout', '-q', 'main');
  for (let i = 1; i <= count; i++) {
    const link = using.includes(i) ? '<link rel="stylesheet" href="../css/shared.css"><script src="../js/shared.js"></script>' : '';
    r.write(`site/pages/p${String(i).padStart(3, '0')}.html`, `<!doctype html>${link}<h1>Page ${i}</h1>\n`);
  }
  r.write('site/css/shared.scss', 'h1 { color: black }\n');
  r.write('site/js/shared.ts', 'export const x = 1;\n');
  r.write('server/api.js', 'export const api = 1;\n');
  r.commit('site');
  r.g('checkout', '-q', 'fix');
  r.g('merge', '-q', '--no-edit', 'main');
  change(r);
  r.commit('change');
  return r;
}

test('one changed stylesheet finds every page that loads it, and only those, however many', () => {
  const using = [2, 5, 7, 11, 12];
  const r = site(14, using, (x) => x.write('site/css/shared.scss', 'h1 { color: red }\n'));
  try {
    const p = suggestPages(r.dir, changeSet(r.dir, 'main'));
    assert.deepEqual(p.pages, using.map((i) => `site/pages/p${String(i).padStart(3, '0')}.html`), 'shared.scss is loaded as shared.css');
    assert.equal(p.total, 5);
  } finally {
    r.cleanup();
  }
  const js = site(6, [1, 3], (x) => x.write('site/js/shared.ts', 'export const x = 2;\n'));
  try {
    assert.deepEqual(suggestPages(js.dir, changeSet(js.dir, 'main')).pages, ['site/pages/p001.html', 'site/pages/p003.html'], 'shared.ts is loaded as shared.js');
  } finally {
    js.cleanup();
  }
});

test('code no page loads, and test files, need no screenshots', () => {
  const r = site(4, [1], (x) => x.write('server/api.js', 'export const api = 2;\n'));
  try {
    assert.equal(suggestPages(r.dir, changeSet(r.dir, 'main')), null);
    assert.deepEqual(shotPlan('auto', r.dir, changeSet(r.dir, 'main')), { list: [], noPage: true });
  } finally {
    r.cleanup();
  }
});

test('"auto" photographs every changed page up to 100, phone size too for up to 10 pages; a list or false is used as it is', () => {
  const few = site(12, [1, 2, 3], (x) => x.write('site/css/shared.scss', 'h1 { color: red }\n'));
  try {
    const plan = shotPlan('auto', few.dir, changeSet(few.dir, 'main'));
    assert.deepEqual(plan.list, [{ page: ['site/pages/p001.html', 'site/pages/p002.html', 'site/pages/p003.html'], phone: true }]);
    assert.equal(plan.more, 0);
    assert.deepEqual(shotPlan(false, few.dir, null), { list: [], off: true });
    assert.deepEqual(shotPlan([{ page: 'a.html' }], few.dir, null), { list: [{ page: 'a.html' }] });
  } finally {
    few.cleanup();
  }
  const all = Array.from({ length: 120 }, (_, i) => i + 1);
  const big = site(120, all, (x) => x.write('site/css/shared.scss', 'h1 { color: red }\n'));
  try {
    const plan = shotPlan('auto', big.dir, changeSet(big.dir, 'main'));
    assert.equal(plan.list[0].page.length, MAX_AUTO_PAGES);
    assert.equal(plan.list[0].phone, false, 'more than 10 pages: desktop only, so it stays quick');
    assert.equal(plan.more, 20);
  } finally {
    big.cleanup();
  }
});

test('keeps node flags like --import tsx, and skips vendor html templates', () => {
  const r = makeRepo();
  try {
    r.g('checkout', '-q', 'main');
    r.write('package.json', JSON.stringify({ scripts: { test: 'node --import tsx --test "tests/*.test.mjs"' } }));
    r.write('vendor/pkg/template.html', '<script src="math.js"></script>\n');
    r.write('site/index.html', '<script src="math.js"></script>\n');
    r.commit('setup');
    r.g('checkout', '-q', 'fix');
    r.g('merge', '-q', '--no-edit', 'main');
    r.write('site/math.ts', 'export const x = 1;\n');
    r.commit('ts change');
    const runner = detectRunner(r.dir, ['tests/math.test.mjs']);
    assert.equal(runner.make(['tests/math.test.mjs']), 'node --import tsx --test tests/math.test.mjs');
    const s = suggestTests(r.dir, changeSet(r.dir, 'main'));
    assert.equal(s.subset, true);
    const pages = suggestPages(r.dir, changeSet(r.dir, 'main'));
    assert.deepEqual(pages.pages, ['site/index.html']);
  } finally {
    r.cleanup();
  }
});
