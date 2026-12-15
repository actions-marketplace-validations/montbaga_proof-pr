import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseGitLabRemote, makeGitLabApi } from '../scripts/lib/gitlab.mjs';
import { detect, connect } from '../scripts/lib/scm.mjs';
import { postNote, publishPictures } from '../scripts/lib/post.mjs';
import { refresh, AUTO_MARKER } from '../scripts/lib/refresh.mjs';
import { shotsDir } from '../scripts/lib/shots.mjs';
import { encodePng } from '../scripts/lib/png.mjs';
import { MARKER } from '../scripts/lib/github.mjs';
import { makeRepo, goodNote } from './helpers.mjs';

function fakeGitLab({ project = 'acme%2Fwidgets', headSha, me = 'alice', notes = [], draft = false } = {}) {
  const calls = [];
  const p = `/projects/${project}`;
  const mr = () => ({ iid: 3, sha: headSha, web_url: 'https://gitlab.com/acme/widgets/-/merge_requests/3', draft });
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (path === '/user') return { username: me };
    if (path === `${p}/merge_requests?state=opened&source_branch=fix`) return [mr()];
    if (path === `${p}/merge_requests/3`) return mr();
    if (method === 'GET' && path.startsWith(`${p}/merge_requests/3/notes`)) return notes;
    if (method === 'POST' && path === `${p}/merge_requests/3/notes`) {
      const n = { id: 50 + notes.length, author: { username: me }, body: body.body, system: false };
      notes.push(n);
      return n;
    }
    if (method === 'PUT' && path.startsWith(`${p}/merge_requests/3/notes/`)) {
      const n = notes.find((x) => x.id === Number(path.split('/').pop()));
      n.body = body.body;
      return n;
    }
    if (method === 'POST' && path === `${p}/uploads`) {
      assert.ok(body instanceof FormData, 'pictures are sent as a file upload');
      return { url: `/uploads/secret${calls.length}/${body.get('file').name}` };
    }
    throw new Error(`unexpected call ${method} ${path}`);
  };
  return { api, calls, notes };
}

test('reads GitLab addresses, including groups and your own GitLab server', () => {
  assert.deepEqual(parseGitLabRemote('https://gitlab.com/acme/widgets.git'), { host: 'gitlab.com', path: 'acme/widgets' });
  assert.deepEqual(parseGitLabRemote('git@gitlab.com:acme/team/widgets.git'), { host: 'gitlab.com', path: 'acme/team/widgets' });
  assert.deepEqual(parseGitLabRemote('ssh://git@git.example.org:2222/acme/widgets.git'), { host: 'git.example.org', path: 'acme/widgets' });
  assert.deepEqual(parseGitLabRemote('https://oauth2:token@gitlab.example.org/acme/widgets'), { host: 'gitlab.example.org', path: 'acme/widgets' });
  assert.equal(parseGitLabRemote('https://gitlab.com/justone'), null);
});

test('GitLab: posts the note as one merge request comment, then updates that same comment', async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://gitlab.com/acme/widgets.git');
    const where = detect(r.dir, {});
    assert.equal(where.kind, 'gitlab');
    assert.equal(where.apiBase, 'https://gitlab.com/api/v4');
    const { text } = goodNote(r);
    const file = join(r.dir, '.git', 'proof-pr', 'note.md');
    writeFileSync(file, text);
    const headSha = r.g('rev-parse', 'HEAD').trim();
    const gl = fakeGitLab({ headSha });

    const preview = await postNote({ cwd: r.dir, file, base: 'main', env: {} });
    assert.equal(preview.status, 'preview');
    assert.match(preview.target, /the open merge request for branch "fix"/);

    const first = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: gl.api, env: {} });
    assert.equal(first.status, 'posted');
    assert.equal(first.action, 'created');
    assert.equal(first.url, 'https://gitlab.com/acme/widgets/-/merge_requests/3#note_50');
    const second = await postNote({ cwd: r.dir, file, base: 'main', yes: true, api: gl.api, env: {} });
    assert.equal(second.action, 'updated');
    assert.equal(gl.notes.length, 1);
    assert.ok(gl.notes[0].body.startsWith(`${MARKER}\n\n## What changed`));
    assert.match(gl.notes[0].body, new RegExp(`<!-- proof-pr:commit ${headSha} -->`));
  } finally {
    r.cleanup();
  }
});

test('GitLab: pictures are uploaded to the project and linked from the comment', async () => {
  const r = makeRepo();
  try {
    r.g('remote', 'add', 'origin', 'https://gitlab.com/acme/widgets.git');
    const id = 'bbbbbbbbbbbb';
    mkdirSync(shotsDir(r.dir, id), { recursive: true });
    writeFileSync(join(shotsDir(r.dir, id), 'home-phone-after.png'), encodePng({ width: 1, height: 1, data: new Uint8Array([9, 9, 9, 255]) }));
    const gl = fakeGitLab();
    const { client } = connect(r.dir, { env: {}, api: gl.api });
    const out = await publishPictures(client, { root: r.dir, text: `![After](proof-pr-shot://${id}/home-phone-after.png)` });
    assert.equal(out, '![After](/uploads/secret1/home-phone-after.png)');
  } finally {
    r.cleanup();
  }
});

