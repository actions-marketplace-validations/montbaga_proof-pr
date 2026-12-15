import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingProblems, autoDrawing, tidyDrawing, DRAWING_MARKER } from '../scripts/lib/drawing.mjs';
import { changeSet } from '../scripts/lib/git.mjs';
import { checkNote } from '../scripts/lib/check.mjs';
import { gatherInfo } from '../scripts/lib/info.mjs';
import { makeRepo } from './helpers.mjs';

// One new word in a sentence under a heading, plus a test.
function heroRepo() {
  const r = makeRepo();
  const page = (words) =>
    `<h1 id="hero-title" class="rise">Safety checks for AI agents</h1>\n<p class="lead fade-up" style="--d: 360ms">Paste an agent network's address. Agent Customs runs ${words} in your browser and stamps it cleared, held or denied, before it can use your AI key.</p>\n`;
  r.g('checkout', '-q', 'main');
  r.write('site/index.html', page('five checks'));
  r.commit('page');
  r.g('checkout', '-q', 'fix');
  r.g('merge', '-q', '--no-edit', 'main');
  r.write('site/index.html', page('five quick checks'));
  r.write('tests/hero-copy.test.mjs', "test('the main page says the five checks are quick', () => {});\n");
  r.commit('quick');
  return r;
}

test('the wrong drawing from the real run is caught: it pointed at the heading, not the sentence that changed', () => {
  const r = heroRepo();
  try {
    const ch = changeSet(r.dir, 'main');
    const fromTheRealRun = [
      'site/index.html',
      '  h1 id="hero-title"',
      'tests/hero-copy.test.mjs',
      '  test name "the main page says the five checks are quick"',
    ].join('\n');
    const problems = drawingProblems(fromTheRealRun, ch);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /"h1 id="hero-title"", which is neither a changed file nor a changed line/);
  } finally {
    r.cleanup();
  }
});

test('a drawing of the real changed lines passes, shortened with ... or not', () => {
  const r = heroRepo();
  try {
    const ch = changeSet(r.dir, 'main');
    const right = [
      ' site/index.html',
      '- ...Agent Customs runs five checks in your browser...',
      '+ ...Agent Customs runs five quick checks in your browser...   # the new word',
      ' tests/hero-copy.test.mjs',
      "+ test('the main page says the five checks are quick', () => {});",
    ].join('\n');
    assert.deepEqual(drawingProblems(right, ch), []);
    assert.equal(drawingProblems('+ ...runs five slow checks...', ch).length, 1, 'a changed line it did not have');
    assert.equal(drawingProblems('- Agent Customs runs five quick checks', ch).length, 1, 'added text shown as removed');
  } finally {
    r.cleanup();
  }
});

test('the drawing the tool makes itself shows exactly where the line changed, and always passes', () => {
  const r = heroRepo();
  try {
    const ch = changeSet(r.dir, 'main');
    const d = autoDrawing(ch);
    assert.match(d, /\n site\/index\.html\n- \.\.\..*runs five checks in your browser.*\.\.\.\n\+ \.\.\..*runs five quick checks in your browser/);
    assert.match(d, / tests\/hero-copy\.test\.mjs\n\+ test\('the main page says/);
    assert.ok(d.indexOf('site/index.html') < d.indexOf('tests/'), 'code before tests');
    assert.deepEqual(drawingProblems(d, ch), []);
  } finally {
    r.cleanup();
  }
});

test('a long changed line is shortened to the part around the change, so the new word stands out', () => {
  const r = heroRepo();
  try {
    const ch = changeSet(r.dir, 'main');
    const asTheAiWroteIt = [
      'site/index.html',
      `-<p class="lead fade-up" style="--d: 360ms">Paste an agent network's address. Agent Customs runs five checks in your browser and stamps it cleared, held or denied, before it can use your AI key.</p>`,
      `+<p class="lead fade-up" style="--d: 360ms">Paste an agent network's address. Agent Customs runs five quick checks in your browser and stamps it cleared, held or denied, before it can use your AI key.</p>`,
      'tests/hero-copy.test.mjs',
      "+test('the main page says the five checks are quick', () => {});",
    ].join('\n');
    const tidy = tidyDrawing(asTheAiWroteIt);
    const [, minus, plus] = tidy.split('\n');
    assert.ok(minus.length < 110 && plus.length < 110, tidy);
    assert.match(plus, /^\+ \.\.\..*five quick checks.*\.\.\.$/);
    assert.match(tidy, /\+ test\('the main page says the five checks are quick', \(\) => \{\}\);$/, 'short lines stay whole');
    assert.deepEqual(drawingProblems(tidy, ch), [], 'the shortened drawing still matches the change');
  } finally {
    r.cleanup();
  }
});

test('check refuses an AI note whose drawing does not match the change', () => {
  const r = heroRepo();
  try {
    const risk = gatherInfo(r.dir, { base: 'main' }).riskBlock;
    const note = (drawing) => `## What changed\n\nOne word.\n\n${DRAWING_MARKER}\n\`\`\`diff\n${drawing}\n\`\`\`\n\n## Risk\n\n${risk}\n`;
    const wrong = checkNote(r.dir, note('site/index.html\n  h1 id="hero-title"'), { base: 'main' });
    assert.ok(wrong.errors.some((e) => /neither a changed file nor a changed line/.test(e)));
    const right = checkNote(r.dir, note(' site/index.html\n+ ...runs five quick checks...'), { base: 'main' });
    assert.deepEqual(right.errors, []);
  } finally {
    r.cleanup();
  }
});

test('autoDrawing picks source files ahead of docs and caps long unmatched lines, and drawingProblems scopes lines to their file', () => {
  const r = makeRepo();
  try {
    r.write('.github/workflows/ci.yml', 'name: CI\n');
    r.write('ARCHITECTURE.md', `${'A very long paragraph '.repeat(60)}\n`);
    r.write('src/engine.mjs', 'export function runEngine() {\n  return true;\n}\n');
    r.commit('many files');
    const ch = changeSet(r.dir, 'main');
    const d = autoDrawing(ch);
    assert.ok(d.indexOf('src/engine.mjs') < d.indexOf('tests/math.test.mjs'));
    assert.ok(!d.includes('ARCHITECTURE.md'));
    assert.ok(d.split('\n').every((l) => l.length < 130), d);
    assert.equal(drawingProblems(' math.mjs\n+ export function runEngine() {', ch).length, 1);
  } finally {
    r.cleanup();
  }
});
