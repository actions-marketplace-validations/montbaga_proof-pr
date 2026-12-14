import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { changeForModel } from '../scripts/lib/change-view.mjs';
import { changeSet } from '../scripts/lib/git.mjs';
import { complete } from '../scripts/lib/llm.mjs';
import { writeNote } from '../scripts/lib/note.mjs';
import { makeRepo } from './helpers.mjs';

/** A big pull request: a lock file, a built bundle, a picture, many source files and a test. */
function bigRepo() {
  const r = makeRepo();
  const lines = (n, word) => Array.from({ length: n }, (_, i) => `export const ${word}${i} = ${i};`).join('\n');
  r.write('package-lock.json', JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`node_modules/p${i}`, { version: '1.0.0' }])) }, null, 2));
  r.write('dist/bundle.min.js', 'x'.repeat(50000));
  r.write('logo.svg', '<svg></svg>');
  for (let i = 0; i < 12; i++) r.write(`src/part${i}.mjs`, lines(200, `part${i}_`));
  r.write('src/core.mjs', lines(500, 'core'));
  r.commit('a big change');
  return r;
}

test('a big change is cut to fit: important files in full, lock files and bundles by name only', () => {
  const r = bigRepo();
  try {
    const ch = changeSet(r.dir, 'main');
    const view = changeForModel(r.dir, ch, { budget: 30000 });
    assert.ok(view.text.length < 33000, `${view.text.length} characters`);
    assert.match(view.text, /^diff --git a\/src\/core\.mjs/, 'the biggest source file comes first');
    assert.match(view.text, /more lines of this file are not shown/);
    assert.match(view.text, /Not shown, by name only/);
    assert.match(view.text, /^ {2}A package-lock\.json \(\+\d+ -0\)$/m);
    assert.match(view.text, /^ {2}A dist\/bundle\.min\.js/m);
    assert.doesNotMatch(view.text, /node_modules\/p1"/, 'the lock file itself is never sent');
  } finally {
    r.cleanup();
  }
});

test('a passing problem at the AI service (502) is tried again, and the note still gets written', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return { ok: false, status: 502, headers: new Map(), text: async () => '{"detail":"All upstream providers failed"}' };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
  };
  const text = await complete({ provider: 'openai', url: 'https://x.example/v1', model: 'm', key: 'k', serviceName: 'X', retryWaitMs: 1 }, { system: '', user: '' }, fetchImpl);
  assert.equal(text, 'ok');
  assert.equal(calls, 2);
});

test('when the service keeps failing on a big change, the model gets a smaller part of it, then it works', async () => {
  const r = bigRepo();
  try {
    const sizes = [];
    const fetchImpl = async (url, init) => {
      const body = JSON.parse(init.body);
      const user = body.messages.at(-1).content;
      sizes.push(user.length);
      if (user.length > 40000) return { ok: false, status: 502, headers: new Map(), text: async () => '{"detail":"All upstream providers failed"}' };
      const answer = {
        why: 'Adds the core module and its parts.',
        drawing: ' src/core.mjs\n+ export const core0 = 0;',
        risk: 'Easy to undo.',
        start_here: [{ file: 'src/core.mjs', why: 'the main new code' }],
      };
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(answer) } }] }) };
    };
    r.write('.proof-pr.json', JSON.stringify({ ai: { service: 'mistral', model: 'mistral-small-latest', retryWaitMs: 1 } }));
    r.commit('settings');
    const env = { PROOF_PR_AI_KEY: 'k' };
    const res = await writeNote(r.dir, { base: 'main', env, fetchImpl, reuseOnly: true, noShots: true, log: () => {} });
    assert.deepEqual(res.errors, []);
    assert.ok(sizes[0] > 40000 && sizes.at(-1) < 40000, `sizes ${sizes.join(', ')}`);
    assert.match(readFileSync(res.notePath, 'utf8'), /Adds the core module and its parts\./);
  } finally {
    r.cleanup();
  }
});