test('GitLab pipeline: one automatic comment per merge request, numbers taken from the pipeline', async () => {
  const r = makeRepo();
  try {
    r.write('.proof-pr.json', JSON.stringify({ test: 'node --test tests/math.test.mjs' }));
    r.commit('settings');
    const env = {
      GITLAB_CI: 'true',
      CI_MERGE_REQUEST_IID: '3',
      CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
      CI_PROJECT_ID: '42',
      CI_PROJECT_PATH: 'acme/widgets',
      CI_SERVER_HOST: 'gitlab.com',
      CI_API_V4_URL: 'https://gitlab.com/api/v4',
    };
    const gl = fakeGitLab({ project: '42', me: 'project_42_bot' });
    const first = await refresh({ cwd: r.dir, base: 'main', api: gl.api, env });
    assert.equal(first.status, 'created');
    assert.ok(gl.notes[0].body.startsWith(AUTO_MARKER));
    // Without being told whether there is a key, the comment does not promise a note; it says how to ask (GitLab's way).
    assert.match(gl.notes[0].body, /There is no AI note yet\. For one, click Run on the `proof-pr-note` job in this merge request's pipeline\./);
    assert.match(gl.notes[0].body, /✅ Passed/);
    const second = await refresh({ cwd: r.dir, base: 'main', api: gl.api, env: { ...env, PROOF_PR_AI_KEY_SET: 'true', CI_PIPELINE_URL: 'https://gitlab.com/acme/widgets/-/pipelines/9' } });
    assert.equal(second.status, 'updated');
    assert.equal(gl.notes.length, 1);
    assert.equal(second.plan.write, true);
    assert.match(gl.notes[0].body, /One is being written now/);

    // A draft merge request: no note; GitLab only starts a run on a push, so the comment says so.
    const draft = fakeGitLab({ project: '42', me: 'project_42_bot', draft: true });
    const d = await refresh({ cwd: r.dir, base: 'main', api: draft.api, env: { ...env, PROOF_PR_AI_KEY_SET: 'true', CI_PIPELINE_URL: 'https://gitlab.com/acme/widgets/-/pipelines/9' } });
    assert.equal(d.plan.write, false);
    assert.match(draft.notes[0].body, /marked ready for review \(GitLab starts a run on the next push\)\. For one now, click Run on the `proof-pr-note` job in \[this merge request's pipeline\]\(https:\/\/gitlab\.com\/acme\/widgets\/-\/pipelines\/9\)\./);

    const fork = await refresh({ cwd: r.dir, base: 'main', api: gl.api, env: { ...env, CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '99', CI_MERGE_REQUEST_PROJECT_ID: '42' } });
    assert.equal(fork.status, 'summary-only');
    assert.match(fork.reason, /fork/);
  } finally {
    r.cleanup();
  }
});

test('GitLab API waits and retries on 429 rate limits and 503 errors, including file uploads', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    if (calls.length <= 2) {
      return {
        ok: false,
        status: calls.length === 1 ? 429 : 503,
        headers: { get: (h) => (h === 'retry-after' ? '0' : null) },
        text: async () => '{"message":"Rate limit exceeded"}',
      };
    }
    const size = init.body instanceof FormData ? init.body.get('file').size : 0;
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ url: '/uploads/ok/a.png', size }) };
  };
  const api = makeGitLabApi('tok', 'https://gitlab.com/api/v4', fetchImpl, { retryWaitMs: 1 });
  const form = new FormData();
  form.append('file', new Blob([Buffer.from('pngdata')], { type: 'image/png' }), 'a.png');
  const res = await api('POST', '/projects/42/uploads', form);
  assert.deepEqual(res, { url: '/uploads/ok/a.png', size: 7 });
  assert.equal(calls.length, 3);
});

test('GitLab: a new comment is not sent twice after a server error, only after "too many requests"', async () => {
  const answer = (status) => ({ ok: status < 300, status, headers: { get: () => '0' }, text: async () => (status < 300 ? '{"id":7}' : '{"message":"busy"}') });
  let calls = 0;
  const failing = makeGitLabApi('tok', 'https://gitlab.com/api/v4', async () => (calls++, answer(502)), { retryWaitMs: 1 });
  await assert.rejects(failing('POST', '/projects/42/merge_requests/3/notes', { body: 'x' }), /502/);
  assert.equal(calls, 1, 'it may already be saved, so it is not sent again');

  calls = 0;
  const limited = makeGitLabApi('tok', 'https://gitlab.com/api/v4', async () => (calls++, answer(calls === 1 ? 429 : 200)), { retryWaitMs: 1 });
  assert.deepEqual(await limited('POST', '/projects/42/merge_requests/3/notes', { body: 'x' }), { id: 7 });
  assert.equal(calls, 2, '429 means it was not saved, so it is sent again');
});
