import test from 'node:test';
import assert from 'node:assert/strict';
import { aiAuto, askText, decidePlan } from '../scripts/lib/plan.mjs';

const HEAD = 'b'.repeat(40);
const OLD = 'a'.repeat(40);
const ready = { readable: true, keySet: true, headSha: HEAD };

test('the AI note setting: "once" unless the project says "every-push" or "off"', () => {
  assert.equal(aiAuto({}), 'once');
  assert.equal(aiAuto({ ai: { auto: 'every-push' } }), 'every-push');
  assert.equal(aiAuto({ ai: { auto: 'off' } }), 'off');
  assert.equal(aiAuto({ ai: { auto: 'sometimes' } }), 'once', 'an unknown value falls back to the default');
});

test('once: the first ready run writes the note, then never again by itself', () => {
  assert.equal(decidePlan({ ...ready }).write, true);
  assert.equal(decidePlan({ ...ready, hasNote: true, noteStamp: OLD }).write, false);
  assert.equal(decidePlan({ ...ready, draft: true }).write, false, 'never on a draft');
});

test('every-push: a new note whenever the code changed since the last one', () => {
  assert.equal(decidePlan({ ...ready, mode: 'every-push', hasNote: true, noteStamp: OLD }).write, true);
  assert.equal(decidePlan({ ...ready, mode: 'every-push', hasNote: true, noteStamp: HEAD }).write, false);
  assert.equal(decidePlan({ ...ready, mode: 'every-push', draft: true }).write, false);
});

test('off, skip, no key, unreadable: no note by itself; a request writes one even with "off" or on a draft', () => {
  assert.equal(decidePlan({ ...ready, mode: 'off' }).write, false);
  assert.equal(decidePlan({ ...ready, note: 'skip' }).write, false);
  assert.equal(decidePlan({ ...ready, keySet: false, note: 'request' }).write, false, 'nothing to write with');
  assert.equal(decidePlan({ ...ready, readable: false }).write, false, 'a fork, or no login: never by itself');
  assert.equal(decidePlan({ ...ready, mode: 'off', draft: true, note: 'request' }).write, true);
});

test('each site says how to ask for a note its own way', () => {
  assert.equal(askText('github'), 'comment `/proof-pr` on this pull request');
  assert.match(askText('gitlab', {}), /click Run on the `proof-pr-note` job in this merge request's pipeline/);
  assert.match(askText('gitlab', { CI_PIPELINE_URL: 'https://gitlab.com/a/b/-/pipelines/1' }), /\[this merge request's pipeline\]\(https:\/\/gitlab\.com\/a\/b\/-\/pipelines\/1\)/);
  assert.equal(askText('azure'), 'open Checks on this pull request and click Queue next to `proof-pr-note`');
});
